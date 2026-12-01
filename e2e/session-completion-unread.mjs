import assert from "node:assert/strict";
import { join } from "node:path";
import { createJiti } from "jiti";

export async function checkSharedCompletionUnread({ browser, base, agentDir, sessionId, otherId }) {
  const { recordSessionCompletion } = await createJiti(import.meta.url).import("../lib/session-ui-state.ts");
  const viewport = { width: 1280, height: 800 };
  const first = await browser.newPage({ viewport, locale: "en-US" });
  let second;
  const row = (page) => page.locator(`[data-row-key="session:group:${sessionId}"]`);
  const dot = (page) => row(page).getByRole("img", { name: "New session activity", exact: true });
  try {
    await first.goto(`${base}/?session=${otherId}`, { waitUntil: "domcontentloaded" });
    await row(first).waitFor();
    assert.equal(await dot(first).count(), 0, "old replies do not create a completion mark");

    // Simulate a server-side completion without starting a model in the browser suite.
    await recordSessionCompletion(sessionId, Date.now(), join(agentDir, "pi-web-session-state.json"));
    await dot(first).waitFor();

    // newPage creates an independent context: no storage events cross it.
    // Restoring the selected chat without looking must not acknowledge it.
    second = await browser.newPage({ viewport, locale: "en-US" });
    await second.goto(`${base}/?session=${sessionId}`, { waitUntil: "domcontentloaded" });
    await dot(second).waitFor();
    assert.ok(await dot(first).isVisible(), "a passive open does not read the task");

    const read = second.waitForResponse((response) => {
      const request = response.request();
      if (new URL(response.url()).pathname !== "/api/sessions/ui-state" || request.method() !== "POST") return false;
      const body = request.postDataJSON();
      return body.action === "read" && body.ids.includes(sessionId);
    });
    await second.bringToFront();
    await row(second).getByRole("link").click();
    assert.ok((await read).ok());
    await dot(second).waitFor({ state: "hidden" });
    await first.bringToFront();
    await dot(first).waitFor({ state: "hidden" });
    console.log("PASS: a main completion appears in a new browser context and an attended read clears both dots");
  } finally {
    await second?.context().close();
    await first.context().close();
  }
}
