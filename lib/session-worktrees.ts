import type { SessionInfo } from "./types";

export type SessionWorktreeAction = "archive" | "delete";

export interface SessionWorktree {
  path: string;
  root: string;
  sessionIds: string[];
}

export type RunSessionWorktreeAction = (
  action: SessionWorktreeAction,
  sessions: readonly SessionInfo[],
  apply: () => Promise<readonly string[]>,
) => Promise<void>;

/** Check Git's current list; catalogue metadata can still name a removed checkout. */
export async function findSessionWorktrees(sessions: readonly SessionInfo[]): Promise<SessionWorktree[]> {
  const idsByCwd = new Map<string, string[]>();
  for (const session of sessions) {
    if (!session.isWorktree || session.transient) continue;
    const ids = idsByCwd.get(session.cwd) ?? [];
    ids.push(session.id);
    idsByCwd.set(session.cwd, ids);
  }
  const byPath = new Map<string, SessionWorktree>();
  for (const [cwd, ids] of idsByCwd) {
    const response = await fetch(`/api/worktrees?cwd=${encodeURIComponent(cwd)}`, { cache: "no-store" });
    // In particular, a vanished cwd may still be grouped under its repository.
    if (response.status === 403) continue;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { projectRoot, currentWorktreePath, worktrees } = await response.json() as {
      projectRoot: string;
      currentWorktreePath: string | null;
      worktrees: Array<{ path: string; isMain: boolean }>;
    };
    if (!currentWorktreePath || !worktrees.some(({ path, isMain }) => path === currentWorktreePath && isMain === false)) continue;
    const checkout = byPath.get(currentWorktreePath) ?? { path: currentWorktreePath, root: projectRoot, sessionIds: [] };
    checkout.sessionIds.push(...ids);
    byPath.set(checkout.path, checkout);
  }
  return [...byPath.values()];
}
