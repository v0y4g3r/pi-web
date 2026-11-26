import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { projectGitEnvironment } from "./git-environment";

const execFileAsync = promisify(execFile);
const GITHUB_PR_URL = /^https:\/\/github\.com\/([a-z0-9-]+)\/([a-z0-9_.-]+)\/pull\/([1-9]\d{0,9})(?:\/(?:files|changes|commits|checks))?\/?(?:[?#]\S*)?$/i;
const GITHUB_FETCH_URL = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@(?:github\.com(?::22)?|ssh\.github\.com:443)\/)([a-z0-9-]+\/[a-z0-9_.-]+)\/?$/i;
export const PR_CHECKOUT_TIMEOUT_MS = 5 * 60_000;

type PullRequestErrorCode = "invalid_pr_url" | "pr_repository_mismatch" | "gh_required" | "pr_lookup_failed"
  | "pr_checkout_failed" | "pr_worktree_exists" | "pr_worktree_retained";

export class PullRequestWorktreeError extends Error {
  constructor(readonly code: PullRequestErrorCode, message: string, readonly worktreePath?: string) {
    super(message);
  }
}

interface GitHubPullRequest {
  repository: string;
  number: number;
  url: string;
}

/** Canonicalize copied links from the PR's tabs before handing them to gh. */
export function parseGitHubPullRequestUrl(input: string): GitHubPullRequest {
  const match = input.length <= 2048 && GITHUB_PR_URL.exec(input.trim());
  if (!match || match[2] === "." || match[2] === "..") {
    throw new PullRequestWorktreeError("invalid_pr_url", "Enter a GitHub pull request URL.");
  }
  const repository = `${match[1]}/${match[2]}`;
  const number = Number(match[3]);
  return { repository, number, url: `https://github.com/${repository}/pull/${number}` };
}

export function matchesGitHubFetchRemote(remotes: string, repository: string): boolean {
  const expected = repository.toLowerCase();
  return remotes.split("\n").some((line) => {
    const url = /\t(.+) \(fetch\)$/.exec(line)?.[1];
    const repo = url && GITHUB_FETCH_URL.exec(url)?.[1];
    return repo?.replace(/\.git$/i, "").toLowerCase() === expected;
  });
}

/** Checkout hooks and fsmonitor can name programs in the working tree. gh passes this config to Git. */
export function pullRequestGitEnvironment(): NodeJS.ProcessEnv {
  const env = projectGitEnvironment();
  delete env.GIT_CONFIG_PARAMETERS;
  for (const key of ["GH_HOST", "GH_REPO", "GH_DEBUG", "DEBUG"]) delete env[key];
  return {
    ...env,
    GH_PROMPT_DISABLED: "1",
    GH_NO_UPDATE_NOTIFIER: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "core.hooksPath",
    GIT_CONFIG_VALUE_0: process.platform === "win32" ? "NUL" : "/dev/null",
    GIT_CONFIG_KEY_1: "core.fsmonitor",
    GIT_CONFIG_VALUE_1: "false",
  };
}

async function gh(cwd: string, args: string[], operation: "lookup" | "checkout"): Promise<string> {
  try {
    const { stdout } = await execFileAsync("gh", args, {
      cwd, maxBuffer: 1024 * 1024,
      env: pullRequestGitEnvironment(),
      timeout: operation === "lookup" ? 30_000 : PR_CHECKOUT_TIMEOUT_MS,
    });
    return stdout;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new PullRequestWorktreeError("gh_required", "Install the GitHub CLI (gh) on the Pi Web server.");
    }
    if (operation === "lookup") throw new PullRequestWorktreeError("pr_lookup_failed", "Could not read the pull request with gh. Check access and gh auth login.");
    throw new PullRequestWorktreeError("pr_checkout_failed", "gh could not check out the pull request.");
  }
}

export async function readGitHubPullRequest(cwd: string, pr: GitHubPullRequest): Promise<{ directory: string; commit: string }> {
  const stdout = await gh(cwd, ["pr", "view", pr.url, "--json", "number,headRepositoryOwner,headRefName,headRefOid"], "lookup");
  const metadata = parsePullRequestMetadata(stdout);
  const owner = metadata?.headRepositoryOwner?.login;
  const branch = metadata?.headRefName;
  const commit = metadata?.headRefOid;
  if (metadata?.number !== pr.number || typeof owner !== "string" || !owner.trim() || typeof branch !== "string" || !branch.trim()
    || typeof commit !== "string" || !/^[0-9a-f]{40}$/i.test(commit)) {
    throw new PullRequestWorktreeError("pr_lookup_failed", "gh did not return valid pull request metadata.");
  }
  return { directory: `pr_${pr.number}_${pullRequestPathPart(owner)}_${pullRequestPathPart(branch)}`, commit: commit.toLowerCase() };
}

function parsePullRequestMetadata(stdout: string): {
  number?: unknown;
  headRepositoryOwner?: { login?: unknown };
  headRefName?: unknown;
  headRefOid?: unknown;
} | null {
  try {
    return JSON.parse(stdout);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function pullRequestPathPart(name: string): string {
  // Bound each part for filesystem limits; Windows also strips trailing dots.
  return name.slice(0, 80).replace(/[^a-z0-9._-]/gi, "-").replace(/\.+$/, "-");
}

export async function checkoutGitHubPullRequest(cwd: string, pr: GitHubPullRequest): Promise<void> {
  // A fork's short branch name can already exist locally or be checked out elsewhere.
  await gh(cwd, ["pr", "checkout", pr.url, "--detach"], "checkout");
}
