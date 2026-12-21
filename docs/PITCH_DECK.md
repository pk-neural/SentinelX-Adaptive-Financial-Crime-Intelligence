# SentinelX — Six-Slide Pitch & Speaker Notes

**WCE Hackathon 2027 · Team SentinelX**

---

## Slide 1 — Title

**SentinelX**
Adaptive Financial Crime Intelligence Platform

*Turn 2,000 ranked alerts into defensible decisions — without inventing evidence.*

**Speaker notes:** SentinelX takes a real ranked alert cohort, reconciles it with an account graph, and gives investigators one workspace to triage, connect, monitor and document financial-crime alerts. Everything you see is computed from the supplied artifacts.

---

## Slide 2 — The problem

- Alert queues overwhelm analysts: 2,000 alerts in ten days, 28.45% labelled laundering in the cohort, and no time to check each one by hand.
- Scores alone don't tell an investigator *why* an alert matters, *who* the counterparties are, or *whether the pattern is moving*.
- Compliance teams need an audit trail that stands up to review.

**Speaker notes:** Our cohort base rate is 28.45%. Model precision at the top of the list is strong — 86% in the top 100 — but investigators still need evidence, structure and a record of their reasoning.

---

## Slide 3 — What SentinelX does

1. **Detection** — filtered, searchable queue with threshold analysis; top 100 precision 86%, top 50 96%.
2. **Connect** — reconciled graph of 3,189 accounts and 1,959 edges; four verified cycle samples; shortest-path search.
3. **Monitor** — time-window comparisons with PSI drift and severity alerts; saved audit snapshots.
4. **Feedback & Cases** — analyst decisions, agreement with supplied labels, case dossiers with notes, evidence and exports.
5. **Evidence assistant** — deterministic, source-cited answers; no external LLM.

**Speaker notes:** Live demo order: Overview → Detection (`SX-0001`) → Connect (`800248110` cycle) → Monitor → Feedback/Cases.

---

## Slide 4 — Measured results (not projections)

| Metric | Value | Scope |
| --- | --- | --- |
| Test PR AUC | 0.276 | Supplied aggregate |
| Test ROC AUC | 0.983 | Supplied aggregate |
| Validation PR AUC | 0.153 | Supplied aggregate |
| Top-100 precision | 86% (86/100) | Cohort-scoped |
| Top-50 precision | 96% (48/50) | Cohort-scoped |
| Precision @ threshold 99 | 50.7% | Cohort-scoped |

Artifact reconciliation: 2,000 alerts ↔ 1,959 edges, $4.19B matched exactly, 4/4 cycles verified.

**Speaker notes:** We report the validation PR AUC (0.153) alongside the strong top-of-list precision because calibration matters. We never present unavailable metrics — full-test confusion matrices, per-alert SHAP and challenger models are explicitly marked unavailable in the product.

---

## Slide 5 — Why it is trustworthy

- **Artifacts are the only source of truth:** SHA-256 manifest, live reconciliation checks, no hardcoded metrics in the UI.
- **Unavailable stays unavailable:** `/api/predict` returns 503 with missing components; SHAP and challengers are not fabricated.
- **Auditable analyst layer:** every review, case edit and snapshot appends to an audit log; supplied labels are never overwritten.
- **Bounded claims:** cohort-scoped curves are labelled; four cycles are verified samples, not a global count.

**Speaker notes:** The hardest engineering decision was refusing to fake the parts not present in the bundle. That honesty is the product differentiator for regulated environments.

---

## Slide 6 — Architecture & next steps

- Next.js static frontend + FastAPI backend + SQLite ledger; one command to run (`./scripts/start.sh`).
- Ships with 7 documentation modules, 40 API endpoints, pytest suite and responsive mobile/desktop UI.

**Next steps:** reconnect the original feature pipeline to enable live scoring and SHAP; add SSO and case assignment; schedule monitoring snapshots; add case-management integrations.

**Speaker notes:** Ask us about calibration, graph sparsity or how we'd extend this to a full ledger. Thank you.

---

## Judge Q&A

**Why is validation PR AUC only 0.15?** It is the supplied aggregate. On this imbalanced cohort (28.45% base rate) it is modestly above chance, while ranking precision at the top is strong. We show both so the calibration caveat is visible.

**Can it score a new transaction?** Not in this build, by design. The 53-feature mapping and preprocessing were not supplied, so we refuse to guess and return an explicit 503 with the missing components.

**Did you find real bugs in the supplied work?** Yes — edge timestamps rendered as 1970 because epoch seconds were treated as nanoseconds; we fixed the loader and added a reconciliation check. The graph/alert totals also reconcile exactly.

**How does the assistant work without an LLM?** It composes answers from alert and graph fields and cites each claim's source, so it cannot hallucinate numbers.

**Is the monitoring real ML drift?** It is window comparison and PSI/KS on observable alert fields, explicitly scoped; it does not claim production feature drift.
