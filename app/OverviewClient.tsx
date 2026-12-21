'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Cpu,
  Database,
  FolderKanban,
  Radar,
  Share2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { DecisionBars, TopFeaturesChart } from '@/components/charts';
import {
  EmptyState,
  ErrorPanel,
  InfoNote,
  KpiCard,
  RiskMeter,
  SectionHeader,
  Skeleton,
  SkeletonPanel,
} from '@/components/ui';
import { useApi } from '@/lib/hooks';
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatTimestamp,
  riskBadgeClass,
  shortAccount,
} from '@/lib/format';
import type { OverviewResponse } from '@/lib/types';

const MODULE_ICONS: Record<string, typeof Radar> = {
  detection: Radar,
  graph: Share2,
  monitoring: Activity,
  feedback: ClipboardCheck,
  assistant: CheckCircle2,
  model: Cpu,
};

const MODULE_LINKS: Record<string, string> = {
  detection: '/detect/',
  graph: '/connect/',
  monitoring: '/monitor/',
  feedback: '/feedback/',
  assistant: '/connect/?tab=assistant',
  model: '/model/',
};

function HeroSignal({ topAlertId, topFlowId, hub }: { topAlertId: string; topFlowId: string; hub: string }) {
  return (
    <div className="hero-signal" role="img" aria-label={`Illustrative signal map: alert ${topAlertId} leads to account ${topFlowId}, connected graph accounts, and a verified evidence chain.`}>
      <div className="hero-signal-grid" aria-hidden="true" />
      <div className="absolute left-4 top-4 flex items-center gap-2 rounded-full border border-[var(--line)] bg-[rgba(5,12,20,.75)] px-3 py-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.1em] text-[var(--accent)] sm:left-5 sm:top-5">
        <span className="dot signal-pulse" aria-hidden="true" />
        Signal → Structure → Proof
      </div>
      <svg viewBox="0 0 560 340" className="relative block h-full min-h-[310px] w-full" aria-hidden="true">
        <defs>
          <linearGradient id="hero-link" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#3ee6cd" stopOpacity="0.15" />
            <stop offset="50%" stopColor="#3ee6cd" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#72a9ff" stopOpacity="0.55" />
          </linearGradient>
          <radialGradient id="hero-node" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#6ff3df" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#6ff3df" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* connection paths */}
        <path d="M122 150 C 168 150, 176 112, 236 112" fill="none" stroke="url(#hero-link)" strokeWidth="1.5" className="hero-signal-line" style={{ '--dash': '240' } as CSSProperties} />
        <path d="M122 154 C 170 156, 182 230, 238 232" fill="none" stroke="url(#hero-link)" strokeWidth="1.5" className="hero-signal-line" style={{ '--dash': '240' } as CSSProperties} />
        <path d="M300 118 C 350 122, 382 94, 438 108" fill="none" stroke="rgba(150,180,201,.36)" strokeWidth="1.2" strokeDasharray="3 5" />
        <path d="M300 236 C 350 236, 384 270, 440 254" fill="none" stroke="rgba(150,180,201,.36)" strokeWidth="1.2" strokeDasharray="3 5" />
        <path d="M336 154 C 378 170, 414 176, 468 174" fill="none" stroke="var(--accent-blue)" strokeOpacity="0.65" strokeWidth="1.5" strokeDasharray="6 5" />
        <path d="M250 250 C 300 300, 410 304, 470 276" fill="none" stroke="rgba(245,184,90,.38)" strokeWidth="1.2" strokeDasharray="2 5" />

        {/* graph rings */}
        <circle cx="452" cy="182" r="76" fill="none" stroke="rgba(62,230,205,.13)" strokeWidth="1" />
        <circle cx="452" cy="182" r="112" fill="none" stroke="rgba(150,180,201,.09)" strokeWidth="1" strokeDasharray="2 7" />

        {/* alert card */}
        <g>
          <rect x="24" y="116" width="104" height="70" rx="12" fill="rgba(8,18,29,.92)" stroke="rgba(62,230,205,.38)" />
          <circle cx="40" cy="134" r="3" fill="#3ee6cd" />
          <text x="49" y="137" fill="#93a8b7" fontSize="8" fontWeight="600" letterSpacing="1">ALERT</text>
          <text x="38" y="157" fill="#eef5f7" fontSize="16" fontWeight="600" fontFamily="var(--font-display)">{topAlertId}</text>
          <text x="38" y="173" fill="#ff9ba5" fontSize="9" fontWeight="600">RISK 99.98 / 100</text>
        </g>

        {/* sender node */}
        <g>
          <circle cx="270" cy="112" r="42" fill="url(#hero-node)" />
          <circle cx="270" cy="112" r="24" fill="#0a1824" stroke="rgba(62,230,205,.5)" strokeWidth="1.5" />
          <circle cx="270" cy="112" r="5" fill="#3ee6cd" />
          <text x="270" y="72" textAnchor="middle" fill="#c9d7df" fontSize="9.5" fontFamily="var(--font-display)">{topFlowId}</text>
          <text x="270" y="154" textAnchor="middle" fill="#6f8698" fontSize="7.5" letterSpacing="0.8">SENDER</text>
        </g>

        {/* receiver node */}
        <g>
          <circle cx="270" cy="236" r="46" fill="url(#hero-node)" />
          <circle cx="270" cy="236" r="27" fill="#0a1824" stroke="rgba(114,169,255,.55)" strokeWidth="1.5" />
          <circle cx="270" cy="236" r="5" fill="#72a9ff" />
          <text x="270" y="280" textAnchor="middle" fill="#c9d7df" fontSize="9.5" fontFamily="var(--font-display)">RECEIVER</text>
          <text x="270" y="196" textAnchor="middle" fill="#6f8698" fontSize="7.5" letterSpacing="0.8">DIRECTED EDGE</text>
        </g>

        {/* cycle / hub nodes */}
        <g>
          <circle cx="446" cy="108" r="10" fill="#0a1824" stroke="rgba(185,155,255,.6)" strokeWidth="1.3" />
          <circle cx="446" cy="108" r="3" fill="#b99bff" />
          <circle cx="500" cy="204" r="12" fill="#0a1824" stroke="rgba(62,230,205,.6)" strokeWidth="1.3" />
          <circle cx="500" cy="204" r="3.5" fill="#3ee6cd" />
          <circle cx="446" cy="254" r="9" fill="#0a1824" stroke="rgba(245,184,90,.6)" strokeWidth="1.3" />
          <circle cx="446" cy="254" r="3" fill="#f5b85a" />
          <text x="446" y="86" textAnchor="middle" fill="#6f8698" fontSize="7.5" letterSpacing="0.8">CYCLE SAMPLE</text>
          <text x="500" y="229" textAnchor="middle" fill="#6f8698" fontSize="7.5" letterSpacing="0.8">HUB {shortAccount(hub, 7)}</text>
        </g>

        {/* evidence footer inside illustration */}
        <g>
          <rect x="24" y="280" width="178" height="36" rx="9" fill="rgba(5,12,20,.72)" stroke="rgba(150,180,201,.16)" />
          <circle cx="40" cy="298" r="4" fill="#58d9a0" />
          <text x="51" y="295" fill="#93a8b7" fontSize="7.5" letterSpacing="0.7">RECONCILED ARTIFACTS</text>
          <text x="51" y="307" fill="#eef5f7" fontSize="9.5" fontWeight="600">2,000 alerts · 1,959 edges · 4 cycles</text>
        </g>
        <g>
          <rect x="302" y="24" width="230" height="44" rx="10" fill="rgba(5,12,20,.72)" stroke="rgba(150,180,201,.16)" />
          <circle cx="318" cy="46" r="4" fill="#3ee6cd" />
          <text x="329" y="42" fill="#93a8b7" fontSize="7.5" letterSpacing="0.7">EVIDENCE STATUS</text>
          <text x="329" y="55" fill="#eef5f7" fontSize="9.5" fontWeight="600">Verified facts, named gaps</text>
        </g>
      </svg>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6">
      <div className="hero-grid">
        <div>
          <Skeleton className="h-3 w-48" />
          <Skeleton className="mt-5 h-16 w-full max-w-[520px]" />
          <Skeleton className="mt-3 h-16 w-full max-w-[460px]" />
          <Skeleton className="mt-6 h-5 w-full max-w-[560px]" />
          <Skeleton className="mt-2 h-5 w-full max-w-[480px]" />
          <div className="mt-7 flex gap-3">
            <Skeleton className="h-11 w-40" />
            <Skeleton className="h-11 w-44" />
          </div>
        </div>
        <Skeleton className="min-h-[310px] w-full rounded-[18px]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[132px] rounded-[18px]" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.35fr_.65fr]">
        <SkeletonPanel rows={6} />
        <SkeletonPanel rows={5} />
      </div>
    </div>
  );
}

export default function OverviewClient() {
  const { data, loading, error, reload } = useApi<OverviewResponse>('/api/overview');

  if (loading && !data) return <OverviewSkeleton />;
  if (error && !data) return <ErrorPanel message={error} onRetry={reload} />;
  if (!data) return null;

  const { hero, kpis, graph, feedback, cases, snapshots, activity, model, top_features } = data;
  const verifiedClaims = data.claims.filter((claim) => claim.status === 'verified');
  const unverifiedClaims = data.claims.filter((claim) => claim.status !== 'verified');
  const decisionValues = [
    { label: 'Suspicious', value: feedback.decisions.suspicious ?? 0, color: 'var(--danger)' },
    { label: 'Needs review', value: feedback.decisions.needs_review ?? 0, color: 'var(--warn)' },
    { label: 'Likely legitimate', value: feedback.decisions.likely_legitimate ?? 0, color: 'var(--ok)' },
  ];

  return (
    <div className="section-stack">
      {/* Hero */}
      <section className="hero-grid animate-rise">
        <div>
          <p className="eyebrow mb-4">Adaptive financial crime intelligence · WCE Hackathon 2027</p>
          <h1 className="t-display text-[var(--text)]">
            From ranked alert to <span className="text-[var(--accent)]">defensible action.</span>
          </h1>
          <p className="t-body mt-5 max-w-[58ch]">
            SentinelX turns {formatNumber(kpis.cohort_alerts)} supplied high-risk alerts into a connected investigation
            workspace: directed account evidence, cohort-scoped model proof, human review, case workflow and time-window
            monitoring.
          </p>
          <p className="t-sm mt-3 max-w-[60ch] text-[var(--muted)]">
            The differentiator is discipline. Where the supplied artifacts cannot support a claim — per-alert SHAP,
            full-test curves, live scoring — SentinelX says so, shows the gap, and keeps the workflow moving.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link href="/detect/" className="btn btn-primary">
              Open alert queue <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link href={`/connect/?alert=${hero.top_alert_id}`} className="btn btn-secondary">
              Investigate {hero.top_alert_id} <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[0.78rem] text-[var(--muted)]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-[var(--ok)]" aria-hidden="true" /> Human review required
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Database size={14} className="text-[var(--accent)]" aria-hidden="true" /> 4 verified artifacts
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Cpu size={14} className="text-[var(--accent-blue)]" aria-hidden="true" /> Booster loaded · {model.num_boosted_rounds ?? '—'} trees
            </span>
          </div>
        </div>
        <HeroSignal topAlertId={hero.top_alert_id} topFlowId={hero.top_flow_id} hub={graph.overview_hub} />
      </section>

      {/* Stat band */}
      <section aria-label="Verified headline metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Test PR-AUC · supplied"
          value={kpis.supplied_test_pr_auc.toFixed(4)}
          tone="accent"
          sub={
            <span>
              Exported in <span className="mono-id">sentinelx_metrics.json</span>. Validation PR-AUC{' '}
              {kpis.supplied_val_pr_auc.toFixed(4)}.
            </span>
          }
        />
        <KpiCard
          label="Test ROC-AUC · supplied"
          value={kpis.supplied_test_roc_auc.toFixed(4)}
          sub="Ranking discrimination exported by the original evaluation run; not recomputed from the 2,000-row cohort."
        />
        <KpiCard
          label="Top-100 precision · cohort-verified"
          value={formatPercent(kpis.top_100_precision, { digits: 1, alreadyPercent: false })}
          sub={`${Math.round(kpis.top_100_precision * 100)} of the 100 highest-ranked supplied alerts carry Is Laundering = 1.`}
        />
        <KpiCard
          label="Graph reconciliation"
          value="2,000 / 2,000"
          sub={`Every alert pair exists as a directed edge. ${formatNumber(kpis.graph_nodes)} accounts · ${formatNumber(kpis.graph_edges)} edges · ${kpis.graph_cycles} verified cycle samples.`}
        />
      </section>

      {/* Alerts + evidence ledger */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[1.35fr_.65fr]">
        <div className="panel p-5 sm:p-6">
          <SectionHeader
            eyebrow="Live queue"
            title="Highest-risk signals"
            description="Ranked by the supplied risk score. Open an alert to move straight into its graph, evidence brief and workflow."
            action={
              <Link href="/detect/" className="btn btn-ghost btn-sm">
                Full queue <ChevronRight size={15} aria-hidden="true" />
              </Link>
            }
          />
          <div className="divide-y divide-[rgba(150,180,201,.1)]">
            {data.recent_alerts.map((alert) => (
              <Link
                key={alert.id}
                href={`/connect/?alert=${alert.id}`}
                className="group grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-2 py-3.5 first:pt-0 last:pb-0 sm:grid-cols-[44px_minmax(0,1.35fr)_minmax(0,1fr)_minmax(130px,.65fr)] sm:items-center sm:gap-x-4"
              >
                <span className="display-num text-[1.15rem] text-[var(--faint)] group-hover:text-[var(--accent)] sm:text-[1.35rem]">
                  {String(alert.rank).padStart(2, '0')}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mono-id text-[0.92rem] font-semibold text-[var(--text)]">{alert.id}</span>
                    <span className={riskBadgeClass(alert.risk_category)}>
                      {alert.risk_category === 'high' ? 'High priority' : alert.risk_category === 'medium' ? 'Medium' : 'Low'}
                    </span>
                    {alert.is_laundering === 1 ? (
                      <span className="t-micro text-[var(--danger)]">Cohort label 1</span>
                    ) : null}
                  </div>
                  <p className="t-sm mt-1 truncate text-[var(--muted)]">
                    {alert.payment_format} · {shortAccount(alert.sender_account, 11)}{' '}
                    <span className="text-[var(--faint)]">→</span> {shortAccount(alert.receiver_account, 11)}
                  </p>
                </div>
                <div className="col-start-2 min-w-0 sm:col-start-auto">
                  <p className="tabular text-[0.84rem] text-[var(--text-2)]">{formatCurrency(alert.amount_paid)}</p>
                  <p className="t-sm mt-0.5 truncate text-[var(--muted)]">{formatTimestamp(alert.timestamp, { short: true })}</p>
                </div>
                <div className="col-start-2 sm:col-start-auto">
                  <RiskMeter score={alert.risk_score} />
                </div>
              </Link>
            ))}
          </div>
        </div>

        <aside className="panel flex flex-col p-5 sm:p-6">
          <SectionHeader
            eyebrow="Claim control"
            title="Evidence ledger"
            description="Every headline number is tied to an artifact or explicitly marked unverified."
          />
          <ul className="space-y-3.5">
            {verifiedClaims.map((claim) => (
              <li key={claim.claim} className="flex items-start gap-2.5">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--ok)]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="t-sm font-medium text-[var(--text)]">{claim.claim}</p>
                  <p className="mt-0.5 text-[0.72rem] leading-relaxed text-[var(--muted)]">
                    {claim.source}
                    {claim.detail ? ` · ${claim.detail}` : ''}
                  </p>
                </div>
              </li>
            ))}
            {unverifiedClaims.map((claim) => (
              <li key={claim.claim} className="flex items-start gap-2.5">
                <XCircle size={16} className="mt-0.5 shrink-0 text-[var(--warn)]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="t-sm font-medium text-[var(--text)]">{claim.claim}</p>
                  <p className="mt-0.5 text-[0.72rem] leading-relaxed text-[var(--muted)]">{claim.source}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-auto pt-5">
            <InfoNote tone="warn" title={`${data.missing_metrics.length} outputs named as unavailable`}>
              No invented curves or SHAP values. See exactly what is missing and why on the Model Intelligence page.
            </InfoNote>
            <Link href="/model/" className="btn btn-secondary btn-sm mt-3 w-full">
              Inspect model evidence <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </aside>
      </section>

      {/* Workspace map */}
      <section className="panel p-5 sm:p-6">
        <SectionHeader
          eyebrow="Operating model"
          title="One evidence chain, six working surfaces"
          description="Each module hands the investigator a concrete next step instead of a dead-end dashboard."
        />
        <div className="grid gap-x-8 gap-y-0 md:grid-cols-2">
          {data.modules.map((module, index) => {
            const Icon = MODULE_ICONS[module.key] ?? Radar;
            const operational = module.status === 'operational';
            return (
              <Link
                key={module.key}
                href={MODULE_LINKS[module.key] ?? '/detect/'}
                className="group flex items-start gap-3.5 border-b border-[rgba(150,180,201,.1)] py-4 transition-colors hover:bg-[rgba(62,230,205,.03)] md:last:border-b-0 md:[&:nth-last-child(2)]:border-b-0"
              >
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[rgba(150,180,201,.05)] text-[var(--muted)] transition-colors group-hover:border-[rgba(62,230,205,.32)] group-hover:text-[var(--accent)]">
                  <Icon size={17} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="t-h3 text-[0.98rem]! text-[var(--text)]">{module.name}</h3>
                    <span className={operational ? 'badge badge-low' : 'badge badge-medium'}>
                      {operational ? 'Operational' : 'Partial · scoped'}
                    </span>
                  </div>
                  <p className="t-sm mt-1 text-[var(--muted)]">{module.note}</p>
                </div>
                <span className="tabular mt-1 hidden text-[0.7rem] text-[var(--faint)] sm:block">0{index + 1}</span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Model evidence */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[1.05fr_.95fr]">
        <div className="panel p-5 sm:p-6">
          <SectionHeader
            eyebrow="Model evidence"
            title="What drives the global score"
            description="Top global mean |SHAP| values supplied in the metrics artifact — aggregate signals, not per-alert explanations."
            action={
              <Link href="/model/" className="btn btn-ghost btn-sm">
                Model detail <ChevronRight size={15} aria-hidden="true" />
              </Link>
            }
          />
          <TopFeaturesChart features={top_features} height={272} />
        </div>
        <div className="panel p-5 sm:p-6">
          <SectionHeader
            eyebrow="Cohort precision@K"
            title="Ranking quality that can be checked"
            description="Computed directly from the supplied risk-score order and cohort labels."
          />
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Top K alerts</th>
                  <th className="num">Laundering labels</th>
                  <th className="num">Precision</th>
                  <th className="num">Cohort recall</th>
                  <th className="num">Lift</th>
                </tr>
              </thead>
              <tbody>
                <CohortTopK />
              </tbody>
            </table>
          </div>
          <p className="t-sm mt-3 text-[var(--muted)]">
            Base rate in the supplied cohort is {formatPercent(kpis.cohort_base_rate, { digits: 1 })} ({formatNumber(kpis.cohort_positives)} of{' '}
            {formatNumber(kpis.cohort_alerts)}). Lift compares precision with that base rate.
          </p>
        </div>
      </section>

      {/* Workflow pulse */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[1.1fr_.9fr]">
        <div className="panel p-5 sm:p-6">
          <SectionHeader
            eyebrow="Workflow pulse"
            title="Analyst activity"
            description="Real persisted events only. Submit feedback, open a case or save a monitoring snapshot to start the trail."
            action={
              <Link href="/feedback/" className="btn btn-ghost btn-sm">
                Record review <ChevronRight size={15} aria-hidden="true" />
              </Link>
            }
          />
          {activity.length ? (
            <ol className="space-y-3">
              {activity.slice(0, 6).map((item) => (
                <li key={item.id} className="flex items-start gap-3">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="t-sm text-[var(--text-2)]">
                      <span className="mono-id text-[var(--text)]">{item.entity_id}</span> · {item.action.replaceAll('_', ' ')} by{' '}
                      {item.actor}
                    </p>
                    <p className="text-[0.72rem] text-[var(--faint)]">{formatRelativeTime(item.created_at)}</p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState
              icon={<ClipboardCheck size={21} aria-hidden="true" />}
              title="No analyst actions recorded yet"
              description="The audit trail begins with your first review, case or monitoring snapshot. Nothing has been pre-seeded."
              action={
                <>
                  <Link href={`/feedback/?alert=${hero.top_alert_id}`} className="btn btn-primary btn-sm">
                    Review {hero.top_alert_id}
                  </Link>
                  <Link href={`/cases/?alert=${hero.top_alert_id}&new=1`} className="btn btn-secondary btn-sm">
                    Open a case
                  </Link>
                </>
              }
            />
          )}
        </div>

        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-1">
          <div className="panel p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="t-micro text-[var(--muted)]">Humane review coverage</p>
              <Link href="/feedback/" className="t-sm link-accent inline-flex items-center gap-1">
                Feedback <ChevronRight size={13} aria-hidden="true" />
              </Link>
            </div>
            <div className="mb-4 flex items-end gap-2">
              <span className="display-num text-[1.8rem] leading-none text-[var(--text)]">{feedback.reviewed}</span>
              <span className="t-sm pb-0.5 text-[var(--muted)]">
                of {formatNumber(kpis.cohort_alerts)} alerts reviewed · {formatPercent(feedback.completion_rate, { digits: 1 })}
              </span>
            </div>
            <DecisionBars values={decisionValues} />
          </div>

          <div className="panel p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="t-micro text-[var(--muted)]">Cases & monitoring</p>
              <Link href="/cases/" className="t-sm link-accent inline-flex items-center gap-1">
                Cases <ChevronRight size={13} aria-hidden="true" />
              </Link>
            </div>
            {cases.total > 0 ? (
              <ul className="mb-4 space-y-2">
                {cases.recent.map((item) => (
                  <li key={item.case_ref}>
                    <Link href={`/cases/?case=${item.case_ref}`} className="t-sm flex items-center justify-between gap-3 text-[var(--text-2)] hover:text-[var(--text)]">
                      <span className="truncate">{item.title}</span>
                      <span className="badge badge-blue shrink-0">{item.case_ref}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="t-sm mb-4 text-[var(--muted)]">
                No cases yet. Start from an alert dossier or create one on the Cases page.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.79rem] text-[var(--muted)]">
              <span>
                <strong className="tabular text-[var(--text)]">{cases.total}</strong> total cases
              </span>
              <span>
                <strong className="tabular text-[var(--text)]">{kpis.open_cases}</strong> open
              </span>
              <span>
                <strong className="tabular text-[var(--text)]">{snapshots.total}</strong> saved monitoring snapshot{snapshots.total === 1 ? '' : 's'}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/monitor/" className="btn btn-secondary btn-sm">
                <Activity size={14} aria-hidden="true" /> Open Monitor
              </Link>
              <Link href="/cases/?new=1" className="btn btn-ghost btn-sm">
                <FolderKanban size={14} aria-hidden="true" /> New case
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="flex flex-col gap-2 pt-1 text-[0.74rem] text-[var(--faint)] sm:flex-row sm:items-center sm:justify-between">
        <span>
          Snapshot generated {formatTimestamp(data.generated_at, { seconds: true })} · SentinelX v{data.version}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <AlertTriangle size={12} aria-hidden="true" /> Cohort statistics cover the 2,000 supplied ranked alerts, not the full test set.
        </span>
      </footer>
    </div>
  );
}

function CohortTopK() {
  const { data } = useApi<{ top_k: { k: number; positives: number; precision: number; cohort_recall: number | null; lift_vs_cohort_base_rate: number | null }[] }>(
    '/api/evaluation'
  );
  if (!data) {
    return (
      <tr>
        <td colSpan={5}>
          <Skeleton className="h-5 w-full" />
        </td>
      </tr>
    );
  }
  return (
    <>
      {data.top_k.map((row) => (
        <tr key={row.k}>
          <td className="mono-id text-[var(--text)]">Top {row.k}</td>
          <td className="num">{row.positives}</td>
          <td className="num text-[var(--text)]">{formatPercent(row.precision, { digits: 1 })}</td>
          <td className="num">{formatPercent(row.cohort_recall, { digits: 1 })}</td>
          <td className="num">{row.lift_vs_cohort_base_rate ? `${row.lift_vs_cohort_base_rate.toFixed(2)}×` : '—'}</td>
        </tr>
      ))}
    </>
  );
}
