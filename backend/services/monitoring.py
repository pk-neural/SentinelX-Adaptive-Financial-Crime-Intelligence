from __future__ import annotations

import json
import math
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

import numpy as np
from scipy import stats

from backend.config import HIGH_THRESHOLD_DEFAULT
from backend.db import get_connection, utc_now
from backend.services.evaluation import threshold_metrics
from backend.services.feedback import clean_actor, clean_text
from backend.store import SentinelxStore, _iso

PRESETS = ("thirds", "calendar", "custom")
SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2, "info": 3}


def _parse_day(value: str | None, *, end: bool = False) -> int:
    if not value:
        raise ValueError("Custom windows require w1_start, w1_end, w2_start and w2_end.")
    text = value.strip()
    try:
        if len(text) == 10:
            dt = datetime.strptime(text, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            if end:
                dt = dt.replace(hour=23, minute=59, second=59)
        else:
            dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
    except ValueError as exc:
        raise ValueError(f"Invalid date '{value}'. Use YYYY-MM-DD.") from exc
    return int(dt.timestamp() * 1000)


def _date_label(start_ms: int, end_ms: int) -> str:
    start = datetime.fromtimestamp(start_ms / 1000, tz=timezone.utc)
    end = datetime.fromtimestamp(end_ms / 1000, tz=timezone.utc)
    if start.date() == end.date():
        return start.strftime("%b %d")
    if start.year == end.year and start.month == end.month:
        return f"{start.strftime('%b %d')}–{end.strftime('%d')}"
    return f"{start.strftime('%b %d')}–{end.strftime('%b %d')}"


def _window_bounds(alerts: list[dict[str, Any]]) -> tuple[str | None, str | None]:
    if not alerts:
        return None, None
    return _iso(min(a["timestamp_ms"] for a in alerts) / 1000), _iso(
        max(a["timestamp_ms"] for a in alerts) / 1000
    )


def resolve_windows(
    store: SentinelxStore,
    preset: str,
    *,
    w1_start: str | None = None,
    w1_end: str | None = None,
    w2_start: str | None = None,
    w2_end: str | None = None,
    w3_start: str | None = None,
    w3_end: str | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    if preset not in PRESETS:
        raise ValueError(f"preset must be one of: {', '.join(PRESETS)}.")
    ordered = sorted(store.alerts, key=lambda a: (a["timestamp_ms"], a["id"]))
    windows: list[dict[str, Any]] = []

    if preset == "thirds":
        n = len(ordered)
        boundaries = [round(n * i / 3) for i in range(4)]
        names = ["Chronological third 1", "Chronological third 2", "Chronological third 3"]
        for i in range(3):
            subset = ordered[boundaries[i] : boundaries[i + 1]]
            start, end = _window_bounds(subset)
            windows.append(
                {
                    "label": names[i],
                    "start": start,
                    "end": end,
                    "alerts": subset,
                    "selection": "Rank-based split of alerts sorted by timestamp (equal alert counts).",
                }
            )
        title = "Chronological thirds (equal alert count)"
    elif preset == "calendar":
        min_ms = ordered[0]["timestamp_ms"]
        min_day = datetime.fromtimestamp(min_ms / 1000, tz=timezone.utc).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        phase_ranges = [
            (min_day, min_day + timedelta(days=1, hours=23, minutes=59, seconds=59)),
            (
                min_day + timedelta(days=2),
                min_day + timedelta(days=5, hours=23, minutes=59, seconds=59),
            ),
            (
                min_day + timedelta(days=6),
                datetime.fromtimestamp(
                    max(a["timestamp_ms"] for a in ordered) / 1000, tz=timezone.utc
                ),
            ),
        ]
        for idx, (start_dt, end_dt) in enumerate(phase_ranges, start=1):
            start_ms = int(start_dt.timestamp() * 1000)
            end_ms = int(end_dt.timestamp() * 1000)
            subset = [a for a in ordered if start_ms <= a["timestamp_ms"] <= end_ms]
            windows.append(
                {
                    "label": f"{_date_label(start_ms, end_ms)}",
                    "start": _iso(start_dt),
                    "end": _iso(end_dt),
                    "alerts": subset,
                    "selection": "Calendar phase boundaries derived from the alert date span.",
                }
            )
        title = "Calendar phases (3 observed date phases)"
    else:
        definitions = [
            ("Window 1", w1_start, w1_end),
            ("Window 2", w2_start, w2_end),
        ]
        if w3_start or w3_end:
            if not (w3_start and w3_end):
                raise ValueError("Provide both w3_start and w3_end, or neither.")
            definitions.append(("Window 3", w3_start, w3_end))
        for label, start_text, end_text in definitions:
            start_ms = _parse_day(start_text, end=False)
            end_ms = _parse_day(end_text, end=True)
            if start_ms > end_ms:
                raise ValueError(f"{label}: start date cannot be after end date.")
            subset = [a for a in ordered if start_ms <= a["timestamp_ms"] <= end_ms]
            windows.append(
                {
                    "label": label,
                    "start": _iso(start_ms / 1000),
                    "end": _iso(end_ms / 1000),
                    "alerts": subset,
                    "selection": "Inclusive custom timestamp filter.",
                }
            )
        title = "Custom windows"

    for window in windows:
        start_ms = _parse_day(window["start"]) if window["start"] else None
        end_ms = _parse_day(window["end"], end=True) if window["end"] else None
        window["range_ms"] = (start_ms, end_ms)
    return title, windows


def _roc_auc(labels: np.ndarray, scores: np.ndarray) -> float | None:
    pos = labels == 1
    neg = labels == 0
    n_pos, n_neg = int(pos.sum()), int(neg.sum())
    if n_pos == 0 or n_neg == 0:
        return None
    ranks = stats.rankdata(scores, method="average")
    return float((ranks[pos].sum() - n_pos * (n_pos + 1) / 2) / (n_pos * n_neg))


def _pr_auc(labels: np.ndarray, scores: np.ndarray) -> float | None:
    n_pos = int((labels == 1).sum())
    if n_pos == 0 or n_pos == len(labels):
        return None
    order = np.argsort(-scores, kind="stable")
    sorted_labels = labels[order]
    tp = np.cumsum(sorted_labels)
    precision = tp / np.arange(1, len(sorted_labels) + 1)
    recall = tp / n_pos
    prev_recall = np.concatenate(([0.0], recall[:-1]))
    return float(np.sum((recall - prev_recall) * precision))


def _window_stats(alerts: list[dict[str, Any]], threshold: float) -> dict[str, Any]:
    n = len(alerts)
    threshold_block = threshold_metrics(alerts, threshold)
    if n == 0:
        return {
            "n": 0,
            "positives": 0,
            "label_rate": None,
            "alert_rate": {"value": None, "note": "No alerts in this window; full-population alert rate is unavailable."},
            "average_amount_paid": None,
            "median_amount_paid": None,
            "total_amount_paid": None,
            "max_amount_paid": None,
            "avg_risk": None,
            "max_risk": None,
            "unique_accounts": 0,
            "payment_format_distribution": [],
            "performance_at_threshold": {k: v for k, v in threshold_block.items() if k != "scope"},
            "cohort_pr_auc": None,
            "cohort_roc_auc": None,
            "performance_note": "No alerts in this window; performance and drift cannot be computed.",
            "direction_note": "Incoming/outgoing flags are absent from the top-alert artifact.",
        }
    labels = np.array([a["is_laundering"] for a in alerts], dtype=int)
    scores = np.array([a["risk_score"] for a in alerts], dtype=float)
    amounts = np.array([a["amount_paid"] for a in alerts], dtype=float)
    positives = int(labels.sum())
    accounts = {a["sender_account"] for a in alerts} | {a["receiver_account"] for a in alerts}
    formats = sorted({a["payment_format"] for a in alerts})
    pr_auc = _pr_auc(labels, scores)
    roc_auc = _roc_auc(labels, scores)
    perf_note = (
        "Cohort-label performance inside this alert window; not full-population concept drift."
        if pr_auc is not None
        else "PR/ROC AUC unavailable because this window lacks one of the two label classes."
    )
    return {
        "n": n,
        "positives": positives,
        "label_rate": round(positives / n, 6),
        "alert_rate": {
            "value": 1.0,
            "note": "100% of supplied rows in this window are alerts; the full transaction denominator is absent.",
        },
        "average_amount_paid": round(float(amounts.mean()), 2),
        "median_amount_paid": round(float(np.median(amounts)), 2),
        "total_amount_paid": round(float(amounts.sum()), 2),
        "max_amount_paid": round(float(amounts.max()), 2),
        "avg_risk": round(float(scores.mean()), 4),
        "max_risk": round(float(scores.max()), 4),
        "unique_accounts": len(accounts),
        "payment_format_distribution": [
            {
                "format": fmt,
                "count": sum(1 for a in alerts if a["payment_format"] == fmt),
                "share": round(
                    sum(1 for a in alerts if a["payment_format"] == fmt) / n, 6
                ),
            }
            for fmt in formats
        ],
        "performance_at_threshold": {
            k: v for k, v in threshold_block.items() if k != "scope"
        },
        "cohort_pr_auc": round(pr_auc, 6) if pr_auc is not None else None,
        "cohort_roc_auc": round(roc_auc, 6) if roc_auc is not None else None,
        "performance_note": perf_note,
        "direction_note": "Incoming/outgoing flags are absent from the top-alert artifact; sender/receiver totals are both equal to n.",
    }


def _psi_numeric(baseline: np.ndarray, current: np.ndarray) -> float | None:
    if len(baseline) < 5 or len(current) < 5:
        return None
    cuts = np.unique(np.quantile(baseline, [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0]))
    if len(cuts) < 3:
        cuts = np.array([float(baseline.min()) - 1e-9, float(baseline.max()) + 1e-9])
    cuts = cuts.astype(float)
    cuts[0] = -np.inf
    cuts[-1] = np.inf
    base_counts, _ = np.histogram(baseline, bins=cuts)
    curr_counts, _ = np.histogram(current, bins=cuts)
    eps = 1e-4
    base_prop = base_counts / len(baseline) + eps
    curr_prop = curr_counts / len(current) + eps
    base_prop = base_prop / base_prop.sum()
    curr_prop = curr_prop / curr_prop.sum()
    return float(np.sum((curr_prop - base_prop) * np.log(curr_prop / base_prop)))


def _psi_categorical(baseline: list[str], current: list[str], max_categories: int = 7) -> tuple[float | None, list[dict[str, Any]]]:
    if len(baseline) < 5 or len(current) < 5:
        return None, []
    base_counts = {}
    for value in baseline:
        base_counts[value] = base_counts.get(value, 0) + 1
    top = sorted(base_counts, key=lambda k: (-base_counts[k], k))[:max_categories]
    categories = sorted(set(top) | set(current))
    keep = set(top)
    base_dist: dict[str, int] = {}
    curr_dist: dict[str, int] = {}
    for value in baseline:
        key = value if value in keep else "Other"
        base_dist[key] = base_dist.get(key, 0) + 1
    for value in current:
        key = value if value in keep else "Other"
        curr_dist[key] = curr_dist.get(key, 0) + 1
    keys = sorted(set(base_dist) | set(curr_dist))
    eps = 1e-4
    psi = 0.0
    rows = []
    for key in keys:
        b = base_dist.get(key, 0) / len(baseline) + eps
        c = curr_dist.get(key, 0) / len(current) + eps
        psi += (c - b) * math.log(c / b)
        rows.append(
            {
                "category": key,
                "baseline_share": round(base_dist.get(key, 0) / len(baseline), 6),
                "current_share": round(curr_dist.get(key, 0) / len(current), 6),
                "share_change_pp": round((c - b) * 100, 2),
            }
        )
    rows.sort(key=lambda r: -abs(r["share_change_pp"]))
    return float(psi), rows


def _interpret_psi(psi: float | None) -> str:
    if psi is None:
        return "unavailable"
    if psi >= 0.25:
        return "significant"
    if psi >= 0.1:
        return "moderate"
    return "stable"


def _drift_for_features(
    baseline: list[dict[str, Any]], current: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    numeric_specs: list[tuple[str, str, Callable[[dict[str, Any]], float]]] = [
        ("amount_paid", "Amount Paid", lambda a: float(a["amount_paid"])),
        ("amount_received", "Amount Received", lambda a: float(a["amount_received"])),
        ("risk_score", "Supplied risk score", lambda a: float(a["risk_score"])),
        (
            "tx_hour",
            "Alert hour (UTC)",
            lambda a: float(datetime.fromtimestamp(a["timestamp_ms"] / 1000, tz=timezone.utc).hour),
        ),
    ]
    numeric_rows: list[dict[str, Any]] = []
    for key, label, getter in numeric_specs:
        base_arr = np.array([getter(a) for a in baseline], dtype=float)
        curr_arr = np.array([getter(a) for a in current], dtype=float)
        psi = _psi_numeric(base_arr, curr_arr)
        if psi is None or len(base_arr) < 2 or len(curr_arr) < 2:
            numeric_rows.append(
                {
                    "feature": key,
                    "label": label,
                    "available": False,
                    "psi": None,
                    "ks_statistic": None,
                    "ks_pvalue": None,
                    "interpretation": "unavailable",
                    "reason": "At least 5 alerts per window are needed for drift.",
                }
            )
            continue
        ks = stats.ks_2samp(base_arr, curr_arr)
        mean_base = float(base_arr.mean())
        mean_curr = float(curr_arr.mean())
        delta_pct = ((mean_curr - mean_base) / mean_base * 100) if mean_base != 0 else None
        numeric_rows.append(
            {
                "feature": key,
                "label": label,
                "available": True,
                "psi": round(psi, 6),
                "ks_statistic": round(float(ks.statistic), 6),
                "ks_pvalue": round(float(ks.pvalue), 8),
                "ks_significant_005": bool(ks.pvalue < 0.05),
                "interpretation": _interpret_psi(psi),
                "baseline_mean": round(mean_base, 4),
                "current_mean": round(mean_curr, 4),
                "mean_delta_pct": round(delta_pct, 2) if delta_pct is not None else None,
                "baseline_median": round(float(np.median(base_arr)), 4),
                "current_median": round(float(np.median(curr_arr)), 4),
            }
        )

    categorical_rows: list[dict[str, Any]] = []
    for key, label, getter in [
        ("payment_format", "Payment Format", lambda a: a["payment_format"]),
        ("from_bank", "From Bank (top 7 + Other)", lambda a: a["from_bank"]),
    ]:
        base_cat = [getter(a) for a in baseline]
        curr_cat = [getter(a) for a in current]
        psi, categories = _psi_categorical(base_cat, curr_cat)
        categorical_rows.append(
            {
                "feature": key,
                "label": label,
                "available": psi is not None,
                "psi": round(psi, 6) if psi is not None else None,
                "interpretation": _interpret_psi(psi),
                "categories": categories[:6],
                "reason": None if psi is not None else "At least 5 alerts per window are needed.",
            }
        )
    return numeric_rows, categorical_rows


def _comparison(
    store: SentinelxStore, baseline: dict[str, Any], current: dict[str, Any], threshold: float
) -> dict[str, Any]:
    base_stats = baseline["stats"]
    curr_stats = current["stats"]
    base_alerts, curr_alerts = baseline["alerts"], current["alerts"]
    alerts_out: list[dict[str, Any]] = []

    if base_stats["n"] == 0 or curr_stats["n"] == 0:
        numeric, categorical = [], []
        drift_available = False
        drift_reason = "Drift requires alerts in both windows."
    else:
        numeric, categorical = _drift_for_features(base_alerts, curr_alerts)
        drift_available = any(row["available"] for row in numeric)
        drift_reason = None if drift_available else "Drift requires at least 5 alerts per window."

    pair = f"{baseline['label']} → {current['label']}"

    for row in numeric:
        if not row["available"]:
            continue
        psi = row["psi"]
        if psi >= 0.25:
            alerts_out.append(
                {
                    "code": f"PSI_{row['feature'].upper()}",
                    "severity": "high",
                    "title": f"Significant shift in {row['label']}",
                    "detail": f"PSI {psi:.3f} versus baseline (threshold ≥ 0.25); mean moved {row['mean_delta_pct']:+.1f}%.",
                    "evidence": {"feature": row["feature"], "psi": psi, "ks_pvalue": row["ks_pvalue"], "ks_statistic": row["ks_statistic"]},
                    "recommended_action": "Review feature pipeline and recent alert composition before relying on this window's ranking.",
                    "window_pair": pair,
                }
            )
        elif psi >= 0.1:
            alerts_out.append(
                {
                    "code": f"PSI_{row['feature'].upper()}",
                    "severity": "medium",
                    "title": f"Moderate shift in {row['label']}",
                    "detail": f"PSI {psi:.3f} versus baseline (≥ 0.10 is moderate); mean moved {row['mean_delta_pct']:+.1f}%.",
                    "evidence": {"feature": row["feature"], "psi": psi, "ks_pvalue": row["ks_pvalue"], "ks_statistic": row["ks_statistic"]},
                    "recommended_action": "Watch the next window and compare against full-population features when available.",
                    "window_pair": pair,
                }
            )
        elif row["ks_significant_005"] and row["ks_statistic"] >= 0.1:
            alerts_out.append(
                {
                    "code": f"KS_{row['feature'].upper()}",
                    "severity": "low",
                    "title": f"KS difference in {row['label']} without material PSI",
                    "detail": f"KS {row['ks_statistic']:.3f} (p={row['ks_pvalue']:.4f}) but PSI {psi:.3f} remains below 0.10.",
                    "evidence": {"feature": row["feature"], "psi": psi, "ks_pvalue": row["ks_pvalue"], "ks_statistic": row["ks_statistic"]},
                    "recommended_action": "Treat as a weak signal; no automatic threshold change is warranted.",
                    "window_pair": pair,
                }
            )

    for row in categorical:
        if not row["available"]:
            continue
        psi = row["psi"]
        if psi >= 0.25:
            severity, label_text = "high", "Significant"
        elif psi >= 0.1:
            severity, label_text = "medium", "Moderate"
        else:
            continue
        top_shift = row["categories"][0] if row["categories"] else None
        detail = f"PSI {psi:.3f} versus baseline."
        if top_shift:
            detail += (
                f" Largest share move: {top_shift['category']} "
                f"{top_shift['baseline_share'] * 100:.1f}% → {top_shift['current_share'] * 100:.1f}%."
            )
        alerts_out.append(
            {
                "code": f"PSI_{row['feature'].upper()}",
                "severity": severity,
                "title": f"{label_text} categorical shift in {row['label']}",
                "detail": detail,
                "evidence": {"feature": row["feature"], "psi": psi, "top_shift": top_shift},
                "recommended_action": "Inspect payment-rail or bank composition changes before interpreting score movement.",
                "window_pair": pair,
            }
        )

    if base_stats["n"] and curr_stats["n"]:
        volume_delta = curr_stats["n"] - base_stats["n"]
        volume_pct = volume_delta / base_stats["n"] * 100
        if abs(volume_pct) >= 25:
            alerts_out.append(
                {
                    "code": "ALERT_VOLUME",
                    "severity": "high" if abs(volume_pct) >= 60 else "medium",
                    "title": "Alert volume changed between windows",
                    "detail": f"Alerts moved from {base_stats['n']} to {curr_stats['n']} ({volume_pct:+.1f}%).",
                    "evidence": {"baseline_n": base_stats["n"], "current_n": curr_stats["n"], "delta_pct": round(volume_pct, 2)},
                    "recommended_action": "Confirm whether the change reflects calendar phase length, throughput, or alerting behaviour.",
                    "window_pair": pair,
                }
            )

        label_delta_pp = (curr_stats["label_rate"] - base_stats["label_rate"]) * 100
        if abs(label_delta_pp) >= 5:
            alerts_out.append(
                {
                    "code": "LABEL_RATE",
                    "severity": "high" if abs(label_delta_pp) >= 10 else "medium",
                    "title": "Observed laundering-label rate changed",
                    "detail": f"Label rate moved {base_stats['label_rate'] * 100:.1f}% → {curr_stats['label_rate'] * 100:.1f}% ({label_delta_pp:+.1f} pp).",
                    "evidence": {"baseline_rate": base_stats["label_rate"], "current_rate": curr_stats["label_rate"], "delta_pp": round(label_delta_pp, 2)},
                    "recommended_action": "Inspect the mix of labeled cases; this is cohort-label movement, not confirmed full-population concept drift.",
                    "window_pair": pair,
                }
            )

        mean_delta_pct = (
            (curr_stats["average_amount_paid"] - base_stats["average_amount_paid"])
            / base_stats["average_amount_paid"]
            * 100
            if base_stats["average_amount_paid"]
            else 0.0
        )
        if abs(mean_delta_pct) >= 25:
            alerts_out.append(
                {
                    "code": "AMOUNT_LEVEL",
                    "severity": "high" if abs(mean_delta_pct) >= 60 else "medium",
                    "title": "Average alert amount moved",
                    "detail": f"Mean Amount Paid moved {mean_delta_pct:+.1f}% ({base_stats['average_amount_paid']:,.2f} → {curr_stats['average_amount_paid']:,.2f}).",
                    "evidence": {"baseline_mean": base_stats["average_amount_paid"], "current_mean": curr_stats["average_amount_paid"], "delta_pct": round(mean_delta_pct, 2)},
                    "recommended_action": "Segment by payment format and amount band to locate the source of the level shift.",
                    "window_pair": pair,
                }
            )

    base_ap = base_stats["cohort_pr_auc"]
    curr_ap = curr_stats["cohort_pr_auc"]
    ap_change = (curr_ap - base_ap) if base_ap is not None and curr_ap is not None else None
    if ap_change is not None and ap_change <= -0.03:
        alerts_out.append(
            {
                "code": "PR_AUC_DROP",
                "severity": "high" if ap_change <= -0.08 else "medium",
                "title": "Cohort PR-AUC declined versus baseline",
                "detail": f"Cohort PR-AUC moved {base_ap:.3f} → {curr_ap:.3f} ({ap_change:+.3f}).",
                "evidence": {"baseline_pr_auc": base_ap, "current_pr_auc": curr_ap, "delta": round(ap_change, 6)},
                "recommended_action": "Do not treat this as full-test concept drift; investigate label mix and score distribution first.",
                "window_pair": pair,
            }
        )

    alerts_out.sort(key=lambda a: (SEVERITY_ORDER.get(a["severity"], 9), a["code"]))
    return {
        "baseline": baseline["label"],
        "current": current["label"],
        "metrics": {
            "alert_count": {"baseline": base_stats["n"], "current": curr_stats["n"], "delta": curr_stats["n"] - base_stats["n"]},
            "average_amount_paid": {
                "baseline": base_stats["average_amount_paid"],
                "current": curr_stats["average_amount_paid"],
                "delta_pct": round(
                    (curr_stats["average_amount_paid"] - base_stats["average_amount_paid"])
                    / base_stats["average_amount_paid"]
                    * 100,
                    2,
                )
                if base_stats["average_amount_paid"]
                else None,
            },
            "label_rate": {
                "baseline": base_stats["label_rate"],
                "current": curr_stats["label_rate"],
                "delta_pp": round((curr_stats["label_rate"] - base_stats["label_rate"]) * 100, 2)
                if base_stats["label_rate"] is not None and curr_stats["label_rate"] is not None
                else None,
            },
            "precision_at_threshold": {
                "threshold": threshold,
                "baseline": base_stats["performance_at_threshold"]["precision"],
                "current": curr_stats["performance_at_threshold"]["precision"],
            },
            "cohort_pr_auc": {"baseline": base_ap, "current": curr_ap, "delta": round(ap_change, 6) if ap_change is not None else None},
            "cohort_roc_auc": {
                "baseline": base_stats["cohort_roc_auc"],
                "current": curr_stats["cohort_roc_auc"],
            },
        },
        "drift_available": drift_available,
        "drift_reason": drift_reason,
        "numeric_drift": numeric,
        "categorical_drift": categorical,
        "alerts": alerts_out,
    }


def get_monitoring(
    store: SentinelxStore,
    *,
    preset: str = "thirds",
    w1_start: str | None = None,
    w1_end: str | None = None,
    w2_start: str | None = None,
    w2_end: str | None = None,
    w3_start: str | None = None,
    w3_end: str | None = None,
    threshold: float = HIGH_THRESHOLD_DEFAULT,
) -> dict[str, Any]:
    if not 95 <= threshold <= 100:
        raise ValueError("threshold must be between 95 and 100 for monitoring comparisons.")
    title, raw_windows = resolve_windows(
        store,
        preset,
        w1_start=w1_start,
        w1_end=w1_end,
        w2_start=w2_start,
        w2_end=w2_end,
        w3_start=w3_start,
        w3_end=w3_end,
    )
    windows: list[dict[str, Any]] = []
    for idx, raw in enumerate(raw_windows, start=1):
        windows.append(
            {
                "index": idx,
                "label": raw["label"],
                "start": raw["start"],
                "end": raw["end"],
                "selection": raw["selection"],
                "stats": _window_stats(raw["alerts"], threshold),
                "alerts": raw["alerts"],
            }
        )

    overlap_warnings: list[str] = []
    for i in range(len(windows)):
        for j in range(i + 1, len(windows)):
            a_start, a_end = windows[i]["start"], windows[i]["end"]
            b_start, b_end = windows[j]["start"], windows[j]["end"]
            if a_start and a_end and b_start and b_end:
                a_start_ms, a_end_ms = _parse_day(a_start), _parse_day(a_end, end=True)
                b_start_ms, b_end_ms = _parse_day(b_start), _parse_day(b_end, end=True)
                if max(a_start_ms, b_start_ms) <= min(a_end_ms, b_end_ms):
                    overlap_warnings.append(
                        f"{windows[i]['label']} and {windows[j]['label']} overlap in time; interpret drift with caution."
                    )

    comparisons: list[dict[str, Any]] = []
    all_alerts: list[dict[str, Any]] = []
    baseline = windows[0]
    for current in windows[1:]:
        comparison = _comparison(store, baseline, current, threshold)
        comparisons.append(comparison)
        all_alerts.extend(comparison["alerts"])

    max_severity = None
    for alert in all_alerts:
        sev = alert["severity"]
        if max_severity is None or SEVERITY_ORDER[sev] < SEVERITY_ORDER[max_severity]:
            max_severity = sev
    if max_severity == "high":
        status = "action_required"
    elif max_severity in {"medium", "low"}:
        status = "review"
    else:
        status = "stable"

    limitations = [
        "All statistics describe the 2,000 supplied top-alert records, not the full transaction population.",
        "Drift is computed on observable alert fields (Amount Paid, Amount Received, supplied risk score, alert hour, payment format, From Bank), not the 53 engineered model features.",
        "Laundering labels are treated as observed final labels; delayed outcome maturity and feedback lag cannot be measured from the supplied artifact.",
        "Alert rate is 100% within every window because the cohort contains only alerts; incoming/outgoing flags are not present.",
        "Cohort PR/ROC AUC values are supplementary window diagnostics, not replacements for the exported full-test metrics.",
    ]

    public_windows = [
        {k: v for k, v in window.items() if k != "alerts"} for window in windows
    ]
    return {
        "preset": preset,
        "preset_label": title,
        "generated_at": utc_now(),
        "threshold": threshold,
        "baseline_label": baseline["label"],
        "windows": public_windows,
        "comparisons": comparisons,
        "alerts": all_alerts,
        "alert_count": len(all_alerts),
        "high_alert_count": sum(1 for a in all_alerts if a["severity"] == "high"),
        "status": status,
        "overlap_warnings": overlap_warnings,
        "limitations": limitations,
        "field_availability": {
            "alert_count": True,
            "alert_rate_full_population": False,
            "incoming_outgoing_counts": False,
            "payment_format_distribution": True,
            "cohort_label_rate": True,
            "cohort_performance": True,
            "observable_field_drift": True,
            "engineered_feature_drift": False,
            "concept_drift_full_population": False,
            "delayed_outcome_maturity": False,
        },
    }


def save_snapshot(store: SentinelxStore, payload: dict[str, Any]) -> dict[str, Any]:
    preset = payload.get("preset", "thirds")
    label = clean_text(payload.get("label"), field="label", max_length=120) or "Manual observation"
    note = clean_text(payload.get("note"), field="note", max_length=1000)
    actor = clean_actor(payload.get("actor"))
    threshold = float(payload.get("threshold", HIGH_THRESHOLD_DEFAULT))
    keys = ("w1_start", "w1_end", "w2_start", "w2_end", "w3_start", "w3_end")
    config = {"preset": preset, **{k: payload.get(k) for k in keys if payload.get(k)}}
    result = get_monitoring(store, threshold=threshold, **config)
    # Public snapshot omits bulky per-alert lists inside windows while retaining derived statistics.
    stored_result = {**result}
    config["threshold"] = threshold
    now = utc_now()
    conn = get_connection()
    try:
        with conn:
            cursor = conn.execute(
                """
                INSERT INTO monitoring_snapshots (label, config, result, note, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    label,
                    json.dumps(config, ensure_ascii=True),
                    json.dumps(stored_result, ensure_ascii=True),
                    note,
                    now,
                ),
            )
            snapshot_id = int(cursor.lastrowid)
    finally:
        conn.close()
    return {
        "id": snapshot_id,
        "label": label,
        "config": config,
        "note": note,
        "actor": actor,
        "created_at": now,
        "status": result["status"],
        "preset": preset,
        "preset_label": result["preset_label"],
        "alert_count": result["alert_count"],
        "high_alert_count": result["high_alert_count"],
        "window_count": len(result["windows"]),
        "result": result,
    }


def list_snapshots(store: SentinelxStore, limit: int = 20) -> dict[str, Any]:
    if not 1 <= limit <= 50:
        raise ValueError("limit must be between 1 and 50.")
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, label, config, result, note, created_at FROM monitoring_snapshots ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    finally:
        conn.close()
    items = []
    for row in rows:
        result = json.loads(row["result"])
        items.append(
            {
                "id": row["id"],
                "label": row["label"],
                "config": json.loads(row["config"]),
                "note": row["note"],
                "created_at": row["created_at"],
                "status": result.get("status"),
                "preset": result.get("preset"),
                "preset_label": result.get("preset_label"),
                "alert_count": result.get("alert_count"),
                "high_alert_count": result.get("high_alert_count"),
                "window_count": len(result.get("windows", [])),
                "window_labels": [w.get("label") for w in result.get("windows", [])],
            }
        )
    return {"items": items, "total": len(items), "limit": limit}


def get_snapshot(snapshot_id: int) -> dict[str, Any] | None:
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT id, label, config, result, note, created_at FROM monitoring_snapshots WHERE id = ?",
            (snapshot_id,),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return None
    return {
        "id": row["id"],
        "label": row["label"],
        "config": json.loads(row["config"]),
        "note": row["note"],
        "created_at": row["created_at"],
        "result": json.loads(row["result"]),
    }
