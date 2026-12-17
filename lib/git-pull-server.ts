import { execFile } from "child_process";
import { promisify } from "util";
import { projectGitEnvironment } from "./git-environment";

const execFileAsync = promisify(execFile);

/** A pull waits for the network, a hook or a slow checkout; not for ever. */
const PULL_TIMEOUT_MS = 180_000;
const GIT_MAX_BUFFER = 1024 * 1024;

export interface GitPullResult {
  ok: boolean;
  /** git's own words, exactly as it wrote them: what moved, or why it did not. */
  message: string;
}

/**
 * `git pull --no-edit` in this folder, with no check in front of it: git decides
 * whether the pull can run, and what it answers is what the sidebar shows.
 *
 * `git -C <cwd>` works from a subdirectory (git finds the repository itself) and
 * from anywhere that is not one, where its own "not a git repository" message is
 * the answer. `GIT_TERMINAL_PROMPT=0` keeps a missing credential from waiting for
 * a terminal nobody has: git says so at once instead. The environment is the
 * project command one (ADR 0001), so a hook inherits no `PORT`, `NODE_ENV` or
 * `PI_WEB_PASSWORD`, and `LC_ALL=C` keeps git's text stable.
 */
export async function pullGitRepository(cwd: string): Promise<GitPullResult> {
  const environment = { ...projectGitEnvironment(), GIT_TERMINAL_PROMPT: "0" };
  try {
    const { stdout, stderr } = await execFileAsync("git", ["-C", cwd, "pull", "--no-edit"], {
      timeout: PULL_TIMEOUT_MS,
      maxBuffer: GIT_MAX_BUFFER,
      env: environment,
    });
    return { ok: true, message: `${stdout}${stderr}`.trim() || "Already up to date." };
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    return { ok: false, message: `${stderr ?? ""}${stdout ?? ""}`.trim() || (error as Error).message };
  }
}
