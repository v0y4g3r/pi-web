import assert from "node:assert/strict";
import { join } from "node:path";
import { scratchRepo } from "../lib/__fixtures__/scratch-git-repo.mjs";

export function createGitCompareFixtures(agentDir) {
  const makeRepo = (remotes) => {
    const repo = scratchRepo(agentDir);
    repo.write("file.txt", "base\n");
    const base = repo.commit("base");
    repo.git("branch", "-M", "main");
    repo.git("branch", "review-base");
    for (const remote of remotes) {
      repo.git("remote", "add", remote, repo.root);
      repo.git("update-ref", `refs/remotes/${remote}/main`, base);
    }
    repo.git("checkout", "-qb", "feature");
    repo.write("file.txt", "changed\n");
    repo.commit("feature work");
    return repo;
  };
  const primary = makeRepo(["origin", "upstream"]);
  const second = makeRepo(["origin"]);
  const worktree = join(agentDir, "compare-worktree");
  const detached = join(agentDir, "compare-detached");
  primary.git("worktree", "add", "-qb", "worktree/feature", worktree, "main");
  primary.git("worktree", "add", "-q", "--detach", detached, "main");
  return { primary, second, worktree, detached };
}

export async function checkGitCompare(page, { base, fixture }) {
  const basePicker = page.getByRole("button", { name: "Compare with base", exact: true });
  const targetPicker = page.getByRole("button", { name: "Target branch", exact: true });
  const open = async (cwd) => {
    await page.goto(`${base}/?cwd=${encodeURIComponent(cwd)}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Open Git history", exact: true }).click();
  };
  const expectBase = (branch) => basePicker.getByText(branch, { exact: true }).waitFor();
  const expectTarget = async (branch) => {
    await targetPicker.getByText(branch, { exact: true }).waitFor();
    await page.locator("[data-git-range-target]").and(page.getByText(branch, { exact: true })).waitFor();
  };
  const chooseBase = async (label) => {
    await basePicker.click();
    await page.getByRole("menuitemradio", { name: label }).click();
  };

  const firstRange = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/git/range" && url.searchParams.get("base") === "main";
  });
  await open(fixture.primary.root);
  await expectBase("main");
  assert.equal((await (await firstRange).json()).base?.ref, "main");
  await expectTarget("feature");
  await chooseBase(/^review-base\b/);
  await expectBase("review-base");

  await open(fixture.worktree);
  await expectBase("review-base");
  await expectTarget("worktree/feature");
  await targetPicker.click();
  await page.getByRole("menuitemradio", { name: /^feature\b/ }).click();
  await expectTarget("feature");
  await targetPicker.click();
  await page.getByRole("menuitemradio", { name: /^Current branch \(worktree\/feature\)/ }).click();
  await expectTarget("worktree/feature");

  await open(fixture.detached);
  await expectBase("review-base");
  await expectTarget("HEAD");
  await open(fixture.second.root);
  await expectBase("main");
  await open(fixture.primary.root);
  await expectBase("review-base");

  await chooseBase("Stop comparing");
  await expectBase("Compare with base");
  await open(fixture.primary.root);
  await expectBase("review-base");
  // Remote branches are still valid when selected explicitly.
  await chooseBase(/^upstream\/main\b/);
  await open(fixture.primary.root);
  await expectBase("upstream/main");
  await chooseBase(/^Use repository default/);
  await expectBase("main");

  await chooseBase(/^review-base\b/);
  await expectBase("review-base");
  fixture.primary.git("branch", "-D", "review-base");
  await page.getByRole("button", { name: "Refresh history", exact: true }).click();
  await expectBase("main");
  console.log("PASS: compare defaults to local main and the current worktree, supports manual choices, and saves only the base");
}
