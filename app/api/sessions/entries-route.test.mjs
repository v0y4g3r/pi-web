import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { NextRequest } from "next/server.js";

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
  moduleCache: false,
});
const { GET } = await jiti.import("./[id]/entries/route.ts");
const {
  invalidateSessionListCache,
  invalidateSessionPathCache,
} = await jiti.import("../../../lib/session-reader.ts");
const { SessionManager } = await jiti.import("@earendil-works/pi-coding-agent");

/** A scratch agent dir with one linear session: user, assistant, user. */
async function scratchSession(t) {
  const dir = await mkdtemp(join(tmpdir(), "pi-web-entries-route-"));
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  const previousHome = process.env.HOME;
  const previousUserProfile = process.env.USERPROFILE;
  process.env.PI_CODING_AGENT_DIR = dir;
  process.env.HOME = join(dir, "home");
  process.env.USERPROFILE = join(dir, "home");
  invalidateSessionListCache();

  const manager = SessionManager.create(join(dir, "project"), join(dir, "sessions", "project"));
  const question = manager.appendMessage({ role: "user", content: "为什么要改 region edit？", timestamp: Date.now() });
  const answer = manager.appendMessage({
    role: "assistant",
    content: [{ type: "text", text: "因为需求变了" }],
    timestamp: Date.now(),
  });
  const image = manager.appendMessage({
    role: "user",
    content: [{ type: "image", data: "AA==", mimeType: "image/png" }],
    timestamp: Date.now(),
  });
  const call = manager.appendMessage({
    role: "assistant",
    content: [{ type: "toolCall", id: "call_1", name: "bash", arguments: { command: "ls" } }],
    timestamp: Date.now(),
  });
  const result = manager.appendMessage({
    role: "toolResult",
    toolCallId: "call_1",
    toolName: "bash",
    content: [{ type: "text", text: "first line\nsecond line" }],
    timestamp: Date.now(),
  });
  const id = manager.getSessionId();

  t.after(async () => {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = previousUserProfile;
    invalidateSessionPathCache(id);
    invalidateSessionListCache();
    await rm(dir, { recursive: true, force: true });
  });
  return { id, question, answer, image, call, result };
}

function get(sessionId, ids, url = "http://localhost") {
  const query = ids === undefined ? "" : `?ids=${encodeURIComponent(ids)}`;
  return GET(
    new NextRequest(`${url}/api/sessions/${sessionId}/entries${query}`),
    { params: Promise.resolve({ id: sessionId }) },
  );
}

test("answers bounded labels for the requested entries, in the caller's order", async (t) => {
  const session = await scratchSession(t);

  const response = await get(session.id, [session.answer, session.question].join(","));
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.deepEqual(body.entries.map((entry) => entry.id), [session.answer, session.question]);
  assert.deepEqual(body.entries[0], { id: session.answer, type: "message", role: "assistant", text: "因为需求变了" });
  assert.deepEqual(body.entries[1], { id: session.question, type: "message", role: "user", text: "为什么要改 region edit？" });
});

test("an image-only message is labelled, and an id the session lacks is left out", async (t) => {
  const session = await scratchSession(t);

  const response = await get(session.id, `${session.image},not-a-session-entry`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.entries, [{ id: session.image, type: "message", role: "user", text: "[image]" }]);
});

test("a tool call and its result are labelled as tool activity", async (t) => {
  const session = await scratchSession(t);

  const response = await get(session.id, `${session.call},${session.result}`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.entries[0], {
    id: session.call,
    type: "message",
    role: "assistant",
    text: "[assistant]",
    tool: true,
  });
  assert.deepEqual(body.entries[1], {
    id: session.result,
    type: "message",
    role: "toolResult",
    text: "bash: first line second line",
    tool: true,
    toolName: "bash",
  });
});

test("an empty, oversized or malformed id list is refused or answered empty", async (t) => {
  const session = await scratchSession(t);

  assert.deepEqual(await (await get(session.id, "")).json(), { entries: [] });
  assert.equal((await get(session.id, "bad id")).status, 400);
  assert.equal((await get(session.id, Array.from({ length: 501 }, (_, i) => `id${i}`).join(","))).status, 400);
});

test("an unknown session is not found", async (t) => {
  await scratchSession(t);
  const response = await get("01a0000000000000000000000", "abc123");
  assert.equal(response.status, 404);
});
