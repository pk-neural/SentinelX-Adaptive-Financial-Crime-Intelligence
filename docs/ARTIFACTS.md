# Artifact Inventory

All four supplied files live in `artifacts/` and are loaded read-only. `GET /api/artifacts` returns the live manifest (names, sizes, SHA-256, row counts and integrity checks) computed at startup.

## `sentinelx_top_alerts.csv`

- **Rows:** 2,000 data rows (one header line).
- **Key columns:** transaction/alert ID, timestamp, amount paid, sender and receiver accounts, sending and receiving banks, payment format, currency, risk score, laundering label.
- **Cohort facts:**
  - Labelled laundering: 569 (28.45%); not labelled: 1,431.
  - Risk score range: 95.30 – 99.98 (mean is shown in Overview).
  - Timestamps: 2022-09-09T03:26:00Z to 2022-09-18T11:18:00Z.
  - Payment formats: ACH 1,997 (all 569 positives), Bitcoin 3 (0 positives).
  - Distinct banks: 960 across sender and receiver fields.
- **Reconciliation:** every alert's sender/receiver pair exists as an edge in the graph; edge `tx_count` totals 2,000; edge `total_amt` totals `$4,194,324,343.10`, identical to the alert `amount_paid` sum.

## `sentinelx_graph.json`

- **Top-level keys:** `nodes`, `edges`, `cycles_sample`.
- **Nodes:** 3,189 account identifiers (no names or bank nodes).
- **Edges:** 1,959 directed `{source, target, tx_count, total_amt, max_risk}`. Edges are aggregates of alerts sharing the same ordered account pair.
- **Graph statistics:** 1,252 weakly connected components; largest component 19 accounts (0.6%); zero isolated nodes; 3 bidirectional pairs; maximum in-degree 12, out-degree 9; top hub `81235E8B0` ($72.2M inbound across 12 transactions).
- **Cycle samples:** 4 entries (`CYC-01` 3 accounts, `CYC-02`/`CYC-03`/`CYC-04` 2 accounts each), 9 distinct accounts. All directed edges for each cycle exist in the graph and every cycle closes.

## `sentinelx_metrics.json`

- **Keys:** `val_pr_auc` (0.1527359), `test_pr_auc` (0.276009), `test_roc_auc` (0.9828601), `top_features`.
- **Usage:** displayed verbatim as supplied aggregate metrics; never recomputed or altered. Cohort-scoped metrics (top-k precision, threshold sweep) are computed from the CSV and labelled separately.

## `sentinelx_evaluation_metrics.json` (recorded output)

- **Produced by:** `.venv/bin/python scripts/evaluate.py --config configs/evaluation.json` (config in `configs/evaluation.json`, deterministic, no random state).
- **Contents:** artifact SHA-256 hashes; cohort metrics on the 2,000-row CSV (ROC-AUC 0.6881, average precision 0.5380, top-50/100/200/500/1000 precision, threshold sweep from 96.0 to 99.5); the supplied full-test metrics copied verbatim with `recomputed_here: false`; and the XGBoost export check (loads in xgboost 3.2.0, 400 boosted rounds, 53 features, `binary:logistic`).
- **Scope caveat:** cohort metrics rank inside the supplied alert cohort (high base rate, scores in 95.3–99.98), so they are much lower than the full-test metrics and are not comparable to them. The original training run cannot be repeated because the uploads contain no raw transaction data, feature matrix, preprocessing or training code.

## `sentinelx_xgb_v2.json`

- **Size:** 2,674,809 bytes.
- **Booster:** `gbtree`, `binary:logistic`, 53 inputs, 400 boosted rounds, `scale_pos_weight` 1243.69019, saved by XGBoost 3.4.1, loaded with 3.2.0.
- **Missing for inference:** ordered feature names (booster has none), feature engineering code, historical lookup tables, fitted encoders. See **Limitations**.
- **Smoke check:** the loader runs the booster on a zero vector to confirm execution integrity only (raw output 2.56e-05); this is not a transaction prediction.

## Derived data (not artifacts)

- **SQLite ledger** at `data/sentinelx.db` (or `SENTINELX_DB_PATH`): feedback, cases, case notes/evidence/transactions, monitoring snapshots, audit log. Delete this file to reset analyst state; supplied artifacts are unaffected.
- **Doc sources** in `docs/`: `TECH_NOTE.md`, `ARCHITECTURE.md`, `API.md`, `LIMITATIONS.md`, `DEMO_SCRIPT.md`, `PITCH_DECK.md`, `ARTIFACTS.md`.

## Verify a file yourself

```bash
sha256sum artifacts/*
curl -s http://localhost:8000/api/artifacts | jq '.manifest, .integrity'
```
