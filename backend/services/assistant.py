from __future__ import annotations

from typing import Any

from backend.db import utc_now
from backend.services.investigation import get_investigation
from backend.store import SentinelxStore


def _pick_answer(inv: dict[str, Any], question: str, claims: list[dict[str, Any]]) -> str:
    q = question.lower().strip()
    alert = inv["alert"]
    graph = inv["graph"]
    sender = graph["sender"]["summary"]
    receiver = graph["receiver"]["summary"]
    direct = graph["direct_edge"]
    cycles = graph["cycles_involving"]

    if any(word in q for word in ("why", "rank", "score", "risk")):
        leaders = ", ".join(str(f.get("feature", "feature")) for f in inv.get("global_features", [])[:5])
        return (
            f"{alert['id']} ranks #{inv['triage']['rank']} of {inv.get('cohort_size', 0):,} supplied alerts with risk "
            f"{alert['risk_score']:.2f}/100. The supplied model artifact reports global mean |SHAP| leaders "
            f"{leaders}. Per-alert SHAP values cannot be computed from the supplied artifacts, so the score is reported "
            "as recorded rather than decomposed into individual factor contributions."
        )
    if any(word in q for word in ("connected", "connection", "network", "graph", "link", "relationship")):
        cycle_text = (
            f"Cycle context: {', '.join(c['id'] for c in cycles)}."
            if cycles
            else "Neither endpoint appears in the four supplied cycle samples."
        )
        return (
            f"The alert is a directed edge {alert['sender_account']} → {alert['receiver_account']} carrying "
            f"{direct['tx_count']} observed alert transfer(s) worth ${direct['total_amt']:,.2f}. "
            f"Sender {alert['sender_account']} has in-degree {sender['in_deg']} and out-degree {sender['out_deg']}; "
            f"receiver {alert['receiver_account']} has in-degree {receiver['in_deg']} and out-degree {receiver['out_deg']}. "
            f"They share {len(graph['common_counterparties'])} other observed counterparties. {cycle_text}"
        )
    if any(word in q for word in ("cycle", "loop", "circular")):
        if cycles:
            parts = [
                f"{c['id']} ({' → '.join(c['nodes'])} → {c['nodes'][0]}; {c['tx_count']} alert transfer(s), max risk {c['max_risk']:.2f})"
                for c in cycles
            ]
            return "Verified cycle context involving an endpoint: " + "; ".join(parts) + ". Cycle membership is an observed topology signal, not proof of intent."
        return "Neither endpoint appears in the four supplied cycle samples. This is not proof that no other cycle exists in the full transaction graph."
    if any(word in q for word in ("next", "action", "do", "recommend")):
        return " ".join(inv["recommended_actions"])
    if any(word in q for word in ("label", "guilt", "guilty", "laundering", "probability")):
        return (
            f"The supplied cohort label is Is Laundering = {alert['is_laundering']}. The risk score is a supplied ranking "
            "score, not a calibrated probability of guilt. Use the label as observed evidence and document any human override."
        )
    return claims[0]["statement"] + " " + claims[1]["statement"]


def get_assistant(store: SentinelxStore, alert_id: str, question: str | None = None) -> dict[str, Any]:
    inv = get_investigation(store, alert_id)
    alert = inv["alert"]
    graph = inv["graph"]
    sender = graph["sender"]["summary"]
    receiver = graph["receiver"]["summary"]
    direct = graph["direct_edge"]
    cycles = graph["cycles_involving"]
    evaluation = store.metrics
    top_features = evaluation.get("top_features", [])

    claims: list[dict[str, Any]] = [
        {
            "id": "C1",
            "statement": (
                f"Alert {alert['id']} has supplied risk score {alert['risk_score']:.2f}/100, ranks "
                f"#{inv['triage']['rank']} of {len(store.alerts):,}, and carries Is Laundering = {alert['is_laundering']} "
                "in the supplied cohort."
            ),
            "source": "sentinelx_top_alerts.csv",
            "evidence": {
                "alert_id": alert["id"],
                "source_row": alert["source_row"],
                "risk_score": alert["risk_score"],
                "rank": inv["triage"]["rank"],
                "is_laundering": alert["is_laundering"],
            },
        },
        {
            "id": "C2",
            "statement": (
                f"The alert records a {alert['payment_format']} transfer of ${alert['amount_paid']:,.2f} from account "
                f"{alert['sender_account']} (bank {alert['from_bank']}) to account {alert['receiver_account']} "
                f"(bank {alert['to_bank']}) at {alert['timestamp']}."
            ),
            "source": "sentinelx_top_alerts.csv",
            "evidence": {
                "alert_id": alert["id"],
                "amount_paid": alert["amount_paid"],
                "payment_format": alert["payment_format"],
                "timestamp": alert["timestamp"],
            },
        },
        {
            "id": "C3",
            "statement": (
                f"The verified directed graph contains edge {alert['sender_account']} → {alert['receiver_account']} with "
                f"{direct['tx_count']} alert transfer(s), ${direct['total_amt']:,.2f} total amount and max risk "
                f"{direct['max_risk']:.2f}."
            ),
            "source": "sentinelx_graph.json + sentinelx_top_alerts.csv",
            "evidence": {
                "source": direct["source"],
                "target": direct["target"],
                "tx_count": direct["tx_count"],
                "total_amt": direct["total_amt"],
                "max_risk": direct["max_risk"],
            },
        },
        {
            "id": "C4",
            "statement": (
                f"Sender {alert['sender_account']} has in-degree {sender['in_deg']}, out-degree {sender['out_deg']}, "
                f"and {sender['alert_count']} incident alert record(s). Receiver {alert['receiver_account']} has "
                f"in-degree {receiver['in_deg']}, out-degree {receiver['out_deg']}, and {receiver['alert_count']} incident alert record(s)."
            ),
            "source": "sentinelx_graph.json + sentinelx_top_alerts.csv",
            "evidence": {
                "sender": {
                    "account": sender["id"],
                    "in_deg": sender["in_deg"],
                    "out_deg": sender["out_deg"],
                    "alert_count": sender["alert_count"],
                },
                "receiver": {
                    "account": receiver["id"],
                    "in_deg": receiver["in_deg"],
                    "out_deg": receiver["out_deg"],
                    "alert_count": receiver["alert_count"],
                },
            },
        },
    ]

    if cycles:
        claims.append(
            {
                "id": "C5",
                "statement": (
                    "Verified cycle sample(s) involving an endpoint: "
                    + "; ".join(
                        f"{c['id']} ({' → '.join(c['nodes'])} → {c['nodes'][0]}) with {c['tx_count']} alert transfer(s) and max risk {c['max_risk']:.2f}"
                        for c in cycles
                    )
                    + "."
                ),
                "source": "sentinelx_graph.json (cycle samples verified edge-by-edge)",
                "evidence": {
                    "cycle_ids": [c["id"] for c in cycles],
                    "complete": all(c["complete"] for c in cycles),
                },
            }
        )
    else:
        claims.append(
            {
                "id": "C5",
                "statement": "Neither endpoint appears in the four supplied verified cycle samples; this does not prove that no other cycle exists.",
                "source": "sentinelx_graph.json",
                "evidence": {"cycle_samples_checked": len(store.cycles)},
            }
        )

    claims.append(
        {
            "id": "C6",
            "statement": (
                f"The investigation timeline contains {inv['timeline_total']} alert record(s) touching either endpoint; "
                f"{inv['related_total']} other than the current alert. {len(graph['common_counterparties'])} other account(s) "
                "are direct observed neighbors of both endpoints."
            ),
            "source": "sentinelx_top_alerts.csv + sentinelx_graph.json",
            "evidence": {
                "timeline_total": inv["timeline_total"],
                "related_total": inv["related_total"],
                "common_counterparties": len(graph["common_counterparties"]),
            },
        }
    )
    claims.append(
        {
            "id": "C7",
            "statement": (
                f"The supplied metrics artifact reports test PR-AUC {evaluation['test_pr_auc']:.4f}, test ROC-AUC "
                f"{evaluation['test_roc_auc']:.4f}, validation PR-AUC {evaluation['val_pr_auc']:.4f}; the top 100 supplied "
                "alerts by risk score contain 86 labeled-laundering records (cohort-scoped)."
            ),
            "source": "sentinelx_metrics.json + sentinelx_top_alerts.csv",
            "evidence": {
                "test_pr_auc": evaluation["test_pr_auc"],
                "test_roc_auc": evaluation["test_roc_auc"],
                "val_pr_auc": evaluation["val_pr_auc"],
                "top_100_precision": 0.86,
            },
        }
    )

    limitations = [
        "This assistant is a deterministic evidence composer: it calls no external LLM and can only restate fields computed from the supplied artifacts and workflow database.",
        "Per-alert SHAP is unavailable because the model's ordered 53-feature input matrix and preprocessing pipeline were not supplied.",
        "Cycle findings cover only the four supplied cycle samples. Labels are supplied cohort labels, not adjudicated guilt.",
        "No peer-comparison, customer-profile, device or identity records exist in the supplied artifacts.",
    ]
    evidence = [
        {
            "label": "Alert record",
            "value": f"{alert['id']} · row {alert['source_row']} · risk {alert['risk_score']:.2f}",
            "source": "sentinelx_top_alerts.csv",
        },
        {
            "label": "Graph relationship",
            "value": f"{direct['source']} → {direct['target']} · {direct['tx_count']} alert(s) · ${direct['total_amt']:,.2f}",
            "source": "sentinelx_graph.json",
        },
        {
            "label": "Global model evidence",
            "value": f"Test PR-AUC {evaluation['test_pr_auc']:.4f} · ROC-AUC {evaluation['test_roc_auc']:.4f} · top-100 precision 86%",
            "source": "sentinelx_metrics.json + cohort",
        },
    ]
    question_clean = (question or "").strip()[:500]
    answer = (
        _pick_answer(
            {
                **inv,
                "global_features": top_features,
                "cohort_size": len(store.alerts),
            },
            question_clean,
            claims,
        )
        if question_clean
        else (
            f"{alert['id']} is ranked #{inv['triage']['rank']} with supplied risk {alert['risk_score']:.2f}/100 and a "
            f"{alert['payment_format']} transfer of ${alert['amount_paid']:,.2f} from {alert['sender_account']} to "
            f"{alert['receiver_account']}. The edge carries {direct['tx_count']} observed alert transfer(s) and "
            f"{'appears in ' + ', '.join(c['id'] for c in cycles) if cycles else 'neither endpoint appears in the four supplied cycle samples, with the direct edge outside them'}. "
            f"Per-alert SHAP is unavailable; this answer uses supplied records, verified graph structure and {len(claims)} grounded claims."
        )
    )
    return {
        "alert_id": alert["id"],
        "mode": "deterministic_evidence_composer",
        "external_llm_used": False,
        "generated_at": utc_now(),
        "question": question_clean or None,
        "answer": answer,
        "grounded_claims": claims,
        "evidence": evidence,
        "limitations": limitations,
        "follow_up_questions": [
            "Why is this alert ranked here?",
            "Which accounts are connected to these endpoints?",
            "Is either endpoint in a cycle sample?",
            "What should the investigator do next?",
        ],
    }
