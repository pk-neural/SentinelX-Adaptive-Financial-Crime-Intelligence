'use client';

import { FormEvent, useCallback, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  History,
  MessageSquarePlus,
  PencilLine,
  Scale,
  ThumbsUp,
  UserCheck,
} from 'lucide-react';
import {
  EmptyState,
  ErrorPanel,
  InfoNote,
  KpiCard,
  Overlay,
  PageIntro,
  SectionHeader,
  Skeleton,
  SkeletonPanel,
  Spinner,
  Tabs,
} from '@/components/ui';
import { DecisionBars } from '@/components/charts';
import { useToast } from '@/components/Toast';
import { ApiError, apiSend, buildQuery } from '@/lib/api';
import { decisionLabels, formatNumber, formatPercent, formatTimestamp } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type {
  AuditResponse,
  Decision,
  FeedbackAnalytics,
  FeedbackListResponse,
  FeedbackRecord,
} from '@/lib/types';

const DECISIONS: Decision[] = ['suspicious', 'needs_review', 'likely_legitimate'];

const DECISION_BADGE: Record<string, string> = {
  suspicious: 'badge-high',
  needs_review: 'badge-medium',
  likely_legitimate: 'badge-low',
};

const DECISION_COLOR: Record<Decision, string> = {
  suspicious: 'var(--danger)',
  needs_review: 'var(--warn)',
  likely_legitimate: 'var(--ok)',
};

export function FeedbackLoading() {
  return (
    <div className="page-wrap space-y-5">
      <Skeleton className="h-9 w-80" />
      <Skeleton className="h-4 w-2/3" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <Skeleton key={item} className="h-28 w-full" />
        ))}
      </div>
      <SkeletonPanel rows={8} />
    </div>
  );
}

function EditReviewForm({
  record,
  onClose,
  onSaved,
}: {
  record: FeedbackRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [decision, setDecision] = useState<Decision>(record.decision);
  const [notes, setNotes] = useState(record.notes);
  const [reviewer, setReviewer] = useState(record.reviewer_id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiSend<FeedbackRecord>(`/api/feedback/${encodeURIComponent(record.transaction_id)}`, 'PUT', {
        decision,
        notes: notes.trim(),
        reviewer_id: reviewer.trim() || undefined,
      });
      toast(`Review for ${record.transaction_id} updated.`);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review could not be updated.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Overlay
      open
      onClose={onClose}
      title={`Edit review · ${record.transaction_id}`}
      subtitle={`Supplied label: ${record.is_laundering ? 'laundering' : 'not laundering'} · model score ${record.model_score.toFixed(2)}`}
      variant="modal"
      width={560}
    >
      <form onSubmit={submit} className="space-y-4">
        <fieldset>
          <legend className="field-label">Decision</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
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
                  name="edit-decision"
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
        <div>
          <label htmlFor="edit-notes" className="field-label">
            Analyst notes
          </label>
          <textarea
            id="edit-notes"
            className="field-textarea"
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={4000}
            placeholder="Why this decision was made, what evidence was checked."
          />
        </div>
        <div>
          <label htmlFor="edit-reviewer" className="field-label">
            Reviewer ID
          </label>
          <input id="edit-reviewer" className="field-input" value={reviewer} onChange={(e) => setReviewer(e.target.value)} maxLength={40} placeholder="analyst handle" />
        </div>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={14} /> : <CheckCircle2 size={15} aria-hidden="true" />} Save review
          </button>
        </div>
      </form>
    </Overlay>
  );
}

function NewReviewForm({ initialAlert, onSaved }: { initialAlert: string; onSaved: () => void }) {
  const { toast } = useToast();
  const [transactionId, setTransactionId] = useState(initialAlert);
  const [decision, setDecision] = useState<Decision>('needs_review');
  const [notes, setNotes] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const id = transactionId.trim().toUpperCase();
    if (id.length < 3) {
      setError('Enter a valid alert ID, for example SX-0001.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiSend<FeedbackRecord>('/api/feedback', 'POST', {
        transaction_id: id,
        decision,
        notes: notes.trim() || null,
        reviewer_id: reviewer.trim() || null,
      });
      toast(`Review recorded for ${id}.`);
      setTransactionId('');
      setNotes('');
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'duplicate_feedback') {
        setError(`${id} already has a review. Find it in the list to edit it.`);
      } else {
        setError(err instanceof Error ? err.message : 'Review could not be saved.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="panel p-4 sm:p-5" aria-label="Record a review">
      <SectionHeader
        title="Record a review"
        description="Store an analyst decision against one of the 2,000 alerts. Reviews are stored separately from the supplied labels."
      />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1.2fr)_minmax(0,0.7fr)_auto] lg:items-end">
        <div>
          <label htmlFor="review-alert" className="field-label">
            Alert ID
          </label>
          <input
            id="review-alert"
            className="field-input mono-id uppercase"
            value={transactionId}
            onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
            placeholder="SX-0001"
            maxLength={20}
          />
        </div>
        <div>
          <label htmlFor="review-decision" className="field-label">
            Decision
          </label>
          <select id="review-decision" className="field-select" value={decision} onChange={(e) => setDecision(e.target.value as Decision)}>
            {DECISIONS.map((value) => (
              <option key={value} value={value}>
                {decisionLabels[value]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="review-notes" className="field-label">
            Notes (optional)
          </label>
          <input id="review-notes" className="field-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Evidence checked" maxLength={4000} />
        </div>
        <div>
          <label htmlFor="review-reviewer" className="field-label">
            Reviewer
          </label>
          <input id="review-reviewer" className="field-input" value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="analyst" maxLength={40} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? <Spinner size={14} /> : <MessageSquarePlus size={15} aria-hidden="true" />} Save
        </button>
      </div>
      {error ? (
        <p className="field-error mt-2" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export default function FeedbackClient() {
  const searchParams = useSearchParams();
  const initialAlert = (searchParams.get('alert') ?? '').toUpperCase();
  const [decisionFilter, setDecisionFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<FeedbackRecord | null>(null);
  const limit = 15;

  const analytics = useApi<FeedbackAnalytics>('/api/feedback/analytics');
  const listPath = `/api/feedback${buildQuery({
    decision: decisionFilter === 'all' ? null : decisionFilter,
    q: appliedQuery || null,
    limit,
    offset,
  })}`;
  const list = useApi<FeedbackListResponse>(listPath);
  const audit = useApi<AuditResponse>('/api/feedback/audit?limit=25');

  const reloadAll = useCallback(() => {
    analytics.reload();
    list.reload();
    audit.reload();
  }, [analytics, list, audit]);

  function search(event: FormEvent) {
    event.preventDefault();
    setOffset(0);
    setAppliedQuery(query.trim());
  }

  const data = analytics.data;
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="page-wrap">
      <PageIntro
        eyebrow="Module 05 · Feedback"
        title="Turn analyst decisions into evidence"
        description="Capture reviewer judgments, measure agreement with supplied labels and model flags, and keep an immutable audit trail. Human feedback is stored in the local SQLite ledger, not in the supplied artifact."
        actions={
          <Link href="/detect/" className="btn btn-primary">
            Open review queue <ArrowRight size={15} aria-hidden="true" />
          </Link>
        }
      />

      {analytics.loading && !data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} className="h-28 w-full" />
          ))}
        </div>
      ) : analytics.error && !data ? (
        <ErrorPanel message={analytics.error} onRetry={analytics.reload} title="Feedback analytics could not be loaded" />
      ) : data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Alerts reviewed"
              value={`${formatNumber(data.reviewed)} / ${formatNumber(data.total_alerts)}`}
              sub={`${formatPercent(data.completion_rate, { digits: 1 })} completion · ${formatNumber(data.unreviewed)} still open`}
              icon={<ClipboardList size={17} aria-hidden="true" />}
            />
            <KpiCard
              label="Decisive agreement"
              value={data.human_label_evaluation.agreement_rate !== null ? formatPercent(data.human_label_evaluation.agreement_rate, { digits: 1 }) : 'No data yet'}
              sub={
                data.human_label_evaluation.decisive_reviews
                  ? `${data.human_label_evaluation.agreements} agree / ${data.human_label_evaluation.disagreements} disagree on ${data.human_label_evaluation.decisive_reviews} decisive reviews`
                  : 'Record a suspicious or legitimate decision to measure agreement with supplied labels.'
              }
              icon={<Scale size={17} aria-hidden="true" />}
            />
            <KpiCard
              label="Label coverage"
              value={formatPercent(data.label_coverage, { digits: 1 })}
              sub={`${formatNumber(data.reviewed_label_positives)} laundering · ${formatNumber(data.reviewed_label_negatives)} legitimate reviewed`}
              icon={<UserCheck size={17} aria-hidden="true" />}
            />
            <KpiCard
              label="Marked needs review"
              value={formatNumber(data.needs_review)}
              sub="Reviews left open for a second analyst"
              tone={data.needs_review ? 'warn' : 'accent'}
              icon={<ThumbsUp size={17} aria-hidden="true" />}
            />
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <section className="panel p-4 sm:p-5">
              <SectionHeader title="Decision mix" description="Distribution of recorded analyst decisions." />
              {data.reviewed ? (
                <DecisionBars
                  values={DECISIONS.map((value) => ({
                    label: decisionLabels[value],
                    value: data.decisions[value] ?? 0,
                    color: DECISION_COLOR[value],
                  }))}
                />
              ) : (
                <EmptyState icon={<ClipboardList size={20} aria-hidden="true" />} title="No reviews recorded" description="Record a review below or from any alert dossier." />
              )}
            </section>

            <section className="panel p-4 sm:p-5">
              <SectionHeader title="Human vs model" description="Where analyst decisions and the supplied model flag diverge." />
              <dl className="space-y-3">
                <div className="panel-inset p-3">
                  <dt className="t-micro text-[var(--muted)]">Model flagged, analyst cleared as likely legitimate</dt>
                  <dd className="display-num text-2xl text-[var(--text)]">{formatNumber(data.model_human_overlap.flagged_cleared_likely_legitimate)}</dd>
                </div>
                <div className="panel-inset p-3">
                  <dt className="t-micro text-[var(--muted)]">Not flagged, analyst promoted to suspicious</dt>
                  <dd className="display-num text-2xl text-[var(--text)]">{formatNumber(data.model_human_overlap.not_flagged_promoted_suspicious)}</dd>
                </div>
              </dl>
              <p className="t-micro mt-3 text-[var(--muted)]">{data.model_human_overlap.note}</p>
              <p className="t-micro mt-2 text-[var(--muted)]">{data.human_label_evaluation.note}</p>
            </section>
          </div>

          {data.by_reviewer.length ? (
            <section className="panel mt-4 p-4 sm:p-5">
              <SectionHeader title="Reviews by analyst" description="Volume and decision mix per reviewer ID." />
              <div className="table-wrap">
                <table className="data-table compact">
                  <thead>
                    <tr>
                      <th>Reviewer</th>
                      <th className="num">Total</th>
                      <th className="num">Suspicious</th>
                      <th className="num">Needs review</th>
                      <th className="num">Likely legitimate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.by_reviewer.map((row) => (
                      <tr key={row.reviewer_id}>
                        <td className="mono-id">{row.reviewer_id || 'anonymous'}</td>
                        <td className="num">{formatNumber(row.total)}</td>
                        <td className="num">{formatNumber(row.suspicious)}</td>
                        <td className="num">{formatNumber(row.needs_review)}</td>
                        <td className="num">{formatNumber(row.likely_legitimate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      <div className="mt-5 space-y-4">
        <NewReviewForm key={initialAlert} initialAlert={initialAlert} onSaved={reloadAll} />

        <section className="panel p-4 sm:p-5" aria-label="Review ledger">
          <SectionHeader
            title="Review ledger"
            description={list.data ? `${formatNumber(total)} review${total === 1 ? '' : 's'} match this view` : 'Loading recorded reviews…'}
            action={
              <button type="button" className="btn btn-ghost btn-sm" onClick={reloadAll}>
                Refresh
              </button>
            }
          />
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <Tabs
              ariaLabel="Filter reviews by decision"
              active={decisionFilter}
              onChange={(id) => {
                setOffset(0);
                setDecisionFilter(id);
              }}
              tabs={[
                { id: 'all', label: 'All' },
                { id: 'suspicious', label: 'Suspicious' },
                { id: 'needs_review', label: 'Needs review' },
                { id: 'likely_legitimate', label: 'Likely legitimate' },
              ]}
            />
            <form onSubmit={search} className="flex gap-2">
              <label htmlFor="feedback-search" className="sr-only">
                Search reviews
              </label>
              <input
                id="feedback-search"
                className="field-input w-44"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search alert or notes"
                maxLength={120}
              />
              <button type="submit" className="btn btn-secondary btn-sm">
                Search
              </button>
            </form>
          </div>

          <div className="mt-4">
            {list.loading && !list.data ? (
              <SkeletonPanel rows={6} />
            ) : list.error && !list.data ? (
              <ErrorPanel message={list.error} onRetry={list.reload} title="Review ledger could not be loaded" />
            ) : items.length ? (
              <>
                <div className="table-wrap">
                  <table className="data-table compact">
                    <thead>
                      <tr>
                        <th>Alert</th>
                        <th>Decision</th>
                        <th>Reviewer</th>
                        <th>Notes</th>
                        <th>Updated</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((record) => (
                        <tr key={record.transaction_id}>
                          <td>
                            <Link className="link-accent mono-id" href={`/detect/?q=${encodeURIComponent(record.transaction_id)}`}>
                              {record.transaction_id}
                            </Link>
                            <p className="t-micro text-[var(--muted)]">Model {record.model_score.toFixed(2)} · label {record.is_laundering ? 'laundering' : 'legitimate'}</p>
                          </td>
                          <td>
                            <span className={`badge ${DECISION_BADGE[record.decision] ?? 'badge-muted'}`}>{decisionLabels[record.decision] ?? record.decision}</span>
                          </td>
                          <td className="mono-id">{record.reviewer_id || 'anonymous'}</td>
                          <td className="max-w-[18rem] truncate" title={record.notes}>
                            {record.notes || <span className="text-[var(--faint)]">—</span>}
                          </td>
                          <td className="tabular">{formatTimestamp(record.updated_at, { short: true })}</td>
                          <td className="num">
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(record)}>
                              <PencilLine size={13} aria-hidden="true" /> Edit
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="t-micro text-[var(--muted)]">
                    Page {page} of {pages} · showing {formatNumber(items.length)} of {formatNumber(total)}
                  </p>
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
                      Previous
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>
                      Next
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <EmptyState
                icon={<ClipboardList size={20} aria-hidden="true" />}
                title={appliedQuery || decisionFilter !== 'all' ? 'No reviews match these filters' : 'No reviews recorded yet'}
                description={
                  appliedQuery || decisionFilter !== 'all'
                    ? 'Clear the search or decision filter to see all recorded reviews.'
                    : 'Record a review above, or open an alert dossier from the detection queue.'
                }
              />
            )}
          </div>
        </section>

        <section className="panel p-4 sm:p-5" aria-label="Feedback audit trail">
          <SectionHeader
            title="Audit trail"
            description="Every create and update is appended to the local ledger with actor and timestamp."
            action={<History size={17} className="text-[var(--faint)]" aria-hidden="true" />}
          />
          {audit.loading && !audit.data ? (
            <SkeletonPanel rows={4} />
          ) : audit.error && !audit.data ? (
            <ErrorPanel message={audit.error} onRetry={audit.reload} title="Audit trail could not be loaded" />
          ) : audit.data && audit.data.items.length ? (
            <div className="table-wrap">
              <table className="data-table compact">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.data.items.map((entry) => (
                    <tr key={entry.id}>
                      <td className="tabular">{formatTimestamp(entry.created_at, { short: true })}</td>
                      <td className="mono-id">{entry.actor}</td>
                      <td>{entry.action}</td>
                      <td className="mono-id">{entry.entity_id}</td>
                      <td className="t-micro text-[var(--muted)]">
                        {Object.entries(entry.details)
                          .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
                          .join(' · ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="t-sm text-[var(--muted)]">No feedback events recorded yet.</p>
          )}
        </section>

        <InfoNote tone="info" title="Why reviews are separate">
          Supplied laundering labels come from the hackathon dataset and are never overwritten. Analyst reviews live in the application database so the
          original artifact stays verifiable, while agreement and disagreement with those labels can still be measured.
        </InfoNote>
      </div>

      {editing ? (
        <EditReviewForm
          key={editing.transaction_id}
          record={editing}
          onClose={() => setEditing(null)}
          onSaved={reloadAll}
        />
      ) : null}
    </div>
  );
}
