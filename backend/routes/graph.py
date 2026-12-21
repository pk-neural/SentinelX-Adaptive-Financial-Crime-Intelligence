from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query

from backend.config import HIGH_THRESHOLD_DEFAULT, MEDIUM_THRESHOLD_DEFAULT
from backend.schemas.models import AssistantRequest, NlSearchRequest
from backend.services.assistant import get_assistant
from backend.services.graph import (
    build_neighborhood,
    get_cycles,
    get_entity,
    get_graph_analytics,
    get_graph_overview,
    get_path,
)
from backend.services.investigation import get_investigation
from backend.services.natural_search import natural_search
from backend.store import get_store

router = APIRouter()


@router.get("/api/graph", tags=["graph"])
def graph(
    focus: str | None = Query(None, max_length=40),
    hops: int = Query(1, ge=1, le=3),
    max_nodes: int = Query(120, ge=20, le=600),
    min_risk: float | None = Query(None, ge=0, le=100),
) -> dict[str, Any]:
    store = get_store()
    if focus:
        return build_neighborhood(
            store, focus.strip().upper(), hops=hops, max_nodes=max_nodes, mode="focus", min_risk=min_risk
        )
    return get_graph_overview(store, max_nodes=max_nodes)


@router.get("/api/graph/analytics", tags=["graph"])
def graph_analytics() -> dict[str, Any]:
    return get_graph_analytics(get_store())


@router.get("/api/graph/cycles", tags=["graph"])
def graph_cycles() -> dict[str, Any]:
    return get_cycles(get_store())


@router.get("/api/graph/path", tags=["graph"])
def graph_path(
    source: str = Query(..., min_length=3, max_length=40),
    target: str = Query(..., min_length=3, max_length=40),
    max_hops: int = Query(6, ge=1, le=8),
) -> dict[str, Any]:
    return get_path(get_store(), source, target, max_hops=max_hops)


@router.get("/api/graph/entities/{entity_id}", tags=["graph"])
def graph_entity(entity_id: str) -> dict[str, Any]:
    return get_entity(get_store(), entity_id)


@router.get("/api/investigation/{alert_id}", tags=["investigation"])
def investigation(
    alert_id: str,
    high: float = Query(HIGH_THRESHOLD_DEFAULT, ge=0, le=100),
    medium: float = Query(MEDIUM_THRESHOLD_DEFAULT, ge=0, le=100),
) -> dict[str, Any]:
    return get_investigation(get_store(), alert_id, high=high, medium=medium)


@router.get("/api/assistant/{alert_id}", tags=["assistant"])
def assistant_get(
    alert_id: str, question: str | None = Query(None, max_length=500)
) -> dict[str, Any]:
    return get_assistant(get_store(), alert_id, question)


@router.post("/api/assistant", tags=["assistant"])
def assistant_post(payload: AssistantRequest) -> dict[str, Any]:
    return get_assistant(get_store(), payload.alert_id, payload.question)


@router.post("/api/search/nl", tags=["assistant"])
def search_natural_language(payload: NlSearchRequest) -> dict[str, Any]:
    return natural_search(get_store(), payload.query)
