import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";

export function seedSubagentUnread({ writeSession, sessionPath, timestamp }) {
  const parentId = "e2e-unread-parent";
  const children = ["finished", "failed", "old"].map((name) => ({ id: `e2e-unread-${name}`, title: `Unread ${name} worker` }));
  const prompt = (content, parentId = null) => ({ type: "message", id: "task", parentId, timestamp, message: { role: "user", content } });
  writeSession(parentId, [prompt("Unread parent")]);
  for (const { id, title } of children) {
    const entries = [
      { type: "custom", customType: "pi-web:subagent", id: "meta", parentId: null, timestamp, data: {
        version: 1, parentSessionId: parentId, parentSessionPath: sessionPath(parentId), profile: "Explore", description: title,
        resourceSnapshot: { version: 1, appendSystemPrompt: [], tools: [], loadSkills: false, loadExtensions: false },
      } },
      prompt(`${title} prompt`, "meta"),
    ];
    if (id === children[2].id) entries.push(result("completed", timestamp));
    writeSession(id, entries, sessionPath(parentId));
  }
  return { parentId, children, ids: [parentId, ...children.map(({ id }) => id)], sessionPath };
}

function result(status, timestamp) {
  return { type: "custom", customType: "pi-web:subagent-result", id: "result", parentId: "task", timestamp,
    data: { version: 1, status, completedAt: timestamp } };
}

export async function checkSubagentUnread(page, { base, fixture }) {
  const { parentId, children: [finished, failed, old], sessionPath } = fixture;
  // Only the older sibling appears in the running poll. Both new results are
  // fast jobs that the poll never saw as live.
  const runningRoute = "**/api/agent/running";
  await page.route(runningRoute, async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    await route.fulfill({ json: { ...snapshot, runningSessionIds: [old.id] } });
  });
  try {
    await page.goto(`${base}/?session=${parentId}`, { waitUntil: "domcontentloaded" });
    const row = page.locator(`[data-row-key="session:group:${parentId}"]`);
    const spinner = row.getByRole("img", { name: "Agent running…", exact: true });
    const unread = row.getByRole("img", { name: "New session activity", exact: true });
    const problem = row.getByRole("img", { name: "Unread sub-agent failure or stop", exact: true });
    await spinner.waitFor();
    assert.equal(await unread.or(problem).count(), 0, "an older completed result is not newly unread");

    for (const [worker, status] of [[finished, "completed"], [failed, "failed"]]) {
      appendFileSync(sessionPath(worker.id), `${JSON.stringify(result(status, new Date().toISOString()))}\n`);
    }
    // External fixture writes do not call the server's invalidate hook.
    const refreshed = await page.request.get(`${base}/api/sessions?force=1`);
    assert.ok(refreshed.ok());
    await problem.waitFor();
    assert.equal(await problem.evaluate((dot) => getComputedStyle(dot).backgroundColor), "rgb(239, 68, 68)");
    assert.equal(await unread.count(), 0, "red takes priority over an unread success");
    assert.ok(await spinner.isVisible(), "a new result does not hide a running sibling");
    await row.locator(".session-tree-main").click();
    assert.ok(await problem.isVisible(), "opening the parent does not read its children");

    const agents = page.getByRole("listbox", { name: "Agents", exact: true });
    const openAgents = () => page.getByRole("button", { name: /^Agents(?:$|:)/ }).click();
    await openAgents();
    await agents.getByRole("option", { name: new RegExp(failed.title) }).press("Alt+Enter");
    await page.getByRole("tab", { name: `Sub-agent ${failed.title}`, exact: true }).waitFor();
    await unread.waitFor();
    assert.equal(await unread.evaluate((dot) => getComputedStyle(dot).backgroundColor), "rgb(8, 145, 178)");
    assert.equal(await problem.count(), 0);

    await openAgents();
    await agents.getByRole("option", { name: new RegExp(finished.title) }).click();
    await page.waitForURL((url) => url.searchParams.get("session") === finished.id);
    await unread.or(problem).waitFor({ state: "detached" });
    assert.ok(await spinner.isVisible());
    console.log("PASS: unread subagent problems show red beside the spinner, then blue for remaining successes");
  } finally {
    await page.unroute(runningRoute);
  }
}
