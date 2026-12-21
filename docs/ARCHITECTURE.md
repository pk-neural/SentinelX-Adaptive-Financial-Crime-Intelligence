# SentinelX Architecture

## 1. Overview

SentinelX is a two-tier application:

- **Frontend:** Next.js (App Router) + React 19 + Tailwind CSS v4, statically exported to `out/`.
- **Backend:** FastAPI + Python 3.11, serving the JSON API under `/api/*` and the built frontend from the same origin in production.

In development, `scripts/dev.mjs` runs uvicorn on `127.0.0.1:8000` and `next dev` on port 3000, with the frontend calling the API through a relative `/api` path (configured by `NEXT_PUBLIC_DEV_API=1`). In production, `scripts/start.sh` builds the static export once and FastAPI serves it on `PORT` (default 8000).

```
Browser
  │  HTML/JS (out/, static export) + fetch /api/*
  ▼
FastAPI (backend/main.py)
  ├─ routes/core.py      overview, artifacts audit, alerts, facets, evaluation, model, docs
  ├─ routes/graph.py     graph views, entities, path, cycles, analytics, investigation, assistant, NL search
  ├─ routes/monitor.py   window comparison, snapshot history
  ├─ routes/workflow.py  feedback ledger, case workspace, briefs, exports, audit
  ├─ services/*          pure read-side logic over artifacts + SQLite
  └─ store.py            in-memory artifact store (pandas / networkx / xgboost) + SQLite ledger
```

## 2. Data flow

1. **Startup:** `backend.store.get_store()` loads the four artifacts once: parses the CSV with pandas, builds a NetworkX `DiGraph` from the graph JSON, reconciles edges with alerts, verifies the supplied cycles, and loads the XGBoost booster. The SQLite schema is created if missing.
2. **Read endpoints** compute responses from the in-memory store. No endpoint mutates the artifacts.
3. **Write endpoints** (feedback, cases, snapshots) write to SQLite (`data/sentinelx.db` or `SENTINELX_DB_PATH`) and append to `audit_log`. Case references are generated sequentially (`CASE-0001`, ...).
4. **Downloads** (`/api/briefs/{id}`, `/api/cases/{ref}/export`) render Markdown (or PDF for briefs via the built-in PDF generator) from live data.

## 3. Storage schema (SQLite)

| Table | Purpose | Key columns |
| --- | --- | --- |
| `feedback` | Analyst decisions per alert | `transaction_id` (unique), `decision`, `notes`, `reviewer_id`, timestamps |
| `cases` | Investigation cases | `case_ref` (unique), `title`, `status`, `priority`, `assignee`, `description`, timestamps |
| `case_transactions` | Alerts linked to a case | `case_ref`, `transaction_id`, `added_at` |
| `case_notes` | Chronological case notes | `case_ref`, `note`, `author`, `created_at` |
| `case_evidence` | Evidence references | `case_ref`, `evidence_type`, `reference`, `description`, `created_at` |
| `monitor_snapshots` | Saved monitoring results | `label`, `note`, `preset`, `result_json`, `created_at` |
| `audit_log` | Append-only action trail | `actor`, `action`, `entity_type`, `entity_id`, `details_json`, `created_at` |

Every write records an audit row with actor, action and details.

## 4. API map

| Area | Endpoints |
| --- | --- |
| System | `GET /api/health`, `GET /api/overview`, `GET /api/artifacts`, `GET /api` |
| Alerts | `GET /api/alerts` (filter, search, sort, pagination), `GET /api/alerts/facets`, `GET /api/alerts/{id}` |
| Model | `GET /api/evaluation?threshold=`, `GET /api/model`, `POST /api/predict` (intentionally 503) |
| Graph & AI | `GET /api/graph`, `GET /api/graph/entities/{account}`, `GET /api/graph/path`, `GET /api/graph/cycles`, `GET /api/graph/analytics`, `GET /api/investigation/{id}`, `POST /api/assistant`, `POST /api/assistant/{id}`, `POST /api/search/nl` |
| Monitor | `GET /api/monitor/compare`, `GET/POST /api/monitor/history`, `GET /api/monitor/history/{id}` |
| Workflow | `GET/POST /api/feedback`, `GET/PUT /api/feedback/{id}`, `GET /api/feedback/analytics`, `GET /api/feedback/audit`, `GET/POST /api/cases`, `GET/PATCH /api/cases/{ref}`, `POST /api/cases/{ref}/notes|evidence|transactions`, `GET /api/cases/{ref}/export`, `GET /api/briefs/{id}` |
| Docs | `GET /api/docs`, `GET /api/docs/{slug}` |

## 5. Frontend structure

- `app/` — one folder per route: Overview (`/`), Detection (`/detect/`), Connect (`/connect/`), Monitor (`/monitor/`), Feedback (`/feedback/`), Cases (`/cases/`), Model Intelligence (`/model/`), Docs (`/docs/`), Pitch (`/pitch/`).
- `components/ui.tsx` — panels, tabs, KPI cards, skeletons, empty/error states, overlay, pagination.
- `components/charts.tsx` — dependency-free SVG charts (histograms, decision bars, drift PSI, feature importance).
- `components/GraphCanvas.tsx` — canvas force-directed graph with zoom, drag, cycle highlighting and keyboard-accessible account list fallback.
- `lib/api.ts`, `lib/hooks.ts` — typed fetch wrapper, request cancellation on key change, consistent error extraction.
- Design tokens live in `app/globals.css` under the "Signal Room" theme: midnight navy surfaces, cyan accent, coral reserved for risk, Space Grotesk + IBM Plex Sans.

## 6. Security posture

- No secrets in the repository; configuration via environment variables (`PORT`, `SENTINELX_DB_PATH`, `SENTINELX_ARTIFACTS_DIR`, CORS origins).
- Pydantic strict request models cap string lengths and enumerate statuses/priorities.
- SQL access uses parameterised queries.
- Static frontend and API share an origin in production; CORS is restricted by default.
- No authentication layer is included: the app is a local/judge deployment. Add SSO/reverse-proxy auth before exposing analyst write endpoints publicly.

## 7. Deployment

- Local: `npm run dev` (API + web) or `./scripts/start.sh` (build once, serve both on `PORT`).
- Container/VM: install Python 3.11 and Node 20+, `pip install -r requirements.txt`, `npm ci && npm run build`, then run `./scripts/start.sh` behind TLS.
