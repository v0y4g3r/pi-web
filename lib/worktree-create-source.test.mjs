import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const { worktreeCreateSource } = await createJiti(import.meta.url).import("./worktree-create-source.ts");

test("a branch name or a pasted link decides what the New worktree form creates", () => {
  for (const [input, expected] of [
    ["feature/footer", { branch: "feature/footer" }],
    ["  review/2026-12  ", { branch: "review/2026-12" }],
    ["https://github.com/owner/repo/pull/123", { pullRequestUrl: "https://github.com/owner/repo/pull/123" }],
    // Copied from a PR's tab, with a fragment: the server canonicalizes it.
    ["https://github.com/owner/repo/pull/123/files#diff-a", { pullRequestUrl: "https://github.com/owner/repo/pull/123/files#diff-a" }],
    // A link pasted without its scheme is still a link, not a branch.
    ["github.com/owner/repo/pull/7", { pullRequestUrl: "https://github.com/owner/repo/pull/7" }],
    ["www.github.com/owner/repo/pull/7", { pullRequestUrl: "https://github.com/owner/repo/pull/7" }],
    // Another link is a refusal the server words; never a branch called "https:…".
    ["https://github.com/owner/repo/issues/42", { pullRequestUrl: "https://github.com/owner/repo/issues/42" }],
    ["", null],
    ["   ", null],
  ]) {
    assert.deepEqual(worktreeCreateSource(input), expected, JSON.stringify(input));
  }
});
