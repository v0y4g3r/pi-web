import assert from "node:assert/strict";

export async function checkAgentSwitcherKeyboard(page, { base, sessionId, childTitle }) {
  await page.goto(`${base}/?session=${sessionId}`, { waitUntil: "domcontentloaded" });
  const switcher = page.getByRole("listbox", { name: "Agents", exact: true });
  const searchButton = page.getByRole("button", { name: "Search conversations", exact: true });
  await searchButton.click();
  const search = page.getByRole("searchbox", { name: /Search all conversations/ });
  await search.fill("branch");
  await search.press("Control+a");
  assert.equal(await switcher.isVisible(), false, "the search field keeps Ctrl+A");
  await searchButton.click();

  const composer = page.locator("textarea.chat-input-textarea").first();
  const draft = "Unsent agent switcher draft";
  await composer.fill(draft);
  await composer.press("Control+a");
  const focused = page.locator(":focus");
  const root = switcher.getByRole("option", { name: /^Main agent/ });
  const child = switcher.getByRole("option").filter({ hasText: childTitle });
  await child.waitFor();
  await root.and(focused).waitFor();
  await switcher.getByRole("button", { name: "New side chat", exact: true }).press("Control+a");
  await root.and(focused).waitFor();
  await page.keyboard.press("ArrowDown");
  await child.and(focused).waitFor();
  await page.keyboard.press("ArrowUp");
  await root.and(focused).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  const panel = page.locator("#file-panel");
  const tab = panel.getByRole("tab", { name: `Sub-agent ${childTitle}`, exact: true });
  const activeTab = tab.and(panel.getByRole("tab", { selected: true }));
  await activeTab.and(focused).waitFor();
  const expand = panel.getByRole("button", { name: "Expand file panel", exact: true });
  await expand.waitFor();
  assert.equal(await expand.getAttribute("aria-pressed"), "false");
  await switcher.waitFor({ state: "hidden" });

  await page.keyboard.press("Control+a");
  await root.and(focused).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Alt+Enter");
  await panel.getByRole("button", { name: "Restore file panel width", exact: true, pressed: true }).waitFor();
  await activeTab.and(focused).waitFor();
  await panel.getByText("Sample agent answer", { exact: true }).waitFor();
  await switcher.waitFor({ state: "hidden" });

  // The toolbar is inert under the expanded viewer but the shortcut still reaches it.
  await page.keyboard.press("Control+a");
  await root.and(focused).waitFor();
  await page.keyboard.press("Escape");
  await switcher.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Agents", exact: true }).and(focused).waitFor();
  assert.equal(await tab.count(), 1, "opening the same subagent reuses its tab");
  assert.equal(new URL(page.url()).searchParams.get("session"), sessionId);
  assert.equal(await composer.inputValue(), draft);
  console.log("PASS: Ctrl+A, arrows, Enter and Alt+Enter open the selected agent in a split or full-width tab");
}
