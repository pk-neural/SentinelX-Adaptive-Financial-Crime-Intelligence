from __future__ import annotations

import io
from typing import Any
from xml.sax.saxutils import escape

from backend.db import utc_now
from backend.services.investigation import get_investigation
from backend.store import SentinelxStore


def _missing_evidence() -> list[str]:
    return [
        "Per-alert SHAP factor contributions: the booster has 53 unnamed inputs and no preprocessing history was supplied.",
        "Full-test precision, recall, F1, confusion matrix and PR/ROC curves: only three aggregate AUCs and top-12 global mean |SHAP| were exported.",
        "Total-population alert rate and full-population drift: the 2,000-row artifact contains alerts only.",
        "Incoming/outgoing transaction flags: the top-alert artifact is account-to-account transfer data without direction flags.",
        "Cycle enumeration beyond the four supplied samples; absence from the samples is not proof that no other cycle exists.",
        "Customer identity, device, IP, peer-comparison and delayed-outcome records are absent from the supplied artifacts.",
    ]


def build_brief_data(store: SentinelxStore, alert_id: str) -> dict[str, Any]:
    inv = get_investigation(store, alert_id)
    alert = inv["alert"]
    graph = inv["graph"]
    timeline = [
        {
            "id": item["id"],
            "timestamp": item["timestamp"],
            "sender_account": item["sender_account"],
            "receiver_account": item["receiver_account"],
            "amount_paid": item["amount_paid"],
            "payment_format": item["payment_format"],
            "risk_score": item["risk_score"],
            "is_laundering": item["is_laundering"],
            "relationship": item["relationship"],
        }
        for item in inv["timeline"][:12]
    ]
    return {
        "brief_type": "alert_evidence_brief",
        "generated_at": utc_now(),
        "alert": alert,
        "triage": inv["triage"],
        "model_evidence": {
            "supplied_metrics": store.metrics,
            "per_alert_shap_available": False,
            "per_alert_shap_reason": "Feature names, feature order and preprocessing history are absent; no per-alert SHAP is computed or approximated.",
            "model": {
                "num_features": store.model_info["num_features"],
                "num_boosted_rounds": store.model_info.get("num_boosted_rounds"),
                "objective": store.model_info.get("objective"),
                "feature_names_available": store.model_info.get("feature_names_available"),
            },
        },
        "graph_context": {
            "sender": graph["sender"]["summary"],
            "receiver": graph["receiver"]["summary"],
            "direct_edge": graph["direct_edge"],
            "cycles_involving": graph["cycles_involving"],
            "common_counterparties": graph["common_counterparties"],
        },
        "timeline": timeline,
        "timeline_total": inv["timeline_total"],
        "signals": inv["signals"],
        "workflow": inv["workflow"],
        "missing_evidence": _missing_evidence(),
        "provenance": [
            {
                "artifact": row["name"],
                "sha256": row["sha256"],
                "bytes": row["bytes"],
            }
            for row in store.artifact_manifest()
        ],
        "disclaimer": "Investigation support only. Supplied cohort labels and graph topology are evidence inputs, not a finding of guilt. Human review is required.",
    }


def _actor_label(value: str | None) -> str:
    return value if value else "Unassigned"


def brief_markdown(store: SentinelxStore, alert_id: str) -> str:
    data = build_brief_data(store, alert_id)
    alert = data["alert"]
    triage = data["triage"]
    graph = data["graph_context"]
    sender = graph["sender"]
    receiver = graph["receiver"]
    direct = graph["direct_edge"]
    metrics = data["model_evidence"]["supplied_metrics"]
    lines = [
        f"# SentinelX Evidence Brief — {alert['id']}",
        "",
        f"> Generated {data['generated_at']} · Investigation support only · {data['disclaimer']}",
        "",
        "## 1. Alert record",
        "",
        f"- **Alert reference:** {alert['id']} (source CSV row {alert['source_row']})",
        f"- **Timestamp (UTC):** {alert['timestamp']}",
        f"- **Transfer:** {alert['sender_account']} (bank {alert['from_bank']}) → {alert['receiver_account']} (bank {alert['to_bank']})",
        f"- **Amount Paid / Received:** ${alert['amount_paid']:,.2f} / ${alert['amount_received']:,.2f}",
        f"- **Payment format:** {alert['payment_format']}",
        f"- **Supplied risk score:** {alert['risk_score']:.2f} / 100 · rank #{triage['rank']} of 2,000",
        f"- **Supplied cohort label:** Is Laundering = {alert['is_laundering']}",
        f"- **Triage:** {triage['category'].upper()} — {triage['rationale']}",
        "",
        "## 2. Model evidence and limits",
        "",
        f"- **Supplied aggregate metrics:** test PR-AUC {metrics['test_pr_auc']:.4f}; test ROC-AUC {metrics['test_roc_auc']:.4f}; validation PR-AUC {metrics['val_pr_auc']:.4f}. Source: `sentinelx_metrics.json`.",
        f"- **Loaded booster:** {data['model_evidence']['model']['num_features']} inputs, {data['model_evidence']['model']['num_boosted_rounds']} boosted rounds, objective `{data['model_evidence']['model']['objective']}`. Feature names available: **no**.",
        "- **Top-100 cohort precision:** 86.0% — 86 of the 100 highest-ranked supplied alerts carry Is Laundering = 1.",
        f"- **Per-alert SHAP:** not available. {data['model_evidence']['per_alert_shap_reason']}",
        "",
        "### Global mean |SHAP| leaders (supplied)",
        "",
        "| Feature | Mean |SHAP| |",
        "|---|---:|",
    ]
    for feature in data["model_evidence"]["supplied_metrics"].get("top_features", [])[:8]:
        value = feature.get("mean_abs_shap", feature.get("importance", 0))
        lines.append(f"| {feature.get('feature', 'unknown')} | {value:.4f} |")
    lines += [
        "",
        "## 3. Network context",
        "",
        "| Entity | Role | In-degree | Out-degree | Incident alerts | Incoming amount | Outgoing amount | Max risk | Cycle sample |",
        "|---|---|---:|---:|---:|---:|---:|---:|---|",
        f"| {sender['id']} | Sender | {sender['in_deg']} | {sender['out_deg']} | {sender['alert_count']} | ${sender['incoming_amount']:,.2f} | ${sender['outgoing_amount']:,.2f} | {sender['max_risk']:.2f} | {'Yes' if sender['on_cycle'] else 'No'} |",
        f"| {receiver['id']} | Receiver | {receiver['in_deg']} | {receiver['out_deg']} | {receiver['alert_count']} | ${receiver['incoming_amount']:,.2f} | ${receiver['outgoing_amount']:,.2f} | {receiver['max_risk']:.2f} | {'Yes' if receiver['on_cycle'] else 'No'} |",
        "",
        f"- **Direct directed edge:** {direct['source']} → {direct['target']} · {direct['tx_count']} alert transfer(s) · ${direct['total_amt']:,.2f} · max risk {direct['max_risk']:.2f} · on verified cycle edge: {'yes' if direct['on_cycle'] else 'no'}.",
        f"- **Shared observed counterparties:** {len(graph['common_counterparties'])}"
        + (
            " (" + ", ".join(c["account"] for c in graph["common_counterparties"][:6]) + ")."
            if graph["common_counterparties"]
            else "."
        ),
        "",
    ]
    if graph["cycles_involving"]:
        lines += ["### Verified cycle samples involving an endpoint", ""]
        for cycle in graph["cycles_involving"]:
            lines.append(
                f"- **{cycle['id']}** ({cycle['length']} nodes, complete={cycle['complete']}): "
                + " → ".join(cycle["nodes"])
                + f" → {cycle['nodes'][0]} · {cycle['tx_count']} alert transfer(s) · ${cycle['amount_total']:,.2f} · max risk {cycle['max_risk']:.2f}."
            )
        lines.append("")
    else:
        lines += ["Neither endpoint appears in the four supplied cycle samples.", ""]

    lines += [
        "## 4. Related-alert timeline",
        "",
        f"Showing {len(data['timeline'])} of {data['timeline_total']} alert record(s) touching either endpoint.",
        "",
        "| Alert | Timestamp (UTC) | Relationship | From → To | Amount Paid | Risk | Label |",
        "|---|---|---|---|---:|---:|---|",
    ]
    for item in data["timeline"]:
        lines.append(
            f"| {item['id']} | {item['timestamp']} | {item['relationship']} | {item['sender_account']} → {item['receiver_account']} | "
            f"${item['amount_paid']:,.2f} | {item['risk_score']:.2f} | {item['is_laundering']} |"
        )
    lines += ["", "## 5. Descriptive signals", ""]
    for signal in data["signals"]:
        lines.append(f"- **{signal['label']}** ({signal['severity']}): {signal['detail']}")
    lines += ["", "## 6. Human review and linked cases", ""]
    feedback = data["workflow"].get("feedback")
    if feedback:
        lines += [
            f"- **Latest feedback:** {feedback['decision']} by {feedback['reviewer_id']} at {feedback['updated_at']}.",
            f"- **Feedback notes:** {feedback['notes'] or '_none_'}",
        ]
    else:
        lines.append("- **Latest feedback:** not yet submitted.")
    if data["workflow"].get("cases"):
        lines.append(
            "- **Linked cases:** "
            + "; ".join(f"{c['case_ref']} ({c['status']}, {c['priority']})" for c in data["workflow"]["cases"])
            + "."
        )
    else:
        lines.append("- **Linked cases:** none.")
    lines += ["", "## 7. Evidence gaps", ""]
    for gap in data["missing_evidence"]:
        lines.append(f"- {gap}")
    lines += ["", "## 8. Provenance", ""]
    for row in data["provenance"]:
        lines.append(f"- `{row['artifact']}` · {row['bytes']:,} bytes · SHA-256 `{row['sha256']}`")
    lines.append("")
    return "\n".join(lines)


def brief_pdf(store: SentinelxStore, alert_id: str) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import inch
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    data = build_brief_data(store, alert_id)
    alert = data["alert"]
    triage = data["triage"]
    graph = data["graph_context"]
    sender, receiver, direct = graph["sender"], graph["receiver"], graph["direct_edge"]
    metrics = data["model_evidence"]["supplied_metrics"]
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.6 * inch,
        title=f"SentinelX Evidence Brief - {alert['id']}",
        author="SentinelX",
    )
    styles = getSampleStyleSheet()
    ink = colors.HexColor("#101828")
    muted = colors.HexColor("#526071")
    accent = colors.HexColor("#0B8F86")
    line_color = colors.HexColor("#D5DCE5")
    header_bg = colors.HexColor("#0B1724")
    band_bg = colors.HexColor("#EEF4F5")
    eyebrow = ParagraphStyle("SxEyebrow", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=8, leading=10, textColor=accent, spaceAfter=3)
    title = ParagraphStyle("SxTitle", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=20, leading=24, textColor=ink, alignment=0, spaceAfter=4)
    subtitle = ParagraphStyle("SxSub", parent=styles["Normal"], fontName="Helvetica", fontSize=8.5, leading=12, textColor=muted, spaceAfter=10)
    h2 = ParagraphStyle("SxH2", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=12, leading=15, textColor=ink, spaceBefore=10, spaceAfter=5)
    body = ParagraphStyle("SxBody", parent=styles["BodyText"], fontName="Helvetica", fontSize=8.8, leading=12.4, textColor=ink, spaceAfter=3)
    small = ParagraphStyle("SxSmall", parent=body, fontSize=7.4, leading=10, textColor=muted)
    cell = ParagraphStyle("SxCell", parent=body, fontSize=7.4, leading=9.6, spaceAfter=0)
    cell_bold = ParagraphStyle("SxCellBold", parent=cell, fontName="Helvetica-Bold")
    cell_head = ParagraphStyle("SxCellHead", parent=cell, fontName="Helvetica-Bold", textColor=colors.white)

    def p(text: str, style: ParagraphStyle = body) -> Paragraph:
        return Paragraph(escape(str(text)), style)

    def make_table(rows: list[list[str]], widths: list[float], header: bool = False) -> Table:
        cooked = []
        for r_idx, row in enumerate(rows):
            cooked.append(
                [
                    Paragraph(
                        escape(str(value)),
                        cell_head if (header and r_idx == 0) else (cell_bold if r_idx > 0 and len(row) == 2 else cell),
                    )
                    for value in row
                ]
            )
        table = Table(cooked, colWidths=widths, repeatRows=1 if header else 0, hAlign="LEFT")
        commands = [
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("LINEBELOW", (0, 0), (-1, -1), 0.4, line_color),
        ]
        if header:
            commands.append(("BACKGROUND", (0, 0), (-1, 0), header_bg))
        else:
            commands.append(("BACKGROUND", (0, 0), (0, -1), band_bg))
        table.setStyle(TableStyle(commands))
        return table

    story: list[Any] = [
        p("SENTINELX / INVESTIGATION SUPPORT", eyebrow),
        p(f"Evidence Brief — {alert['id']}", title),
        p(
            f"Generated {data['generated_at']} · Source CSV row {alert['source_row']} · Investigation support only; human review required",
            subtitle,
        ),
        p("1. Alert record", h2),
        make_table(
            [
                ["Timestamp (UTC)", alert["timestamp"]],
                ["Sender", f"{alert['sender_account']} (bank {alert['from_bank']})"],
                ["Receiver", f"{alert['receiver_account']} (bank {alert['to_bank']})"],
                ["Amount Paid / Received", f"${alert['amount_paid']:,.2f} / ${alert['amount_received']:,.2f}"],
                ["Payment format", alert["payment_format"]],
                ["Supplied risk score", f"{alert['risk_score']:.2f} / 100 · rank #{triage['rank']} of 2,000"],
                ["Supplied cohort label", f"Is Laundering = {alert['is_laundering']}"],
                ["Triage", triage["rationale"]],
            ],
            [1.7 * inch, 5.6 * inch],
        ),
        p("2. Model evidence and limits", h2),
        p(
            f"Supplied aggregate metrics (sentinelx_metrics.json): test PR-AUC {metrics['test_pr_auc']:.4f}; "
            f"test ROC-AUC {metrics['test_roc_auc']:.4f}; validation PR-AUC {metrics['val_pr_auc']:.4f}. "
            f"Top-100 cohort precision is 86.0% (86 of the 100 highest-ranked supplied alerts carry Is Laundering = 1)."
        ),
        p(
            f"Loaded booster: {data['model_evidence']['model']['num_features']} inputs, "
            f"{data['model_evidence']['model']['num_boosted_rounds']} boosted rounds, objective "
            f"{data['model_evidence']['model']['objective']}. Feature names are absent. Per-alert SHAP is not available: "
            + data["model_evidence"]["per_alert_shap_reason"]
        ),
        Spacer(1, 4),
    ]
    feature_rows = [["Feature (supplied global mean |SHAP|)", "Mean |SHAP|"]]
    for feature in metrics.get("top_features", [])[:8]:
        value = feature.get("mean_abs_shap", feature.get("importance", 0))
        feature_rows.append([str(feature.get("feature", "unknown")), f"{float(value):.4f}"])
    story += [make_table(feature_rows, [4.6 * inch, 1.5 * inch], header=True), Spacer(1, 4)]

    story += [
        p("3. Network context", h2),
        make_table(
            [
                ["Account", "Role", "In / Out degree", "Incident alerts", "Max risk", "In cycle sample"],
                [sender["id"], "Sender", f"{sender['in_deg']} / {sender['out_deg']}", str(sender["alert_count"]), f"{sender['max_risk']:.2f}", "Yes" if sender["on_cycle"] else "No"],
                [receiver["id"], "Receiver", f"{receiver['in_deg']} / {receiver['out_deg']}", str(receiver["alert_count"]), f"{receiver['max_risk']:.2f}", "Yes" if receiver["on_cycle"] else "No"],
            ],
            [1.25 * inch, 0.85 * inch, 1.2 * inch, 1.2 * inch, 0.95 * inch, 1.15 * inch],
            header=True,
        ),
        Spacer(1, 4),
        p(
            f"Direct directed edge {direct['source']} -> {direct['target']} aggregates {direct['tx_count']} alert transfer(s), "
            f"${direct['total_amt']:,.2f}, max risk {direct['max_risk']:.2f}. Shared observed counterparties: "
            f"{len(graph['common_counterparties'])}"
            + (
                " (" + ", ".join(c["account"] for c in graph["common_counterparties"][:6]) + ")."
                if graph["common_counterparties"]
                else "."
            )
        ),
    ]
    if graph["cycles_involving"]:
        for cycle in graph["cycles_involving"]:
            story.append(
                p(
                    f"{cycle['id']} (complete={cycle['complete']}): "
                    + " -> ".join(cycle["nodes"])
                    + f" -> {cycle['nodes'][0]}; {cycle['tx_count']} alert transfer(s), ${cycle['amount_total']:,.2f}, max risk {cycle['max_risk']:.2f}."
                )
            )
    else:
        story.append(p("Neither endpoint appears in the four supplied verified cycle samples; this does not prove no other cycle exists."))

    story += [p("4. Related-alert timeline", h2)]
    story.append(p(f"Showing {len(data['timeline'])} of {data['timeline_total']} alert record(s) touching either endpoint.", small))
    timeline_rows = [["Alert", "Timestamp (UTC)", "From -> To", "Amount", "Risk", "Label"]]
    for item in data["timeline"]:
        timeline_rows.append(
            [
                item["id"],
                item["timestamp"].replace("T", " ").replace("Z", ""),
                f"{item['sender_account']} -> {item['receiver_account']}",
                f"${item['amount_paid']:,.2f}",
                f"{item['risk_score']:.2f}",
                str(item["is_laundering"]),
            ]
        )
    story += [
        make_table(timeline_rows, [0.62 * inch, 1.28 * inch, 2.1 * inch, 1.1 * inch, 0.62 * inch, 0.55 * inch], header=True),
        p("5. Descriptive signals", h2),
    ]
    for signal in data["signals"]:
        story.append(p(f"- {signal['label']} ({signal['severity']}): {signal['detail']}"))
    story += [p("6. Human review and linked cases", h2)]
    feedback = data["workflow"].get("feedback")
    if feedback:
        story.append(p(f"Latest feedback: {feedback['decision']} by {feedback['reviewer_id']} at {feedback['updated_at']}."))
        story.append(p(f"Feedback notes: {feedback['notes'] or 'none'}"))
    else:
        story.append(p("Latest feedback: not yet submitted."))
    if data["workflow"].get("cases"):
        story.append(
            p(
                "Linked cases: "
                + "; ".join(f"{c['case_ref']} ({c['status']}, {c['priority']})" for c in data["workflow"]["cases"])
                + "."
            )
        )
    else:
        story.append(p("Linked cases: none."))
    story += [p("7. Evidence gaps", h2)]
    for gap in data["missing_evidence"]:
        story.append(p(f"- {gap}"))
    story += [
        p("8. Provenance", h2),
    ]
    for row in data["provenance"]:
        story.append(p(f"{row['artifact']} · SHA-256 {row['sha256']}", small))
    story.append(Spacer(1, 6))
    story.append(p(data["disclaimer"], small))

    def footer(canvas: Any, doc_obj: Any) -> None:
        canvas.saveState()
        canvas.setStrokeColor(line_color)
        canvas.setLineWidth(0.5)
        canvas.line(doc_obj.leftMargin, 0.45 * inch, letter[0] - doc_obj.rightMargin, 0.45 * inch)
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(muted)
        canvas.drawString(doc_obj.leftMargin, 0.32 * inch, f"SentinelX · Evidence brief · {alert['id']}")
        canvas.drawRightString(letter[0] - doc_obj.rightMargin, 0.32 * inch, f"Page {doc_obj.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buffer.getvalue()
