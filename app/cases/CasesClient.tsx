'use client';

import { FormEvent, useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  ClipboardPlus,
  Download,
  FilePlus2,
  FolderKanban,
  FolderPlus,
  History,
  MessageSquarePlus,
  ScaleIcon,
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
import { useToast } from '@/components/Toast';
import { ApiError, apiSend, buildQuery, triggerDownload } from '@/lib/api';
import { formatCurrency, formatNumber, formatTimestamp, riskBadgeClass } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { CaseDetail, CaseListResponse, CaseSummary } from '@/lib/types';

const STATUSES = ['open', 'in_review', 'escalated', 'closed'] as const;
const PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
const EVIDENCE_TYPES = ['alert', 'graph', 'metric', 'policy', 'note', 'external'] as const;

const STATUS_LABEL: Record<string, string> = {
  open: 'Open',
  in_review: 'In review',
  escalated: 'Escalated',
  closed: 'Closed',
};

const PRIORITY_BADGE: Record<string, string> = {
  low: 'badge-low',
  medium: 'badge-medium',
  high: 'badge-high',
  critical: 'badge-high',
};

const STATUS_BADGE: Record<string, string> = {
  open: 'badge-blue',
  in_review: 'badge-medium',
  escalated: 'badge-high',
  closed: 'badge-low',
};

export function CasesLoading() {
  return (
    <div className="page-wrap space-y-5">
      <Skeleton className="h-9 w-80" />
      <Skeleton className="h-4 w-2/3" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <Skeleton key={item} className="h-28 w-full" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
        <SkeletonPanel rows={8} />
        <SkeletonPanel rows={8} />
      </div>
    </div>
  );
}

function CreateCaseForm({
  initialAlert,
  onClose,
  onCreated,
}: {
  initialAlert: string;
  onClose: () => void;
  onCreated: (ref: string) => void;
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState(initialAlert ? `Investigation of ${initialAlert}` : '');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [assignee, setAssignee] = useState('');
  const [createdBy, setCreatedBy] = useState('');
  const [alertsText, setAlertsText] = useState(initialAlert);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ids = Array.from(
      new Set(
        alertsText
          .split(/[\s,;]+/)
          .map((item) => item.trim().toUpperCase())
          .filter(Boolean)
      )
    );
    if (title.trim().length < 3) {
      setError('Give the case a title of at least 3 characters.');
      return;
    }
    if (ids.length > 20) {
      setError('A new case can start with at most 20 linked alerts.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await apiSend<CaseSummary>('/api/cases', 'POST', {
        title: title.trim(),
        description: description.trim(),
        priority,
        assignee: assignee.trim(),
        created_by: createdBy.trim() || null,
        transaction_ids: ids,
      });
      toast(`Case ${created.case_ref} created.`);
      onCreated(created.case_ref);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError(err instanceof Error ? err.message : 'Case could not be created.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Overlay open onClose={onClose} title="Open a new case" subtitle="Only real alert IDs from the 2,000-alert cohort can be linked." variant="modal" width={620}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="case-title" className="field-label">
            Case title
          </label>
          <input id="case-title" className="field-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="Structuring ring around hub account" />
        </div>
        <div>
          <label htmlFor="case-desc" className="field-label">
            Description (optional)
          </label>
          <textarea id="case-desc" className="field-textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} placeholder="What hypothesis is this case testing?" />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="case-priority" className="field-label">
              Priority
            </label>
            <select id="case-priority" className="field-select" value={priority} onChange={(e) => setPriority(e.target.value)}>
              {PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="case-assignee" className="field-label">
              Assignee
            </label>
            <input id="case-assignee" className="field-input" value={assignee} onChange={(e) => setAssignee(e.target.value)} maxLength={60} placeholder="analyst" />
          </div>
          <div>
            <label htmlFor="case-creator" className="field-label">
              Created by
            </label>
            <input id="case-creator" className="field-input" value={createdBy} onChange={(e) => setCreatedBy(e.target.value)} maxLength={40} placeholder="analyst" />
          </div>
        </div>
        <div>
          <label htmlFor="case-alerts" className="field-label">
            Link alerts (comma or space separated)
          </label>
          <textarea
            id="case-alerts"
            className="field-textarea mono-id uppercase"
            rows={2}
            value={alertsText}
            onChange={(e) => setAlertsText(e.target.value)}
            placeholder="SX-0001, SX-0002"
          />
          <p className="field-hint mt-1">Unknown or duplicate IDs are rejected; leave empty to open the case first.</p>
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
            {saving ? <Spinner size={14} /> : <FolderPlus size={15} aria-hidden="true" />} Create case
          </button>
        </div>
      </form>
    </Overlay>
  );
}

function CaseMetaForm({
  caseRef,
  detail,
  onSaved,
}: {
  caseRef: string;
  detail: CaseDetail;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [status, setStatus] = useState(detail.status);
  const [priority, setPriority] = useState(detail.priority);
  const [assignee, setAssignee] = useState(detail.assignee);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);

  async function saveMeta(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiSend<CaseDetail>(`/api/cases/${encodeURIComponent(caseRef)}`, 'PATCH', {
        status,
        priority,
        assignee: assignee.trim(),
      });
      toast(`Case ${caseRef} updated.`);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Case could not be updated.');
    } finally {
      setSaving(false);
    }
  }

  async function closeCase() {
    if (status === 'closed') return;
    setClosing(true);
    try {
      await apiSend<CaseDetail>(`/api/cases/${encodeURIComponent(caseRef)}`, 'PATCH', {
        status: 'closed',
        priority,
        assignee: assignee.trim(),
      });
      toast(`Case ${caseRef} closed.`);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Case could not be closed.');
    } finally {
      setClosing(false);
    }
  }

  return (
    <>
        <form onSubmit={saveMeta} className="mt-4 grid grid-cols-1 gap-3 border-t border-[var(--line)] pt-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto] sm:items-end">
          <div>
            <label htmlFor="case-status" className="field-label">
              Status
            </label>
            <select id="case-status" className="field-select" value={status} onChange={(e) => setStatus(e.target.value)}>
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {STATUS_LABEL[value]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="case-prio" className="field-label">
              Priority
            </label>
            <select id="case-prio" className="field-select" value={priority} onChange={(e) => setPriority(e.target.value)}>
              {PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="case-assign" className="field-label">
              Assignee
            </label>
            <input id="case-assign" className="field-input" value={assignee} onChange={(e) => setAssignee(e.target.value)} maxLength={60} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={14} /> : null} Save
          </button>
        </form>
        {error ? (
          <p className="field-error mt-2" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => triggerDownload(`/api/briefs/${encodeURIComponent(detail.case_ref)}?format=md`, `sentinelx_${detail.case_ref}.md`)}>
            <Download size={14} aria-hidden="true" /> Case brief (Markdown)
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => triggerDownload(`/api/cases/${encodeURIComponent(detail.case_ref)}/export`, `sentinelx_${detail.case_ref}.md`)}>
            <Download size={14} aria-hidden="true" /> Full dossier export
          </button>
          {detail.status !== 'closed' ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void closeCase()} disabled={closing}>
              Close case
            </button>
          ) : null}
        </div>
    </>
  );
}

function CaseWorkspace({ caseRef, onChanged }: { caseRef: string; onChanged: () => void }) {
  const { toast } = useToast();
  const detailState = useApi<CaseDetail>(`/api/cases/${encodeURIComponent(caseRef)}`);
  const detail = detailState.data;

  const [note, setNote] = useState('');
  const [noteAuthor, setNoteAuthor] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  const [alertId, setAlertId] = useState('');
  const [alertError, setAlertError] = useState<string | null>(null);

  const [evidenceType, setEvidenceType] = useState('graph');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [evidenceDesc, setEvidenceDesc] = useState('');
  const [evidenceError, setEvidenceError] = useState<string | null>(null);

  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(() => {
    detailState.reload();
    onChanged();
  }, [detailState, onChanged]);

  if (detailState.loading && !detail) {
    return <SkeletonPanel rows={10} />;
  }
  if (detailState.error && !detail) {
    return <ErrorPanel message={detailState.error} onRetry={detailState.reload} title="Case could not be loaded" />;
  }
  if (!detail) return null;

  async function addNote(event: FormEvent) {
    event.preventDefault();
    if (!note.trim()) {
      setNoteError('Write a note before saving.');
      return;
    }
    setBusy('note');
    setNoteError(null);
    try {
      await apiSend(`/api/cases/${encodeURIComponent(caseRef)}/notes`, 'POST', {
        note: note.trim(),
        author: noteAuthor.trim() || null,
      });
      setNote('');
      toast('Note added.');
      reload();
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Note could not be added.');
    } finally {
      setBusy(null);
    }
  }

  async function addAlert(event: FormEvent) {
    event.preventDefault();
    const id = alertId.trim().toUpperCase();
    if (id.length < 3) {
      setAlertError('Enter an alert ID such as SX-0001.');
      return;
    }
    setBusy('alert');
    setAlertError(null);
    try {
      await apiSend(`/api/cases/${encodeURIComponent(caseRef)}/transactions`, 'POST', { transaction_id: id });
      setAlertId('');
      toast(`${id} linked to ${caseRef}.`);
      reload();
    } catch (err) {
      setAlertError(err instanceof Error ? err.message : 'Alert could not be linked.');
    } finally {
      setBusy(null);
    }
  }

  async function addEvidence(event: FormEvent) {
    event.preventDefault();
    if (!evidenceRef.trim()) {
      setEvidenceError('Provide a reference (alert ID, cycle ID, doc slug or external source).');
      return;
    }
    setBusy('evidence');
    setEvidenceError(null);
    try {
      await apiSend(`/api/cases/${encodeURIComponent(caseRef)}/evidence`, 'POST', {
        evidence_type: evidenceType,
        reference: evidenceRef.trim(),
        description: evidenceDesc.trim(),
      });
      setEvidenceRef('');
      setEvidenceDesc('');
      toast('Evidence added.');
      reload();
    } catch (err) {
      setEvidenceError(err instanceof Error ? err.message : 'Evidence could not be added.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <section className="panel p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow mb-1">{detail.case_ref}</p>
            <h2 className="t-h2 break-words">{detail.title}</h2>
            {detail.description ? <p className="t-sm mt-2 text-[var(--muted)]">{detail.description}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <span className={`badge ${STATUS_BADGE[detail.status] ?? 'badge-muted'}`}>{STATUS_LABEL[detail.status] ?? detail.status}</span>
            <span className={`badge ${PRIORITY_BADGE[detail.priority] ?? 'badge-muted'}`}>{detail.priority}</span>
          </div>
        </div>
        <p className="t-micro mt-2 text-[var(--muted)]">
          Created {formatTimestamp(detail.created_at)} · updated {formatTimestamp(detail.updated_at)}
          {detail.closed_at ? ` · closed ${formatTimestamp(detail.closed_at)}` : ''}
        </p>

        <CaseMetaForm
          key={`${detail.case_ref}:${detail.updated_at}`}
          caseRef={caseRef}
          detail={detail}
          onSaved={reload}
        />
      </section>

      <section className="panel p-4 sm:p-5" aria-label="Linked alerts">
        <SectionHeader
          title={`Linked alerts (${detail.transaction_count})`}
          description="Each linked alert carries its supplied score and the graph edge shared by its sender and receiver."
        />
        <form onSubmit={addAlert} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="case-alert" className="field-label">
              Link an alert
            </label>
            <input id="case-alert" className="field-input mono-id uppercase" value={alertId} onChange={(e) => setAlertId(e.target.value.toUpperCase())} placeholder="SX-0001" maxLength={20} />
          </div>
          <button type="submit" className="btn btn-secondary" disabled={busy === 'alert'}>
            {busy === 'alert' ? <Spinner size={14} /> : <ClipboardPlus size={15} aria-hidden="true" />} Link alert
          </button>
        </form>
        {alertError ? (
          <p className="field-error mt-2" role="alert">
            {alertError}
          </p>
        ) : null}
        {detail.transactions.length ? (
          <div className="table-wrap mt-4">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Alert</th>
                  <th>Flow</th>
                  <th className="num">Amount</th>
                  <th className="num">Risk</th>
                  <th>Shared edge</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {detail.transactions.map((alert) => (
                  <tr key={alert.id}>
                    <td>
                      <Link className="link-accent mono-id" href={`/detect/?q=${encodeURIComponent(alert.id)}`}>
                        {alert.id}
                      </Link>
                    </td>
                    <td className="mono-id t-micro">
                      {alert.sender_account} → {alert.receiver_account}
                    </td>
                    <td className="num">{formatCurrency(alert.amount_paid)}</td>
                    <td className="num">
                      <span className={`badge ${riskBadgeClass(alert.risk_category)}`}>{alert.risk_score.toFixed(2)}</span>
                    </td>
                    <td className="t-micro">
                      {alert.graph_edge
                        ? `${alert.graph_edge.tx_count} tx · ${formatCurrency(alert.graph_edge.total_amt)}${alert.graph_edge.on_cycle ? ' · on cycle' : ''}`
                        : '—'}
                    </td>
                    <td className="tabular">{formatTimestamp(alert.added_at, { short: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="t-sm mt-3 text-[var(--muted)]">No alerts linked yet. Add one above, or from any alert dossier.</p>
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="panel p-4 sm:p-5" aria-label="Case notes">
          <SectionHeader title={`Notes (${detail.note_count})`} description="Chronological investigation log for this case." />
          <form onSubmit={addNote} className="space-y-2">
            <label htmlFor="case-note" className="sr-only">
              Add a note
            </label>
            <textarea id="case-note" className="field-textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you verify? What is the next step?" maxLength={2000} />
            <div className="flex gap-2">
              <label htmlFor="case-note-author" className="sr-only">
                Author
              </label>
              <input id="case-note-author" className="field-input w-40" value={noteAuthor} onChange={(e) => setNoteAuthor(e.target.value)} placeholder="analyst" maxLength={40} />
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy === 'note'}>
                {busy === 'note' ? <Spinner size={14} /> : <MessageSquarePlus size={14} aria-hidden="true" />} Add note
              </button>
            </div>
          </form>
          {noteError ? (
            <p className="field-error mt-2" role="alert">
              {noteError}
            </p>
          ) : null}
          {detail.notes.length ? (
            <ol className="mt-4 space-y-2.5">
              {detail.notes.map((item) => (
                <li key={item.id} className="panel-inset p-3">
                  <p className="t-sm text-[var(--text)]">{item.note}</p>
                  <p className="t-micro mt-1.5 text-[var(--muted)]">
                    {item.author || 'anonymous'} · {formatTimestamp(item.created_at)}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="t-sm mt-3 text-[var(--muted)]">No notes yet.</p>
          )}
        </section>

        <section className="panel p-4 sm:p-5" aria-label="Case evidence">
          <SectionHeader title={`Evidence (${detail.evidence_count})`} description="References to alerts, cycles, model metrics, policies or external sources." />
          <form onSubmit={addEvidence} className="space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[130px_minmax(0,1fr)]">
              <div>
                <label htmlFor="ev-type" className="sr-only">
                  Evidence type
                </label>
                <select id="ev-type" className="field-select" value={evidenceType} onChange={(e) => setEvidenceType(e.target.value)}>
                  {EVIDENCE_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ev-ref" className="sr-only">
                  Reference
                </label>
                <input id="ev-ref" className="field-input" value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)} placeholder="CYC-01 or SX-0001" maxLength={160} />
              </div>
            </div>
            <label htmlFor="ev-desc" className="sr-only">
              Description
            </label>
            <input id="ev-desc" className="field-input" value={evidenceDesc} onChange={(e) => setEvidenceDesc(e.target.value)} placeholder="Why this evidence matters" maxLength={1000} />
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy === 'evidence'}>
              {busy === 'evidence' ? <Spinner size={14} /> : <FilePlus2 size={14} aria-hidden="true" />} Add evidence
            </button>
          </form>
          {evidenceError ? (
            <p className="field-error mt-2" role="alert">
              {evidenceError}
            </p>
          ) : null}
          {detail.evidence.length ? (
            <ul className="mt-4 space-y-2">
              {detail.evidence.map((item) => (
                <li key={item.id} className="panel-inset flex flex-wrap items-start justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <span className="badge badge-blue mr-2">{item.evidence_type}</span>
                    <span className="mono-id t-sm text-[var(--accent)]">{item.reference}</span>
                    {item.description ? <p className="t-sm mt-1 text-[var(--muted)]">{item.description}</p> : null}
                  </div>
                  <span className="t-micro text-[var(--muted)]">{formatTimestamp(item.created_at, { short: true })}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="t-sm mt-3 text-[var(--muted)]">No evidence recorded yet.</p>
          )}
        </section>
      </div>

      {detail.feedback.length ? (
        <section className="panel p-4 sm:p-5" aria-label="Decisions on linked alerts">
          <SectionHeader title="Analyst decisions on linked alerts" description="Latest feedback recorded for the alerts in this case." />
          <div className="table-wrap">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Alert</th>
                  <th>Decision</th>
                  <th>Reviewer</th>
                  <th>Notes</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {detail.feedback.map((item) => (
                  <tr key={item.transaction_id}>
                    <td className="mono-id">{item.transaction_id}</td>
                    <td>{item.decision}</td>
                    <td>{item.reviewer_id || 'anonymous'}</td>
                    <td className="max-w-[22rem] truncate" title={item.notes}>
                      {item.notes || '—'}
                    </td>
                    <td className="tabular">{formatTimestamp(item.updated_at, { short: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="panel p-4 sm:p-5" aria-label="Case audit trail">
        <SectionHeader title="Audit trail" description="Append-only record of changes to this case." action={<History size={17} className="text-[var(--faint)]" aria-hidden="true" />} />
        {detail.audit.length ? (
          <div className="table-wrap">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {detail.audit.map((entry) => (
                  <tr key={entry.id}>
                    <td className="tabular">{formatTimestamp(entry.created_at, { short: true })}</td>
                    <td className="mono-id">{entry.actor}</td>
                    <td>{entry.action}</td>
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
          <p className="t-sm text-[var(--muted)]">No audit entries yet.</p>
        )}
      </section>
    </div>
  );
}

export default function CasesClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const spKey = searchParams.toString();
  const caseParam = searchParams.get('case');
  const alertParam = searchParams.get('alert');
  const newParam = searchParams.get('new');

  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(newParam === '1');
  const limit = 12;

  const setCaseParam = useCallback(
    (ref: string | null, opts?: { keepAlert?: boolean; clearNew?: boolean }) => {
      const next = new URLSearchParams(spKey);
      if (opts?.clearNew) next.delete('new');
      if (!opts?.keepAlert) next.delete('alert');
      if (ref) next.set('case', ref);
      else next.delete('case');
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, spKey]
  );

  const overview = useApi<CaseListResponse>('/api/cases?limit=1&offset=0');
  const listPath = `/api/cases${buildQuery({
    status: status === 'all' ? null : status,
    q: appliedQuery || null,
    limit,
    offset,
  })}`;
  const list = useApi<CaseListResponse>(listPath);

  const reload = useCallback(() => {
    list.reload();
    overview.reload();
  }, [list, overview]);

  const counts = list.data?.status_counts ?? overview.data?.status_counts ?? {};
  const totalAll = list.data?.total_cases ?? overview.data?.total_cases ?? 0;

  function openNew() {
    setCreating(true);
  }

  function handleCreated(ref: string) {
    setCaseParam(ref, { clearNew: true });
    reload();
  }

  function closeCreate() {
    setCreating(false);
    if (newParam === '1') setCaseParam(caseParam, { keepAlert: true, clearNew: true });
  }

  const items = useMemo(() => list.data?.items ?? [], [list.data]);
  const total = list.data?.total ?? 0;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="page-wrap">
      <PageIntro
        eyebrow="Module 06 · Cases"
        title="Keep investigations organised and defensible"
        description="Group alerts into cases, attach notes and evidence, track status and priority, and export a dossier that cites only verified artifact fields."
        actions={
          <button type="button" className="btn btn-primary" onClick={openNew}>
            <FolderPlus size={15} aria-hidden="true" /> New case
          </button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total cases" value={formatNumber(totalAll)} sub="Stored in the local case ledger" icon={<FolderKanban size={17} aria-hidden="true" />} />
        <KpiCard label="Open" value={formatNumber(counts.open ?? 0)} sub="Awaiting first review" />
        <KpiCard label="In review" value={formatNumber(counts.in_review ?? 0)} sub="Actively investigated" tone={(counts.in_review ?? 0) > 0 ? 'warn' : 'accent'} />
        <KpiCard label="Escalated / closed" value={`${formatNumber(counts.escalated ?? 0)} / ${formatNumber(counts.closed ?? 0)}`} sub="Raised further or resolved" />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.5fr)] lg:items-start">
        <section className="panel p-4 sm:p-5" aria-label="Case list">
          <SectionHeader
            title="Case register"
            description={list.data ? `${formatNumber(total)} case${total === 1 ? '' : 's'} match this view` : 'Loading cases…'}
            action={
              <button type="button" className="btn btn-ghost btn-sm" onClick={reload}>
                Refresh
              </button>
            }
          />
          <Tabs
            ariaLabel="Filter cases by status"
            active={status}
            onChange={(id) => {
              setStatus(id);
              setOffset(0);
            }}
            tabs={[
              { id: 'all', label: `All (${totalAll})` },
              { id: 'open', label: `Open (${counts.open ?? 0})` },
              { id: 'in_review', label: `In review (${counts.in_review ?? 0})` },
              { id: 'escalated', label: `Escalated (${counts.escalated ?? 0})` },
              { id: 'closed', label: `Closed (${counts.closed ?? 0})` },
            ]}
          />
          <form
            className="mt-3 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedQuery(query.trim());
              setOffset(0);
            }}
          >
            <label htmlFor="case-search" className="sr-only">
              Search cases
            </label>
            <input id="case-search" className="field-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search reference, title, notes" maxLength={120} />
            <button type="submit" className="btn btn-secondary btn-sm">
              Search
            </button>
          </form>

          <div className="mt-4 space-y-2">
            {list.loading && !list.data ? (
              <SkeletonPanel rows={6} />
            ) : list.error && !list.data ? (
              <ErrorPanel message={list.error} onRetry={list.reload} title="Cases could not be loaded" />
            ) : items.length ? (
              items.map((item) => {
                const active = item.case_ref === caseParam;
                return (
                  <button
                    key={item.case_ref}
                    type="button"
                    onClick={() => setCaseParam(item.case_ref)}
                    className={`w-full rounded-[var(--radius-md)] border p-3 text-left transition-colors ${
                      active ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--line)] hover:border-[var(--line-strong)]'
                    }`}
                    aria-current={active ? 'true' : undefined}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mono-id t-micro text-[var(--accent)]">{item.case_ref}</span>
                      <span className={`badge ${STATUS_BADGE[item.status] ?? 'badge-muted'}`}>{STATUS_LABEL[item.status] ?? item.status}</span>
                      <span className={`badge ${PRIORITY_BADGE[item.priority] ?? 'badge-muted'}`}>{item.priority}</span>
                    </div>
                    <p className="t-sm mt-1.5 font-medium text-[var(--text)]">{item.title}</p>
                    <p className="t-micro mt-1 text-[var(--muted)]">
                      {item.transaction_count ?? 0} alerts · {item.assignee || 'unassigned'} · updated {formatTimestamp(item.updated_at, { short: true })}
                    </p>
                  </button>
                );
              })
            ) : (
              <EmptyState
                icon={<FolderKanban size={20} aria-hidden="true" />}
                title={appliedQuery || status !== 'all' ? 'No cases match these filters' : 'No cases yet'}
                description={
                  appliedQuery || status !== 'all'
                    ? 'Try another status or clear the search.'
                    : 'Create a case to group related alerts, or open one directly from an alert dossier.'
                }
                action={
                  <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
                    <FolderPlus size={14} aria-hidden="true" /> New case
                  </button>
                }
              />
            )}
          </div>
          {total > limit ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="t-micro text-[var(--muted)]">
                Page {page} of {pages}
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
          ) : null}
        </section>

        <div>
          {caseParam ? (
            <CaseWorkspace caseRef={caseParam} onChanged={reload} />
          ) : (
            <section className="panel p-5">
              <EmptyState
                icon={<ScaleIcon size={22} aria-hidden="true" />}
                title="Select a case to open its workspace"
                description="Choose a case from the register, or create a new one. Inside a case you can link alerts, add notes and evidence, and export a dossier."
                action={
                  <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
                    <FolderPlus size={14} aria-hidden="true" /> New case
                  </button>
                }
              />
              <div className="mt-5">
                <InfoNote tone="info" title="How cases fit the workflow">
                  Detection triages alerts, Connect explains structure, and Feedback records decisions. Cases tie those artefacts together into a
                  shareable, tamper-evident trail for escalation.
                </InfoNote>
              </div>
              <Link href="/detect/" className="btn btn-ghost btn-sm mt-4">
                Browse alerts to start from <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </section>
          )}
        </div>
      </div>

      {creating ? (
        <CreateCaseForm
          key={alertParam ?? ''}
          initialAlert={alertParam ? alertParam.toUpperCase() : ''}
          onClose={closeCreate}
          onCreated={handleCreated}
        />
      ) : null}

      <span className="sr-only" aria-live="polite">
        {caseParam ? `Viewing case ${caseParam}` : ''}
      </span>
    </div>
  );
}
