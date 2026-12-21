# SentinelX API Reference

Base URL: same origin as the app, prefix `/api`. All responses are JSON unless noted. Validation errors return `422`; missing resources return `404`; rule violations return `400`. Error bodies use `{"detail": ...}` (string or `{"code", "message"}`).

Interactive OpenAPI docs are mounted at `/api/docs-ui` (schema at `/api/openapi.json`).

## System

### `GET /api/health`
Liveness and load status. Returns `status`, `artifacts_loaded` counts (`alerts`, `graph_nodes`, `graph_edges`), `model_loaded`, `database`.

### `GET /api/overview`
Dashboard payload: `kpis`, `thresholds`, `recent_alerts`, `top_features`, `model`, `graph`, `feedback`, `cases`, `snapshots`, `activity`, `integrity`, `claims`, `missing_metrics`, `modules`, `artifacts`.

### `GET /api/artifacts`
Manifest of the four artifacts with SHA-256, size, row counts, plus `integrity` reconciliation flags.

```bash
curl -s http://localhost:8000/api/artifacts | jq '.integrity'
```

## Alerts

### `GET /api/alerts`
Query parameters:

| Param | Type | Notes |
| --- | --- | --- |
| `page`, `page_size` | int | 1-based page; `page_size` 1–200 |
| `q` | string | Free-text match on alert ID, accounts, banks |
| `risk_min`, `risk_max` | float | Score bounds |
| `risk_category` | enum | `high`, `medium`, `low` |
| `decision` | enum | Filter related to triage bucket |
| `label` | bool | `true` = labelled laundering |
| `payment_format`, `bank_from`, `bank_to`, `currency` | string | Facet filters |
| `date_from`, `date_to` | date | `YYYY-MM-DD` or ISO-8601 |
| `sort` | enum | e.g. `risk_desc`, `risk_asc`, `amount_desc`, `time_desc`, `id_asc` |
| `include_facets` | bool | Attach facet counts for the current filter |

Returns `items`, `total`, `page`, `page_size`, `pages`, plus optional `facets`.

### `GET /api/alerts/facets`
Cohort facets: `total_alerts`, `label_counts`, `risk_histogram` (20 bins), `risk_min/max`, `date_min/max`, `payment_formats`, `payment_format_counts`, `banks`, `banks_from`, `banks_to`.

### `GET /api/alerts/{id}`
Single alert with supplied score, label and derived triage category. `404` when unknown.

## Model & Evaluation

### `GET /api/evaluation?threshold=99`
Supplied aggregate metrics (`supplied`), `cohort` statistics, `top_k` precision table, `threshold_analysis` (current + sweep), and `missing_metrics` with reasons. `threshold` range 95–100.

### `GET /api/model`
Booster metadata (`artifact`, `num_features`: 53, `num_boosted_rounds`: 400, `smoke_check`, `missing_pipeline_components`), `evaluation`, and `champion_challenger` entries (unavailable challengers are explicitly marked).

### `POST /api/predict`
Always returns `503` with `code: pipeline_unavailable` and the list of missing pipeline components. No live scoring is offered because the feature mapping and preprocessing are absent.

## Graph & Investigation

### `GET /api/graph`
| Param | Range | Notes |
| --- | --- | --- |
| `focus` | account ID | Optional; unknown accounts return `404` |
| `hops` | 1–3 | Neighbourhood depth around focus |
| `max_nodes` | 20–600 | Node cap |
| `min_risk` | 0–100 | Minimum edge score |
| `alert` | alert ID | Optional seed from alert accounts |

Returns `mode`, `focus`, `nodes`, `edges`, `node_count`, `edge_count`, `truncated`, `selection_note`.

### `GET /api/graph/entities/{account}`
Account dossier: `summary` (degrees, amounts, alerts, cycle flag, first/last seen), `alerts`, `cycles`, `counterparties`.

### `GET /api/graph/path?source=A&target=B&max_hops=6`
Shortest undirected chain; returns `found`, `hops`, `nodes`, `edges`, `note`.

### `GET /api/graph/cycles`
The four supplied cycle samples with `complete` flag, edge list, totals and evidence alert IDs, plus `verified_complete` and `scope_note`.

### `GET /api/graph/analytics`
Graph statistics: components, degree histogram, top entities, cycle summaries, integrity checks and field notes.

### `GET /api/investigation/{id}`
Full alert dossier: alert, triage rank/rationale, deterministic signals, graph context, timeline, related alerts, recommended next steps, model factors (flagged unavailable where not supported).

### `POST /api/assistant`
Body: `{"alert_id": "SX-0001", "question": "Why is this ranked first?"}` (`question` optional, ≤500 chars). Returns an evidence-composed `answer`, `grounded_claims` with sources, `evidence` rows, `limitations`, `follow_up_questions`, `mode`, `external_llm_used: false`.

`GET /api/assistant/{id}` returns the default briefing for an alert.

### `POST /api/search/nl`
Body: `{"query": "high risk alerts above 99"}`. Returns `intent`, `supported`, `answer`, `interpretation`, and a parsed filter set the Detection page applies.

## Monitor

### `GET /api/monitor/compare`
Params: `preset` (`thirds` | `calendar` | `custom`), `threshold` (95–100), custom ranges `w1_start`, `w1_end`, `w2_start`, `w2_end`.
Returns `status` (`stable` | `review` | `action_required`), `windows`, `comparisons` (metric deltas, PSI/KS drift per observable field, alerts), `alerts`, `limitations`, `overlap_warnings`.

### `GET /api/monitor/history?limit=20&offset=0`
Saved snapshots, newest first.

### `POST /api/monitor/history`
Body: `{"label": "...", "note": "...", "actor": "...", "preset": "thirds", "threshold": 99}`. Stores the computed result.

### `GET /api/monitor/history/{id}`
Snapshot detail with the stored `result`.

## Feedback

### `GET /api/feedback`
Params: `decision`, `q`, `limit`, `offset`. Returns `items`, `total`, `limit`, `offset`.

### `POST /api/feedback`
Body: `{"transaction_id": "SX-0001", "decision": "suspicious|needs_review|likely_legitimate", "notes": "...", "reviewer_id": "..."}`. Duplicate review returns `409` with `code: duplicate_feedback`.

### `PUT /api/feedback/{transaction_id}`
Updates `decision`, `notes`, `reviewer_id` (at least one).

### `GET /api/feedback/analytics`
`reviewed`, `total_alerts`, `completion_rate`, `unreviewed`, decision counts, `human_label_evaluation`, `model_human_overlap`, `by_reviewer`, `label_coverage`.

### `GET /api/feedback/audit?limit=...`
Audit entries filtered to feedback actions.

## Cases

### `GET /api/cases`
Params: `status`, `priority`, `q`, `limit`, `offset`. Returns `items`, `total`, `status_counts`, `total_cases`.

### `POST /api/cases`
Body: `{"title", "description", "priority", "status", "assignee", "created_by", "transaction_ids": [...]}`. Unknown alert IDs are rejected. Returns the created summary including `case_ref`.

### `GET /api/cases/{case_ref}`
Full case: summary, `transactions` (with graph edge context), `notes`, `evidence`, `feedback`, `audit`.

### `PATCH /api/cases/{case_ref}`
Update `title`, `status` (`open|in_review|escalated|closed`), `priority` (`low|medium|high|critical`), `assignee`, `description`.

### `POST /api/cases/{case_ref}/notes` `| /evidence` `| /transactions`
- Note: `{"note": "...", "author": "..."}`
- Evidence: `{"evidence_type": "alert|graph|metric|policy|note|external", "reference": "...", "description": "..."}`
- Transaction: `{"transaction_id": "SX-0001", "author": "..."}`

### `GET /api/cases/{case_ref}/export`
Markdown dossier (`text/markdown`) containing case metadata, linked alerts, notes, evidence and audit trail.

## Briefs & Docs

### `GET /api/briefs/{target}?format=md|pdf`
Evidence brief for an alert ID or a case reference (`CASE-0001`). Markdown or PDF download.

### `GET /api/docs` and `GET /api/docs/{slug}`
Documentation index and document body. Slugs: `tech-note`, `architecture`, `api`, `limitations`, `demo-script`, `pitch-deck`, `artifacts`.
