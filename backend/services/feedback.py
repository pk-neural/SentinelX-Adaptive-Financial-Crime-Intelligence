from __future__ import annotations

import json
import re
import sqlite3
from typing import Any

from backend.config import HIGH_THRESHOLD_DEFAULT
from backend.db import get_connection, log_audit, utc_now
from backend.services.detection import enrich_alert
from backend.store import DECISION_ENUM, SentinelxStore

CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class FeedbackExistsError(Exception):
    def __init__(self, existing: dict[str, Any]) -> None:
        super().__init__("Feedback already exists for this alert.")
        self.existing = existing


def clean_text(value: str | None, *, field: str, max_length: int, required: bool = False) -> str:
    text = CONTROL_CHARS.sub("", value or "").replace("\r\n", "\n").replace("\r", "\n")
    text = "\n".join(line.rstrip() for line in text.split("\n")).strip()
    if required and not text:
        raise ValueError(f"{field} is required.")
    if len(text) > max_length:
        raise ValueError(f"{field} must be at most {max_length} characters.")
    return text


def clean_actor(value: str | None, *, default: str = "anonymous-analyst") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._ -]", "", value or "").strip()
    cleaned = re.sub(r"\s+", " ", cleaned)[:40].strip()
    return cleaned or default


def _feedback_from_row(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "transaction_id": row["transaction_id"],
        "case_ref": row["case_ref"],
        "decision": row["decision"],
        "notes": row["notes"],
        "reviewer_id": row["reviewer_id"],
        "model_score": row["model_score"],
        "model_prediction": row["model_prediction"],
        "is_laundering": row["is_laundering"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _validate_decision(decision: str) -> str:
    if decision not in DECISION_ENUM:
        raise ValueError(f"decision must be one of: {', '.join(DECISION_ENUM)}.")
    return decision


def get_feedback(transaction_id: str) -> dict[str, Any] | None:
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM feedback WHERE transaction_id = ?", (transaction_id.upper(),)
        ).fetchone()
        return _feedback_from_row(row) if row else None
    finally:
        conn.close()


def create_feedback(
    store: SentinelxStore,
    *,
    transaction_id: str,
    decision: str,
    notes: str | None = None,
    reviewer_id: str | None = None,
) -> dict[str, Any]:
    tx = transaction_id.upper()
    alert = store.alerts_by_id.get(tx)
    if not alert:
        raise LookupError(f"Alert '{transaction_id}' was not found.")
    decision = _validate_decision(decision)
    notes_clean = clean_text(notes, field="notes", max_length=4000)
    actor = clean_actor(reviewer_id)
    enriched = enrich_alert(store, alert, high=HIGH_THRESHOLD_DEFAULT)
    now = utc_now()

    conn = get_connection()
    try:
        existing = conn.execute(
            "SELECT * FROM feedback WHERE transaction_id = ?", (tx,)
        ).fetchone()
        if existing:
            raise FeedbackExistsError(_feedback_from_row(existing))
        with conn:
            conn.execute(
                """
                INSERT INTO feedback (
                    transaction_id, case_ref, decision, notes, reviewer_id,
                    model_score, model_prediction, is_laundering, created_at, updated_at
                ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tx,
                    decision,
                    notes_clean,
                    actor,
                    enriched["risk_score"],
                    enriched["model_prediction"],
                    enriched["is_laundering"],
                    now,
                    now,
                ),
            )
            log_audit(
                conn,
                entity_type="feedback",
                entity_id=tx,
                action="submitted",
                actor=actor,
                details={
                    "decision": decision,
                    "model_score": enriched["risk_score"],
                    "model_prediction": enriched["model_prediction"],
                },
                created_at=now,
            )
        row = conn.execute("SELECT * FROM feedback WHERE transaction_id = ?", (tx,)).fetchone()
        return _feedback_from_row(row)
    finally:
        conn.close()


def update_feedback(
    store: SentinelxStore,
    transaction_id: str,
    *,
    decision: str | None = None,
    notes: str | None = None,
    reviewer_id: str | None = None,
) -> dict[str, Any]:
    tx = transaction_id.upper()
    if tx not in store.alerts_by_id:
        raise LookupError(f"Alert '{transaction_id}' was not found.")
    conn = get_connection()
    try:
        existing = conn.execute(
            "SELECT * FROM feedback WHERE transaction_id = ?", (tx,)
        ).fetchone()
        if not existing:
            raise LookupError(f"No feedback exists for alert '{transaction_id}'.")
        previous = _feedback_from_row(existing)
        new_decision = _validate_decision(decision) if decision is not None else previous["decision"]
        new_notes = (
            clean_text(notes, field="notes", max_length=4000)
            if notes is not None
            else previous["notes"]
        )
        actor = clean_actor(reviewer_id) if reviewer_id is not None else previous["reviewer_id"]
        if new_decision == previous["decision"] and new_notes == previous["notes"] and actor == previous["reviewer_id"]:
            return previous
        now = utc_now()
        with conn:
            conn.execute(
                """
                UPDATE feedback
                SET decision = ?, notes = ?, reviewer_id = ?, updated_at = ?
                WHERE transaction_id = ?
                """,
                (new_decision, new_notes, actor, now, tx),
            )
            log_audit(
                conn,
                entity_type="feedback",
                entity_id=tx,
                action="updated",
                actor=actor,
                details={
                    "previous_decision": previous["decision"],
                    "decision": new_decision,
                    "notes_changed": new_notes != previous["notes"],
                },
                created_at=now,
            )
        row = conn.execute("SELECT * FROM feedback WHERE transaction_id = ?", (tx,)).fetchone()
        return _feedback_from_row(row)
    finally:
        conn.close()


def list_feedback(
    *,
    decision: str | None = None,
    q: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> dict[str, Any]:
    if decision and decision not in DECISION_ENUM:
        raise ValueError(f"decision must be one of: {', '.join(DECISION_ENUM)}.")
    if not 1 <= limit <= 100:
        raise ValueError("limit must be between 1 and 100.")
    if offset < 0:
        raise ValueError("offset cannot be negative.")
    clauses: list[str] = []
    params: list[Any] = []
    if decision:
        clauses.append("decision = ?")
        params.append(decision)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        clauses.append(
            "(transaction_id LIKE ? OR case_ref LIKE ? OR reviewer_id LIKE ? OR notes LIKE ?)"
        )
        params.extend([needle, needle, needle, needle])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    conn = get_connection()
    try:
        total = conn.execute(f"SELECT COUNT(*) AS c FROM feedback {where}", params).fetchone()["c"]
        rows = conn.execute(
            f"SELECT * FROM feedback {where} ORDER BY updated_at DESC, transaction_id ASC LIMIT ? OFFSET ?",
            [*params, limit, offset],
        ).fetchall()
        return {
            "items": [_feedback_from_row(r) for r in rows],
            "total": int(total),
            "limit": limit,
            "offset": offset,
        }
    finally:
        conn.close()


def feedback_analytics(store: SentinelxStore) -> dict[str, Any]:
    conn = get_connection()
    try:
        rows = [_feedback_from_row(r) for r in conn.execute("SELECT * FROM feedback").fetchall()]
    finally:
        conn.close()

    total_alerts = len(store.alerts)
    cohort_positives = sum(a["is_laundering"] for a in store.alerts)
    counts = {decision: 0 for decision in DECISION_ENUM}
    reviewers: dict[str, dict[str, int]] = {}
    decisive = 0
    agree = 0
    dismissed_positives = 0
    cleared_negatives = 0
    promoted = 0
    cleared_flagged = 0
    reviewed_positives = 0
    reviewed_negatives = 0

    for row in rows:
        counts[row["decision"]] += 1
        rev = reviewers.setdefault(
            row["reviewer_id"],
            {"reviewer_id": row["reviewer_id"], "total": 0, "suspicious": 0, "likely_legitimate": 0, "needs_review": 0},
        )
        rev["total"] += 1
        rev[row["decision"]] += 1
        label = row["is_laundering"]
        flagged = row["model_prediction"] == "flagged"
        if label == 1:
            reviewed_positives += 1
        else:
            reviewed_negatives += 1
        if row["decision"] == "suspicious":
            decisive += 1
            if label == 1:
                agree += 1
            if not flagged:
                promoted += 1
        elif row["decision"] == "likely_legitimate":
            decisive += 1
            if label == 0:
                agree += 1
            else:
                dismissed_positives += 1
            if flagged:
                cleared_flagged += 1
            if label == 0:
                cleared_negatives += 1

    reviewed = len(rows)
    return {
        "total_alerts": total_alerts,
        "reviewed": reviewed,
        "unreviewed": total_alerts - reviewed,
        "completion_rate": round(reviewed / total_alerts, 6) if total_alerts else 0.0,
        "decisions": counts,
        "needs_review": counts["needs_review"],
        "cohort_positives": cohort_positives,
        "reviewed_label_positives": reviewed_positives,
        "reviewed_label_negatives": reviewed_negatives,
        "label_coverage": round(reviewed_positives / cohort_positives, 6) if cohort_positives else 0.0,
        "human_label_evaluation": {
            "decisive_reviews": decisive,
            "agreements": agree,
            "disagreements": decisive - agree,
            "agreement_rate": round(agree / decisive, 6) if decisive else None,
            "dismissed_labeled_positives": dismissed_positives,
            "cleared_labeled_negatives": cleared_negatives,
            "note": "Label agreement is computed only on submitted decisive reviews against the supplied Is Laundering field; it is not a substitute for delayed-outcome monitoring.",
        },
        "model_human_overlap": {
            "flagged_cleared_likely_legitimate": cleared_flagged,
            "not_flagged_promoted_suspicious": promoted,
            "note": "Operational flag = supplied risk_score at or above the default high threshold (99.0).",
        },
        "by_reviewer": sorted(reviewers.values(), key=lambda r: (-r["total"], r["reviewer_id"])),
        "recent": sorted(rows, key=lambda r: r["updated_at"], reverse=True)[:5],
    }


def list_audit(
    *,
    entity_type: str | None = None,
    entity_id: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> dict[str, Any]:
    if not 1 <= limit <= 200:
        raise ValueError("limit must be between 1 and 200.")
    if offset < 0:
        raise ValueError("offset cannot be negative.")
    clauses: list[str] = []
    params: list[Any] = []
    if entity_type:
        clauses.append("entity_type = ?")
        params.append(entity_type)
    if entity_id:
        clauses.append("entity_id = ?")
        params.append(entity_id.upper())
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    conn = get_connection()
    try:
        total = conn.execute(f"SELECT COUNT(*) AS c FROM audit_log {where}", params).fetchone()["c"]
        rows = conn.execute(
            f"SELECT * FROM audit_log {where} ORDER BY id DESC LIMIT ? OFFSET ?",
            [*params, limit, offset],
        ).fetchall()
        items = [
            {
                "id": row["id"],
                "entity_type": row["entity_type"],
                "entity_id": row["entity_id"],
                "action": row["action"],
                "actor": row["actor"],
                "details": json.loads(row["details"] or "{}"),
                "created_at": row["created_at"],
            }
            for row in rows
        ]
        return {"items": items, "total": int(total), "limit": limit, "offset": offset}
    finally:
        conn.close()
