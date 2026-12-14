import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { interopDefault: true });

// Pi 1.8 no longer uses the opened file's directory by default for new copies.
test("a session reopened from a non-default directory can be cloned beside its source", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-web-session-storage-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = join(cwd, "agent");
  t.after(() => {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  });

  const sessionDir = join(cwd, "agent", "sessions", "legacy");
  const source = SessionManager.create(cwd, sessionDir);
  const timestamp = Date.now();
  source.appendMessage({ role: "user", content: "Question", timestamp });
  source.appendMessage({ role: "assistant", content: [{ type: "text", text: "Answer" }], timestamp });
  const sourcePath = source.getSessionFile();

  const { startRpcSession } = await jiti.import("./rpc-manager.ts");
  const { session } = await startRpcSession(source.getSessionId(), sourcePath, undefined, { toolNames: [] });
  t.after(() => session.shutdown());
  const { cancelled, newSessionId } = await session.send({ type: "clone" });
  assert.equal(cancelled, false);
  const copy = (await readdir(sessionDir)).find((name) => name.endsWith(`_${newSessionId}.jsonl`));
  assert.ok(copy, "the copy is beside the source");
  const cloned = SessionManager.open(join(sessionDir, copy));
  assert.equal(cloned.getHeader().parentSession, sourcePath);
});
