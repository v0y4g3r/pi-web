import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { createSideChat } = await jiti.import("./side-chat-client.ts");
const { deleteSessionMember } = await jiti.import("./session-delete-client.ts");

function answer(t, status, body) {
  const calls = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  };
  t.after(() => { globalThis.fetch = previous; });
  return calls;
}
const translate = (key) => `t:${key}`;

test("a side chat is asked of the fork route, with a name only when there is one", async (t) => {
  const session = { id: "side" };
  const calls = answer(t, 200, { sessionId: "side", session });
  assert.deepEqual(await createSideChat("a/b", translate), { session });
  assert.deepEqual(await createSideChat("a", translate, "selected"), { session });
  assert.equal(calls[0].url, "/api/sessions/a%2Fb/fork");
  assert.deepEqual(calls[0].body, { side: true });
  assert.deepEqual(calls[1].body, { side: true, name: "selected" });
});

test("a refusal reads as its translated notice, anything else as what the server said", async (t) => {
  answer(t, 409, { code: "empty", error: "raw" });
  assert.deepEqual(await createSideChat("a", translate), { error: "t:sideChat.error.empty" });
  answer(t, 500, { code: "failed", error: "raw" });
  assert.deepEqual(await createSideChat("a", translate), { error: "raw" });
  answer(t, 502, "not json");
  assert.deepEqual(await createSideChat("a", translate), { error: "HTTP 502" });
});

test("deleting a family member returns its subtree ids, and reports failures", async (t) => {
  const calls = [];
  let response = Response.json({ ok: true, deleted: ["nested", "a/b"] });
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, cache: init.cache });
    return response;
  };
  t.after(() => { globalThis.fetch = previous; });

  assert.deepEqual(await deleteSessionMember("a/b", translate), { deleted: ["a/b", "nested"] });
  assert.deepEqual(calls[0], { url: "/api/sessions/a%2Fb", method: "DELETE", cache: "no-store" });

  response = new Response(null, { status: 204 });
  assert.deepEqual(await deleteSessionMember("a", translate), { error: "t:sidebar.deleteUnconfirmed" });
  response = Response.json({ ok: true, deleted: ["other"] });
  assert.deepEqual(await deleteSessionMember("a", translate), { error: "t:sidebar.deleteUnconfirmed" });
  response = Response.json({ code: "subagent-active", error: "Wait" }, { status: 409 });
  assert.deepEqual(await deleteSessionMember("a", translate), { error: "t:agentSwitcher.deleteSubagentBusy" });
  response = Response.json({ error: "raw" }, { status: 404 });
  assert.deepEqual(await deleteSessionMember("a", translate), { error: "raw" });
  response = new Response("not json", { status: 502 });
  assert.deepEqual(await deleteSessionMember("a", translate), { error: "HTTP 502" });
});
