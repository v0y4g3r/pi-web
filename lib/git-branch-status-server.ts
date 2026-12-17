import { findRepositoryRoot, runReadOnlyGit } from "./git-exec";
import { NO_BRANCH_STATUS, parseGitBranchStatus, type GitBranchStatus } from "./git-branch-status";

/**
 * A checkout's branch and its distance from the upstream, for the chat footer.
 *
 * `--untracked-files=normal` collapses untracked folders to one entry each: the answer is
 * only "is there anything to commit", and the file list belongs to the Git panel's own
 * scan. Read-only, so the poll cannot leave an index lock behind.
 */
export async function readGitBranchStatus(cwd: string, signal?: AbortSignal): Promise<GitBranchStatus> {
  const repositoryRoot = await findRepositoryRoot(cwd, signal);
  signal?.throwIfAborted();
  if (!repositoryRoot) return NO_BRANCH_STATUS;
  const output = await runReadOnlyGit(repositoryRoot, [
    "status", "--porcelain=v2", "--branch", "--untracked-files=normal",
  ], { signal });
  return parseGitBranchStatus(output);
}
