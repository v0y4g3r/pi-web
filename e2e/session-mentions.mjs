import assert from "node:assert/strict";

export async function checkSessionMentionHierarchy(page, project) {
  const sessions = [
    ["side", "Follow-up question", 5, { kind: "side", parentSessionId: "main" }],
    ["nested", "Nested analysis", 4, { kind: "subagent", parentSessionId: "agent", profile: "explore", status: "completed" }],
    ["other", "Another conversation", 3],
    ["agent", "Investigate options", 2, { kind: "subagent", parentSessionId: "main", profile: "explore", status: "completed" }],
    ["main", "Original conversation", 1],
  ].map(([id, name, day, relation]) => ({
    id, name, relation, cwd: project, projectRoot: project, firstMessage: name, messageCount: 1,
    modified: `2026-08-0${day}T00:00:00.000Z`,
  }));
  const catalogue = "**/api/sessions";
  await page.route(catalogue, (route) => route.fulfill({ json: { sessions } }));
  const composer = page.locator("textarea.chat-input-textarea");
  const picker = page.locator(".chat-session-picker");
  const pickerRows = picker.getByRole("button");
  const layout = () => pickerRows.evaluateAll((rows) => rows.map((row) => [
    row.firstElementChild.textContent,
    parseFloat(getComputedStyle(row).paddingInlineStart),
  ]));
  const remove = page.getByRole("button", { name: "Remove this reference", exact: true });
  const attachedTitle = () => remove.locator("..").innerText();
  try {
    await composer.fill("#");
    await picker.getByRole("button", { name: /Another conversation/ }).waitFor();
    const rows = await layout();
    assert.deepEqual(rows.map(([title]) => title), [
      "Original conversation", "Follow-up question", "Investigate options", "Nested analysis", "Another conversation",
    ]);
    assert.ok(rows[0][1] < rows[1][1] && rows[1][1] === rows[2][1] && rows[2][1] < rows[3][1] && rows[0][1] === rows[4][1]);
    await composer.press("ArrowDown");
    await composer.press("Tab");
    assert.equal(await attachedTitle(), "Follow-up question");
    await remove.click();

    await composer.fill("#Nested analysis");
    await picker.getByRole("button", { name: /Nested analysis/ }).waitFor();
    assert.deepEqual((await layout()).map(([title]) => title), ["Original conversation", "Investigate options", "Nested analysis"]);
    await composer.press("Tab");
    assert.equal(await attachedTitle(), "Nested analysis", "context ancestors must not take the initial selection from the match");
    await remove.click();
    console.log(`PASS: # picker groups sessions and selects the matching child at ${page.viewportSize().width}px`);
  } finally {
    await page.unroute(catalogue);
  }
}
