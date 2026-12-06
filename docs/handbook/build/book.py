"""Render a long-form handbook to print-ready HTML.

No third-party dependencies. Content uses a small Markdown-like dialect:

    ## Section title
    ### Sub-section title
    Paragraph text with **bold**, *italic*, `code`, and [links](#anchor).
    - bullet
    1. numbered
    | Metric | Target |
    |---|---|
    | value | value |
    > Callout text.
    ```lang
    code
    ```
    @@flow:flow-id
    @@pagebreak

Flowcharts are generated as inline SVG from ``FLOWS`` so they stay sharp in
print and require no network or JavaScript at render time.
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass, field
from typing import Any, Iterable

# ---------------------------------------------------------------------------
# Global counters reset for every build
# ---------------------------------------------------------------------------

_figure_counter = 0


def _reset_counters() -> None:
    global _figure_counter
    _figure_counter = 0


# ---------------------------------------------------------------------------
# Flowcharts
# ---------------------------------------------------------------------------

NODE_STYLES = {
    "start": {"fill": "#0f5f56", "stroke": "#0b4a43", "ink": "#ffffff", "w": 168, "h": 46},
    "end": {"fill": "#0f5f56", "stroke": "#0b4a43", "ink": "#ffffff", "w": 168, "h": 46},
    "process": {"fill": "#fbf7ee", "stroke": "#4a5a60", "ink": "#17242a", "w": 260, "h": 58},
    "decision": {"fill": "#fff2d8", "stroke": "#9a6a1e", "ink": "#3b2a0c", "w": 220, "h": 84},
    "io": {"fill": "#e8f2ef", "stroke": "#35685f", "ink": "#14332d", "w": 240, "h": 54},
    "note": {"fill": "#eef1f4", "stroke": "#6a7980", "ink": "#243238", "w": 240, "h": 50},
}


def _wrap_words(text: str, limit: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if len(candidate) <= limit or not current:
            current = candidate
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    # Hard-break pathologically long tokens.
    result: list[str] = []
    for line in lines:
        while len(line) > limit:
            result.append(line[:limit])
            line = line[limit:]
        result.append(line)
    return result


def _node_label_lines(node: dict[str, Any]) -> list[str]:
    kind = node.get("kind", "process")
    width = NODE_STYLES.get(kind, NODE_STYLES["process"])["w"]
    # Roughly 7.2px per character at the print font size.
    return _wrap_words(node.get("text", ""), max(10, int((width - 26) / 7.0)))


def _node_label_height(lines: list[str]) -> int:
    return len(lines) * 17


def _layer_nodes(nodes: list[dict[str, Any]], edges: list[tuple[str, str, str]]) -> list[list[str]]:
    """Longest-path layering with cycle-safe topological ordering."""
    ids = [node["id"] for node in nodes]
    index = {node_id: position for position, node_id in enumerate(ids)}
    successors: dict[str, list[str]] = {node_id: [] for node_id in ids}
    indegree: dict[str, int] = {node_id: 0 for node_id in ids}
    for source, target, _label in edges:
        if source not in successors or target not in successors or source == target:
            continue
        successors[source].append(target)
        indegree[target] += 1

    queue = [node_id for node_id in ids if indegree[node_id] == 0]
    order: list[str] = []
    while queue:
        node_id = queue.pop(0)
        order.append(node_id)
        for target in successors[node_id]:
            indegree[target] -= 1
            if indegree[target] == 0:
                queue.append(target)
    # Any nodes left are part of a cycle (or depend on one). Append them so
    # every node still gets a position.
    for node_id in ids:
        if node_id not in order:
            order.append(node_id)

    layer = {node_id: 0 for node_id in ids}
    for node_id in order:
        for target in successors[node_id]:
            layer[target] = max(layer[target], layer[node_id] + 1)

    groups: dict[int, list[str]] = {}
    for node_id in ids:
        groups.setdefault(layer[node_id], []).append(node_id)
    return [groups[key] for key in sorted(groups)]


def flowchart_svg(flow: dict[str, Any]) -> str:
    """Builds a clean layered flowchart as inline SVG."""
    nodes = flow.get("nodes", [])
    if not nodes:
        return ""
    edges = [tuple(edge) for edge in flow.get("edges", [])]
    by_id = {node["id"]: node for node in nodes}
    layers = _layer_nodes(nodes, edges)

    h_gap = 44
    v_gap = 56
    margin = 24
    widths: list[int] = []
    for group in layers:
        total = sum(NODE_STYLES.get(by_id[node_id].get("kind", "process"), NODE_STYLES["process"])["w"] for node_id in group)
        widths.append(total + h_gap * (len(group) - 1))
    canvas_w = max(760, max(widths, default=0) + margin * 2)

    positions: dict[str, tuple[float, float, float, float]] = {}
    y = margin
    for group in layers:
        group_width = sum(
            NODE_STYLES.get(by_id[node_id].get("kind", "process"), NODE_STYLES["process"])["w"]
            for node_id in group
        ) + h_gap * (len(group) - 1)
        x = (canvas_w - group_width) / 2
        layer_height = 0
        for node_id in group:
            node = by_id[node_id]
            style = NODE_STYLES.get(node.get("kind", "process"), NODE_STYLES["process"])
            width = style["w"]
            lines = _node_label_lines(node)
            height = max(style["h"], _node_label_height(lines) + 26)
            positions[node_id] = (x, y, width, height)
            x += width + h_gap
            layer_height = max(layer_height, height)
        y += layer_height + v_gap
    canvas_h = y - v_gap + margin

    parts: list[str] = []
    parts.append(
        f'<svg class="flow" viewBox="0 0 {canvas_w:.0f} {canvas_h:.0f}" '
        'role="img" xmlns="http://www.w3.org/2000/svg">'
    )
    parts.append(
        '<defs><marker id="arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" '
        'orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L9,3 z" fill="#42555c"/>'
        "</marker></defs>"
    )

    def center_bottom(node_id: str) -> tuple[float, float]:
        x, y, w, h = positions[node_id]
        return x + w / 2, y + h

    def center_top(node_id: str) -> tuple[float, float]:
        x, y, w, _h = positions[node_id]
        return x + w / 2, y

    # Edges first, so nodes paint over their endpoints.
    for source, target, label in edges:
        if source not in positions or target not in positions:
            continue
        sx, sy = center_bottom(source)
        tx, ty = center_top(target)
        source_layer = next(i for i, group in enumerate(layers) if source in group)
        target_layer = next(i for i, group in enumerate(layers) if target in group)
        if target_layer <= source_layer:
            # Back edge: route around the side channel.
            x, y, w, h = positions[source]
            channel = min(canvas_w - 12, x + w + 26)
            path = (
                f"M {x + w:.0f} {y + h / 2:.0f} "
                f"L {channel:.0f} {y + h / 2:.0f} "
                f"L {channel:.0f} {ty + 18:.0f} "
                f"L {tx + 10:.0f} {ty + 18:.0f} "
                f"L {tx + 10:.0f} {ty:.0f}"
            )
            label_x, label_y = channel + 4, (y + ty) / 2
        else:
            if abs(sx - tx) < 2:
                path = f"M {sx:.0f} {sy:.0f} L {tx:.0f} {ty:.0f}"
            else:
                bend = max(30, (ty - sy) / 2)
                path = (
                    f"M {sx:.0f} {sy:.0f} "
                    f"C {sx:.0f} {sy + bend:.0f} {tx:.0f} {ty - bend:.0f} {tx:.0f} {ty:.0f}"
                )
            label_x, label_y = (sx + tx) / 2, (sy + ty) / 2
        parts.append(
            f'<path d="{path}" fill="none" stroke="#42555c" stroke-width="1.3" '
            'marker-end="url(#arrow)"/>'
        )
        if label:
            text_width = len(label) * 6.6 + 10
            parts.append(
                f'<rect x="{label_x - text_width / 2:.0f}" y="{label_y - 10:.0f}" '
                f'width="{text_width:.0f}" height="16" rx="3" fill="#ffffff" '
                'stroke="#c7d0d4" stroke-width="0.7"/>'
            )
            parts.append(
                f'<text x="{label_x:.0f}" y="{label_y + 2:.0f}" text-anchor="middle" '
                'font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="10.5" '
                f'fill="#33454d">{html.escape(label)}</text>'
            )

    for node in nodes:
        node_id = node["id"]
        if node_id not in positions:
            continue
        x, y, w, h = positions[node_id]
        kind = node.get("kind", "process")
        style = NODE_STYLES.get(kind, NODE_STYLES["process"])
        if kind == "decision":
            points = (
                f"{x + w / 2:.1f},{y:.1f} {x + w:.1f},{y + h / 2:.1f} "
                f"{x + w / 2:.1f},{y + h:.1f} {x:.1f},{y + h / 2:.1f}"
            )
            parts.append(
                f'<polygon points="{points}" fill="{style["fill"]}" '
                f'stroke="{style["stroke"]}" stroke-width="1.3"/>'
            )
        elif kind == "io":
            skew = 16
            points = (
                f"{x + skew:.1f},{y:.1f} {x + w:.1f},{y:.1f} "
                f"{x + w - skew:.1f},{y + h:.1f} {x:.1f},{y + h:.1f}"
            )
            parts.append(
                f'<polygon points="{points}" fill="{style["fill"]}" '
                f'stroke="{style["stroke"]}" stroke-width="1.3"/>'
            )
        else:
            radius = 22 if kind in ("start", "end") else 9
            parts.append(
                f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" '
                f'rx="{radius}" fill="{style["fill"]}" stroke="{style["stroke"]}" '
                'stroke-width="1.3"/>'
            )

        lines = _node_label_lines(node)
        total = len(lines) * 17
        start_y = y + (h - total) / 2 + 13
        for offset, line in enumerate(lines):
            parts.append(
                f'<text x="{x + w / 2:.1f}" y="{start_y + offset * 17:.1f}" '
                'text-anchor="middle" font-family="DejaVu Sans, Liberation Sans, sans-serif" '
                f'font-size="12.2" fill="{style["ink"]}">{html.escape(line)}</text>'
            )

    parts.append("</svg>")
    return "".join(parts)


def render_flow(flow_id: str, flows: dict[str, Any], caption: str | None = None) -> str:
    global _figure_counter
    flow = flows.get(flow_id)
    if not flow:
        return f'<p class="build-warning">Missing flow: {html.escape(flow_id)}</p>'
    _figure_counter += 1
    title = caption or flow.get("title") or flow_id
    return (
        f'<figure class="flow-figure" id="fig-{_figure_counter}">'
        f'<div class="flow-frame">{flowchart_svg(flow)}</div>'
        f'<figcaption><span class="fig-number">Figure {_figure_counter}.</span> '
        f"{_inline(title)}</figcaption></figure>"
    )


# ---------------------------------------------------------------------------
# Inline markup and block rendering
# ---------------------------------------------------------------------------

def _inline(text: str) -> str:
    escaped = html.escape(text, quote=False)
    escaped = re.sub(r"`([^`]+)`", r"<code>\1</code>", escaped)
    escaped = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", escaped)
    escaped = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", escaped)
    escaped = re.sub(r"\[([^\]]+)\]\(#([A-Za-z0-9_-]+)\)", r'<a href="#\2">\1</a>', escaped)
    return escaped


def _parse_table(lines: list[str]) -> tuple[list[str], list[str], list[list[str]]]:
    rows = []
    for line in lines:
        stripped = line.strip().strip("|")
        rows.append([cell.strip() for cell in stripped.split("|")])
    if len(rows) >= 2 and all(re.fullmatch(r":?-{2,}:?", cell) for cell in rows[1]):
        header = rows[0]
        body = rows[2:]
    else:
        header = rows[0]
        body = rows[1:]
    return header, [], body


def _render_table(lines: list[str]) -> str:
    header, _, body = _parse_table(lines)
    aligns = []
    for cell in header:
        pass
    # Alignment is read from the separator row when present.
    separator = None
    if len(lines) >= 2:
        candidate = [cell.strip() for cell in lines[1].strip().strip("|").split("|")]
        if all(re.fullmatch(r":?-{2,}:?", cell) for cell in candidate):
            separator = candidate
    pieces = ['<table class="ref-table">']
    pieces.append("<thead><tr>")
    for index, cell in enumerate(header):
        align = ""
        if separator and index < len(separator):
            spec = separator[index]
            if spec.startswith(":") and spec.endswith(":"):
                align = ' class="center"'
            elif spec.endswith(":"):
                align = ' class="right"'
        pieces.append(f"<th{align}>{_inline(cell)}</th>")
    pieces.append("</tr></thead><tbody>")
    for row in body:
        pieces.append("<tr>")
        for index, cell in enumerate(row):
            align = ""
            if separator and index < len(separator):
                spec = separator[index]
                if spec.startswith(":") and spec.endswith(":"):
                    align = ' class="center"'
                elif spec.endswith(":"):
                    align = ' class="right"'
            pieces.append(f"<td{align}>{_inline(cell)}</td>")
        pieces.append("</tr>")
    pieces.append("</tbody></table>")
    return "".join(pieces)


@dataclass
class RenderContext:
    flows: dict[str, Any]
    entries: list[dict[str, Any]] = field(default_factory=list)
    chapter_number: int = 0
    chapter_id: str = ""
    section_number: int = 0
    sub_number: int = 0

    def heading_two(self, title: str) -> str:
        self.section_number += 1
        self.sub_number = 0
        anchor = f"{self.chapter_id}-s{self.section_number}"
        number = f"{self.chapter_number}.{self.section_number}"
        self.entries.append(
            {"level": 2, "num": number, "title": title, "anchor": anchor, "page": None}
        )
        return f'<h2 id="{anchor}"><span class="heading-num">{number}</span> {_inline(title)}</h2>'

    def heading_three(self, title: str) -> str:
        self.sub_number += 1
        anchor = f"{self.chapter_id}-s{self.section_number}-{self.sub_number}"
        number = f"{self.chapter_number}.{self.section_number}.{self.sub_number}"
        return f'<h3 id="{anchor}"><span class="heading-num">{number}</span> {_inline(title)}</h3>'


def render_markup(markup: str, context: RenderContext, flows: dict[str, Any]) -> str:
    lines = markup.split("\n")
    output: list[str] = []
    index = 0
    paragraph: list[str] = []

    def flush_paragraph() -> None:
        nonlocal paragraph
        if paragraph:
            output.append(f"<p>{_inline(' '.join(part.strip() for part in paragraph))}</p>")
            paragraph = []

    while index < len(lines):
        raw = lines[index]
        line = raw.rstrip()
        stripped = line.strip()

        if stripped.startswith("```"):
            flush_paragraph()
            language = stripped[3:].strip()
            index += 1
            code_lines: list[str] = []
            while index < len(lines) and not lines[index].strip().startswith("```"):
                code_lines.append(lines[index])
                index += 1
            index += 1
            language_class = f' class="language-{html.escape(language)}"' if language else ""
            output.append(
                f'<pre class="code-block"><code{language_class}>'
                f"{html.escape(chr(10).join(code_lines))}</code></pre>"
            )
            continue

        if not stripped:
            flush_paragraph()
            index += 1
            continue

        if stripped.startswith("## "):
            flush_paragraph()
            output.append(context.heading_two(stripped[3:].strip()))
            index += 1
            continue

        if stripped.startswith("### "):
            flush_paragraph()
            output.append(context.heading_three(stripped[4:].strip()))
            index += 1
            continue

        if stripped.startswith("@@flow:"):
            flush_paragraph()
            spec = stripped[len("@@flow:"):].strip()
            flow_id, _, caption = spec.partition("|")
            output.append(render_flow(flow_id.strip(), flows, caption.strip() or None))
            index += 1
            continue

        if stripped == "@@pagebreak":
            flush_paragraph()
            output.append('<div class="page-break"></div>')
            index += 1
            continue

        if stripped.startswith("|"):
            flush_paragraph()
            table_lines: list[str] = []
            while index < len(lines) and lines[index].strip().startswith("|"):
                table_lines.append(lines[index])
                index += 1
            output.append(_render_table(table_lines))
            continue

        if stripped.startswith("> "):
            flush_paragraph()
            callout: list[str] = []
            while index < len(lines) and lines[index].strip().startswith(">"):
                callout.append(lines[index].strip()[1:].strip())
                index += 1
            output.append(f'<aside class="callout">{_inline(" ".join(callout))}</aside>')
            continue

        bullet = re.match(r"^[-*]\s+(.*)$", stripped)
        if bullet:
            flush_paragraph()
            items: list[str] = []
            while index < len(lines):
                candidate = re.match(r"^[-*]\s+(.*)$", lines[index].strip())
                if not candidate:
                    break
                items.append(f"<li>{_inline(candidate.group(1))}</li>")
                index += 1
            output.append(f"<ul>{''.join(items)}</ul>")
            continue

        numbered = re.match(r"^\d+\.\s+(.*)$", stripped)
        if numbered:
            flush_paragraph()
            items = []
            while index < len(lines):
                candidate = re.match(r"^\d+\.\s+(.*)$", lines[index].strip())
                if not candidate:
                    break
                items.append(f"<li>{_inline(candidate.group(1))}</li>")
                index += 1
            output.append(f"<ol>{''.join(items)}</ol>")
            continue

        paragraph.append(line)
        index += 1

    flush_paragraph()
    return "\n".join(output)


# ---------------------------------------------------------------------------
# Book assembly
# ---------------------------------------------------------------------------

def _cover(book: dict[str, Any]) -> str:
    return f"""
<section class="cover">
  <div class="cover-mark">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <polygon points="60,8 108,34 108,86 60,112 12,86 12,34" fill="none" stroke="#c89b5a" stroke-width="3"/>
      <polygon points="60,22 94,40 94,80 60,98 26,80 26,40" fill="none" stroke="#c89b5a" stroke-width="1.2"/>
      <path d="M42 46 L60 36 L78 46 L78 66 L60 76 L42 66 Z" fill="#c89b5a"/>
      <text x="60" y="64" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="15" font-weight="700" fill="#101519">TC</text>
    </svg>
  </div>
  <p class="cover-kicker">Talos Crest Technical Library</p>
  <h1 class="cover-title">{_inline(book["title"])}</h1>
  <p class="cover-subtitle">{_inline(book["subtitle"])}</p>
  <div class="cover-rule"></div>
  <p class="cover-edition">{_inline(book.get("edition", ""))}</p>
  <p class="cover-meta">Offline reference · Generated from the Talos Crest repository · {_inline(book.get("date", ""))}</p>
</section>
"""


def _front_matter(book: dict[str, Any]) -> str:
    return f"""
<section class="chapter front-matter" id="how-to-use">
  <h1><span class="heading-num">0</span> How to Use This Handbook</h1>
  <p>This handbook is a working reference, not a novel. It is designed to be opened at the page you need, read for five minutes, and put back down with a concrete next action. It combines two kinds of material:</p>
  <ul>
    <li><strong>Talos Crest engineering.</strong> How the editor, language intelligence, workspace, source control, Canvas, Calc, Chronicle, extensions, and release pipeline actually work, including the limits Talos states honestly.</li>
    <li><strong>General software-engineering practice.</strong> A library of repeatable procedures for requirements, design, testing, performance, security, delivery, operations, and maintenance, each with a flowchart, checklist, metrics, and failure modes.</li>
  </ul>
  <p>Every practice follows the same shape: purpose, when to use it, inputs, procedure, flowchart, checklist, metrics, common failure modes, and how it applies inside Talos Crest. That consistency is deliberate. It turns the book into a lookup table for real work.</p>
  <h2 id="how-to-use-conventions">Conventions</h2>
  <table class="ref-table"><thead><tr><th>Element</th><th>Meaning</th></tr></thead><tbody>
    <tr><td><strong>Bold lead-in</strong></td><td>A field you can scan for: Purpose, Use when, Inputs, Outputs.</td></tr>
    <tr><td>Flowchart</td><td>A decision path, not a mandatory bureaucracy. Skip steps that cannot change the outcome.</td></tr>
    <tr><td>Checklist</td><td>The minimum evidence that the practice was actually performed.</td></tr>
    <tr><td>Metrics</td><td>Signals that tell you whether the practice is helping.</td></tr>
    <tr><td>Failure modes</td><td>The predictable ways the practice degrades into theatre.</td></tr>
    <tr><td>Talos Crest note</td><td>How the practice maps onto this repository and its offline-first constraints.</td></tr>
  </tbody></table>
  <h2 id="how-to-use-honesty">The honesty rule</h2>
  <p>Talos Crest only claims a capability when an installed component provides it. The same rule applies to this handbook: a procedure is included because it is usable, not because it sounds impressive. Where a capability depends on a toolchain that may not be installed, the text says so.</p>
  <aside class="callout"><strong>Reading paths.</strong> For product work, read Part I in order. For day-to-day engineering, use Part II as a lookup library. For templates, command references, pattern catalogs, and metrics, use Part III. For checklists, the glossary, review questions, and quick references, use Part IV.</aside>
</section>
"""


def _toc(entries: list[dict[str, Any]], page_map: dict[str, int] | None) -> str:
    rows: list[str] = []
    for entry in entries:
        if entry["level"] not in (1, 2):
            continue
        key = entry["anchor"]
        page = None
        if page_map:
            page = page_map.get(key)
        page_text = str(page) if page else ""
        level_class = "toc-level-1" if entry["level"] == 1 else "toc-level-2"
        rows.append(
            f'<div class="toc-row {level_class}">'
            f'<span class="toc-title"><a href="#{key}">{_inline(entry["title"])}</a></span>'
            f'<span class="toc-dots"></span>'
            f'<span class="toc-page" data-key="{key}">{page_text}</span>'
            "</div>"
        )
    return (
        '<section class="toc" id="contents">'
        '<h1 class="toc-heading">Table of Contents</h1>'
        + "".join(rows)
        + "</section>"
    )


def build_book(
    book: dict[str, Any],
    flows: dict[str, Any],
    page_map: dict[str, int] | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """Returns (html, entries). Deterministic for a given book and page map."""
    _reset_counters()
    entries: list[dict[str, Any]] = []
    body: list[str] = []
    chapter_number = 0

    for part in book["parts"]:
        body.append(
            f"""
<section class="part" id="part-{part['num'].lower()}">
  <div class="part-inner">
    <p class="part-label">Part {part['num']}</p>
    <h1 class="part-title">{_inline(part['title'])}</h1>
    <p class="part-subtitle">{_inline(part.get('subtitle', ''))}</p>
    <div class="part-rule"></div>
    <p class="part-summary">{_inline(part.get('summary', ''))}</p>
    <ol class="part-toc">
      {''.join(f"<li>{_inline(chapter['title'])}</li>" for chapter in part['chapters'])}
    </ol>
  </div>
</section>
"""
        )
        for chapter in part["chapters"]:
            chapter_number += 1
            chapter_id = chapter["id"]
            entries.append(
                {
                    "level": 1,
                    "num": str(chapter_number),
                    "title": chapter["title"],
                    "anchor": chapter_id,
                    "page": None,
                }
            )
            context = RenderContext(
                flows=flows,
                chapter_number=chapter_number,
                chapter_id=chapter_id,
            )
            content = render_markup(chapter["markup"], context, flows)
            entries.extend(context.entries)
            body.append(
                f"""
<section class="chapter" id="{chapter_id}">
  <div class="chapter-head">
    <p class="chapter-label">Chapter {chapter_number}</p>
    <h1>{_inline(chapter['title'])}</h1>
    <p class="chapter-deck">{_inline(chapter.get('deck', ''))}</p>
  </div>
  {content}
</section>
"""
            )

    styles = _styles()
    document = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(book['title'])}</title>
<style>{styles}</style>
</head>
<body>
{_cover(book)}
{_front_matter(book)}
{_toc(entries, page_map)}
{''.join(body)}
<section class="chapter colophon" id="colophon">
  <h1>Colophon</h1>
  <p>This handbook was generated from the Talos Crest repository using a deterministic offline pipeline: Python renders structured content and inline SVG flowcharts to HTML, and headless Chromium prints the result to PDF. No content is fetched at render time.</p>
  <p>The handbook deliberately separates product fact from engineering guidance. Product statements reflect the code in this repository at the time of generation; procedures are general practice adapted to Talos Crest's local-first, offline constraints.</p>
  <p><strong>Edition.</strong> {_inline(book.get('edition', ''))}<br>
  <strong>Generated.</strong> {_inline(book.get('date', ''))}<br>
  <strong>Source.</strong> docs/handbook/build</p>
</section>
</body>
</html>
"""
    return document, entries


# ---------------------------------------------------------------------------
# Print stylesheet
# ---------------------------------------------------------------------------

def _styles() -> str:
    return r"""
:root {
  --ink: #17242a;
  --muted: #55666e;
  --rule: #c9d2d6;
  --soft: #f3f6f7;
  --panel: #fbfaf6;
  --accent: #0f5f56;
  --accent-2: #9a6a1e;
  --danger: #8a3b2e;
  --mono: "DejaVu Sans Mono", "Liberation Mono", monospace;
  --sans: "DejaVu Sans", "Liberation Sans", sans-serif;
  --serif: "DejaVu Serif", "Liberation Serif", serif;
}
@page {
  size: A4;
  margin: 19mm 17mm 18mm 17mm;
  @top-left { content: "Talos Crest Engineering Handbook"; font: 8pt var(--sans); color: #6b7a81; }
  @top-right { content: string(part); font: 8pt var(--sans); color: #6b7a81; }
  @bottom-center { content: counter(page) " / " counter(pages); font: 8.5pt var(--sans); color: #6b7a81; }
  @bottom-right { content: string(chapter); font: 8pt var(--sans); color: #98a4aa; }
}
@page cover { margin: 0; @top-left { content: none; } @top-right { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } }
@page part { @top-left { content: none; } @top-right { content: none; } @bottom-right { content: none; } }
@page toc { @bottom-right { content: none; } }
* { box-sizing: border-box; }
html { font-size: 10pt; }
body {
  margin: 0;
  color: var(--ink);
  font: 10pt/1.42 var(--serif);
  hyphens: auto;
  text-rendering: optimizeLegibility;
}
p { margin: 0 0 5.5pt; text-align: justify; }
ul, ol { margin: 2pt 0 7pt 0; padding-left: 15pt; }
li { margin: 1.6pt 0; text-align: justify; }
strong { color: #102026; }
code { font: 8.6pt var(--mono); background: #eef2f3; padding: 0 2.4pt; border-radius: 2pt; }
a { color: var(--accent); text-decoration: none; }

.cover { page: cover; height: 297mm; width: 210mm; background: #101519; color: #f2f0e8; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; padding: 0 26mm; break-after: page; }
.cover-mark svg { width: 42mm; height: 42mm; }
.cover-kicker { margin: 10mm 0 4mm; font: 8.5pt var(--sans); letter-spacing: .22em; text-transform: uppercase; color: #c89b5a; }
.cover-title { margin: 0; font: 700 30pt/1.12 var(--sans); letter-spacing: -.01em; color: #f6f3ea; border: none; padding: 0; }
.cover-subtitle { margin: 6mm 0 0; font: 12pt/1.45 var(--serif); color: #c7cbc6; max-width: 130mm; }
.cover-rule { width: 46mm; height: 1.2pt; background: #c89b5a; margin: 12mm 0; }
.cover-edition { font: 9pt var(--sans); letter-spacing: .12em; text-transform: uppercase; color: #c89b5a; margin: 0 0 3mm; }
.cover-meta { font: 8pt var(--sans); color: #8f9a9a; margin: 0; }

.part { page: part; break-before: page; height: 259mm; display: flex; align-items: center; justify-content: center; background: linear-gradient(160deg, #0f171b 0%, #142026 60%, #1d2a2c 100%); color: #f2f0e8; margin: -19mm -17mm -18mm; padding: 0 26mm; }
.part-inner { max-width: 132mm; }
.part-label { font: 8.5pt var(--sans); letter-spacing: .3em; text-transform: uppercase; color: #c89b5a; margin: 0 0 5mm; }
.part-title { font: 700 27pt/1.15 var(--sans); color: #f6f3ea; margin: 0; border: none; padding: 0; string-set: part content(); }
.part-subtitle { font: 11.5pt/1.45 var(--serif); color: #c3cac5; margin: 4mm 0 0; }
.part-rule { width: 40mm; height: 1pt; background: #c89b5a; margin: 8mm 0; }
.part-summary { font: 9.6pt/1.5 var(--serif); color: #bcc4c0; text-align: left; margin-bottom: 6mm; }
.part-toc { list-style: none; padding: 0; margin: 0; font: 9pt/1.6 var(--sans); color: #d9ddd6; }
.part-toc li { border-top: .4pt solid rgba(200,155,90,.28); padding: 2.2mm 0; }

.chapter { break-before: page; }
.chapter-head { border-bottom: 1.4pt solid var(--ink); padding-bottom: 4mm; margin-bottom: 6mm; }
.chapter-label { font: 8pt var(--sans); letter-spacing: .2em; text-transform: uppercase; color: var(--accent); margin: 0 0 2.4mm; }
.chapter h1, .front-matter h1, .colophon h1, .toc-heading { font: 700 21pt/1.18 var(--sans); letter-spacing: -.01em; margin: 0; color: #102026; string-set: chapter content(); }
.chapter-deck { margin: 4mm 0 0; font: 10.5pt/1.5 var(--serif); color: var(--muted); text-align: left; }
h2 { font: 700 13.2pt/1.24 var(--sans); margin: 7mm 0 2.6mm; color: #143138; break-after: avoid; }
h3 { font: 700 10.8pt/1.28 var(--sans); margin: 5mm 0 1.8mm; color: #21393f; break-after: avoid; }
.heading-num { color: var(--accent); font-variant-numeric: tabular-nums; margin-right: 3pt; }
h2 + p, h3 + p { margin-top: 0; }
.callout { margin: 4mm 0; padding: 3mm 4mm; background: var(--soft); border-left: 2.4pt solid var(--accent); font-size: 9.3pt; line-height: 1.45; text-align: left; break-inside: avoid; }
.callout strong { color: var(--accent); }
.code-block { margin: 3.5mm 0; padding: 3mm 3.4mm; background: #f4f6f5; border: .5pt solid var(--rule); border-left: 2pt solid #7b8b90; border-radius: 2pt; font: 8.2pt/1.38 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; break-inside: avoid; }
.ref-table { width: 100%; border-collapse: collapse; margin: 3.5mm 0 5mm; font: 8.6pt/1.35 var(--sans); break-inside: auto; }
.ref-table th { background: #e7ecec; color: #173038; text-align: left; font-weight: 700; padding: 2mm 2.2mm; border-bottom: .9pt solid #9fb0b4; }
.ref-table td { padding: 1.8mm 2.2mm; border-bottom: .4pt solid #d8dfe1; vertical-align: top; }
.ref-table tbody tr:nth-child(even) td { background: #fafbfa; }
.ref-table .right { text-align: right; }
.ref-table .center { text-align: center; }
.flow-figure { margin: 5mm 0 6mm; break-inside: avoid; }
.flow-frame { border: .6pt solid var(--rule); border-radius: 3pt; background: #fdfcf8; padding: 3mm; }
.flow { width: 100%; height: auto; display: block; }
figcaption { margin-top: 2mm; font: 8.4pt/1.35 var(--sans); color: var(--muted); text-align: left; }
.fig-number { color: var(--accent); font-weight: 700; }
.page-break { break-before: page; height: 0; }
.build-warning { color: var(--danger); font-family: var(--mono); }

.toc { page: toc; break-before: page; }
.toc-heading { font: 700 21pt/1.2 var(--sans); margin: 0 0 7mm; border-bottom: 1.4pt solid var(--ink); padding-bottom: 3mm; }
.toc-row { display: flex; align-items: baseline; gap: 2mm; font: 8.7pt/1.55 var(--sans); }
.toc-level-1 { margin-top: 2.6mm; font-weight: 700; font-size: 9.3pt; border-top: .4pt solid #dfe5e6; padding-top: 1.6mm; }
.toc-level-1:first-of-type { border-top: none; margin-top: 0; }
.toc-level-2 { padding-left: 7mm; color: #34474e; }
.toc-title { max-width: 148mm; }
.toc-dots { flex: 1; border-bottom: .5pt dotted #b7c2c6; transform: translateY(-2pt); min-width: 8mm; }
.toc-page { font-variant-numeric: tabular-nums; color: #34474e; min-width: 8mm; text-align: right; }
.front-matter { break-before: page; }
.front-matter h1 { margin-bottom: 5mm; }
.colophon { break-before: page; }
.colophon h1 { margin-bottom: 5mm; border-bottom: 1.4pt solid var(--ink); padding-bottom: 3mm; }

@page :first { @top-left { content: none; } @top-right { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } }
"""
