import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const { findSessionWorktrees } = await createJiti(import.meta.url).import("./session-worktrees.ts");

const checkout = { cwd: "/repo/.worktrees/feature", id: "saved-session", isWorktree: true };

test("archive keeps working after a linked checkout is gone, without masking other refusals", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
    reason: "cwd-missing",
    cwd: checkout.cwd,
  }, { status: 400 }));
  assert.deepEqual(await findSessionWorktrees([checkout], "archive"), []);

  fetch.mock.mockImplementation(async () => Response.json({ error: "Cannot inspect checkout" }, { status: 400 }));
  await assert.rejects(findSessionWorktrees([checkout], "archive"), /HTTP 400/);
});
