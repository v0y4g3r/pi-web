import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const { BranchNavigator, buildActivePath, compressChain, compressedRowIds, hasSessionBranches, matchesBranchFilter, selectTopLevelBranches, visibleFoldedIds } = await jiti.import("./BranchNavigator.tsx");
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { enLocale } = await jiti.import("@/lib/i18n/messages/en.ts");

const msg = (id, role, text) => ({ type: "message", id, parentId: null, timestamp: "t", message: { role, content: text } });
const info = (id) => ({ type: "session_info", id, parentId: null, timestamp: "t", name: "x" });
const model = (id) => ({ type: "model_change", id, parentId: null, timestamp: "t", provider: "test", modelId: "test" });
const node = (entry, children = []) => ({ entry, children });

test("compressChain labels a chain by its first message entry", () => {
  const chain = node(msg("u1", "user", "原问题"), [node(msg("a1", "assistant", "回答"))]);
  const { labelEntry, node: rep } = compressChain(chain);
  assert.equal(labelEntry.id, "u1");
  assert.equal(rep.entry.id, "a1");
});

test("compressChain skips non-message entries such as session_info", () => {
  const chain = node(info("s1"), [node(msg("u1", "user", "原始问题"), [node(msg("a1", "assistant", "答"))])]);
  const { labelEntry, node: rep, skipped } = compressChain(chain);
  assert.equal(labelEntry.id, "u1");
  assert.equal(rep.entry.id, "a1");
  assert.equal(skipped, 2);
});

test("compressChain labels a projected chain by its preview but selects its representative", () => {
  const representative = {
    entry: msg("a1", "assistant", "回答"),
    children: [],
    compressedEntryIds: ["u1"],
    branchPreview: { role: "user", text: "原始问题" },
  };
  const chain = node(info("s1"), [representative]);
  const { branchPreview, node: rep, skipped } = compressChain(chain);
  assert.deepEqual(branchPreview, { role: "user", text: "原始问题" });
  assert.equal(rep.entry.id, "a1");
  assert.equal(skipped, 2);
});

test("compressChain falls back to the chain end when no message entry exists", () => {
  const chain = node(info("s1"), [node(info("s2"))]);
  const { labelEntry } = compressChain(chain);
  assert.equal(labelEntry.id, "s2");
});

test("selectTopLevelBranches returns all roots for multi-root trees", () => {
  const r1 = node(msg("u1", "user", "第一问"));
  const r2 = node(msg("u1b", "user", "第一问改"));
  assert.deepEqual(selectTopLevelBranches([r1, r2]).map((n) => n.entry.id), ["u1", "u1b"]);
});

test("selectTopLevelBranches returns children of the first branching node", () => {
  const b1 = node(msg("u2", "user", "分支一"));
  const b2 = node(msg("u2b", "user", "分支二"));
  const root = node(msg("u1", "user", "第一问"), [node(msg("a1", "assistant", "答"), [b1, b2])]);
  assert.deepEqual(selectTopLevelBranches([root]).map((n) => n.entry.id), ["u2", "u2b"]);
});

test("selectTopLevelBranches lists the one branch of a linear session", () => {
  const root = node(msg("u1", "user", "第一问"), [node(msg("a1", "assistant", "答"))]);
  // The panel still shows a row for it, so its folded messages can be read.
  assert.deepEqual(selectTopLevelBranches([root]).map((n) => n.entry.id), ["u1"]);
  assert.deepEqual(selectTopLevelBranches([]), []);
});

test("hasSessionBranches distinguishes linear sessions from branched sessions", () => {
  const linear = node(msg("u1", "user", "第一问"), [node(msg("a1", "assistant", "答"))]);
  const branched = node(msg("u1", "user", "第一问"), [
    node(msg("a1", "assistant", "答"), [
      node(msg("u2", "user", "分支一")),
      node(msg("u2b", "user", "分支二")),
    ]),
  ]);

  assert.equal(hasSessionBranches([]), false);
  assert.equal(hasSessionBranches([linear]), false);
  assert.equal(hasSessionBranches([branched]), true);
  assert.equal(hasSessionBranches([linear, branched]), true);
});

test("selectTopLevelBranches works on preview-only server projections", () => {
  const arm1 = {
    entry: msg("a2", "assistant", "答一"),
    children: [],
    compressedEntryIds: ["s1", "u2"],
    branchPreview: { role: "user", text: "分支一" },
  };
  const arm2 = {
    entry: msg("a2b", "assistant", "答二"),
    children: [],
    compressedEntryIds: ["u2b"],
    branchPreview: { role: "user", text: "分支二" },
  };
  const branchPoint = { entry: msg("a1", "assistant", "答"), children: [arm1, arm2] };
  const root = { entry: msg("u1", "user", "第一问"), children: [branchPoint] };
  const topLevel = selectTopLevelBranches([root]);
  assert.deepEqual(topLevel.map((n) => n.entry.id), ["a2", "a2b"]);
  assert.deepEqual(compressChain(topLevel[0]).branchPreview, { role: "user", text: "分支一" });
  assert.equal(compressChain(topLevel[0]).node.entry.id, "a2");
});

test("multi-root metadata chains use their user previews and assistant representatives", () => {
  const r1 = node(model("m1"), [{
    entry: msg("a1", "assistant", "回答一"),
    children: [],
    compressedEntryIds: ["u1"],
    branchPreview: { role: "user", text: "第一问" },
  }]);
  const r2 = node(info("s2"), [{
    entry: msg("a2", "assistant", "回答二"),
    children: [],
    compressedEntryIds: ["u2"],
    branchPreview: { role: "user", text: "第二问" },
  }]);
  const topLevel = selectTopLevelBranches([r1, r2]);
  assert.deepEqual(topLevel.map((n) => compressChain(n).branchPreview.text), ["第一问", "第二问"]);
  assert.deepEqual(topLevel.map((n) => compressChain(n).node.entry.id), ["a1", "a2"]);
});

// --- #509 regression: recursive tree consumption overflowed the stack on a
// linear session (depth == entry count). The iterative rewrite must survive a
// chain far deeper than V8's call-stack limit.

// Build a linear chain of `n` nodes (each child is the previous one).
function linearTree(n) {
  const nodes = [];
  let prev = null;
  for (let i = 0; i < n; i++) {
    const entry = { type: "message", id: `e${i}`, parentId: prev, timestamp: "t", message: { role: "user", content: `m${i}` } };
    nodes.push({ entry, children: [] });
    if (prev) nodes[nodes.length - 2].children = [nodes[nodes.length - 1]];
    prev = `e${i}`;
  }
  return nodes[0];
}

test("buildActivePath finds the leaf on a 6000-deep linear chain without a stack overflow", () => {
  const root = linearTree(6000);
  const path = buildActivePath([root], "e5999");
  assert.equal(path.size, 6000);
  assert.ok(path.has("e0"));
  assert.ok(path.has("e5999"));
});

test("hasSessionBranches reports false for a linear chain (no branching) and true otherwise", () => {
  assert.equal(hasSessionBranches([linearTree(5000)]), false);
  const root = linearTree(3);
  root.children[0].children[0].children = [
    { entry: { type: "message", id: "b1", parentId: "e2", timestamp: "t", message: { role: "user", content: "x" } }, children: [] },
    { entry: { type: "message", id: "b2", parentId: "e2", timestamp: "t", message: { role: "user", content: "y" } }, children: [] },
  ];
  assert.equal(hasSessionBranches([root]), true);
  assert.equal(hasSessionBranches([root]), true);
});

test("hasSessionBranches reports true for multiple root nodes (a branch from the first message)", () => {
  // Each root has a single child, so no node.children.length > 1 — only the
  // multiple-root shape makes this a branch.
  const r1 = { entry: { type: "message", id: "r1", parentId: null, timestamp: "t", message: { role: "user", content: "a" } }, children: [] };
  const r2 = { entry: { type: "message", id: "r2", parentId: null, timestamp: "t", message: { role: "user", content: "b" } }, children: [] };
  assert.equal(hasSessionBranches([r1, r2]), true);
});

test("compressChain never labels a branch with a transcript system message", () => {
  // Pi >= 0.86 roots new sessions at a system message holding the prompt.
  const system = { type: "message", id: "sys", parentId: null, timestamp: "t", message: { role: "system", content: "", sections: { preamble: "You are an expert coding assistant." } } };
  const chain = node(system, [node(msg("u1", "user", "原始问题"), [node(msg("a1", "assistant", "答"))])]);
  const { labelEntry, node: rep, skipped } = compressChain(chain);
  assert.equal(labelEntry.id, "u1");
  assert.equal(rep.entry.id, "a1");
  assert.equal(skipped, 2);
});

test("compressedRowIds names the folded entries oldest first, ending with the row", () => {
  const leaf = { entry: msg("a2", "assistant", "答"), children: [], compressedEntryIds: ["u2"] };
  const middle = { entry: msg("a1", "assistant", "中间"), children: [leaf], compressedEntryIds: ["u1"] };
  const start = { entry: info("s1"), children: [middle], compressedEntryIds: [] };

  assert.deepEqual(compressedRowIds(start), ["s1", "u1", "a1", "u2", "a2"]);
  // The count on the row is every entry it folds, the last one included.
  assert.equal(compressedRowIds(start).length, compressChain(start).skipped + 1);
});

test("a long fold pages in the rows closest to the branch, oldest behind a row", () => {
  const ids = ["a", "b", "c", "d", "e"];
  assert.deepEqual(visibleFoldedIds(ids, 1, 2), { shown: ["d", "e"], hidden: 3 });
  assert.deepEqual(visibleFoldedIds(ids, 2, 2), { shown: ["b", "c", "d", "e"], hidden: 1 });
  assert.deepEqual(visibleFoldedIds(ids, 9, 2), { shown: ids, hidden: 0 });
  assert.deepEqual(visibleFoldedIds([], 1, 2), { shown: [], hidden: 0 });
});

test("the chips keep user messages, tool calls and agent messages apart", () => {
  const user = { id: "u", type: "message", role: "user", text: "问" };
  const agent = { id: "a", type: "message", role: "assistant", text: "答" };
  const call = { id: "c", type: "message", role: "assistant", text: "tool call", tool: true };
  const result = { id: "r", type: "message", role: "toolResult", text: "bash: ls", tool: true, toolName: "bash" };
  const meta = { id: "m", type: "model_change" };
  const all = new Set(["user", "tool", "assistant"]);

  assert.equal(matchesBranchFilter(undefined, all), true, "an unloaded label is shown");
  assert.equal(matchesBranchFilter(user, new Set(["user"])), true);
  assert.equal(matchesBranchFilter(user, new Set(["assistant"])), false);
  assert.equal(matchesBranchFilter(agent, new Set(["assistant"])), true);
  assert.equal(matchesBranchFilter(agent, new Set(["tool"])), false);
  // A tool result and an assistant message that calls a tool are both "tool".
  assert.equal(matchesBranchFilter(call, new Set(["tool"])), true);
  assert.equal(matchesBranchFilter(result, new Set(["tool"])), true);
  assert.equal(matchesBranchFilter(result, new Set(["user", "assistant"])), false);
  // Structural entries are not one of the three kinds.
  assert.equal(matchesBranchFilter(meta, all), false);
});

test("a folded row offers a +N button instead of the messages it hides", () => {
  const tree = [node(msg("u1", "user", "question"), [
    node(msg("a1", "assistant", "first answer")),
    node(msg("a2", "assistant", "second answer")),
  ])];
  const render = () => renderToStaticMarkup(React.createElement(
    I18nProvider,
    null,
    React.createElement(BranchNavigator, {
      tree,
      activeLeafId: "a1",
      onLeafChange() {},
      open: true,
      hasSession: true,
      sessionId: "abc123",
    }),
  ));
  // Branches without a folded chain show no toggle.
  assert.doesNotMatch(render(), /data-branch-expand/);

  const folded = [
    node(msg("u1", "user", "question"), [
      { entry: msg("a1", "assistant", "first answer"), children: [], compressedEntryIds: ["u2"], branchPreview: { role: "user", text: "分支一" } },
      { entry: msg("a2", "assistant", "second answer"), children: [], compressedEntryIds: ["u3", "u4"], branchPreview: { role: "user", text: "分支二" } },
    ]),
  ];
  const html = renderToStaticMarkup(React.createElement(
    I18nProvider,
    null,
    React.createElement(BranchNavigator, {
      tree: folded,
      activeLeafId: "a1",
      onLeafChange() {},
      open: true,
      hasSession: true,
      sessionId: "abc123",
    }),
  ));
  assert.match(html, /data-branch-expand="1"/);
  assert.match(html, /data-branch-expand="2"/);
  assert.match(html, /aria-expanded="false"/);
  // Collapsed: no per-message rows until the reader opens the chain.
  assert.doesNotMatch(html, /data-branch-entry/);
});

test("the panel always offers the branch row and its message filters", () => {
  const linear = [node(msg("u1", "user", "问题"), [node(msg("a1", "assistant", "回答"))])];
  const html = renderToStaticMarkup(React.createElement(
    I18nProvider,
    null,
    React.createElement(BranchNavigator, {
      tree: linear,
      activeLeafId: "a1",
      onLeafChange() {},
      open: true,
      hasSession: true,
      sessionId: "abc123",
    }),
  ));
  assert.match(html, /data-branch-filter="user"/);
  assert.match(html, /data-branch-filter="tool"/);
  assert.match(html, /data-branch-filter="assistant"/);
  assert.match(html, /aria-pressed="true"/);
  // The linear session's one branch is a row (folded, so with a +N).
  assert.match(html, /data-branch-expand="1"/);
});

test("a locked navigator keeps the tree readable but offers no branch to switch to", () => {
  const tree = [node(msg("u1", "user", "question"), [
    node(msg("a1", "assistant", "first answer")),
    node(msg("a2", "assistant", "second answer")),
  ])];
  const render = (locked) => renderToStaticMarkup(React.createElement(
    I18nProvider,
    null,
    React.createElement(BranchNavigator, {
      tree,
      activeLeafId: "a1",
      onLeafChange() {},
      open: true,
      hasSession: true,
      locked,
    }),
  ));
  const lockedNotice = enLocale.messages["i18n.branchesLockedWhileRunning"].replace("'", "&#x27;");
  // The rows' own cursor: pointer to switch, default while locked. The filter
  // chips are buttons of their own and stay clickable either way.
  const rowCursors = (html) => [...html.matchAll(/data-branch-node="[^"]+"[^>]*cursor:(\w+)/g)].map((match) => match[1]);

  const unlocked = render(false);
  assert.match(unlocked, /second answer/);
  assert.deepEqual(rowCursors(unlocked), ["pointer", "pointer"]);
  assert.doesNotMatch(unlocked, new RegExp(lockedNotice));

  const locked = render(true);
  assert.match(locked, /second answer/);
  assert.match(locked, new RegExp(lockedNotice));
  assert.deepEqual(rowCursors(locked), ["default", "default"]);
});

test("a branch label cut at 40 characters never cuts an emoji in half", () => {
  // 39 letters, then an emoji whose two UTF-16 halves straddle the 40th place.
  const long = `${"x".repeat(39)}\u{1F680} and more`;
  const tree = [node(msg("u1", "user", "question"), [
    node(msg("a1", "assistant", "first answer")),
    node(msg("a2", "assistant", long)),
  ])];
  const html = renderToStaticMarkup(React.createElement(
    I18nProvider,
    null,
    React.createElement(BranchNavigator, {
      tree,
      activeLeafId: "a1",
      onLeafChange() {},
      open: true,
      hasSession: true,
    }),
  ));
  assert.match(html, new RegExp(`${"x".repeat(39)}\u{1F680}\u2026`, "u"));
  assert.doesNotMatch(html, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
});
