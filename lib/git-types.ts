export type GitFileStatusKind =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "untracked"
  | "conflict";

export interface GitFileStatus {
  filePath: string;
  status: GitFileStatusKind;
  code: "M" | "A" | "D" | "R" | "U" | "C";
  indexStatus: string;
  worktreeStatus: string;
}

export interface GitStatusResponse {
  isGitRepository: boolean;
  repositoryRoot: string | null;
  files: GitFileStatus[];
  additions: number;
  deletions: number;
}

export interface GitFileDiffResponse {
  supported: boolean;
  status?: GitFileStatusKind;
  patch?: string;
}

/** One commit of the history window's list, as `git log` reports it. */
export interface GitCommitSummary {
  sha: string;
  shortSha: string;
  parents: string[];
  author: string;
  authorEmail: string;
  /** Author date, ISO 8601 (`%aI`). */
  date: string;
  subject: string;
  /** Decorations as `%D` prints them: "HEAD -> main", "origin/main", "tag: v1". */
  refs: string[];
}

export interface GitBranchRef {
  /** Short name: "main", "origin/main". */
  name: string;
  current: boolean;
  remote: boolean;
  shortSha: string;
}

/** How much history `/api/git/log` was asked for. */
export type GitLogScope =
  | { kind: "current" }
  | { kind: "all" }
  | { kind: "branch"; name: string };

export interface GitLogResponse {
  isGitRepository: boolean;
  repositoryRoot: string | null;
  /** null on an unborn or detached HEAD. */
  currentBranch: string | null;
  headSha: string | null;
  branches: GitBranchRef[];
  commits: GitCommitSummary[];
  /** More commits exist below the ones returned. */
  hasMore: boolean;
}

/** One file in a commit's change set, diffed against its first parent. */
export interface GitCommitFile {
  /** Repository-relative, POSIX separators. */
  path: string;
  /** Set for a rename or copy. */
  oldPath?: string;
  status: "added" | "modified" | "deleted" | "renamed" | "copied";
  code: "A" | "M" | "D" | "R" | "C";
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface GitCommitDetail {
  sha: string;
  shortSha: string;
  parents: string[];
  author: string;
  authorEmail: string;
  date: string;
  commitDate: string;
  subject: string;
  body: string;
  files: GitCommitFile[];
}

export interface GitCommitResponse {
  supported: boolean;
  commit?: GitCommitDetail;
  reason?: "not-a-repository" | "not-found" | "unavailable";
}

export interface GitCommitFileDiffResponse {
  supported: boolean;
  patch?: string;
  reason?: "not-a-repository" | "not-found" | "binary" | "too-large";
}
