import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { scratchRepo } from "./__fixtures__/scratch-git-repo.mjs";

async function loadSubject() {
  const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
  return jiti.import("./git-range.ts");
}

/** A base branch, a feature branch that moved on, and a base that moved on too. */
function divergedRepo() {
  const repo = scratchRepo();
  repo.write("base.txt", "base\n");
  const base = repo.commit("base");
  repo.git("checkout", "-q", "-b", "feature");
  repo.write("feature.txt", "one\n");
  const featureTip = repo.commit("feature work");
  repo.git("checkout", "-q", "main");
  repo.write("main.txt", "main\n");
  repo.commit("main work");
  repo.git("checkout", "-q", "feature");
  return { repo, base, featureTip };
}

test("a range lists what the branch changed since it diverged from the base", async () => {
  const { getGitRange, getGitRangeFileDiff } = await loadSubject();
  const { repo, base } = divergedRepo();
  try {
    const range = await getGitRange(repo.root, "main");

    assert.equal(range.supported, true);
    assert.equal(range.base.ref, "main");
    assert.equal(range.target.ref, "feature");
    // The comparison starts at the shared ancestor, not at the base's tip:
    // main's later commit is not one of the branch's changes.
    assert.equal(range.mergeBase, base);
    assert.equal(range.ahead, 1);
    assert.equal(range.behind, 1);
    assert.deepEqual(range.files.map((file) => file.path), ["feature.txt"]);
    assert.equal(range.additions, 1);
    assert.equal(range.deletions, 0);

    const patch = await getGitRangeFileDiff(repo.root, "main", "feature.txt");
    assert.equal(patch.supported, true);
    assert.ok(patch.patch.includes("+one"));
  } finally {
    repo.remove();
  }
});

test("a base that is the branch tip has no changes to show", async () => {
  const { getGitRange } = await loadSubject();
  const { repo, featureTip } = divergedRepo();
  try {
    // A commit id is a base too: comparing the branch with itself is empty.
    const range = await getGitRange(repo.root, featureTip);
    assert.equal(range.supported, true);
    assert.equal(range.base.sha, featureTip);
    assert.equal(range.mergeBase, featureTip);
    assert.deepEqual(range.files, []);
    assert.equal(range.ahead, 0);
    assert.equal(range.behind, 0);
  } finally {
    repo.remove();
  }
});

test("a base that is an ancestor shows the branch's own commits only", async () => {
  const { getGitRange } = await loadSubject();
  const { repo, base } = divergedRepo();
  try {
    const range = await getGitRange(repo.root, base);
    assert.equal(range.mergeBase, base);
    assert.deepEqual(range.files.map((file) => file.path), ["feature.txt"]);
    // One commit on top of the base, and nothing of the base is missing.
    assert.equal(range.ahead, 1);
    assert.equal(range.behind, 0);
  } finally {
    repo.remove();
  }
});

test("an unknown base name, an option-looking one and an unrelated history are refused", async () => {
  const { getGitRange } = await loadSubject();
  const { repo } = divergedRepo();
  try {
    assert.deepEqual(await getGitRange(repo.root, "no-such-branch"), { supported: false, reason: "not-found" });
    // Nothing that looks like an option ever reaches git.
    assert.deepEqual(await getGitRange(repo.root, "--output=/tmp/x"), { supported: false, reason: "not-found" });

    // An orphan branch shares no commit with the base.
    repo.git("checkout", "-q", "--orphan", "unrelated");
    repo.git("commit", "-qm", "unrelated");
    assert.deepEqual(await getGitRange(repo.root, "main"), { supported: false, reason: "no-merge-base" });
  } finally {
    repo.remove();
  }
});

test("a directory outside git is not a repository", async () => {
  const { getGitRange } = await loadSubject();
  const plain = fs.mkdtempSync(nodePath.join(os.tmpdir(), "pi-web-no-git-"));
  try {
    assert.deepEqual(await getGitRange(plain, "main"), { supported: false, reason: "not-a-repository" });
  } finally {
    fs.rmSync(plain, { recursive: true, force: true });
  }
});

test("an explicit target compares two branches without checking either out", async () => {
  const { getGitRange, getGitRangeFileDiff } = await loadSubject();
  const { repo, base, featureTip } = divergedRepo();
  try {
    // HEAD is on `feature`; compare `feature` (base) with `main` (target).
    const range = await getGitRange(repo.root, "feature", "main");
    assert.equal(range.supported, true);
    assert.equal(range.base.ref, "feature");
    assert.equal(range.target.ref, "main");
    const mainSha = execFileSync("git", ["-C", repo.root, "rev-parse", "main"], { encoding: "utf8" }).trim();
    assert.equal(range.target.sha, mainSha);
    assert.equal(range.mergeBase, base);
    // What main changed since the divergence, not what feature changed.
    assert.deepEqual(range.files.map((file) => file.path), ["main.txt"]);
    assert.equal(range.ahead, 1);
    assert.equal(range.behind, 1);

    // And the file's patch follows the same side.
    const patch = await getGitRangeFileDiff(repo.root, "feature", "main.txt", undefined, "main");
    assert.equal(patch.supported, true);
    assert.ok(patch.patch.includes("+main"));
    // The feature's own file is not part of main's changes.
    assert.equal((await getGitRangeFileDiff(repo.root, "feature", "feature.txt", undefined, "main")).supported, false);
    // The commit sha is a side too, as with the base.
    const bySha = await getGitRange(repo.root, "main", featureTip.slice(0, 7));
    assert.equal(bySha.supported, true);
    assert.equal(bySha.target.ref, featureTip.slice(0, 7));
  } finally {
    repo.remove();
  }
});

test("an unknown target is refused like an unknown base", async () => {
  const { getGitRange } = await loadSubject();
  const { repo } = divergedRepo();
  try {
    assert.deepEqual(await getGitRange(repo.root, "main", "no-such-branch"), { supported: false, reason: "not-found" });
    assert.deepEqual(await getGitRange(repo.root, "main", "--output=/tmp/x"), { supported: false, reason: "not-found" });
  } finally {
    repo.remove();
  }
});
