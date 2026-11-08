import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { GitBranchPicker } = await jiti.import("./GitBranchPicker.tsx");

const h = React.createElement;
const options = [
  { value: "", label: "Stop comparing" },
  { value: "main", label: "main", note: "abc1234", branch: true },
  { value: "origin/feat/x", label: "origin/feat/x", note: "def5678", branch: true },
];

function render(props = {}) {
  return renderToStaticMarkup(h(I18nProvider, null, h(GitBranchPicker, {
    name: "base",
    label: "Compare with base",
    value: "",
    options,
    placeholder: "Compare with base",
    onChange: () => {},
    ...props,
  })));
}

test("shows the picked branch, or what the empty state means", () => {
  const picked = render({ value: "main" });
  assert.match(picked, /data-git-picker="base"/);
  assert.match(picked, /aria-label="Compare with base"/);
  assert.match(picked, /aria-haspopup="menu"/);
  assert.match(picked, /aria-expanded="false"/);
  assert.match(picked, />main<\/span>/);

  // Nothing picked: the button names the empty state, not the menu's wording
  // for going back to the commit list.
  const empty = render();
  assert.match(empty, />Compare with base<\/span>/);
  assert.doesNotMatch(empty, /Stop comparing/);
});

test("a branch the options do not list falls back to the empty label", () => {
  const stale = render({ value: "deleted-branch", placeholder: "Pick a branch" });
  assert.match(stale, />Pick a branch<\/span>/);
});
