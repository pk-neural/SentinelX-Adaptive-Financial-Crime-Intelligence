from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from backend.config import DOCS_DIR

DOC_SPECS = {
    "tech-note": {
        "file": "TECH_NOTE.md",
        "title": "Technical Note",
        "summary": "Artifact audit, ML pipeline status, graph verification, architecture decisions and measured results.",
    },
    "architecture": {
        "file": "ARCHITECTURE.md",
        "title": "Architecture",
        "summary": "System boundaries, data flow, storage schema, API map, security posture and deployment topology.",
    },
    "api": {
        "file": "API.md",
        "title": "API Reference",
        "summary": "Request and response contracts for every SentinelX endpoint, with curl examples.",
    },
    "limitations": {
        "file": "LIMITATIONS.md",
        "title": "Limitations & Responsible Use",
        "summary": "What the artifacts cannot support, why missing outputs are shown as unavailable, and governance rules.",
    },
    "demo-script": {
        "file": "DEMO_SCRIPT.md",
        "title": "Judge Demo Script",
        "summary": "Seven-minute walkthrough with real alert IDs, expected numbers and recovery steps.",
    },
    "pitch-deck": {
        "file": "PITCH_DECK.md",
        "title": "Pitch Deck & Speaker Notes",
        "summary": "Six-slide narrative, speaker notes and judge Q&A for WCE Hackathon 2027.",
    },
    "artifacts": {
        "file": "ARTIFACTS.md",
        "title": "Artifact Inventory",
        "summary": "Hashes, schemas, row counts and reconciliation checks for the four supplied artifacts.",
    },
}


def list_docs() -> list[dict[str, object]]:
    items = []
    for slug, spec in DOC_SPECS.items():
        path = Path(DOCS_DIR) / spec["file"]
        available = path.exists()
        content = path.read_text(encoding="utf-8") if available else ""
        items.append(
            {
                "slug": slug,
                "title": spec["title"],
                "summary": spec["summary"],
                "filename": spec["file"],
                "available": available,
                "words": len(content.split()) if available else 0,
                "updated_at": datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).strftime(
                    "%Y-%m-%dT%H:%M:%SZ"
                )
                if available
                else None,
            }
        )
    return items


def get_doc(slug: str) -> dict[str, object] | None:
    spec = DOC_SPECS.get(slug)
    if not spec:
        return None
    path = Path(DOCS_DIR) / spec["file"]
    if not path.exists():
        return None
    content = path.read_text(encoding="utf-8")
    return {
        "slug": slug,
        "title": spec["title"],
        "summary": spec["summary"],
        "filename": spec["file"],
        "content": content,
        "words": len(content.split()),
        "updated_at": datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        ),
    }
