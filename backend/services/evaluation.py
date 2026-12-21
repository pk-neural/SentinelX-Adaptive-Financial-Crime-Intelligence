from __future__ import annotations

from typing import Any

import numpy as np

from backend.config import HIGH_THRESHOLD_DEFAULT, MEDIUM_THRESHOLD_DEFAULT
from backend.services.detection import get_facets
from backend.store import SentinelxStore


def threshold_metrics(alerts: list[dict[str, Any]], threshold: float) -> dict[str, Any]:
    selected = [a for a in alerts if a["risk_score"] >= threshold]
    not_selected = [a for a in alerts if a["risk_score"] < threshold]
    tp = sum(a["is_laundering"] for a in selected)
    fp = len(selected) - tp
    fn = sum(a["is_laundering"] for a in not_selected)
    tn = len(not_selected) - fn
    precision = tp / (tp + fp) if (tp + fp) else None
    recall = tp / (tp + fn) if (tp + fn) else None
    f1 = (
        (2 * precision * recall / (precision + recall))
        if precision is not None and recall is not None and (precision + recall) > 0
        else (0.0 if precision is not None and recall is not None else None)
    )
    return {
        "threshold": round(float(threshold), 4),
        "selected": len(selected),
        "not_selected": len(not_selected),
        "precision": round(precision, 6) if precision is not None else None,
        "recall": round(recall, 6) if recall is not None else None,
        "f1": round(f1, 6) if f1 is not None else None,
        "confusion": {"tp": int(tp), "fp": int(fp), "tn": int(tn), "fn": int(fn)},
        "scope": "supplied_top_alert_cohort",
    }


def _top_k(store: SentinelxStore) -> list[dict[str, Any]]:
    total = len(store.alerts)
    positives = sum(a["is_laundering"] for a in store.alerts)
    base_rate = positives / total if total else 0.0
    rows = []
    for k in (50, 100, 200, 500, 1000):
        selected = store.risk_ranking[:k]
        hits = sum(a["is_laundering"] for a in selected)
        precision = hits / k
        rows.append(
            {
                "k": k,
                "positives": hits,
                "precision": round(precision, 6),
                "cohort_recall": round(hits / positives, 6) if positives else None,
                "lift_vs_cohort_base_rate": round(precision / base_rate, 4) if base_rate else None,
            }
        )
    return rows


def _pr_curve(store: SentinelxStore) -> list[dict[str, float]]:
    positives = sum(a["is_laundering"] for a in store.alerts)
    points: list[dict[str, float]] = []
    hits = 0
    ranking = store.risk_ranking
    for idx, alert in enumerate(ranking, start=1):
        hits += alert["is_laundering"]
        if idx <= 25 or idx % 20 == 0 or idx == len(ranking):
            points.append(
                {
                    "selected": idx,
                    "recall": round(hits / positives, 6) if positives else 0.0,
                    "precision": round(hits / idx, 6),
                }
            )
    return points


def _roc_curve(store: SentinelxStore) -> list[dict[str, float]]:
    labels = np.array([a["is_laundering"] for a in store.risk_ranking], dtype=int)
    scores = np.array([a["risk_score"] for a in store.risk_ranking], dtype=float)
    positives = int(labels.sum())
    negatives = int(len(labels) - positives)
    points = [{"fpr": 0.0, "tpr": 0.0, "threshold": 100.01}]
    if positives == 0 or negatives == 0:
        return points + [{"fpr": 1.0, "tpr": 1.0, "threshold": 0.0}]
    unique_scores = np.unique(scores)[::-1]
    tp = fp = 0
    running_idx = 0
    for threshold in unique_scores:
        while running_idx < len(scores) and scores[running_idx] >= threshold:
            if labels[running_idx] == 1:
                tp += 1
            else:
                fp += 1
            running_idx += 1
        points.append(
            {
                "fpr": round(fp / negatives, 6),
                "tpr": round(tp / positives, 6),
                "threshold": float(threshold),
            }
        )
    if points[-1]["fpr"] < 1.0 or points[-1]["tpr"] < 1.0:
        points.append({"fpr": 1.0, "tpr": 1.0, "threshold": float(unique_scores[-1])})
    if len(points) > 100:
        idx = np.linspace(0, len(points) - 1, 100).round().astype(int)
        points = [points[i] for i in sorted(set(idx.tolist()))]
    return points


def get_evaluation(store: SentinelxStore, threshold: float | None = None) -> dict[str, Any]:
    high = HIGH_THRESHOLD_DEFAULT if threshold is None else float(threshold)
    if not 0 <= high <= 100:
        raise ValueError("threshold must be between 0 and 100.")
    supplied = store.metrics
    top_k = _top_k(store)
    top_100 = next(row for row in top_k if row["k"] == 100)
    positives = sum(a["is_laundering"] for a in store.alerts)
    negatives = len(store.alerts) - positives
    sweep_thresholds = [95.5, 96.0, 96.5, 97.0, 97.5, 98.0, 98.5, 99.0, 99.25, 99.5, 99.75, 99.9]
    sweep = [threshold_metrics(store.alerts, t) for t in sweep_thresholds]
    facets = get_facets(store)
    current = threshold_metrics(store.alerts, high)

    claims = [
        {
            "claim": "Test ROC-AUC = 0.9829",
            "status": "verified",
            "artifact_value": round(float(supplied["test_roc_auc"]), 6),
            "source": "sentinelx_metrics.json",
        },
        {
            "claim": "Test PR-AUC = 0.2760",
            "status": "verified",
            "artifact_value": round(float(supplied["test_pr_auc"]), 6),
            "source": "sentinelx_metrics.json",
        },
        {
            "claim": "Validation PR-AUC = 0.1527",
            "status": "verified",
            "artifact_value": round(float(supplied["val_pr_auc"]), 6),
            "source": "sentinelx_metrics.json",
        },
        {
            "claim": "Top-100 precision = 86.0%",
            "status": "verified",
            "artifact_value": top_100["precision"],
            "source": "sentinelx_top_alerts.csv (top 100 rows by supplied risk_score)",
            "detail": "Cohort-scoped: 86 of the 100 highest-ranked supplied alerts carry Is Laundering = 1.",
        },
        {
            "claim": "Initial validation PR-AUC = 0.0586",
            "status": "unverified",
            "artifact_value": None,
            "source": "Project brief only; absent from sentinelx_metrics.json",
            "detail": "Not displayed as a verified metric because no evaluation artifact supports it.",
        },
    ]

    return {
        "supplied": {
            "val_pr_auc": float(supplied["val_pr_auc"]),
            "test_pr_auc": float(supplied["test_pr_auc"]),
            "test_roc_auc": float(supplied["test_roc_auc"]),
            "source": "sentinelx_metrics.json",
        },
        "cohort": {
            "n": len(store.alerts),
            "positives": positives,
            "negatives": negatives,
            "base_rate": round(positives / len(store.alerts), 6),
            "risk_min": facets["risk_min"],
            "risk_max": facets["risk_max"],
            "scope": "2,000 supplied ranked alerts — not the full chronological test set",
        },
        "top_k": top_k,
        "threshold_analysis": {
            "selected_threshold": high,
            "current": current,
            "sweep": sweep,
            "scope_note": "Precision, recall and F1 at a threshold are computed within the 2,000 supplied alerts. Recall means share of the cohort's 569 labeled positives captured — not full test-set recall.",
            "suggested_range": [facets["risk_min"], facets["risk_max"]],
        },
        "risk_histogram": facets["risk_histogram"],
        "pr_curve": _pr_curve(store),
        "roc_curve": _roc_curve(store),
        "top_features": supplied.get("top_features", []),
        "missing_metrics": [
            {
                "name": "Full-test precision / recall / F1",
                "reason": "Requires full test-set labels and scores; only three aggregate metrics were supplied.",
            },
            {
                "name": "Full-test confusion matrix and PR/ROC curves",
                "reason": "Cannot be reconstructed from aggregate AUC values. Curves shown here are cohort-scoped.",
            },
            {
                "name": "Accuracy",
                "reason": "Not exported in sentinelx_metrics.json.",
            },
            {
                "name": "Per-alert SHAP values",
                "reason": "Require the 53-feature matrix in the model's original feature order; feature names and preprocessing are absent.",
            },
            {
                "name": "Isolation Forest challenger metrics",
                "reason": "No unsupervised-model artifact, predictions or evaluation file was supplied.",
            },
            {
                "name": "Logistic / XGB log-loss baseline metrics",
                "reason": "No baseline model artifact or score file was supplied; champion-challenger comparison cannot be measured.",
            },
            {
                "name": "Total-population alert rate",
                "reason": "The 2,000 rows are already the top-alert cohort; the full transaction denominator is absent.",
            },
        ],
        "claims": claims,
        "provenance": {
            "curves": "Computed from sentinelx_top_alerts.csv rows and supplied risk_score / Is Laundering fields.",
            "aucs": "Exported in sentinelx_metrics.json by the original evaluation run; not recomputed here.",
            "shap": "Top-12 global mean |SHAP| values supplied in sentinelx_metrics.json; no per-row values.",
        },
        "thresholds_default": {"high": HIGH_THRESHOLD_DEFAULT, "medium": MEDIUM_THRESHOLD_DEFAULT},
    }
