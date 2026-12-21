from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AssistantRequest(StrictModel):
    alert_id: str = Field(min_length=3, max_length=20)
    question: str | None = Field(default=None, max_length=500)


class NlSearchRequest(StrictModel):
    query: str = Field(min_length=1, max_length=300)


class FeedbackCreate(StrictModel):
    transaction_id: str = Field(min_length=3, max_length=20)
    decision: Literal["suspicious", "likely_legitimate", "needs_review"]
    notes: str | None = Field(default=None, max_length=4000)
    reviewer_id: str | None = Field(default=None, max_length=40)


class FeedbackUpdate(StrictModel):
    decision: Literal["suspicious", "likely_legitimate", "needs_review"] | None = None
    notes: str | None = Field(default=None, max_length=4000)
    reviewer_id: str | None = Field(default=None, max_length=40)

    @model_validator(mode="after")
    def require_change(self) -> "FeedbackUpdate":
        if self.decision is None and self.notes is None and self.reviewer_id is None:
            raise ValueError("Provide at least one of decision, notes or reviewer_id.")
        return self


class CaseCreate(StrictModel):
    title: str = Field(min_length=3, max_length=140)
    description: str = Field(default="", max_length=2000)
    priority: Literal["low", "medium", "high", "critical"] = "medium"
    status: Literal["open", "in_review", "escalated", "closed"] = "open"
    assignee: str = Field(default="", max_length=60)
    created_by: str | None = Field(default=None, max_length=40)
    transaction_ids: list[str] = Field(default_factory=list, max_length=20)


class CaseUpdate(StrictModel):
    title: str | None = Field(default=None, min_length=3, max_length=140)
    status: Literal["open", "in_review", "escalated", "closed"] | None = None
    priority: Literal["low", "medium", "high", "critical"] | None = None
    assignee: str | None = Field(default=None, max_length=60)
    description: str | None = Field(default=None, max_length=2000)
    updated_by: str | None = Field(default=None, max_length=40)


class CaseNoteCreate(StrictModel):
    author: str | None = Field(default=None, max_length=40)
    note: str = Field(min_length=1, max_length=2000)


class CaseEvidenceCreate(StrictModel):
    evidence_type: Literal["alert", "graph", "metric", "policy", "note", "external"] = "note"
    reference: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=1000)
    author: str | None = Field(default=None, max_length=40)


class CaseTransactionCreate(StrictModel):
    transaction_id: str = Field(min_length=3, max_length=20)
    author: str | None = Field(default=None, max_length=40)


class SnapshotCreate(StrictModel):
    label: str | None = Field(default=None, max_length=120)
    note: str | None = Field(default=None, max_length=1000)
    actor: str | None = Field(default=None, max_length=40)
    preset: Literal["thirds", "calendar", "custom"] = "thirds"
    threshold: float = Field(default=99.0, ge=95, le=100)
    w1_start: str | None = None
    w1_end: str | None = None
    w2_start: str | None = None
    w2_end: str | None = None
    w3_start: str | None = None
    w3_end: str | None = None
