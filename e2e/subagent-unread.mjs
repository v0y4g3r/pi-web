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
  await page.addInitScript(({ parentId, oldId }) => {
    if (window !== window.top || new URLSearchParams(location.search).get("session") !== parentId) return;
    const key = "pi-web:unread-session-ids";
    const marks = JSON.parse(localStorage.getItem(key) ?? "{}");
    localStorage.setItem(key, JSON.stringify({ ...marks, [oldId]: Date.now() }));
  }, { parentId, oldId: old.id });
  // Only the older sibling appears in the running poll. The new results are
  // from fast jobs that the poll never saw as live.
  const runningRoute = "**/api/agent/running";
  const recordResult = async (worker, status) => {
    appendFileSync(sessionPath(worker.id), `${JSON.stringify(result(status, new Date().toISOString()))}\n`);
    // External fixture writes do not call the server's invalidate hook.
    assert.ok((await page.request.get(`${base}/api/sessions?force=1`)).ok());
  };
  await page.route(runningRoute, async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    await route.fulfill({ json: { ...snapshot, runningSessionIds: [old.id] } });
  });
  try {
    await page.goto(`${base}/?session=${parentId}`, { waitUntil: "domcontentloaded" });
    const row = page.locator(`[data-row-key="session:group:${parentId}"]`);
    const spinner = row.getByRole("img", { name: "Agent running…", exact: true });
    const more = row.getByRole("button", { name: "More actions", exact: true });
    const unread = row.getByRole("img", { name: "New session activity", exact: true });
    const problem = row.getByRole("img", { name: "Unread sub-agent failure or stop", exact: true });
    const agents = page.getByRole("listbox", { name: "Agents", exact: true });
    const openAgents = () => page.keyboard.press("Control+s");
    const workerOption = (worker) => agents.getByRole("option", { name: new RegExp(worker.title) });
    const blueButtons = agents.getByRole("button", { name: /^Mark .* as read$/ });
    const failedDot = workerOption(failed).getByRole("img", { name: "Unread sub-agent failure or stop", exact: true });
    await spinner.waitFor();
    await row.hover();
    const [actionBox, spinnerBox] = await Promise.all([more.boundingBox(), spinner.boundingBox()]);
    assert.ok(actionBox && spinnerBox && actionBox.x + actionBox.width < spinnerBox.x, "the running indicator stays to the right of More actions on hover");
    await openAgents();
    await workerOption(finished).getByText("Interrupted", { exact: true }).waitFor();
    assert.equal(await unread.count(), 0, "a blue dot saved by an older build no longer shows in the sidebar");
    assert.equal(await blueButtons.count(), 0, "the older blue dot does not show in Agents either");

    await recordResult(finished, "completed");
    await workerOption(finished).getByText("Completed", { exact: true }).waitFor();
    assert.equal(await unread.count(), 0, "a successful subagent does not add a blue dot to the sidebar");
    assert.equal(await blueButtons.count(), 0, "a successful subagent does not add a blue dot to Agents");

    await recordResult(failed, "failed");
    await problem.waitFor();
    await failedDot.waitFor();
    assert.equal(await problem.evaluate((dot) => getComputedStyle(dot).backgroundColor), "rgb(239, 68, 68)");
    assert.equal(await failedDot.evaluate((dot) => getComputedStyle(dot).backgroundColor), "rgb(239, 68, 68)");
    const [problemBox, runningBox] = await Promise.all([problem.boundingBox(), spinner.boundingBox()]);
    assert.ok(problemBox && runningBox && problemBox.x + problemBox.width <= runningBox.x, "the unread failure stays left of the running indicator");
    assert.ok(Math.abs((runningBox.x + runningBox.width / 2) - (spinnerBox.x + spinnerBox.width / 2)) < 1, "the unread dot does not move the spinner");
    await row.getByRole("link", { name: "Unread parent" }).click();
    assert.ok(await problem.isVisible(), "opening the parent does not read its children");

    await openAgents();
    await workerOption(failed).press("Alt+Enter");
    await page.getByRole("tab", { name: `Sub-agent ${failed.title}`, exact: true }).waitFor();
    await problem.waitFor({ state: "detached" });
    assert.equal(await unread.count(), 0, "reading the failure does not expose a blue dot from the successful sibling");
    await openAgents();
    await workerOption(failed).waitFor();
    assert.equal(await failedDot.count(), 0, "reading the failure clears the Agents dot too");
    console.log("PASS: successful subagents leave no blue dot; unread failures stay red until read");
  } finally {
    await page.unroute(runningRoute);
  }
}
