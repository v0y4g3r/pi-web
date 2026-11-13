import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { parseEnterSendMode } = await jiti.import("./useEnterSendMode.ts");

test("a stored send key is read back, anything else falls back to Enter", () => {
  assert.equal(parseEnterSendMode("enter"), "enter");
  assert.equal(parseEnterSendMode("ctrlEnter"), "ctrlEnter");
  assert.equal(parseEnterSendMode("altEnter"), "altEnter");
  // A value another build wrote, a cleared storage, or a broken entry.
  assert.equal(parseEnterSendMode(null), "enter");
  assert.equal(parseEnterSendMode(""), "enter");
  assert.equal(parseEnterSendMode("shiftEnter"), "enter");
});
