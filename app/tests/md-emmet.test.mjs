import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
async function loadModule(relativePath) {
  const sourcePath = resolve(appDir, relativePath);
  const source = await readFile(sourcePath, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const moduleRecord = { exports: {} };
  new Function("require", "module", "exports", compiled)(
    createRequire(sourcePath),
    moduleRecord,
    moduleRecord.exports
  );
  return moduleRecord.exports;
}

const { renderMarkdown, markdownPreviewDocument } = await loadModule("src/md-render.ts");
const { expandAbbreviation, abbreviationBeforeCursor } = await loadModule("src/emmet.ts");

test("markdown renders headings, emphasis, code, lists, links, and escapes raw HTML", () => {
  const html = renderMarkdown([
    "# Title",
    "",
    "A **bold** word, `code`, and a [link](https://example.com).",
    "",
    "- one",
    "- two",
    "",
    "```js",
    "const x = '<script>';",
    "```",
    "",
    "<script>alert(1)</script>",
  ].join("\n"));
  assert.match(html, /<h1>Title<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<code>code<\/code>/);
  assert.match(html, /<a href="https:\/\/example.com">link<\/a>/);
  assert.match(html, /<li>one<\/li>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  const doc = markdownPreviewDocument("# Hi");
  assert.match(doc, /<h1>Hi<\/h1>/);
  assert.match(doc, /prefers-color-scheme: dark/);
});

test("emmet expands elements, classes, nesting, siblings, repeats, and numbering", () => {
  assert.equal(expandAbbreviation("div"), "<div></div>");
  assert.equal(expandAbbreviation("div.wrapper"), '<div class="wrapper"></div>');
  assert.equal(expandAbbreviation("p#intro{Hello}"), '<p id="intro">Hello</p>');
  assert.equal(
    expandAbbreviation("ul>li.item$*3"),
    '<ul>\n\t<li class="item1"></li>\n\t<li class="item2"></li>\n\t<li class="item3"></li>\n</ul>',
  );
  assert.equal(
    expandAbbreviation("div>p+span"),
    "<div>\n\t<p></p>\n\t<span></span>\n</div>",
  );
  assert.equal(expandAbbreviation("img[src=logo.png]"), '<img src="logo.png" />');
  assert.equal(
    expandAbbreviation("(div>span)*2"),
    "<div>\n\t<span></span>\n</div>\n<div>\n\t<span></span>\n</div>",
  );
});

test("emmet rejects non-abbreviations and expands simple CSS declarations", () => {
  assert.equal(expandAbbreviation(""), null);
  assert.equal(expandAbbreviation("hello world"), null);
  assert.equal(expandAbbreviation("div>"), null);
  assert.equal(expandAbbreviation("div>>p"), null);
  assert.equal(expandAbbreviation("margin:10"), "margin: 10px;");
  assert.deepEqual(abbreviationBeforeCursor("x = div.wrap"), { abbreviation: "div.wrap", from: 4 });
  assert.equal(abbreviationBeforeCursor("x = "), null);
});
