import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { scratchRepo } from "../../../../lib/__fixtures__/scratch-git-repo.mjs";

// A throwaway git config: the machine's own could name another default branch, or make a
// pull the test expects to refuse autostash around the local change.
const configRoot = mkdtempSync(join(tmpdir(), "pi-web-pull-route-config-"));
const configGlobal = join(configRoot, "gitconfig");
writeFileSync(configGlobal, "[init]\n\tdefaultBranch = main\n");
process.env.GIT_CONFIG_GLOBAL = configGlobal;
process.env.GIT_CONFIG_NOSYSTEM = "1";
const gitEnvironment = { ...process.env };

// No session of the machine's own may stand in as an allowed root: only the roots a test
// allows are browsable, so the gate's refusal is the gate's.
const agentRoot = mkdtempSync(join(tmpdir(), "pi-web-pull-route-agent-"));
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentRoot;
test.after(() => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  rmSync(configRoot, { recursive: true, force: true });
  rmSync(agentRoot, { recursive: true, force: true });
});
const forgetRoots = () => { globalThis.__piAllowedRootsCache = undefined; };

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { POST } = await jiti.import("./route.ts");
const { allowFileRoot } = await jiti.import("../../../../lib/file-access.ts");
const { NextRequest } = await jiti.import("next/server");

const post = (cwd) => POST(new NextRequest("http://localhost/api/git/pull", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(cwd === undefined ? {} : { cwd }),
}));

/** A bare remote, a publisher that pushes into it, and the project it is cloned into. */
function checkout() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-web-pull-route-")));
  const remote = join(dir, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote], { env: gitEnvironment });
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
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test("the route's gate: a cwd is required, absolute and inside the allowed roots", async (t) => {
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "pi-web-pull-outside-")));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  forgetRoots();
  assert.equal((await post()).status, 400);
  assert.equal((await post("relative/path")).status, 400);
  // A folder the file access allow-list does not hold is refused before git runs.
  const denied = await post(outside);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error, "Access denied");
});

test("a pull runs straight through: git's answer, and the file it brought in", async (t) => {
  const fixture = checkout();
  t.after(fixture.remove);
  allowFileRoot(fixture.project.root);
  forgetRoots();
  fixture.publisher.write("src/added.ts", "export const added = 1;\n");
  fixture.publisher.commit("Add a file");
  fixture.publisher.git("push", "-q", "origin", "main");

  const pulled = await post(fixture.project.root);
  assert.equal(pulled.status, 200);
  const { result } = await pulled.json();
  assert.equal(result.ok, true, result.message);
  assert.match(result.message, /Fast-forward/);
  assert.equal(
    execFileSync("git", ["-C", fixture.project.root, "cat-file", "-e", "HEAD:src/added.ts"]).toString(),
    "",
  );

  // A second click has nothing to fetch: git says so, still with a 200.
  const again = await post(fixture.project.root);
  assert.equal(again.status, 200);
  assert.match((await again.json()).result.message, /Already up to date/);
});

test("a failed pull answers 502 with git's text untouched", async (t) => {
  const fixture = checkout();
  t.after(fixture.remove);
  allowFileRoot(fixture.project.root);
  forgetRoots();
  fixture.publisher.write("README.md", "two\n");
  fixture.publisher.commit("Change the readme");
  fixture.publisher.git("push", "-q", "origin", "main");
  fixture.project.write("README.md", "local work\n");

  const refused = await post(fixture.project.root);
  assert.equal(refused.status, 502);
  const { result } = await refused.json();
  assert.equal(result.ok, false);
  assert.match(result.message, /error: Your local changes to the following files would be overwritten by merge:\n\tREADME\.md/);
  assert.equal(
    execFileSync("git", ["-C", fixture.project.root, "status", "--porcelain"], { encoding: "utf8" }),
    " M README.md\n",
  );
});

test("a folder that is not a repository is git's refusal, not a route error", async (t) => {
  const plain = realpathSync(mkdtempSync(join(tmpdir(), "pi-web-pull-plain-")));
  t.after(() => rmSync(plain, { recursive: true, force: true }));
  allowFileRoot(plain);
  forgetRoots();
  const refused = await post(plain);
  assert.equal(refused.status, 502);
  assert.match((await refused.json()).result.message, /^fatal: not a git repository/);
});
