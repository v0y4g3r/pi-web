import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject() {
  return import("./git-graph.ts");
}

const commit = (sha, ...parents) => ({ sha, parents });

test("a linear history keeps one lane", async () => {
  const { buildGitGraph, gitGraphLaneCount } = await loadSubject();
  const rows = buildGitGraph([commit("c3", "c2"), commit("c2", "c1"), commit("c1")]);

  assert.deepEqual(rows.map((row) => row.lane), [0, 0, 0]);
  assert.deepEqual(rows[0].edges, [{ sha: "c2", lane: 0 }]);
  assert.deepEqual(rows[2].after, []);
  assert.equal(gitGraphLaneCount(rows), 1);
});

test("a merge opens a second lane and closes it at the shared parent", async () => {
  const { buildGitGraph } = await loadSubject();
  const rows = buildGitGraph([
    commit("m", "a", "b"),
    commit("a", "root"),
    commit("b", "root"),
    commit("root"),
  ]);

  assert.deepEqual(rows[0].before, ["m"]);
  assert.deepEqual(rows[0].edges, [{ sha: "a", lane: 0 }, { sha: "b", lane: 1 }]);
  assert.deepEqual(rows[0].after, ["a", "b"]);
  // The trunk stays in lane 0 while the side branch runs beside it.
  assert.deepEqual(rows.slice(1).map((row) => [row.sha, row.lane]), [["a", 0], ["b", 1], ["root", 0]]);
  // The second branch's parent is already a lane: no third lane appears.
  assert.deepEqual(rows[2].edges, [{ sha: "root", lane: 0 }]);
  assert.deepEqual(rows[3].after, []);
});

test("a page that starts mid-history opens a lane for its commit", async () => {
  const { buildGitGraph } = await loadSubject();
  const rows = buildGitGraph([commit("c2", "c1"), commit("c1")]);

  assert.equal(rows[0].lane, 0);
  assert.deepEqual(rows[0].before, ["c2"]);
  assert.deepEqual(rows[0].after, ["c1"]);
});

test("a commit whose parents lie below the page leaves an open lane", async () => {
  const { buildGitGraph } = await loadSubject();
  const rows = buildGitGraph([commit("c2", "c1")]);

  assert.deepEqual(rows[0].after, ["c1"]);
});

test("an empty page has no rows", async () => {
  const { buildGitGraph, gitGraphLaneCount } = await loadSubject();
  assert.deepEqual(buildGitGraph([]), []);
  assert.equal(gitGraphLaneCount([]), 0);
});
