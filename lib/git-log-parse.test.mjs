import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject() {
  return import("./git-log-parse.ts");
}

const F = "\u001f";

test("parses one git log line per commit, decorations split into refs", async () => {
  const { parseGitLog } = await loadSubject();
  const commits = parseGitLog([
    `aaa${F}a1${F}p1 p2${F}Ada${F}ada@example.invalid${F}2024-05-01T10:00:00+02:00${F}Merge branch 'x'${F}HEAD -> main, origin/main, tag: v1`,
    `bbb${F}b2${F}${F}Bob${F}bob@example.invalid${F}2024-04-30T09:00:00+02:00${F}First commit${F}`,
    "",
  ].join("\n"));

  assert.equal(commits.length, 2);
  assert.deepEqual(commits[0], {
    sha: "aaa",
    shortSha: "a1",
    parents: ["p1", "p2"],
    author: "Ada",
    authorEmail: "ada@example.invalid",
    date: "2024-05-01T10:00:00+02:00",
    subject: "Merge branch 'x'",
    refs: ["HEAD -> main", "origin/main", "tag: v1"],
  });
  // A root commit has no parents and no decoration.
  assert.deepEqual(commits[1].parents, []);
  assert.deepEqual(commits[1].refs, []);
});

test("parses branches and leaves out a remote's symbolic HEAD", async () => {
  const { parseGitBranchRefs } = await loadSubject();
  const branches = parseGitBranchRefs([
    `main\t*\tabc1234\trefs/heads/main`,
    `feature/x\t \tdef5678\trefs/heads/feature/x`,
    `origin/main\t \tabc1234\trefs/remotes/origin/main`,
    // git shortens a remote's symbolic HEAD to the bare remote name.
    `origin\t \tabc1234\trefs/remotes/origin/HEAD`,
    "",
  ].join("\n"));

  assert.deepEqual(branches, [
    { name: "main", fullName: "refs/heads/main", current: true, remote: false, shortSha: "abc1234" },
    { name: "feature/x", fullName: "refs/heads/feature/x", current: false, remote: false, shortSha: "def5678" },
    { name: "origin/main", fullName: "refs/remotes/origin/main", current: false, remote: true, shortSha: "abc1234" },
  ]);
});

test("parses NUL-separated name-status including a rename", async () => {
  const { parseGitNameStatus } = await loadSubject();
  const entries = parseGitNameStatus("M\0src/a.ts\0R075\0old/name.ts\0new/name.ts\0A\0b.txt\0D\0c.txt\0");

  assert.deepEqual(entries, [
    { code: "M", status: "modified", path: "src/a.ts" },
    { code: "R", status: "renamed", path: "new/name.ts", oldPath: "old/name.ts" },
    { code: "A", status: "added", path: "b.txt" },
    { code: "D", status: "deleted", path: "c.txt" },
  ]);
});

test("parses numstat by new path, renames and binaries included", async () => {
  const { parseGitNumstat } = await loadSubject();
  const stats = parseGitNumstat(["3\t1\tsrc/a.ts", "-\t-\tlogo.png", "0\t0\t", "old.ts", "new.ts", ""].join("\0"));

  assert.deepEqual(stats.get("src/a.ts"), { additions: 3, deletions: 1, binary: false });
  assert.deepEqual(stats.get("logo.png"), { additions: 0, deletions: 0, binary: true });
  assert.deepEqual(stats.get("new.ts"), { additions: 0, deletions: 0, binary: false });
});

test("merges statuses with their counts, keeping files without numbers", async () => {
  const { mergeGitCommitFiles } = await loadSubject();
  const files = mergeGitCommitFiles(
    [
      { code: "M", status: "modified", path: "a.ts" },
      { code: "D", status: "deleted", path: "b.ts" },
    ],
    new Map([["a.ts", { additions: 2, deletions: 0, binary: false }]]),
  );

  assert.deepEqual(files, [
    { path: "a.ts", status: "modified", code: "M", additions: 2, deletions: 0, binary: false },
    { path: "b.ts", status: "deleted", code: "D", additions: 0, deletions: 0, binary: false },
  ]);
});
