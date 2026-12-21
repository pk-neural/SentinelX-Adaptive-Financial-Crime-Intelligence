from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any

from backend.db import get_connection, log_audit, utc_now
from backend.services.detection import enrich_alert
from backend.services.feedback import clean_actor, clean_text
from backend.store import SentinelxStore

CASE_STATUSES = ("open", "in_review", "escalated", "closed")
CASE_PRIORITIES = ("low", "medium", "high", "critical")
EVIDENCE_TYPES = ("alert", "graph", "metric", "policy", "note", "external")


def _normalize_ref(case_ref: str) -> str:
    return case_ref.strip().upper()


def _validate_status(status: str) -> str:
    if status not in CASE_STATUSES:
        raise ValueError(f"status must be one of: {', '.join(CASE_STATUSES)}.")
    return status


def _validate_priority(priority: str) -> str:
    if priority not in CASE_PRIORITIES:
        raise ValueError(f"priority must be one of: {', '.join(CASE_PRIORITIES)}.")
    return priority


def _validate_evidence_type(evidence_type: str) -> str:
    if evidence_type not in EVIDENCE_TYPES:
        raise ValueError(f"evidence_type must be one of: {', '.join(EVIDENCE_TYPES)}.")
    return evidence_type


def _case_summary(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "case_ref": row["case_ref"],
        "title": row["title"],
        "status": row["status"],
        "priority": row["priority"],
        "assignee": row["assignee"],
        "description": row["description"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "closed_at": row["closed_at"],
        "transaction_count": row["transaction_count"] if "transaction_count" in row.keys() else None,
        "note_count": row["note_count"] if "note_count" in row.keys() else None,
        "evidence_count": row["evidence_count"] if "evidence_count" in row.keys() else None,
    }


def _case_exists(conn: sqlite3.Connection, ref: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM cases WHERE case_ref = ?", (ref,)).fetchone()


def create_case(store: SentinelxStore, payload: dict[str, Any]) -> dict[str, Any]:
    title = clean_text(payload.get("title"), field="title", max_length=140, required=True)
    if len(title) < 3:
        raise ValueError("title must be at least 3 characters.")
    description = clean_text(payload.get("description"), field="description", max_length=2000)
    priority = _validate_priority(payload.get("priority", "medium"))
    status = _validate_status(payload.get("status", "open"))
    assignee = clean_actor(payload.get("assignee"), default="")
    actor = clean_actor(payload.get("created_by"), default="anonymous-analyst")
    raw_tx = payload.get("transaction_ids") or []
    if not isinstance(raw_tx, list) or len(raw_tx) > 20:
        raise ValueError("transaction_ids must be a list of at most 20 alert IDs.")
    tx_ids: list[str] = []
    for value in raw_tx:
        tx = str(value).strip().upper()
        if tx not in store.alerts_by_id:
            raise ValueError(f"Alert '{value}' was not found.")
        if tx not in tx_ids:
            tx_ids.append(tx)

    now = utc_now()
    conn = get_connection()
    try:
        with conn:
            placeholder = f"PENDING-{uuid.uuid4().hex}"
            cursor = conn.execute(
                """
                INSERT INTO cases (case_ref, title, status, priority, assignee, description, created_at, updated_at, closed_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    placeholder,
                    title,
                    status,
                    priority,
                    assignee,
                    description,
                    now,
                    now,
                    now if status == "closed" else None,
                ),
            )
            case_id = int(cursor.lastrowid)
            case_ref = f"SX-CASE-{case_id:04d}"
            conn.execute("UPDATE cases SET case_ref = ? WHERE id = ?", (case_ref, case_id))
            for tx in tx_ids:
                conn.execute(
                    "INSERT INTO case_transactions (case_ref, transaction_id, added_at) VALUES (?, ?, ?)",
                    (case_ref, tx, now),
                )
                conn.execute(
                    "UPDATE feedback SET case_ref = ? WHERE transaction_id = ? AND case_ref IS NULL",
                    (case_ref, tx),
                )
            log_audit(
                conn,
                entity_type="case",
                entity_id=case_ref,
                action="created",
                actor=actor,
                details={"title": title, "priority": priority, "status": status, "transaction_ids": tx_ids},
                created_at=now,
            )
            for tx in tx_ids:
                conn.execute(
                    """
                    INSERT INTO audit_log (entity_type, entity_id, action, actor, details, created_at)
                    VALUES ('transaction', ?, 'linked_to_case', ?, ?, ?)
                    """,
                    (tx, actor, json.dumps({"case_ref": case_ref}), now),
                )
    finally:
        conn.close()
    return get_case(store, case_ref)  # type: ignore[return-value]


def _fetch_tx_rows(conn: sqlite3.Connection, case_ref: str) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT transaction_id, added_at FROM case_transactions WHERE case_ref = ? ORDER BY added_at ASC, transaction_id ASC",
        (case_ref,),
    ).fetchall()


def get_case(store: SentinelxStore, case_ref: str) -> dict[str, Any] | None:
    ref = _normalize_ref(case_ref)
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM cases WHERE case_ref = ?", (ref,)).fetchone()
        if not row:
            return None
        tx_rows = _fetch_tx_rows(conn, ref)
        notes = [
            dict(r)
            for r in conn.execute(
                "SELECT id, author, note, created_at FROM case_notes WHERE case_ref = ? ORDER BY id ASC",
                (ref,),
            ).fetchall()
        ]
        evidence = [
            dict(r)
            for r in conn.execute(
                "SELECT id, evidence_type, reference, description, created_at FROM case_evidence WHERE case_ref = ? ORDER BY id ASC",
                (ref,),
            ).fetchall()
        ]
        feedback_rows = [
            dict(r)
            for r in conn.execute(
                """
                SELECT f.transaction_id, f.decision, f.notes, f.reviewer_id, f.updated_at
                FROM feedback f JOIN case_transactions ct ON ct.transaction_id = f.transaction_id
                WHERE ct.case_ref = ? ORDER BY f.updated_at DESC
                """,
                (ref,),
            ).fetchall()
        ]
        audit = [
            {
                "id": r["id"],
                "entity_type": r["entity_type"],
                "entity_id": r["entity_id"],
                "action": r["action"],
                "actor": r["actor"],
                "details": json.loads(r["details"] or "{}"),
                "created_at": r["created_at"],
            }
            for r in conn.execute(
                "SELECT * FROM audit_log WHERE entity_type = 'case' AND entity_id = ? ORDER BY id DESC",
                (ref,),
            ).fetchall()
        ]
    finally:
        conn.close()

    transactions = []
    for tx_row in tx_rows:
        alert = store.alerts_by_id.get(tx_row["transaction_id"])
        if not alert:
            continue
        enriched = enrich_alert(store, alert)
        edge = store.edge_by_pair.get((alert["sender_account"], alert["receiver_account"]))
        transactions.append(
            {
                **enriched,
                "added_at": tx_row["added_at"],
                "graph_edge": {
                    "tx_count": edge["tx_count"],
                    "total_amt": edge["total_amt"],
                    "max_risk": edge["max_risk"],
                    "on_cycle": any(
                        (e["source"], e["target"]) == (alert["sender_account"], alert["receiver_account"])
                        and c["complete"]
                        for c in store.cycles
                        for e in c["edges"]
                    ),
                }
                if edge
                else None,
            }
        )

    summary = {
        **_case_summary(row),
        "transaction_count": len(transactions),
        "note_count": len(notes),
        "evidence_count": len(evidence),
    }
    return {
        **summary,
        "transactions": transactions,
        "notes": notes,
        "evidence": evidence,
        "feedback": feedback_rows,
        "audit": audit,
    }


def list_cases(
    store: SentinelxStore,
    *,
    status: str | None = None,
    priority: str | None = None,
    q: str | None = None,
    transaction_id: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> dict[str, Any]:
    if status:
        _validate_status(status)
    if priority:
        _validate_priority(priority)
    if not 1 <= limit <= 100:
        raise ValueError("limit must be between 1 and 100.")
    if offset < 0:
        raise ValueError("offset cannot be negative.")
    clauses: list[str] = []
    params: list[Any] = []
    if status:
        clauses.append("c.status = ?")
        params.append(status)
    if priority:
        clauses.append("c.priority = ?")
        params.append(priority)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        clauses.append("(c.title LIKE ? OR c.case_ref LIKE ? OR c.assignee LIKE ? OR c.description LIKE ?)")
        params.extend([needle, needle, needle, needle])
    if transaction_id:
        clauses.append(
            "EXISTS (SELECT 1 FROM case_transactions ct WHERE ct.case_ref = c.case_ref AND ct.transaction_id = ?)"
        )
        params.append(transaction_id.upper())
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    conn = get_connection()
    try:
        total = conn.execute(f"SELECT COUNT(*) AS c FROM cases c {where}", params).fetchone()["c"]
        rows = conn.execute(
            f"""
            SELECT c.*,
                (SELECT COUNT(*) FROM case_transactions ct WHERE ct.case_ref = c.case_ref) AS transaction_count,
                (SELECT COUNT(*) FROM case_notes cn WHERE cn.case_ref = c.case_ref) AS note_count,
                (SELECT COUNT(*) FROM case_evidence ce WHERE ce.case_ref = c.case_ref) AS evidence_count
            FROM cases c
            {where}
            ORDER BY c.updated_at DESC, c.id DESC
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        ).fetchall()
        all_rows = conn.execute(
            "SELECT status, COUNT(*) AS c FROM cases GROUP BY status"
        ).fetchall()
    finally:
        conn.close()
    status_counts = {row["status"]: int(row["c"]) for row in all_rows}
    return {
        "items": [_case_summary(row) for row in rows],
        "total": int(total),
        "limit": limit,
        "offset": offset,
        "status_counts": {status_name: status_counts.get(status_name, 0) for status_name in CASE_STATUSES},
        "total_cases": sum(status_counts.values()),
    }


def update_case(
    store: SentinelxStore, case_ref: str, payload: dict[str, Any]
) -> dict[str, Any]:
    ref = _normalize_ref(case_ref)
    allowed = {"title", "status", "priority", "assignee", "description"}
    if not any(key in payload for key in allowed):
        raise ValueError("Provide at least one of: title, status, priority, assignee, description.")
    conn = get_connection()
    try:
        row = _case_exists(conn, ref)
        if not row:
            raise LookupError(f"Case '{case_ref}' was not found.")
        changes: dict[str, Any] = {}
        new_title = row["title"]
        new_status = row["status"]
        new_priority = row["priority"]
        new_assignee = row["assignee"]
        new_description = row["description"]
        new_closed_at = row["closed_at"]
        if "title" in payload:
            new_title = clean_text(payload["title"], field="title", max_length=140, required=True)
            if len(new_title) < 3:
                raise ValueError("title must be at least 3 characters.")
        if "status" in payload:
            new_status = _validate_status(payload["status"])
        if "priority" in payload:
            new_priority = _validate_priority(payload["priority"])
        if "assignee" in payload:
            new_assignee = clean_actor(payload.get("assignee"), default="")
        if "description" in payload:
            new_description = clean_text(payload.get("description"), field="description", max_length=2000)
        for key, old, new in [
            ("title", row["title"], new_title),
            ("status", row["status"], new_status),
            ("priority", row["priority"], new_priority),
            ("assignee", row["assignee"], new_assignee),
            ("description", row["description"], new_description),
        ]:
            if old != new:
                changes[key] = {"from": old, "to": new}
        if not changes:
            return get_case(store, ref)  # type: ignore[return-value]
        now = utc_now()
        if new_status == "closed" and row["status"] != "closed":
            new_closed_at = now
        elif new_status != "closed" and row["status"] == "closed":
            new_closed_at = None
        actor = clean_actor(payload.get("updated_by"), default="anonymous-analyst")
        with conn:
            conn.execute(
                """
                UPDATE cases
                SET title = ?, status = ?, priority = ?, assignee = ?, description = ?, closed_at = ?, updated_at = ?
                WHERE case_ref = ?
                """,
                (new_title, new_status, new_priority, new_assignee, new_description, new_closed_at, now, ref),
            )
            log_audit(
                conn,
                entity_type="case",
                entity_id=ref,
                action="status_changed" if "status" in changes else "updated",
                actor=actor,
                details={"changes": changes},
                created_at=now,
            )
    finally:
        conn.close()
    return get_case(store, ref)  # type: ignore[return-value]


def add_case_note(store: SentinelxStore, case_ref: str, payload: dict[str, Any]) -> dict[str, Any]:
    ref = _normalize_ref(case_ref)
    note = clean_text(payload.get("note"), field="note", max_length=2000, required=True)
    author = clean_actor(payload.get("author"), default="anonymous-analyst")
    now = utc_now()
    conn = get_connection()
    try:
        if not _case_exists(conn, ref):
            raise LookupError(f"Case '{case_ref}' was not found.")
        with conn:
            cursor = conn.execute(
                "INSERT INTO case_notes (case_ref, author, note, created_at) VALUES (?, ?, ?, ?)",
                (ref, author, note, now),
            )
            conn.execute("UPDATE cases SET updated_at = ? WHERE case_ref = ?", (now, ref))
            log_audit(
                conn,
                entity_type="case",
                entity_id=ref,
                action="note_added",
                actor=author,
                details={"note_id": int(cursor.lastrowid)},
                created_at=now,
            )
            note_id = int(cursor.lastrowid)
        row = conn.execute("SELECT id, author, note, created_at FROM case_notes WHERE id = ?", (note_id,)).fetchone()
    finally:
        conn.close()
    return dict(row)


def add_case_evidence(store: SentinelxStore, case_ref: str, payload: dict[str, Any]) -> dict[str, Any]:
    ref = _normalize_ref(case_ref)
    evidence_type = _validate_evidence_type(payload.get("evidence_type", "note"))
    reference = clean_text(payload.get("reference"), field="reference", max_length=160, required=True)
    description = clean_text(payload.get("description"), field="description", max_length=1000)
    actor = clean_actor(payload.get("author"), default="anonymous-analyst")
    now = utc_now()
    conn = get_connection()
    try:
        if not _case_exists(conn, ref):
            raise LookupError(f"Case '{case_ref}' was not found.")
        with conn:
            cursor = conn.execute(
                """
                INSERT INTO case_evidence (case_ref, evidence_type, reference, description, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (ref, evidence_type, reference, description, now),
            )
            conn.execute("UPDATE cases SET updated_at = ? WHERE case_ref = ?", (now, ref))
            log_audit(
                conn,
                entity_type="case",
                entity_id=ref,
                action="evidence_added",
                actor=actor,
                details={"evidence_id": int(cursor.lastrowid), "evidence_type": evidence_type, "reference": reference},
                created_at=now,
            )
            evidence_id = int(cursor.lastrowid)
        row = conn.execute(
            "SELECT id, evidence_type, reference, description, created_at FROM case_evidence WHERE id = ?",
            (evidence_id,),
        ).fetchone()
    finally:
        conn.close()
    return dict(row)


def add_case_transaction(store: SentinelxStore, case_ref: str, payload: dict[str, Any]) -> dict[str, Any]:
    ref = _normalize_ref(case_ref)
    tx = str(payload.get("transaction_id", "")).strip().upper()
    if tx not in store.alerts_by_id:
        raise ValueError(f"Alert '{payload.get('transaction_id')}' was not found.")
    actor = clean_actor(payload.get("author"), default="anonymous-analyst")
    now = utc_now()
    conn = get_connection()
    try:
        if not _case_exists(conn, ref):
            raise LookupError(f"Case '{case_ref}' was not found.")
        existing = conn.execute(
            "SELECT 1 FROM case_transactions WHERE case_ref = ? AND transaction_id = ?", (ref, tx)
        ).fetchone()
        if existing:
            return {"added": False, "case_ref": ref, "transaction_id": tx, "message": "Alert is already linked to this case."}
        with conn:
            conn.execute(
                "INSERT INTO case_transactions (case_ref, transaction_id, added_at) VALUES (?, ?, ?)",
                (ref, tx, now),
            )
            conn.execute("UPDATE cases SET updated_at = ? WHERE case_ref = ?", (now, ref))
            conn.execute(
                "UPDATE feedback SET case_ref = ? WHERE transaction_id = ? AND case_ref IS NULL",
                (ref, tx),
            )
            log_audit(
                conn,
                entity_type="case",
                entity_id=ref,
                action="transaction_linked",
                actor=actor,
                details={"transaction_id": tx},
                created_at=now,
            )
    finally:
        conn.close()
    return {"added": True, "case_ref": ref, "transaction_id": tx, "message": "Alert linked to case."}


def case_markdown(store: SentinelxStore, case_ref: str) -> str:
    case = get_case(store, case_ref)
    if not case:
        raise LookupError(f"Case '{case_ref}' was not found.")
    lines = [
        f"# Case {case['case_ref']} — {case['title']}",
        "",
        "> SentinelX investigation record. Account IDs are pseudonymous graph identifiers; labels are supplied cohort labels. This record does not establish guilt.",
        "",
        f"- **Status:** {case['status']}",
        f"- **Priority:** {case['priority']}",
        f"- **Assignee:** {case['assignee'] or 'Unassigned'}",
        f"- **Created:** {case['created_at']}",
        f"- **Updated:** {case['updated_at']}",
        f"- **Closed:** {case['closed_at'] or 'Open'}",
        "",
        "## Description",
        "",
        case["description"] or "_No description recorded._",
        "",
        "## Linked alerts",
        "",
    ]
    if not case["transactions"]:
        lines.append("_No alerts linked._")
    else:
        lines += [
            "| Alert | Timestamp (UTC) | From → To account | Amount Paid | Format | Risk | Cohort label |",
            "|---|---|---|---:|---|---:|---|",
        ]
        for tx in case["transactions"]:
            lines.append(
                f"| {tx['id']} | {tx['timestamp']} | {tx['sender_account']} → {tx['receiver_account']} | "
                f"${tx['amount_paid']:,.2f} | {tx['payment_format']} | {tx['risk_score']:.2f} | {tx['is_laundering']} |"
            )
    lines += ["", "## Evidence log", ""]
    if case["evidence"]:
        for item in case["evidence"]:
            desc = f" — {item['description']}" if item["description"] else ""
            lines.append(f"- **{item['evidence_type']}** · `{item['reference']}`{desc} ({item['created_at']})")
    else:
        lines.append("_No manual evidence entries recorded._")
    lines += ["", "## Investigator notes", ""]
    if case["notes"]:
        for note in case["notes"]:
            lines.append(f"### {note['author']} · {note['created_at']}")
            lines.append("")
            lines.append(note["note"])
            lines.append("")
    else:
        lines.append("_No investigator notes recorded._")
    lines += ["", "## Feedback attached to linked alerts", ""]
    if case["feedback"]:
        for fb in case["feedback"]:
            lines.append(f"- **{fb['transaction_id']}** · {fb['decision']} · {fb['reviewer_id']} · {fb['updated_at']}")
    else:
        lines.append("_No feedback submitted for linked alerts._")
    lines += ["", "## Audit trail", ""]
    for entry in reversed(case["audit"]):
        lines.append(f"- {entry['created_at']} · **{entry['action']}** by {entry['actor']}")
    lines += [
        "",
        "## Limitations",
        "",
        "- Per-alert SHAP, full-test confusion matrices and full-population drift are unavailable from the supplied artifacts.",
        "- Cycle findings cover only the four cycle samples supplied in `sentinelx_graph.json`.",
        "- No customer identity, device, IP or peer-comparison data exists in this workspace.",
        "",
    ]
    return "\n".join(lines)
