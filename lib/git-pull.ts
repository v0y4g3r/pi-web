/**
 * A project's "Update project" runs `git pull` in its git root and reports what
 * git said. This is the one thing the client reads out of that answer: whether
 * the pull found anything to bring in. Client-safe, so the wording is testable
 * without git; running the pull is in `lib/git-pull-server.ts`.
 */

/** git's own notice for a pull that had nothing to fetch ("Already up to date."). */
const UP_TO_DATE = /^\s*Already up[ -]to[ -]date\.?\s*$/im;

/** Whether git's answer to a pull says there was nothing to bring in. */
export function pullFoundNothing(message: string): boolean {
  return UP_TO_DATE.test(message);
}
