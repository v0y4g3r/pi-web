import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";

/**
 * A throwaway git repository for the history/comparison tests: a fixed
 * identity (the machine's global config, signing included, stays out) and
 * helpers to write files and commit them.
 */
export function scratchRepo(parent = os.tmpdir()) {
  const root = fs.mkdtempSync(nodePath.join(parent, "pi-web-git-"));
  const git = (...args) => execFileSync("git", ["-C", root, "-c", "commit.gpgsign=false", ...args], {
    stdio: "ignore",
  });
  git("init", "-q");
  for (const [key, value] of [
    ["user.name", "pi-web test"],
    ["user.email", "test@example.invalid"],
    ["core.autocrlf", "false"],
    ["core.fsmonitor", "false"],
  ]) git("config", "--local", key, value);
  const write = (relative, content) => {
    const target = nodePath.join(root, relative);
    fs.mkdirSync(nodePath.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  const commit = (message) => {
    git("add", "-A");
    git("commit", "-qm", message);
    return execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  };
  const remove = () => fs.rmSync(root, { recursive: true, force: true });
  return { root, git, write, commit, remove };
}

/** Add a real submodule from a local fixture, without a network remote. */
export function addScratchSubmodule(repo, parent, path) {
  const submodule = scratchRepo(parent);
  submodule.write("source.txt", "committed in submodule\n");
  submodule.commit("Fixture submodule");
  repo.git("-c", "protocol.file.allow=always", "submodule", "add", "--", submodule.root, path);
  repo.commit("Add fixture submodule");
  return submodule;
}
