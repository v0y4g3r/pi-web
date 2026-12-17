import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { pullFoundNothing } = await jiti.import("./git-pull.ts");

test("git's \"already up to date\" notice is what a pull with nothing to bring in says", () => {
  assert.equal(pullFoundNothing("Already up to date.\n"), true);
  assert.equal(pullFoundNothing("Already up-to-date."), true);
  assert.equal(pullFoundNothing("  already up to date"), true);
  // A merge that presents something was not nothing, even beside other lines.
  assert.equal(pullFoundNothing("Updating 1a2b3c4..5d6e7f8\nFast-forward\n README.md | 2 +-\n"), false);
  assert.equal(pullFoundNothing("From github.com:o/r\n   a1b2c3d..d4e5f6a  main -> origin/main\nAlready up to date."), true);
  assert.equal(pullFoundNothing(""), false);
  assert.equal(pullFoundNothing("fatal: not a git repository (or any of the parent directories): .git"), false);
});
