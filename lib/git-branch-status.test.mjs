import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const { NO_BRANCH_STATUS, branchStateShape, parseGitBranchStatus } = await createJiti(import.meta.url)
  .import("./git-branch-status.ts");

const status = (output) => parseGitBranchStatus(output);

test("a clean branch level with its upstream reads as such", () => {
  const clean = status([
    "# branch.oid 1111111111111111111111111111111111111111",
    "# branch.head chore/prompt-wrong-config",
    "# branch.upstream origin/chore/prompt-wrong-config",
    "# branch.ab +0 -0",
    "",
  ].join("\n"));
  assert.deepEqual(clean, {
    isGitRepository: true,
    branch: "chore/prompt-wrong-config",
    detached: false,
    dirty: false,
    upstream: "origin/chore/prompt-wrong-config",
    ahead: 0,
    behind: 0,
  });
  assert.deepEqual(branchStateShape(clean), { tone: "synced", marker: "✓" });
});

test("a commit ahead, a commit behind and a divergence each report their direction", () => {
  const base = ["# branch.head main", "# branch.upstream origin/main"];
  const ahead = status([...base, "# branch.ab +2 -0", ""].join("\n"));
  assert.deepEqual(branchStateShape(ahead), { tone: "ahead", marker: "↑2" });
  const behind = status([...base, "# branch.ab +0 -3", ""].join("\n"));
  assert.deepEqual(branchStateShape(behind), { tone: "behind", marker: "↓3" });
  const diverged = status([...base, "# branch.ab +2 -3", ""].join("\n"));
  assert.deepEqual(branchStateShape(diverged), { tone: "diverged", marker: "↑2↓3" });
});

test("any status entry means uncommitted work, which outranks the remote distance", () => {
  const changed = status([
    "# branch.head main",
    "# branch.upstream origin/main",
    "# branch.ab +2 -0",
    "1 .M N... 100644 100644 100644 1111111111111111111111111111111111111111 1111111111111111111111111111111111111111 src/app.ts",
    "",
  ].join("\n"));
  assert.equal(changed.dirty, true);
  assert.deepEqual(branchStateShape(changed), { tone: "dirty", marker: "●" });
  // An untracked file and a staged rename count too; only the entry's presence matters.
  assert.equal(status("? new file.txt\n").dirty, true);
  assert.equal(status("2 R. N... 100644 100644 100644 1111 2222 R100 new name.ts\told name.ts\n").dirty, true);
});

test("a branch with no upstream is local, and a detached HEAD names no branch", () => {
  const local = status("# branch.head topic\n");
  assert.deepEqual(
    { branch: local.branch, upstream: local.upstream, dirty: local.dirty },
    { branch: "topic", upstream: null, dirty: false },
  );
  assert.deepEqual(branchStateShape(local), { tone: "local", marker: "∅" });

  const detached = status("# branch.head (detached)\n# branch.oid 1111111111111111111111111111111111111111\n");
  assert.equal(detached.detached, true);
  assert.equal(detached.branch, null);
  assert.equal(branchStateShape(detached).tone, "local");
});

test("a folder outside a repository has no state to show", () => {
  assert.equal(NO_BRANCH_STATUS.isGitRepository, false);
  assert.deepEqual(branchStateShape(NO_BRANCH_STATUS), { tone: "local", marker: "∅" });
});
