import assert from "node:assert/strict";

export async function checkAgentSwitcherKeyboard(page, { base, sessionId, childId, childTitle }) {
  await page.goto(`${base}/?session=${sessionId}`, { waitUntil: "domcontentloaded" });
  const switcher = page.getByRole("listbox", { name: "Agents", exact: true });
  const searchButton = page.getByRole("button", { name: "Search conversations", exact: true });
  await searchButton.click();
  const search = page.getByRole("searchbox", { name: /Search all conversations/ });
  await search.fill("branch");
  await search.press("Control+s");
  assert.equal(await switcher.isVisible(), false, "Ctrl+S does not open Agents from search");
  await searchButton.click();

  const composer = page.locator("textarea.chat-input-textarea").first();
  const draft = "Unsent agent switcher draft";
  await composer.fill(draft);
  await composer.press("Control+a");
  assert.deepEqual(await composer.evaluate((textarea) => [textarea.selectionStart, textarea.selectionEnd]), [0, draft.length]);
  await composer.press("Control+s");
  const focused = page.locator(":focus");
  const root = switcher.getByRole("option", { name: /^Main agent/ });
  const child = switcher.getByRole("option").filter({ hasText: childTitle });
  await child.waitFor();
  await root.and(focused).waitFor();
  await switcher.getByRole("button", { name: "New side chat", exact: true }).press("Control+s");
  await root.and(focused).waitFor();
  await page.keyboard.press("ArrowDown");
  await child.and(focused).waitFor();
  await page.keyboard.press("ArrowUp");
  await root.and(focused).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Alt+Enter");

  const panel = page.locator("#file-panel");
  const tab = panel.getByRole("tab", { name: `Sub-agent ${childTitle}`, exact: true });
  const activeTab = tab.and(panel.getByRole("tab", { selected: true }));
  await activeTab.and(focused).waitFor();
  const expand = panel.getByRole("button", { name: "Expand file panel", exact: true });
  await expand.waitFor();
  assert.equal(await expand.getAttribute("aria-pressed"), "false");
  await panel.getByText("Sample agent answer", { exact: true }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("session"), sessionId);
  assert.equal(await composer.inputValue(), draft);

  // Alt+Enter opens rather than toggles the tab; an existing tab stays open.
  await page.keyboard.press("Control+s");
  await root.and(focused).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Alt+Enter");
  await activeTab.and(focused).waitFor();
  assert.equal(await tab.count(), 1);

  await page.keyboard.press("Control+s");
  await root.and(focused).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.searchParams.get("session") === childId);
  await switcher.waitFor({ state: "hidden" });
  await tab.waitFor({ state: "detached" });
  await page.getByText("Sample agent answer", { exact: true }).waitFor();

  await page.keyboard.press("Control+s");
  await child.and(focused).waitFor();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.searchParams.get("session") === sessionId);
  await composer.waitFor();
  assert.equal(await composer.inputValue(), draft);
  console.log("PASS: Ctrl+S and arrows navigate Agents; Enter opens the main chat and Alt+Enter opens the side panel");
}
