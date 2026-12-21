'use client';

import { FormEvent, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  BookmarkPlus,
  Clock,
  Gauge,
  GitCompareArrows,
  History,
  ShieldAlert,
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
import { DriftPsiChart } from '@/components/charts';
import { useToast } from '@/components/Toast';
import { apiFetch, apiSend, buildQuery } from '@/lib/api';
import { formatCurrency, formatNumber, formatPercent, formatTimestamp, severityBadgeClass } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type {
  MonitorComparison,
  MonitorResponse,
  MonitorWindow,
  SnapshotDetail,
  SnapshotSummary,
} from '@/lib/types';

const STATUS_COPY: Record<string, { label: string; badge: string; note: string }> = {
  action_required: {
    label: 'Action required',
    badge: 'badge-high',
    note: 'At least one high-severity monitoring alert is open. Review the triggers before trusting the latest window.',
  },
  review: {
    label: 'Review',
    badge: 'badge-medium',
    note: 'Medium-severity signals were raised. Confirm whether the movement is explained by alert mix or a real shift.',
  },
  stable: {
    label: 'Stable',
    badge: 'badge-low',
    note: 'No material shift was detected between the baseline and the current window on observable fields.',
  },
};

export function MonitorLoading() {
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

function WindowCard({ window }: { window: MonitorWindow }) {
  const stats = window.stats;
  const perf = stats.performance_at_threshold;
  return (
    <article className="panel-flat p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="t-sm font-medium text-[var(--text)]">{window.label}</p>
          <p className="t-micro mt-0.5 text-[var(--muted)]">
            {window.start ? formatTimestamp(window.start, { short: true }) : '—'} → {window.end ? formatTimestamp(window.end, { short: true }) : '—'}
          </p>
        </div>
        <span className="badge badge-muted">{formatNumber(stats.n)} alerts</span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <dt className="t-micro text-[var(--muted)]">Observed label rate</dt>
          <dd className="tabular t-sm text-[var(--text)]">{stats.label_rate !== null ? formatPercent(stats.label_rate, { digits: 1 }) : '—'}</dd>
        </div>
        <div>
          <dt className="t-micro text-[var(--muted)]">Avg amount paid</dt>
          <dd className="tabular t-sm text-[var(--text)]">{stats.average_amount_paid !== null ? formatCurrency(stats.average_amount_paid) : '—'}</dd>
        </div>
        <div>
          <dt className="t-micro text-[var(--muted)]">Avg risk score</dt>
          <dd className="tabular t-sm text-[var(--text)]">{stats.avg_risk !== null ? stats.avg_risk.toFixed(2) : '—'}</dd>
        </div>
        <div>
          <dt className="t-micro text-[var(--muted)]">Unique accounts</dt>
          <dd className="tabular t-sm text-[var(--text)]">{formatNumber(stats.unique_accounts)}</dd>
        </div>
        <div>
          <dt className="t-micro text-[var(--muted)]">Precision @ {perf.threshold}</dt>
          <dd className="tabular t-sm text-[var(--text)]">{perf.precision !== null ? formatPercent(perf.precision, { digits: 1 }) : '—'}</dd>
        </div>
        <div>
          <dt className="t-micro text-[var(--muted)]">Recall @ {perf.threshold}</dt>
          <dd className="tabular t-sm text-[var(--text)]">{perf.recall !== null ? formatPercent(perf.recall, { digits: 1 }) : '—'}</dd>
        </div>
      </dl>
      <p className="t-micro mt-3 text-[var(--muted)]">{stats.direction_note}</p>
    </article>
  );
}

function AlertRow({ alert }: { alert: MonitorComparison['alerts'][number] }) {
  return (
    <li className="panel-inset p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`badge ${severityBadgeClass(alert.severity)}`}>{alert.severity}</span>
        <span className="t-sm font-medium text-[var(--text)]">{alert.title}</span>
        <span className="t-micro ml-auto text-[var(--muted)]">{alert.window_pair}</span>
      </div>
      <p className="t-sm mt-2 text-[var(--muted)]">{alert.detail}</p>
      <p className="t-sm mt-1.5 text-[var(--text)]">
        <span className="t-micro mr-1.5 uppercase tracking-wide text-[var(--faint)]">Next step</span>
        {alert.recommended_action}
      </p>
    </li>
  );
}

function ComparisonBlock({ comparison }: { comparison: MonitorComparison }) {
  const m = comparison.metrics;
  return (
    <section className="panel p-4 sm:p-5">
      <SectionHeader
        title={`${comparison.baseline} → ${comparison.current}`}
        description="Movement between baseline and comparison window on observable alert fields."
        action={
          <span className={`badge ${comparison.alerts.some((a) => a.severity === 'high') ? 'badge-high' : comparison.alerts.length ? 'badge-medium' : 'badge-low'}`}>
            {comparison.alerts.length} signal{comparison.alerts.length === 1 ? '' : 's'}
          </span>
        }
      />
      <div className="table-wrap">
        <table className="data-table compact">
          <thead>
            <tr>
              <th>Metric</th>
              <th className="num">Baseline</th>
              <th className="num">Comparison</th>
              <th className="num">Change</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Alert count</td>
              <td className="num">{formatNumber(m.alert_count.baseline)}</td>
              <td className="num">{formatNumber(m.alert_count.current)}</td>
              <td className="num">{m.alert_count.delta > 0 ? '+' : ''}{formatNumber(m.alert_count.delta)}</td>
            </tr>
            <tr>
              <td>Average amount paid</td>
              <td className="num">{m.average_amount_paid.baseline !== null ? formatCurrency(m.average_amount_paid.baseline) : '—'}</td>
              <td className="num">{m.average_amount_paid.current !== null ? formatCurrency(m.average_amount_paid.current) : '—'}</td>
              <td className="num">
                {m.average_amount_paid.delta_pct !== null ? `${m.average_amount_paid.delta_pct > 0 ? '+' : ''}${m.average_amount_paid.delta_pct.toFixed(1)}%` : '—'}
              </td>
            </tr>
            <tr>
              <td>Observed label rate</td>
              <td className="num">{m.label_rate.baseline !== null ? formatPercent(m.label_rate.baseline, { digits: 1 }) : '—'}</td>
              <td className="num">{m.label_rate.current !== null ? formatPercent(m.label_rate.current, { digits: 1 }) : '—'}</td>
              <td className="num">
                {m.label_rate.delta_pp !== null ? `${m.label_rate.delta_pp > 0 ? '+' : ''}${m.label_rate.delta_pp.toFixed(1)} pp` : '—'}
              </td>
            </tr>
            <tr>
              <td>Precision @ {m.precision_at_threshold.threshold}</td>
              <td className="num">{m.precision_at_threshold.baseline !== null ? formatPercent(m.precision_at_threshold.baseline, { digits: 1 }) : '—'}</td>
              <td className="num">{m.precision_at_threshold.current !== null ? formatPercent(m.precision_at_threshold.current, { digits: 1 }) : '—'}</td>
              <td className="num">—</td>
            </tr>
            <tr>
              <td>Cohort PR AUC</td>
              <td className="num">{m.cohort_pr_auc.baseline !== null ? m.cohort_pr_auc.baseline.toFixed(3) : '—'}</td>
              <td className="num">{m.cohort_pr_auc.current !== null ? m.cohort_pr_auc.current.toFixed(3) : '—'}</td>
              <td className="num">{m.cohort_pr_auc.delta !== null ? `${m.cohort_pr_auc.delta > 0 ? '+' : ''}${m.cohort_pr_auc.delta.toFixed(3)}` : '—'}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {comparison.drift_available ? (
        <div className="mt-5">
          <p className="field-label">Observable field drift (PSI)</p>
          <DriftPsiChart numeric={comparison.numeric_drift} categorical={comparison.categorical_drift} height={240} />
        </div>
      ) : (
        <p className="t-sm mt-4 text-[var(--muted)]">{comparison.drift_reason ?? 'Drift was not computed for this comparison.'}</p>
      )}

      {comparison.alerts.length ? (
        <ul className="mt-5 space-y-2.5">
          {comparison.alerts.map((alert, index) => (
            <AlertRow key={`${alert.code}-${index}`} alert={alert} />
          ))}
        </ul>
      ) : (
        <p className="t-sm mt-5 text-[var(--muted)]">No monitoring thresholds were crossed for this pair.</p>
      )}
    </section>
  );
}

function SnapshotPanel({ onSaved }: { onSaved: () => void }) {
  const { toast } = useToast();
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [actor, setActor] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const history = useApi<{ items: SnapshotSummary[]; total: number }>('/api/monitor/history?limit=20');
  const [detail, setDetail] = useState<SnapshotDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (label.trim().length < 2) {
      setSaveError('Give the snapshot a short label (at least 2 characters).');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const created = await apiSend<SnapshotSummary>('/api/monitor/history', 'POST', {
        label: label.trim(),
        note: note.trim() || null,
        actor: actor.trim() || null,
        preset: 'thirds',
      });
      toast(`Snapshot “${created.label}” saved.`);
      setLabel('');
      setNote('');
      history.reload();
      onSaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Snapshot could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function openSnapshot(id: number) {
    setDetailLoading(true);
    try {
      const result = await apiFetch<SnapshotDetail>(`/api/monitor/history/${id}`);
      setDetail(result);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Snapshot could not be loaded.', 'error');
    } finally {
      setDetailLoading(false);
    }
  }

  return (
    <section className="panel p-4 sm:p-5" aria-label="Saved snapshots">
      <SectionHeader
        eyebrow="Audit trail"
        title="Saved monitoring snapshots"
        description="Persist a dated copy of this third-split comparison so later reviews can see what the monitoring layer reported and when."
      />
      <form onSubmit={save} className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.7fr)_auto] md:items-end">
        <div>
          <label htmlFor="snap-label" className="field-label">
            Snapshot label
          </label>
          <input id="snap-label" className="field-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Weekly review · Dec 21" maxLength={120} />
        </div>
        <div>
          <label htmlFor="snap-note" className="field-label">
            Note (optional)
          </label>
          <input id="snap-note" className="field-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed and why it matters" maxLength={1000} />
        </div>
        <div>
          <label htmlFor="snap-actor" className="field-label">
            Reviewer
          </label>
          <input id="snap-actor" className="field-input" value={actor} onChange={(e) => setActor(e.target.value)} placeholder="analyst name" maxLength={40} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? <Spinner size={14} /> : <BookmarkPlus size={15} aria-hidden="true" />} Save snapshot
        </button>
      </form>
      {saveError ? (
        <p className="field-error mt-2" role="alert">
          {saveError}
        </p>
      ) : null}

      <div className="mt-5">
        {history.loading && !history.data ? (
          <SkeletonPanel rows={4} />
        ) : history.error && !history.data ? (
          <ErrorPanel message={history.error} onRetry={history.reload} title="Snapshot history could not be loaded" />
        ) : history.data && history.data.items.length ? (
          <div className="table-wrap">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Saved</th>
                  <th>Label</th>
                  <th>Preset</th>
                  <th className="num">Alerts</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {history.data.items.map((item) => (
                  <tr key={item.id}>
                    <td className="tabular">{formatTimestamp(item.created_at, { short: true })}</td>
                    <td>
                      <span className="text-[var(--text)]">{item.label}</span>
                      {item.note ? <p className="t-micro mt-0.5 text-[var(--muted)]">{item.note}</p> : null}
                    </td>
                    <td>{item.preset_label}</td>
                    <td className="num">{formatNumber(item.alert_count)}</td>
                    <td>
                      <span className={`badge ${STATUS_COPY[item.status]?.badge ?? 'badge-muted'}`}>{STATUS_COPY[item.status]?.label ?? item.status}</span>
                    </td>
                    <td className="num">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openSnapshot(item.id)} disabled={detailLoading}>
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<History size={20} aria-hidden="true" />}
            title="No snapshots saved yet"
            description="Save a snapshot above to keep a dated record of the current monitoring result."
          />
        )}
      </div>

      <Overlay
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail ? detail.label : 'Snapshot'}
        subtitle={detail ? `Saved ${formatTimestamp(detail.created_at)} · ${detail.result.preset_label}` : undefined}
        variant="modal"
        width={760}
      >
        {detail ? (
          <div className="space-y-4">
            {detail.note ? <p className="t-sm text-[var(--muted)]">{detail.note}</p> : null}
            <KpiCard
              label="Status at save time"
              value={STATUS_COPY[detail.result.status]?.label ?? detail.result.status}
              sub={`${detail.result.alert_count} alerts · ${detail.result.windows.length} windows · threshold ${detail.result.threshold}`}
            />
            <div className="grid gap-3 sm:grid-cols-3">
              {detail.result.windows.map((window) => (
                <WindowCard key={window.index} window={window} />
              ))}
            </div>
            <ul className="space-y-2.5">
              {detail.result.alerts.map((alert, index) => (
                <AlertRow key={`${alert.code}-${index}`} alert={alert} />
              ))}
            </ul>
          </div>
        ) : null}
      </Overlay>
    </section>
  );
}

export default function MonitorClient() {
  const [preset, setPreset] = useState('thirds');
  const [threshold, setThreshold] = useState(99);
  const [w1Start, setW1Start] = useState('');
  const [w1End, setW1End] = useState('');
  const [w2Start, setW2Start] = useState('');
  const [w2End, setW2End] = useState('');
  const [applied, setApplied] = useState({ threshold: 99, preset: 'thirds', w1Start: '', w1End: '', w2Start: '', w2End: '' });
  const [refreshKey, setRefreshKey] = useState(0);

  const query = useMemo(
    () =>
      buildQuery({
        preset: applied.preset,
        threshold: applied.threshold,
        w1_start: applied.preset === 'custom' ? applied.w1Start : null,
        w1_end: applied.preset === 'custom' ? applied.w1End : null,
        w2_start: applied.preset === 'custom' ? applied.w2Start : null,
        w2_end: applied.preset === 'custom' ? applied.w2End : null,
      }),
    [applied]
  );
  const state = useApi<MonitorResponse>(`/api/monitor/compare${query}`);
  const data = state.data;

  function apply(event?: FormEvent) {
    event?.preventDefault();
    setApplied({ threshold, preset, w1Start, w1End, w2Start, w2End });
    setRefreshKey((k) => k + 1);
  }

  const status = data ? STATUS_COPY[data.status] ?? { label: data.status, badge: 'badge-muted', note: '' } : null;

  return (
    <div className="page-wrap">
      <PageIntro
        eyebrow="Module 04 · Monitor"
        title="Watch the alert stream for change"
        description="Split the supplied 2,000-alert cohort into time windows, compare each against the baseline on observable fields, and keep a dated record of what moved."
        actions={
          <Link href="/docs/?doc=limitations" className="btn btn-secondary">
            <AlertTriangle size={15} aria-hidden="true" /> Read limits
          </Link>
        }
      />

      <form onSubmit={apply} className="panel p-4 sm:p-5" aria-label="Monitoring controls">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="field-label">Window preset</p>
            <Tabs
              ariaLabel="Window preset"
              active={preset}
              onChange={setPreset}
              tabs={[
                { id: 'thirds', label: 'Chronological thirds' },
                { id: 'calendar', label: 'Calendar days' },
                { id: 'custom', label: 'Custom windows' },
              ]}
            />
            <p className="field-hint mt-2">
              {preset === 'thirds'
                ? 'Three equal-count windows sorted by alert timestamp. Baseline is the first third.'
                : preset === 'calendar'
                  ? 'Groups alerts by calendar day in UTC. Baseline is the earliest day.'
                  : 'Provide two explicit start/end ranges (YYYY-MM-DD or ISO-8601).'}
            </p>
          </div>
          <div className="w-full lg:w-64">
            <label htmlFor="monitor-threshold" className="field-label">
              Alert threshold: <span className="tabular text-[var(--text)]">{threshold.toFixed(1)}</span>
            </label>
            <input
              id="monitor-threshold"
              type="range"
              min={95}
              max={100}
              step={0.5}
              value={threshold}
              onChange={(event) => setThreshold(Number(event.target.value))}
              className="w-full accent-[var(--accent)]"
            />
          </div>
        </div>
        {preset === 'custom' ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="w1s" className="field-label">
                Window 1 start
              </label>
              <input id="w1s" className="field-input" value={w1Start} onChange={(e) => setW1Start(e.target.value)} placeholder="2022-09-09" />
            </div>
            <div>
              <label htmlFor="w1e" className="field-label">
                Window 1 end
              </label>
              <input id="w1e" className="field-input" value={w1End} onChange={(e) => setW1End(e.target.value)} placeholder="2022-09-12" />
            </div>
            <div>
              <label htmlFor="w2s" className="field-label">
                Window 2 start
              </label>
              <input id="w2s" className="field-input" value={w2Start} onChange={(e) => setW2Start(e.target.value)} placeholder="2022-09-13" />
            </div>
            <div>
              <label htmlFor="w2e" className="field-label">
                Window 2 end
              </label>
              <input id="w2e" className="field-input" value={w2End} onChange={(e) => setW2End(e.target.value)} placeholder="2022-09-16" />
            </div>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary">
            <Activity size={15} aria-hidden="true" /> Run comparison
          </button>
          <span className="t-micro text-[var(--muted)]">
            {data ? `Generated ${formatTimestamp(data.generated_at)} · baseline: ${data.baseline_label}` : 'Computing window statistics…'}
          </span>
        </div>
      </form>

      {state.loading && !data ? (
        <div className="mt-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((item) => (
              <Skeleton key={item} className="h-28 w-full" />
            ))}
          </div>
          <SkeletonPanel rows={8} />
        </div>
      ) : state.error && !data ? (
        <div className="mt-5">
          <ErrorPanel message={state.error} onRetry={state.reload} title="Monitoring comparison failed" />
        </div>
      ) : data ? (
        <div className="mt-5 space-y-5" key={refreshKey}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Monitoring status"
              value={status?.label ?? data.status}
              sub={status?.note}
              tone={data.status === 'action_required' ? 'danger' : data.status === 'review' ? 'warn' : 'accent'}
              icon={<Gauge size={17} aria-hidden="true" />}
            />
            <KpiCard
              label="Signals raised"
              value={formatNumber(data.alert_count)}
              sub={`${formatNumber(data.high_alert_count)} high severity across ${data.comparisons.length} comparisons`}
              icon={<ShieldAlert size={17} aria-hidden="true" />}
            />
            <KpiCard
              label="Windows"
              value={formatNumber(data.windows.length)}
              sub={data.preset_label}
              icon={<Clock size={17} aria-hidden="true" />}
            />
            <KpiCard
              label="Alert threshold"
              value={data.threshold.toFixed(1)}
              sub="Used for per-window precision and recall"
              icon={<GitCompareArrows size={17} aria-hidden="true" />}
            />
          </div>

          {data.overlap_warnings.length ? (
            <InfoNote tone="warn" title="Interpretation caveat">
              <ul className="list-disc space-y-1 pl-4">
                {data.overlap_warnings.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </InfoNote>
          ) : null}

          <section aria-label="Window statistics">
            <SectionHeader title="Window statistics" description="Each window is described on its own before any comparison." />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.windows.map((window) => (
                <WindowCard key={window.index} window={window} />
              ))}
            </div>
          </section>

          {data.comparisons.map((comparison) => (
            <ComparisonBlock key={`${comparison.baseline}-${comparison.current}`} comparison={comparison} />
          ))}

          <SnapshotPanel onSaved={() => setRefreshKey((k) => k + 1)} />

          <InfoNote tone="info" title="Scope of this monitor">
            <ul className="list-disc space-y-1 pl-4">
              {data.limitations.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </InfoNote>
        </div>
      ) : (
        <div className="mt-5">
          <EmptyState icon={<Activity size={20} aria-hidden="true" />} title="No monitoring result" description="Run the comparison to compute window statistics and drift." />
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {data ? `Monitoring status ${data.status} with ${data.alert_count} signals.` : ''}
      </span>
    </div>
  );
}
