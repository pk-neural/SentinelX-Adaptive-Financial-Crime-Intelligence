from __future__ import annotations

import csv
import io
from datetime import datetime, timezone
from typing import Any

import numpy as np

from backend.config import HIGH_THRESHOLD_DEFAULT, MEDIUM_THRESHOLD_DEFAULT
from backend.store import SentinelxStore

SORT_OPTIONS = {
    "risk_desc": ("risk_score", True),
    "risk_asc": ("risk_score", False),
    "time_desc": ("timestamp_ms", True),
    "time_asc": ("timestamp_ms", False),
    "amount_desc": ("amount_paid", True),
    "amount_asc": ("amount_paid", False),
}


def _parse_day(value: str | None, end: bool = False) -> int | None:
    if not value:
        return None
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
        raise ValueError(f"Invalid date '{value}'. Use YYYY-MM-DD or ISO-8601.") from exc
    return int(dt.timestamp() * 1000)


def _parse_risk(value: float | None, name: str) -> float | None:
    if value is None:
        return None
    if not 0 <= value <= 100:
        raise ValueError(f"{name} must be between 0 and 100.")
    return float(value)


def enrich_alert(
    store: SentinelxStore,
    alert: dict[str, Any],
    high: float = HIGH_THRESHOLD_DEFAULT,
    medium: float = MEDIUM_THRESHOLD_DEFAULT,
) -> dict[str, Any]:
    return {
        **alert,
        "risk_category": store.risk_category(alert["risk_score"], high=high, medium=medium),
        "rank": store.rank_by_id[alert["id"]],
        "model_prediction": "flagged" if alert["risk_score"] >= high else "not_flagged",
    }


def filter_alerts(
    store: SentinelxStore,
    *,
    q: str | None = None,
    bank: str | None = None,
    from_bank: str | None = None,
    to_bank: str | None = None,
    payment_format: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    risk_min: float | None = None,
    risk_max: float | None = None,
    priority: str | None = None,
    sort: str = "risk_desc",
    high: float = HIGH_THRESHOLD_DEFAULT,
    medium: float = MEDIUM_THRESHOLD_DEFAULT,
) -> list[dict[str, Any]]:
    if sort not in SORT_OPTIONS:
        raise ValueError(f"Unsupported sort '{sort}'. Choose one of: {', '.join(SORT_OPTIONS)}.")
    if priority and priority not in {"high", "medium", "low"}:
        raise ValueError("priority must be high, medium or low.")
    risk_min = _parse_risk(risk_min, "risk_min")
    risk_max = _parse_risk(risk_max, "risk_max")
    if risk_min is not None and risk_max is not None and risk_min > risk_max:
        raise ValueError("risk_min cannot be greater than risk_max.")
    start_ms = _parse_day(date_from, end=False)
    end_ms = _parse_day(date_to, end=True)
    if start_ms is not None and end_ms is not None and start_ms > end_ms:
        raise ValueError("date_from cannot be after date_to.")

    needle = (q or "").strip().lower()
    bank_value = (bank or "").strip()
    from_value = (from_bank or "").strip()
    to_value = (to_bank or "").strip()
    format_value = (payment_format or "").strip()

    results: list[dict[str, Any]] = []
    for alert in store.alerts:
        if needle:
            haystack = " ".join(
                [
                    alert["id"],
                    alert["sender_account"],
                    alert["receiver_account"],
                    alert["from_bank"],
                    alert["to_bank"],
                    alert["payment_format"],
                    alert["label"],
                ]
            ).lower()
            if needle not in haystack:
                continue
        if bank_value and bank_value not in (alert["from_bank"], alert["to_bank"]):
            continue
        if from_value and alert["from_bank"] != from_value:
            continue
        if to_value and alert["to_bank"] != to_value:
            continue
        if format_value and alert["payment_format"] != format_value:
            continue
        if start_ms is not None and alert["timestamp_ms"] < start_ms:
            continue
        if end_ms is not None and alert["timestamp_ms"] > end_ms:
            continue
        if risk_min is not None and alert["risk_score"] < risk_min:
            continue
        if risk_max is not None and alert["risk_score"] > risk_max:
            continue
        if priority and store.risk_category(alert["risk_score"], high=high, medium=medium) != priority:
            continue
        results.append(alert)

    field, reverse = SORT_OPTIONS[sort]
    results.sort(key=lambda a: (a[field], a["id"]), reverse=reverse)
    return results


def summarize_alerts(alerts: list[dict[str, Any]]) -> dict[str, Any]:
    if not alerts:
        return {
            "count": 0,
            "positives": 0,
            "label_rate": 0.0,
            "avg_risk": None,
            "max_risk": None,
            "total_amount": 0.0,
        }
    positives = sum(a["is_laundering"] for a in alerts)
    return {
        "count": len(alerts),
        "positives": positives,
        "label_rate": round(positives / len(alerts), 6),
        "avg_risk": round(sum(a["risk_score"] for a in alerts) / len(alerts), 4),
        "max_risk": max(a["risk_score"] for a in alerts),
        "total_amount": round(sum(a["amount_paid"] for a in alerts), 2),
    }


def query_alerts(
    store: SentinelxStore,
    *,
    q: str | None = None,
    bank: str | None = None,
    from_bank: str | None = None,
    to_bank: str | None = None,
    payment_format: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    risk_min: float | None = None,
    risk_max: float | None = None,
    priority: str | None = None,
    sort: str = "risk_desc",
    page: int = 1,
    page_size: int = 25,
    high: float = HIGH_THRESHOLD_DEFAULT,
    medium: float = MEDIUM_THRESHOLD_DEFAULT,
) -> dict[str, Any]:
    if page < 1:
        raise ValueError("page must be at least 1.")
    if not 1 <= page_size <= 100:
        raise ValueError("page_size must be between 1 and 100.")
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
    total = len(filtered)
    total_pages = max(1, int(np.ceil(total / page_size)))
    safe_page = min(page, total_pages)
    start = (safe_page - 1) * page_size
    items = [
        enrich_alert(store, alert, high=high, medium=medium)
        for alert in filtered[start : start + page_size]
    ]
    return {
        "items": items,
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "summary": summarize_alerts(filtered),
        "sort": sort,
        "thresholds": {"high": high, "medium": medium},
    }


def get_alert(store: SentinelxStore, alert_id: str) -> dict[str, Any] | None:
    alert = store.alerts_by_id.get(alert_id.upper())
    if not alert:
        return None
    return enrich_alert(store, alert)


def get_facets(store: SentinelxStore) -> dict[str, Any]:
    banks_from = sorted({a["from_bank"] for a in store.alerts})
    banks_to = sorted({a["to_bank"] for a in store.alerts})
    banks = sorted(set(banks_from) | set(banks_to))
    formats = sorted({a["payment_format"] for a in store.alerts})
    risk_values = [a["risk_score"] for a in store.alerts]
    timestamps = [a["timestamp"] for a in store.alerts]
    histogram = []
    edges = np.linspace(95.0, 100.0, 21)
    for i in range(len(edges) - 1):
        lo, hi = float(edges[i]), float(edges[i + 1])
        if i == len(edges) - 2:
            bucket = [a for a in store.alerts if lo <= a["risk_score"] <= hi]
        else:
            bucket = [a for a in store.alerts if lo <= a["risk_score"] < hi]
        histogram.append(
            {
                "bin_start": round(lo, 2),
                "bin_end": round(hi, 2),
                "count": len(bucket),
                "positives": sum(a["is_laundering"] for a in bucket),
            }
        )
    positive_formats = {
        fmt: sum(1 for a in store.alerts if a["payment_format"] == fmt and a["is_laundering"])
        for fmt in formats
    }
    return {
        "banks_from": banks_from,
        "banks_to": banks_to,
        "banks": banks,
        "payment_formats": formats,
        "payment_format_counts": {
            fmt: {
                "total": sum(1 for a in store.alerts if a["payment_format"] == fmt),
                "positives": positive_formats[fmt],
            }
            for fmt in formats
        },
        "date_min": min(timestamps),
        "date_max": max(timestamps),
        "risk_min": min(risk_values),
        "risk_max": max(risk_values),
        "risk_histogram": histogram,
        "label_counts": {
            "laundering": sum(a["is_laundering"] for a in store.alerts),
            "not_labeled_laundering": sum(1 - a["is_laundering"] for a in store.alerts),
        },
        "total_alerts": len(store.alerts),
    }


def alerts_to_csv(alerts: list[dict[str, Any]]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "Alert ID",
            "Source Row",
            "Timestamp",
            "From Bank",
            "Account",
            "To Bank",
            "Account.1",
            "Amount Paid",
            "Amount Received",
            "Payment Format",
            "Is Laundering",
            "risk_score",
            "Risk Category",
            "Rank",
        ]
    )
    for alert in alerts:
        writer.writerow(
            [
                alert["id"],
                alert["source_row"],
                alert["timestamp"],
                alert["from_bank"],
                alert["sender_account"],
                alert["to_bank"],
                alert["receiver_account"],
                f"{alert['amount_paid']:.2f}",
                f"{alert['amount_received']:.2f}",
                alert["payment_format"],
                alert["is_laundering"],
                f"{alert['risk_score']:.2f}",
                alert.get("risk_category", ""),
                alert.get("rank", ""),
            ]
        )
    return buffer.getvalue()
