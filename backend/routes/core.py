from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse, Response

from backend.config import APP_NAME, APP_VERSION, HIGH_THRESHOLD_DEFAULT, MEDIUM_THRESHOLD_DEFAULT
from backend.db import get_connection, utc_now
from backend.services.detection import (
    alerts_to_csv,
    enrich_alert,
    filter_alerts,
    get_alert,
    get_facets,
    query_alerts,
)
from backend.services.docs import get_doc, list_docs
from backend.services.evaluation import get_evaluation
from backend.services.overview import GOVERNANCE_NOTICE, get_overview
from backend.store import get_store

router = APIRouter()


@router.get("/health", include_in_schema=False)
@router.get("/api/health", tags=["system"])
def health() -> dict[str, Any]:
    store = get_store()
    db_status = "ok"
    try:
        conn = get_connection()
        conn.execute("SELECT 1").fetchone()
        conn.close()
    except Exception as exc:  # pragma: no cover
        db_status = f"error: {type(exc).__name__}"
    return {
        "status": "ok" if db_status == "ok" else "degraded",
        "app": APP_NAME,
        "version": APP_VERSION,
        "time": utc_now(),
        "model_loaded": store.model_info.get("loaded", False),
        "artifacts_loaded": {
            "alerts": len(store.alerts),
            "graph_nodes": store.graph.number_of_nodes(),
            "graph_edges": store.graph.number_of_edges(),
        },
        "database": db_status,
    }


@router.get("/api/overview", tags=["overview"])
def overview() -> dict[str, Any]:
    return get_overview(get_store())


@router.get("/api/artifacts", tags=["system"])
def artifacts() -> dict[str, Any]:
    store = get_store()
    return {
        "generated_at": utc_now(),
        "manifest": store.artifact_manifest(),
        "integrity": store.graph_integrity,
        "model": {
            k: v
            for k, v in store.model_info.items()
            if k not in {"missing_pipeline_components"}
        },
        "row_counts": {
            "alerts": len(store.alerts),
            "alerts_labeled_laundering": sum(a["is_laundering"] for a in store.alerts),
            "graph_nodes": store.graph.number_of_nodes(),
            "graph_edges": store.graph.number_of_edges(),
            "cycle_samples": len(store.cycles),
            "top_shap_features": len(store.metrics.get("top_features", [])),
        },
        "governance_notice": GOVERNANCE_NOTICE,
    }


@router.get("/api/alerts/facets", tags=["detection"])
def alert_facets() -> dict[str, Any]:
    return get_facets(get_store())


@router.get("/api/alerts/export", tags=["detection"])
def export_alerts(
    q: str | None = Query(None, max_length=120),
    bank: str | None = Query(None, max_length=20),
    from_bank: str | None = Query(None, max_length=20),
    to_bank: str | None = Query(None, max_length=20),
    payment_format: str | None = Query(None, max_length=40),
    date_from: str | None = Query(None, max_length=32),
    date_to: str | None = Query(None, max_length=32),
    risk_min: float | None = Query(None, ge=0, le=100),
    risk_max: float | None = Query(None, ge=0, le=100),
    priority: str | None = Query(None),
    sort: str = Query("risk_desc"),
    high: float = Query(HIGH_THRESHOLD_DEFAULT, ge=0, le=100),
    medium: float = Query(MEDIUM_THRESHOLD_DEFAULT, ge=0, le=100),
) -> Response:
    store = get_store()
    filtered = filter_alerts(
        store,
        q=q,
        bank=bank,
        from_bank=from_bank,
        to_bank=to_bank,
        payment_format=payment_format,
        date_from=date_from,
        date_to=date_to,
        risk_min=risk_min,
        risk_max=risk_max,
        priority=priority,
        sort=sort,
        high=high,
        medium=medium,
    )
    enriched = [enrich_alert(store, a, high=high, medium=medium) for a in filtered]
    csv_text = alerts_to_csv(enriched)
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="sentinelx_alerts_export.csv"'},
    )


@router.get("/api/alerts", tags=["detection"])
def list_alerts(
    q: str | None = Query(None, max_length=120),
    bank: str | None = Query(None, max_length=20),
    from_bank: str | None = Query(None, max_length=20),
    to_bank: str | None = Query(None, max_length=20),
    payment_format: str | None = Query(None, max_length=40),
    date_from: str | None = Query(None, max_length=32),
    date_to: str | None = Query(None, max_length=32),
    risk_min: float | None = Query(None, ge=0, le=100),
    risk_max: float | None = Query(None, ge=0, le=100),
    priority: str | None = Query(None),
    sort: str = Query("risk_desc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    high: float = Query(HIGH_THRESHOLD_DEFAULT, ge=0, le=100),
    medium: float = Query(MEDIUM_THRESHOLD_DEFAULT, ge=0, le=100),
) -> dict[str, Any]:
    return query_alerts(
        get_store(),
        q=q,
        bank=bank,
        from_bank=from_bank,
        to_bank=to_bank,
        payment_format=payment_format,
        date_from=date_from,
        date_to=date_to,
        risk_min=risk_min,
        risk_max=risk_max,
        priority=priority,
        sort=sort,
        page=page,
        page_size=page_size,
        high=high,
        medium=medium,
    )


@router.get("/api/alerts/{alert_id}", tags=["detection"])
def alert_detail(alert_id: str) -> dict[str, Any]:
    alert = get_alert(get_store(), alert_id)
    if not alert:
        raise LookupError(f"Alert '{alert_id}' was not found.")
    return alert


@router.get("/api/evaluation", tags=["model"])
def evaluation(threshold: float | None = Query(None, ge=0, le=100)) -> dict[str, Any]:
    return get_evaluation(get_store(), threshold=threshold)


@router.get("/api/model", tags=["model"])
def model_intelligence() -> dict[str, Any]:
    store = get_store()
    evaluation_doc = get_evaluation(store)
    return {
        "model": store.model_info,
        "evaluation": evaluation_doc,
        "champion_challenger": [
            {
                "name": "Champion — XGBoost v2",
                "status": "measured",
                "metrics": {
                    "test_pr_auc": evaluation_doc["supplied"]["test_pr_auc"],
                    "test_roc_auc": evaluation_doc["supplied"]["test_roc_auc"],
                    "val_pr_auc": evaluation_doc["supplied"]["val_pr_auc"],
                    "top_100_cohort_precision": next(
                        row["precision"] for row in evaluation_doc["top_k"] if row["k"] == 100
                    ),
                },
                "note": "Metrics are supplied exports; top-100 precision is computed from the supplied ranked cohort.",
            },
            {
                "name": "Challenger — Isolation Forest",
                "status": "unavailable",
                "metrics": None,
                "note": "No model artifact, anomaly scores or evaluation output was supplied. The UI does not invent an unsupervised score.",
            },
            {
                "name": "Challenger — Regularized logistic baseline",
                "status": "unavailable",
                "metrics": None,
                "note": "Requires the chronological feature matrix, preprocessing pipeline and test labels; none are present in the artifact bundle.",
            },
        ],
        "champion_challenger_rule": "A challenger may be promoted only when a pre-registered evaluation run on the same chronological test split shows a meaningful PR-AUC and top-100 precision gain without unacceptable alert-volume increase.",
    }


@router.post("/api/predict", tags=["model"])
def predict() -> JSONResponse:
    store = get_store()
    return JSONResponse(
        status_code=503,
        content={
            "detail": {
                "code": "pipeline_unavailable",
                "message": "Live scoring is unavailable because the complete preprocessing and feature pipeline was not supplied.",
                "reason": "The booster executes, but its 53 inputs have no feature names and the chronological feature engineering/history tables are absent. Returning a score from an invented vector would be misleading.",
                "missing_pipeline_components": store.model_info.get("missing_pipeline_components", []),
                "available_alternative": "Inspect supplied alert scores at GET /api/alerts or evaluate threshold trade-offs at GET /api/evaluation.",
            }
        },
    )


@router.get("/api/docs", tags=["docs"])
def docs_index() -> dict[str, Any]:
    return {"items": list_docs()}


@router.get("/api/docs/{slug}", tags=["docs"])
def docs_detail(slug: str) -> dict[str, Any]:
    doc = get_doc(slug)
    if not doc:
        raise LookupError(f"Document '{slug}' was not found.")
    return doc
