import assert from "node:assert/strict";
import { showSidebarFiles } from "./sidebar.mjs";

export const filePanelFixture = `<!doctype html><html><head><script>
localStorage.setItem("number", 42);
sessionStorage.setItem("flag", true);
localStorage.setItem("remove", "gone");
localStorage.removeItem("remove");
localStorage.named = "property value";
const named = localStorage.getItem("named");
delete localStorage.named;
let parentDenied = false;
try { window.parent.document.body; } catch (error) { parentDenied = error.name === "SecurityError"; }
document.documentElement.setAttribute("data-storage-result", JSON.stringify({
  local: localStorage.getItem("number"),
  session: sessionStorage.getItem("flag"),
  separate: sessionStorage.getItem("number"),
  removed: localStorage.getItem("remove"),
  length: localStorage.length,
  key: localStorage.key(0),
  named,
  parentDenied,
  origin: self.origin
}));
</script></head><body style="margin:20px;min-height:2400px">
<label>Notes <input id="notes"></label>
<label>Filter <select id="filter"><option>All</option><option>Pending</option></select></label>
<p>HTML preview state must survive layout changes.</p>
<script>window.previewInstance = Math.random();</script></body></html>`;

// Over 256 KB so the preview must use the full-file download rather than the
// source view's first chunk. The first script precedes any explicit head.
export const largeStorageFixture = `<!doctype html><!-- <head> in a comment --><html lang="en">
<script>
localStorage.setItem("large", "ready");
sessionStorage.named = "separate";
document.documentElement.dataset.largeStorage = JSON.stringify({
  value: localStorage.getItem("large"),
  session: sessionStorage.getItem("named"),
  mode: document.compatMode
});
</script><body><p>Large HTML preview ready</p><!--${"x".repeat(300 * 1024)}--></body></html>`;

export const linkedSourceFixture = Array.from({ length: 200 }, (_, index) =>
  `export const sample${index + 1} = ${index + 1};`).join("\n");

export async function checkLinkedSourceLines(page) {
  for (const [label, start, end] of [["linked-source.ts:82", 82, 82], ["linked-source.ts:123-125", 123, 125]]) {
    await page.getByRole("link", { name: label, exact: true }).click();
    // A highlighted row anywhere in the DOM isn't enough: it must be in the pane's viewport.
    await page.waitForFunction(({ start, end }) => {
      const content = document.querySelector("#file-panel .file-viewer-content");
      if (!content?.scrollTop) return false;
      const rows = [...content.querySelectorAll(".file-source-line.is-link-target")];
      if (rows.length !== end - start + 1) return false;
      const viewport = content.getBoundingClientRect();
      return rows.every((row, index) => {
        const bounds = row.getBoundingClientRect();
        return Number(row.dataset.lineNumber) === start + index
          && bounds.top >= viewport.top && bounds.bottom <= viewport.bottom
          && getComputedStyle(row).backgroundColor !== "rgba(0, 0, 0, 0)";
      });
    }, { start, end });
    // Keep the same file tab open to exercise the jump again on the next link.
    await page.locator("#file-panel").getByRole("button", { name: "Hide file panel", exact: true }).click();
  }
  console.log(`PASS: assistant source anchors scroll and highlight a line and range at ${page.viewportSize().width}px`);
}

export async function checkFilePanel(page, filePath) {
  const showSidebar = page.getByRole("button", { name: "Show sidebar", exact: true });
  if (await showSidebar.isVisible()) await showSidebar.click();
  // The explorer lives in the sidebar's files: below the sessions, or its tab.
  await showSidebarFiles(page);
  // The DOM title normalizes Windows paths to forward slashes
  // (lib/file-paths.ts normalizeFilePathSlashes), so match in that form.
  await page.getByTitle(filePath.replace(/\\/g, "/"), { exact: true }).click();
  const panel = page.locator("#file-panel");
  const iframe = panel.locator("iframe:visible");
  await iframe.waitFor();
  let frame = await (await iframe.elementHandle()).contentFrame();
  await frame.locator("#notes").waitFor();
  assert.equal(await iframe.getAttribute("sandbox"), "allow-scripts");
  assert.deepEqual(JSON.parse(await frame.locator("html").getAttribute("data-storage-result")), {
    local: "42", session: "true", separate: null, removed: null, length: 1, key: "number",
    named: "property value", parentDenied: true, origin: "null",
  }, "the preview's first script can use both isolated storage objects without accessing its parent");
  await frame.evaluate(() => localStorage.setItem("ephemeral", "preview only"));
  await panel.getByRole("button", { name: "Source", exact: true }).click();
  const source = await panel.locator(".file-viewer-content:visible").innerText();
  assert.ok(source.includes('localStorage.setItem("number", 42)'));
  assert.ok(!source.includes("data-pi-web-polyfill"), "the source view must remain unchanged");
  await panel.getByRole("button", { name: "Preview", exact: true }).click();
  await iframe.waitFor();
  frame = await (await iframe.elementHandle()).contentFrame();
  await frame.locator("#notes").waitFor();
  assert.equal(await frame.evaluate(() => localStorage.getItem("ephemeral")), null, "a remounted preview gets fresh in-memory storage");
  await frame.locator("#notes").fill("Keep this note");
  await frame.locator("#filter").selectOption({ label: "Pending" });
  await frame.evaluate(() => scrollTo(0, 120));
  const instance = await frame.evaluate(() => window.previewInstance);
  const width = () => panel.evaluate(async el => {
    await new Promise(requestAnimationFrame);
    await Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {})));
    return el.getBoundingClientRect().width;
  });
  const storedWidths = () => page.evaluate(() => [
    localStorage.getItem("pi-sidebar-width"), localStorage.getItem("pi-right-panel-width"),
  ]);
  const toggle = panel.getByRole("button", { name: "Expand file panel", exact: true });
  if (page.viewportSize().width <= 640) {
    assert.equal(await toggle.isVisible(), false, "Mobile already uses full width");
  } else {
    // Include a manually resized split in the round trip.
    const separator = page.locator('[data-resize-handle="right-panel"]');
    if (await separator.isVisible()) await separator.press("ArrowLeft");
    const originalWidth = await width();
    const originalStored = await storedWidths();
    const sessionInfo = page.getByRole("button", { name: "Session info", exact: true });
    const sessionPopover = page.locator(".session-info-popover");
    for (let i = 0; i < 2; i++) {
      await sessionInfo.click();
      await sessionPopover.waitFor();
      await toggle.click();
      assert.equal(await sessionPopover.count(), 0, "Full-width mode dismisses inert top-bar menus");
      assert.equal(await panel.getByRole("button", { name: "Restore file panel width", exact: true }).getAttribute("aria-pressed"), "true");
      assert.equal(Math.round(await width()), page.viewportSize().width);
      assert.equal(await page.locator("#session-sidebar").evaluate(el => el.inert), true);
      assert.equal(await frame.evaluate(() => window.previewInstance), instance);
      assert.equal(await frame.evaluate(() => scrollY), 120);
      assert.equal(await frame.locator("#notes").inputValue(), "Keep this note");
      assert.equal(await frame.locator("#filter").inputValue(), "Pending");
      await panel.getByRole("button", { name: "Restore file panel width", exact: true }).press("Enter");
      assert.equal(await width(), originalWidth);
      assert.deepEqual(await storedWidths(), originalStored);
      assert.equal(await page.locator("#session-sidebar").evaluate(el => el.inert), false);
    }
    await toggle.click();
    await panel.getByRole("button", { name: "Hide file panel", exact: true }).click();
    await page.getByRole("button", { name: "Show file panel", exact: true }).click();
    assert.equal(await toggle.getAttribute("aria-pressed"), "false", "Reopening returns to the split layout");
    assert.equal(await width(), originalWidth);
    assert.equal(await frame.evaluate(() => window.previewInstance), instance);
  }
  const shortcut = "Control+Shift+b";
  const hide = panel.getByRole("button", { name: "Hide file panel", exact: true, expanded: true });
  const show = page.getByRole("button", { name: "Show file panel", exact: true });
  const focusedTab = panel.getByRole("tab", { selected: true }).and(page.locator(":focus"));
  await hide.click();
  await show.press(shortcut);
  await hide.waitFor();
  assert.equal(await panel.locator(":focus").count(), 0, "opening alone does not move focus into the right panel");
  await page.keyboard.press(shortcut);
  await focusedTab.waitFor();
  assert.notEqual(await focusedTab.evaluate((tab) => getComputedStyle(tab).outlineStyle), "none", "the focus move is visible");
  await page.keyboard.press(shortcut);
  await show.and(page.locator(":focus")).waitFor();
  await page.keyboard.press(shortcut);
  await hide.waitFor();
  assert.equal(await frame.locator("#notes").inputValue(), "Keep this note", "the shortcut keeps the preview tab open");
  await hide.click();
  console.log(`PASS: file panel width, keyboard toggle and preview state at ${page.viewportSize().width}px`);
}

export async function checkLargeHtmlStorage(page, filePath) {
  const showSidebar = page.getByRole("button", { name: "Show sidebar", exact: true });
  if (await showSidebar.isVisible()) await showSidebar.click();
  await showSidebarFiles(page);
  const download = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith("/large-storage.html") && url.searchParams.get("type") === "download";
  });
  await page.getByTitle(filePath.replace(/\\/g, "/"), { exact: true }).click();
  assert.equal((await download).status(), 200);
  const panel = page.locator("#file-panel");
  const iframe = panel.locator('iframe[sandbox="allow-scripts"]:visible');
  await iframe.waitFor();
  const frame = await (await iframe.elementHandle()).contentFrame();
  await frame.getByText("Large HTML preview ready", { exact: true }).waitFor();
  assert.deepEqual(JSON.parse(await frame.locator("html").getAttribute("data-large-storage")), {
    value: "ready", session: "separate", mode: "CSS1Compat",
  });
  await panel.getByRole("button", { name: "Hide file panel", exact: true }).click();
  console.log(`PASS: full-file sandboxed HTML storage preview at ${page.viewportSize().width}px`);
}
