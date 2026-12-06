"""Build the Talos Crest Engineering Handbook PDF.

Usage:
    python3 build_handbook.py            # final output
    python3 build_handbook.py --draft    # draft output, skips missing parts

The pipeline is offline and deterministic:

1. Assemble book data from the content modules.
2. Render print HTML with inline SVG flowcharts.
3. Print to PDF with headless Chromium.
4. Read the PDF text to recover real page numbers for the table of contents.
5. Re-render and re-print once so the TOC points at the printed pages.
"""

from __future__ import annotations

import importlib
import os
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
HANDBOOK = HERE.parent
sys.path.insert(0, str(HERE))

import book as renderer  # noqa: E402
import flows as flow_data  # noqa: E402
import talos_content  # noqa: E402

DRAFT = "--draft" in sys.argv
OUTPUT_NAME = "Talos-Crest-Engineering-Handbook-draft.pdf" if DRAFT else "Talos-Crest-Engineering-Handbook.pdf"
HTML_NAME = "handbook-draft.html" if DRAFT else "handbook.html"


def load_chapters(module_name: str):
    try:
        module = importlib.import_module(module_name)
    except ImportError:
        return []
    return list(getattr(module, "CHAPTERS", []))


PRACTICE_MODULES = (
    "practices_a",
    "practices_b",
    "practices_quality",
    "practices_c",
    "practices_d",
)


def collect_practice_chapters():
    from practice_model import render_chapter

    chapters = []
    for module_name in PRACTICE_MODULES:
        for chapter in load_chapters(module_name):
            chapters.append(render_chapter(chapter) if "practices" in chapter else chapter)
    return chapters


def collect_appendix_parts():
    try:
        module = importlib.import_module("appendix_content")
    except ImportError:
        return []
    return list(getattr(module, "APPENDIX_PARTS", []))


def build_book_data():
    practice_chapters = collect_practice_chapters()
    parts = [
        dict(talos_content.PART, chapters=talos_content.CHAPTERS),
    ]
    if practice_chapters:
        parts.append(
            {
                "num": "II",
                "title": "Engineering Practice Library",
                "subtitle": (
                    "Repeatable procedures for requirements, design, reliability, security, "
                    "quality, testing, observability, delivery, operations, and evolution."
                ),
                "summary": (
                    "Each practice follows the same shape: purpose, use, inputs, steps, a "
                    "flowchart, a checklist, metrics, failure modes, a worked example, and "
                    "how it applies inside Talos Crest. Use it as a lookup library, not a "
                    "linear course."
                ),
                "chapters": practice_chapters,
            }
        )
    parts.extend(collect_appendix_parts())
    return {
        "title": "Talos Crest Engineering Handbook",
        "subtitle": (
            "A local-first field guide to building, testing, shipping, and operating "
            "software - with the product's real architecture and limits."
        ),
        "edition": "First edition - dense reference",
        "date": "December 2026",
        "parts": parts,
    }


def all_flows():
    from practice_model import build_flow

    flows = dict(flow_data.FLOWS)
    for module_name in PRACTICE_MODULES:
        for chapter in load_chapters(module_name):
            for item in chapter.get("practices", []):
                flows[item["id"]] = build_flow(item)
    for part in collect_appendix_parts():
        if isinstance(part, dict):
            extra = part.get("flows")
        else:
            extra = getattr(part, "flows", None)
        if extra:
            flows.update(extra)
    return flows


def render_html(book_data, page_map=None) -> tuple[str, list[dict]]:
    document, entries = renderer.build_book(book_data, all_flows(), page_map)
    return document, entries


def check_unique_anchors(entries: list[dict]) -> None:
    """Fail loudly when two chapters claim the same TOC anchor.

    Duplicate anchors silently collapse in the page map, so 7 of 226 headings
    lost their TOC page numbers when a practice chapter reused the Part I
    ``architecture`` id. Catch that at build time instead of shipping a TOC
    with missing numbers.
    """
    seen: dict[str, str] = {}
    duplicates: list[str] = []
    for entry in entries:
        if entry["level"] not in (1, 2):
            continue
        anchor = entry["anchor"]
        if anchor in seen:
            duplicates.append(f"{anchor} ({seen[anchor]} / {entry['title']})")
        else:
            seen[anchor] = entry["title"]
    if duplicates:
        raise SystemExit("duplicate handbook anchors: " + "; ".join(duplicates))


def write_html(document: str) -> Path:
    path = HERE / HTML_NAME
    path.write_text(document, encoding="utf-8")
    return path


def print_pdf(html_path: Path, pdf_path: Path) -> None:
    pdf_path.parent.mkdir(parents=True, exist_ok=True)
    command = [
        "chromium",
        "--headless",
        "--no-sandbox",
        "--disable-gpu",
        "--no-pdf-header-footer",
        "--virtual-time-budget=15000",
        f"--print-to-pdf={pdf_path}",
        html_path.as_uri(),
    ]
    result = subprocess.run(command, capture_output=True, text=True, timeout=300)
    if not pdf_path.exists():
        sys.stderr.write(result.stdout)
        sys.stderr.write(result.stderr)
        raise RuntimeError("Chromium did not produce a PDF")


def pdf_pages(pdf_path: Path) -> list[str]:
    result = subprocess.run(
        ["pdftotext", "-layout", str(pdf_path), "-"],
        capture_output=True,
        text=True,
        timeout=120,
    )
    return result.stdout.split("\f")


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


def compute_page_map(pdf_path: Path, entries: list[dict]) -> dict[str, int]:
    pages = pdf_pages(pdf_path)
    normalized = [normalize(page) for page in pages]
    # Do not match the front matter or TOC. Part pages contain "Part I" and
    # chapter lists; the TOC contains titles but no heading numbers.
    result: dict[str, int] = {}
    for entry in entries:
        if entry["level"] not in (1, 2):
            continue
        if entry["level"] == 1:
            needle = normalize(f"Chapter {entry['num']} {entry['title']}")
        else:
            needle = normalize(f"{entry['num']} {entry['title']}")
        for index, text in enumerate(normalized):
            if needle in text:
                result[entry["anchor"]] = index + 1
                break
    return result


def page_count(pdf_path: Path) -> int:
    try:
        output = subprocess.run(
            ["pdfinfo", str(pdf_path)], capture_output=True, text=True, timeout=60
        ).stdout
        match = re.search(r"^Pages:\s+(\d+)", output, re.MULTILINE)
        return int(match.group(1)) if match else 0
    except Exception:
        return 0


def main() -> int:
    book_data = build_book_data()
    document, entries = render_html(book_data)
    check_unique_anchors(entries)
    html_path = write_html(document)
    pdf_path = HANDBOOK / OUTPUT_NAME
    print_pdf(html_path, pdf_path)
    print(f"pass 1: {page_count(pdf_path)} pages")

    page_map = compute_page_map(pdf_path, entries)
    for attempt in range(2):
        document, entries = render_html(book_data, page_map)
        write_html(document)
        print_pdf(html_path, pdf_path)
        updated = compute_page_map(pdf_path, entries)
        if updated == page_map:
            break
        page_map = updated
        print(f"pass {attempt + 2}: refined TOC page numbers")

    total = page_count(pdf_path)
    mapped = len(page_map)
    wanted = sum(1 for entry in entries if entry["level"] in (1, 2))
    print(f"chapters: {len(entries)} entries")
    print(f"TOC page numbers: {mapped}/{wanted}")
    print(f"pages: {total}")
    print(f"pdf: {pdf_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
