from __future__ import annotations

import hashlib
import json
import math
import re
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path
from typing import Any

import networkx as nx
import numpy as np
import pandas as pd

from backend.config import (
    ARTIFACTS_DIR,
    HIGH_THRESHOLD_DEFAULT,
    MEDIUM_THRESHOLD_DEFAULT,
)

DECISION_ENUM = ("suspicious", "likely_legitimate", "needs_review")
ACCOUNT_TOKEN = re.compile(r"^[A-Z0-9]{4,32}$")


def _clean(value: Any) -> Any:
    """Convert numpy / pandas scalars into JSON-safe Python values."""
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        v = float(value)
        return None if math.isnan(v) or math.isinf(v) else v
    if isinstance(value, float):
        return None if math.isnan(value) or math.isinf(value) else value
    if isinstance(value, (np.bool_,)):
        return bool(value)
    if pd.isna(value):
        return None
    return value


def _iso(ts: Any) -> str | None:
    if ts is None or pd.isna(ts):
        return None
    if isinstance(ts, (int, float)):
        return pd.Timestamp(ts, unit="s", tz="UTC").strftime("%Y-%m-%dT%H:%M:%SZ")
    return pd.Timestamp(ts).strftime("%Y-%m-%dT%H:%M:%SZ")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


class SentinelxStore:
    """Immutable, process-local view of the four supplied SentinelX artifacts."""

    def __init__(self, artifacts_dir: Path = ARTIFACTS_DIR) -> None:
        self.artifacts_dir = Path(artifacts_dir)
        self.alerts_path = self.artifacts_dir / "sentinelx_top_alerts.csv"
        self.graph_path = self.artifacts_dir / "sentinelx_graph.json"
        self.metrics_path = self.artifacts_dir / "sentinelx_metrics.json"
        self.model_path = self.artifacts_dir / "sentinelx_xgb_v2.json"

        self.artifact_hashes = {
            "sentinelx_top_alerts.csv": _sha256(self.alerts_path),
            "sentinelx_graph.json": _sha256(self.graph_path),
            "sentinelx_metrics.json": _sha256(self.metrics_path),
            "sentinelx_xgb_v2.json": _sha256(self.model_path),
        }

        self._load_alerts()
        self._load_metrics()
        self._load_graph()
        self.model_info = self._load_model()

    # ------------------------------------------------------------------ alerts
    def _load_alerts(self) -> None:
        frame = pd.read_csv(
            self.alerts_path,
            dtype={
                "From Bank": str,
                "Account": str,
                "To Bank": str,
                "Account.1": str,
                "Payment Format": str,
            },
            keep_default_na=False,
        )
        frame["Timestamp"] = pd.to_datetime(frame["Timestamp"], format="%Y/%m/%d %H:%M")
        frame["Amount Paid"] = frame["Amount Paid"].astype(float)
        frame["Amount Received"] = frame["Amount Received"].astype(float)
        frame["Is Laundering"] = frame["Is Laundering"].astype(int)
        frame["risk_score"] = frame["risk_score"].astype(float)
        frame["source_row"] = np.arange(len(frame)) + 2  # header occupies row 1
        frame["id"] = [f"SX-{i + 1:04d}" for i in range(len(frame))]
        self.alert_frame = frame

        alerts: list[dict[str, Any]] = []
        by_id: dict[str, dict[str, Any]] = {}
        for record in frame.to_dict(orient="records"):
            alert = {
                "id": record["id"],
                "source_row": int(record["source_row"]),
                "timestamp": _iso(record["Timestamp"]),
                "timestamp_ms": int(pd.Timestamp(record["Timestamp"]).timestamp() * 1000),
                "from_bank": str(record["From Bank"]),
                "to_bank": str(record["To Bank"]),
                "sender_account": str(record["Account"]),
                "receiver_account": str(record["Account.1"]),
                "amount_paid": round(float(record["Amount Paid"]), 2),
                "amount_received": round(float(record["Amount Received"]), 2),
                "payment_format": str(record["Payment Format"]),
                "is_laundering": int(record["Is Laundering"]),
                "label": "Laundering" if int(record["Is Laundering"]) == 1 else "Not labeled laundering",
                "risk_score": round(float(record["risk_score"]), 4),
            }
            alerts.append(alert)
            by_id[alert["id"]] = alert

        self.alerts = alerts
        self.alerts_by_id = by_id
        self.risk_ranking = sorted(alerts, key=lambda a: (-a["risk_score"], a["id"]))
        self.rank_by_id = {alert["id"]: idx + 1 for idx, alert in enumerate(self.risk_ranking)}

    # ----------------------------------------------------------------- metrics
    def _load_metrics(self) -> None:
        with self.metrics_path.open() as handle:
            self.metrics = json.load(handle)

    # ------------------------------------------------------------------- graph
    def _load_graph(self) -> None:
        with self.graph_path.open() as handle:
            raw = json.load(handle)

        self.raw_graph = raw
        edge_alerts: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
        for alert in self.alerts:
            edge_alerts[(alert["sender_account"], alert["receiver_account"])].append(alert)

        graph = nx.DiGraph()
        for node in raw["nodes"]:
            node_id = str(node["id"])
            graph.add_node(
                node_id,
                in_deg=int(node.get("in_deg", 0)),
                out_deg=int(node.get("out_deg", 0)),
            )

        edges: list[dict[str, Any]] = []
        for edge in raw["edges"]:
            source, target = str(edge["source"]), str(edge["target"])
            linked = edge_alerts.get((source, target), [])
            max_risk = round(
                max([float(edge.get("max_risk", 0.0))] + [a["risk_score"] for a in linked]), 4
            )
            enriched = {
                "source": source,
                "target": target,
                "tx_count": int(edge.get("tx_count", len(linked))),
                "total_amt": round(float(edge.get("total_amt", 0.0)), 2),
                "max_risk": max_risk,
                "alert_ids": [a["id"] for a in linked],
                "laundering_alerts": sum(a["is_laundering"] for a in linked),
                "first_seen": _iso(min((a["timestamp_ms"] for a in linked), default=None) / 1000)
                if linked
                else None,
                "last_seen": _iso(max((a["timestamp_ms"] for a in linked), default=None) / 1000)
                if linked
                else None,
            }
            edges.append(enriched)
            graph.add_edge(source, target, **enriched)

        self.graph = graph
        self.raw_nodes = [
            {
                "id": str(n["id"]),
                "in_deg": int(n.get("in_deg", 0)),
                "out_deg": int(n.get("out_deg", 0)),
                "degree": int(n.get("in_deg", 0)) + int(n.get("out_deg", 0)),
            }
            for n in raw["nodes"]
        ]
        self.node_ids = set(graph.nodes)
        self.raw_edges = edges
        self.edge_by_pair = {(e["source"], e["target"]): e for e in edges}
        self.cycles_raw: list[list[str]] = [
            [str(node) for node in cycle] for cycle in raw.get("cycles_sample", [])
        ]
        self._build_cycles()
        self._build_analytics()
        self.graph_integrity = self._check_integrity()

    def _build_cycles(self) -> None:
        cycles: list[dict[str, Any]] = []
        cycle_nodes: set[str] = set()
        for idx, sequence in enumerate(self.cycles_raw, start=1):
            cycle_edges: list[dict[str, Any]] = []
            complete = True
            evidence_alerts: list[dict[str, Any]] = []
            seen_alerts: set[str] = set()
            for i, source in enumerate(sequence):
                target = sequence[(i + 1) % len(sequence)]
                edge = self.edge_by_pair.get((source, target))
                if edge is None:
                    complete = False
                    cycle_edges.append(
                        {
                            "source": source,
                            "target": target,
                            "present": False,
                            "tx_count": 0,
                            "total_amt": 0.0,
                            "max_risk": None,
                            "alert_ids": [],
                        }
                    )
                    continue
                cycle_edges.append({"present": True, **edge})
                for alert_id in edge["alert_ids"]:
                    if alert_id not in seen_alerts:
                        seen_alerts.add(alert_id)
                        evidence_alerts.append(self.alerts_by_id[alert_id])
            evidence_alerts.sort(key=lambda a: (a["timestamp_ms"], a["id"]))
            cycle_nodes.update(sequence)
            tx_count = sum(e["tx_count"] for e in cycle_edges)
            amount_total = round(sum(e["total_amt"] for e in cycle_edges), 2)
            risk_values = [e["max_risk"] for e in cycle_edges if e["max_risk"] is not None]
            cycles.append(
                {
                    "id": f"CYC-{idx:02d}",
                    "nodes": sequence,
                    "length": len(sequence),
                    "edges": cycle_edges,
                    "complete": complete,
                    "tx_count": tx_count,
                    "amount_total": amount_total,
                    "max_risk": max(risk_values) if risk_values else None,
                    "laundering_alerts": sum(a["is_laundering"] for a in evidence_alerts),
                    "first_seen": _iso(min((a["timestamp_ms"] for a in evidence_alerts), default=None) / 1000)
                    if evidence_alerts
                    else None,
                    "last_seen": _iso(max((a["timestamp_ms"] for a in evidence_alerts), default=None) / 1000)
                    if evidence_alerts
                    else None,
                    "evidence_alert_ids": [a["id"] for a in evidence_alerts],
                    "timestamps_available": bool(evidence_alerts),
                }
            )
        self.cycles = cycles
        self.cycle_nodes = cycle_nodes
        self.cycles_by_node: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for cycle in cycles:
            for node in cycle["nodes"]:
                self.cycles_by_node[node].append(
                    {
                        "id": cycle["id"],
                        "nodes": cycle["nodes"],
                        "length": cycle["length"],
                        "complete": cycle["complete"],
                        "max_risk": cycle["max_risk"],
                        "tx_count": cycle["tx_count"],
                        "amount_total": cycle["amount_total"],
                    }
                )

    def _build_analytics(self) -> None:
        graph = self.graph
        undirected = graph.to_undirected()
        components = sorted(nx.weakly_connected_components(graph), key=len, reverse=True)
        component_sizes = [len(c) for c in components]
        self.weak_components = components
        self.component_sizes = component_sizes
        self.largest_component_nodes = components[0] if components else set()

        # Precompute node levels with real CSV evidence.
        node_meta: dict[str, dict[str, Any]] = {}
        for node_id in self.node_ids:
            outgoing = list(graph.out_edges(node_id, data=True))
            incoming = list(graph.in_edges(node_id, data=True))
            node_meta[node_id] = {
                "id": node_id,
                "in_deg": graph.in_degree(node_id),
                "out_deg": graph.out_degree(node_id),
                "degree": graph.degree(node_id),
                "incoming_tx_count": sum(d["tx_count"] for _, _, d in incoming),
                "outgoing_tx_count": sum(d["tx_count"] for _, _, d in outgoing),
                "incoming_amount": round(sum(d["total_amt"] for _, _, d in incoming), 2),
                "outgoing_amount": round(sum(d["total_amt"] for _, _, d in outgoing), 2),
                "max_risk": max(
                    [d["max_risk"] for _, _, d in incoming + outgoing], default=None
                ),
                "on_cycle": node_id in self.cycle_nodes,
            }
        self.node_meta = node_meta

        if graph.number_of_nodes():
            pagerank = nx.pagerank(graph, alpha=0.85, max_iter=200, tol=1e-08)
            self.pagerank = {k: round(float(v), 8) for k, v in pagerank.items()}
        else:
            self.pagerank = {}

        top_entities = sorted(
            node_meta.values(),
            key=lambda n: (-n["degree"], -float(n["max_risk"] or 0), n["id"]),
        )[:12]
        for entity in top_entities:
            entity["pagerank"] = self.pagerank.get(entity["id"], 0.0)

        # A hub in the largest component anchors the default overview constellation.
        hub = None
        if self.largest_component_nodes:
            hub = max(
                self.largest_component_nodes,
                key=lambda n: (graph.degree(n), float(node_meta[n]["max_risk"] or 0), n),
            )

        self.analytics = {
            "node_count": graph.number_of_nodes(),
            "edge_count": graph.number_of_edges(),
            "weak_component_count": len(components),
            "largest_component_size": component_sizes[0] if component_sizes else 0,
            "largest_component_share": round(
                (component_sizes[0] / graph.number_of_nodes()) if graph.number_of_nodes() else 0, 4
            ),
            "top_component_sizes": component_sizes[:6],
            "isolated_nodes": sum(1 for _, d in graph.degree() if d == 0),
            "cycle_count": len(self.cycles),
            "cycle_node_count": len(self.cycle_nodes),
            "bidirectional_pair_count": sum(
                1 for u, v in graph.edges if graph.has_edge(v, u) and u < v
            ),
            "total_edge_tx_count": sum(e["tx_count"] for e in self.raw_edges),
            "total_edge_amount": round(sum(e["total_amt"] for e in self.raw_edges), 2),
            "top_entities": top_entities,
            "overview_hub": hub,
            "cycles": [
                {
                    "id": c["id"],
                    "nodes": c["nodes"],
                    "length": c["length"],
                    "complete": c["complete"],
                    "tx_count": c["tx_count"],
                    "amount_total": c["amount_total"],
                    "max_risk": c["max_risk"],
                }
                for c in self.cycles
            ],
        }

    def _check_integrity(self) -> dict[str, Any]:
        alerts_in_graph = sum(
            1
            for a in self.alerts
            if a["sender_account"] in self.node_ids and a["receiver_account"] in self.node_ids
        )
        alerts_as_edges = sum(
            1 for a in self.alerts if (a["sender_account"], a["receiver_account"]) in self.edge_by_pair
        )
        sum_tx = sum(e["tx_count"] for e in self.raw_edges)
        sum_amt = round(sum(e["total_amt"] for e in self.raw_edges), 2)
        alert_amt = round(sum(a["amount_paid"] for a in self.alerts), 2)
        return {
            "all_alert_accounts_exist_in_graph": alerts_in_graph == len(self.alerts),
            "all_alert_pairs_exist_as_edges": alerts_as_edges == len(self.alerts),
            "edge_tx_count_matches_alert_count": sum_tx == len(self.alerts),
            "edge_amount_matches_alert_amount": abs(sum_amt - alert_amt) < 0.02,
            "all_cycles_have_all_directed_edges": all(c["complete"] for c in self.cycles),
            "alerts_in_graph": alerts_in_graph,
            "alerts_as_edges": alerts_as_edges,
            "edge_tx_count_total": sum_tx,
            "alert_count": len(self.alerts),
            "edge_amount_total": sum_amt,
            "alert_amount_total": alert_amt,
            "cycle_count": len(self.cycles),
            "cycles_verified": sum(1 for c in self.cycles if c["complete"]),
        }

    # ------------------------------------------------------------------- model
    def _load_model(self) -> dict[str, Any]:
        raw = json.loads(self.model_path.read_text())
        learner = raw.get("learner", {})
        raw_param = learner.get("learner_model_param", {})
        objective = learner.get("objective", {})
        info: dict[str, Any] = {
            "available": False,
            "loaded": False,
            "artifact": self.model_path.name,
            "artifact_sha256": self.artifact_hashes[self.model_path.name],
            "artifact_size_bytes": self.model_path.stat().st_size,
            "xgboost_version_saved": ".".join(str(v) for v in raw.get("version", [])),
            "booster_name": learner.get("gradient_booster", {}).get("name"),
            "num_features": int(raw_param.get("num_feature", 0)),
            "objective": objective.get("name"),
            "scale_pos_weight": float(
                objective.get("reg_loss_param", {}).get("scale_pos_weight", 0) or 0
            ),
            "base_score": raw_param.get("base_score"),
            "feature_names_available": False,
            "feature_types_available": False,
            "per_alert_shap_available": False,
            "predict_endpoint_available": False,
            "missing_pipeline_components": [
                "Ordered feature-name mapping for all 53 model inputs (the exported booster has no feature_names)",
                "Chronological feature-engineering code for count, amount, frequency and seconds-since-previous features",
                "Historical account/bank lookup tables required to reproduce past-window features",
                "Fitted preprocessing encoders and their exact fit parameters",
            ],
        }
        try:
            import xgboost as xgb

            booster = xgb.Booster(model_file=str(self.model_path))
            info.update(
                {
                    "available": True,
                    "loaded": True,
                    "library_version": xgb.__version__,
                    "num_features": int(booster.num_features()),
                    "num_boosted_rounds": int(booster.num_boosted_rounds()),
                    "feature_names_available": bool(booster.feature_names),
                    "feature_types_available": bool(booster.feature_types),
                }
            )
            # Smoke test: prove the booster executes, never expose this vector as a transaction score.
            zero = xgb.DMatrix(np.zeros((1, booster.num_features()), dtype=np.float32))
            smoke = float(booster.predict(zero)[0])
            info["smoke_check"] = {
                "input": "zero-vector",
                "executed": True,
                "purpose": "Loader/execution integrity only; not a transaction prediction.",
                "raw_output": round(smoke, 8),
            }
        except Exception as exc:  # pragma: no cover - surfaced through API
            info["load_error"] = f"{type(exc).__name__}: {exc}"
        return info

    # ----------------------------------------------------------------- helpers
    def risk_category(
        self,
        score: float,
        high: float = HIGH_THRESHOLD_DEFAULT,
        medium: float = MEDIUM_THRESHOLD_DEFAULT,
    ) -> str:
        if score >= high:
            return "high"
        if score >= medium:
            return "medium"
        return "low"

    def account_display(self, account: str) -> dict[str, str]:
        return {"id": account}

    def resolve_account(self, token: str) -> str | None:
        candidate = token.strip().upper()
        if candidate in self.node_ids:
            return candidate
        return None

    def artifact_manifest(self) -> list[dict[str, Any]]:
        descriptions = {
            "sentinelx_top_alerts.csv": "2,000 ranked alert records with supplied risk score and laundering label",
            "sentinelx_graph.json": "Directed account graph with 3,189 nodes, 1,959 aggregated edges and 4 cycle samples",
            "sentinelx_metrics.json": "Exported validation/test metrics and top-12 global mean |SHAP| values",
            "sentinelx_xgb_v2.json": "XGBoost 3.4.1 JSON booster, 53 unnamed features, 400 trees, binary:logistic",
        }
        rows = []
        for name, digest in self.artifact_hashes.items():
            path = self.artifacts_dir / name
            rows.append(
                {
                    "name": name,
                    "bytes": path.stat().st_size,
                    "sha256": digest,
                    "description": descriptions.get(name, ""),
                }
            )
        return rows


@lru_cache(maxsize=1)
def get_store() -> SentinelxStore:
    return SentinelxStore()


def reset_store_cache() -> None:
    get_store.cache_clear()
