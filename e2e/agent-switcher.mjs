import assert from "node:assert/strict";
import { basename } from "node:path";
import { showSidebarFiles } from "./sidebar.mjs";

export async function checkNewSideChatShortcut(page, { base, sessionId }) {
  await page.goto(`${base}/?session=${sessionId}`, { waitUntil: "domcontentloaded" });
  const mainComposer = page.locator("textarea.chat-input-textarea").first();
  const panel = page.locator("#file-panel");
  const sideComposer = panel.locator("textarea.chat-input-textarea");
  const draft = "Unsent parent draft";
  let forks = 0;
  const isFork = (request) => request.method() === "POST" && /^\/api\/sessions\/[^/]+\/fork$/.test(new URL(request.url()).pathname);
  const trackFork = (request) => { if (isFork(request)) forks += 1; };
  page.on("request", trackFork);
  let sideId;
  try {
    const searchButton = page.getByRole("button", { name: "Search conversations", exact: true });
    await searchButton.click();
    await page.getByRole("searchbox", { name: /Search all conversations/ }).press("Meta+Shift+n");
    await searchButton.click();

    await mainComposer.fill(draft);
    const fork = page.waitForResponse((response) => isFork(response.request()));
    await page.keyboard.down("Meta");
    await page.keyboard.down("Shift");
    await page.keyboard.down("KeyN");
    await page.keyboard.down("KeyN"); // A held key emits another keydown.
    await page.keyboard.up("KeyN");
    await page.keyboard.up("Shift");
    await page.keyboard.up("Meta");
    const response = await fork;
    assert.ok(response.ok());
    const { session } = await response.json();
    sideId = session.id;
    assert.equal(session.relation.kind, "side");
    assert.equal(session.relation.parentSessionId, sessionId);

    await panel.getByRole("tab", { name: "Side chat", selected: true }).waitFor();
    await panel.getByText("Active branch answer", { exact: true }).waitFor();
    // The caret is in the new chat's composer, not the parent's.
    await sideComposer.evaluate((element) => element === document.activeElement).then((focused) => {
      assert.ok(focused, "the shortcut hands the caret to the new side chat");
    });
    await sideComposer.fill("Typed straight away");
    assert.equal(await sideComposer.inputValue(), "Typed straight away");
    await sideComposer.fill("");
    assert.equal(await sideComposer.inputValue(), "");
    assert.equal(await mainComposer.inputValue(), draft);
    assert.equal(new URL(page.url()).searchParams.get("session"), sessionId);
    await sideComposer.press("Meta+Shift+n");
    assert.equal(forks, 1, "holding the keys, search, and a focused side chat must not create another fork");
  } finally {
    page.off("request", trackFork);
    await mainComposer.fill("");
    if (sideId) await page.request.delete(`${base}/api/sessions/${encodeURIComponent(sideId)}`);
  }
  console.log("PASS: Cmd+Shift+N opens one empty side chat and keeps the main draft");
}

export async function checkAgentSwitcherKeyboard(page, { base, sessionId, childId, childTitle, otherSessionId }) {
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
  const agentsButton = page.getByRole("button", { name: "Agents", exact: true });
  await child.waitFor();
  await root.and(focused).waitFor();
  await switcher.getByRole("button", { name: "New side chat", exact: true }).press("Control+s");
  await switcher.waitFor({ state: "hidden" });
  await agentsButton.and(focused).waitFor();

  await page.keyboard.down("Control");
  await page.keyboard.down("s");
  await root.and(focused).waitFor();
  await page.keyboard.down("s");
  await page.keyboard.up("s");
  await page.keyboard.up("Control");
  assert.equal(await root.and(focused).isVisible(), true, "holding the shortcut does not close the switcher again");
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

  await page.keyboard.press("Control+s");
  await root.and(focused).waitFor();
  await page.keyboard.press("Control+s");
  await switcher.waitFor({ state: "hidden" });
  await activeTab.waitFor();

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
  const childAnswer = page.getByText("Sample agent answer", { exact: true });
  await childAnswer.waitFor();

  const sidebarLink = (id) => page.locator(`#session-sidebar a.session-tree-main[href="?session=${id}"]`);
  const switchAwayAndBack = async (expectedId) => {
    await sidebarLink(otherSessionId).click();
    await page.waitForURL((url) => url.searchParams.get("session") === otherSessionId);
    await sidebarLink(sessionId).click();
    await page.waitForURL((url) => url.searchParams.get("session") === expectedId, { timeout: 10_000 });
  };
  await switchAwayAndBack(childId);
  await childAnswer.waitFor();

  await page.keyboard.press("Control+s");
  await child.and(focused).waitFor();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.searchParams.get("session") === sessionId);
  await switchAwayAndBack(sessionId);
  await composer.waitFor();
  assert.equal(await composer.inputValue(), draft);
  console.log("PASS: Ctrl+S toggles Agents without closing tabs; keyboard navigation and member restore still work");
}

export async function checkAgentMemberRename(page, { base, parentId, memberId, memberTitle, touch = false }) {
  const parent = `${base}/?session=${parentId}`;
  const memberApi = `/api/sessions/${memberId}`;
  const savedTitle = `${memberTitle} (renamed)`;
  const composer = page.locator("textarea.chat-input-textarea").first();
  const agents = page.getByRole("listbox", { name: "Agents", exact: true });
  const rename = agents.getByRole("button", { name: `Rename ${memberTitle}`, exact: true });
  const renamed = agents.getByRole("button", { name: `Rename ${savedTitle}`, exact: true });
  const input = agents.getByRole("textbox", { name: "Name", exact: true });
  const memberRow = agents.getByRole("option").filter({ hasText: memberTitle });
  const filePanel = page.locator("#file-panel");
  const activeTab = filePanel.getByRole("tab", { selected: true });
  const tabComposer = filePanel.locator("textarea.chat-input-textarea");
  const draft = "Keep the open chat draft";
  const readName = async () => (await (await page.request.get(`${base}${memberApi}`)).json()).info.name;

  await page.goto(parent, { waitUntil: "domcontentloaded" });
  await composer.press("Control+s");
  await rename.waitFor();
  const bounds = await agents.boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width + 1);
  if (!touch) {
    assert.equal(Math.round(bounds.width), 516, "the desktop panel leaves room for the member buttons");
    await memberRow.press("Alt+Enter");
    await activeTab.getByText(memberTitle, { exact: true }).waitFor();
    await tabComposer.fill(draft);
    await composer.press("Control+s");
    await rename.press("Enter");
    await input.fill("Discard this change");
    await input.press("Escape");
    await rename.and(page.locator(":focus")).waitFor();
    assert.notEqual(await readName(), "Discard this change");

    await rename.press("Enter");
    const refusal = "Fixture refused this rename";
    await page.route(`**${memberApi}`, (route) => route.request().method() === "PATCH"
      ? route.fulfill({ status: 409, json: { error: refusal } })
      : route.continue());
    try {
      await input.fill(savedTitle);
      await input.press("Enter");
      await agents.getByRole("alert").filter({ hasText: refusal }).waitFor();
      assert.equal(await input.inputValue(), savedTitle, "a failed save does not lose the draft name");
      await activeTab.getByText(memberTitle, { exact: true }).waitFor();
    } finally {
      await page.unroute(`**${memberApi}`);
    }
  } else {
    await rename.tap();
    assert.equal(await input.inputValue(), memberTitle);
  }

  await input.fill(`  ${savedTitle}  `);
  if (touch) await agents.getByRole("button", { name: "Save", exact: true }).tap();
  else await input.press("Enter");
  await renamed.waitFor();
  assert.equal(await readName(), savedTitle);
  assert.equal(new URL(page.url()).searchParams.get("session"), parentId);
  if (!touch) {
    await activeTab.getByText(savedTitle, { exact: true }).waitFor();
    assert.equal(await tabComposer.inputValue(), draft);
  }
  await page.reload({ waitUntil: "domcontentloaded" });
  await composer.press("Control+s");
  await renamed.waitFor();
  console.log(`PASS: Agents renames ${touch ? "a side chat on touch" : "a subagent and its open tab"} without navigating`);
}

export async function checkOpenAgentTabInMain(page, { base, parentId, memberId, memberTitle, message, filePath }) {
  const mobile = page.viewportSize().width <= 640;
  await page.goto(`${base}/?session=${parentId}`, { waitUntil: "domcontentloaded" });
  const panel = page.locator("#file-panel");
  const openInMain = panel.getByRole("button", { name: "Open in main chat", exact: true });
  const composer = page.locator("textarea.chat-input-textarea").first();
  const parentDraft = "Draft in the parent";
  const memberDraft = "Draft in the side panel";
  await composer.fill(parentDraft);
  const fileTab = filePath ? panel.getByRole("tab", { name: basename(filePath), exact: true }) : null;
  if (fileTab) {
    await showSidebarFiles(page);
    await page.getByTitle(filePath.replace(/\\/g, "/"), { exact: true }).click();
    await fileTab.waitFor();
    assert.equal(await openInMain.count(), 0, "a file tab has no chat action");
  }
  await composer.press("Control+s");
  const agents = page.getByRole("listbox", { name: "Agents", exact: true });
  await agents.getByRole("option").filter({ hasText: memberTitle }).press("Alt+Enter");
  const memberTab = panel.getByRole("tab", { includeHidden: true }).filter({ hasText: memberTitle });
  await memberTab.and(panel.getByRole("tab", { selected: true })).waitFor();
  await panel.getByText(message, { exact: true }).waitFor();
  await panel.locator("textarea.chat-input-textarea").fill(memberDraft);
  if (mobile) {
    await openInMain.tap();
  } else {
    await panel.getByRole("button", { name: "Expand file panel", exact: true }).click();
    await panel.getByRole("button", { name: "Restore file panel width", exact: true }).waitFor();
    await openInMain.press("Enter");
  }

  await page.waitForURL((url) => url.searchParams.get("session") === memberId);
  await memberTab.waitFor({ state: "detached" });
  await page.getByText(message, { exact: true }).waitFor();
  assert.equal(await composer.inputValue(), memberDraft, "the selected session keeps its draft");
  if (fileTab) {
    await fileTab.and(panel.getByRole("tab", { selected: true })).waitFor();
    await panel.getByRole("button", { name: "Expand file panel", exact: true }).waitFor();
  } else {
    await panel.waitFor({ state: "hidden" });
  }
  await composer.fill("");
  await page.getByRole("button", { name: "Main agent", exact: true }).click();
  await page.waitForURL((url) => url.searchParams.get("session") === parentId);
  await composer.waitFor();
  assert.equal(await composer.inputValue(), parentDraft, "returning to the parent keeps its own draft");
  await composer.fill("");
  console.log(`PASS: ${memberTitle} opens in the main chat from the panel toolbar without losing its draft`);
}
