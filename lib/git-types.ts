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
  /** Stable ref name, even when Git disambiguates the short name. */
  fullName: string;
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
  /** Opaque identity shared by this repository's linked worktrees. */
  repositoryKey: string | null;
  /** Short branch name to use as the compare base unless overridden. */
  defaultCompareBase: string | null;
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

/** One end of a comparison: a branch name (or "HEAD") and where it points. */
export interface GitRangeRef {
  ref: string;
  sha: string;
  shortSha: string;
}

/** What the second side of a comparison changed since it diverged from a base. */
export interface GitRangeResponse {
  supported: boolean;
  reason?: "not-a-repository" | "not-found" | "no-merge-base" | "unavailable";
  base?: GitRangeRef;
  /** The side compared against the base: the branch asked for, else HEAD. */
  target?: GitRangeRef;
  /** Where the comparison starts: the base's and the target's common ancestor. */
  mergeBase?: string;
  /** Commits on the target that the base lacks. */
  ahead?: number;
  /** Commits on the base that the target lacks. */
  behind?: number;
  files?: GitCommitFile[];
  additions?: number;
  deletions?: number;
}

export interface GitCommitFileDiffResponse {
  supported: boolean;
  patch?: string;
  reason?: "not-a-repository" | "not-found" | "binary" | "too-large";
}
