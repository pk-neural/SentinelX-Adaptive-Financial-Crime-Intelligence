from __future__ import annotations

import statistics
from datetime import datetime, timezone
from typing import Any

from backend.config import HIGH_THRESHOLD_DEFAULT, MEDIUM_THRESHOLD_DEFAULT
from backend.db import get_connection
from backend.services.detection import enrich_alert
from backend.services.feedback import get_feedback
from backend.services.graph import build_neighborhood, get_entity
from backend.store import SentinelxStore


def _relationship(alert: dict[str, Any], sender: str, receiver: str) -> str:
    a_sender = alert["sender_account"] == sender
    a_receiver = alert["receiver_account"] == receiver
    b_sender = alert["sender_account"] == receiver
    b_receiver = alert["receiver_account"] == sender
    if a_sender and a_receiver:
        return "same_direction"
    if b_sender and b_receiver:
        return "reverse_direction"
    if a_sender or a_receiver:
        return f"shares_{sender if a_sender else receiver}"
    if b_sender or b_receiver:
        return f"shares_{receiver if b_sender else sender}"
    return "related_account"


def _workflow_for_alert(alert_id: str) -> dict[str, Any]:
    feedback = get_feedback(alert_id)
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT c.case_ref, c.title, c.status, c.priority, c.assignee, ct.added_at
            FROM cases c JOIN case_transactions ct ON ct.case_ref = c.case_ref
            WHERE ct.transaction_id = ?
            ORDER BY ct.added_at DESC
            """,
            (alert_id,),
        ).fetchall()
    finally:
        conn.close()
    return {
        "feedback": feedback,
        "cases": [dict(row) for row in rows],
    }


def get_investigation(
    store: SentinelxStore,
    alert_id: str,
    *,
    high: float = HIGH_THRESHOLD_DEFAULT,
    medium: float = MEDIUM_THRESHOLD_DEFAULT,
) -> dict[str, Any]:
    alert = store.alerts_by_id.get(alert_id.upper())
    if not alert:
        raise LookupError(f"Alert '{alert_id}' was not found.")
    enriched = enrich_alert(store, alert, high=high, medium=medium)
    sender = alert["sender_account"]
    receiver = alert["receiver_account"]

    sender_entity = get_entity(store, sender)
    receiver_entity = get_entity(store, receiver)
    raw_direct = store.edge_by_pair.get((sender, receiver))
    if raw_direct is None:
        raise LookupError("The verified graph is missing this alert's directed relationship.")

    from backend.services.graph import _edge_payload  # local import keeps public surface small

    direct_edge = _edge_payload(store, raw_direct)

    cycle_map: dict[str, dict[str, Any]] = {}
    for cycle in store.cycles:
        if sender in cycle["nodes"] or receiver in cycle["nodes"]:
            cycle_map[cycle["id"]] = cycle
    cycles_involving = list(cycle_map.values())

    related_all = [
        a
        for a in store.alerts
        if a["id"] != alert["id"]
        and (
            a["sender_account"] in {sender, receiver}
            or a["receiver_account"] in {sender, receiver}
        )
    ]
    related_all.sort(key=lambda a: (a["timestamp_ms"], a["id"]))
    timeline_alerts = [alert] + related_all
    timeline_alerts.sort(key=lambda a: (a["timestamp_ms"], a["id"]))
    timeline = [
        {
            "id": a["id"],
            "timestamp": a["timestamp"],
            "timestamp_ms": a["timestamp_ms"],
            "sender_account": a["sender_account"],
            "receiver_account": a["receiver_account"],
            "from_bank": a["from_bank"],
            "to_bank": a["to_bank"],
            "amount_paid": a["amount_paid"],
            "payment_format": a["payment_format"],
            "risk_score": a["risk_score"],
            "is_laundering": a["is_laundering"],
            "is_current": a["id"] == alert["id"],
            "relationship": "current_alert"
            if a["id"] == alert["id"]
            else _relationship(a, sender, receiver),
        }
        for a in timeline_alerts
    ]

    adjacency: dict[str, set[str]] = {}
    for u, v in store.graph.edges():
        adjacency.setdefault(u, set()).add(v)
        adjacency.setdefault(v, set()).add(u)
    shared_nodes = (adjacency.get(sender, set()) & adjacency.get(receiver, set())) - {sender, receiver}
    common_counterparties = []
    for node in shared_nodes:
        meta = store.node_meta[node]
        common_counterparties.append(
            {
                "account": node,
                "degree": meta["degree"],
                "max_risk": meta["max_risk"],
                "on_cycle": meta["on_cycle"],
                "total_volume": round(meta["incoming_amount"] + meta["outgoing_amount"], 2),
            }
        )
    common_counterparties.sort(key=lambda c: (-c["degree"], -c["total_volume"], c["account"]))

    amounts = sorted(a["amount_paid"] for a in store.alerts)
    amount_paid = alert["amount_paid"]
    amount_rank = sum(1 for value in amounts if value < amount_paid) + 1
    amount_percentile = round(sum(1 for value in amounts if value <= amount_paid) / len(amounts) * 100, 2)

    incident_other_amounts = [
        a["amount_paid"]
        for a in related_all
        if a["sender_account"] in {sender, receiver} or a["receiver_account"] in {sender, receiver}
    ]
    entity_median_amount = statistics.median(incident_other_amounts) if incident_other_amounts else None
    amount_ratio = (
        round(amount_paid / entity_median_amount, 3)
        if entity_median_amount and entity_median_amount > 0
        else None
    )

    signal_rows: list[dict[str, Any]] = [
        {
            "code": "RANK",
            "label": "Ranked alert",
            "detail": f"Ranks #{store.rank_by_id[alert['id']]} of {len(store.alerts):,} supplied alerts by risk score ({alert['risk_score']:.2f}/100).",
            "severity": "attention" if enriched["risk_category"] == "high" else "notice",
            "evidence": {"rank": store.rank_by_id[alert["id"]], "risk_score": alert["risk_score"]},
        },
        {
            "code": "COHORT_LABEL",
            "label": "Supplied cohort label",
            "detail": "Marked Is Laundering = 1 in the supplied cohort." if alert["is_laundering"] else "Marked Is Laundering = 0 in the supplied cohort.",
            "severity": "notice" if alert["is_laundering"] else "info",
            "evidence": {"is_laundering": alert["is_laundering"]},
        },
        {
            "code": "DIRECT_EDGE",
            "label": "Observed directed relationship",
            "detail": (
                f"The graph edge {sender} → {receiver} aggregates {direct_edge['tx_count']} alert transfer(s) "
                f"totaling ${direct_edge['total_amt']:,.2f}; max risk {direct_edge['max_risk']:.2f}."
            ),
            "severity": "notice",
            "evidence": {
                "tx_count": direct_edge["tx_count"],
                "total_amt": direct_edge["total_amt"],
                "max_risk": direct_edge["max_risk"],
                "on_cycle": direct_edge["on_cycle"],
            },
        },
    ]
    if direct_edge["tx_count"] > 1:
        signal_rows.append(
            {
                "code": "REPEATED_PAIR",
                "label": "Repeated directed relationship",
                "detail": f"This ordered account pair appears in {direct_edge['tx_count']} supplied alerts.",
                "severity": "notice",
                "evidence": {"tx_count": direct_edge["tx_count"], "alert_ids": direct_edge["alert_ids"]},
            }
        )
    if direct_edge["on_cycle"]:
        cycle_ids = sorted({c["id"] for c in cycles_involving if any((e.get("source"), e.get("target")) == (sender, receiver) for e in c["edges"])})
        signal_rows.append(
            {
                "code": "CYCLE_EDGE",
                "label": "Edge sits on a verified cycle path",
                "detail": f"The direct edge is part of supplied cycle sample(s): {', '.join(cycle_ids)}.",
                "severity": "attention",
                "evidence": {"cycle_ids": cycle_ids},
            }
        )
    elif cycles_involving:
        signal_rows.append(
            {
                "code": "ENTITY_IN_CYCLE",
                "label": "An endpoint appears in a verified cycle sample",
                "detail": f"{' and '.join(sorted({cycle['id'] for cycle in cycles_involving}))} include {sender} or {receiver}, though not this direct edge.",
                "severity": "notice",
                "evidence": {"cycle_ids": sorted({cycle["id"] for cycle in cycles_involving})},
            }
        )
    else:
        signal_rows.append(
            {
                "code": "NO_CYCLE_MATCH",
                "label": "No cycle sample contains either endpoint",
                "detail": "Neither account appears in the four supplied cycle samples. This does not establish that no other cycle exists.",
                "severity": "info",
                "evidence": {"cycle_samples_checked": len(store.cycles)},
            }
        )
    if amount_ratio is not None and amount_ratio >= 2:
        signal_rows.append(
            {
                "code": "AMOUNT_LEVEL",
                "label": "Amount above the account-pair alert median",
                "detail": f"Amount Paid is {amount_ratio:.2f}× the median of {len(incident_other_amounts)} other alerts touching these accounts (${entity_median_amount:,.2f}).",
                "severity": "notice" if amount_ratio < 4 else "attention",
                "evidence": {"ratio": amount_ratio, "median": round(entity_median_amount, 2), "amount_paid": amount_paid},
            }
        )
    elif amount_ratio is not None and amount_ratio <= 0.5:
        signal_rows.append(
            {
                "code": "AMOUNT_LEVEL",
                "label": "Amount below the account-pair alert median",
                "detail": f"Amount Paid is {amount_ratio:.2f}× the median of {len(incident_other_amounts)} other alerts touching these accounts (${entity_median_amount:,.2f}).",
                "severity": "info",
                "evidence": {"ratio": amount_ratio, "median": round(entity_median_amount, 2), "amount_paid": amount_paid},
            }
        )
    if amount_paid >= 1000 and abs(amount_paid - round(amount_paid / 1000) * 1000) < 0.01:
        signal_rows.append(
            {
                "code": "ROUND_AMOUNT",
                "label": "Round-thousand amount",
                "detail": f"Amount Paid is an exact multiple of $1,000 ({amount_paid:,.2f}).",
                "severity": "info",
                "evidence": {"amount_paid": amount_paid},
            }
        )
    if alert["from_bank"] != alert["to_bank"]:
        signal_rows.append(
            {
                "code": "CROSS_BANK",
                "label": "Cross-bank transfer",
                "detail": f"Funds move from bank {alert['from_bank']} to bank {alert['to_bank']}.",
                "severity": "info",
                "evidence": {"from_bank": alert["from_bank"], "to_bank": alert["to_bank"]},
            }
        )
    if common_counterparties:
        signal_rows.append(
            {
                "code": "SHARED_COUNTERPARTIES",
                "label": "Shared observed counterparties",
                "detail": f"The sender and receiver each connect directly to {len(common_counterparties)} other account(s): {', '.join(c['account'] for c in common_counterparties[:3])}.",
                "severity": "notice",
                "evidence": {"count": len(common_counterparties), "accounts": [c["account"] for c in common_counterparties[:8]]},
            }
        )

    neighborhood = build_neighborhood(store, sender, hops=1, max_nodes=70, mode="alert")
    if receiver not in {n["id"] for n in neighborhood["nodes"]}:
        # Guaranteed when the direct edge exists, but keep the seed explicit if caps ever change.
        neighborhood = build_neighborhood(store, sender, hops=1, max_nodes=120, mode="alert")

    hour = datetime.fromtimestamp(alert["timestamp_ms"] / 1000, tz=timezone.utc).strftime("%H:%M UTC")
    recommended = [
        f"Review the {len(related_all)} related alert(s) touching these accounts, with the {sum(1 for a in related_all if a['is_laundering'])} supplied-positive record(s) prioritized.",
        "Record the investigator decision in Feedback so it enters the audit trail and evaluation store.",
        "Create a case if the evidence warrants follow-through; attach this alert and export the evidence brief.",
    ]
    if cycles_involving:
        recommended.insert(1, f"Examine verified cycle context ({', '.join(c['id'] for c in cycles_involving)}) before deciding whether the relationship pattern is meaningful.")
    if not alert["is_laundering"]:
        recommended.append("Supplied label is 0: explicitly document any override rationale rather than treating the score alone as evidence.")

    return {
        "alert": enriched,
        "triage": {
            "category": enriched["risk_category"],
            "rank": store.rank_by_id[alert["id"]],
            "thresholds": {"high": high, "medium": medium},
            "rationale": (
                f"High priority: risk {alert['risk_score']:.2f} ≥ {high:.2f}."
                if enriched["risk_category"] == "high"
                else f"Medium priority: {medium:.2f} ≤ risk {alert['risk_score']:.2f} < {high:.2f}."
                if enriched["risk_category"] == "medium"
                else f"Low priority: risk {alert['risk_score']:.2f} < {medium:.2f}."
            ),
            "score_provenance": "Supplied risk_score in sentinelx_top_alerts.csv; a ranking score, not a calibrated probability of guilt.",
            "local_time": hour,
            "amount_percentile": amount_percentile,
            "amount_rank_desc": len(amounts) - amount_rank + 1,
            "entity_median_amount": round(entity_median_amount, 2) if entity_median_amount is not None else None,
            "amount_ratio_to_entity_median": amount_ratio,
        },
        "graph": {
            "sender": sender_entity,
            "receiver": receiver_entity,
            "direct_edge": direct_edge,
            "neighborhood": neighborhood,
            "cycles_involving": cycles_involving,
            "common_counterparties": common_counterparties,
            "entity_resolution": {
                "available_identifiers": ["account_id", "bank_id", "observed_edges"],
                "unavailable_identifiers": ["legal_name", "device", "IP address", "address", "shared_beneficial_owner"],
                "note": "Only observed account-to-account relationships are linked. No person or company identity is inferred.",
            },
        },
        "related_alerts": [enrich_alert(store, a) for a in related_all[:50]],
        "related_total": len(related_all),
        "timeline": timeline[:60],
        "timeline_total": len(timeline_alerts),
        "signals": signal_rows,
        "recommended_actions": recommended,
        "workflow": _workflow_for_alert(alert["id"]),
    }
