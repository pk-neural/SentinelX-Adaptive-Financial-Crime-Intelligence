# SentinelX

Adaptive financial-crime intelligence workspace for WCE Hackathon 2027. It turns the supplied alert cohort and account graph into a connected investigation workflow: ranked alerts, graph evidence, cohort-scoped model evaluation, analyst feedback, case management, drift monitoring and generated evidence briefs.

## Stack

- **Backend:** FastAPI (`backend/`), Python 3.11, SQLite ledger at `data/sentinelx.db` (override with `SENTINELX_DB_PATH`).
- **Frontend:** Next.js App Router (`app/`, `components/`, `lib/`), static export to `out/`.
- **Artifacts:** read-only inputs in `artifacts/`; see `docs/ARTIFACTS.md` for the inventory and integrity checks.

## Run locally

```bash
.venv/bin/pip install -r requirements.txt
npm install
npm run dev          # FastAPI on :8000 + Next.js dev server on :3000, /api proxied
```

Production build and serving:

```bash
npm run build        # static export into out/
npm run start        # serves backend + static frontend on one port
```

## Evaluate the model artifacts

```bash
.venv/bin/python scripts/evaluate.py --config configs/evaluation.json
```

The script recomputes ranking metrics on the 2,000-row labelled alert cohort, sweeps thresholds, verifies the XGBoost export with `xgboost`, hashes every artifact and writes `artifacts/sentinelx_evaluation_metrics.json`. Supplied full-test metrics (`artifacts/sentinelx_metrics.json`) are recorded alongside and marked `recomputed_here: false`: the uploads contain no raw transaction data, feature matrix or training code, so the original training run cannot be repeated here.

## Tests and checks

```bash
.venv/bin/python -m pytest tests/ -q
npx tsc --noEmit -p tsconfig.json
npx eslint .
npm run build
```

## Documentation

- `docs/TECH_NOTE.md` — artifact audit, ML pipeline status, graph verification, measured results.
- `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/LIMITATIONS.md`
- `docs/DEMO_SCRIPT.md`, `docs/PITCH_DECK.md`
- In the app: Overview, Detection, Connect, Monitor, Feedback, Cases, Model Intelligence, Documentation and Pitch deck.
