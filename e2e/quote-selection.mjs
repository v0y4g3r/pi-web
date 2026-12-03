import assert from "node:assert/strict";

export async function checkQuoteShortcut(page, { base, sessionId }) {
  await page.goto(`${base}/?session=${sessionId}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => localStorage.setItem("pi-quote-selection-enabled", "true"));
  await page.reload({ waitUntil: "domcontentloaded" });
  const reply = page.getByText("Active branch answer", { exact: true });
  const composer = page.locator("textarea.chat-input-textarea");
  await reply.click();
  // Select without a subsequent pointerup or a visible Quote toolbar.
  await reply.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  assert.equal(await page.getByRole("toolbar", { name: "Selected text actions" }).count(), 0);
  await page.keyboard.press("Control+q");
  await composer.and(page.locator(":focus")).waitFor();
  assert.equal(await composer.inputValue(), "> Active branch answer\n\n");
  await page.keyboard.insertText("My comment");
  assert.equal(await composer.inputValue(), "> Active branch answer\n\nMy comment", "the caret remains after the quote");
  await composer.fill("");
  await page.evaluate(() => localStorage.removeItem("pi-quote-selection-enabled"));
  console.log("PASS: Ctrl+Q inserts the live transcript selection without sending");
}

export async function checkTouchQuoteSelection(page, { base, sessionId }) {
  await page.addInitScript(() => localStorage.setItem("pi-quote-selection-enabled", "true"));
  await page.goto(`${base}/?session=${sessionId}`, { waitUntil: "domcontentloaded" });
  const replyText = "Active branch answer";
  const reply = page.getByText(replyText, { exact: true });
  await reply.scrollIntoViewIfNeeded();
  const toolbar = page.getByRole("toolbar", { name: "Selected text actions" });
  const selectReply = (length) => reply.evaluate((element, length) => {
    const range = document.createRange();
    range.setStart(element.firstChild, 0);
    range.setEnd(element.firstChild, length);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }, length);

  // Drive the real Selection API without pointerup, as native selection handles can.
  await selectReply(replyText.length);
  await toolbar.waitFor({ timeout: 5000 });
  await page.evaluate(() => document.getSelection().removeAllRanges());
  await toolbar.waitFor({ state: "hidden" });

  await selectReply(replyText.length);
  await toolbar.waitFor();
  await selectReply("Active branch".length);
  const ask = toolbar.getByRole("button", { name: "Ask in side chat", exact: true });
  await ask.scrollIntoViewIfNeeded();
  const bounds = await ask.boundingBox();
  assert.ok(bounds);
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }],
  });
  // Model the native UI clearing the range between pressing the button and click.
  await page.evaluate(() => new Promise((resolve) => {
    document.getSelection().removeAllRanges();
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

  const dialog = page.getByRole("dialog", { name: "Side chat about selected text" });
  const input = dialog.getByRole("textbox", { name: "Ask in side chat", exact: true });
  const textarea = await input.elementHandle({ timeout: 5000 });
  await page.waitForFunction((element) => element.value !== "", textarea, { timeout: 5000 });
  assert.equal(await input.inputValue(), "> Active branch\n\n", "The tap uses the updated selection even when the native range clears before release");
  console.log("PASS: touch selection changes show, update and dismiss quote actions without a transcript pointerup");
}
