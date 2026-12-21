from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query

from backend.config import HIGH_THRESHOLD_DEFAULT
from backend.schemas.models import SnapshotCreate
from backend.services.monitoring import (
    get_monitoring,
    get_snapshot,
    list_snapshots,
    save_snapshot,
)
from backend.store import get_store

router = APIRouter()


@router.get("/api/monitor/compare", tags=["monitoring"])
def monitor_compare(
    preset: str = Query("thirds"),
    w1_start: str | None = Query(None, max_length=32),
    w1_end: str | None = Query(None, max_length=32),
    w2_start: str | None = Query(None, max_length=32),
    w2_end: str | None = Query(None, max_length=32),
    w3_start: str | None = Query(None, max_length=32),
    w3_end: str | None = Query(None, max_length=32),
    threshold: float = Query(HIGH_THRESHOLD_DEFAULT, ge=95, le=100),
) -> dict[str, Any]:
    return get_monitoring(
        get_store(),
        preset=preset,
        w1_start=w1_start,
        w1_end=w1_end,
        w2_start=w2_start,
        w2_end=w2_end,
        w3_start=w3_start,
        w3_end=w3_end,
        threshold=threshold,
    )


@router.post("/api/monitor/history", status_code=201, tags=["monitoring"])
def monitor_history_create(payload: SnapshotCreate) -> dict[str, Any]:
    return save_snapshot(get_store(), payload.model_dump())


@router.get("/api/monitor/history", tags=["monitoring"])
def monitor_history(limit: int = Query(20, ge=1, le=50)) -> dict[str, Any]:
    return list_snapshots(get_store(), limit=limit)


@router.get("/api/monitor/history/{snapshot_id}", tags=["monitoring"])
def monitor_history_detail(snapshot_id: int) -> dict[str, Any]:
    snapshot = get_snapshot(snapshot_id)
    if not snapshot:
        raise LookupError(f"Monitoring snapshot {snapshot_id} was not found.")
    return snapshot
