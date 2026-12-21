#!/usr/bin/env python3
"""Config-driven evaluation of the supplied SentinelX artifacts.

Recomputes ranking metrics from the labelled alert cohort CSV, verifies the
XGBoost export, and records the result next to the supplied full-test metrics.
The original training run cannot be repeated here: the uploads contain no raw
transaction data, feature matrix, preprocessing or training code.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path
from typing import Any

import pandas as pd
from scipy.stats import rankdata

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CONFIG = ROOT / "configs" / "evaluation.json"


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _roc_auc(labels: list[int], scores: list[float]) -> float:
    positives = sum(labels)
    negatives = len(labels) - positives
    if positives == 0 or negatives == 0:
        raise ValueError("ROC-AUC requires both positive and negative labels")
    ranks = rankdata(scores, method="average")
    positive_rank_sum = sum(r for r, y in zip(ranks, labels) if y == 1)
    return float((positive_rank_sum - positives * (positives + 1) / 2) / (positives * negatives))


def _average_precision(labels: list[int], scores: list[float]) -> float:
    positives = sum(labels)
    if positives == 0:
        raise ValueError("PR-AUC requires at least one positive label")
    order = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)
    hits = 0
    cum_precision = 0.0
    for idx, i in enumerate(order, start=1):
        if labels[i] == 1:
            hits += 1
            cum_precision += hits / idx
    return float(cum_precision / positives)


def _log_loss(labels: list[int], probabilities: list[float]) -> float:
    eps = 1e-15
    total = 0.0
    for y, p in zip(labels, probabilities):
        p = min(max(p, eps), 1 - eps)
        total += -(y * math.log(p) + (1 - y) * math.log(1 - p))
    return float(total / len(labels))


def _threshold_row(labels: list[int], scores: list[float], threshold: float) -> dict[str, Any]:
    tp = fp = tn = fn = 0
    for y, s in zip(labels, scores):
        selected = s >= threshold
        if selected and y == 1:
            tp += 1
        elif selected:
            fp += 1
        elif y == 1:
            fn += 1
        else:
            tn += 1
    precision = tp / (tp + fp) if (tp + fp) else None
    recall = tp / (tp + fn) if (tp + fn) else None
    f1 = (
        round(2 * precision * recall / (precision + recall), 6)
        if precision is not None and recall is not None and (precision + recall) > 0
        else (0.0 if precision is not None and recall is not None else None)
    )
    return {
        "threshold": round(float(threshold), 4),
        "selected": tp + fp,
        "precision": round(precision, 6) if precision is not None else None,
        "recall": round(recall, 6) if recall is not None else None,
        "f1": f1,
        "confusion": {"tp": tp, "fp": fp, "tn": tn, "fn": fn},
    }


def _top_k_rows(labels: list[int], scores: list[float], ks: list[int], base_rate: float) -> list[dict[str, Any]]:
    positives = sum(labels)
    order = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)
    rows = []
    for k in ks:
        if k > len(order):
            continue
        hits = sum(labels[i] for i in order[:k])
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


def _check_model(path: Path) -> dict[str, Any]:
    raw = json.loads(path.read_text())
    learner = raw.get("learner", {})
    param = learner.get("learner_model_param", {})
    objective = learner.get("objective", {})
    check: dict[str, Any] = {
        "file": path.name,
        "num_feature": int(param.get("num_feature", 0)),
        "objective": objective.get("name"),
        "scale_pos_weight": objective.get("reg_loss_param", {}).get("scale_pos_weight"),
        "feature_names_exported": len(learner.get("feature_names", [])),
        "loaded_with_xgboost": False,
        "num_boosted_rounds": None,
        "error": None,
    }
    try:
        import xgboost as xgb

        booster = xgb.Booster()
        booster.load_model(str(path))
        check["loaded_with_xgboost"] = True
        check["num_boosted_rounds"] = int(booster.num_boosted_rounds())
        check["xgboost_version"] = xgb.__version__
        assert check["num_boosted_rounds"] == 400
        assert booster.num_features() == check["num_feature"]
    except Exception as exc:  # recorded, not hidden
        check["error"] = f"{type(exc).__name__}: {exc}"
    return check


def evaluate(config_path: Path) -> dict[str, Any]:
    config = json.loads(config_path.read_text())
    artifacts = (ROOT / config["artifacts_dir"]).resolve() if not Path(config["artifacts_dir"]).is_absolute() else Path(config["artifacts_dir"])

    labels_path = artifacts / config["alerts_csv"]
    metrics_path = artifacts / config["metrics_json"]
    model_path = artifacts / config["model_json"]
    graph_path = artifacts / config["graph_json"]

    frame = pd.read_csv(labels_path)
    label_col, score_col = config["label_column"], config["score_column"]
    missing = [c for c in (label_col, score_col) if c not in frame.columns]
    if missing:
        raise ValueError(f"alerts CSV missing columns: {missing}")
    if frame[label_col].isna().any() or frame[score_col].isna().any():
        raise ValueError("alerts CSV contains missing labels or scores")
    labels = [int(v) for v in frame[label_col].tolist()]
    if set(labels) - {0, 1}:
        raise ValueError("labels must be binary 0/1")
    scores = [float(v) for v in frame[score_col].tolist()]
    if any(not (0.0 <= s <= 100.0) for s in scores):
        raise ValueError("risk_score values must lie in [0, 100]")

    n = len(labels)
    positives = sum(labels)
    base_rate = positives / n
    pos_scores = [s for s, y in zip(scores, labels) if y == 1]
    neg_scores = [s for s, y in zip(scores, labels) if y == 0]

    cohort = {
        "n_rows": n,
        "positives": positives,
        "negatives": n - positives,
        "base_rate": round(base_rate, 6),
        "roc_auc": round(_roc_auc(labels, scores), 6),
        "average_precision": round(_average_precision(labels, scores), 6),
        "brier_score": round(
            sum((s / 100.0 - y) ** 2 for y, s in zip(labels, scores)) / n, 6
        ),
        "log_loss_rank_scaled": round(_log_loss(labels, [s / 100.0 for s in scores]), 6),
        "log_loss_note": "Treats risk_score/100 as a probability; the score is a ranking score, not a calibrated probability.",
        "mean_score_positive": round(sum(pos_scores) / len(pos_scores), 4),
        "mean_score_negative": round(sum(neg_scores) / len(neg_scores), 4) if neg_scores else None,
        "top_k": _top_k_rows(labels, scores, config["top_k"], base_rate),
        "threshold_sweep": [_threshold_row(labels, scores, t) for t in config["thresholds"]],
        "scope": "supplied_alert_cohort",
        "note": "Computed from the 2,000-row labelled alert CSV; not the unseen test split.",
    }

    supplied_raw = json.loads(metrics_path.read_text())
    supplied = {
        "source": metrics_path.name,
        "val_pr_auc": supplied_raw.get("val_pr_auc"),
        "test_pr_auc": supplied_raw.get("test_pr_auc"),
        "test_roc_auc": supplied_raw.get("test_roc_auc"),
        "top_features": supplied_raw.get("top_features", []),
        "recomputed_here": False,
        "note": "Full-test aggregates from the original training run; needs the hidden test split to be recomputed.",
    }

    model_check = _check_model(model_path)

    hashes = {
        path.name: _sha256(path)
        for path in (labels_path, metrics_path, model_path, graph_path)
        if path.exists()
    }

    result = {
        "config": config,
        "artifact_sha256": hashes,
        "cohort_metrics": cohort,
        "supplied_metrics": supplied,
        "model_check": model_check,
    }

    out_path = Path(config["output"])
    if not out_path.is_absolute():
        out_path = ROOT / out_path
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, indent=2) + "\n")
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Evaluate supplied SentinelX artifacts")
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    args = parser.parse_args(argv)
    result = evaluate(args.config)
    cohort = result["cohort_metrics"]
    top100 = next((r for r in cohort["top_k"] if r["k"] == 100), None)
    print(f"rows={cohort['n_rows']} positives={cohort['positives']} base_rate={cohort['base_rate']}")
    print(
        f"cohort roc_auc={cohort['roc_auc']} average_precision={cohort['average_precision']} "
        f"brier={cohort['brier_score']} log_loss={cohort['log_loss_rank_scaled']}"
    )
    if top100:
        print(f"top100 precision={top100['precision']} positives={top100['positives']}")
    supplied = result["supplied_metrics"]
    print(
        f"supplied val_pr_auc={supplied['val_pr_auc']} test_pr_auc={supplied['test_pr_auc']} "
        f"test_roc_auc={supplied['test_roc_auc']}"
    )
    model = result["model_check"]
    print(
        f"model loaded={model['loaded_with_xgboost']} rounds={model['num_boosted_rounds']} "
        f"features={model['num_feature']} objective={model['objective']}"
    )
    if model["error"]:
        print("model check error:", model["error"], file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
