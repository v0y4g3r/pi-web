import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const {
  ExtensionHeader,
  ExtensionStatusBar,
  extensionStatusCommand,
  formatExtensionStatusLine,
  sanitizeExtensionStatusText,
  sessionFooterFields,
} = await jiti.import("./ExtensionStatusBar.tsx");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");

function renderStatusBar(props) {
  return renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(ExtensionStatusBar, props),
    ),
  );
}

test("sorts status text by hidden key like the Pi CLI footer", () => {
  const statuses = [
    { key: "20-memory", text: "memory" },
    { key: "90-notify", text: "notify" },
    { key: "10-permissions", text: "permissions" },
    { key: "05-ponytail", text: "ponytail" },
  ];

  assert.equal(
    formatExtensionStatusLine(statuses),
    "ponytail permissions memory notify",
  );
});

test("preserves status line breaks while normalizing horizontal whitespace", () => {
  assert.equal(
    sanitizeExtensionStatusText("  first\tsecond \r\n third  "),
    "first second\nthird",
  );
});

test("renders each status as its own cell without identifier keys", () => {
  const html = renderStatusBar({
    statuses: [
      { key: "20-memory", text: "\x1b[32mmemory\x1b[0m" },
      { key: "05-ponytail", text: "ponytail" },
    ],
  });

  assert.match(html, /aria-label="ponytail memory"/);
  assert.match(html, /extension-status-shelf/);
  assert.match(html, /extension-status-line/);
  assert.match(html, /extension-status-text/);
  assert.equal(html.match(/class="extension-status-item"/g)?.length, 2);
  assert.match(html, /extension-status-item"><span>ponytail<\/span><\/span>/);
  assert.match(html, /<span class="ansi-green-fg">memory<\/span>/);
  assert.doesNotMatch(html, /05-ponytail|20-memory/);
  assert.doesNotMatch(html, /<button/);
});

test("a status with nothing visible to show gets no cell", () => {
  const html = renderStatusBar({
    statuses: [
      { key: "a", text: "   " },
      { key: "b", text: "\x1b[0m" },
      { key: "c", text: "shown" },
    ],
  });

  assert.equal(html.match(/class="extension-status-item"/g)?.length, 1);
  assert.match(html, /aria-label="shown"/);
  assert.equal(renderStatusBar({ statuses: [{ key: "a", text: "" }] }), "");
});

test("renders widgets and status text in one footer", () => {
  const html = renderStatusBar({
    statuses: [{ key: "status", text: "connected" }],
    widgets: [{
      key: "usage",
      lines: ["42%"],
      placement: "aboveEditor",
    }],
  });

  assert.match(html, /extension-status-shelf has-widgets has-status/);
  assert.match(html, /extension-widget-triggers/);
  assert.match(html, /usage/);
  assert.match(html, /connected/);
});

test("reads a slash command from a command: status key", () => {
  assert.equal(extensionStatusCommand("command:/mode toggle"), "/mode toggle");
  assert.equal(extensionStatusCommand("command:  /mode  "), "/mode");
  // Only slash commands are buttons: plain text would reach the model, and
  // "!" would run a shell command.
  assert.equal(extensionStatusCommand("command:hello"), null);
  assert.equal(extensionStatusCommand("command:!ls"), null);
  assert.equal(extensionStatusCommand("command:/"), null);
  assert.equal(extensionStatusCommand("command:"), null);
  assert.equal(extensionStatusCommand("mode"), null);
  assert.equal(extensionStatusCommand("chip:/mode toggle"), null);
});

test("renders a command status as a button cell between the text cells around it, in key order", () => {
  const html = renderStatusBar({
    statuses: [
      { key: "zz-last", text: "last" },
      { key: "command:/mode toggle", text: "\x1b[32m🔨 Build\x1b[0m" },
      { key: "aa-first", text: "first" },
    ],
    onCommand: () => {},
  });

  assert.match(html, /aria-label="first 🔨 Build last"/);
  assert.match(
    html,
    /first<\/span><\/span><button[^>]*class="extension-status-item extension-status-command"[^>]*aria-label="🔨 Build \(\/mode toggle\)"[^>]*>🔨 Build<\/button><span class="extension-status-item"><span>last/,
  );
  assert.doesNotMatch(html, /disabled/);
  // The key is not shown as text.
  assert.doesNotMatch(html, />command:/);
});

test("an onCommand handler changes nothing for statuses without a command", () => {
  const statuses = [
    { key: "20-memory", text: "\x1b[32mmemory\x1b[0m" },
    { key: "05-ponytail", text: "ponytail" },
  ];
  assert.equal(
    renderStatusBar({ statuses, onCommand: () => {} }),
    renderStatusBar({ statuses }),
  );
  assert.doesNotMatch(renderStatusBar({ statuses }), /<button/);
});

test("a command key that is not a slash command stays plain status text", () => {
  const html = renderStatusBar({
    statuses: [{ key: "command:hello", text: "hello" }],
    onCommand: () => {},
  });

  assert.doesNotMatch(html, /<button/);
  assert.match(html, />hello</);
});

test("falls back to the command when the status text is empty", () => {
  const html = renderStatusBar({
    statuses: [{ key: "command:/mode toggle", text: "\x1b[1m \x1b[0m" }],
    onCommand: () => {},
  });

  assert.match(html, /aria-label="\/mode toggle \(\/mode toggle\)"[^>]*>\/mode toggle<\/button>/);
});

test("command buttons are disabled while commands are blocked or nothing can send them", () => {
  const statuses = [{ key: "command:/mode toggle", text: "Plan" }];

  assert.match(renderStatusBar({ statuses, onCommand: () => {}, commandsDisabled: true }), /<button[^>]*disabled/);
  assert.match(renderStatusBar({ statuses }), /<button[^>]*disabled/);
  assert.doesNotMatch(renderStatusBar({ statuses, onCommand: () => {} }), /<button[^>]*disabled/);
});

test("a command status stays a live button when the page can send it", () => {
  const html = renderStatusBar({
    statuses: [{ key: "command:/mode toggle", text: "Plan" }],
    onCommand: () => {},
  });
  assert.equal(html.match(/<button/g)?.length, 1);
  assert.match(html, /aria-label="Plan \(\/mode toggle\)"/);
  assert.doesNotMatch(html, /disabled/);
});

test("marks the shelf only when it has a command button", () => {
  const plain = renderStatusBar({ statuses: [{ key: "status", text: "connected" }], onCommand: () => {} });
  const withCommand = renderStatusBar({
    statuses: [{ key: "command:/mode toggle", text: "Plan" }],
    onCommand: () => {},
  });

  assert.doesNotMatch(plain, /has-commands/);
  assert.match(withCommand, /class="extension-status-shelf has-status has-commands"/);
});

test("with widgets, the triggers and the status line share one scrolling row below the panel", () => {
  const html = renderStatusBar({
    statuses: [{ key: "status", text: "connected" }],
    widgets: [{ key: "usage", lines: ["a", "b"], placement: "aboveEditor" }],
  });
  const panel = html.indexOf("extension-widget-panels");
  const row = html.indexOf('class="extension-status-row"');
  const triggers = html.indexOf("extension-widget-triggers");
  const line = html.indexOf("extension-status-line");

  // The expanded panel stays outside the row, so it does not scroll sideways with it.
  assert.ok(panel !== -1 && panel < row, "panel comes before the row");
  assert.ok(row < triggers && triggers < line, "row holds the triggers, then the status line");
  assert.equal(html.match(/class="extension-status-row"/g)?.length, 1);
});

test("without widgets there is no shared row, and without status the row holds only the triggers", () => {
  assert.doesNotMatch(
    renderStatusBar({ statuses: [{ key: "status", text: "connected" }] }),
    /extension-status-row/,
  );

  const html = renderStatusBar({
    statuses: [],
    widgets: [{ key: "usage", lines: ["a"], placement: "aboveEditor" }],
  });
  assert.match(html, /extension-status-row/);
  assert.doesNotMatch(html, /extension-status-line/);
});

test("a custom footer takes the status line's place, as it replaces pi's footer", () => {
  const html = renderStatusBar({
    statuses: [{ key: "status", text: "connected" }],
    footer: ["left      right", "\u001b[2mmeter\u001b[0m"],
  });
  assert.match(html, /class="extension-status-shelf has-footer"/);
  assert.match(html, /<pre class="extension-footer">/);
  assert.match(html, /left {6}right/);
  // The footer prints the statuses now, if it wants them shown.
  assert.doesNotMatch(html, /extension-status-line/);
  assert.doesNotMatch(html, /connected/);
});

const footerLabels = {
  copyWorktree: "Copy worktree path",
  copyBranch: "Copy git branch",
  copyTitle: "Copy session ID",
  copied: "Copied",
};

const footerFields = (session) => sessionFooterFields(session, footerLabels);

const WORKTREE = {
  worktree: "/solidigm/greptimedb/.worktrees/chore-prompt-wrong-config",
  branch: "chore/prompt-wrong-config",
  title: "Wrong config",
  sessionId: "5f2c8d10-9a4e-4f61-8f0e-2b6c1d3e7a90",
};

test("a session's footer fields name their part and copy what they show, except the title", () => {
  assert.deepEqual(footerFields(WORKTREE), [
    { kind: "worktree", text: WORKTREE.worktree, copy: { value: WORKTREE.worktree, label: "Copy worktree path", copiedLabel: "Copied" } },
    { kind: "branch", text: WORKTREE.branch, copy: { value: WORKTREE.branch, label: "Copy git branch", copiedLabel: "Copied" } },
    // A title names the session; its id is what commands and files take.
    { kind: "title", text: WORKTREE.title, copy: { value: WORKTREE.sessionId, label: "Copy session ID", copiedLabel: "Copied" } },
  ]);
  assert.deepEqual(footerFields({ ...WORKTREE, branch: undefined, title: "  " }).map(({ text }) => text), [WORKTREE.worktree]);
  assert.deepEqual(footerFields({ ...WORKTREE, worktree: "a\nb" })[0].text, "a b");
});

test("a Web session footer puts PR, title and MCP first and the checkout at the end", () => {
  const prLink = (repo, number) => `\x1b]8;;https://github.com/fixture/${repo}/pull/${number}\x07⑂ ${repo}#${number}\x1b]8;;\x07`;
  const html = renderStatusBar({
    sessionFooter: footerFields(WORKTREE),
    footer: ["terminal directory at fixed width", "↑39.6M gpt-fixture • max"],
    statuses: [
      { key: "mcp", text: "🔌 MCP:\n1 server enabled" },
      { key: "memory", text: "1 memory result" },
      { key: "github-pr", text: `${prLink("web", 857)}  ${prLink("goals", 50)}` },
    ],
  });
  // Left: the session's PRs, its title, other statuses. Right: where it runs.
  assert.match(html, /aria-label="web#857 goals#50 Wrong config 🔌 MCP: 1 server enabled \/solidigm\/greptimedb\/\.worktrees\/chore-prompt-wrong-config chore\/prompt-wrong-config"/);
  const end = html.indexOf('<span class="extension-status-end">');
  assert.ok(end > html.indexOf("Wrong config"), "the session's side comes first");
  assert.match(html.slice(end), new RegExp(`${WORKTREE.worktree}.*${WORKTREE.branch}`));
  assert.equal(html.match(/class="extension-status-item extension-status-field"/g)?.length, 3);
  for (const [label, value] of [
    ["Copy worktree path", WORKTREE.worktree],
    ["Copy git branch", WORKTREE.branch],
    ["Copy session ID", WORKTREE.title],
  ]) {
    assert.ok(html.includes(`aria-label="${label}: ${value}"`), label);
  }
  // A wide screen names each part; the CSS hides these on a phone.
  // The PR cell keeps the extension's own text; no emoji is added before it.
  assert.match(html, /<span class="extension-status-item"><span><a target="_blank"/);
  for (const emoji of ["💬", "🌳"]) {
    assert.ok(html.includes(`class="extension-status-emoji" aria-hidden="true">${emoji}<`), emoji);
  }
  for (const [repo, number] of [["web", 857], ["goals", 50]]) {
    assert.ok(html.includes(`href="https://github.com/fixture/${repo}/pull/${number}">${repo}#${number}</a>`));
  }
  assert.doesNotMatch(html, /<pre|terminal directory|39\.6M|gpt-fixture|memory result/);
  assert.doesNotMatch(html, /⑂/, 'the PR link keeps its text, without the branch glyph');
});

test("the branch cell carries the checkout's state as a marker and spells it out", () => {
  const statuses = [
    { text: "●", tone: "dirty", title: "Uncommitted changes · 2 commits ahead of origin/main" },
    { text: "↓3", tone: "behind", title: "3 commits behind origin/main" },
  ];
  const html = renderStatusBar({
    sessionFooter: footerFields({ ...WORKTREE, branchBadges: statuses }),
    statuses: [],
  });
  for (const { text, tone, title } of statuses) {
    assert.ok(html.includes(`class="extension-status-badge is-${tone} is-leading" title="${title}"`), tone);
    assert.ok(html.includes(`>${text}<`), text);
  }
  // State first, then the branch name; a branch carries no emoji of its own.
  assert.match(html, />●<\/span><span class="extension-status-badge[^"]*"[^>]*>↓3<\/span>chore\/prompt-wrong-config<\/button>/);
  assert.doesNotMatch(html.slice(html.indexOf("Copy git branch")), /class="extension-status-emoji"/);
  // The row's own name says what the marker means; the marker itself is decoration.
  assert.match(html, /aria-label="Copy git branch: chore\/prompt-wrong-config — Uncommitted changes · 2 commits ahead of origin\/main · 3 commits behind origin\/main"/);
  assert.match(html, /title="Wrong config \/solidigm\/greptimedb\/\.worktrees\/chore-prompt-wrong-config ● ↓3 chore\/prompt-wrong-config"/);
});

test("a compact footer omits missing fields and keeps widget and command controls in the row", () => {
  const html = renderStatusBar({
    sessionFooter: footerFields({ ...WORKTREE, branch: undefined, title: undefined }),
    statuses: [{ key: "command:/mode toggle", text: "Build" }],
    widgets: [{ key: "details", lines: ["extra", "info"], placement: "belowEditor" }],
    onCommand: () => {},
  });
  assert.match(html, /aria-label="Build \/solidigm\/greptimedb\/\.worktrees\/chore-prompt-wrong-config"/);
  assert.equal(html.match(/extension-status-field/g)?.length, 1);
  assert.match(html, /aria-label="Build \(\/mode toggle\)"/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /<pre|extension-widget-panels/);
});

test("a command status stays a button under a custom footer", () => {
  const html = renderStatusBar({
    statuses: [
      { key: "command:/mode toggle", text: "Build" },
      { key: "status", text: "connected" },
    ],
    footer: ["footer"],
    onCommand: () => {},
  });
  assert.match(html, /extension-status-command/);
  assert.match(html, />Build</);
  assert.doesNotMatch(html, /connected/);
  assert.ok(html.indexOf("extension-status-line") < html.indexOf("extension-footer"), "the footer is the last row");
});

test("a footer that draws nothing takes no room but still owns the statuses", () => {
  assert.equal(renderStatusBar({ statuses: [{ key: "status", text: "connected" }], footer: [] }), "");
  assert.equal(renderStatusBar({ statuses: [], footer: ["", "  "] }), "");

  const html = renderStatusBar({
    statuses: [{ key: "status", text: "connected" }],
    widgets: [{ key: "usage", lines: ["a"], placement: "aboveEditor" }],
    footer: [],
  });
  assert.match(html, /extension-widget-triggers/);
  assert.doesNotMatch(html, /extension-footer|extension-status-line|has-footer/);
});

test("a footer or header drawn as coloured spaces is shown", () => {
  const bar = "\u001b[42m          \u001b[0m";
  assert.match(renderStatusBar({ statuses: [], footer: [bar] }), /<pre class="extension-footer">/);
  assert.match(
    renderToStaticMarkup(React.createElement(ExtensionHeader, { lines: [bar] })),
    /<pre class="extension-header">/,
  );
});

test("a custom header shows its lines, and nothing without any", () => {
  const render = (lines) => renderToStaticMarkup(React.createElement(ExtensionHeader, { lines }));
  assert.equal(render(null), "");
  assert.equal(render([""]), "");
  assert.equal(render(["  pi", "v1"]), '<pre class="extension-header"><span>  pi\nv1</span></pre>');
});
