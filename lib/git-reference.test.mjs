import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject() {
  return import("./git-reference.ts");
}

test("a line reference names the commit, the file and the line", async () => {
  const { formatGitLineReference } = await loadSubject();
  assert.equal(
    formatGitLineReference({ shortSha: "3f9a1c2", path: "src/lib/patch.ts", startLine: 42 }),
    "3f9a1c2 src/lib/patch.ts:42",
  );
});

test("a range ends at its last line", async () => {
  const { formatGitLineReference } = await loadSubject();
  assert.equal(
    formatGitLineReference({ shortSha: "3f9a1c2", path: "a.ts", startLine: 42, endLine: 58 }),
    "3f9a1c2 a.ts:42-58",
  );
  // An empty range is one line, not "42-42".
  assert.equal(
    formatGitLineReference({ shortSha: "3f9a1c2", path: "a.ts", startLine: 7, endLine: 7 }),
    "3f9a1c2 a.ts:7",
  );
});
