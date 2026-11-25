import { createHash } from "node:crypto";
import { findRepositoryRoot, GIT_MAX_BUFFER, runGit } from "./git-exec";
import {
  mergeGitCommitFiles,
  parseGitBranchRefs,
  parseGitLog,
  parseGitNameStatus,
  parseGitNumstat,
} from "./git-log-parse";
import type {
  GitBranchRef,
  GitCommitDetail,
  GitCommitFile,
  GitCommitFileDiffResponse,
  GitCommitResponse,
  GitLogResponse,
  GitLogScope,
} from "./git-types";

/** git's empty tree: the first parent of a root commit. */
const EMPTY_TREE_SHA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const LOG_FORMAT = "%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s%x1f%D";
const SHOW_FORMAT = "%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%cI%x1f%s%x1f%b";
const FIELD = "\u001f";
/** A commit id as the client may name one; anything else never reaches git. */
const SHA_PATTERN = /^[0-9a-f]{7,40}$/i;
/** One file's patch is a panel, not a download. */
const DIFF_MAX_BUFFER = 4 * 1024 * 1024;

export function isCommitSha(value: string): boolean {
  return SHA_PATTERN.test(value);
}

const NO_REPOSITORY: GitLogResponse = {
  isGitRepository: false,
  repositoryRoot: null,
  repositoryKey: null,
  defaultCompareBase: null,
  currentBranch: null,
  headSha: null,
  branches: [],
  commits: [],
  hasMore: false,
};

interface GitLogRequest {
  limit: number;
  skip: number;
  scope: GitLogScope;
}

async function readHead(repositoryRoot: string): Promise<{ currentBranch: string | null; headSha: string | null }> {
  const [branch, sha] = await Promise.all([
    // symbolic-ref answers on an unborn branch too, and fails when detached.
    runGit(repositoryRoot, ["symbolic-ref", "--short", "-q", "HEAD"]).catch(() => ""),
    runGit(repositoryRoot, ["rev-parse", "--verify", "-q", "HEAD"]).catch(() => ""),
  ]);
  return {
    currentBranch: branch.trim() || null,
    headSha: sha.trim() || null,
  };
}

export async function readBranches(repositoryRoot: string): Promise<GitBranchRef[]> {
  try {
    const output = await runGit(repositoryRoot, [
      // Range requests use these short names, so they must still resolve to the
      // same refs if the repository turned off ambiguity warnings.
      "-c", "core.warnAmbiguousRefs=true", "for-each-ref",
      "--format=%(refname:short)%09%(HEAD)%09%(objectname:short)%09%(refname)",
      "refs/heads",
      "refs/remotes",
    ]);
    return parseGitBranchRefs(output);
  } catch {
    return [];
  }
}

/**
 * The revision git log starts from. A requested branch is only passed when the
 * repository listed it: the browser never hands git an arbitrary revision.
 */
function revisionArgs(scope: GitLogScope, branches: readonly GitBranchRef[]): string[] {
  if (scope.kind === "all") return ["--all"];
  if (scope.kind === "branch" && branches.some((branch) => branch.name === scope.name)) {
    return [scope.name];
  }
  return ["HEAD"];
}

async function readRepositoryKey(root: string): Promise<string> {
  const commonDir = await runGit(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).catch(() => "");
  // Linked worktrees share this directory; the browser only needs its stable identity.
  return createHash("sha256").update(commonDir.replace(/\r?\n$/, "") || root).digest("hex");
}

export async function getGitLog(cwd: string, request: GitLogRequest): Promise<GitLogResponse> {
  const repositoryRoot = await findRepositoryRoot(cwd);
  if (!repositoryRoot) return NO_REPOSITORY;

  const [head, branches, repositoryKey] = await Promise.all([
    readHead(repositoryRoot), readBranches(repositoryRoot), readRepositoryKey(repositoryRoot),
  ]);
  let commits: ReturnType<typeof parseGitLog>;
  try {
    const output = await runGit(repositoryRoot, [
      "log",
      "--no-color",
      "--date-order",
      `--format=${LOG_FORMAT}`,
      `--max-count=${request.limit + 1}`,
      `--skip=${request.skip}`,
      ...revisionArgs(request.scope, branches),
    ]);
    commits = parseGitLog(output);
  } catch (error) {
    // An unborn HEAD has no history to log; a repository that has a commit and
    // still cannot log it is broken, and says so instead of "no commits".
    if (head.headSha !== null) throw error;
    commits = [];
  }
  const hasMore = commits.length > request.limit;
  return {
    isGitRepository: true,
    repositoryRoot,
    repositoryKey,
    defaultCompareBase: branches.find((branch) => branch.fullName === "refs/heads/main")?.name ?? null,
    currentBranch: head.currentBranch,
    headSha: head.headSha,
    branches,
    commits: hasMore ? commits.slice(0, request.limit) : commits,
    hasMore,
  };
}

interface CommitMeta {
  sha: string;
  shortSha: string;
  parents: string[];
  author: string;
  authorEmail: string;
  date: string;
  commitDate: string;
  subject: string;
  body: string;
}

async function readCommitMeta(repositoryRoot: string, sha: string): Promise<CommitMeta> {
  const output = await runGit(repositoryRoot, ["show", "-s", "--no-color", `--format=${SHOW_FORMAT}`, sha]);
  const [fullSha, shortSha, parents, author, authorEmail, date, commitDate, subject, ...rest] = output
    .replace(/\n$/, "")
    .split(FIELD);
  if (!fullSha || !shortSha) throw new Error("unreadable commit");
  return {
    sha: fullSha.trim(),
    shortSha,
    parents: parents ? parents.split(" ").filter(Boolean) : [],
    author,
    authorEmail,
    date,
    commitDate,
    subject,
    body: rest.join(FIELD).replace(/\s+$/, ""),
  };
}

/** The files between two commits (or a commit and the empty tree). */
export async function readDiffFiles(repositoryRoot: string, base: string, sha: string): Promise<GitCommitFile[]> {
  // A merge commit is diffed against its first parent (what it brought in), a
  // root commit against the empty tree, so one command serves every commit.
  const [nameStatus, numstat] = await Promise.all([
    runGit(repositoryRoot, ["diff", "-z", "--name-status", "-M", "--no-color", "--no-ext-diff", base, sha], GIT_MAX_BUFFER),
    runGit(repositoryRoot, ["diff", "-z", "--numstat", "-M", "--no-color", "--no-ext-diff", base, sha], GIT_MAX_BUFFER),
  ]);
  return mergeGitCommitFiles(parseGitNameStatus(nameStatus), parseGitNumstat(numstat));
}

export async function getGitCommit(cwd: string, sha: string): Promise<GitCommitResponse> {
  if (!isCommitSha(sha)) return { supported: false, reason: "not-found" };
  const repositoryRoot = await findRepositoryRoot(cwd);
  if (!repositoryRoot) return { supported: false, reason: "not-a-repository" };
  let meta: CommitMeta;
  try {
    meta = await readCommitMeta(repositoryRoot, sha);
  } catch {
    return { supported: false, reason: "not-found" };
  }
  const base = meta.parents[0] ?? EMPTY_TREE_SHA;
  let files: GitCommitDetail["files"];
  try {
    files = await readDiffFiles(repositoryRoot, base, meta.sha);
  } catch {
    // Its changes could not be read (an unreadable object, a diff past the
    // buffer): answer that, rather than "this commit changed nothing".
    return { supported: false, reason: "unavailable" };
  }
  return { supported: true, commit: { ...meta, files } };
}

/** A repository-relative path from the browser, or null when it names no path. */
export function normalizeRepositoryPath(value: string): string | null {
  const trimmed = value.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!trimmed) return null;
  if (trimmed.split("/").some((segment) => segment === "" || segment === "..")) return null;
  return trimmed;
}

function isBufferOverflow(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code ?? "";
  const signal = (error as { signal?: string } | undefined)?.signal ?? "";
  return code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" || signal === "SIGTERM";
}

export async function getGitCommitFileDiff(
  cwd: string,
  sha: string,
  filePath: string,
  oldPath?: string,
): Promise<GitCommitFileDiffResponse> {
  if (!isCommitSha(sha)) return { supported: false, reason: "not-found" };
  const relativePath = normalizeRepositoryPath(filePath);
  if (!relativePath) return { supported: false, reason: "not-found" };
  const previousPath = oldPath ? normalizeRepositoryPath(oldPath) : null;
  const repositoryRoot = await findRepositoryRoot(cwd);
  if (!repositoryRoot) return { supported: false, reason: "not-a-repository" };

  let base: string;
  try {
    const parents = (await runGit(repositoryRoot, ["show", "-s", "--format=%P", sha])).trim();
    base = parents.split(" ").filter(Boolean)[0] ?? EMPTY_TREE_SHA;
  } catch {
    return { supported: false, reason: "not-found" };
  }

  return readFilePatch(repositoryRoot, base, sha, relativePath, previousPath);
}

/**
 * One file's patch between two commits: both sides of a rename go to git as
 * pathspecs (a lone new path reads as an add), and only text hunks are shown.
 */
export async function readFilePatch(
  repositoryRoot: string,
  from: string,
  to: string,
  relativePath: string,
  previousPath: string | null,
): Promise<GitCommitFileDiffResponse> {
  let patch: string;
  try {
    patch = await runGit(
      repositoryRoot,
      [
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--unified=3",
        "-M",
        from,
        to,
        "--",
        ...(previousPath && previousPath !== relativePath ? [previousPath] : []),
        relativePath,
      ],
      DIFF_MAX_BUFFER,
    );
  } catch (error) {
    return { supported: false, reason: isBufferOverflow(error) ? "too-large" : "not-found" };
  }
  if (!patch.includes("\n@@ ") && !patch.startsWith("@@ ")) {
    // A binary file (or a path the commit does not touch) has no text hunks;
    // a pure rename has only its headers, which the panel still shows.
    if (patch.includes("Binary files")) return { supported: false, reason: "binary" };
    if (patch.includes("rename from ") || patch.includes("copy from ")) return { supported: true, patch };
    return { supported: false, reason: "not-found" };
  }
  return { supported: true, patch };
}
