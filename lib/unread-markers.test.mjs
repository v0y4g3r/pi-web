import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  createServerClock,
  isMarkRead,
  manualMarkTime,
  needsRead,
  newMemberResults,
  parseUnreadMarks,
  sameMarksOr,
  serializeUnreadMarks,
  unreadCompletionIds,
  unreadIdsOf,
  unreadProblemIdsOf,
  withoutReadMarks,
  withoutSubagentSuccessMarks,
} = await jiti.import("./unread-markers.ts");

test("markers round-trip through storage, and the id list of older builds reads as markers any read clears", () => {
  const marks = new Map([["a", 10], ["b", 20]]);
  const raw = serializeUnreadMarks(marks);
  assert.deepEqual([...parseUnreadMarks(raw)], [["a", 10], ["b", 20]]);
  assert.equal(serializeUnreadMarks(new Map()), null);

  assert.deepEqual([...parseUnreadMarks('["a","b",3]')], [["a", 0], ["b", 0]]);
  assert.deepEqual([...parseUnreadMarks('{"a":1,"b":-1,"c":"2","d":null}')], [["a", 1]]);
  assert.deepEqual([...parseUnreadMarks("{not json")], []);
  assert.deepEqual([...parseUnreadMarks(null)], []);
});

test("an adoption keeps the same Map while nothing changed, times included", () => {
  const previous = new Map([["a", 1]]);
  assert.equal(sameMarksOr(previous, new Map([["a", 1]])), previous);
  assert.notEqual(sameMarksOr(previous, new Map([["a", 2]])), previous);
  assert.notEqual(sameMarksOr(previous, new Map([["b", 1]])), previous);
});

test("a read clears only the markers set before it", () => {
  assert.equal(isMarkRead(100, undefined), false);
  assert.equal(isMarkRead(100, 99), false);
  assert.equal(isMarkRead(100, 100), true);

  const marks = new Map([["office", 100], ["later", 300], ["never", 50]]);
  // Read at the office at 200: the dot set at home at 100 goes; the run that
  // finished after that read (marked at 300) keeps its dot; an unread one stays.
  const readAt = { office: 200, later: 200 };
  assert.deepEqual([...withoutReadMarks(marks, readAt)], [["later", 300], ["never", 50]]);
  assert.deepEqual([...unreadIdsOf(marks, readAt)], ["later", "never"]);
  // Nothing covered: the same Map, so the cleanup effect settles.
  assert.equal(withoutReadMarks(marks, { other: 999 }), marks);
  assert.equal(withoutReadMarks(marks, undefined), marks);
  // A legacy marker (0) goes with any read of it.
  assert.deepEqual([...withoutReadMarks(new Map([["old", 0]]), { old: 1 })], []);
});

test("shared dots use recorded unread main completions and wait for active tasks", () => {
  const state = {
    version: 1, revision: 1, projects: {},
    sessions: { archived: { archivedAt: 200 } },
    completedAt: { main: 200, read: 100, archived: 100, waiting: 200, running: 200, side: 200, missing: 200 },
    readAt: { main: 100, read: 100 },
  };
  const sessions = ["main", "old-no-record", "read", "archived", "waiting", "running"].map((id) => ({ id, modified: new Date(500).toISOString() }));
  sessions.push({ id: "side", relation: { kind: "side", parentSessionId: "main" } });
  assert.deepEqual([...unreadCompletionIds(sessions, state, new Set(["running"]), new Set(["waiting"]))], ["main"]);
});

test("only new side-chat replies and subagent failures or stops create member markers", () => {
  const since = Date.parse("2026-01-01T00:00:00Z");
  const subagent = (id, at, status) => ({ id, relation: { kind: "subagent", result: { completedAt: new Date(at).toISOString(), status } } });
  const side = (id, at) => ({ id, relation: { kind: "side", lastReplyAt: new Date(at).toISOString() } });
  const observed = new Map([["seen-failure", since + 1], ["retry", since + 1], ["side-follow-up", since + 1]]);
  const sessions = [
    subagent("old-failure", since - 1, "failed"), subagent("seen-failure", since + 1, "failed"),
    subagent("success", since + 2, "completed"), subagent("retry", since + 2, "completed"),
    subagent("failed", since + 3, "failed"), subagent("stopped", since + 4, "aborted"),
    { id: "queued", relation: { kind: "subagent", status: "queued" } },
    { id: "interrupted", relation: { kind: "subagent", status: "interrupted" } },
    { id: "side-without-reply", relation: { kind: "side" } },
    side("old-side-reply", since - 1), side("side-follow-up", since + 5),
  ];
  assert.deepEqual([...newMemberResults(sessions, since, observed)], [
    ["failed", { at: since + 3, problem: true }],
    ["stopped", { at: since + 4, problem: true }],
    ["side-follow-up", { at: since + 5, problem: false }],
  ]);
});

test("old subagent success marks disappear, but an earlier unread failure stays red until read", () => {
  const marks = parseUnreadMarks('{"main":200,"side":200,"success":200,"retry":{"at":200,"problemAt":100}}');
  const sessions = [
    { id: "main" },
    { id: "side", relation: { kind: "side" } },
    { id: "success", relation: { kind: "subagent", status: "completed" } },
    { id: "retry", relation: { kind: "subagent", status: "completed" } },
  ];
  const cleaned = withoutSubagentSuccessMarks(marks, sessions);
  assert.deepEqual([...unreadIdsOf(cleaned, { retry: 99 })], ["main", "side", "retry"]);
  assert.deepEqual([...unreadProblemIdsOf(cleaned, { retry: 99 })], ["retry"]);
  assert.deepEqual([...unreadIdsOf(cleaned, { retry: 100 })], ["main", "side"]);
});

test("a hand-set marker is dated after the session's last read", () => {
  assert.equal(manualMarkTime(500, undefined), 500);
  assert.equal(manualMarkTime(500, 400), 500);
  // The page's estimate of the server's clock lags a read it just made.
  assert.equal(manualMarkTime(500, 600), 601);
  assert.equal(isMarkRead(manualMarkTime(500, 600), 600), false);
});

test("a look writes a read only when there is something new to read", () => {
  const base = { readAt: 100, modifiedMs: 90, marked: false, pending: false };
  assert.equal(needsRead(base), false, "nothing changed since the last read");
  assert.equal(needsRead({ ...base, modifiedMs: 150 }), true, "changed since");
  assert.equal(needsRead({ ...base, readAt: undefined }), true, "never read");
  assert.equal(needsRead({ ...base, marked: true }), true, "this browser has a dot for it");
  assert.equal(needsRead({ ...base, pending: true }), true, "a run ended here while nobody looked");
  assert.equal(needsRead({ ...base, modifiedMs: undefined }), false);
});

test("the server clock is estimated from the poll's round trip", () => {
  let now = 1_000;
  const clock = createServerClock(() => now);
  assert.equal(clock.toServer(), 1_000, "one clock until a poll answers");
  // Sent at 1000, answered at 1100; the server said 5050 (its midpoint is 1050 here).
  clock.note(5_050, 1_000, 1_100);
  assert.equal(clock.toServer(1_050), 5_050);
  now = 2_000;
  assert.equal(clock.toServer(), 6_000);
  clock.note(Number.NaN, 0, 0);
  assert.equal(clock.toServer(), 6_000, "a bad answer is ignored");
});
