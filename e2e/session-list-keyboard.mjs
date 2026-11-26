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
  await focused(link(neighbor)).waitFor();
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
  console.log(`PASS: Ctrl+B opens, focuses and hides the session list; arrows and Enter navigate at ${page.viewportSize().width}px`);
}
