import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

async function loadSubject() {
  const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
  return jiti.import("./git-log.ts");
}

/** A scratch repository with a fixed identity, so the machine's git config stays out. */
function scratchRepo() {
  const root = fs.mkdtempSync(nodePath.join(os.tmpdir(), "pi-web-git-log-"));
  const git = (...args) => execFileSync("git", ["-C", root, "-c", "commit.gpgsign=false", ...args], {
    stdio: "ignore",
  });
  git("init", "-q");
  for (const [key, value] of [
    ["user.name", "pi-web test"],
    ["user.email", "test@example.invalid"],
    ["core.autocrlf", "false"],
    ["core.fsmonitor", "false"],
  ]) git("config", "--local", key, value);
  const write = (relative, content) => {
    const target = nodePath.join(root, relative);
    fs.mkdirSync(nodePath.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  const commit = (message) => {
    git("add", "-A");
    git("commit", "-qm", message);
    return execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  };
  return { root, git, write, commit };
}

test("logs the branch history newest first and lists the branches", async () => {
  const { getGitLog } = await loadSubject();
  const repo = scratchRepo();
  try {
    repo.write("a.txt", "one\n");
    repo.commit("first");
    repo.write("a.txt", "one\ntwo\n");
    const second = repo.commit("second");

    const log = await getGitLog(repo.root, { limit: 10, skip: 0, scope: { kind: "current" } });

    assert.equal(log.isGitRepository, true);
    assert.ok(log.currentBranch === "main" || log.currentBranch === "master", `branch: ${log.currentBranch}`);
    assert.equal(log.headSha, second);
    assert.deepEqual(log.commits.map((item) => item.subject), ["second", "first"]);
    assert.equal(log.commits[0].sha, second);
    assert.deepEqual(log.commits[1].parents, []);
    assert.equal(log.hasMore, false);
    assert.ok(log.branches.some((branch) => branch.name === log.currentBranch && branch.current));
  } finally {
    fs.rmSync(repo.root, { recursive: true, force: true });
  }
});

test("a commit lists its files against the first parent, renames and binaries included", async () => {
  const { getGitCommit } = await loadSubject();
  const repo = scratchRepo();
  try {
    repo.write("keep.txt", "one\ntwo\n");
    repo.write("gone.txt", "bye\n");
    repo.commit("first");
    repo.git("mv", "gone.txt", "renamed.txt");
    repo.write("keep.txt", "one\ntwo\nthree\n");
    repo.write("added.txt", "new\n");
    repo.write("image.bin", Buffer.from([0, 1, 2, 3]));
    const second = repo.commit("second");

    const result = await getGitCommit(repo.root, second);
    assert.equal(result.supported, true);
    const files = result.commit.files;
    const byPath = new Map(files.map((file) => [file.path, file]));

    assert.deepEqual(byPath.get("keep.txt"), {
      path: "keep.txt",
      status: "modified",
      code: "M",
      additions: 1,
      deletions: 0,
      binary: false,
    });
    assert.equal(byPath.get("renamed.txt").status, "renamed");
    assert.equal(byPath.get("renamed.txt").oldPath, "gone.txt");
    assert.equal(byPath.get("added.txt").status, "added");
    assert.equal(byPath.get("image.bin").binary, true);
    assert.ok(result.commit.subject === "second");
  } finally {
    fs.rmSync(repo.root, { recursive: true, force: true });
  }
});

test("a merge lists what it brought in against its first parent", async () => {
  const { getGitCommit } = await loadSubject();
  const repo = scratchRepo();
  try {
    repo.write("base.txt", "base\n");
    repo.commit("base");
    repo.git("checkout", "-q", "-b", "side");
    repo.write("side.txt", "side\n");
    repo.commit("side work");
    repo.git("checkout", "-q", "-");
    repo.write("trunk.txt", "trunk\n");
    repo.commit("trunk work");
    repo.git("merge", "--no-ff", "-m", "merge side", "side");
    const merge = execFileSync("git", ["-C", repo.root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

    const result = await getGitCommit(repo.root, merge);
    assert.deepEqual(result.commit.parents.length, 2);
    assert.deepEqual(result.commit.files.map((file) => file.path), ["side.txt"]);
  } finally {
    fs.rmSync(repo.root, { recursive: true, force: true });
  }
});

test("a commit file diff answers for its path and refuses anything else", async () => {
  const { getGitCommitFileDiff } = await loadSubject();
  const repo = scratchRepo();
  try {
    repo.write("old.txt", "a\n");
    repo.commit("first");
    repo.git("mv", "old.txt", "new.txt");
    repo.commit("rename");
    repo.write("new.txt", "a\nb\n");
    const changed = repo.commit("edit");

    const patched = await getGitCommitFileDiff(repo.root, changed, "new.txt");
    assert.equal(patched.supported, true);
    assert.ok(patched.patch.includes("+b"));

    const renamed = await getGitCommitFileDiff(
      repo.root,
      execFileSync("git", ["-C", repo.root, "rev-parse", "HEAD^"], { encoding: "utf8" }).trim(),
      "new.txt",
      "old.txt",
    );
    assert.equal(renamed.supported, true);
    assert.ok(renamed.patch.includes("rename from old.txt"));

    assert.deepEqual(await getGitCommitFileDiff(repo.root, changed, "missing.txt"), {
      supported: false,
      reason: "not-found",
    });
    assert.equal((await getGitCommitFileDiff(repo.root, changed, "../escape.txt")).supported, false);
  } finally {
    fs.rmSync(repo.root, { recursive: true, force: true });
  }
});
