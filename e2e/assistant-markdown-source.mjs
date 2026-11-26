import assert from "node:assert/strict";

export async function checkAssistantMarkdownSource(transcript, { markdown, touch = false }) {
  const reply = transcript.locator('[data-message-role="assistant"]').filter({ hasText: "E2E final answer" });
  const heading = reply.getByRole("heading", { name: "E2E reading position", exact: true });
  const toggle = reply.getByRole("button", { name: "Markdown source", exact: true });
  const activate = () => touch ? toggle.tap() : toggle.press("Space");
  await heading.waitFor();
  await transcript.getByRole("button", { name: /^Process details/ }).click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  await activate();
  await heading.waitFor({ state: "detached" });
  const source = reply.locator("pre");
  assert.equal(await source.textContent(), markdown, "the full text keeps its Markdown syntax and whitespace");
  assert.ok(await source.evaluate((pre) => pre.scrollWidth <= pre.clientWidth + 1), "long source lines wrap within the reply");
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  const processReply = transcript.locator('[data-message-role="assistant"]').filter({ hasText: "E2E process note" });
  assert.equal(await processReply.getByRole("button", { name: "Markdown source", exact: true }).getAttribute("aria-pressed"), "false", "the process reply keeps its own view");
  await activate();
  await heading.waitFor();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  console.log(`PASS: assistant replies switch between rendered Markdown and source in ${touch ? "a side chat on touch" : "the main chat with the keyboard"}`);
}
