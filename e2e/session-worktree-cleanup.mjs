import assert from "node:assert/strict";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { addScratchSubmodule, scratchRepo } from "../lib/__fixtures__/scratch-git-repo.mjs";
import { showSidebarSessions } from "./sidebar.mjs";

export function seedSessionWorktreeCleanup({ agentDir, writeSession, sessionPath, message }) {
  const repo = scratchRepo(realpathSync(agentDir));
  repo.write("keep.txt", "committed\n");
  addScratchSubmodule(repo, realpathSync(agentDir), "vendor/fixture module");
  const seed = (suffix, cwd, timestamp = "2020-01-01T00:00:00.000Z") => {
    const id = `e2e-worktree-cleanup-${suffix}`;
    const question = message("question", null, "user", `Worktree cleanup: ${suffix}`);
    writeSession(id, [{ ...question, timestamp }], undefined, cwd);
    return { id, cwd, log: sessionPath(id), branch: `test/${suffix}` };
  };
  const root = seed("main", realpathSync(repo.root));
  const clean = seed("clean", join(realpathSync(agentDir), "checkout clean 中文"));
  const dirty = seed("dirty", join(realpathSync(agentDir), "checkout with a local edit"));
  // Keep this newer session out of the bulk "older than 7 days" case.
  const initialized = seed("submodule", join(realpathSync(agentDir), "checkout with submodule"), new Date().toISOString());
  for (const { cwd, branch } of [clean, dirty, initialized]) repo.git("worktree", "add", "-b", branch, cwd);
  repo.git("-C", initialized.cwd, "-c", "protocol.file.allow=always", "submodule", "update", "--init");
  writeFileSync(join(dirty.cwd, "keep.txt"), "local edit\n");
  for (let index = 0; index < 24; index++) {
    writeFileSync(join(dirty.cwd, `local note ${index}.txt`), "untracked note\n");
  }
  const members = [
    ["subagent", "Cleanup worker"],
    ["side", "Cleanup side chat"],
  ].map(([kind, title]) => {
    const id = `${clean.id}-${kind}`;
    const question = message("question", "title", "user", title);
    const { timestamp } = question;
    const relation = kind === "subagent"
      ? { parentSessionPath: clean.log, profile: "Explore", description: title }
      : { createdAt: timestamp };
    writeSession(id, [
      { type: "custom", customType: `pi-web:${kind}`, id: "meta", parentId: null, timestamp,
        data: { version: 1, parentSessionId: clean.id, ...relation } },
      { type: "session_info", id: "title", parentId: "meta", timestamp, name: title },
      question,
    ], clean.log, clean.cwd);
    return { id, title };
  });
  return { repo, root, clean, dirty, initialized, members };
}

const row = (page, id) => page.locator(`[data-row-key="session:group:${id}"]`);
const archive = (target) => target.getByRole("button", { name: "Archive", exact: true });

async function openCleanupSidebar(page, base, session) {
  await page.goto(`${base}/?session=${session.id}`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-entry-id="question"]').waitFor();
  const show = page.getByRole("button", { name: "Show sidebar", exact: true });
  await show.or(page.getByRole("button", { name: "Hide sidebar", exact: true })).waitFor();
  if (await show.isVisible()) await show.click();
  await showSidebarSessions(page);
}

async function archiveReply(page, session, button) {
  const [response] = await Promise.all([
    page.waitForResponse((res) => {
      if (!res.url().endsWith("/api/sessions/ui-state") || res.request().method() !== "POST") return false;
      const request = res.request().postDataJSON();
      return request.archived === true && request.ids.includes(session.id);
    }),
    button.click(),
  ]);
  return response;
}

async function archiveAndRemove(page, session, button) {
  const [archived, removed] = await Promise.all([
    archiveReply(page, session, button),
    page.waitForResponse((res) => res.url().endsWith("/api/worktrees") && res.request().method() === "DELETE"
      && res.request().postDataJSON().path === session.cwd),
  ]);
  assert.ok(archived.ok());
  assert.ok(removed.ok());
  assert.equal(removed.request().postDataJSON().force, true);
}

async function requestDelete(page, session, options) {
  const sessionRow = row(page, session.id);
  await sessionRow.click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Delete/ }).click(options);
  return sessionRow.getByRole("button", { name: "Delete", exact: true });
}

async function checkMemberDeletesKeepWorktree(page, { clean, members }) {
  const toggle = page.getByRole("button", { name: "Agents", exact: true });
  const agents = page.getByRole("listbox", { name: "Agents", exact: true });
  const deleteLabel = { name: "Delete", exact: true };
  const worktreeChoice = page.getByRole("dialog", { name: "Delete sessions (1)", exact: true });
  await toggle.click();
  for (const { id, title } of members) {
    const member = agents.getByRole("option").filter({ hasText: title });
    await member.locator("..").getByRole("button", deleteLabel).click();
    const confirm = agents.getByRole("button", { name: "Cancel", exact: true }).locator("..").getByRole("button", deleteLabel);
    const [response] = await Promise.all([
      page.waitForResponse((res) => res.url().endsWith(`/api/sessions/${id}`) && res.request().method() === "DELETE"),
      confirm.click(),
    ]);
    assert.ok(response.ok());
    assert.deepEqual((await response.json()).deleted, [id]);
    assert.equal(await worktreeChoice.count(), 0, `${title} needs only the session confirmation`);
    assert.ok(existsSync(clean.cwd), "the shared checkout stays");
  }
  assert.ok(existsSync(clean.log), "the main session stays");
  await toggle.click();
  console.log("PASS: deleting a subagent or a side chat needs no worktree choice and keeps the main session and checkout");
}

async function checkBulkArchiveWorktree(page, { root, dirty, repo }) {
  const name = basename(root.cwd);
  const list = page.locator("#session-sidebar-panel-sessions");
  await list.getByRole("button", { name, exact: true }).hover();
  await list.getByRole("button", { name: `${name} actions`, exact: true }).click();
  await page.getByRole("menuitem", { name: /Archive sessions older than 7 days/ }).click();
  const choice = page.getByRole("dialog", { name: "Archive sessions (2)", exact: true });
  const remove = choice.getByRole("checkbox", { name: dirty.cwd, exact: true });
  const force = choice.getByRole("checkbox", { name: "Force delete", exact: true });
  await force.waitFor();
  assert.equal(await force.isChecked(), false);
  assert.equal(await remove.isDisabled(), true);
  await force.check();
  assert.equal(await remove.isChecked(), false, "force approval alone does not select the checkout");
  await remove.check();
  assert.equal(await choice.getByRole("checkbox").count(), 2, "only the linked checkout and its force confirmation are offered");
  await archiveAndRemove(page, dirty, archive(choice));
  await choice.waitFor({ state: "hidden" });
  assert.equal(existsSync(dirty.cwd), false);
  assert.ok(existsSync(dirty.log), "an opted-in archive keeps the saved session");
  repo.git("show-ref", "--verify", `refs/heads/${dirty.branch}`);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await row(page, root.id).waitFor();
  assert.equal(existsSync(dirty.cwd), false, "archive Undo restores visibility, not the checkout");
  console.log("PASS: bulk archive force-deletes a dirty linked checkout only after two opt-ins, retaining sessions and branch");
}

async function checkSubmoduleArchive(page, base, { initialized, repo }) {
  await openCleanupSidebar(page, base, initialized);
  const sessionRow = row(page, initialized.id);
  await sessionRow.hover();
  await archive(sessionRow).click();
  const choice = page.getByRole("dialog", { name: "Archive sessions (1)", exact: true });
  const force = choice.getByRole("checkbox", { name: "Force delete", exact: true });
  const remove = choice.getByRole("checkbox", { name: initialized.cwd, exact: true });
  await choice.getByText(/because it contains submodule data/).waitFor();
  assert.equal(await choice.getByRole("region", { name: "Changed files", exact: true }).count(), 0);
  assert.equal(await force.isChecked(), false);
  assert.equal(await remove.isDisabled(), true);
  await force.check();
  assert.equal(await remove.isChecked(), false);
  await remove.check();
  await archiveAndRemove(page, initialized, archive(choice));
  await choice.waitFor({ state: "hidden" });
  assert.equal(existsSync(initialized.cwd), false);
  assert.ok(existsSync(initialized.log), "Archive keeps the session");
  repo.git("show-ref", "--verify", `refs/heads/${initialized.branch}`);
  console.log("PASS: archive asks for force approval before removing a clean checkout with submodule data");
}

export async function checkSessionWorktreeCleanup(page, { base, fixture }) {
  const { root, clean, repo } = fixture;
  await openCleanupSidebar(page, base, root);
  const choice = page.getByRole("dialog", { name: /^(Archive|Delete) sessions/ });
  const rootRow = row(page, root.id);
  await rootRow.hover();
  assert.ok((await archiveReply(page, root, archive(rootRow))).ok());
  assert.equal(await choice.count(), 0, "the main checkout never gets a worktree question");
  await page.getByRole("button", { name: "Undo", exact: true }).click();

  const cleanRow = row(page, clean.id);
  await cleanRow.hover();
  await archive(cleanRow).click();
  const checkbox = choice.getByRole("checkbox", { name: realpathSync(clean.cwd), exact: true });
  await checkbox.waitFor();
  assert.equal(await checkbox.isChecked(), false, "checkout removal is unchecked by default");
  await checkbox.check();
  await page.keyboard.press("Escape");
  await choice.waitFor({ state: "hidden" });
  await cleanRow.waitFor();
  assert.ok(existsSync(clean.cwd));

  await cleanRow.hover();
  await archive(cleanRow).click();
  await checkbox.waitFor();
  assert.equal(await checkbox.isChecked(), false, "a cancelled choice does not persist");
  assert.ok((await archiveReply(page, clean, archive(choice))).ok());
  await choice.waitFor({ state: "hidden" });
  assert.ok(existsSync(clean.cwd), "confirming without opting in only archives");
  await page.getByRole("button", { name: "Undo", exact: true }).click();

  await cleanRow.getByRole("link").click();
  await page.waitForURL((url) => url.searchParams.get("session") === clean.id);
  await checkMemberDeletesKeepWorktree(page, fixture);
  const draftKey = `pi-web:draft:${clean.id}`;
  const composer = page.locator(".chat-input-textarea");
  const draft = "An unsent worktree note";
  await composer.fill(draft);
  await page.waitForFunction(([key, text]) => JSON.parse(localStorage.getItem(key))?.text === text, [draftKey, draft]);

  const deleteUrl = `${base}/api/sessions/${clean.id}`;
  const refuseDelete = (route) => route.request().method() === "DELETE"
    ? route.fulfill({ status: 409, json: { error: "Session busy" } })
    : route.fallback();
  await page.route(deleteUrl, refuseDelete);
  // Shift skips the old session question, never the optional worktree choice.
  const removeSession = async () => {
    await requestDelete(page, clean, { modifiers: ["Shift"] });
    await checkbox.check();
    await choice.getByRole("button", { name: "Delete", exact: true }).click();
  };
  await removeSession();
  const retained = choice.getByRole("alert");
  await retained.waitFor();
  assert.ok((await retained.innerText()).includes(clean.cwd));
  await choice.getByRole("button", { name: "Close", exact: true }).click();
  await choice.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).searchParams.get("session"), clean.id);
  assert.equal(await composer.inputValue(), draft);
  assert.ok(existsSync(clean.log) && existsSync(clean.cwd), "refusal keeps the session and checkout");
  await page.unroute(deleteUrl, refuseDelete);

  await removeSession();
  await choice.waitFor({ state: "hidden" });
  await page.waitForFunction((key) => localStorage.getItem(key) === null, draftKey);
  assert.equal(existsSync(clean.log), false);
  assert.equal(existsSync(clean.cwd), false);
  repo.git("show-ref", "--verify", `refs/heads/${clean.branch}`);

  await checkBulkArchiveWorktree(page, fixture);
  const confirmRootDelete = await requestDelete(page, root);
  const [rootDeleted] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith(`/api/sessions/${root.id}`) && res.request().method() === "DELETE"),
    confirmRootDelete.click(),
  ]);
  assert.ok(rootDeleted.ok());
  assert.equal(await choice.count(), 0);
  assert.ok(existsSync(join(root.cwd, "keep.txt")));
  console.log("PASS: archive/delete asks only for linked checkouts, defaults to keep, and removes only after opt-in");
  await checkSubmoduleArchive(page, base, fixture);
}

export async function checkDirtySessionWorktree(page, { base, fixture }) {
  const { dirty } = fixture;
  await openCleanupSidebar(page, base, dirty);
  await row(page, dirty.id).getByRole("button", { name: "More actions", exact: true }).tap();
  await page.getByRole("menuitem", { name: /^Archive\b/ }).tap();
  const choice = page.getByRole("dialog", { name: "Archive sessions (1)", exact: true });
  const checkbox = choice.getByRole("checkbox", { name: realpathSync(dirty.cwd), exact: true });
  const force = choice.getByRole("checkbox", { name: "Force delete", exact: true });
  await force.waitFor();
  assert.equal(await checkbox.isDisabled(), true);
  assert.equal(await force.isChecked(), false);
  await choice.getByText(/Force deletion permanently discards local files/).waitFor();
  const files = choice.getByRole("region", { name: "Changed files", exact: true });
  assert.equal(await files.getByText("keep.txt", { exact: true }).count(), 1);
  assert.equal(await files.getByText("local note 23.txt", { exact: true }).count(), 1);
  assert.ok(await files.evaluate((list) => list.scrollHeight > list.clientHeight), "the long file list scrolls inside the dialog");
  await force.tap();
  await checkbox.tap();
  assert.equal(await checkbox.isChecked(), true);
  await force.tap();
  assert.equal(await checkbox.isDisabled(), true);
  assert.equal(await checkbox.isChecked(), false, "revoking force also clears removal");
  assert.ok((await archiveReply(page, dirty, archive(choice))).ok());
  await choice.waitFor({ state: "hidden" });
  assert.ok(existsSync(dirty.log));
  assert.ok(existsSync(join(dirty.cwd, "keep.txt")), "archiving without force keeps the dirty checkout");
  await row(page, dirty.id).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Undo", exact: true }).tap();
  await row(page, dirty.id).waitFor();
  console.log("PASS: a phone previews dirty files in a scrollable list and can archive without removing the checkout");
}
