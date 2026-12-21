# SentinelX — Build Plan

## Design brief
- **Who it is for:** financial-crime investigators, model-risk reviewers and hackathon judges evaluating a high-volume monitoring workflow.
- **One job per screen:** Overview orients; Detection triages alerts; Connect investigates entities and evidence; Monitor compares time windows; Feedback captures human judgment; Cases manages follow-through; Model Intelligence audits detection evidence; Docs and Pitch equip reviewers.
- **Mood:** precise, cinematic, accountable.
- **Direction:** “Signal Room” — midnight-ink command surface, icy neutrals, one cyan signal accent, coral for risk, editorial display type and tabular data.
- **Memorable moment:** the interactive entity graph where an alert becomes a directed money-flow constellation, framed by verified evidence and an explicit missing-evidence ledger.

## Goal and users
SentinelX is an adaptive financial-crime intelligence workspace built around the supplied XGBoost artifact, 2,000 ranked alerts, validated NetworkX graph and exported metrics. “Working” means an investigator can move from an alert to its graph context, grounded evidence brief, human review, case record and time-window comparison using real supplied records and persisted notes.

## Scope
**In scope:** all four mandatory modules (detection, graph investigation, monitoring, feedback), optional extensions (grounded assistant, deterministic natural-language search, cases, Markdown/PDF evidence briefs, threshold analysis, prioritisation, entity-resolution preview), eight pages plus a six-slide pitch, tests, documentation and deployment config.

**Out of scope / unavailable:** raw 5M-row training data, feature order/preprocessing pipeline, per-alert SHAP, full-test curves and precision/recall, trained challenger models, and total-population alert rate. These are surfaced as unavailable rather than fabricated.

## Architecture
- **Frontend:** Next.js 16 App Router + TypeScript + Tailwind CSS v4, statically exported to `out/`; charts use Recharts, graph uses a custom canvas + `d3-force` renderer.
- **Backend:** FastAPI (`backend/`) loads CSV/JSON/XGBoost artifacts once, computes graph analytics with NetworkX and exposes validated REST endpoints under `/api`.
- **Persistence:** SQLite (`data/sentinelx.db`, configurable with `SENTINELX_DB_PATH`) for feedback, audit history, cases, notes, evidence and monitoring snapshots.
- **Serving:** FastAPI serves API routes and the static frontend on one port. Development uses Next dev on 3000 with a FastAPI process on 8000.
- **ML boundary:** the supplied booster is loaded and inspected (`53` unnamed features, `400` trees, `binary:logistic`). `/api/predict` returns `503` with the missing pipeline components because feature order and preprocessing are absent. `/api/predict/clinical` is not provided.

## Data contract
- Alert IDs (`SX-0001`…) are stable SentinelX references assigned to the supplied CSV rows; the source artifact has no transaction ID.
- `risk_score` is the supplied 0–100 XGBoost-derived risk ranking, not a calibrated probability of guilt.
- Graph nodes are account identifiers; edges are aggregated alert transfers (`tx_count`, `total_amt`, `max_risk`).
- Observable-field drift and cohort-label performance are labelled separately from full-population drift or concept drift.

## Risks and assumptions
- The top-alert CSV is a ranked cohort, so precision/recall/threshold simulations are cohort-scoped.
- Time windows are imbalanced by day; equal-count chronological thirds are provided as a more stable default alongside calendar presets.
- Notes and reviewer identifiers are pseudonymous by convention; sanitisation strips control characters and the UI never renders HTML from user input.
- No authentication is included in the prototype; production IAM is documented as out of scope.

## Phases
## Phase 1: Verified foundation and Detection
- [x] Artifact manifest, design tokens and application shell
- [x] FastAPI artifact loader, alert filtering/search/sort/pagination and facets
- [x] Verified evaluation, threshold analysis and model inspection endpoints
- [x] Overview, Detection and Model Intelligence pages with loading/empty/error states
- **Acceptance:** an investigator can open the app, triage real alerts, inspect cohort-scoped evidence and open an alert dossier.

## Phase 2: Investigation and graph intelligence
- [x] Graph overview/focus/multi-hop/entity/path/cycle endpoints and analytics
- [x] Investigation dossier, timeline, grounded assistant and deterministic NL search
- [x] Connect page with interactive graph, inspector, cycles, timeline and brief controls
- **Acceptance:** selecting an alert opens its connected accounts, relationships, cycle context and evidence.

## Phase 3: Monitoring, feedback and cases
- [x] Chronological window comparison with PSI/KS drift, cohort performance and alerts
- [x] SQLite feedback create/update/history/analytics with duplicate handling
- [x] Case CRUD, notes, evidence, transactions, export and audit trail
- [x] Markdown/PDF evidence briefs and monitoring history snapshots
- **Acceptance:** reviews, notes, cases and comparisons persist and can be retrieved after reload.

## Phase 4: Documentation and judge delivery
- [x] TECH_NOTE, ARCHITECTURE, API, LIMITATIONS, DEMO_SCRIPT and PITCH_DECK
- [x] Documentation page, six-slide pitch page, README and deployment configuration
- [x] Unit/integration tests, typecheck, lint and production build
- **Acceptance:** all checks pass and the complete demo workflow is documented with real record IDs and metrics.

## Phase 5: Browser QA and polish
- [x] Phone (360px), tablet and desktop browser checks on every page and core flow
- [x] Fix overflow, contrast, empty/error states and interaction defects
- **Acceptance:** no page errors, no sideways scroll at 360px, and real submit/download flows verified.
