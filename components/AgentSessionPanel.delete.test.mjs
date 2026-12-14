import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createJiti } from "jiti";

registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith(".module.css")) return nextLoad(url, context);
    return {
      format: "module",
      shortCircuit: true,
      source: "export default new Proxy({}, { get: (_, key) => String(key) });",
    };
  },
});

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { AgentSessionPanel } = await jiti.import("./AgentSessionPanel.tsx");
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");

function session(id, relation) {
  return {
    path: `/tmp/${id}.jsonl`,
    id,
    cwd: "/tmp",
    created: "2026-01-01T00:00:00.000Z",
    modified: "2026-01-01T00:00:00.000Z",
    messageCount: 2,
    firstMessage: id,
    relation,
  };
}

const subagent = (id, status) => session(id, { kind: "subagent", parentSessionId: "main", profile: "explore", description: `Task ${id}`, status });

function render(subagents, runningSessionIds = new Set()) {
  return renderToStaticMarkup(React.createElement(
    I18nProvider,
    null,
    React.createElement(AgentSessionPanel, {
      rootSession: session("main"),
      subagents,
      selectedSessionId: "main",
      runningSessionIds,
      unreadSessions: { ids: new Set(), problemIds: new Set() },
      onMarkMemberRead() {},
      onSelectSession() {},
      onDismiss() {},
      openSubagentTabIds: new Set(),
      onToggleSubagentTab() {},
      onOpenMemberTab() {},
      onNewSideChat: async () => null,
      onRenameMember: async () => {},
      onDeleteMember: async () => null,
    }),
  ));
}

// The subagent rows that have a Delete button, by their first line, in row order.
function deletableRows(html) {
  return html.split(/(?=Task \w+<)/).slice(1)
    .filter((row) => /aria-label="Delete"/.test(row))
    .map((row) => row.match(/^Task \w+/)[0]);
}

test("only settled subagents can be deleted, including when a run has resumed (#1893)", () => {
  const html = render([
    subagent("done", "completed"), subagent("busy", "running"), subagent("broken", "failed"), subagent("resumed", "completed"),
  ], new Set(["resumed"]));
  assert.deepEqual(deletableRows(html), ["Task done", "Task broken"]);
});

const side = (id, name) => ({ ...session(id, { kind: "side", parentSessionId: "main", lastReplyAt: "2026-01-01T00:00:00.000Z" }), name });

test("every member row copies its own session id, and the main agent row does not", () => {
  const html = render([subagent("done", "completed"), side("chat", "Research")]);
  // The buttons sit beside the option, so each names the row it copies.
  for (const label of ["Task done’s session ID", "Research’s session ID"]) {
    assert.ok(html.includes(`aria-label="Copy ${label}"`), label);
  }
  assert.equal(html.match(/aria-label="Copy [^"]+’s session ID"/g)?.length, 2);
  assert.doesNotMatch(html, /Copy Main/);
});
