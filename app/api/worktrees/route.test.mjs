import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { addScratchSubmodule, scratchRepo } from "../../../lib/__fixtures__/scratch-git-repo.mjs";
import { seedPullRequestWorktree } from "../../../lib/__fixtures__/github-pr-worktree.mjs";

// Where a worktree's folder goes is a setting; one inherited from the environment would move
// the checkouts these tests assert the place of.
delete process.env.PI_WEB_WORKTREE_BASE_SUFFIX;

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { GET, POST, DELETE } = await jiti.import("./route.ts");
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");

function removeCheckout(cwd, path, force = false) {
  return DELETE(new Request("http://localhost/api/worktrees", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd, path, force }),
  }));
}

test("checkout removal refuses active sessions below it, without treating a sibling as inside", async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-web-worktree-route-")));
  const repo = scratchRepo(dir);
  const previousSessions = globalThis.__piSessions;
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = join(dir, "agent");
  t.after(() => {
    globalThis.__piSessions = previousSessions;
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    rmSync(dir, { recursive: true, force: true });
  });
  repo.write("src/keep.txt", "committed\n");
  repo.commit("test checkout");
  // POSIX permits a trailing space. Windows trims it when creating the folder.
  const linked = join(dir, process.platform === "win32" ? "linked checkout" : "linked checkout ");
  repo.git("worktree", "add", "-b", "topic", linked);
  const sibling = `${linked}-sibling`;
  mkdirSync(sibling);
  allowFileRoot(repo.root);

  // Supply active session directories without a model call.
  globalThis.__piSessions = new Map([
    ["busy", { cwd: join(linked, "src"), isRunning: () => true }],
    ["sibling", { cwd: sibling, isRunning: () => true }],
  ]);
  const busy = await removeCheckout(repo.root, linked, true);
  assert.equal(busy.status, 409);
  assert.equal((await busy.json()).code, "worktree-busy");
  assert.ok(existsSync(join(linked, "src", "keep.txt")));

  globalThis.__piSessions.delete("busy");
  const removed = await removeCheckout(repo.root, linked);
  assert.equal(removed.status, 200);
  assert.equal(existsSync(linked), false);
  assert.ok(existsSync(sibling));
  repo.git("show-ref", "--verify", "refs/heads/topic");
});

async function readArchivePreview(cwd, preview = true) {
  const params = new URLSearchParams({ cwd });
  if (preview) params.set("removalPreview", "1");
  const response = await GET(new Request(`http://localhost/api/worktrees?${params}`));
  assert.equal(response.status, 200);
  return (await response.json()).removalPreview;
}

test("archive preview reports fresh local changes only for the linked checkout", async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-web-worktree-preview-")));
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = join(dir, "agent");
  t.after(() => {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    rmSync(dir, { recursive: true, force: true });
  });
  const repo = scratchRepo(dir);
  repo.write("keep.txt", "committed\n");
  repo.write(".gitignore", "ignored.txt\n");
  repo.commit("test checkout");
  const linked = join(dir, "linked checkout");
  repo.git("worktree", "add", "-b", "topic", linked);
  allowFileRoot(repo.root);
  allowFileRoot(linked);
  assert.deepEqual(await readArchivePreview(linked), { paths: [], total: 0, hasSubmoduleState: false });
  writeFileSync(join(linked, "keep.txt"), "unstaged\n");
  writeFileSync(join(linked, "staged.txt"), "staged\n");
  repo.git("-C", linked, "add", "--", "staged.txt");
  writeFileSync(join(linked, "local notes 中文.txt"), "untracked\n");
  writeFileSync(join(linked, "ignored.txt"), "ignored\n");
  assert.equal(await readArchivePreview(linked, false), undefined);
  assert.equal(await readArchivePreview(repo.root), undefined);
  const dirty = await readArchivePreview(linked);
  assert.equal(dirty.total, 3);
  assert.deepEqual([...dirty.paths].sort(), ["keep.txt", "local notes 中文.txt", "staged.txt"]);
  assert.equal((await removeCheckout(repo.root, linked)).status, 409);
  assert.equal(readFileSync(join(linked, "keep.txt"), "utf8"), "unstaged\n");
});

test("a clean linked checkout's preview distinguishes submodule data from uninitialized submodule paths", async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-web-submodule-preview-")));
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = join(dir, "agent");
  t.after(() => {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    rmSync(dir, { recursive: true, force: true });
  });
  const repo = scratchRepo(dir);
  const modulePath = "vendor/local module 中文";
  const submodule = addScratchSubmodule(repo, dir, modulePath);
  allowFileRoot(repo.root);
  const initialize = (cwd) => repo.git("-C", cwd, "-c", "protocol.file.allow=always", "submodule", "update", "--init");
  const variants = [
    ["initialized", initialize, true],
    ["uninitialized", () => {}, false],
    ["deinitialized", (cwd) => {
      initialize(cwd);
      repo.git("-C", cwd, "submodule", "deinit", "--all");
    }, true],
    // Old-form submodules can have their own .git directory instead of an admin directory.
    ["embedded", (cwd) => repo.git("clone", "--", submodule.root, join(cwd, modulePath)), true],
  ];
  for (const [branch, setup, hasSubmoduleState] of variants) {
    const cwd = join(dir, branch);
    repo.git("worktree", "add", "-b", branch, cwd);
    setup(cwd);
    allowFileRoot(cwd);
    const preview = await readArchivePreview(cwd);
    const removal = await removeCheckout(repo.root, cwd);
    assert.equal(removal.status, hasSubmoduleState ? 409 : 200, branch);
    assert.deepEqual(preview, { paths: [], total: 0, hasSubmoduleState }, branch);
    if (hasSubmoduleState) {
      assert.ok(existsSync(cwd), branch);
      assert.equal((await removeCheckout(repo.root, cwd, true)).status, 200, branch);
    }
    assert.ok(!existsSync(cwd), branch);
    repo.git("show-ref", "--verify", `refs/heads/${branch}`);
  }
  assert.ok(existsSync(join(repo.root, modulePath, "source.txt")), "the main checkout stays intact");
});

// POSIX test executable stands in for gh; don't rely on machine credentials.
const needsCliFixture = { skip: process.platform === "win32" && "requires a POSIX executable fixture" };

function pullRequestFixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-web-pr-worktree-route-")));
  const previous = { PATH: process.env.PATH, PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR };
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const fixture = seedPullRequestWorktree(dir);
  process.env.PATH = fixture.pathEnv;
  process.env.PI_CODING_AGENT_DIR = join(dir, "agent");
  allowFileRoot(fixture.repo.root);
  return { ...fixture, unapprovedCwd: dir };
}

function createCheckout(body) {
  return POST(new Request("http://localhost/api/worktrees", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

async function readCheckouts(cwd) {
  const response = await GET(new Request(`http://localhost/api/worktrees?cwd=${encodeURIComponent(cwd)}`));
  assert.equal(response.status, 200);
  return (await response.json()).worktrees;
}

test("a fork PR checks out the exact head without switching branches or overwriting an existing worktree", needsCliFixture, async (t) => {
  const { repo, branch, baseCommit, headCommit, prUrl, worktree, gitRead } = pullRequestFixture(t);
  const hookMarker = "checkout-hook-ran";
  writeFileSync(join(repo.root, ".git", "hooks", "post-checkout"), `#!/bin/sh\n: > ${hookMarker}\n`, { mode: 0o700 });
  const pickerBody = { cwd: repo.root, pullRequestUrl: `${prUrl(42)}/files#diff-example` };
  const response = await createCheckout(pickerBody);
  assert.equal(response.status, 200);
  const path = worktree(42);
  assert.deepEqual(await response.json(), { path, branch: null });
  assert.equal(gitRead(path, "rev-parse", "HEAD"), headCommit);
  assert.equal(gitRead(repo.root, "branch", "--show-current"), branch);
  assert.equal(gitRead(repo.root, "rev-parse", "HEAD"), baseCommit);
  assert.ok(!existsSync(join(repo.root, hookMarker)) && !existsSync(join(path, hookMarker)), "PR creation skips checkout hooks");
  assert.deepEqual(await readCheckouts(repo.root), [
    { path: repo.root, branch, isMain: true },
    { path, branch: null, isMain: false },
  ]);

  const draftPath = join(path, "review-notes.txt");
  writeFileSync(draftPath, "My local changes\n");
  const collision = await createCheckout(pickerBody);
  assert.equal(collision.status, 409);
  assert.equal((await collision.json()).worktreePath, path);
  assert.equal(readFileSync(draftPath, "utf8"), "My local changes\n");
});

test("an invalid or unrelated PR URL cannot create a checkout", needsCliFixture, async (t) => {
  const { repo, prUrl, unapprovedCwd } = pullRequestFixture(t);
  for (const [body, status, code] of [
    [{ cwd: unapprovedCwd, pullRequestUrl: prUrl(42) }, 403, undefined],
    [{ cwd: repo.root, pullRequestUrl: "https://github.com.example.invalid/upstream/project/pull/42" }, 400, "invalid_pr_url"],
    [{ cwd: repo.root, pullRequestUrl: "https://github.com/other/project/pull/42" }, 400, "pr_repository_mismatch"],
  ]) {
    const response = await createCheckout(body);
    assert.equal(response.status, status, JSON.stringify(body));
    assert.equal((await response.json()).code, code);
  }
  assert.equal(existsSync(join(repo.root, ".worktrees")), false);
});

test("a failed or mismatched PR checkout removes the new worktree without exposing gh stderr", needsCliFixture, async (t) => {
  const { repo, branch, prUrl, worktree } = pullRequestFixture(t);
  for (const number of [43, 44]) {
    const response = await createCheckout({ cwd: repo.root, pullRequestUrl: prUrl(number) });
    assert.equal(response.status, 400);
    const failure = await response.json();
    assert.equal(failure.code, "pr_checkout_failed");
    assert.doesNotMatch(failure.error, /synthetic credential/);
    assert.equal(existsSync(worktree(number)), false);
  }
  assert.deepEqual(await readCheckouts(repo.root), [{ path: repo.root, branch, isMain: true }]);
});

test("the PR form reports that gh is required without creating a worktree", needsCliFixture, async (t) => {
  const { repo, prUrl, unapprovedCwd } = pullRequestFixture(t);
  const git = process.env.PATH.split(delimiter).map((bin) => join(bin, "git")).find(existsSync);
  assert.ok(git, "the test runner has Git");
  const gitOnly = join(unapprovedCwd, "git-only");
  mkdirSync(gitOnly);
  symlinkSync(realpathSync(git), join(gitOnly, "git"));
  process.env.PATH = gitOnly;

  const response = await createCheckout({ cwd: repo.root, pullRequestUrl: prUrl(42) });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "gh_required");
  assert.equal(existsSync(join(repo.root, ".worktrees")), false);
});
