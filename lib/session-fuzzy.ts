// Pure helpers for the chat input's # session autocomplete. Mirrors the @ file
// autocomplete (lib/file-fuzzy.ts): a `#` at line start or after whitespace
// opens the picker, entries are ranked by ID / name / first message / cwd, and
// picking one adds a session reference to the composer
// (lib/session-reference-target.ts), which the server quotes at send time.

import { isHiddenRelation } from "./session-family";
import type { SessionInfo } from "@/lib/types";

export interface HashQueryMatch {
  /** Index of the "#" character in the text */
  start: number;
  /** Text typed after the "#"; may be empty */
  query: string;
}

/**
 * Detect a # session token immediately before the cursor. The # must be at the
 * start of the text or preceded by whitespace (the same rule as the @ file
 * token), so Markdown headings never trigger: `# ` and `## foo` are headings,
 * and the menu closes as soon as the hashes are followed by a space.
 *
 * Once the query has begun it may hold spaces, so several words narrow the list
 * (#1716 asked for the sidebar's multi-word search): `#agent harness` stays one
 * token, while a space right after the `#` is still a heading. A later `#` after
 * whitespace starts a token of its own: `see #1801 and #agent` searches
 * "agent", not "1801 and #agent".
 */
export function extractHashQuery(textBeforeCursor: string): HashQueryMatch | null {
  // One line only: a token never spans a line break, nor a later ` #`.
  const token = /(?:^|\s)#((?:(?!\s#)[^\n])*)$/.exec(textBeforeCursor);
  if (!token) return null;
  const query = token[1];
  // `# `, `## `, `### ` … is a Markdown heading: a space right after the
  // hashes is the title being typed, not a session search.
  if (/^#*\s/.test(query)) return null;
  return {
    start: textBeforeCursor.length - (query.length + 1),
    query,
  };
}

export const HASH_RESULT_LIMIT = 20;

function scoreSession(session: SessionInfo, lowerQuery: string): number {
  const id = session.id.toLowerCase();
  const name = (session.name ?? "").toLowerCase();
  const firstMessage = session.firstMessage.toLowerCase();
  const cwdBase = (session.cwd.split(/[\\/]/).pop() ?? session.cwd).toLowerCase();
  if (name === lowerQuery) return 100;
  if (name.startsWith(lowerQuery)) return 80;
  if (firstMessage.startsWith(lowerQuery)) return 70;
  if (id.startsWith(lowerQuery)) return 60;
  if (name.includes(lowerQuery)) return 50;
  if (firstMessage.includes(lowerQuery)) return 40;
  if (cwdBase.startsWith(lowerQuery)) return 30;
  if (cwdBase.includes(lowerQuery)) return 20;
  if (id.includes(lowerQuery)) return 10;
  return 0;
}

/** A full ID identifies one session. Otherwise prefer the current project and
 *  rank by ID, name, first message and cwd (or recency for an empty query). */
export function filterSessionEntries(
  sessions: SessionInfo[],
  query: string,
  limit: number = HASH_RESULT_LIMIT,
  currentRoot?: string,
): SessionInfo[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const inProject = (session: SessionInfo) => !!currentRoot && (session.projectRoot ?? session.cwd) === currentRoot;
  if (!terms.length) {
    return [...sessions]
      .sort((a, b) => Number(inProject(b)) - Number(inProject(a)) || b.modified.localeCompare(a.modified))
      .slice(0, limit);
  }
  if (terms.length === 1) {
    const exactId = sessions.find((session) => session.id.toLowerCase() === terms[0]);
    if (exactId) return [exactId].slice(0, limit);
  }
  const scored = sessions
    .map((session) => {
      let score = 0;
      for (const term of terms) {
        const termScore = scoreSession(session, term);
        // A word that matches nothing drops the session: the words narrow together.
        if (termScore === 0) return { session, score: 0 };
        score += termScore;
      }
      return { session, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) =>
      Number(inProject(b.session)) - Number(inProject(a.session))
      || b.score - a.score
      || b.session.modified.localeCompare(a.session.modified));
  return scored.slice(0, limit).map((entry) => entry.session);
}

export interface SessionMentionRow {
  session: SessionInfo;
  depth: number;
}

type MentionNode = { session: SessionInfo; children: MentionNode[] };

/** Lay out ranked matches under their actual parents, inserting only the ancestors needed for context. */
export function groupSessionMatches(sessions: readonly SessionInfo[], ranked: readonly SessionInfo[]): SessionMentionRow[] {
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const nodes = new Map<string, MentionNode>();
  const roots: MentionNode[] = [];
  for (const match of ranked) {
    const path: SessionInfo[] = [];
    const visited = new Set<string>();
    let current: SessionInfo | undefined = match;
    while (current && !nodes.has(current.id) && !visited.has(current.id)) {
      path.push(current);
      visited.add(current.id);
      const relation: SessionInfo["relation"] = current.relation;
      current = isHiddenRelation(relation) ? byId.get(relation.parentSessionId) : undefined;
    }
    // Missing or cyclic parent links must not hide a selectable match.
    let children = (current && nodes.get(current.id)?.children) || roots;
    for (const session of path.reverse()) {
      const node: MentionNode = { session, children: [] };
      nodes.set(session.id, node);
      children.push(node);
      children = node.children;
    }
  }
  return flattenMentionTree(roots);
}

function flattenMentionTree(roots: MentionNode[]): SessionMentionRow[] {
  const rows: SessionMentionRow[] = [];
  const pending = roots.map((node) => ({ node, depth: 0 })).reverse();
  while (pending.length > 0) {
    const { node, depth } = pending.pop()!;
    rows.push({ session: node.session, depth });
    for (let i = node.children.length - 1; i >= 0; i--) {
      pending.push({ node: node.children[i], depth: depth + 1 });
    }
  }
  return rows;
}
