import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";
import { projectGitEnvironment, readOnlyGitEnvironment } from "./git-environment";

const execFileAsync = promisify(execFile);

/** A local git run must not hold a route forever (a repository-configured hook can). */
export const GIT_TIMEOUT_MS = 10_000;
export const GIT_MAX_BUFFER = 8 * 1024 * 1024;

/**
 * One git command with `cwd` as `-C`. Arguments reach git as given (no shell),
 * and the child runs in `projectGitEnvironment()`: the host's environment
 * without `PORT`, `NODE_ENV`, `NEXT_*` and `PI_WEB_PASSWORD`, with `LC_ALL=C`
 * so git's own text stays stable (a repository hook inherits that too). stderr
 * stays with git: a caller that gets a rejection reads the exit status, not the
 * message.
 */
export async function runGit(
  cwd: string,
  args: readonly string[],
  maxBuffer = GIT_MAX_BUFFER,
): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", cwd, ...args], {
    timeout: GIT_TIMEOUT_MS,
    maxBuffer,
    env: projectGitEnvironment(),
  });
  return stdout;
}

export async function runReadOnlyGit(
  cwd: string,
  args: readonly string[],
  { maxBuffer = GIT_MAX_BUFFER, signal }: { maxBuffer?: number; signal?: AbortSignal } = {},
): Promise<string> {
  // Disabling optional locks doesn't stop git diff from refreshing the index.
  const { stdout } = await execFileAsync("git", ["-C", cwd, "-c", "diff.autoRefreshIndex=false", ...args], {
    timeout: GIT_TIMEOUT_MS,
    env: readOnlyGitEnvironment(),
    maxBuffer,
    signal,
  });
  return stdout;
}

export async function findRepositoryRoot(cwd: string, signal?: AbortSignal): Promise<string | null> {
  try {
    // Only the trailing newline: the path itself may end in a space (#1667).
    return (await runReadOnlyGit(cwd, ["rev-parse", "--show-toplevel"], { signal })).replace(/\r?\n$/, "") || null;
  } catch {
    return null;
  }
}

export function isWithinPath(parent: string, target: string): boolean {
  return isRelativeWithin(path.relative(path.resolve(parent), path.resolve(target)));
}

/** Whether a `path.relative()` answer stays inside the folder it was taken from. */
export function isRelativeWithin(relative: string): boolean {
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

/** git speaks POSIX paths everywhere, including Windows. */
export function toGitPath(filePath: string): string {
  return filePath.split(path.sep).join("/");
}
