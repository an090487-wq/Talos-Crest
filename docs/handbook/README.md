# Talos Crest Engineering Handbook

The handbook is generated offline from structured Python content. It has no
network dependencies and produces a print-ready A4 PDF with vector flowcharts
and a table of contents with real page numbers.

## Build

```sh
cd docs/handbook/build
python3 build_handbook.py --draft   # draft filename
python3 build_handbook.py           # final filename
```

Requirements on the build machine:

- `python3` (standard library only)
- `chromium` (headless printing)
- `pdfinfo` and `pdftotext` from Poppler

The build runs in three stages:

1. Assemble the book from the content modules.
2. Render HTML and print it with headless Chromium.
3. Read the printed PDF text, recover page numbers, and re-render the TOC.

## Layout

| File | Purpose |
|---|---|
| `build/build_handbook.py` | Orchestrates assembly, printing, and TOC page mapping. |
| `build/book.py` | Markup renderer, SVG flowchart layout, print stylesheet, book assembly. |
| `build/flows.py` | Hand-authored flowcharts for the product chapters. |
| `build/talos_content.py` | Part I: Talos Crest engineering chapters. |
| `build/practice_model.py` | Shared schema and renderer for practice entries. |
| `build/practices_a.py` | Part II: requirements, architecture, reliability. |
| `build/practices_b.py` | Part II: security, quality, testing. |
| `build/practices_c.py` | Part II: observability. |
| `build/practices_d.py` | Part II: delivery, operations, evolution. |
| `build/appendix_content.py` | Parts III and IV: reference manual, forms, glossary, quick references. |

## Markup dialect

Content modules use a small Markdown-like dialect rendered by `book.py`:

```text
## Section title
### Sub-section title
Paragraph with **bold**, *italic*, `code`, and [links](#anchor).
- bullet
1. numbered
| Header | Header |
|---|---|
| cell | cell |
> Callout text.
```lang
code
```
@@flow:flow-id|caption
@@pagebreak
```

Practice chapters are data, not markup. `practice_model.py` renders each entry
into the dialect and registers a generated procedure flowchart. A practice
entry must provide every field in the `practice(...)` signature.

## Editing rules

- Product claims must match the repository and installed components. State
  missing toolchains and platform limits honestly.
- Practice entries should be dense and concrete: no filler, no repeated
  boilerplate, and no invented metrics.
- Keep every flow diagram readable at A4 width. The flowchart layout wraps long
  labels automatically but cannot fix an overcomplicated graph.
- Build with `--draft` while iterating. Commit only the generator sources; the
  generated HTML and PDF are build artifacts.

## Output

The draft PDF is written to `docs/handbook/Talos-Crest-Engineering-Handbook-draft.pdf`
and the final PDF to `docs/handbook/Talos-Crest-Engineering-Handbook.pdf`.
