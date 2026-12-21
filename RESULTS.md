# Recorded results

Generated from the real artifacts by `.venv/bin/python scripts/evaluate.py --config configs/evaluation.json`
(config: `configs/evaluation.json`; full machine-readable output: `artifacts/sentinelx_evaluation_metrics.json`).

## Evaluation

- Cohort: 2,000 labelled alerts (`artifacts/sentinelx_top_alerts.csv`), 569 positives, base rate 0.2845.
- Cohort ranking metrics (recomputed): ROC-AUC 0.6881, average precision 0.5380, Brier 0.6807.
- Top-k precision: k=50 → 0.96 (48 positives), k=100 → 0.86 (86), k=200 → 0.69 (138), k=500 → 0.486 (243), k=1000 → 0.384 (384).
- Threshold sweep 96.0–99.5 with precision/recall/F1 and confusion counts (see JSON).
- Supplied full-test metrics (`artifacts/sentinelx_metrics.json`, copied verbatim, `recomputed_here: false`):
  val PR-AUC 0.1527, test PR-AUC 0.2760, test ROC-AUC 0.9829, plus top-12 global mean |SHAP| features.

## Model export check

- `artifacts/sentinelx_xgb_v2.json` loads in xgboost 3.2.0: 400 boosted rounds, 53 features, `binary:logistic`,
  `scale_pos_weight` 1243.69019, no feature names embedded.

## Scope

The supplied uploads contain no raw transaction data, feature matrix, preprocessing or training code, so the
original training run cannot be repeated here. Cohort metrics rank inside a high-base-rate, narrow-band slice
and are not comparable to the full-test aggregates.
