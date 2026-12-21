# Judge Demo Script (7 minutes)

Open the app on a laptop or phone browser at the preview URL. The demo uses real artifact data only; every number below is reproducible in the UI.

## 0:00–0:40 — Overview
1. Land on **Overview**. Point out the hero KPIs: 2,000 alerts, 569 labelled laundering (28.45%), test PR AUC 0.276, test ROC AUC 0.983, top-100 precision 86%, 3,189 graph nodes, 1,959 edges, 4 verified cycles.
2. Scroll to the integrity panel: "All alerts reconcile with graph edges" and "4 of 4 cycle samples verified". This is the trust anchor for the rest of the demo.

## 0:40–2:15 — Detection
1. Open **Detection**. The queue is sorted by risk descending; the top row is `SX-0001` (risk 99.98).
2. Type `SX-0001` in search to isolate it; click **Open dossier**.
3. In the dossier: triage rank 1, supplied score, deterministic signals (amount, bank, risk bucket, shared edge, cycle membership if any), and the graph context card showing the sender→receiver edge and whether it sits on a cycle.
4. Point to **Model factors**: per-alert SHAP is marked *unavailable* with the reason. Say: "We don't invent explanations the artifact can't support."
5. Show the **Record review** form: pick "Suspicious", add a note, save. Toast confirms; the row now shows a review badge.
6. Use the natural-language box: type `high risk alerts above 99` and press Enter. The page applies the parsed filter and shows 420 alerts.

## 2:15–3:30 — Connect (graph & assistant)
1. Open **Connect** from the sidebar. The overview graph loads around hub `81235E8B0`.
2. Click **Focus sender** on the alert context card if you came from an alert; otherwise type `800248110` (a node in cycle `CYC-01`) and press **Apply**.
3. In the network, cycle nodes are highlighted. Click a node to open the **Account dossier** on the right: degree, alert counts, on-cycle flag, top alerts, cycle chips.
4. Open the **Shortest path** card, enter source `800248110` and target `800052EF0`, click **Find path** — one hop along the verified cycle.
5. Scroll to **Verified cycle samples**: four cards (`CYC-01` 3-account loop, `CYC-02`/`CYC-03`/`CYC-04` 2-account pairs). Expand **Show edges** to show edge-by-edge amounts and risk.
6. Switch to the **Evidence assistant** tab, keep `SX-0001`, click a suggested question. Read the grounded claims with sources; note "external LLM used: no".

## 3:30–4:30 — Monitor
1. Open **Monitor**. Default preset is chronological thirds, threshold 99.0. Status card and per-window statistics load immediately.
2. Scroll to the comparison block: metric table (counts, average amount, label rate, precision/recall at threshold, cohort PR AUC) plus the PSI drift chart. Interpretation caveat note explains that windows are timestamp-sorted, not risk-ranked.
3. Drag the threshold slider to 98.0 and click **Run comparison**; precision/recall update.
4. In **Saved monitoring snapshots**, save a snapshot labelled "Demo run". Open it with **View** to show the stored result.

## 4:30–5:30 — Feedback & Cases
1. Open **Feedback**: reviewed count (1 after the detection step), decision mix, human-vs-label agreement, and the audit trail entry. Edit the review to "Needs review" to show updates are audited.
2. Open **Cases**, click **New case**, title "Demo investigation", link alert `SX-0001`, create.
3. Inside the case workspace: link `SX-0002`, add a note "Confirmed shared edge with CYC-01", add evidence type `graph` reference `CYC-01`. Change status to **In review** and save.
4. Click **Case brief (Markdown)** or **Full dossier export** to download the generated document.

## 5:30–6:30 — Model Intelligence & Docs
1. Open **Model Intelligence**: inspected booster (53 inputs, 400 rounds), smoke check result, supplied metrics vs cohort top-k table (top 50 96%, top 100 86%, top 200 69%), threshold sweep, global feature importance.
2. Point to the **Unavailable** cards (per-alert SHAP, challengers) and the missing-pipeline-component list with the exact `503` predict behaviour.
3. Open **Docs → Limitations** to show governance posture.

## 6:30–7:00 — Close & Pitch
Open **Pitch** for the six-slide summary and close on the impact line: a triage workflow that cuts reviewer time by ranking to 86% precision in the top 100 while refusing to fabricate evidence it does not have.

## Recovery steps
- If an API call fails, refresh the page; the backend rebuilds the in-memory store from `artifacts/` on restart.
- If a toast says an alert is already reviewed, find it in the Feedback ledger and use **Edit**.
- If the graph looks empty, press **Clear** then **Apply** to return to the overview graph.
- If a port conflict occurs in dev, run `PORT=3001 npm run dev`.
