import assert from "node:assert/strict";

export async function checkSessionListKeyboard(page, { base, sessionId }) {
  const mobile = page.viewportSize().width <= 640;
  await page.goto(`${base}/?session=${sessionId}&sidebar=collapsed`, { waitUntil: "domcontentloaded" });
  const panel = page.locator("#session-sidebar-panel-sessions");
  const toggle = page.locator('button[aria-keyshortcuts="Control+B"]');
  const expanded = (open) => toggle.and(page.locator(`[aria-expanded="${open}"]`));
  const composer = page.locator("textarea.chat-input-textarea").first();
  const focused = (locator) => locator.and(page.locator(":focus"));
  const currentHref = `?session=${sessionId}`;
  const link = (href) => panel.locator(`a.session-tree-main[href="${href}"]`);
  const current = link(currentHref);

  await expanded(false).waitFor();
  await composer.press("Control+b");
  await expanded(true).waitFor();
  await focused(current).waitFor();
  assert.equal(await current.evaluate((control) => getComputedStyle(control).outlineStyle), "none",
    "the selected row is highlighted without a separate outline around its title");

  await page.keyboard.press("Control+b");
  await focused(expanded(false)).waitFor();
  await page.keyboard.press("Control+b");
  await focused(current).waitFor();

  if (mobile) {
    const files = page.getByRole("tab", { name: "Files", exact: true });
    await files.click();
    await files.press("Control+b");
  } else {
    const search = page.getByRole("button", { name: "Search conversations", exact: true });
    await search.click();
    const query = page.getByRole("searchbox", { name: /Search all conversations/ });
    await query.fill("branch");
    await query.press("Control+b");
  }
  await focused(current).waitFor();
  assert.equal(await expanded(true).count(), 1, "focus outside the list does not close the sidebar");

  const listed = await panel.locator("a.session-tree-main").evaluateAll((links) => links.map((node) => node.getAttribute("href")));
  const index = listed.indexOf(currentHref);
  const neighbor = listed[index + 1] ?? listed[index - 1];
  assert.ok(neighbor, "the fixture has another session in the list");
  const down = listed[index + 1] !== undefined;
  const step = down ? "ArrowDown" : "ArrowUp";
  await page.keyboard.press(step);
  const focusedNeighbor = focused(link(neighbor));
  await focusedNeighbor.waitFor();
  assert.equal(await focusedNeighbor.evaluate((control) => getComputedStyle(control).outlineStyle), "solid",
    "moving to an unselected session still shows keyboard focus");
  assert.equal(new URL(page.url()).searchParams.get("session"), sessionId, "arrows move focus without opening a session");
  await page.keyboard.press(down ? "ArrowUp" : "ArrowDown");
  await focused(current).waitFor();
  await page.evaluate(() => { window.__sessionKeyboardDocument = true; });
  await page.keyboard.press(step);
  await focused(link(neighbor)).waitFor();
  await page.keyboard.press("Enter");
  const nextId = new URLSearchParams(neighbor).get("session");
  await page.waitForURL((url) => url.searchParams.get("session") === nextId);
  assert.equal(await page.evaluate(() => window.__sessionKeyboardDocument), true, "Enter opens in place");
  await expanded(!mobile).waitFor();
  await focused(composer).waitFor();
  const draft = "Continue in the opened session";
  await page.keyboard.insertText(draft);
  assert.equal(await composer.inputValue(), draft);

  // Enter on the current session must focus the same composer without sending its draft.
  await page.keyboard.press("Control+b");
  await focused(link(neighbor)).waitFor();
  const agentRoute = `**/api/agent/${nextId}`;
  const sends = ["prompt", "steer", "follow_up"];
  const blockSend = (route) => route.request().method() === "POST" && sends.includes(route.request().postDataJSON()?.type)
    ? route.abort()
    : route.continue();
  await page.route(agentRoute, blockSend);
  try {
    await page.keyboard.down("Enter");
    await focused(composer).waitFor();
    if (!mobile) await page.keyboard.down("Enter"); // A held key must not send a second Enter into the composer.
    assert.equal(await composer.inputValue(), draft);
  } finally {
    await page.keyboard.up("Enter");
    await page.unroute(agentRoute, blockSend);
  }
  await composer.fill("");
  console.log(`PASS: Ctrl+B focuses the session list; Enter opens the focused session and hands focus to its composer at ${page.viewportSize().width}px`);
}
