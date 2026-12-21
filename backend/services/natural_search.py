from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from backend.config import HIGH_THRESHOLD_DEFAULT
from backend.services.detection import query_alerts
from backend.services.feedback import clean_text
from backend.services.graph import build_neighborhood, get_cycles, get_entity
from backend.services.investigation import get_investigation
from backend.services.monitoring import get_monitoring
from backend.store import SentinelxStore

EXAMPLES = [
    "Show accounts connected to 81235E8B0 within 2 hops",
    "Find high-risk alerts for account 812D1AC00 in chronological order",
    "Compare activity before and after 2022-09-13",
    "Show the highest risk alerts",
    "Find account 81235E8B0",
    "Show circular flows involving 81235E8B0",
    "Investigate alert SX-0001",
]

NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "1": 1, "2": 2, "3": 3}


def _extract_date(text: str) -> str | None:
    match = re.search(r"\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b", text)
    if not match:
        return None
    try:
        return date(int(match.group(1)), int(match.group(2)), int(match.group(3))).isoformat()
    except ValueError:
        return None


def natural_search(store: SentinelxStore, query: str) -> dict[str, Any]:
    cleaned = clean_text(query, field="query", max_length=300, required=True)
    low = cleaned.lower()
    upper = cleaned.upper()

    alert_tokens = [m.group(0) for m in re.finditer(r"\bSX-\d{4}\b", upper)]
    alert_id = next((token for token in alert_tokens if token in store.alerts_by_id), None)
    account_tokens = re.findall(r"\b[A-Z0-9]{6,32}\b", upper)
    account = next((token for token in account_tokens if token in store.node_ids), None)

    hops_match = re.search(r"\b(1|2|3|one|two|three)\s*-?\s*hop", low)
    hops = NUMBER_WORDS.get(hops_match.group(1), 1) if hops_match else 1
    top_match = re.search(r"\btop\s+(\d{1,3})\b", low)
    top_n = max(1, min(50, int(top_match.group(1)))) if top_match else 5
    risk_match = re.search(r"risk(?:\s+score)?\s*(?:above|over|at least|>=|greater than|>)\s*(\d{1,3}(?:\.\d+)?)", low)
    risk_min = float(risk_match.group(1)) if risk_match else None
    if risk_min is not None and not 0 <= risk_min <= 100:
        risk_min = None
    if risk_min is None and ("high-risk" in low or "high risk" in low):
        risk_min = HIGH_THRESHOLD_DEFAULT
    requested_date = _extract_date(cleaned)
    interpretation = {
        "account": account,
        "alert_id": alert_id,
        "hops": hops,
        "date": requested_date,
        "risk_min": risk_min,
        "top_n": top_n,
    }

    def result(intent: str, answer: str, data: Any, navigation: str, extra: dict[str, Any] | None = None) -> dict[str, Any]:
        return {
            "query": cleaned,
            "intent": intent,
            "supported": True,
            "answer": answer,
            "interpretation": interpretation,
            "data": data,
            "navigation": navigation,
            "examples": EXAMPLES,
            **(extra or {}),
        }

    def unsupported(answer: str) -> dict[str, Any]:
        return {
            "query": cleaned,
            "intent": "unsupported",
            "supported": False,
            "answer": answer,
            "interpretation": interpretation,
            "data": None,
            "navigation": None,
            "examples": EXAMPLES,
        }

    # 1. Cycle topology
    if any(word in low for word in ("cycle", "circular", "loop")):
        cycles_doc = get_cycles(store)
        cycles = cycles_doc["cycles"]
        if account:
            cycles = [c for c in cycles if account in c["nodes"]]
        if cycles:
            summaries = [
                f"{c['id']} ({' -> '.join(c['nodes'])} -> {c['nodes'][0]}; {c['tx_count']} alert transfer(s); max risk {c['max_risk']:.2f})"
                for c in cycles
            ]
            answer = f"Found {len(cycles)} verified cycle sample(s)" + (f" involving {account}" if account else "") + ": " + "; ".join(summaries) + "."
        else:
            answer = (
                f"No supplied cycle sample includes {account}. This only covers the {len(store.cycles)} cycle samples verified from the graph artifact."
                if account
                else "No cycle samples are available."
            )
        nav = "/connect/?tab=cycles" + (f"&entity={account}" if account else "")
        return result("find_cycles", answer, {"cycles": cycles, "count": len(cycles), "scope_note": cycles_doc["scope_note"]}, nav)

    # 2. Before/after comparison
    if ("before" in low and "after" in low) or ("compare" in low and (requested_date or "window" in low)):
        if not requested_date:
            return unsupported("Include a date to compare before and after, for example: Compare activity before and after 2022-09-13.")
        split = date.fromisoformat(requested_date)
        min_day = datetime.fromtimestamp(min(a["timestamp_ms"] for a in store.alerts) / 1000, tz=timezone.utc).date()
        max_day = datetime.fromtimestamp(max(a["timestamp_ms"] for a in store.alerts) / 1000, tz=timezone.utc).date()
        baseline_end = split - timedelta(days=1)
        monitoring = get_monitoring(
            store,
            preset="custom",
            w1_start=min_day.isoformat(),
            w1_end=baseline_end.isoformat(),
            w2_start=split.isoformat(),
            w2_end=max_day.isoformat(),
        )
        base_n = monitoring["windows"][0]["stats"]["n"]
        curr_n = monitoring["windows"][1]["stats"]["n"]
        if base_n == 0:
            answer = (
                f"The before window ({min_day.isoformat()} to {baseline_end.isoformat()}) contains no supplied alerts; "
                f"the after window has {curr_n}. Choose a split date after {min_day.isoformat()} for a drift comparison."
            )
        else:
            answer = (
                f"Comparing {min_day.isoformat()}–{baseline_end.isoformat()} ({base_n} alerts) with {split.isoformat()}–{max_day.isoformat()} "
                f"({curr_n} alerts): status {monitoring['status'].replace('_', ' ')}, {monitoring['alert_count']} monitoring signal(s), "
                f"{monitoring['high_alert_count']} high severity. Statistics are cohort-scoped to supplied top alerts."
            )
        return result(
            "compare_windows",
            answer,
            {"monitoring": monitoring},
            "/monitor/?preset=custom&w1_start="
            + min_day.isoformat()
            + "&w1_end="
            + baseline_end.isoformat()
            + "&w2_start="
            + split.isoformat()
            + "&w2_end="
            + max_day.isoformat(),
        )

    # 3. Specific alert
    if alert_id and any(word in low for word in ("investigate", "alert", "dossier", "look", "show")):
        inv = get_investigation(store, alert_id)
        alert = inv["alert"]
        answer = (
            f"{alert_id} is ranked #{inv['triage']['rank']} with supplied risk {alert['risk_score']:.2f}/100: "
            f"${alert['amount_paid']:,.2f} {alert['payment_format']} from {alert['sender_account']} to {alert['receiver_account']}. "
            f"{len(inv['graph']['cycles_involving'])} cycle sample(s) involve an endpoint; {inv['related_total']} related alert(s) share an account."
        )
        return result(
            "investigate_alert",
            answer,
            {"investigation": inv, "assistant": None},
            f"/connect/?alert={alert_id}",
            {"method": "Rule-based intent + entity resolution; data returned by verified backend services."},
        )

    # 4. Account-scoped queries
    if account:
        if any(word in low for word in ("connected", "connection", "network", "linked", "neighbors", "neighbours")):
            neighborhood = build_neighborhood(store, account, hops=hops, max_nodes=80, mode="nl_search")
            answer = (
                f"{account} has {neighborhood['total_reachable_within_hops']} account(s) reachable within {hops} hop(s); "
                f"{neighborhood['node_count']} node(s) and {neighborhood['edge_count']} directed edge(s) are in the returned view"
                + (" (display cap reached)." if neighborhood["truncated"] else ".")
            )
            return result(
                "graph_neighbors",
                answer,
                {"neighborhood": neighborhood},
                f"/connect/?entity={account}&hops={hops}",
                {"method": "Exact account-token resolution against verified graph node IDs; undirected hop distance with directed edges preserved."},
            )
        if any(word in low for word in ("find account", "look up", "entity", "dossier")) and not any(
            word in low for word in ("alert", "transaction", "chronological", "risk")
        ):
            entity = get_entity(store, account)
            summary = entity["summary"]
            answer = (
                f"Account {account}: in-degree {summary['in_deg']}, out-degree {summary['out_deg']}, "
                f"{summary['alert_count']} incident alert(s), {summary['counterparty_count']} counterpart(s), "
                f"max risk {summary['max_risk'] if summary['max_risk'] is not None else 'n/a'}. "
                "Nodes are account identifiers; no person or company identity is inferred."
            )
            return result("entity_lookup", answer, {"entity": entity}, f"/connect/?entity={account}")

        chronological = "chronological" in low or "timeline" in low or "order" in low
        sort = "time_asc" if chronological else "risk_desc"
        page_size = 50 if any(word in low for word in ("all", "chronological", "timeline")) else 20
        alerts = query_alerts(
            store,
            q=account,
            risk_min=risk_min,
            sort=sort,
            page=1,
            page_size=max(page_size, top_n) if top_n <= 50 else page_size,
        )
        order_text = "oldest first" if chronological else "highest risk first"
        answer = (
            f"Found {alerts['total']} supplied alert(s) mentioning {account}"
            + (f" with risk at or above {risk_min:.2f}" if risk_min is not None else "")
            + f", ordered {order_text}. Showing {len(alerts['items'])}."
        )
        return result(
            "account_alerts",
            answer,
            {"alerts": alerts},
            f"/detect/?q={account}" + (f"&risk_min={risk_min}" if risk_min is not None else ""),
        )

    # 5. Risk-ranked alert queries
    if any(word in low for word in ("top", "highest", "riskiest", "alerts", "transactions")) or risk_min is not None:
        if not any(word in low for word in ("alert", "transaction", "top", "highest", "riskiest", "risk")):
            return unsupported("I can search alerts, accounts, graph neighbors, cycle samples and before/after time windows. Try one of the examples.")
        alerts = query_alerts(
            store,
            risk_min=risk_min,
            sort="risk_desc",
            page=1,
            page_size=min(50, max(top_n, 5)),
        )
        answer = (
            f"Found {alerts['total']} supplied alert(s)"
            + (f" at risk >= {risk_min:.2f}" if risk_min is not None else "")
            + f"; returning the top {len(alerts['items'])} by supplied risk score."
        )
        return result("top_alerts", answer, {"alerts": alerts}, "/detect/")

    if "alert" in low or "transaction" in low:
        alerts = query_alerts(store, sort="risk_desc", page=1, page_size=10)
        return result(
            "top_alerts",
            f"Returning the top {len(alerts['items'])} of {alerts['total']} supplied alerts by risk score. Add an account ID, risk threshold or date to narrow the query.",
            {"alerts": alerts},
            "/detect/",
        )

    return unsupported(
        "I could not map that sentence to a supported operation. Supported operations are: alerts by account or risk, entity lookup, connected accounts within 1–3 hops, verified cycle samples, before/after comparisons, and alert investigation."
    )
