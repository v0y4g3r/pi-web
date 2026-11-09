import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { AnsiText } = await jiti.import("./AnsiText.tsx");
const { ExtensionStatusBar } = await jiti.import("./ExtensionStatusBar.tsx");

function toHtml(text) {
  return renderToStaticMarkup(React.createElement(AnsiText, { text }));
}

const h = React.createElement;
const url = "https://github.com/GreptimeTeam/greptimedb/pull/10104";
const label = "⑂ GreptimeTeam/greptimedb#10104";
// What pi-pr-status sets as its `github-pr` status: SGR + OSC 8, ST-terminated.
const status = `\x1b[32m\x1b]8;;${url}\x1b\\${label}\x1b]8;;\x1b\\\x1b[39m`;

test("plain text without escapes passes through unchanged", () => {
  assert.equal(toHtml("hello world"), "<span>hello world</span>");
});

test("24-bit rgb foreground and background colors", () => {
  const html = toHtml(
    "\x1b[48;2;130;202;122m\x1b[38;2;21;24;29ms \x1b[39m\x1b[49m plain",
  );
  assert.match(html, /color:rgb\(21,24,29\)/);
  assert.match(html, /background-color:rgb\(130,202,122\)/);
  assert.match(html, />s <\/span> plain/);
  assert.doesNotMatch(html, /\\x1b/);
});

test("xterm 256-color palette", () => {
  const html = toHtml("\x1b[38;5;196mred\x1b[39m rest");
  assert.match(html, /color:rgb\(255,0,0\)/);
  assert.match(html, />red<\/span> rest/);
});

test("standard 16 colors and full reset", () => {
  const html = toHtml("\x1b[32mgreen\x1b[0m tail");
  assert.match(html, /<span class="ansi-green-fg">green<\/span>/);
  assert.match(html, /tail/);
});

test("palette colors follow the app scheme: classes, 256-color indices 0-15 too", () => {
  const html = toHtml("\x1b[38;5;13mpi\x1b[39m \x1b[95mbright\x1b[39m \x1b[41mbg\x1b[49m");
  assert.match(html, /<span class="ansi-bright-magenta-fg">pi<\/span>/);
  assert.match(html, /<span class="ansi-bright-magenta-fg">bright<\/span>/);
  assert.match(html, /<span class="ansi-red-bg">bg<\/span>/);
  assert.doesNotMatch(html, /style=/);
});

test("decoration codes render as styles (not dropped)", () => {
  const html = toHtml("\x1b[1m bold \x1b[22m tail");
  assert.match(html, /font-weight:bold/);
  assert.match(html, / tail/);
});

test("widget text cannot inject HTML (escape_html)", () => {
  const html = toHtml("<script>alert(1)</script>");
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test("OSC 8 hyperlinks open in a new tab", () => {
  const html = toHtml("Preview: \x1b]8;;https://example.com/\x1b\\example.com\x1b]8;;\x1b\\");
  assert.equal(
    html,
    '<span>Preview: <a target="_blank" rel="noopener noreferrer" href="https://example.com/">example.com</a></span>',
  );
});

test("an OSC 8 link with a non-ASCII label becomes a link, not escape text", () => {
  const html = renderToStaticMarkup(h(AnsiText, { text: status }));

  // ansi_up 6 only accepts printable ASCII labels; the label is split out here.
  assert.match(html, new RegExp(`<a target="_blank" rel="noopener noreferrer" href="${url}">`));
  assert.match(html, new RegExp(label));
  assert.doesNotMatch(html, /]8;;|8;;https/);
});

test("a link's colours and the text around it survive the split", () => {
  const html = renderToStaticMarkup(h(AnsiText, { text: `before ${status} after` }));
  assert.match(html, /before /);
  assert.match(html, / after/);
  // The label keeps the status's SGR colour (green).
  assert.match(html, /<a [^>]*><span class="ansi-green-fg">⑂ GreptimeTeam\/greptimedb#10104<\/span><\/a>/);
});

test("a non-http scheme is shown as its label, never as a link", () => {
  const html = renderToStaticMarkup(h(AnsiText, { text: "\x1b]8;;javascript:alert(1)\x1b\\click\x1b]8;;\x1b\\" }));
  assert.doesNotMatch(html, /<a /);
  assert.match(html, /click/);
});

test("the status bar's tooltip is the plain label, without escape bytes", () => {
  const html = renderToStaticMarkup(h(I18nProvider, null, h(ExtensionStatusBar, {
    statuses: [
      { key: "github-pr", text: status },
      { key: "mcp", text: "MCP: 1 server enabled" },
    ],
  })));

  assert.match(html, new RegExp(`title="${label} MCP: 1 server enabled"`));
  assert.match(html, /<a target="_blank"/);
});

test("link-like text stays escaped", () => {
  const html = toHtml('<a href="https://example.com/">x</a>');
  assert.doesNotMatch(html, /<a /);
  assert.doesNotMatch(html, /target=/);
});

test("newlines inside text are preserved", () => {
  assert.equal(toHtml("line one\nline two"), "<span>line one\nline two</span>");
});

test("styles do not leak between complete widget snapshots", () => {
  assert.match(toHtml("\x1b[31mred"), /class="ansi-red-fg"/);
  assert.equal(toHtml("plain"), "<span>plain</span>");
});

test("strips pi-tui internal cursor and fake cursor markers", () => {
  const html = toHtml("> \x1b_pi:c\x07\x1b_pi:fc\x07中\x1b_pi:/fc\x07");
  assert.equal(html, "<span>&gt; 中</span>");
  assert.doesNotMatch(html, /_pi:/);
  assert.doesNotMatch(html, /\x07/);
});

test("an unterminated pi-tui marker never swallows the following lines", () => {
  const html = toHtml("cut\x1b_pi:fc\nnext line\x07 end");
  assert.match(html, /next line/);
});
