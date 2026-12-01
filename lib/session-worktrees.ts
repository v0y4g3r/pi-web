import type { SessionInfo } from "./types";
import type { WorktreeRemovalPreview } from "./worktree";

export type SessionWorktreeAction = "archive" | "delete";

export interface SessionWorktree {
  path: string;
  root: string;
  sessionIds: string[];
  /** Absent for Delete; null means Archive could not inspect the checkout. */
  removalPreview?: WorktreeRemovalPreview | null;
}

export type ConfirmedWorktreeRemoval = Pick<SessionWorktree, "path" | "root" | "sessionIds"> & { force: boolean };

export type RunSessionWorktreeAction = (
  action: SessionWorktreeAction,
  sessions: readonly SessionInfo[],
  apply: () => Promise<readonly string[]>,
) => Promise<void>;

/** Check Git's current list; catalogue metadata can still name a removed checkout. */
export async function findSessionWorktrees(sessions: readonly SessionInfo[], action: SessionWorktreeAction): Promise<SessionWorktree[]> {
  const idsByCwd = new Map<string, string[]>();
  for (const session of sessions) {
    if (!session.isWorktree || session.transient) continue;
    const ids = idsByCwd.get(session.cwd) ?? [];
    ids.push(session.id);
    idsByCwd.set(session.cwd, ids);
  }
  const byPath = new Map<string, SessionWorktree>();
  for (const [cwd, ids] of idsByCwd) {
    const params = new URLSearchParams({ cwd });
    if (action === "archive") params.set("removalPreview", "1");
    const response = await fetch(`/api/worktrees?${params}`, { cache: "no-store" });
    // In particular, a vanished cwd may still be grouped under its repository.
    if (response.status === 403) continue;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { projectRoot, currentWorktreePath, worktrees, removalPreview } = await response.json() as {
      projectRoot: string;
      currentWorktreePath: string | null;
      worktrees: Array<{ path: string; isMain: boolean }>;
      removalPreview?: WorktreeRemovalPreview | null;
    };
    if (!currentWorktreePath || !worktrees.some(({ path, isMain }) => path === currentWorktreePath && isMain === false)) continue;
    const checkout: SessionWorktree = byPath.get(currentWorktreePath) ?? { path: currentWorktreePath, root: projectRoot, sessionIds: [] };
    if (action === "archive") checkout.removalPreview = removalPreview ?? null;
    checkout.sessionIds.push(...ids);
    byPath.set(checkout.path, checkout);
  }
  return [...byPath.values()];
}
