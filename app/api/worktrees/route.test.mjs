import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { scratchRepo } from "../../../lib/__fixtures__/scratch-git-repo.mjs";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { DELETE } = await jiti.import("./route.ts");
const { allowFileRoot } = await jiti.import("../../../lib/allowed-roots.ts");

function removeCheckout(cwd, path) {
  return DELETE(new Request("http://localhost/api/worktrees", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd, path }),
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
  const busy = await removeCheckout(repo.root, linked);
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
