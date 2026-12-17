/**
 * The footer's view of a checkout's branch: how far it is from its upstream, and whether
 * anything is uncommitted. Client-safe: the parse and the state a field shows are pure, so
 * they are testable without git. Reading it is in `lib/git-branch-status-server.ts`.
 */

export interface GitBranchStatus {
  /** False outside a repository: the footer then shows no state. */
  isGitRepository: boolean;
  /** The checked-out branch; null when HEAD is detached. */
  branch: string | null;
  detached: boolean;
  /** Any staged, unstaged or untracked change (`git status --untracked-files=normal`). */
  dirty: boolean;
  /** The remote-tracking branch this one follows, else null. */
  upstream: string | null;
  ahead: number;
  behind: number;
}

export const NO_BRANCH_STATUS: GitBranchStatus = {
  isGitRepository: false,
  branch: null,
  detached: false,
  dirty: false,
  upstream: null,
  ahead: 0,
  behind: 0,
};

/**
 * Parse `git status --porcelain=v2 --branch`. Only the branch headers and "is there any
 * entry" matter: paths are not read, so a path holding any character cannot confuse it.
 */
export function parseGitBranchStatus(output: string): GitBranchStatus {
  let branch: string | null = null;
  let detached = false;
  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  let dirty = false;
  for (const line of output.split("\n")) {
    if (!line) continue;
    if (line.startsWith("# ")) {
      const head = /^# branch\.head (.*)$/.exec(line);
      if (head) {
        const name = head[1].trim();
        if (name === "(detached)") detached = true;
        else branch = name || null;
        continue;
      }
      const tracking = /^# branch\.upstream (.*)$/.exec(line);
      if (tracking) {
        upstream = tracking[1].trim() || null;
        continue;
      }
      const distance = /^# branch\.ab \+(\d+) -(\d+)$/.exec(line);
      if (distance) {
        ahead = Number(distance[1]);
        behind = Number(distance[2]);
      }
      continue;
    }
    dirty = true;
  }
  return { isGitRepository: true, branch, detached, dirty, upstream, ahead, behind };
}

/** What a branch cell's badge says, in the order the states are told apart. */
export type BranchStateTone = "dirty" | "diverged" | "ahead" | "behind" | "synced" | "local";

export interface BranchStateShape {
  tone: BranchStateTone;
  /** The badge's text: a dot, arrows with their counts, a check, or a dash. */
  marker: string;
}

/**
 * The one marker the footer shows for a branch. Uncommitted work comes first (it matters
 * whatever the remote says), then divergence, then the direction of travel; a branch with
 * no upstream can only be reported as local.
 */
export function branchStateShape(status: GitBranchStatus): BranchStateShape {
  if (status.dirty) return { tone: "dirty", marker: "●" };
  if (status.ahead > 0 && status.behind > 0) return { tone: "diverged", marker: `↑${status.ahead}↓${status.behind}` };
  if (status.ahead > 0) return { tone: "ahead", marker: `↑${status.ahead}` };
  if (status.behind > 0) return { tone: "behind", marker: `↓${status.behind}` };
  if (!status.upstream) return { tone: "local", marker: "∅" };
  return { tone: "synced", marker: "✓" };
}
