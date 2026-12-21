from __future__ import annotations

from typing import Any

from backend.config import APP_VERSION, HIGH_THRESHOLD_DEFAULT, MEDIUM_THRESHOLD_DEFAULT
from backend.db import get_connection, utc_now
from backend.services.cases import list_cases
from backend.services.detection import enrich_alert, get_facets
from backend.services.evaluation import get_evaluation
from backend.services.feedback import feedback_analytics, list_audit
from backend.services.graph import get_graph_analytics
from backend.services.monitoring import list_snapshots
from backend.store import SentinelxStore

GOVERNANCE_NOTICE = (
    "SentinelX is an investigation-support prototype. Risk scores are supplied XGBoost-derived rankings, "
    "not calibrated probabilities of guilt. Graph nodes are pseudonymous account identifiers. "
    "No adverse action should be taken without human review and supporting evidence."
)


def get_overview(store: SentinelxStore) -> dict[str, Any]:
    evaluation = get_evaluation(store)
    analytics = get_graph_analytics(store)
    feedback = feedback_analytics(store)
    cases = list_cases(store, limit=4)
    snapshots = list_snapshots(store, limit=3)
    audit = list_audit(limit=8)
    facets = get_facets(store)

    high = sum(1 for a in store.alerts if a["risk_score"] >= HIGH_THRESHOLD_DEFAULT)
    medium = sum(
        1
        for a in store.alerts
        if MEDIUM_THRESHOLD_DEFAULT <= a["risk_score"] < HIGH_THRESHOLD_DEFAULT
    )
    low = len(store.alerts) - high - medium
    recent_alerts = [enrich_alert(store, a) for a in store.risk_ranking[:6]]

    conn = get_connection()
    try:
        snapshot_total = conn.execute("SELECT COUNT(*) AS c FROM monitoring_snapshots").fetchone()["c"]
    finally:
        conn.close()

    top_100 = next(row for row in evaluation["top_k"] if row["k"] == 100)
    modules = [
        {
            "key": "detection",
            "name": "Detection & Alert Triage",
            "status": "operational",
            "note": "2,000 alerts searchable with verified cohort evaluation.",
        },
        {
            "key": "graph",
            "name": "Graph Investigation",
            "status": "operational",
            "note": "3,189 accounts, 1,959 directed edges, 4 verified cycle samples.",
        },
        {
            "key": "monitoring",
            "name": "Time-Window Monitoring",
            "status": "partial",
            "note": "Observable-field drift and cohort labels work; full-population and engineered-feature drift need raw data.",
        },
        {
            "key": "feedback",
            "name": "Feedback & Cases",
            "status": "operational",
            "note": "SQLite feedback, audit trail, cases, notes and evidence persist locally.",
        },
        {
            "key": "assistant",
            "name": "Grounded Assistant & Search",
            "status": "operational",
            "note": "Deterministic evidence composer and rule-based search; no external LLM call.",
        },
        {
            "key": "model",
            "name": "Model Intelligence",
            "status": "partial",
            "note": "Booster loads and executes; live /predict and per-alert SHAP are blocked by missing feature order and preprocessing.",
        },
    ]

    return {
        "generated_at": utc_now(),
        "version": APP_VERSION,
        "governance_notice": GOVERNANCE_NOTICE,
        "hero": {
            "headline": "From ranked alert to defensible action.",
            "subline": (
                "A connected investigation workspace built on verified artifacts — with every missing "
                "piece of evidence named instead of invented."
            ),
            "cohort_size": len(store.alerts),
            "top_alert_id": store.risk_ranking[0]["id"],
            "top_flow_id": store.risk_ranking[0]["sender_account"],
        },
        "kpis": {
            "supplied_test_pr_auc": evaluation["supplied"]["test_pr_auc"],
            "supplied_test_roc_auc": evaluation["supplied"]["test_roc_auc"],
            "supplied_val_pr_auc": evaluation["supplied"]["val_pr_auc"],
            "top_100_precision": top_100["precision"],
            "cohort_alerts": len(store.alerts),
            "cohort_positives": facets["label_counts"]["laundering"],
            "cohort_base_rate": evaluation["cohort"]["base_rate"],
            "graph_nodes": analytics["node_count"],
            "graph_edges": analytics["edge_count"],
            "graph_cycles": analytics["cycle_count"],
            "largest_component_share": analytics["largest_component_share"],
            "reviewed_alerts": feedback["reviewed"],
            "review_completion_rate": feedback["completion_rate"],
            "open_cases": cases["total_cases"] - cases["status_counts"]["closed"],
            "total_cases": cases["total_cases"],
            "monitoring_snapshots": int(snapshot_total),
            "high_priority_alerts": high,
            "medium_priority_alerts": medium,
            "low_priority_alerts": low,
        },
        "thresholds": {"high": HIGH_THRESHOLD_DEFAULT, "medium": MEDIUM_THRESHOLD_DEFAULT},
        "recent_alerts": recent_alerts,
        "top_features": store.metrics.get("top_features", [])[:8],
        "model": store.model_info,
        "graph": {
            "node_count": analytics["node_count"],
            "edge_count": analytics["edge_count"],
            "weak_component_count": analytics["weak_component_count"],
            "largest_component_size": analytics["largest_component_size"],
            "largest_component_share": analytics["largest_component_share"],
            "cycle_count": analytics["cycle_count"],
            "cycle_node_count": analytics["cycle_node_count"],
            "overview_hub": analytics["overview_hub"],
            "top_entities": analytics["top_entities"][:6],
            "cycles": analytics["cycles"],
        },
        "feedback": {
            "reviewed": feedback["reviewed"],
            "unreviewed": feedback["unreviewed"],
            "completion_rate": feedback["completion_rate"],
            "decisions": feedback["decisions"],
            "agreement_rate": feedback["human_label_evaluation"]["agreement_rate"],
        },
        "cases": {
            "total": cases["total_cases"],
            "status_counts": cases["status_counts"],
            "recent": cases["items"][:3],
        },
        "snapshots": {
            "total": int(snapshot_total),
            "recent": snapshots["items"][:3],
        },
        "activity": audit["items"],
        "integrity": store.graph_integrity,
        "claims": evaluation["claims"],
        "missing_metrics": evaluation["missing_metrics"],
        "modules": modules,
        "artifacts": store.artifact_manifest(),
    }
