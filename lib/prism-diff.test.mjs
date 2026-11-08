import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
// Registers every grammar into the refractor core the highlighter renders with.
await jiti.import("refractor/all");
const { highlightGitDiff, splitTokenLines } = await jiti.import("./prism-diff.ts");
const { parseUnifiedPatch } = await jiti.import("./patch.ts");

const classes = (nodes) => (nodes ?? []).flatMap((node) => node.type === "element" ? node.properties.className ?? [] : []);
const text = (nodes) => (nodes ?? []).map((node) => node.type === "text" ? node.value : (node.children ?? []).map((child) => child.value ?? "").join("")).join("");

test("a token that spans lines is cloned onto each of them", () => {
  const lines = splitTokenLines([
    {
      type: "element",
      tagName: "span",
      properties: { className: ["token", "comment"] },
      children: [{ type: "text", value: "/* a\n * b */" }],
    },
    { type: "text", value: "\nconst x = 1;" },
  ]);

  // The comment's own line break, then the one in the text after it.
  assert.equal(lines.length, 3);
  assert.equal(text(lines[0]), "/* a");
  assert.equal(text(lines[1]), " * b */");
  assert.equal(text(lines[2]), "const x = 1;");
  // The clone keeps the construct's classes, so its second line stays a comment.
  assert.deepEqual(lines[1][0].properties.className, ["token", "comment"]);
});

test("highlighting a diff keeps a block comment coloured on its second line", () => {
  const files = parseUnifiedPatch(`--- a/x.ts
+++ b/x.ts
@@ -1,3 +1,3 @@
 /* block
  * comment */
-const a = 1;
+const b = 2;
`);
  assert.ok(files?.[0], "patch should parse");

  const tokens = highlightGitDiff(files[0], "typescript");
  assert.ok(tokens);

  assert.ok(classes(tokens.new.get(1)).includes("comment"), "line 1 is a comment");
  assert.ok(classes(tokens.new.get(2)).includes("comment"), "the comment's second line keeps its colour");
  assert.ok(classes(tokens.new.get(3)).includes("keyword"), "the added line is code again");
  assert.ok(classes(tokens.old.get(3)).includes("keyword"), "the removed line is coloured from the old side");
  assert.equal(text(tokens.old.get(3)), "const a = 1;");
});

test("a plain-text or unknown grammar leaves the diff unhighlighted", () => {
  const files = parseUnifiedPatch(`@@ -1 +1 @@
-a
+b
`);
  assert.ok(files?.[0]);
  assert.equal(highlightGitDiff(files[0], "text"), null);
  assert.equal(highlightGitDiff(files[0], "definitely-not-a-language"), null);
});
