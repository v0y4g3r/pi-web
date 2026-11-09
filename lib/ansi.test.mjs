import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject() {
  return import("./ansi.ts");
}

test("strips ANSI escape sequences", async () => {
  const { stripAnsi } = await loadSubject();

  assert.equal(stripAnsi("\x1b[31mred\x1b[0m plain"), "red plain");
  assert.equal(stripAnsi("answer\x1b_pi:c\x07"), "answer");
});

test("strips a hyperlink's escape bytes, in either terminator form", async () => {
  const { stripAnsi } = await loadSubject();
  const label = "⑂ GreptimeTeam/greptimedb#10104";
  const url = "https://github.com/GreptimeTeam/greptimedb/pull/10104";

  // OSC 8 used to lose only its ESC ] and leave "8;;https://…" behind: the
  // single-character ESC alternative matched before the OSC one.
  assert.equal(stripAnsi(`\x1b[32m\x1b]8;;${url}\x1b\\${label}\x1b]8;;\x1b\\\x1b[39m`), label);
  assert.equal(stripAnsi(`\x1b]8;;${url}\x07${label}\x1b]8;;\x07`), label);
});

test("normalizes boxed custom panel lines while preserving ANSI codes", async () => {
  const { normalizeCustomPanelLines, stripAnsi } = await loadSubject();
  const lines = [
    "┌──────┐",
    "│ \x1b[32mOK\x1b[0m   │",
    "└──────┘",
  ];

  const normalized = normalizeCustomPanelLines(lines);

  assert.equal(normalized.length, 1);
  assert.equal(stripAnsi(normalized[0]), "OK");
  assert.match(normalized[0], /\x1b\[32m/);
});

test("removes pi-tui cursor markers from custom panel output", async () => {
  const { normalizeCustomPanelLines } = await loadSubject();

  assert.deepEqual(normalizeCustomPanelLines(["> value\x1b_pi:c\x07"]), ["> value"]);
  assert.deepEqual(
    normalizeCustomPanelLines(["> \x1b_pi:c\x07\x1b_pi:fc\x07中\x1b_pi:/fc\x07"]),
    ["> 中"],
  );
  assert.deepEqual(
    normalizeCustomPanelLines(["> \x1b_pi:c\x07\x1b_pi:fc\x07 \x1b_pi:/fc\x07"]),
    [">"],
  );
});

test("strips pi-tui fake cursor markers alongside cursor position markers", async () => {
  const { stripAnsi, normalizeCustomPanelLines } = await loadSubject();

  assert.equal(stripAnsi("answer\x1b_pi:fc\x07中\x1b_pi:/fc\x07"), "answer中");
  assert.equal(stripAnsi("input\x1b_pi:c\x07\x1b_pi:fc\x07 \x1b_pi:/fc\x07"), "input ");

  const lines = [
    "┌────────────────────────────┐",
    "│ > \x1b_pi:c\x07\x1b_pi:fc\x07中\x1b_pi:/fc\x07                    │",
    "└────────────────────────────┘",
  ];
  assert.deepEqual(normalizeCustomPanelLines(lines), ["> 中"]);
});

test("splits OSC 8 hyperlinks out of text, with labels in any script", async () => {
  const { splitAnsiHyperlinks } = await loadSubject();
  const url = "https://github.com/GreptimeTeam/greptimedb/pull/10104";
  const label = "⑂ GreptimeTeam/greptimedb#10104";

  assert.deepEqual(splitAnsiHyperlinks(`before \x1b]8;;${url}\x1b\\${label}\x1b]8;;\x1b\\ after`), [
    { kind: "text", text: "before " },
    { kind: "link", url, label },
    { kind: "text", text: " after" },
  ]);
  // BEL terminates too.
  assert.deepEqual(splitAnsiHyperlinks(`\x1b]8;;${url}\x07${label}\x1b]8;;\x07`), [
    { kind: "link", url, label },
  ]);
});

test("only http(s) links are links; other schemes and unclosed links keep their label", async () => {
  const { splitAnsiHyperlinks } = await loadSubject();

  assert.deepEqual(splitAnsiHyperlinks("\x1b]8;;javascript:alert(1)\x1b\\click\x1b]8;;\x1b\\"), [
    { kind: "text", text: "click" },
  ]);
  // A sequence without its closing marker: the label stays, the escape goes.
  assert.deepEqual(splitAnsiHyperlinks("\x1b]8;;https://example.com\x1b\\open"), [
    { kind: "link", url: "https://example.com", label: "open" },
  ]);
  // Stray closing markers disappear.
  assert.deepEqual(splitAnsiHyperlinks("plain\x1b]8;;\x1b\\"), [{ kind: "text", text: "plain" }]);
  assert.deepEqual(splitAnsiHyperlinks("no escapes"), [{ kind: "text", text: "no escapes" }]);
});
