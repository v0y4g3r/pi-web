// #1207: a project group's menu opens its fresh composer in another browser
// tab, using the same directory as + and leaving this tab's work alone.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { showSidebarFiles, showSidebarSessions } from "./sidebar.mjs";
import { filePanelFixture } from "./file-panel.mjs";

/** Seed before the server starts: a real linked worktree and an empty project. */
export function createProjectNavigationFixtures({ agentDir, sessionDir, timestamp }) {
  const root = join(realpathSync(agentDir), "project-tabs");
  const worktree = join(realpathSync(agentDir), "project-tabs-worktrees", "tab #1 & 中文");
  const empty = join(realpathSync(agentDir), "empty project");
  const hooks = join(agentDir, "empty-hooks");
  const gitConfig = join(agentDir, "empty.gitconfig");
  for (const path of [root, empty, hooks]) mkdirSync(path, { recursive: true });
  writeFileSync(gitConfig, "");
  const git = (...args) => execFileSync("git", [
    "-C", root, "-c", `core.hooksPath=${hooks}`, "-c", "commit.gpgsign=false",
    "-c", "user.name=Pi Web E2E", "-c", "user.email=pi-web-test@example.invalid", ...args,
  ], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: gitConfig }, timeout: 10_000, stdio: "pipe" });
  git("init", "-q");
  git("commit", "--allow-empty", "-qm", "fixture");
  // Too wide for a fixed dropdown or a phone, even with no break in the name.
  const branch = `test/${"longworktreename".repeat(7)}`;
  git("worktree", "add", "-b", branch, worktree);
  const note = join(worktree, "project-note.html");
  writeFileSync(note, filePanelFixture);
  const id = "e2e-project-navigation";
  const entries = [
    { type: "session", version: 3, id, timestamp, cwd: worktree },
    { type: "message", id: "project-user", parentId: null, timestamp, message: { role: "user", content: "E2E project navigation" } },
    { type: "message", id: "project-answer", parentId: "project-user", timestamp, message: { role: "assistant", content: "E2E linked-worktree answer" } },
  ];
  writeFileSync(join(sessionDir, `2026-08-23T00-00-00-000Z_${id}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
  return { id, root, worktree, empty, note, branch };
}

export async function checkNewSessionWorktreeMenu(page, { base, fixture, wrap = false }) {
  await page.goto(`${base}/?cwd=${encodeURIComponent(fixture.root)}`, { waitUntil: "domcontentloaded" });
  const picker = page.getByRole("group", { name: "New session location", exact: true });
  await picker.getByTitle(`Worktree: ${fixture.root}`, { exact: true }).click();
  const menu = page.getByRole("menu", { name: "Switch worktree", exact: true });
  const firstItem = menu.getByRole("menuitem").or(menu.getByRole("menuitemradio")).first();
  assert.equal((await firstItem.innerText()).trim(), "New worktree…", "creation comes before existing checkouts");
  const choice = menu.getByRole("menuitemradio", { name: fixture.branch, exact: true });
  const textLayout = await choice.locator(".sidebar-menu-label").evaluate((label) => {
    const range = document.createRange();
    range.selectNodeContents(label.firstElementChild ?? label);
    const lines = Array.from(range.getClientRects());
    const textBox = label.getBoundingClientRect();
    const row = label.closest("button").getBoundingClientRect();
    return {
      wrapped: lines.length > 1,
      inRow: lines.length > 0 && lines.every((line) => line.left >= textBox.left - 1 && line.right <= textBox.right + 1
        && line.top >= row.top - 1 && line.bottom <= row.bottom + 1),
    };
  });
  const { width } = page.viewportSize();
  const box = await menu.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, "the menu stays within the screen");
  assert.ok(textLayout.inRow, "the full worktree name fits within its row");
  assert.equal(textLayout.wrapped, wrap, "the name wraps only when it cannot fit on one line");
  await choice.click();
  await page.waitForURL((url) => url.searchParams.get("cwd") === fixture.worktree);
  console.log(`PASS: the new-session worktree menu puts creation first and shows the full branch at ${width}px`);
}

export async function checkNewSessionFromPullRequest(page, { base, fixture, number, touch = false }) {
  const { repo, worktree, prUrl, gitRead, headCommit } = fixture;
  await page.goto(`${base}/?cwd=${encodeURIComponent(repo.root)}`, { waitUntil: "domcontentloaded" });
  const draft = `Review PR #${number}`;
  const input = page.locator("textarea.chat-input-textarea");
  await input.fill(draft);
  // Dismiss session completion for the literal PR number without changing the draft.
  await input.press("Escape");
  const picker = page.getByRole("group", { name: "New session location", exact: true });
  await picker.getByTitle(`Worktree: ${repo.root}`, { exact: true }).click();
  await page.getByRole("menuitem", { name: "New worktree…", exact: true }).click();
  const fromPR = page.getByRole("button", { name: "Create from GitHub PR", exact: true });
  const urlInput = page.getByRole("textbox", { name: "GitHub PR URL", exact: true });
  if (touch) await fromPR.tap();
  else {
    const branchInput = page.getByRole("textbox", { name: "branch name", exact: true });
    await branchInput.fill("review/follow-up");
    await fromPR.click();
    await urlInput.fill("https://github.com/upstream/project/issues/42");
    await urlInput.press("Enter");
    await page.getByRole("alert").filter({ hasText: "Enter a GitHub PR URL" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("cwd"), repo.root, "a refusal leaves the composer in place");
    await page.getByRole("button", { name: "Use a branch name", exact: true }).click();
    assert.equal(await branchInput.inputValue(), "review/follow-up");
    await fromPR.click();
  }
  assert.ok(await urlInput.evaluate((element) => element === document.activeElement), "switching source focuses the PR URL");
  await urlInput.fill(`${prUrl(number)}/files#diff-e2e`);
  if (touch) await page.getByRole("button", { name: "Create", exact: true }).tap();
  else await urlInput.press("Enter");
  const cwd = worktree(number);
  await page.waitForURL((url) => url.searchParams.get("cwd") === cwd && !url.searchParams.has("session"));
  await picker.getByTitle(`Worktree: ${cwd}`, { exact: true }).waitFor();
  assert.equal(await input.inputValue(), draft, "the new composer carries the draft to the PR worktree");
  assert.equal(gitRead(cwd, "rev-parse", "HEAD"), headCommit);
  console.log(`PASS: new session starts in the PR checkout at ${page.viewportSize().width}px`);
}

export async function checkProjectNavigation({ browser, base, artifacts, fixture, otherSessionId, api, post }) {
  const initialSessions = (await api("/api/sessions")).sessions;
  const initialIds = initialSessions.map((session) => session.id).sort();
  const current = initialSessions.find((session) => session.id === fixture.id);
  const other = initialSessions.find((session) => session.id === otherSessionId);
  assert.ok(current?.projectKey && other?.projectKey, "both projects have their server identity");
  assert.equal(current.projectRoot, fixture.root, "the linked worktree belongs to its main project");
  const empty = await post("/api/cwd/validate", { cwd: fixture.empty });
  const pin = { action: "pin-project", projectKey: empty.projectKey, root: empty.projectRoot };
  await post("/api/sessions/ui-state", { ...pin, pinned: true });
  try {
    for (const mobile of [false, true]) {
      const context = await browser.newContext({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
        locale: "en-US", hasTouch: mobile, isMobile: mobile,
      });
      await context.tracing.start({ screenshots: true, snapshots: true });
      const errors = [];
      const forbidden = [];
      const forbiddenCommands = new Set(["prompt", "steer", "follow_up", "fork", "fork_branch", "clone", "new_session", "abort", "abort_bash"]);
      context.on("page", (page) => {
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("response", (response) => {
          if (response.url().startsWith(base) && response.status() >= 500) errors.push(`${response.status()} ${response.url()}`);
        });
      });
      context.on("request", (request) => {
        const url = new URL(request.url());
        if (!url.href.startsWith(base)) return;
        if (url.pathname === "/api/agent/new" || /^\/api\/sessions\/[^/]+\/fork$/.test(url.pathname)) {
          forbidden.push(`${request.method()} ${url.pathname}`);
        } else if (request.method() === "POST" && /^\/api\/agent\/[^/]+$/.test(url.pathname)) {
          const type = request.postDataJSON()?.type;
          if (forbiddenCommands.has(type)) forbidden.push(type);
        }
      });
      const page = await context.newPage();
      page.setDefaultTimeout(30_000);
      const input = page.locator("textarea.chat-input-textarea");
      const group = (key) => page.locator(`[data-row-key=${JSON.stringify(`group:${key}`)}]`);
      const selected = (target) => target.locator("#session-sidebar-panel-sessions .session-tree-main[aria-current='true']");
      const showSessions = async () => {
        const show = page.getByRole("button", { name: "Show sidebar", exact: true });
        if (await show.isVisible()) await show.click();
        await showSidebarSessions(page);
      };
      const openMenu = async (key) => {
        await showSessions();
        const row = group(key);
        await row.hover();
        await row.locator("button[aria-haspopup='menu']").click();
        const menu = page.getByRole("menu");
        await menu.waitFor();
        const names = (await menu.getByRole("menuitem").allInnerTexts()).map((text) => text.split("\n")[0].trim());
        const at = names.indexOf("Open in new tab");
        assert.ok(at > 0, "the action is not the first item");
        assert.equal(names[at - 1], "Open in Files");
        return menu;
      };
      const openTab = async (key, keyboard = false) => {
        const menu = await openMenu(key);
        const opened = context.waitForEvent("page");
        if (keyboard) await page.keyboard.press("t");
        else await menu.getByRole("menuitem", { name: /^Open in new tab/ }).click();
        const tab = await opened;
        tab.setDefaultTimeout(30_000);
        await tab.waitForURL((url) => url.href !== "about:blank", { waitUntil: "domcontentloaded" });
        return tab;
      };
      const expectComposer = async (tab, cwd) => {
        await tab.locator(".new-session-hero").waitFor({ state: "visible" });
        await tab.waitForFunction((expected) => {
          const open = JSON.parse(sessionStorage.getItem("pi-web:tab-open-session") || "null");
          return open?.kind === "new" && open.cwd === expected;
        }, cwd);
        const url = new URL(tab.url());
        assert.deepEqual([...url.searchParams.entries()], [["cwd", cwd]]);
        assert.equal(url.hash, "");
        assert.equal(await selected(tab).count(), 0, "no remembered session selected");
        assert.equal(await tab.locator("textarea.chat-input-textarea").inputValue(), "");
        assert.equal(await tab.evaluate(() => window.opener), null);
      };
      try {
        // Remember another project's session, then this project's. Neither
        // memory may override the new tab's explicit cwd (including reload).
        await page.goto(`${base}/?session=${otherSessionId}`, { waitUntil: "domcontentloaded" });
        await page.waitForFunction((id) => JSON.parse(sessionStorage.getItem("pi-web:tab-open-session") || "null")?.sessionId === id, otherSessionId);
        await page.goto(`${base}/?session=${fixture.id}`, { waitUntil: "domcontentloaded" });
        await page.getByText("E2E linked-worktree answer", { exact: true }).waitFor();
        await input.fill("Keep this source-tab draft");
        await showSessions();
        // The group header's star is the project's favorite (`pin-project`):
        // last of its actions, on screen while starred, and a starred project
        // leads the list. The API-pinned project shows it from the start.
        const starOf = (key) => group(key).locator(".session-tree-group-star");
        const groupKeys = () => page.locator(".session-tree-row.session-tree-group").evaluateAll((rows) => rows.map((row) => row.dataset.rowKey));
        const toggleOtherFavorite = async (pinned) => {
          await group(other.projectKey).hover();
          // The star changes optimistically; verify persistence after its write answers.
          const saved = page.waitForResponse((response) => {
            const request = response.request();
            if (new URL(response.url()).pathname !== "/api/sessions/ui-state" || request.method() !== "POST") return false;
            const change = request.postDataJSON();
            return change.action === "pin-project" && change.projectKey === other.projectKey && change.pinned === pinned;
          });
          await starOf(other.projectKey).click();
          assert.ok((await saved).ok(), "the favorite change was saved");
          // Unstarring can move the row away from the pointer and hide its button.
          await starOf(other.projectKey).and(page.locator(`[aria-pressed="${pinned}"]`)).waitFor({ state: "attached" });
        };
        assert.equal(await starOf(empty.projectKey).getAttribute("aria-pressed"), "true", "the API-pinned project shows a starred star");
        const keysBefore = await groupKeys();
        await toggleOtherFavorite(true);
        // A star joins the favorites' band, which the list leads: at their top
        // when none was starred, after the ones already there otherwise.
        const starredKeys = await groupKeys();
        const at = starredKeys.indexOf(`group:${other.projectKey}`);
        assert.ok(at >= 0 && starredKeys.slice(0, at).every((key) => key === `group:${empty.projectKey}`), "only an already-starred project may sit above a newly starred one");
        assert.equal((await api("/api/sessions/ui-state")).state.projects[other.projectKey].root, other.projectRoot, "the star pinned the project with its root");
        if (!mobile) {
          await page.mouse.move(1000, 700);
          assert.equal(await starOf(other.projectKey).isVisible(), true, "a starred project keeps its star on screen");
          assert.equal(await group(other.projectKey).locator("button[aria-haspopup='menu']").isVisible(), false, "its other actions wait for the pointer");
        }
        await toggleOtherFavorite(false);
        assert.equal((await api("/api/sessions/ui-state")).state.projects[other.projectKey], undefined, "the star takes the project out of the favorites");
        assert.deepEqual(new Set(await groupKeys()), new Set(keysBefore), "no project lost");
        console.log(`PASS: ${mobile ? "mobile" : "desktop"} project star favorites the project and leads the list`);
        const sourceUrl = page.url();
        const sourceCwd = await page.locator(".sidebar-new-button").getAttribute("title");
        let fileFrame;
        let fileInstance;
        if (!mobile) {
          await showSidebarFiles(page);
          await page.getByTitle(fixture.note.replace(/\\/g, "/"), { exact: true }).click();
          const iframe = page.locator("#file-panel iframe");
          await iframe.waitFor();
          fileFrame = await (await iframe.elementHandle()).contentFrame();
          await fileFrame.locator("#notes").fill("Keep this file preview");
          fileInstance = await fileFrame.evaluate(() => window.previewInstance);
        }
        for (const [key, cwd, label] of [
          [current.projectKey, current.cwd, "current worktree"],
          [other.projectKey, other.projectRoot, "other project"],
          [empty.projectKey, empty.cwd, "pinned project without sessions"],
        ]) {
          const expanded = await group(key).locator(".session-tree-group-toggle").getAttribute("aria-expanded");
          const tab = await openTab(key, !mobile && key === current.projectKey);
          await expectComposer(tab, cwd);
          await tab.reload({ waitUntil: "domcontentloaded" });
          await expectComposer(tab, cwd);
          await tab.close();
          await page.bringToFront();
          assert.equal(page.url(), sourceUrl);
          assert.equal(await selected(page).getAttribute("href"), `?session=${fixture.id}`);
          assert.equal(await input.inputValue(), "Keep this source-tab draft");
          assert.equal(await page.locator(".sidebar-new-button").getAttribute("title"), sourceCwd);
          assert.equal(await group(key).locator(".session-tree-group-toggle").getAttribute("aria-expanded"), expanded);
          if (!mobile) {
            assert.equal(await page.locator("#file-panel").isVisible(), true);
            assert.equal(await fileFrame.evaluate(() => window.previewInstance), fileInstance, "the file preview was not remounted");
            assert.equal(await fileFrame.locator("#notes").inputValue(), "Keep this file preview");
          }
          console.log(`PASS: ${mobile ? "mobile" : "desktop"} project Open in new tab: ${label}, reload, source context preserved`);
        }
        if (mobile) {
          // A gone directory stays an explicit failed destination; it must
          // not turn into another project/session or recreate the directory.
          rmSync(fixture.empty, { recursive: true });
          const tab = await openTab(empty.projectKey);
          await tab.getByText(`Directory does not exist: ${empty.cwd}`, { exact: true }).waitFor();
          assert.equal(new URL(tab.url()).searchParams.get("cwd"), empty.cwd);
          assert.equal(await selected(tab).count(), 0);
          await tab.close();
          console.log("PASS: an unavailable project's new tab shows the validation error, not another session");
        }
        // + still means New here, not another tab, and chooses the same worktree.
        await showSessions();
        await group(current.projectKey).hover();
        await group(current.projectKey).getByRole("button", { name: /^New session in / }).click();
        await page.locator(".new-session-hero").waitFor({ state: "visible" });
        await page.waitForURL((url) => url.searchParams.get("cwd") === current.cwd);
        assert.equal(context.pages().length, 1);
        assert.deepEqual(forbidden, [], "no session created, copied, prompted or stopped");
        assert.deepEqual((await api("/api/sessions")).sessions.map((session) => session.id).sort(), initialIds);
        assert.deepEqual(errors, []);
        console.log(`PASS: ${mobile ? "mobile" : "desktop"} project + stays in this tab; no session mutation while opening projects`);
        await context.tracing.stop();
      } catch (error) {
        await page.screenshot({ path: join(artifacts, `project-navigation-${mobile ? "mobile" : "desktop"}-failure.png`) }).catch(() => {});
        await context.tracing.stop({ path: join(artifacts, "project-navigation-trace.zip") }).catch(() => {});
        throw error;
      } finally {
        await context.close();
      }
    }
  } finally {
    await post("/api/sessions/ui-state", { ...pin, pinned: false });
  }
}
