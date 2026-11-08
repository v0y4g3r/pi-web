import { refractor } from "refractor/core";
import type { SplitDiffFile } from "./patch";

/** The token spans refractor's HAST gives `renderSyntaxNode`, as trees. */
export interface TokenElement {
  type: "element";
  tagName: string;
  properties: { className: string[]; [key: string]: unknown };
  children: TokenNode[];
}

export interface TokenText {
  type: "text";
  value: string;
}

export type TokenNode = TokenElement | TokenText;

/** A diff's highlighted lines, per side: the tokens drawn for each line number. */
export interface GitDiffTokens {
  old: Map<number, TokenNode[]>;
  new: Map<number, TokenNode[]>;
}

/**
 * A token tree as one array per line. Newlines inside text end a line; an
 * element that spans lines (a block comment, a template string) is cloned into
 * each line it touches, carrying its classes, so every line renders with the
 * colour of the construct it belongs to.
 */
export function splitTokenLines(nodes: readonly TokenNode[]): TokenNode[][] {
  const lines: TokenNode[][] = [[]];

  for (const node of nodes) {
    if (node.type === "text") {
      const parts = node.value.split("\n");
      parts.forEach((part, index) => {
        if (index > 0) lines.push([]);
        if (part) lines[lines.length - 1].push({ type: "text", value: part });
      });
      continue;
    }
    // The element's own lines: its first continues this line, each later one
    // opens a new line here (the split inside it already counted the breaks).
    splitTokenLines(node.children).forEach((children, index) => {
      if (index > 0) lines.push([]);
      if (children.length > 0) lines[lines.length - 1].push({ ...node, children });
    });
  }

  return lines;
}

/**
 * The tokens of both sides of a diff, keyed by the line numbers the diff shows.
 * Each hunk is tokenized as a block per side (context lines and the side's own
 * changes), so a comment or string that runs over several lines keeps its
 * colours; a diff whose grammar is not loaded, or names none, stays plain.
 */
export function highlightGitDiff(file: SplitDiffFile, language: string): GitDiffTokens | null {
  if (language === "text" || !refractor.registered(language)) return null;

  const oldTokens = new Map<number, TokenNode[]>();
  const newTokens = new Map<number, TokenNode[]>();
  let oldBlock: Array<{ lineNo: number; text: string }> = [];
  let newBlock: Array<{ lineNo: number; text: string }> = [];

  const tokenize = (block: Array<{ lineNo: number; text: string }>, target: Map<number, TokenNode[]>) => {
    if (block.length === 0) return;
    let tree: { children: unknown[] };
    try {
      tree = refractor.highlight(block.map((line) => line.text).join("\n"), language) as { children: unknown[] };
    } catch {
      return; // a grammar this build lacks: plain text for that hunk
    }
    const lines = splitTokenLines(tree.children as TokenNode[]);
    block.forEach((line, index) => {
      const tokens = lines[index];
      if (tokens && tokens.length > 0) target.set(line.lineNo, tokens);
    });
  };
  const flush = () => {
    tokenize(oldBlock, oldTokens);
    tokenize(newBlock, newTokens);
    oldBlock = [];
    newBlock = [];
  };

  for (const row of file.rows) {
    if (row.type !== "line") {
      // A hunk header or the lines the patch leaves out: a new block starts,
      // its own multi-line constructs begin there.
      flush();
      continue;
    }
    if (row.left.lineNo !== null) oldBlock.push({ lineNo: row.left.lineNo, text: row.left.text });
    if (row.right.lineNo !== null) newBlock.push({ lineNo: row.right.lineNo, text: row.right.text });
  }
  flush();

  return { old: oldTokens, new: newTokens };
}
