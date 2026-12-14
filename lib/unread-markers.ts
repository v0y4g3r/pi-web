// Main-session completions and reads are shared through session UI state.
// Manual unread marks and family members' results stay in localStorage.
// Both use the server's clock so a read on one browser clears covered dots
// everywhere, but a page left unattended does not acknowledge anything.
// Client-safe.

import { isHiddenRelation } from "./session-family";
import type { SessionUiState } from "./session-ui-state-shared";
import type { SessionInfo } from "./types";

export const UNREAD_SESSIONS_STORAGE_KEY = "pi-web:unread-session-ids";

/** Server epoch ms. Older clients could advance `at` on a successful subagent retry without changing `problemAt`. */
export type UnreadMark = number | { at: number; problemAt: number };
export type UnreadMarks = ReadonlyMap<string, UnreadMark>;

export interface UnreadSessionIds {
  ids: ReadonlySet<string>;
  problemIds: ReadonlySet<string>;
}

type MemberResult = { at: number; problem: boolean };

function markTime(mark: UnreadMark): number {
  return typeof mark === "number" ? mark : mark.at;
}

function problemTime(mark: UnreadMark | undefined): number | undefined {
  return typeof mark === "object" ? mark.problemAt : undefined;
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * localStorage holds numeric marks or `{ at, problemAt }` per id. The id list older
 * builds wrote reads with markedAt 0, so any read clears it. A malformed value
 * (an interrupted write, another client) means no markers.
 */
export function parseUnreadMarks(raw: string | null): Map<string, UnreadMark> {
  const marks = new Map<string, UnreadMark>();
  if (!raw) return marks;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return marks;
  }
  if (Array.isArray(parsed)) {
    for (const id of parsed) if (typeof id === "string") marks.set(id, 0);
  } else if (typeof parsed === "object" && parsed !== null) {
    for (const [id, mark] of Object.entries(parsed as Record<string, unknown>)) {
      if (isTime(mark)) {
        marks.set(id, mark);
      } else if (mark && typeof mark === "object" && "at" in mark && "problemAt" in mark
        && isTime(mark.at) && isTime(mark.problemAt) && mark.problemAt <= mark.at) {
        marks.set(id, { at: mark.at, problemAt: mark.problemAt });
      }
    }
  }
  return marks;
}

/** Null when there is nothing to keep: the key is removed. */
export function serializeUnreadMarks(marks: UnreadMarks): string | null {
  if (marks.size === 0) return null;
  return JSON.stringify(Object.fromEntries(marks));
}

/** `previous` itself while `next` holds the same markers: an adoption must not re-render, or write back. */
export function sameMarksOr(previous: Map<string, UnreadMark>, next: Map<string, UnreadMark>): Map<string, UnreadMark> {
  if (previous.size !== next.size) return next;
  for (const [id, mark] of next) {
    const before = previous.get(id);
    if (before === undefined || markTime(before) !== markTime(mark) || problemTime(before) !== problemTime(mark)) return next;
  }
  return previous;
}

/** Keep an older unread failure even if a previous version also marked a successful retry. */
export function withoutSubagentSuccessMarks(marks: Map<string, UnreadMark>, sessions: readonly SessionInfo[]): Map<string, UnreadMark> {
  if (marks.size === 0) return marks;
  let next: Map<string, UnreadMark> | undefined;
  for (const { id, relation } of sessions) {
    if (relation?.kind !== "subagent") continue;
    const mark = marks.get(id);
    if (typeof mark === "number") {
      (next ??= new Map(marks)).delete(id);
    } else if (mark && mark.at !== mark.problemAt) {
      (next ??= new Map(marks)).set(id, { at: mark.problemAt, problemAt: mark.problemAt });
    }
  }
  return next ?? marks;
}

/**
 * Another tab's write of the markers (the storage event, which fires only in
 * the tabs that did not write) replaces this tab's set; another key's write,
 * or the same markers, changes nothing.
 */
export function applyUnreadMarksStorageEvent(
  event: Pick<StorageEvent, "key" | "newValue">,
  setUnreadMarks: (update: (prev: Map<string, UnreadMark>) => Map<string, UnreadMark>) => void,
): void {
  if (event.key !== null && event.key !== UNREAD_SESSIONS_STORAGE_KEY) return;
  setUnreadMarks((prev) => sameMarksOr(prev, parseUnreadMarks(event.newValue)));
}

/** Whether a read covers the marker: someone saw the session at or after the marker was set. */
export function isMarkRead(markedAt: number, readAt: number | undefined): boolean {
  return readAt !== undefined && readAt >= markedAt;
}

/** The markers no read covers; `marks` itself when every one stays. */
export function withoutReadMarks<T extends UnreadMarks>(marks: T, readAt: Readonly<Record<string, number>> | undefined): T | Map<string, UnreadMark> {
  if (!readAt || marks.size === 0) return marks;
  let next: Map<string, UnreadMark> | null = null;
  for (const [id, mark] of marks) {
    const read = Object.hasOwn(readAt, id) ? readAt[id] : undefined;
    if (isMarkRead(markTime(mark), read)) {
      (next ??= new Map(marks)).delete(id);
    } else if (typeof mark === "object" && isMarkRead(mark.problemAt, read)) {
      (next ??= new Map(marks)).set(id, mark.at);
    }
  }
  return next ?? marks;
}

/** The ids the rows show as unread. */
export function unreadIdsOf(marks: UnreadMarks, readAt: Readonly<Record<string, number>> | undefined): Set<string> {
  return new Set(withoutReadMarks(marks, readAt).keys());
}

/** Shared dots are derived, never copied into the browser's local marks. */
export function unreadCompletionIds(
  sessions: readonly SessionInfo[],
  state: SessionUiState,
  running: ReadonlySet<string>,
  awaitingReports: ReadonlySet<string>,
): Set<string> {
  const { completedAt, readAt } = state;
  const ids = new Set<string>();
  if (!completedAt) return ids;
  for (const { id, relation } of sessions) {
    if (!Object.hasOwn(completedAt, id) || isHiddenRelation(relation) || running.has(id) || awaitingReports.has(id)) continue;
    const at = completedAt[id];
    if (isMarkRead(at, readAt?.[id]) || isMarkRead(at, state.sessions[id]?.archivedAt)) continue;
    ids.add(id);
  }
  return ids;
}

export function unreadProblemIdsOf(marks: UnreadMarks, readAt: Readonly<Record<string, number>> | undefined): Set<string> {
  const ids = new Set<string>();
  for (const [id, mark] of withoutReadMarks(marks, readAt)) {
    if (typeof mark === "object") ids.add(id);
  }
  return ids;
}

export function unreadMemberResult(relation: SessionInfo["relation"]): MemberResult | undefined {
  const subagentResult = relation?.kind === "subagent" ? relation.result : undefined;
  const problem = subagentResult?.status === "failed" || subagentResult?.status === "aborted";
  const timestamp = problem ? subagentResult.completedAt
    : relation?.kind === "side" ? relation.lastReplyAt : undefined;
  if (timestamp === undefined) return;
  const at = Date.parse(timestamp);
  return Number.isFinite(at) ? { at, problem } : undefined;
}

/** New recorded results worth marking unread, even when the running poll missed the task. */
export function newMemberResults(
  sessions: readonly SessionInfo[],
  since: number,
  observed: ReadonlyMap<string, number>,
): Map<string, MemberResult> {
  const completed = new Map<string, MemberResult>();
  for (const { id, relation } of sessions) {
    const unread = unreadMemberResult(relation);
    if (unread && unread.at > (observed.get(id) ?? since)) completed.set(id, unread);
  }
  return completed;
}

export function markMemberResult(previous: UnreadMark | undefined, result: MemberResult): UnreadMark {
  const at = previous === undefined ? result.at : Math.max(markTime(previous), result.at);
  const before = problemTime(previous);
  const problemAt = result.problem ? Math.max(before ?? result.at, result.at) : before;
  return problemAt === undefined ? at : { at, problemAt };
}

/**
 * The time for a marker the user sets by hand (Mark as unread, a fork's copy):
 * now on the server's clock, but after the session's last read, which the
 * estimate of the server's clock may not be. A later read still clears it.
 */
export function manualMarkTime(serverNow: number, readAt: number | undefined): number {
  return readAt === undefined ? serverNow : Math.max(serverNow, readAt + 1);
}

/**
 * Whether opening or returning to a session should record a read: this
 * browser marked it, a run of it finished here while nobody was looking
 * (`pending`), it was never read, or it changed since its last read. A
 * session that has not changed since is not written again.
 */
export function needsRead(input: {
  readAt: number | undefined;
  modifiedMs: number | undefined;
  marked: boolean;
  pending: boolean;
}): boolean {
  if (input.marked || input.pending || input.readAt === undefined) return true;
  return input.modifiedMs !== undefined && input.modifiedMs > input.readAt;
}

/** This page's estimate of the server's clock, from the running poll's `serverNow`. */
export interface ServerClock {
  /** One poll's answer: the server's time, and this page's before the request and after the answer. */
  note(serverNow: number, sentAt: number, receivedAt: number): void;
  /** `clientMs` (default: now) on the server's clock. Before any poll, the two clocks are taken as one. */
  toServer(clientMs?: number): number;
}

export function createServerClock(clientNow: () => number = Date.now): ServerClock {
  let offset = 0;
  return {
    note(serverNow, sentAt, receivedAt) {
      if (!isTime(serverNow) || !Number.isFinite(sentAt) || !Number.isFinite(receivedAt)) return;
      offset = serverNow - (sentAt + receivedAt) / 2;
    },
    toServer(clientMs = clientNow()) {
      return clientMs + offset;
    },
  };
}
