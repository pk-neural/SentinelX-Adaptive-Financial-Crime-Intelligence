#!/usr/bin/env python3
"""Export real SentinelX API GET responses to public/api-data for the static Vercel build.

The frontend uses these files only when the live /api backend is unreachable.
The export runs against a fresh temporary SQLite database so analyst-entered
feedback/case records from local development never leak into the snapshot.
"""
from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
OUT_DIR = ROOT / "public" / "api-data"
DETAIL_ALERT_LIMIT = 100
MONITOR_PRESETS = ("thirds", "calendar")
MONITOR_THRESHOLDS = tuple(round(95 + 0.5 * i, 1) for i in range(11))


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def export() -> dict[str, Any]:
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["SENTINELX_DB_PATH"] = str(Path(tmp) / "static-export.db")
        from fastapi.testclient import TestClient

        from backend.main import app

        files: list[str] = []

        def get(path: str) -> Any:
            response = client.get(path)
            if response.status_code != 200:
                raise RuntimeError(f"GET {path} failed with {response.status_code}: {response.text[:200]}")
            content_type = response.headers.get("content-type", "")
            if "application/json" not in content_type:
                raise RuntimeError(f"GET {path} returned unexpected content-type {content_type!r}")
            return response.json()

        def save(rel: str, data: Any) -> None:
            write_json(OUT_DIR / rel, data)
            files.append(rel)

        with TestClient(app) as client:
            for path, rel in (
                ("/api/overview", "overview.json"),
                ("/api/evaluation", "evaluation.json"),
                ("/api/model", "model.json"),
                ("/api/artifacts", "artifacts.json"),
                ("/api/alerts/facets", "facets.json"),
                ("/api/docs", "docs.json"),
                ("/api/graph?hops=2&max_nodes=120", "graph.json"),
                ("/api/graph/cycles", "graph-cycles.json"),
                ("/api/graph/analytics", "graph-analytics.json"),
                ("/api/feedback/analytics", "feedback-analytics.json"),
                ("/api/monitor/history?limit=50", "monitor-history.json"),
            ):
                save(rel, get(path))

            # Full enriched alert list so Detection filtering/search/pagination work offline.
            alerts: list[dict[str, Any]] = []
            page = 1
            while True:
                payload = get(f"/api/alerts?sort=risk_desc&page={page}&page_size=100")
                alerts.extend(payload["items"])
                if page >= payload["total_pages"]:
                    break
                page += 1
            save("alerts.json", alerts)

            detail_alerts = alerts[:DETAIL_ALERT_LIMIT]
            for alert in detail_alerts:
                alert_id = alert["id"]
                save(f"investigations/{alert_id}.json", get(f"/api/investigation/{alert_id}"))
                save(f"assistant/{alert_id}.json", get(f"/api/assistant/{alert_id}"))
                brief = client.get(f"/api/briefs/{alert_id}?format=md")
                if brief.status_code != 200:
                    raise RuntimeError(f"Brief {alert_id} failed with {brief.status_code}")
                rel = f"briefs/{alert_id}.md"
                write_text(OUT_DIR / rel, brief.text)
                files.append(rel)

            for item in get("/api/docs")["items"]:
                slug = item["slug"]
                save(f"docs/{slug}.json", get(f"/api/docs/{slug}"))

            graph = get("/api/graph")
            for node in get("/api/graph?hops=2&max_nodes=120")["nodes"]:
                node_id = node["id"]
                save(f"entities/{node_id}.json", get(f"/api/graph/entities/{node_id}"))
            del graph

            feedback_items: list[dict[str, Any]] = []
            offset = 0
            while True:
                payload = get(f"/api/feedback?limit=100&offset={offset}")
                feedback_items.extend(payload["items"])
                offset += len(payload["items"])
                if offset >= payload["total"] or not payload["items"]:
                    break
            save("feedback-list.json", {"items": feedback_items, "total": len(feedback_items)})

            audit_items: list[dict[str, Any]] = []
            offset = 0
            while True:
                payload = get(f"/api/feedback/audit?limit=200&offset={offset}")
                audit_items.extend(payload["items"])
                offset += len(payload["items"])
                if offset >= payload["total"] or not payload["items"]:
                    break
            save("feedback-audit.json", {"items": audit_items, "total": len(audit_items)})

            case_items: list[dict[str, Any]] = []
            offset = 0
            while True:
                payload = get(f"/api/cases?limit=100&offset={offset}")
                case_items.extend(payload["items"])
                offset += len(payload["items"])
                if offset >= payload["total"] or not payload["items"]:
                    break
            save("cases-list.json", {"items": case_items, "total": len(case_items)})
            for item in case_items:
                ref = item["case_ref"]
                save(f"cases/{ref}.json", get(f"/api/cases/{ref}"))

            history = get("/api/monitor/history?limit=50")
            for item in history["items"]:
                snapshot_id = item["id"]
                save(f"monitor-snapshots/{snapshot_id}.json", get(f"/api/monitor/history/{snapshot_id}"))

            for preset in MONITOR_PRESETS:
                for threshold in MONITOR_THRESHOLDS:
                    save(
                        f"monitor/compare-{preset}-{threshold}.json",
                        get(f"/api/monitor/compare?preset={preset}&threshold={threshold}"),
                    )

        manifest = {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "alerts_total": len(alerts),
            "detail_alerts": len(detail_alerts),
            "detail_alert_ids": [a["id"] for a in detail_alerts],
            "monitor_presets": list(MONITOR_PRESETS),
            "monitor_thresholds": list(MONITOR_THRESHOLDS),
            "files": sorted(files),
        }
        write_json(OUT_DIR / "manifest.json", manifest)
        return manifest


def main() -> int:
    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    manifest = export()
    print(
        f"Exported {len(manifest['files'])} static API files to {OUT_DIR.relative_to(ROOT)} "
        f"({manifest['alerts_total']} alerts, {manifest['detail_alerts']} with investigation details)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
