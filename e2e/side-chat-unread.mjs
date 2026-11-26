import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";

const parentTitle = "Parent for unread side chat";
const sideTitle = "Background side chat";
const answerText = "Reply finished while the side chat was closed";

export function seedSideChatUnread({ writeSession, sessionPath, timestamp }) {
  const parentId = "e2e-side-unread-parent";
  const sideId = "e2e-side-unread-chat";
  const root = { type: "message", id: "root", parentId: null, timestamp, message: { role: "user", content: parentTitle } };
  writeSession(parentId, [root]);
  writeSession(sideId, [
    { type: "custom", customType: "pi-web:side", id: "meta", parentId: null, timestamp,
      data: { version: 1, parentSessionId: parentId, createdAt: timestamp } },
    { ...root, parentId: "meta" },
    { type: "custom_message", customType: "pi-web:side-boundary", id: "boundary", parentId: "root", timestamp,
      display: false, content: "End of inherited history" },
    { type: "session_info", id: "title", parentId: "boundary", timestamp, name: sideTitle },
    { type: "message", id: "question", parentId: "title", timestamp, message: { role: "user", content: "Side chat question" } },
  ], sessionPath(parentId));
  return { parentId, sideId, sidePath: sessionPath(sideId), startedAt: Date.parse(timestamp) };
}

export async function checkSideChatUnread(page, { base, fixture }) {
  const { parentId, sideId, sidePath, startedAt } = fixture;
  const runningRoute = "**/api/agent/running";
  let running = true;
  await page.route(runningRoute, async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    await route.fulfill({ json: { ...snapshot, runningSessionIds: running ? [sideId] : [] } });
  });
  try {
    await page.goto(`${base}/?session=${parentId}`, { waitUntil: "domcontentloaded" });
    const row = page.locator(`[data-row-key="session:group:${parentId}"]`);
    const spinner = row.getByRole("img", { name: "Agent running…", exact: true });
    const unread = row.getByRole("img", { name: "New session activity", exact: true });
    await spinner.waitFor();
    await page.keyboard.press("Control+s");
    const agents = page.getByRole("listbox", { name: "Agents", exact: true });
    const side = agents.getByRole("option", { name: new RegExp(sideTitle) });
    const sideDot = side.getByRole("img", { name: "New session activity", exact: true });
    await side.getByText("Running", { exact: true }).waitFor();
    assert.equal(await unread.count(), 0, "sending the side prompt does not mark it unread");
    assert.equal(await sideDot.count(), 0, "the running side chat has no unread reply yet");

    // Save a reply that started before the sidebar loaded. Its save time is
    // what makes it new. The force scan stands in for agent_end's invalidation.
    appendFileSync(sidePath, `${JSON.stringify({
      type: "message", id: "reply", parentId: "question", timestamp: new Date().toISOString(),
      message: { role: "assistant", timestamp: startedAt, stopReason: "stop", content: [{ type: "text", text: answerText }] },
    })}\n`);
    assert.ok((await page.request.get(`${base}/api/sessions?force=1`)).ok());
    running = false;
    await spinner.waitFor({ state: "detached" });
    await unread.waitFor({ timeout: 12_000 });
    const color = await unread.evaluate((dot) => getComputedStyle(dot).backgroundColor);
    assert.equal(color, "rgb(8, 145, 178)");
    await sideDot.waitFor();
    assert.equal(await sideDot.evaluate((dot) => getComputedStyle(dot).backgroundColor), color);
    await row.getByRole("link", { name: new RegExp(parentTitle) }).click();
    assert.ok(await unread.isVisible(), "the parent does not read the side chat");

    await page.keyboard.press("Control+s");
    await sideDot.waitFor();
    await side.press("Alt+Enter");
    await page.getByRole("tab", { name: "Side chat", exact: true }).waitFor();
    await page.getByText(answerText, { exact: true }).waitFor();
    await unread.waitFor({ state: "detached" });
    await page.keyboard.press("Control+s");
    await side.waitFor();
    assert.equal(await sideDot.count(), 0, "reading the side chat clears the mark in Agents too");
    console.log("PASS: an unread side-chat reply shows a blue dot in the sidebar and live Agents list until read");
  } finally {
    await page.unroute(runningRoute);
  }
}
