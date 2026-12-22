from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.main import app

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / "artifacts"


@pytest.fixture(scope="session")
def client(tmp_path_factory: pytest.TempPathFactory) -> TestClient:
    import os

    db_path = tmp_path_factory.mktemp("db") / "test.db"
    os.environ["SENTINELX_DB_PATH"] = str(db_path)
    with TestClient(app) as test_client:
        yield test_client


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_health_reconciles_supplied_artifacts(client: TestClient) -> None:
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    graph = json.loads((ARTIFACTS / "sentinelx_graph.json").read_text())
    assert body["artifacts_loaded"]["alerts"] == 2000
    assert body["artifacts_loaded"]["graph_nodes"] == len(graph["nodes"])
    assert body["artifacts_loaded"]["graph_edges"] == len(graph["edges"])
    integrity = client.get("/api/artifacts").json()["integrity"]
    assert integrity["all_alert_pairs_exist_as_edges"] is True
    assert integrity["edge_tx_count_total"] == 2000
    assert integrity["cycles_verified"] == integrity["cycle_count"]


def test_artifact_manifest_hashes_match_files(client: TestClient) -> None:
    body = client.get("/api/artifacts").json()
    items = {item["name"]: item for item in body["manifest"]}
    for name in (
        "sentinelx_top_alerts.csv",
        "sentinelx_graph.json",
        "sentinelx_metrics.json",
        "sentinelx_xgb_v2.json",
    ):
        assert items[name]["sha256"] == _sha256(ARTIFACTS / name)


def test_overview_reports_verified_counts(client: TestClient) -> None:
    body = client.get("/api/overview").json()
    assert body["kpis"]["cohort_alerts"] == 2000
    assert body["kpis"]["graph_edges"] == 1959
    assert len(body["modules"]) >= 5


def test_alert_list_pagination_sort_and_search(client: TestClient) -> None:
    page1 = client.get("/api/alerts", params={"page": 1, "page_size": 10, "sort": "risk_desc"}).json()
    page2 = client.get("/api/alerts", params={"page": 2, "page_size": 10, "sort": "risk_desc"}).json()
    assert page1["total"] == 2000
    assert len(page1["items"]) == 10
    scores = [item["risk_score"] for item in page1["items"]]
    assert scores == sorted(scores, reverse=True)
    assert scores[0] >= 99.0
    assert {item["id"] for item in page1["items"]}.isdisjoint({item["id"] for item in page2["items"]})

    by_id = client.get("/api/alerts", params={"q": "SX-0001"}).json()
    assert by_id["total"] == 1
    assert by_id["items"][0]["id"] == "SX-0001"

    filtered = client.get(
        "/api/alerts", params={"risk_min": 95, "risk_max": 100, "page_size": 50}
    ).json()
    assert filtered["total"] > 0
    assert all(95 <= item["risk_score"] <= 100 for item in filtered["items"])

    bad_sort = client.get("/api/alerts", params={"sort": "nope"})
    assert bad_sort.status_code in (400, 422)
    bad_date = client.get("/api/alerts", params={"date_from": "not-a-date"})
    assert bad_date.status_code in (400, 422)


def test_alert_detail_and_missing(client: TestClient) -> None:
    alert = client.get("/api/alerts/SX-0001")
    assert alert.status_code == 200
    assert alert.json()["id"] == "SX-0001"
    assert client.get("/api/alerts/SX-9999").status_code == 404


def test_facets_cover_cohort(client: TestClient) -> None:
    body = client.get("/api/alerts/facets").json()
    assert body["total_alerts"] == 2000
    assert sum(bucket["count"] for bucket in body["risk_histogram"]) == 2000
    assert len(body["payment_formats"]) == 2


def test_evaluation_threshold_is_computed_from_alerts(client: TestClient) -> None:
    body = client.get("/api/evaluation").json()
    metrics = json.loads((ARTIFACTS / "sentinelx_metrics.json").read_text())
    assert body["supplied"]["val_pr_auc"] == pytest.approx(metrics["val_pr_auc"], rel=1e-6)
    assert body["supplied"]["test_pr_auc"] == pytest.approx(metrics["test_pr_auc"], rel=1e-6)
    assert body["top_k"][1]["k"] == 100
    assert body["top_k"][1]["precision"] == pytest.approx(0.86, abs=1e-6)
    custom = client.get("/api/evaluation", params={"threshold": 95}).json()
    assert custom["threshold_analysis"]["selected_threshold"] == 95
    current = custom["threshold_analysis"]["current"]
    assert current["selected"] == 2000
    assert current["confusion"]["tp"] == body["cohort"]["positives"]
    assert current["precision"] == pytest.approx(body["cohort"]["base_rate"], abs=1e-4)
    assert client.get("/api/evaluation", params={"threshold": 150}).status_code == 422


def test_model_intelligence_and_predict_limitation(client: TestClient) -> None:
    body = client.get("/api/model").json()
    model = body["model"]
    assert model["available"] is True
    assert model["num_features"] == 53
    assert model["feature_names_available"] is False
    assert model["per_alert_shap_available"] is False
    assert model["predict_endpoint_available"] is False
    assert model["smoke_check"]["executed"] is True
    assert body["evaluation"]["supplied"]["val_pr_auc"] == pytest.approx(0.1527, abs=0.001)
    predict = client.post("/api/predict", json={})
    assert predict.status_code == 503
    assert predict.json()["detail"]["code"] == "pipeline_unavailable"


def test_investigation_explains_alert_from_artifacts(client: TestClient) -> None:
    body = client.get("/api/investigation/SX-0001").json()
    assert body["alert"]["id"] == "SX-0001"
    assert body["triage"]["rank"] == 1
    assert body["signals"]
    graph = body["graph"]
    assert graph["sender"]["summary"]["id"] == body["alert"]["sender_account"]
    assert graph["sender"]["summary"]["alert_count"] >= 1
    assert graph["direct_edge"] is not None
    assert body["related_total"] == len(body["related_alerts"]) or body["related_total"] >= len(body["related_alerts"])
    assert client.get("/api/investigation/SX-9999").status_code == 404


def test_graph_endpoints_use_verified_graph(client: TestClient) -> None:
    cycles = client.get("/api/graph/cycles").json()
    assert len(cycles["cycles"]) >= 4
    analytics = client.get("/api/graph/analytics").json()
    assert analytics["node_count"] == 3189
    assert analytics["edge_count"] == 1959
    overview = client.get("/api/graph", params={"max_nodes": 50}).json()
    assert overview["node_count"] <= 50
    alert = client.get("/api/alerts/SX-0001").json()
    pair = {alert["sender_account"], alert["receiver_account"]}
    edge = next(e for e in overview["edges"] if {e["source"], e["target"]} == pair)
    assert edge["first_seen"] and edge["first_seen"].startswith("2022-")
    assert edge["last_seen"] and edge["last_seen"].startswith("2022-")
    assert client.get("/api/graph", params={"focus": "NO-SUCH-ACCOUNT"}).status_code == 404


def test_docs_index_is_available(client: TestClient) -> None:
    body = client.get("/api/docs").json()
    assert len(body["items"]) >= 7
    assert all(item["available"] for item in body["items"]), [
        item["slug"] for item in body["items"] if not item["available"]
    ]
    detail = client.get("/api/docs/limitations").json()
    assert detail["words"] > 200


def test_feedback_case_workflow_persists(client: TestClient) -> None:
    created = client.post(
        "/api/feedback",
        json={"transaction_id": "SX-0001", "decision": "suspicious", "notes": "Test review", "reviewer_id": "tester"},
    )
    assert created.status_code == 201
    updated = client.put("/api/feedback/SX-0001", json={"decision": "needs_review"})
    assert updated.status_code == 200
    assert updated.json()["decision"] == "needs_review"

    case = client.post(
        "/api/cases",
        json={"title": "Test case for SX-0001", "priority": "high", "transaction_ids": ["SX-0001"]},
    )
    assert case.status_code == 201
    ref = case.json()["case_ref"]
    assert client.post(f"/api/cases/{ref}/notes", json={"note": "Checked cycle evidence"}).status_code == 201
    exported = client.get(f"/api/cases/{ref}/export")
    assert exported.status_code == 200
    assert "SX-0001" in exported.text


def test_static_snapshot_fallback_for_frontend(client: TestClient, tmp_path: Path) -> None:
    """The Vercel static build must serve real snapshot data and clean errors, never raw 404 HTML."""
    static_dir = ROOT / "public" / "api-data"
    overview = json.loads((static_dir / "overview.json").read_text())
    live_overview = client.get("/api/overview").json()
    assert overview["hero"]["top_alert_id"] == live_overview["hero"]["top_alert_id"]
    live_alerts = client.get("/api/alerts", params={"sort": "risk_desc", "page": 1, "page_size": 25}).json()
    snapshot_alerts = json.loads((static_dir / "alerts.json").read_text())
    assert [a["id"] for a in snapshot_alerts[:25]] == [a["id"] for a in live_alerts["items"]]
    assert len(snapshot_alerts) == 2000
    assert json.loads((static_dir / "facets.json").read_text()) == client.get("/api/alerts/facets").json()
    assert json.loads((static_dir / "graph.json").read_text())["node_count"] == client.get(
        "/api/graph", params={"hops": 2, "max_nodes": 120}
    ).json()["node_count"]
    assert (static_dir / "investigations" / "SX-0001.json").exists()

    loader = tmp_path / "alias-loader.mjs"
    loader.write_text(
        "import { pathToFileURL } from 'node:url';\n"
        "import path from 'node:path';\n"
        "const root = process.env.STATIC_API_ROOT;\n"
        "export async function resolve(specifier, context, next) {\n"
        "  if (specifier.startsWith('@/')) {\n"
        "    return next(pathToFileURL(path.join(root, specifier.slice(2) + '.ts')).href, context);\n"
        "  }\n"
        "  return next(specifier, context);\n"
        "}\n"
    )
    script = r"""
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.STATIC_API_ROOT;
const dataDir = path.join(root, 'public', 'api-data');
const html404 = () => new Response(
  '<!DOCTYPE html><html><body>404: This page could not be found</body></html>',
  { status: 404, headers: { 'content-type': 'text/html' } }
);
globalThis.fetch = async (url) => {
  const pathname = new URL(String(url), 'http://static.local').pathname;
  if (pathname.startsWith('/api-data/')) {
    const file = path.join(root, 'public', pathname);
    if (!fs.existsSync(file) || !file.startsWith(dataDir)) return html404();
    const type = file.endsWith('.json') ? 'application/json' : 'text/markdown';
    return new Response(fs.readFileSync(file), { status: 200, headers: { 'content-type': type } });
  }
  return html404();
};

const api = await import(pathToFileURL(path.join(root, 'lib', 'api.ts')).href);
const staticApi = await import(pathToFileURL(path.join(root, 'lib', 'staticApi.ts')).href);

const overview = await api.apiFetch('/api/overview');
const alerts = await api.apiFetch('/api/alerts?sort=risk_desc&page=1&page_size=25');
const filtered = await api.apiFetch('/api/alerts?q=sx-0001&page=1&page_size=25');
const facets = await api.apiFetch('/api/alerts/facets');
const investigation = await api.apiFetch('/api/investigation/SX-0001');
const graph = await api.apiFetch('/api/graph?hops=2&max_nodes=120');
const docs = await api.apiFetch('/api/docs');
const brief = await api.apiFetch('/api/briefs/SX-0001?format=md');
const monitor = await api.apiFetch('/api/monitor/compare?preset=thirds&threshold=99');

let writeError = null;
try { await api.apiFetch('/api/feedback', { method: 'POST', body: '{}' }); } catch (error) { writeError = error; }
let missingError = null;
try { await api.apiFetch('/api/graph/path?source=A&target=B'); } catch (error) { missingError = error; }

const csvBlob = await staticApi.staticDownload('/api/alerts/export?sort=risk_desc&batch=1');
const csvLines = csvBlob ? (await csvBlob.text()).trim().split('\r\n') : [];

console.log(JSON.stringify({
  overviewTop: overview.hero.top_alert_id,
  alertCount: alerts.items.length,
  alertTotal: alerts.total,
  filteredIds: filtered.items.map((item) => item.id),
  bankCount: facets.banks.length,
  investigationId: investigation.alert.id,
  graphNodes: graph.nodes.length,
  docCount: docs.items.length,
  briefLength: brief.length,
  monitorThreshold: monitor.threshold,
  writeCode: writeError && writeError.code,
  writeMessage: writeError && writeError.message,
  missingCode: missingError && missingError.code,
  missingHasHtml: Boolean(missingError && /<!doctype/i.test(missingError.message)),
  csvRows: csvLines.length - 1,
  csvHeader: csvLines[0],
}));
"""
    import os
    import shutil
    import subprocess

    node = shutil.which("node")
    assert node, "Node.js is required to test the frontend API client"
    env = dict(os.environ)
    env["STATIC_API_ROOT"] = str(ROOT)
    env["STATIC_LOADER_URL"] = loader.as_uri()
    import_arg = (
        'data:text/javascript,import {register} from "node:module";'
        f'register({json.dumps(loader.as_uri())});'
    )
    result = subprocess.run(
        [node, "--import", import_arg, "--input-type=module", "-"],
        input=script,
        capture_output=True,
        text=True,
        cwd=ROOT,
        env=env,
        timeout=60,
    )
    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout.strip().splitlines()[-1])
    assert report["overviewTop"] == live_overview["hero"]["top_alert_id"]
    assert report["alertCount"] == 25 and report["alertTotal"] == 2000
    assert report["filteredIds"] == ["SX-0001"]
    assert report["bankCount"] > 0
    assert report["investigationId"] == "SX-0001"
    assert report["graphNodes"] == 120
    assert report["docCount"] >= 7
    assert report["briefLength"] > 500
    assert report["monitorThreshold"] == 99
    assert report["writeCode"] == "static_read_only"
    assert "<!doctype" not in report["writeMessage"].lower()
    assert report["missingCode"] == "api_unavailable"
    assert report["missingHasHtml"] is False
    assert report["csvRows"] == 2000
    assert report["csvHeader"].startswith("Alert ID,Source Row,Timestamp")
