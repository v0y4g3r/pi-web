import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { scratchRepo } from "./__fixtures__/scratch-git-repo.mjs";

// A throwaway git config: the machine's own could name another default branch, or make a
// pull the test expects to refuse autostash around the local change.
const configRoot = fs.mkdtempSync(nodePath.join(os.tmpdir(), "pi-web-pull-config-"));
const configGlobal = nodePath.join(configRoot, "gitconfig");
fs.writeFileSync(configGlobal, "[init]\n\tdefaultBranch = main\n");
process.env.GIT_CONFIG_GLOBAL = configGlobal;
process.env.GIT_CONFIG_NOSYSTEM = "1";
test.after(() => fs.rmSync(configRoot, { recursive: true, force: true }));

const jiti = createJiti(import.meta.url);
const { pullGitRepository } = await jiti.import("./git-pull-server.ts");

/** A bare remote, a publisher that pushes into it, and the project it is cloned into. */
function checkout() {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "pi-web-pull-"));
  const remote = nodePath.join(dir, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
  const publisher = scratchRepo(dir);
  publisher.write("README.md", "one\n");
  publisher.commit("base");
  publisher.git("remote", "add", "origin", remote);
  publisher.git("push", "-q", "-u", "origin", "main");
  const project = scratchRepo(dir);
  project.git("remote", "add", "origin", remote);
  project.git("fetch", "-q", "origin", "main");
  project.git("checkout", "-q", "-B", "main", "FETCH_HEAD");
  project.git("branch", "--set-upstream-to=origin/main", "main");
  return {
    dir,
    project,
    publisher,
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test("the pull runs as it is: the incoming commits arrive and git says what moved", async () => {
  const fixture = checkout();
  try {
    fixture.publisher.write("src/added.ts", "export const added = 1;\n");
    fixture.publisher.commit("Add a file");
    fixture.publisher.git("push", "-q", "origin", "main");

    const pulled = await pullGitRepository(fixture.project.root);
    assert.equal(pulled.ok, true, pulled.message);
    assert.match(pulled.message, /Fast-forward/);
    assert.equal(fs.readFileSync(nodePath.join(fixture.project.root, "src/added.ts"), "utf8"), "export const added = 1;\n");

    // A second pull has nothing to fetch, and git says so.
    const again = await pullGitRepository(fixture.project.root);
    assert.equal(again.ok, true);
    assert.match(again.message, /Already up to date/);
  } finally {
    fixture.remove();
  }
});

test("a subdirectory is pulled from its repository, with no check in front", async () => {
  const fixture = checkout();
  try {
    fixture.publisher.write("src/deep/file.ts", "export const file = 1;\n");
    fixture.publisher.commit("Add a nested file");
    fixture.publisher.git("push", "-q", "origin", "main");
    const nested = nodePath.join(fixture.project.root, "src");
    fs.mkdirSync(nested, { recursive: true });

    const pulled = await pullGitRepository(nested);
    assert.equal(pulled.ok, true, pulled.message);
    assert.equal(fs.readFileSync(nodePath.join(nested, "deep/file.ts"), "utf8"), "export const file = 1;\n");
  } finally {
    fixture.remove();
  }
});

test("git's refusal comes back verbatim, and the local change stays", async () => {
  const fixture = checkout();
  try {
    fixture.publisher.write("README.md", "two\n");
    fixture.publisher.commit("Change the readme");
    fixture.publisher.git("push", "-q", "origin", "main");
    fixture.project.write("README.md", "local work\n");

    const pulled = await pullGitRepository(fixture.project.root);
    assert.equal(pulled.ok, false);
    // git's own sentence, not ours (after its own fetch lines).
    assert.match(pulled.message, /error: Your local changes to the following files would be overwritten by merge:\n\tREADME\.md/);
    assert.equal(fs.readFileSync(nodePath.join(fixture.project.root, "README.md"), "utf8"), "local work\n");
  } finally {
    fixture.remove();
  }
});

test("a detached HEAD and a branch without upstream fail with git's own words", async () => {
  const fixture = checkout();
  try {
    fixture.project.git("checkout", "-q", "--detach");
    const detached = await pullGitRepository(fixture.project.root);
    assert.equal(detached.ok, false);
    assert.match(detached.message, /You are not currently on a branch/);

    fixture.project.git("checkout", "-q", "-B", "solo");
    const solo = await pullGitRepository(fixture.project.root);
    assert.equal(solo.ok, false);
    assert.match(solo.message, /There is no tracking information for the current branch/);
  } finally {
    fixture.remove();
  }
});

test("a folder that is not a repository answers with git's message", async () => {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "pi-web-pull-plain-"));
  try {
    const pulled = await pullGitRepository(dir);
    assert.equal(pulled.ok, false);
    assert.match(pulled.message, /^fatal: not a git repository/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
