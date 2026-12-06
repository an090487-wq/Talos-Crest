"""Shared model and renderer for the engineering practice library.

Each practice is plain data. The renderer turns it into the handbook's markup
dialect and registers a generated procedure flowchart, so every practice is
illustrated without hand-drawing dozens of diagrams.
"""

from __future__ import annotations

import html
from typing import Any


def practice(
    *,
    id: str,
    title: str,
    deck: str,
    purpose: str,
    use: list[str],
    avoid: list[str],
    inputs: list[str],
    outputs: list[str],
    steps: list[tuple[str, str]],
    checklist: list[str],
    metrics: list[tuple[str, str, str]],
    failures: list[tuple[str, str, str]],
    example: str,
    talos: str,
    questions: list[str],
    flow_steps: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "id": id,
        "title": title,
        "deck": deck,
        "purpose": purpose,
        "use": use,
        "avoid": avoid,
        "inputs": inputs,
        "outputs": outputs,
        "steps": steps,
        "checklist": checklist,
        "metrics": metrics,
        "failures": failures,
        "example": example,
        "talos": talos,
        "questions": questions,
        "flow_steps": flow_steps,
    }


def _short(text: str, limit: int = 42) -> str:
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0]
    return cut + "…"


def build_flow(item: dict[str, Any]) -> dict[str, Any]:
    """Builds a readable procedure flow with a review gate and rework loop."""
    titles = item.get("flow_steps")
    if not titles:
        steps = item["steps"]
        if len(steps) <= 6:
            titles = [title for title, _ in steps]
        else:
            titles = [
                steps[0][0],
                steps[1][0],
                steps[2][0],
                steps[-3][0],
                steps[-2][0],
                steps[-1][0],
            ]
    nodes = [{"id": "start", "text": "Trigger", "kind": "start"}]
    for index, title in enumerate(titles, start=1):
        nodes.append({"id": f"s{index}", "text": _short(title), "kind": "process"})
    nodes.append({"id": "gate", "text": "Evidence sufficient?", "kind": "decision"})
    nodes.append({"id": "end", "text": "Decision recorded", "kind": "end"})

    edges: list[tuple[str, str, str]] = [("start", "s1", "")]
    for index in range(1, len(titles)):
        edges.append((f"s{index}", f"s{index + 1}", ""))
    edges.append((f"s{len(titles)}", "gate", ""))
    edges.append(("gate", "end", "yes"))
    if len(titles) >= 2:
        edges.append(("gate", "s2", "no — rework"))
    else:
        edges.append(("gate", "s1", "no — rework"))
    return {
        "title": f"Procedure flow: {item['title']}",
        "nodes": nodes,
        "edges": edges,
    }


def _table(headers: list[str], rows: list[list[str]]) -> str:
    lines = ["| " + " | ".join(headers) + " |"]
    lines.append("|" + "|".join(["---"] * len(headers)) + "|")
    for row in rows:
        lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)


def render_practice(item: dict[str, Any]) -> str:
    out: list[str] = []
    out.append(f"## {item['title']}")
    out.append(f"*{item['deck']}*")
    out.append(f"**Purpose.** {item['purpose']}")

    out.append("**Use this practice when**")
    out.extend(f"- {entry}" for entry in item["use"])
    out.append("**Scale it down or skip it when**")
    out.extend(f"- {entry}" for entry in item["avoid"])

    out.append(
        _table(
            ["Inputs", "Outputs"],
            [
                [
                    "<br>".join(f"• {html.escape(value)}" for value in item["inputs"]),
                    "<br>".join(f"• {html.escape(value)}" for value in item["outputs"]),
                ]
            ],
        )
    )

    out.append("**Procedure**")
    for index, (title, body) in enumerate(item["steps"], start=1):
        out.append(f"{index}. **{title}.** {body}")

    out.append(f"@@flow:{item['id']}")

    out.append("**Checklist**")
    out.extend(f"- ☐ {entry}" for entry in item["checklist"])

    out.append("**Metrics that show this is working**")
    out.append(
        _table(
            ["Metric", "Healthy target", "What it reveals"],
            [[name, target, signal] for name, target, signal in item["metrics"]],
        )
    )

    out.append("**Failure modes and countermeasures**")
    out.append(
        _table(
            ["Failure mode", "Typical cause", "Countermeasure"],
            [[mode, cause, counter] for mode, cause, counter in item["failures"]],
        )
    )

    out.append("**Worked example**")
    out.append(item["example"])

    out.append(f"> **Talos Crest note.** {item['talos']}")

    out.append("**Review questions**")
    for index, question in enumerate(item["questions"], start=1):
        out.append(f"{index}. {question}")

    return "\n\n".join(out)


def render_chapter(chapter: dict[str, Any]) -> dict[str, Any]:
    markup: list[str] = []
    for item in chapter["practices"]:
        markup.append(render_practice(item))
    return {
        "id": chapter["id"],
        "title": chapter["title"],
        "deck": chapter["deck"],
        "markup": "\n\n".join(markup),
    }


def all_flows(chapters: list[dict[str, Any]]) -> dict[str, Any]:
    flows: dict[str, Any] = {}
    for chapter in chapters:
        for item in chapter["practices"]:
            flows[item["id"]] = build_flow(item)
    return flows
