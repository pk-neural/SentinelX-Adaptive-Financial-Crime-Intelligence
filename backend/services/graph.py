from __future__ import annotations

from collections import defaultdict, deque
from typing import Any

from backend.services.detection import enrich_alert
from backend.store import SentinelxStore

CYCLE_EDGE_PAIRS = {}


def _cycle_edges(store: SentinelxStore) -> set[tuple[str, str]]:
    key = id(store)
    if key not in CYCLE_EDGE_PAIRS:
        pairs: set[tuple[str, str]] = set()
        for cycle in store.cycles:
            for edge in cycle["edges"]:
                if edge.get("present", True):
                    pairs.add((edge["source"], edge["target"]))
        CYCLE_EDGE_PAIRS[key] = pairs
    return CYCLE_EDGE_PAIRS[key]


def _edge_payload(store: SentinelxStore, edge: dict[str, Any], **extra: Any) -> dict[str, Any]:
    cycle_pairs = _cycle_edges(store)
    return {
        "source": edge["source"],
        "target": edge["target"],
        "tx_count": edge["tx_count"],
        "total_amt": edge["total_amt"],
        "max_risk": edge["max_risk"],
        "alert_ids": edge["alert_ids"],
        "laundering_alerts": edge["laundering_alerts"],
        "first_seen": edge["first_seen"],
        "last_seen": edge["last_seen"],
        "on_cycle": (edge["source"], edge["target"]) in cycle_pairs,
        **extra,
    }


def _node_payload(
    store: SentinelxStore, node_id: str, depth: int | None, is_focus: bool
) -> dict[str, Any]:
    meta = store.node_meta[node_id]
    return {
        **meta,
        "depth": depth,
        "is_focus": is_focus,
        "pagerank": store.pagerank.get(node_id, 0.0),
    }


def _rank_candidate(store: SentinelxStore, node_id: str) -> tuple[float, int, float, str]:
    meta = store.node_meta[node_id]
    return (
        -float(meta["max_risk"] if meta["max_risk"] is not None else -1.0),
        -int(meta["degree"]),
        -float(meta["incoming_amount"] + meta["outgoing_amount"]),
        node_id,
    )


def build_neighborhood(
    store: SentinelxStore,
    focus: str,
    hops: int = 1,
    max_nodes: int = 120,
    mode: str = "focus",
    min_risk: float | None = None,
) -> dict[str, Any]:
    if focus not in store.node_ids:
        raise LookupError(f"Account '{focus}' was not found in the verified graph.")
    if not 1 <= hops <= 3:
        raise ValueError("hops must be between 1 and 3.")
    if not 20 <= max_nodes <= 600:
        raise ValueError("max_nodes must be between 20 and 600.")
    if min_risk is not None and not 0 <= min_risk <= 100:
        raise ValueError("min_risk must be between 0 and 100.")

    undirected: dict[str, set[str]] = defaultdict(set)
    for u, v in store.graph.edges():
        undirected[u].add(v)
        undirected[v].add(u)

    selected: set[str] = {focus}
    depth: dict[str, int] = {focus: 0}
    frontier = [focus]
    truncated = False
    for level in range(1, hops + 1):
        candidates: set[str] = set()
        for node in frontier:
            candidates.update(undirected.get(node, set()) - selected)
        ordered = sorted(candidates, key=lambda n: _rank_candidate(store, n))
        remaining = max_nodes - len(selected)
        if len(ordered) > remaining:
            truncated = True
            ordered = ordered[: max(0, remaining)]
        for node in ordered:
            selected.add(node)
            depth[node] = level
        frontier = ordered
        if not ordered:
            break

    if len(selected) >= max_nodes:
        for node in frontier:
            if undirected.get(node, set()) - selected:
                truncated = True
                break

    # Total reachable within requested hops, ignoring the display cap.
    reachable = {focus}
    queue = deque([(focus, 0)])
    while queue:
        node, dist = queue.popleft()
        if dist >= hops:
            continue
        for nxt in undirected.get(node, set()):
            if nxt not in reachable:
                reachable.add(nxt)
                queue.append((nxt, dist + 1))

    nodes = [
        _node_payload(store, node_id, depth.get(node_id, 0), node_id == focus)
        for node_id in selected
    ]
    nodes.sort(key=lambda n: (n["depth"], -n["degree"], n["id"]))
    edges: list[dict[str, Any]] = []
    for edge in store.raw_edges:
        if edge["source"] in selected and edge["target"] in selected:
            if min_risk is not None and edge["max_risk"] < min_risk:
                continue
            edges.append(_edge_payload(store, edge))
    edges.sort(key=lambda e: (-e["max_risk"], -e["tx_count"], e["source"], e["target"]))

    return {
        "mode": mode,
        "focus": focus,
        "hops": hops,
        "max_nodes": max_nodes,
        "min_risk": min_risk,
        "node_count": len(nodes),
        "edge_count": len(edges),
        "total_reachable_within_hops": len(reachable),
        "truncated": truncated,
        "selection_note": (
            "All accounts within the requested hop distance are displayed."
            if not truncated
            else "Display cap reached; neighbors were prioritized by incident max risk, degree and amount. Narrow the hop count or raise max_nodes to see more."
        ),
        "nodes": nodes,
        "edges": edges,
    }


def get_graph_overview(store: SentinelxStore, max_nodes: int = 120) -> dict[str, Any]:
    """Union of cycle clusters and the largest weak components, capped by max_nodes.

    The supplied graph is sparse (largest weak component = 19 accounts), so a single-hub
    neighborhood hides most verified topology. This overview keeps real components intact
    where they fit and marks each component's highest-degree account as an anchor.
    """
    if not 20 <= max_nodes <= 600:
        raise ValueError("max_nodes must be between 20 and 600.")
    if not store.node_ids:
        raise LookupError("The verified graph has no nodes.")

    cycle_components = []
    seen_ids: set[int] = set()
    for node in sorted(store.cycle_nodes):
        for idx, comp in enumerate(store.weak_components):
            if node in comp and idx not in seen_ids:
                seen_ids.add(idx)
                cycle_components.append(comp)
                break

    def comp_risk(comp: set[str]) -> float:
        return max(float(store.node_meta[n]["max_risk"] or 0.0) for n in comp)

    other_components = [
        comp
        for idx, comp in enumerate(store.weak_components)
        if idx not in seen_ids and len(comp) > 1
    ]
    other_components.sort(key=lambda c: (len(c), comp_risk(c)), reverse=True)
    ordered_components = sorted(cycle_components, key=lambda c: (-len(c), -comp_risk(c))) + other_components

    selected: set[str] = set()
    anchors: list[str] = []
    included_components = 0
    for comp in ordered_components:
        remaining = max_nodes - len(selected)
        if remaining <= 0:
            break
        if len(comp) <= remaining:
            chosen = set(comp)
        else:
            # Preserve connectivity inside a large component by taking its highest-degree
            # account plus its strongest direct neighbors.
            anchor = max(comp, key=lambda n: (store.graph.degree(n), comp_risk({n}), n))
            neighbors = set(store.graph.predecessors(anchor)) | set(store.graph.successors(anchor))
            ordered = [anchor] + sorted(
                neighbors & comp, key=lambda n: _rank_candidate(store, n)
            )
            chosen = set(ordered[:remaining])
        if chosen:
            anchor = max(chosen, key=lambda n: (store.graph.degree(n), float(store.node_meta[n]["max_risk"] or 0), n))
            anchors.append(anchor)
            selected.update(chosen)
            included_components += 1

    if not selected:
        selected = {store.analytics["overview_hub"]}
        anchors = [store.analytics["overview_hub"]]

    nodes = []
    for node_id in selected:
        payload = _node_payload(store, node_id, 0, node_id in anchors)
        payload["is_anchor"] = node_id in anchors
        nodes.append(payload)
    nodes.sort(key=lambda n: (not n["is_anchor"], -n["degree"], n["id"]))
    edges = [
        _edge_payload(store, edge)
        for edge in store.raw_edges
        if edge["source"] in selected and edge["target"] in selected
    ]
    edges.sort(key=lambda e: (-e["max_risk"], -e["tx_count"], e["source"], e["target"]))
    hub = store.analytics.get("overview_hub")
    return {
        "mode": "overview",
        "focus": hub,
        "seed_accounts": anchors,
        "hops": None,
        "max_nodes": max_nodes,
        "min_risk": None,
        "node_count": len(nodes),
        "edge_count": len(edges),
        "component_count_in_view": included_components,
        "total_reachable_within_hops": len(nodes),
        "truncated": len(ordered_components) > included_components or any(
            len(c) > 0 for c in ordered_components[included_components:]
        ),
        "selection_note": (
            f"Overview combines {included_components} of {len(store.weak_components):,} weakly connected components: "
            "verified cycle clusters first, then the largest components and their highest-degree anchors. "
            "Only observed directed edges are drawn; many components are disconnected and small."
        ),
        "nodes": nodes,
        "edges": edges,
    }


def get_entity(
    store: SentinelxStore, entity_id: str, high: float | None = None, medium: float | None = None
) -> dict[str, Any]:
    node_id = entity_id.upper()
    if node_id not in store.node_ids:
        raise LookupError(f"Account '{entity_id}' was not found in the verified graph.")

    meta = store.node_meta[node_id]
    incoming = [
        _edge_payload(
            store,
            data,
            counterparty=source,
            direction="incoming",
        )
        for source, _, data in store.graph.in_edges(node_id, data=True)
    ]
    outgoing = [
        _edge_payload(
            store,
            data,
            counterparty=target,
            direction="outgoing",
        )
        for _, target, data in store.graph.out_edges(node_id, data=True)
    ]
    incoming.sort(key=lambda e: (-e["max_risk"], -e["total_amt"], e["counterparty"]))
    outgoing.sort(key=lambda e: (-e["max_risk"], -e["total_amt"], e["counterparty"]))

    related = [
        a
        for a in store.alerts
        if a["sender_account"] == node_id or a["receiver_account"] == node_id
    ]
    related.sort(key=lambda a: (a["timestamp_ms"], a["id"]))
    banks_sent_from = sorted({a["from_bank"] for a in related if a["sender_account"] == node_id})
    banks_sent_to = sorted({a["to_bank"] for a in related if a["receiver_account"] == node_id})

    counterparties: dict[str, dict[str, Any]] = {}
    for edge in incoming + outgoing:
        other = edge["counterparty"]
        bucket = counterparties.setdefault(
            other,
            {
                "account": other,
                "incoming_from": 0,
                "outgoing_to": 0,
                "tx_count": 0,
                "total_amt": 0.0,
                "max_risk": 0.0,
            },
        )
        if edge["direction"] == "incoming":
            bucket["incoming_from"] += 1
        else:
            bucket["outgoing_to"] += 1
        bucket["tx_count"] += edge["tx_count"]
        bucket["total_amt"] = round(bucket["total_amt"] + edge["total_amt"], 2)
        bucket["max_risk"] = max(bucket["max_risk"], edge["max_risk"])

    related_enriched = [enrich_alert(store, a) for a in related]
    risk_values = [a["risk_score"] for a in related]
    return {
        "account": node_id,
        "summary": {
            **meta,
            "alert_count": len(related),
            "labeled_laundering_alerts": sum(a["is_laundering"] for a in related),
            "counterparty_count": len(counterparties),
            "first_seen": related[0]["timestamp"] if related else None,
            "last_seen": related[-1]["timestamp"] if related else None,
            "mean_risk": round(sum(risk_values) / len(risk_values), 4) if risk_values else None,
            "banks_when_sender": banks_sent_from,
            "banks_when_receiver": banks_sent_to,
            "pagerank": store.pagerank.get(node_id, 0.0),
        },
        "cycles": store.cycles_by_node.get(node_id, []),
        "incoming_edges": incoming,
        "outgoing_edges": outgoing,
        "counterparties": sorted(
            counterparties.values(),
            key=lambda c: (-c["max_risk"], -c["tx_count"], c["account"]),
        ),
        "alerts": related_enriched,
        "entity_resolution": {
            "available_identifiers": ["account_id", "bank_id_per_transaction", "observed_edges"],
            "unavailable_identifiers": ["legal_name", "device", "IP address", "address", "shared_beneficial_owner"],
            "note": "Graph nodes are account identifiers from the supplied artifact. No person or company identity is inferred.",
        },
    }


def get_path(store: SentinelxStore, source: str, target: str, max_hops: int = 6) -> dict[str, Any]:
    src, dst = source.upper(), target.upper()
    for node in (src, dst):
        if node not in store.node_ids:
            raise LookupError(f"Account '{node}' was not found in the verified graph.")
    if not 1 <= max_hops <= 8:
        raise ValueError("max_hops must be between 1 and 8.")
    if src == dst:
        return {
            "source": src,
            "target": dst,
            "found": True,
            "hops": 0,
            "nodes": [src],
            "edges": [],
            "note": "Source and target are the same account.",
        }

    adjacency: dict[str, set[str]] = defaultdict(set)
    for u, v in store.graph.edges():
        adjacency[u].add(v)
        adjacency[v].add(u)
    parent: dict[str, str | None] = {src: None}
    queue = deque([(src, 0)])
    found = False
    while queue:
        node, dist = queue.popleft()
        if dist >= max_hops:
            continue
        for nxt in sorted(adjacency.get(node, set())):
            if nxt in parent:
                continue
            parent[nxt] = node
            if nxt == dst:
                found = True
                queue.clear()
                break
            queue.append((nxt, dist + 1))
    if not found:
        return {
            "source": src,
            "target": dst,
            "found": False,
            "hops": None,
            "nodes": [],
            "edges": [],
            "note": f"No undirected path found within {max_hops} hops.",
        }

    path_nodes: list[str] = []
    cursor: str | None = dst
    while cursor is not None:
        path_nodes.append(cursor)
        cursor = parent[cursor]
    path_nodes.reverse()

    path_edges: list[dict[str, Any]] = []
    for u, v in zip(path_nodes, path_nodes[1:]):
        if store.graph.has_edge(u, v):
            edge = store.edge_by_pair[(u, v)]
            path_edges.append(_edge_payload(store, edge, traversal="forward", path_edge=(u, v)))
        else:
            edge = store.edge_by_pair[(v, u)]
            path_edges.append(_edge_payload(store, edge, traversal="reverse", path_edge=(v, u)))
    return {
        "source": src,
        "target": dst,
        "found": True,
        "hops": len(path_edges),
        "nodes": path_nodes,
        "edges": path_edges,
        "note": "Shortest undirected path in the verified graph; edge direction is preserved in each edge payload.",
    }


def get_cycles(store: SentinelxStore) -> dict[str, Any]:
    return {
        "cycles": store.cycles,
        "count": len(store.cycles),
        "scope_note": "Only the four cycle samples present in sentinelx_graph.json are listed; cycle enumeration across the full graph was not supplied.",
        "verified_complete": sum(1 for c in store.cycles if c["complete"]),
    }


def get_graph_analytics(store: SentinelxStore) -> dict[str, Any]:
    undirected = store.graph.to_undirected()
    # Compact degree table for the scatter / histogram UI, derived from verified edges.
    in_degrees = [d for _, d in store.graph.in_degree()]
    out_degrees = [d for _, d in store.graph.out_degree()]
    degree_histogram: list[dict[str, int]] = []
    max_deg = max(
        [store.graph.degree(n) for n in store.graph.nodes] or [0]
    )
    for deg in range(0, min(max_deg, 12) + 1):
        if deg == 12:
            count = sum(
                1 for n in store.graph.nodes if store.graph.degree(n) >= 12
            )
            degree_histogram.append({"degree": 12, "label": "12+", "count": count})
        else:
            count = sum(1 for n in store.graph.nodes if store.graph.degree(n) == deg)
            degree_histogram.append({"degree": deg, "label": str(deg), "count": count})

    return {
        **store.analytics,
        "degree_histogram": degree_histogram,
        "max_in_degree": max(in_degrees) if in_degrees else 0,
        "max_out_degree": max(out_degrees) if out_degrees else 0,
        "integrity": store.graph_integrity,
        "field_notes": {
            "nodes": "Account identifiers only. No customer names, personal identifiers, bank nodes or peer-comparison features are present in the artifact.",
            "edges": "Aggregated directed alerts between accounts; tx_count sums to 2,000 and total_amt sums to $4,194,324,343.10.",
            "components": "Weakly connected components computed with NetworkX on the directed graph.",
            "cycles": "The four supplied cycle samples are verified edge-by-edge; this is not a claim that only four cycles exist.",
        },
    }
