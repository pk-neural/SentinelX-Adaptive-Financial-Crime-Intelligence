from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.config import get_db_path

SCHEMA = """
CREATE TABLE IF NOT EXISTS feedback (
    transaction_id TEXT PRIMARY KEY,
    case_ref TEXT,
    decision TEXT NOT NULL CHECK (decision IN ('suspicious', 'likely_legitimate', 'needs_review')),
    notes TEXT NOT NULL DEFAULT '',
    reviewer_id TEXT NOT NULL,
    model_score REAL NOT NULL,
    model_prediction TEXT NOT NULL,
    is_laundering INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_ref TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open', 'in_review', 'escalated', 'closed')),
    priority TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'critical')),
    assignee TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    closed_at TEXT
);

CREATE TABLE IF NOT EXISTS case_transactions (
    case_ref TEXT NOT NULL REFERENCES cases(case_ref) ON DELETE CASCADE,
    transaction_id TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (case_ref, transaction_id)
);

CREATE TABLE IF NOT EXISTS case_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_ref TEXT NOT NULL REFERENCES cases(case_ref) ON DELETE CASCADE,
    author TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS case_evidence (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_ref TEXT NOT NULL REFERENCES cases(case_ref) ON DELETE CASCADE,
    evidence_type TEXT NOT NULL,
    reference TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS monitoring_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    config TEXT NOT NULL,
    result TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_case_tx_transaction ON case_transactions(transaction_id);
CREATE INDEX IF NOT EXISTS idx_case_notes_case ON case_notes(case_ref);
CREATE INDEX IF NOT EXISTS idx_case_evidence_case ON case_evidence(case_ref);
"""

_INITIALIZED: set[Path] = set()


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def get_connection() -> sqlite3.Connection:
    path = get_db_path()
    conn = sqlite3.connect(path, timeout=15, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    if path not in _INITIALIZED:
        conn.executescript(SCHEMA)
        conn.commit()
        _INITIALIZED.add(path)
    return conn


def init_db() -> None:
    conn = get_connection()
    conn.close()


def log_audit(
    conn: sqlite3.Connection,
    *,
    entity_type: str,
    entity_id: str,
    action: str,
    actor: str,
    details: dict[str, Any] | None = None,
    created_at: str | None = None,
) -> None:
    conn.execute(
        """
        INSERT INTO audit_log (entity_type, entity_id, action, actor, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            entity_type,
            entity_id,
            action,
            actor or "unknown",
            json.dumps(details or {}, ensure_ascii=True),
            created_at or utc_now(),
        ),
    )
