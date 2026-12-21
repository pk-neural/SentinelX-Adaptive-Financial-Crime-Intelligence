'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Download,
  ExternalLink,
  FileText,
  FolderPlus,
  GitBranch,
  MessageSquareText,
  ShieldAlert,
} from 'lucide-react';
import { ApiError, apiSend, triggerDownload } from '@/lib/api';
import {
  decisionLabels,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatTimestamp,
  riskBadgeClass,
  severityBadgeClass,
} from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { Decision, FeedbackRecord, InvestigationResponse } from '@/lib/types';
import { useToast } from './Toast';
import { DataGrid, EmptyState, ErrorPanel, Overlay, RiskMeter, SkeletonPanel } from './ui';

const DECISIONS: Decision[] = ['suspicious', 'needs_review', 'likely_legitimate'];
const REVIEWER_KEY = 'sentinelx.reviewer';

function ReviewPanel({
  alertId,
  existing,
  onSaved,
}: {
  alertId: string;
  existing: FeedbackRecord | null;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [decision, setDecision] = useState<Decision | ''>(existing ? existing.decision : '');
  const [notes, setNotes] = useState(existing ? existing.notes : '');
  const [reviewer, setReviewer] = useState(() => {
    if (typeof window === 'undefined') return 'analyst-01';
    return window.localStorage.getItem(REVIEWER_KEY) || 'analyst-01';
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function submit() {
    if (!decision) {
      setFormError('Choose a review decision before saving.');
      return;
    }
    if (notes.length > 4000) {
      setFormError('Notes must be 4,000 characters or fewer.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const cleanReviewer = reviewer.trim() || 'analyst-01';
    try {
      if (existing) {
        await apiSend<FeedbackRecord>(`/api/feedback/${encodeURIComponent(alertId)}`, 'PUT', {
          decision,
          notes,
          reviewer_id: cleanReviewer,
        });
        toast(`Review updated for ${alertId}.`, 'success');
      } else {
        await apiSend<FeedbackRecord>('/api/feedback', 'POST', {
          transaction_id: alertId,
          decision,
          notes,
          reviewer_id: cleanReviewer,
        });
        toast(`Review recorded for ${alertId}.`, 'success');
      }
      window.localStorage.setItem(REVIEWER_KEY, cleanReviewer);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        toast('A review already exists for this alert. It has been loaded for editing.', 'info');
        onSaved();
      } else {
        setFormError(err instanceof Error ? err.message : 'The review could not be saved.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
          <section className="rounded-[var(--radius-md)] border border-[var(--line)] p-4">
            <h3 className="t-h3 mb-3 flex items-center gap-2 text-[var(--text)]">
              <MessageSquareText size={16} className="text-[var(--accent)]" aria-hidden="true" />
              Analyst decision
            </h3>
            {existing ? (
              <p className="t-sm mb-3 text-[var(--muted)]">
                Reviewed by <span className="text-[var(--text-2)]">{existing.reviewer_id}</span> ·{' '}
                {decisionLabels[existing.decision]} · updated {formatTimestamp(existing.updated_at)}
              </p>
            ) : (
              <p className="t-sm mb-3 text-[var(--muted)]">No human review yet. Your decision is stored separately from the supplied label.</p>
            )}
            <fieldset>
              <legend className="t-micro mb-2 text-[var(--faint)]">Decision</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {DECISIONS.map((value) => (
                  <label
                    key={value}
                    className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border px-3 text-sm transition-colors ${
                      decision === value
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]'
                        : 'border-[var(--line)] text-[var(--text-2)] hover:border-[var(--line-strong)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="drawer-decision"
                      value={value}
                      checked={decision === value}
                      onChange={() => setDecision(value)}
                      className="accent-[var(--accent)]"
                    />
                    {decisionLabels[value]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px]">
              <label className="block">
                <span className="t-micro mb-1.5 block text-[var(--faint)]">Analyst notes</span>
                <textarea
                  className="field-textarea min-h-[84px]"
                  value={notes}
                  maxLength={4000}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="What did you verify? What remains open?"
                />
              </label>
              <label className="block">
                <span className="t-micro mb-1.5 block text-[var(--faint)]">Reviewer ID</span>
                <input
                  className="field-input"
                  value={reviewer}
                  maxLength={40}
                  onChange={(event) => setReviewer(event.target.value)}
                  placeholder="analyst-01"
                />
              </label>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className={`t-micro tabular ${notes.length > 3800 ? 'text-[var(--warn)]' : 'text-[var(--faint)]'}`}>
                {notes.length} / 4000
              </span>
            </div>
            {formError ? (
              <p className="t-sm mt-2 text-[var(--danger)]" role="alert">
                {formError}
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary btn-sm" onClick={submit} disabled={saving}>
                {saving ? 'Saving…' : existing ? 'Update review' : 'Save review'}
              </button>
              <Link href={`/feedback/?alert=${alertId}`} className="btn btn-ghost btn-sm">
                Open in Feedback
              </Link>
            </div>
          </section>
  );
}

export function AlertDrawer({
  alertId,
  onClose,
  onChanged,
}: {
  alertId: string | null;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const { data, loading, error, reload } = useApi<InvestigationResponse>(
    alertId ? `/api/investigation/${encodeURIComponent(alertId)}` : null
  );
  const existing: FeedbackRecord | null = data?.workflow.feedback ?? null;

  return (
    <Overlay
      open={Boolean(alertId)}
      onClose={onClose}
      width={600}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="mono-id text-[1.15rem]">{alertId ?? ''}</span>
          {data ? <span className={riskBadgeClass(data.alert.risk_category)}>{data.alert.risk_category} risk</span> : null}
        </span>
      }
      subtitle={
        data
          ? `${formatTimestamp(data.alert.timestamp)} · rank #${data.alert.rank} of 2,000 · score ${data.alert.risk_score.toFixed(2)}`
          : 'Loading the alert record…'
      }
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          {data ? (
            <Link href={`/connect/?alert=${data.alert.id}&tab=timeline`} className="btn btn-primary">
              Investigate in Connect <ArrowRight size={15} aria-hidden="true" />
            </Link>
          ) : null}
        </>
      }
    >
      {loading && !data ? (
        <div className="space-y-4">
          <SkeletonPanel rows={4} />
          <SkeletonPanel rows={5} />
        </div>
      ) : error && !data ? (
        <ErrorPanel message={error} onRetry={reload} title="Alert detail unavailable" />
      ) : data ? (
        <div className="space-y-6">
          <section className="flex flex-col gap-2">
            <RiskMeter score={data.alert.risk_score} />
            <p className="t-sm text-[var(--muted)]">{data.triage.rationale}</p>
          </section>

          <section>
            <h3 className="t-h3 mb-3 text-[var(--text)]">Transaction record</h3>
            <DataGrid
              items={[
                { label: 'Sender account', value: data.alert.sender_account, mono: true },
                { label: 'Receiver account', value: data.alert.receiver_account, mono: true },
                { label: 'From bank', value: `${data.alert.from_bank} (${data.alert.sender_account})`, mono: true },
                { label: 'To bank', value: `${data.alert.to_bank} (${data.alert.receiver_account})`, mono: true },
                { label: 'Amount paid', value: formatCurrency(data.alert.amount_paid) },
                { label: 'Amount received', value: formatCurrency(data.alert.amount_received) },
                { label: 'Payment format', value: data.alert.payment_format },
                { label: 'Supplied label', value: data.alert.label },
                { label: 'Risk score', value: `${data.alert.risk_score.toFixed(2)} / 100` },
                { label: 'Model output', value: data.alert.model_prediction, mono: true },
                { label: 'Source row in CSV', value: formatNumber(data.alert.source_row) },
                { label: 'Amount percentile in cohort', value: formatPercent(data.triage.amount_percentile) },
              ]}
            />
          </section>

          <section>
            <h3 className="t-h3 mb-3 flex items-center gap-2 text-[var(--text)]">
              <ShieldAlert size={16} className="text-[var(--accent)]" aria-hidden="true" />
              Evidence signals
            </h3>
            <ul className="space-y-2">
              {data.signals.slice(0, 5).map((signal) => (
                <li key={signal.code} className="rounded-[var(--radius-sm)] border border-[var(--line)] px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="t-sm font-semibold text-[var(--text)]">{signal.label}</span>
                    <span className={severityBadgeClass(signal.severity)}>{signal.severity}</span>
                  </div>
                  <p className="t-sm mt-1 text-[var(--muted)]">{signal.detail}</p>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="t-h3 mb-3 flex items-center gap-2 text-[var(--text)]">
              <GitBranch size={16} className="text-[var(--accent)]" aria-hidden="true" />
              Graph context
            </h3>
            <DataGrid
              items={[
                { label: 'Direct edge', value: `${data.graph.direct_edge.tx_count} tx · ${formatCurrency(data.graph.direct_edge.total_amt)}`, mono: true },
                { label: 'Edge max risk', value: data.graph.direct_edge.max_risk.toFixed(2) },
                { label: 'On a detected cycle', value: data.graph.direct_edge.on_cycle ? 'Yes' : 'No' },
                { label: 'Sender degree', value: `${data.graph.sender.summary.degree} (in ${data.graph.sender.summary.in_deg} / out ${data.graph.sender.summary.out_deg})` },
                { label: 'Receiver degree', value: `${data.graph.receiver.summary.degree} (in ${data.graph.receiver.summary.in_deg} / out ${data.graph.receiver.summary.out_deg})` },
                { label: 'Cycles involving either side', value: String(data.graph.cycles_involving.length) },
                { label: 'Shared counterparties', value: String(data.graph.common_counterparties.length) },
                { label: 'Related alerts in cohort', value: formatNumber(data.related_total) },
              ]}
            />
          </section>

          <ReviewPanel
            key={`${data.alert.id}:${existing?.updated_at ?? 'new'}`}
            alertId={data.alert.id}
            existing={existing}
            onSaved={() => {
              reload();
              onChanged?.();
            }}
          />

          <section>
            <h3 className="t-h3 mb-3 text-[var(--text)]">Next steps</h3>
            <div className="flex flex-wrap gap-2">
              <Link href={`/connect/?alert=${data.alert.id}`} className="btn btn-secondary btn-sm">
                <GitBranch size={15} aria-hidden="true" /> Graph neighborhood
              </Link>
              <Link href={`/connect/?alert=${data.alert.id}&tab=assistant`} className="btn btn-secondary btn-sm">
                <MessageSquareText size={15} aria-hidden="true" /> Ask the evidence composer
              </Link>
              <Link href={`/connect/?alert=${data.alert.id}&tab=brief`} className="btn btn-secondary btn-sm">
                <FileText size={15} aria-hidden="true" /> Evidence brief
              </Link>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => triggerDownload(`/api/briefs/${data.alert.id}?format=pdf`, `sentinelx_evidence_brief_${data.alert.id}.pdf`)}
              >
                <Download size={15} aria-hidden="true" /> Brief PDF
              </button>
              <Link href={`/cases/?alert=${data.alert.id}&new=1`} className="btn btn-secondary btn-sm">
                <FolderPlus size={15} aria-hidden="true" /> Open a case
              </Link>
              <Link href={`/detect/?q=${data.alert.id}`} className="btn btn-ghost btn-sm">
                <ExternalLink size={14} aria-hidden="true" /> Show in queue
              </Link>
            </div>
            {data.workflow.cases.length > 0 ? (
              <div className="mt-3 space-y-1.5">
                <p className="t-micro text-[var(--faint)]">Existing cases linked to this alert</p>
                {data.workflow.cases.map((item) => (
                  <Link key={item.case_ref} href={`/cases/?case=${item.case_ref}`} className="t-sm flex items-center gap-2 text-[var(--accent)] hover:underline">
                    <span className="mono-id">{item.case_ref}</span> · {item.title}
                  </Link>
                ))}
              </div>
            ) : null}
          </section>
        </div>
      ) : (
        <EmptyState title="No alert selected" description="Choose a row from the detection queue to inspect its record." />
      )}
    </Overlay>
  );
}
