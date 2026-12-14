// Client-safe: what the New worktree form's one field asks the server to create.
// A pasted link is a pull request, whatever it points at (the route answers an
// invalid one with the reason); everything else is a branch name, which git
// resolves and refuses if it does not exist.

import type { WorktreeCreateSource } from "./new-session-context";

export type { WorktreeCreateSource };

export function worktreeCreateSource(input: string): WorktreeCreateSource | null {
  const text = input.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return { pullRequestUrl: text };
  // A link copied without its scheme is still a link, not a branch name.
  if (/^(?:www\.)?github\.com\/\S/i.test(text)) return { pullRequestUrl: `https://${text.replace(/^www\./i, "")}` };
  return { branch: text };
}
