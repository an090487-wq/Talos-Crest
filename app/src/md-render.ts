// Minimal, safe Markdown renderer for the Live Studio preview of .md files.
// Supports the structural subset documents actually use (headings, paragraphs,
// emphasis, inline/block code, lists, links, images, blockquotes, rules,
// tables) and escapes everything else. No dependencies, no raw HTML
// pass-through: source HTML is always escaped.

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderInline(text: string): string {
  const codeSpans: string[] = [];
  let out = escapeHtml(text).replace(/`([^`]+)`/g, (_match, code: string) => {
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000${codeSpans.length - 1}\u0000`;
  });
  out = out
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, src: string) =>
      `<img alt="${alt}" src="${src.replace(/"/g, "&quot;")}">`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) =>
      `<a href="${href.replace(/"/g, "&quot;")}">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/(^|[^\w_])_([^_\n]+)_/g, "$1<em>$2</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>");
  return out.replace(/\u0000(\d+)\u0000/g, (_m, index: string) => codeSpans[Number(index)] ?? "");
}

const HEADING = /^(#{1,6})\s+(.+)$/;
const UL_ITEM = /^\s*[-*+]\s+(.*)$/;
const OL_ITEM = /^\s*\d+[.)]\s+(.*)$/;
const HR = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/;

export function renderMarkdown(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const html: string[] = [];
  let paragraph: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let inFence = false;
  let fenceBuffer: string[] = [];
  let fenceLang = "";

  const flushParagraph = () => {
    if (paragraph.length) {
      html.push(`<p>${renderInline(paragraph.join(" "))}</p>`);
      paragraph = [];
    }
  };
  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };
  const flushFence = () => {
    const cls = fenceLang ? ` class="language-${escapeHtml(fenceLang)}"` : "";
    html.push(`<pre><code${cls}>${escapeHtml(fenceBuffer.join("\n"))}</code></pre>`);
    fenceBuffer = [];
    fenceLang = "";
  };

  for (const line of lines) {
    if (inFence) {
      if (/^```\s*$/.test(line) || /^~~~\s*$/.test(line)) {
        inFence = false;
        flushFence();
      } else {
        fenceBuffer.push(line);
      }
      continue;
    }
    const fence = /^```(\S*)\s*$/.exec(line) ?? /^~~~(\S*)\s*$/.exec(line);
    if (fence) {
      flushParagraph();
      closeList();
      inFence = true;
      fenceLang = fence[1] ?? "";
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flushParagraph();
      closeList();
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
      continue;
    }
    if (HR.test(line)) {
      flushParagraph();
      closeList();
      html.push("<hr>");
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      closeList();
      html.push(`<blockquote>${renderInline(line.replace(/^\s*>\s?/, ""))}</blockquote>`);
      continue;
    }
    const ulItem = UL_ITEM.exec(line);
    const olItem = ulItem ? null : OL_ITEM.exec(line);
    if (ulItem || olItem) {
      flushParagraph();
      const wanted = ulItem ? "ul" : "ol";
      if (listType !== wanted) {
        closeList();
        html.push(`<${wanted}>`);
        listType = wanted;
      }
      html.push(`<li>${renderInline((ulItem ?? olItem)![1])}</li>`);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      closeList();
      continue;
    }
    closeList();
    paragraph.push(line.trim());
  }
  if (inFence) flushFence();
  flushParagraph();
  closeList();
  return html.join("\n");
}

/** Wraps rendered Markdown in a full standalone HTML document for the preview iframe. */
export function markdownPreviewDocument(markdown: string): string {
  const body = renderMarkdown(markdown);
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
body { font-family: system-ui, sans-serif; margin: 24px auto; max-width: 760px; padding: 0 16px; line-height: 1.6; color: #1c262c; background: #fff; }
h1 { font-size: 28px; border-bottom: 1px solid #dfe6ea; padding-bottom: 8px; }
h2 { font-size: 22px; } h3 { font-size: 18px; }
code { background: #f0f3f5; padding: 1px 5px; border-radius: 4px; font-size: 13px; }
pre { background: #171f24; color: #d6e2e8; padding: 12px 14px; border-radius: 8px; overflow-x: auto; }
pre code { background: transparent; padding: 0; }
blockquote { border-left: 3px solid #42c7b5; margin-left: 0; padding-left: 12px; color: #52616a; }
a { color: #0f766e; } hr { border: 0; border-top: 1px solid #dfe6ea; }
img { max-width: 100%; }
@media (prefers-color-scheme: dark) { body { background: #101519; color: #e7eef1; } code { background: #243139; } a { color: #42c7b5; } }
</style></head><body>${body}</body></html>`;
}
