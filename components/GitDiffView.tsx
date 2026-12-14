"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { vs, vscDarkPlus } from "react-syntax-highlighter/dist/cjs/styles/prism";
import renderSyntaxNode from "react-syntax-highlighter/dist/esm/create-element";
import { useI18n } from "@/hooks/useI18n";
import { usePrismLanguage } from "@/hooks/usePrismLanguages";
import { useTheme } from "@/hooks/useTheme";
import { languageForPath } from "@/lib/file-languages";
import { formatGitLineReference } from "@/lib/git-reference";
import { highlightGitDiff, type TokenNode } from "@/lib/prism-diff";
import {
  diffGapLabel,
  parseUnifiedPatch,
  unifiedDiffLines,
  type SplitDiffCell,
  type SplitDiffFile,
  type UnifiedDiffLine,
} from "@/lib/patch";

export type GitDiffLayout = "split" | "unified";

interface Props {
  patch: string;
  /** Repository-relative path the copied reference names. */
  path: string;
  shortSha: string;
  layout: GitDiffLayout;
  onCopyReference: (reference: string) => void;
}

const CODE_STYLE: CSSProperties = {
  fontFamily: "var(--font-mono)",
  fontWeight: "var(--font-mono-weight)",
  fontSize: 12,
  lineHeight: "19px",
};

/** Past this many lines the diff stays plain, as the file viewer's source does. */
const DIFF_HIGHLIGHT_MAX_LINES = 1_000;

type SyntaxNode = Parameters<typeof renderSyntaxNode>[0]["node"];

/** The highlighter's tokens for one line, drawn with the theme's colours. */
function TokenSpans({ tokens, dark }: { tokens: TokenNode[]; dark: boolean }) {
  const stylesheet = dark ? vscDarkPlus : vs;
  return (
    <>
      {tokens.map((token, index) => renderSyntaxNode({
        node: token as unknown as SyntaxNode,
        stylesheet,
        useInlineStyles: true,
        key: `token-${index}`,
      }))}
    </>
  );
}

const LINE_NUMBER_STYLE: CSSProperties = {
  width: 46,
  minWidth: 46,
  padding: "0 8px",
  textAlign: "right",
  color: "var(--text-dim)",
  background: "var(--bg-panel)",
  borderRight: "1px solid var(--border)",
  fontVariantNumeric: "tabular-nums",
  fontSize: 11,
  userSelect: "none",
  flexShrink: 0,
};

const ADDED_BACKGROUND = "rgba(0,200,80,0.12)";
const REMOVED_BACKGROUND = "rgba(240,60,60,0.14)";
const ADDED_BORDER = "#4ade80";
const REMOVED_BORDER = "#f87171";

type Side = "old" | "new";

interface Selectable {
  side: Side;
  lineNo: number;
}

interface Selection {
  side: Side;
  anchor: number;
  head: number;
}

const lineKey = (side: Side, lineNo: number) => `${side}:${lineNo}`;

function lineBackground(type: SplitDiffCell["type"] | UnifiedDiffLine["type"]): string {
  if (type === "added") return ADDED_BACKGROUND;
  if (type === "removed") return REMOVED_BACKGROUND;
  if (type === "empty") return "var(--bg-panel)";
  return "transparent";
}

function SplitCell({
  cell,
  side,
  selected,
  tokens,
  dark,
  onSelect,
}: {
  cell: SplitDiffCell;
  side: Side;
  selected: boolean;
  tokens?: TokenNode[];
  dark: boolean;
  onSelect?: (lineNo: number, shiftKey: boolean) => void;
}) {
  const clickable = cell.lineNo !== null && onSelect !== undefined;
  return (
    <div
      data-git-diff-line={cell.lineNo !== null ? side : undefined}
      data-line-number={cell.lineNo ?? undefined}
      onClick={clickable ? (event) => onSelect(cell.lineNo as number, event.shiftKey) : undefined}
      style={{
        display: "flex",
        alignItems: "stretch",
        flex: "1 1 50%",
        minWidth: 0,
        background: lineBackground(cell.type),
        borderLeft: side === "new"
          ? "1px solid var(--border)"
          : `2px solid ${cell.type === "removed" ? REMOVED_BORDER : "transparent"}`,
        boxShadow: selected ? "inset 0 0 0 1px var(--accent)" : undefined,
        cursor: clickable ? "pointer" : "default",
      }}
    >
      <span style={LINE_NUMBER_STYLE}>{cell.lineNo ?? ""}</span>
      <span
        style={{
          flex: "1 1 auto",
          minWidth: 0,
          padding: "0 8px",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          color: "var(--text)",
        }}
      >
        {tokens ? <TokenSpans tokens={tokens} dark={dark} /> : cell.text || "\u00a0"}
      </span>
    </div>
  );
}

function UnifiedLine({
  line,
  side,
  lineNo,
  selected,
  tokens,
  dark,
  onSelect,
}: {
  line: UnifiedDiffLine;
  side: Side;
  lineNo: number | null;
  selected: boolean;
  tokens?: TokenNode[];
  dark: boolean;
  onSelect: (lineNo: number, shiftKey: boolean) => void;
}) {
  const clickable = lineNo !== null;
  const prefix = line.type === "added" ? "+" : line.type === "removed" ? "-" : " ";
  return (
    <div
      data-git-diff-line={clickable ? side : undefined}
      data-line-number={lineNo ?? undefined}
      onClick={clickable ? (event) => onSelect(lineNo, event.shiftKey) : undefined}
      style={{
        display: "flex",
        alignItems: "stretch",
        minWidth: "100%",
        width: "max-content",
        background: lineBackground(line.type),
        borderLeft: `2px solid ${line.type === "added" ? ADDED_BORDER : line.type === "removed" ? REMOVED_BORDER : "transparent"}`,
        boxShadow: selected ? "inset 0 0 0 1px var(--accent)" : undefined,
        cursor: clickable ? "pointer" : "default",
      }}
    >
      <span style={{ ...LINE_NUMBER_STYLE, width: 42, minWidth: 42 }}>{line.type === "removed" ? line.oldLineNo ?? "" : ""}</span>
      <span style={{ ...LINE_NUMBER_STYLE, width: 42, minWidth: 42 }}>{line.type === "removed" ? "" : line.newLineNo ?? ""}</span>
      <span
        style={{
          minWidth: 14,
          padding: "0 4px",
          userSelect: "none",
          fontWeight: 600,
          color: line.type === "added" ? ADDED_BORDER : line.type === "removed" ? REMOVED_BORDER : "var(--text-dim)",
        }}
      >
        {prefix}
      </span>
      <span style={{ flexShrink: 0, paddingRight: 8, whiteSpace: "pre", color: "var(--text)" }}>
        {tokens ? <TokenSpans tokens={tokens} dark={dark} /> : line.text || "\u00a0"}
      </span>
    </div>
  );
}

function GapRow({ count }: { count: number | null }) {
  const { t } = useI18n();
  return (
    <div
      style={{
        ...CODE_STYLE,
        padding: "2px 16px",
        color: "var(--text-dim)",
        background: "var(--bg-panel)",
        fontSize: 11,
        borderTop: "1px solid var(--border)",
        borderBottom: "1px solid var(--border)",
      }}
    >
      {count === null ? "⋯" : `⋯ ${diffGapLabel(count, t)}`}
    </div>
  );
}

/** Every line of one layout that can be named by a reference, in display order. */
function selectableLines(file: SplitDiffFile | null, layout: GitDiffLayout): Selectable[] {
  if (!file) return [];
  if (layout === "split") {
    return file.rows.flatMap((row): Selectable[] => row.type !== "line"
      ? []
      : [
          ...(row.left.lineNo !== null ? [{ side: "old" as const, lineNo: row.left.lineNo }] : []),
          ...(row.right.lineNo !== null ? [{ side: "new" as const, lineNo: row.right.lineNo }] : []),
        ]);
  }
  return unifiedDiffLines(file).flatMap((line): Selectable[] => {
    if (line.type === "gap") return [];
    if (line.type === "removed") {
      return line.oldLineNo === null ? [] : [{ side: "old", lineNo: line.oldLineNo }];
    }
    return line.newLineNo === null ? [] : [{ side: "new", lineNo: line.newLineNo }];
  });
}

/**
 * A commit file's patch in one of two shapes: side by side (a removed line and
 * the added line that replaces it share a row, long lines wrap) or unified (one
 * column, unchanged lines once, the way the file viewer draws a diff).
 *
 * A click on a line copies its reference — the commit, the path and the line
 * number of the side clicked (a removed line has only its old number). A
 * shift-click extends the reference to a range on the same side.
 */
export function GitDiffView({ patch, path, shortSha, layout, onCopyReference }: Props) {
  const { t } = useI18n();
  const { isDark } = useTheme();
  const [selection, setSelection] = useState<Selection | null>(null);

  const file = useMemo(() => parseUnifiedPatch(patch)?.[0] ?? null, [patch]);
  const unified = useMemo(() => (file ? unifiedDiffLines(file) : []), [file]);
  // The grammar loads in a chunk of its own (lib/prism-languages.ts); until it
  // is there, and past the line cap, the diff renders as plain text.
  const language = useMemo(() => languageForPath(path), [path]);
  const prismReady = usePrismLanguage(language, language !== "text");
  const tokens = useMemo(() => {
    if (!file || !prismReady || language === "text" || file.rows.length > DIFF_HIGHLIGHT_MAX_LINES) return null;
    return highlightGitDiff(file, language);
  }, [file, language, prismReady]);
  const lineTokens = (side: Side, lineNo: number | null) => (tokens && lineNo !== null ? tokens[side].get(lineNo) : undefined);
  const selectables = useMemo(() => selectableLines(file, layout), [file, layout]);
  const indexByKey = useMemo(
    () => new Map(selectables.map((line, index) => [lineKey(line.side, line.lineNo), index])),
    [selectables],
  );

  const bounds = useMemo(() => {
    if (!selection) return null;
    return {
      side: selection.side,
      from: Math.min(selection.anchor, selection.head),
      to: Math.max(selection.anchor, selection.head),
    };
  }, [selection]);

  const isSelected = (side: Side, lineNo: number | null) => {
    if (!bounds || bounds.side !== side || lineNo === null) return false;
    const index = indexByKey.get(lineKey(side, lineNo));
    return index !== undefined && index >= bounds.from && index <= bounds.to;
  };

  const handleLineClick = (side: Side, lineNo: number, shiftKey: boolean) => {
    const index = indexByKey.get(lineKey(side, lineNo));
    if (index === undefined) return;
    const next: Selection = shiftKey && selection?.side === side
      ? { side, anchor: selection.anchor, head: index }
      : { side, anchor: index, head: index };
    setSelection(next);
    const from = Math.min(next.anchor, next.head);
    const to = Math.max(next.anchor, next.head);
    const range = selectables.slice(from, to + 1).filter((line) => line.side === side);
    if (range.length === 0) return;
    onCopyReference(formatGitLineReference({
      shortSha,
      path,
      startLine: range[0].lineNo,
      endLine: range[range.length - 1].lineNo,
    }));
  };

  if (!file) {
    return (
      <div style={{ ...CODE_STYLE, padding: "12px 16px", color: "var(--text-dim)", fontSize: 12 }}>
        {t("git.noTextualChanges")}
      </div>
    );
  }

  if (layout === "split") {
    return (
      <div style={{ ...CODE_STYLE, minWidth: "100%" }}>
        {file.rows.map((row, index) => {
          if (row.type === "hunk") return null;
          if (row.type === "gap") return <GapRow key={`gap-${index}`} count={row.count} />;
          return (
            <div key={`row-${index}`} style={{ display: "flex", alignItems: "stretch" }}>
              <SplitCell
                cell={row.left}
                side="old"
                selected={isSelected("old", row.left.lineNo)}
                tokens={lineTokens("old", row.left.lineNo)}
                dark={isDark}
                onSelect={(lineNo, shiftKey) => handleLineClick("old", lineNo, shiftKey)}
              />
              <SplitCell
                cell={row.right}
                side="new"
                selected={isSelected("new", row.right.lineNo)}
                tokens={lineTokens("new", row.right.lineNo)}
                dark={isDark}
                onSelect={(lineNo, shiftKey) => handleLineClick("new", lineNo, shiftKey)}
              />
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div style={{ ...CODE_STYLE, width: "max-content", minWidth: "100%" }}>
      {unified.map((line, index) => {
        if (line.type === "gap") return <GapRow key={`gap-${index}`} count={line.count} />;
        const side: Side = line.type === "removed" ? "old" : "new";
        const lineNo = line.type === "removed" ? line.oldLineNo : line.newLineNo;
        return (
          <UnifiedLine
            key={`line-${index}`}
            line={line}
            side={side}
            lineNo={lineNo}
            selected={isSelected(side, lineNo)}
            tokens={lineTokens(side, lineNo)}
            dark={isDark}
            onSelect={(selectedLineNo, shiftKey) => handleLineClick(side, selectedLineNo, shiftKey)}
          />
        );
      })}
    </div>
  );
}
