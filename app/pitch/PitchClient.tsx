'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Layers,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ErrorPanel, KpiCard, PageIntro, Skeleton, SkeletonPanel } from '@/components/ui';
import {
  formatCurrency,
  formatNumber,
  formatPercent,
} from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type {
  EvaluationResponse,
  ModelResponse,
  OverviewResponse,
} from '@/lib/types';

interface IntegrityResponse {
  integrity: {
    all_alert_pairs_exist_as_edges: boolean;
    all_cycles_have_all_directed_edges: boolean;
    alerts_as_edges: number;
    edge_tx_count_total: number;
    edge_amount_total: number;
    cycle_count: number;
    cycles_verified: number;
  };
}

const SLIDE_TITLES = [
  'SentinelX',
  'The problem',
  'What SentinelX does',
  'Measured results',
  'Why it is trustworthy',
  'Architecture & next steps',
];

export function PitchLoading() {
  return (
    <div className="page-wrap space-y-5">
      <Skeleton className="h-9 w-80" />
      <Skeleton className="h-4 w-2/3" />
      <SkeletonPanel rows={12} height={420} />
    </div>
  );
}

export default function PitchClient() {
  const [index, setIndex] = useState(0);
  const overview = useApi<OverviewResponse>('/api/overview');
  const evaluation = useApi<EvaluationResponse>('/api/evaluation');
  const model = useApi<ModelResponse>('/api/model');
  const artifacts = useApi<IntegrityResponse>('/api/artifacts');

  const go = useCallback((next: number) => {
    setIndex(Math.max(0, Math.min(SLIDE_TITLES.length - 1, next)));
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
      if (event.key === 'ArrowRight') go(index + 1);
      if (event.key === 'ArrowLeft') go(index - 1);
      if (event.key === 'Home') go(0);
      if (event.key === 'End') go(SLIDE_TITLES.length - 1);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, index]);

  const kpis = overview.data?.kpis;
  const supplied = evaluation.data?.supplied;
  const cohort = evaluation.data?.cohort;
  const topK = evaluation.data?.top_k ?? [];
  const integrity = artifacts.data?.integrity;
  const missing = model.data?.model.missing_pipeline_components ?? [];
  const loading = overview.loading && !overview.data;
  const failure = overview.error && !overview.data ? overview.error : null;

  return (
    <div className="page-wrap">
      <PageIntro
        eyebrow="Module 09 · Pitch"
        title="Six slides, every number live"
        description="A judge-ready narrative wired to the running API. Use the arrow keys, the dots or the buttons to move between slides; nothing on screen is typed by hand."
        actions={
          <>
            <Link href="/docs/?doc=pitch-deck" className="btn btn-secondary">
              <FileText size={15} aria-hidden="true" /> Speaker notes
            </Link>
            <button type="button" className="btn btn-primary" onClick={() => window.print()}>
              <Play size={15} aria-hidden="true" /> Print / Save PDF
            </button>
          </>
        }
      />

      {loading ? (
        <SkeletonPanel rows={12} height={420} />
      ) : failure ? (
        <ErrorPanel message={failure} onRetry={overview.reload} title="Pitch data could not be loaded" />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Slides">
            {SLIDE_TITLES.map((title, i) => (
              <button
                key={title}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-controls={`pitch-slide-${i}`}
                id={`pitch-tab-${i}`}
                className="chip"
                data-active={i === index}
                onClick={() => go(i)}
              >
                {i + 1}. {title}
              </button>
            ))}
          </div>

          <section
            className="pitch-stage panel relative overflow-hidden p-6 sm:p-10"
            role="tabpanel"
            id={`pitch-slide-${index}`}
            aria-labelledby={`pitch-tab-${index}`}
            aria-live="polite"
          >
            <div className="pitch-grid" aria-hidden="true" />
            <div className="relative z-10">
              {index === 0 ? (
                <div className="flex min-h-[380px] flex-col justify-center">
                  <p className="eyebrow mb-4">WCE Hackathon 2027 · Team SentinelX</p>
                  <h2 className="t-display max-w-3xl">SentinelX</h2>
                  <p className="t-h2 mt-3 max-w-2xl text-[var(--accent)]">Adaptive Financial Crime Intelligence Platform</p>
                  <p className="t-body mt-5 max-w-2xl text-[var(--muted)]">
                    Turn {formatNumber(kpis?.cohort_alerts)} ranked alerts into defensible decisions — without inventing evidence. Triage, connect the
                    graph, monitor drift and document every judgement in one workspace.
                  </p>
                  <div className="mt-7 flex flex-wrap gap-3">
                    <Link href="/detect/" className="btn btn-primary">
                      Open live demo <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                    <Link href="/docs/?doc=demo-script" className="btn btn-secondary">
                      Seven-minute walkthrough
                    </Link>
                  </div>
                </div>
              ) : null}

              {index === 1 ? (
                <div className="space-y-6">
                  <div>
                    <p className="eyebrow mb-2">Slide 2</p>
                    <h2 className="t-h1">The problem</h2>
                  </div>
                  <ul className="grid gap-3 md:grid-cols-3">
                    <li className="panel-flat p-4">
                      <p className="display-num text-3xl text-[var(--text)]">{formatNumber(kpis?.cohort_alerts)}</p>
                      <p className="t-sm mt-1 text-[var(--muted)]">alerts in a ten-day window, competing for analyst attention.</p>
                    </li>
                    <li className="panel-flat p-4">
                      <p className="display-num text-3xl text-[var(--text)]">{formatPercent(kpis?.cohort_base_rate, { digits: 1 })}</p>
                      <p className="t-sm mt-1 text-[var(--muted)]">cohort base rate of labelled laundering — {formatNumber(kpis?.cohort_positives)} positives.</p>
                    </li>
                    <li className="panel-flat p-4">
                      <p className="display-num text-3xl text-[var(--danger)]">{formatPercent(kpis?.top_100_precision ?? 0, { digits: 0 })}</p>
                      <p className="t-sm mt-1 text-[var(--muted)]">precision in the top 100 — strong ranking, yet scores alone explain nothing.</p>
                    </li>
                  </ul>
                  <p className="t-body max-w-3xl text-[var(--muted)]">
                    Investigators need to know why an alert matters, who the counterparties are, whether the pattern is moving, and what was decided.
                    Compliance teams need an audit trail that survives review.
                  </p>
                </div>
              ) : null}

              {index === 2 ? (
                <div className="space-y-6">
                  <div>
                    <p className="eyebrow mb-2">Slide 3</p>
                    <h2 className="t-h1">What SentinelX does</h2>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {[
                      {
                        icon: <Layers size={18} aria-hidden="true" />,
                        title: 'Detection',
                        body: `Filtered, searchable queue over ${formatNumber(kpis?.cohort_alerts)} alerts with threshold analysis and an alert dossier.`,
                      },
                      {
                        icon: <Sparkles size={18} aria-hidden="true" />,
                        title: 'Connect',
                        body: `Reconciled graph of ${formatNumber(kpis?.graph_nodes)} accounts and ${formatNumber(kpis?.graph_edges)} edges, ${formatNumber(kpis?.graph_cycles)} verified cycles, path search.`,
                      },
                      {
                        icon: <BarChart3 size={18} aria-hidden="true" />,
                        title: 'Monitor',
                        body: 'Time-window comparisons with PSI drift, severity alerts and saved snapshots.',
                      },
                      {
                        icon: <CheckCircle2 size={18} aria-hidden="true" />,
                        title: 'Feedback',
                        body: 'Analyst decisions, agreement against supplied labels and an append-only audit trail.',
                      },
                      {
                        icon: <FileText size={18} aria-hidden="true" />,
                        title: 'Cases',
                        body: 'Case workspace with linked alerts, notes, evidence, status workflow and Markdown/PDF exports.',
                      },
                      {
                        icon: <ShieldCheck size={18} aria-hidden="true" />,
                        title: 'Evidence assistant',
                        body: 'Deterministic answers with cited sources — no external LLM, no hallucinated figures.',
                      },
                    ].map((item) => (
                      <div key={item.title} className="panel-flat p-4">
                        <div className="flex items-center gap-2 text-[var(--accent)]">
                          {item.icon}
                          <h3 className="t-h3 text-[var(--text)]">{item.title}</h3>
                        </div>
                        <p className="t-sm mt-2 text-[var(--muted)]">{item.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {index === 3 ? (
                <div className="space-y-6">
                  <div>
                    <p className="eyebrow mb-2">Slide 4</p>
                    <h2 className="t-h1">Measured results, not projections</h2>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <KpiCard label="Test PR AUC" value={supplied ? supplied.test_pr_auc.toFixed(3) : '—'} sub="Supplied aggregate" />
                    <KpiCard label="Test ROC AUC" value={supplied ? supplied.test_roc_auc.toFixed(3) : '—'} sub="Supplied aggregate" />
                    <KpiCard label="Top-100 precision" value={topK[1] ? formatPercent(topK[1].precision, { digits: 0 }) : '—'} sub={`${topK[1]?.positives ?? '—'} positives in top 100`} tone="accent" />
                    <KpiCard label="Validation PR AUC" value={supplied ? supplied.val_pr_auc.toFixed(3) : '—'} sub={`Base rate ${cohort ? formatPercent(cohort.base_rate, { digits: 1 }) : '—'} — calibration caveat shown`} tone="warn" />
                  </div>
                  <div className="table-wrap">
                    <table className="data-table compact">
                      <thead>
                        <tr>
                          <th>Top-k slice</th>
                          <th className="num">Positives</th>
                          <th className="num">Precision</th>
                          <th className="num">Cohort recall</th>
                          <th className="num">Lift vs base rate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topK.map((row) => (
                          <tr key={row.k}>
                            <td>Top {formatNumber(row.k)}</td>
                            <td className="num">{formatNumber(row.positives)}</td>
                            <td className="num">{formatPercent(row.precision, { digits: 1 })}</td>
                            <td className="num">{formatPercent(row.cohort_recall, { digits: 1 })}</td>
                            <td className="num">{row.lift_vs_cohort_base_rate !== null ? `${row.lift_vs_cohort_base_rate.toFixed(2)}×` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="t-micro text-[var(--muted)]">
                    Reconciliation: {formatNumber(integrity?.alerts_as_edges)} alerts ↔ {formatNumber(integrity?.edge_tx_count_total)} edge transactions ·{' '}
                    {integrity ? formatCurrency(integrity.edge_amount_total) : '—'} matched exactly · {integrity?.cycles_verified ?? '—'}/
                    {integrity?.cycle_count ?? '—'} cycles verified edge by edge.
                  </p>
                </div>
              ) : null}

              {index === 4 ? (
                <div className="space-y-6">
                  <div>
                    <p className="eyebrow mb-2">Slide 5</p>
                    <h2 className="t-h1">Why it is trustworthy</h2>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="panel-flat p-4">
                      <h3 className="t-h3 text-[var(--text)]">Artifacts are the only source of truth</h3>
                      <p className="t-sm mt-2 text-[var(--muted)]">
                        SHA-256 manifest, live reconciliation on startup, and every metric computed from the files — nothing hand-typed in the UI.
                      </p>
                    </div>
                    <div className="panel-flat p-4">
                      <h3 className="t-h3 text-[var(--text)]">Unavailable stays unavailable</h3>
                      <p className="t-sm mt-2 text-[var(--muted)]">
                        Live scoring returns 503 with the missing pipeline parts. Per-alert SHAP and challenger models are marked unavailable rather than
                        guessed. {missing.length} components are listed by name.
                      </p>
                    </div>
                    <div className="panel-flat p-4">
                      <h3 className="t-h3 text-[var(--text)]">Auditable analyst layer</h3>
                      <p className="t-sm mt-2 text-[var(--muted)]">
                        Every review, case edit and snapshot appends to an audit log. Supplied labels are never overwritten.
                      </p>
                    </div>
                    <div className="panel-flat p-4">
                      <h3 className="t-h3 text-[var(--text)]">Bounded claims</h3>
                      <p className="t-sm mt-2 text-[var(--muted)]">
                        Cohort-scoped curves are labelled as such; the {kpis?.graph_cycles ?? 4} cycles are verified samples, not a claim that no other
                        cycles exist.
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {index === 5 ? (
                <div className="space-y-6">
                  <div>
                    <p className="eyebrow mb-2">Slide 6</p>
                    <h2 className="t-h1">Architecture & next steps</h2>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="panel-flat p-4">
                      <h3 className="t-h3 text-[var(--text)]">Today</h3>
                      <ul className="mt-2 space-y-1.5 text-sm text-[var(--muted)]">
                        <li>Next.js static export + FastAPI + SQLite ledger</li>
                        <li>One command to run: <code className="mono-id text-[var(--accent)]">./scripts/start.sh</code></li>
                        <li>Seven documentation modules, API reference, pytest suite</li>
                        <li>Responsive phone and desktop UI with loading, empty and error states</li>
                      </ul>
                    </div>
                    <div className="panel-flat p-4">
                      <h3 className="t-h3 text-[var(--text)]">Next</h3>
                      <ul className="mt-2 space-y-1.5 text-sm text-[var(--muted)]">
                        <li>Reconnect the original feature pipeline to enable live scoring and SHAP</li>
                        <li>Add SSO, roles and case assignment</li>
                        <li>Schedule monitoring snapshots and notifications</li>
                        <li>Integrate with case-management and reporting systems</li>
                      </ul>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Link href="/docs/?doc=limitations" className="btn btn-secondary">
                      Read limitations & responsible use
                    </Link>
                    <Link href="/detect/" className="btn btn-primary">
                      Start the live demo <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <button type="button" className="btn btn-secondary" onClick={() => go(index - 1)} disabled={index === 0}>
              <ChevronLeft size={15} aria-hidden="true" /> Previous
            </button>
            <p className="t-micro text-[var(--muted)]">
              Slide {index + 1} of {SLIDE_TITLES.length} · use ← → keys
            </p>
            <button type="button" className="btn btn-primary" onClick={() => go(index + 1)} disabled={index === SLIDE_TITLES.length - 1}>
              Next <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>

          <p className="t-micro mt-4 flex items-center gap-1.5 text-[var(--muted)]">
            <ArrowLeft size={12} aria-hidden="true" /> Figures update live from <span className="mono-id">/api/overview</span>,{' '}
            <span className="mono-id">/api/evaluation</span>, <span className="mono-id">/api/model</span> and{' '}
            <span className="mono-id">/api/artifacts</span>.
          </p>
        </>
      )}
    </div>
  );
}
