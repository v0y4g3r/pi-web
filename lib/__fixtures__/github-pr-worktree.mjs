import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, delimiter } from "node:path";
import { scratchRepo } from "./scratch-git-repo.mjs";

/** A stub for the GitHub CLI boundary. All checkout and filesystem operations use real Git. */
export function seedPullRequestWorktree(parent) {
  const repo = scratchRepo(parent);
  const repository = "upstream/project";
  const owner = "contributor";
  const branch = "review/topic";
  repo.git("config", "--local", "core.hooksPath", join(repo.root, ".git", "hooks"));
  repo.write("base.txt", "Base commit\n");
  const baseCommit = repo.commit("base");
  repo.git("branch", "-M", branch);
  repo.git("checkout", "--detach", "HEAD");
  repo.write("pr.txt", "Pull request head\n");
  const headCommit = repo.commit("PR head from a fork");
  repo.git("checkout", branch);
  repo.git("remote", "add", "upstream", `git@github.com:${repository}.git`);

  const bin = join(parent, "pr-cli");
  mkdirSync(bin);
  const prUrl = (number) => `https://github.com/${repository}/pull/${number}`;
  const worktree = (number) => join(repo.root, ".worktrees", `pr_${number}_${owner}_review-topic`);
  // Invoked with execFile("gh", ...); no shell evaluation or real GitHub access.
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const [, , command, action, url] = process.argv;
const prefix = ${JSON.stringify(prUrl(""))};
const number = Number(url?.slice(prefix.length));
if (command !== "pr" || !url?.startsWith(prefix) || url !== prefix + number || !Number.isSafeInteger(number)) process.exit(2);
if (action === "view") {
  console.log(JSON.stringify({ number, headRepositoryOwner: { login: ${JSON.stringify(owner)} }, headRefName: ${JSON.stringify(branch)}, headRefOid: ${JSON.stringify(headCommit)} }));
} else if (action === "checkout" && process.argv.includes("--detach")) {
  if (number === 43) {
    console.error("synthetic credential from gh stderr");
    process.exit(1);
  }
  const checkedOutCommit = number === 44 ? ${JSON.stringify(baseCommit)} : ${JSON.stringify(headCommit)};
  execFileSync("git", ["checkout", "--detach", checkedOutCommit]);
} else process.exit(2);
`, { mode: 0o700 });
  const gitRead = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trimEnd();
  return { repo, branch, baseCommit, headCommit, prUrl, worktree, gitRead, pathEnv: `${bin}${delimiter}${process.env.PATH}` };
}
