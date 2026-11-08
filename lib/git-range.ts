import { findRepositoryRoot, runGit } from "./git-exec";
import {
  isCommitSha,
  normalizeRepositoryPath,
  readBranches,
  readDiffFiles,
  readFilePatch,
} from "./git-log";
import type { GitCommitFileDiffResponse, GitRangeRef, GitRangeResponse } from "./git-types";

interface ResolvedRange {
  repositoryRoot: string;
  /** The base as asked for, and the commit it points at. */
  base: GitRangeRef;
  /** The side under review: the branch asked for, or HEAD. */
  target: GitRangeRef;
  /** The common ancestor both ends are compared from. */
  from: string;
  ahead: number;
  behind: number;
}

/** Refs the browser may name: a branch the repository lists, or a full commit id. */
async function isKnownRef(repositoryRoot: string, value: string): Promise<boolean> {
  if (isCommitSha(value)) return true;
  const branches = await readBranches(repositoryRoot);
  return branches.some((branch) => branch.name === value);
}

async function readRef(repositoryRoot: string, ref: string, sha: string): Promise<GitRangeRef> {
  let shortSha = sha.slice(0, 7);
  try {
    shortSha = (await runGit(repositoryRoot, ["rev-parse", "--short", sha])).trim() || shortSha;
  } catch { /* the seven-character form still names it */ }
  return { ref, sha, shortSha };
}

async function readBranchName(repositoryRoot: string): Promise<string> {
  try {
    return (await runGit(repositoryRoot, ["symbolic-ref", "--short", "-q", "HEAD"])).trim() || "HEAD";
  } catch {
    return "HEAD";
  }
}

/**
 * Both ends of a comparison and the commit they share. The comparison starts
 * at the merge base — what the second side changed since the two diverged — so
 * commits made on the base meanwhile do not show up as its changes. A pair
 * with no common history answers so instead of a diff of two unrelated trees.
 *
 * The second side is the branch asked for, or the checked-out one (HEAD) when
 * the caller names none: `main` → `feature` compares two branches without
 * either having to be checked out.
 */
async function resolveRange(
  cwd: string,
  baseRef: string,
  targetRef: string | null,
): Promise<ResolvedRange | { reason: NonNullable<GitRangeResponse["reason"]> }> {
  const repositoryRoot = await findRepositoryRoot(cwd);
  if (!repositoryRoot) return { reason: "not-a-repository" };
  const baseName = baseRef.trim();
  if (!baseName || !(await isKnownRef(repositoryRoot, baseName))) return { reason: "not-found" };
  const askedTarget = targetRef?.trim() ?? "";
  if (askedTarget && !(await isKnownRef(repositoryRoot, askedTarget))) return { reason: "not-found" };

  let targetSha: string;
  let baseSha: string;
  try {
    targetSha = (await runGit(repositoryRoot, ["rev-parse", "--verify", askedTarget ? `${askedTarget}^{commit}` : "HEAD"])).trim();
    baseSha = (await runGit(repositoryRoot, ["rev-parse", "--verify", `${baseName}^{commit}`])).trim();
  } catch {
    return { reason: "not-found" };
  }
  if (!targetSha || !baseSha) return { reason: "not-found" };

  let mergeBase: string;
  try {
    mergeBase = (await runGit(repositoryRoot, ["merge-base", baseSha, targetSha])).trim();
  } catch {
    return { reason: "no-merge-base" };
  }
  if (!mergeBase) return { reason: "no-merge-base" };

  let ahead = 0;
  let behind = 0;
  try {
    const counts = (await runGit(repositoryRoot, ["rev-list", "--left-right", "--count", `${baseSha}...${targetSha}`]))
      .trim()
      .split(/\s+/)
      .map(Number);
    behind = Number.isInteger(counts[0]) ? counts[0] : 0;
    ahead = Number.isInteger(counts[1]) ? counts[1] : 0;
  } catch {
    // The counts label the comparison; the diff does not depend on them.
  }

  const [base, target] = await Promise.all([
    readRef(repositoryRoot, baseName, baseSha),
    readRef(repositoryRoot, askedTarget || await readBranchName(repositoryRoot), targetSha),
  ]);
  return { repositoryRoot, base, target, from: mergeBase, ahead, behind };
}

/** A comparison of `base` with `target` (default: the checked-out branch). */
export async function getGitRange(
  cwd: string,
  baseRef: string,
  targetRef: string | null = null,
): Promise<GitRangeResponse> {
  const resolved = await resolveRange(cwd, baseRef, targetRef);
  if ("reason" in resolved) return { supported: false, reason: resolved.reason };

  let files: GitRangeResponse["files"];
  try {
    files = await readDiffFiles(resolved.repositoryRoot, resolved.from, resolved.target.sha);
  } catch {
    // Its changes could not be read (an unreadable object, a diff past the
    // buffer): answer that, rather than "the branch changed nothing".
    return { supported: false, reason: "unavailable" };
  }
  const totals = files.reduce(
    (sum, file) => ({ additions: sum.additions + file.additions, deletions: sum.deletions + file.deletions }),
    { additions: 0, deletions: 0 },
  );

  return {
    supported: true,
    base: resolved.base,
    target: resolved.target,
    mergeBase: resolved.from,
    ahead: resolved.ahead,
    behind: resolved.behind,
    files,
    additions: totals.additions,
    deletions: totals.deletions,
  };
}

export async function getGitRangeFileDiff(
  cwd: string,
  baseRef: string,
  filePath: string,
  oldPath?: string,
  targetRef: string | null = null,
): Promise<GitCommitFileDiffResponse> {
  const relativePath = normalizeRepositoryPath(filePath);
  if (!relativePath) return { supported: false, reason: "not-found" };
  const previousPath = oldPath ? normalizeRepositoryPath(oldPath) : null;

  const resolved = await resolveRange(cwd, baseRef, targetRef);
  if ("reason" in resolved) {
    return {
      supported: false,
      reason: resolved.reason === "no-merge-base" || resolved.reason === "unavailable"
        ? "not-found"
        : resolved.reason,
    };
  }
  return readFilePatch(resolved.repositoryRoot, resolved.from, resolved.target.sha, relativePath, previousPath);
}
