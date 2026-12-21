# SentinelX Technical Note

## 1. What was supplied

The hackathon bundle contains four files under `artifacts/`:

| File | Role | Size / rows |
| --- | --- | --- |
| `sentinelx_top_alerts.csv` | 2,000 ranked top alerts with supplied scores and labels | 2,000 data rows |
| `sentinelx_graph.json` | Account graph: 3,189 nodes, 1,959 directed edges, 4 cycle samples | JSON |
| `sentinelx_metrics.json` | Aggregate model metrics and top features | small JSON |
| `sentinelx_xgb_v2.json` | Trained XGBoost booster (53 inputs, 400 boosted rounds) | ~2.67 MB |

No customer master data, no full transaction ledger, no training code, no preprocessing code, and no per-alert SHAP values were supplied. Everything in the application is derived from these four artifacts plus a local SQLite ledger for analyst actions (feedback, cases, snapshots, audit trail).

## 2. Artifact audit (verified at load time)

The backend re-checks the bundle on startup and exposes the result at `GET /api/artifacts`:

- **Alerts ↔ graph reconciliation:** every alert's sender and receiver exists as a graph node, every `(sender, receiver)` pair exists as an edge, edge `tx_count` sums to 2,000, and edge `total_amt` sums to `$4,194,324,343.10` — identical to the alert amount total.
- **Cycle samples:** all four supplied cycles (`CYC-01` to `CYC-04`) were verified edge by edge against the graph: three 2-account loops and one 3-account loop, covering 9 distinct accounts. This verifies the samples; it is not a claim that only four cycles exist.
- **Integrity flags:** `all_alert_accounts_exist_in_graph`, `all_alert_pairs_exist_as_edges`, `all_cycles_have_all_directed_edges` are all `true`.
- **Cohort facts:** 2,000 alerts, 569 labelled laundering (base rate 28.45%), risk scores 95.30–99.98, timestamps 2022-09-09 to 2022-09-18, payment formats ACH (1,997) and Bitcoin (3), 960 distinct banks.

One bug was found and fixed during the audit: numeric timestamps were being formatted as nanoseconds, which rendered every graph edge as `1970-01-01`. Edge `first_seen` / `last_seen` now use epoch seconds and reconcile with alert timestamps.

## 3. Model status — honest scope

The XGBoost booster loads and executes (`libxgboost` 3.2.0 reads an artifact saved by 3.4.1). A zero-vector smoke check confirms loader/execution integrity only.

**Not reconstructable from the bundle:**

- The ordered 53-feature name mapping — the exported booster has no `feature_names`.
- The chronological feature-engineering code (count, amount, frequency, seconds-since-previous features).
- Historical account/bank lookup tables and fitted preprocessing encoders.

Because of this, the application **does not expose a live `/api/predict` scoring endpoint** (it returns `503 pipeline_unavailable` with the exact missing components) and **does not show per-alert SHAP values**. Both are reported as unavailable rather than fabricated.

## 4. Measured results

Supplied aggregate metrics (`sentinelx_metrics.json`):

| Metric | Value |
| --- | --- |
| Validation PR AUC | 0.1527 |
| Test PR AUC | 0.2760 |
| Test ROC AUC | 0.9829 |

Cohort-scoped metrics computed by the backend from the 2,000 ranked alerts (not the full test set):

| Slice | Positives | Precision | Lift vs base rate |
| --- | --- | --- | --- |
| Top 50 | 48 | 96.0% | 3.37× |
| Top 100 | 86 | 86.0% | 3.02× |
| Top 200 | 138 | 69.0% | 2.43× |
| Top 500 | 243 | 48.6% | 1.71× |
| Top 1,000 | 384 | 38.4% | 1.35× |

`scripts/evaluate.py` (config `configs/evaluation.json`) independently recomputes the cohort ranking metrics and records them in `artifacts/sentinelx_evaluation_metrics.json`: ROC-AUC 0.6881 and average precision 0.5380 within the supplied cohort, threshold sweep 96.0–99.5, and an XGBoost export check (400 boosted rounds, 53 features, `binary:logistic`, loads in xgboost 3.2.0). These cohort numbers are much lower than the supplied full-test metrics because the cohort is a high-base-rate, narrow-band slice, and they are labelled as such.

At the default high threshold of 99.0: 420 alerts selected, 213 true positives, 207 false positives, 356 false negatives → precision 50.7%, recall 37.4%, F1 0.431 on the cohort. A note on calibration: the supplied model's validation PR AUC (0.15) is only modestly above the 28.45% cohort base rate on these aggregate figures, while ranking precision at the top of the cohort is strong. Both facts are shown together in the Model Intelligence page so judges see the ranking strength and the calibration caveat side by side.

## 5. Graph analysis

- 3,189 account nodes, 1,959 directed edges, zero isolated nodes.
- 1,252 weakly connected components; the largest has 19 accounts (0.6% of nodes) — this is a sparse, hub-and-spoke alert cohort, not a dense network.
- 4 verified cycle samples covering 9 accounts; 3 bidirectional pairs.
- The highest-degree hub is `81235E8B0` (in-degree 10, 12 incoming transactions, $72.2M inbound), used as the default graph overview focus.
- Shortest-path search is bounded to 6 hops and reports the exact node chain; entity dossiers list every alert tied to an account.

## 6. Decisions

1. **Artifacts are the single source of truth.** No metric, score or graph fact in the UI is hand-typed; everything comes from API responses computed from the files.
2. **Unavailable means visibly unavailable.** Missing pipeline parts are listed by name rather than mocked.
3. **The evidence assistant is deterministic.** Answers are composed from artifact fields with explicit sources; no external LLM is called, so answers cannot hallucinate figures.
4. **Analyst data is isolated.** Feedback, cases and snapshots live in SQLite with an append-only audit table; supplied labels are never overwritten.
5. **Monitoring is cohort-scoped.** Window drift compares observable fields across time windows; it does not claim production feature drift.
