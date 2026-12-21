# Limitations & Responsible Use

SentinelX is built to be honest about what the supplied artifacts can and cannot support. Every gap below is surfaced in the product as an explicit "unavailable" state rather than filled with invented numbers.

## 1. Data scope

- **Cohort, not the full ledger.** The 2,000 alerts are already the top-alert cohort ranked by the supplied model. The full transaction population is absent, so total-population alert rates, false-positive rates against all transactions, and population-level calibration cannot be computed.
- **Short time window.** Alerts span 2022-09-09 to 2022-09-18. Monitoring splits compare windows inside these ten days; they cannot show seasonal or long-horizon drift.
- **Sparse graph.** The graph covers only accounts appearing in the 2,000 alerts: 3,189 nodes across 1,252 connected components, the largest of which has 19 accounts. It is a view of alerted flows, not a bank-wide network.
- **Four cycle samples.** `CYC-01` to `CYC-04` were verified edge by edge, but the bundle does not include an exhaustive cycle enumeration. The UI says "verified samples", never "all cycles".
- **No identity data.** Accounts are opaque identifiers; there are no customer names, KYC records, sanctions lists or device/IP signals. Nothing here supports identity resolution or screening claims.

## 2. Model limitations

- **No live scoring.** The XGBoost booster (53 inputs, 400 rounds) loads and runs, but the ordered feature names, feature engineering code, historical lookup tables and fitted encoders were not supplied. `POST /api/predict` therefore returns `503 pipeline_unavailable` with the missing components listed.
- **No per-alert SHAP.** Explanation values require the 53-feature matrix in the model's original order. The product shows supplied global feature importance and cohort-scoped factor analysis instead, and labels per-alert SHAP as unavailable.
- **Aggregate metrics only.** `sentinelx_metrics.json` provides validation PR AUC (0.1527), test PR AUC (0.2760) and test ROC AUC (0.9829). No full test labels/scores were supplied, so full-test precision/recall/F1, confusion matrices and PR/ROC curves cannot be reconstructed. Curves shown on the Model Intelligence page are cohort-scoped and labelled as such.
- **Calibration caveat.** Validation PR AUC (0.15) is only modestly above the 28.45% base rate, while top-of-cohort precision is strong (86% in the top 100). Ranking quality and probability calibration must be read together; scores should not be read as calibrated probabilities.
- **No challenger models.** No Isolation Forest, logistic baseline or log-loss comparison artifacts were supplied. Champion–challenger rows for challengers are marked unavailable, not estimated.

## 3. Monitoring limitations

- Window comparisons measure movement in **observable alert fields** (volume, amounts, label rate, risk distribution, payment format and bank mix). They do not prove production feature drift or model degradation, because raw feature values and live scores are not available.
- PSI and KS statistics are computed on the small cohort windows and should be treated as directional indicators, with the window sizes shown alongside them.
- Snapshots store the computed result at save time for audit; they are not a live monitoring service and have no scheduler or paging.

## 4. Analyst workflow limitations

- Feedback, cases and snapshots are stored locally in SQLite. There is no multi-user authentication, role separation or SSO in this deployment; anyone with access to the host can write to the ledger. Put the app behind an authenticated reverse proxy before exposing write endpoints.
- The evidence assistant is deterministic: it composes answers from artifact fields with citations and does not call an external LLM. It can explain supplied evidence but cannot reason beyond the artifact contents or draft free-form narratives.
- Case exports and briefs are Markdown/PDF documents for review support, not legal filings.

## 5. Responsible use

- **Decision support, not automated action.** Alerts are prioritised for human review. SentinelX never freezes accounts, files reports or sends external communications.
- **Do not infer protected or personal attributes.** The data contains none, and analysts should not attempt to enrich accounts with such attributes.
- **Keep supplied labels immutable.** Analyst feedback is stored separately; the original dataset labels remain the benchmark for agreement metrics.
- **Report metrics with scope.** Any figure quoted from SentinelX should carry its scope label (cohort-scoped vs supplied aggregate).
- **Data handling.** The supplied CSV contains account identifiers and transaction amounts. Treat exports and the local SQLite database as sensitive and avoid committing them to public repositories.
