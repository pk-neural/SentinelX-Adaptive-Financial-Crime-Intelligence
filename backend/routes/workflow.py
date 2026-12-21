from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Query, Response
from fastapi.responses import JSONResponse

from backend.schemas.models import (
    CaseCreate,
    CaseEvidenceCreate,
    CaseNoteCreate,
    CaseTransactionCreate,
    CaseUpdate,
    FeedbackCreate,
    FeedbackUpdate,
)
from backend.services.briefs import brief_markdown, brief_pdf, build_brief_data
from backend.services.cases import (
    add_case_evidence,
    add_case_note,
    add_case_transaction,
    case_markdown,
    create_case,
    get_case,
    list_cases,
    update_case,
)
from backend.services.feedback import (
    FeedbackExistsError,
    create_feedback,
    feedback_analytics,
    get_feedback,
    list_audit,
    list_feedback,
    update_feedback,
)
from backend.store import get_store

router = APIRouter()


# ------------------------------------------------------------------ feedback
@router.get("/api/feedback/analytics", tags=["feedback"])
def feedback_stats() -> dict[str, Any]:
    return feedback_analytics(get_store())


@router.get("/api/feedback/audit", tags=["feedback"])
def feedback_audit(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    entity_id: str | None = Query(None, max_length=20),
) -> dict[str, Any]:
    return list_audit(entity_type="feedback", entity_id=entity_id, limit=limit, offset=offset)


@router.get("/api/feedback", tags=["feedback"])
def feedback_list(
    decision: str | None = Query(None),
    q: str | None = Query(None, max_length=120),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    return list_feedback(decision=decision, q=q, limit=limit, offset=offset)


@router.post("/api/feedback", status_code=201, tags=["feedback"])
def feedback_create(payload: FeedbackCreate) -> Any:
    try:
        return create_feedback(
            get_store(),
            transaction_id=payload.transaction_id,
            decision=payload.decision,
            notes=payload.notes,
            reviewer_id=payload.reviewer_id,
        )
    except FeedbackExistsError as exc:
        return JSONResponse(
            status_code=409,
            content={
                "detail": {
                    "code": "duplicate_feedback",
                    "message": f"Feedback already exists for {exc.existing['transaction_id']}. Update the existing review instead.",
                    "existing": exc.existing,
                }
            },
        )


@router.get("/api/feedback/{transaction_id}", tags=["feedback"])
def feedback_detail(transaction_id: str) -> dict[str, Any]:
    row = get_feedback(transaction_id)
    if not row:
        raise LookupError(f"No feedback exists for alert '{transaction_id}'.")
    return row


@router.put("/api/feedback/{transaction_id}", tags=["feedback"])
def feedback_update(transaction_id: str, payload: FeedbackUpdate) -> dict[str, Any]:
    return update_feedback(
        get_store(),
        transaction_id,
        decision=payload.decision,
        notes=payload.notes,
        reviewer_id=payload.reviewer_id,
    )


@router.get("/api/audit", tags=["feedback"])
def audit_log(
    entity_type: str | None = Query(None, max_length=30),
    entity_id: str | None = Query(None, max_length=40),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    return list_audit(entity_type=entity_type, entity_id=entity_id, limit=limit, offset=offset)


# -------------------------------------------------------------------- cases
@router.get("/api/cases", tags=["cases"])
def cases_list(
    status: str | None = Query(None),
    priority: str | None = Query(None),
    q: str | None = Query(None, max_length=120),
    transaction_id: str | None = Query(None, max_length=20),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    return list_cases(
        get_store(),
        status=status,
        priority=priority,
        q=q,
        transaction_id=transaction_id,
        limit=limit,
        offset=offset,
    )


@router.post("/api/cases", status_code=201, tags=["cases"])
def cases_create(payload: CaseCreate) -> dict[str, Any]:
    return create_case(get_store(), payload.model_dump())


@router.get("/api/cases/{case_ref}", tags=["cases"])
def cases_detail(case_ref: str) -> dict[str, Any]:
    case = get_case(get_store(), case_ref)
    if not case:
        raise LookupError(f"Case '{case_ref}' was not found.")
    return case


@router.patch("/api/cases/{case_ref}", tags=["cases"])
def cases_update(case_ref: str, payload: CaseUpdate) -> dict[str, Any]:
    return update_case(get_store(), case_ref, payload.model_dump(exclude_unset=True))


@router.post("/api/cases/{case_ref}/notes", status_code=201, tags=["cases"])
def cases_add_note(case_ref: str, payload: CaseNoteCreate) -> dict[str, Any]:
    store = get_store()
    note = add_case_note(store, case_ref, payload.model_dump())
    return {"note": note, "case": get_case(store, case_ref)}


@router.post("/api/cases/{case_ref}/evidence", status_code=201, tags=["cases"])
def cases_add_evidence(case_ref: str, payload: CaseEvidenceCreate) -> dict[str, Any]:
    store = get_store()
    evidence = add_case_evidence(store, case_ref, payload.model_dump())
    return {"evidence": evidence, "case": get_case(store, case_ref)}


@router.post("/api/cases/{case_ref}/transactions", status_code=201, tags=["cases"])
def cases_add_transaction(case_ref: str, payload: CaseTransactionCreate) -> dict[str, Any]:
    store = get_store()
    result = add_case_transaction(store, case_ref, payload.model_dump())
    return {"result": result, "case": get_case(store, case_ref)}


@router.get("/api/cases/{case_ref}/export", tags=["cases"])
def cases_export(case_ref: str) -> Response:
    markdown = case_markdown(get_store(), case_ref)
    filename = f"{case_ref.strip().upper()}_sentinelx_case.md"
    return Response(
        content=markdown,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ------------------------------------------------------------------- briefs
@router.get("/api/briefs/{alert_id}", tags=["investigation"])
def brief(
    alert_id: str,
    format: str = Query("json"),
    download: bool = Query(False),
) -> Response:
    store = get_store()
    fmt = format.lower()
    filename_base = f"sentinelx_evidence_brief_{alert_id.upper()}"
    if fmt == "json":
        return JSONResponse(build_brief_data(store, alert_id))
    if fmt == "md":
        content = brief_markdown(store, alert_id).encode("utf-8")
        headers = {"Content-Disposition": f'attachment; filename="{filename_base}.md"'} if download else {}
        return Response(content=content, media_type="text/markdown; charset=utf-8", headers=headers)
    if fmt == "pdf":
        content = brief_pdf(store, alert_id)
        return Response(
            content=content,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename_base}.pdf"'},
        )
    raise ValueError("format must be one of: json, md, pdf.")
