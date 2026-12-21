'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Beaker,
  CheckCircle2,
  CircleSlash,
  Cpu,
  FileWarning,
  FlaskConical,
  Gauge,
  Play,
  ShieldQuestion,
  XCircle,
} from 'lucide-react';
import {
  PrCurveChart,
  RiskHistogramChart,
  RocCurveChart,
  ThresholdSweepChart,
  TopFeaturesChart,
} from '@/components/charts';
import {
  DataGrid,
  ErrorPanel,
  InfoNote,
  KpiCard,
  PageIntro,
  Skeleton,
  SkeletonPanel,
} from '@/components/ui';
import { ApiError, apiSend } from '@/lib/api';
import { formatBytes, formatNumber, formatPercent, truncateHash } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { EvaluationResponse, ModelResponse } from '@/lib/types';

interface PredictProbe {
  status: number;
  body: unknown;
}

export default function ModelClient() {
  const { data, loading, error, reload } = useApi<ModelResponse>('/api/model');
  const [thresholdChoice, setThresholdChoice] = useState<number | null>(null);
  const [probe, setProbe] = useState<PredictProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);

  const evaluation: EvaluationResponse | null = data?.evaluation ?? null;

  const sweep = evaluation?.threshold_analysis.sweep ?? [];
  const defaultIndex = evaluation
    ? Math.max(
        0,
        sweep.findIndex((row) => row.threshold === evaluation.threshold_analysis.selected_threshold)
      )
    : 0;
  const thresholdIndex = thresholdChoice ?? defaultIndex;
  const active = sweep[Math.min(thresholdIndex, Math.max(0, sweep.length - 1))] ?? evaluation?.threshold_analysis.current ?? null;

  const top100 = useMemo(() => evaluation?.top_k.find((row) => row.k === 100) ?? null, [evaluation]);

  async function runPredictProbe() {
    setProbing(true);
    setProbeError(null);
    try {
      const body = await apiSend<unknown>('/api/predict', 'POST', {});
      setProbe({ status: 200, body });
    } catch (err) {
      if (err instanceof ApiError) {
        setProbe({ status: err.status, body: err.payload ?? { detail: err.message } });
      } else {
        setProbeError(err instanceof Error ? err.message : 'Probe failed.');
      }
    } finally {
      setProbing(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="page-wrap space-y-5">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-2/3" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} className="h-28 w-full" />
          ))}
        </div>
        <SkeletonPanel rows={6} />
        <div className="grid gap-4 lg:grid-cols-2">
          <SkeletonPanel rows={8} />
          <SkeletonPanel rows={8} />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page-wrap">
        <PageIntro eyebrow="Module 06 · Model Intelligence" title="Model intelligence" description="Measured evidence for the supplied scoring model, with its scope and gaps stated plainly." />
        <ErrorPanel message={error} onRetry={reload} title="Model evidence could not be loaded" />
      </div>
    );
  }

  if (!data || !evaluation) return null;

  const model = data.model;
  const supplied = evaluation.supplied;
  const cohort = evaluation.cohort;
  const confusion = active?.confusion;

  return (
    <div className="page-wrap">
      <PageIntro
        eyebrow="Module 06 · Model Intelligence"
        title="Model intelligence"
        description="What the supplied XGBoost scorer can prove, where the evidence stops, and how the alert threshold trades analyst workload against catch rate."
        actions={
          <>
            <Link href="/docs/?doc=limitations" className="btn btn-secondary">
              <ShieldQuestion size={15} aria-hidden="true" /> Limitations
            </Link>
            <Link href="/docs/?doc=tech-note" className="btn btn-primary">
              <Beaker size={15} aria-hidden="true" /> Technical note
            </Link>
          </>
        }
      />

      <section className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Test PR-AUC (supplied)"
          value={supplied.test_pr_auc.toFixed(4)}
          sub="Precision-recall AUC on the held-out test split, as reported in sentinelx_metrics.json."
          tone="accent"
        />
        <KpiCard
          label="Validation PR-AUC (supplied)"
          value={supplied.val_pr_auc.toFixed(4)}
          sub="Validation split. The full-population test PR-AUC is about 1.8× validation — the more conservative figure."
        />
        <KpiCard
          label="Test ROC-AUC (supplied)"
          value={supplied.test_roc_auc.toFixed(4)}
          sub="High because negatives dominate the population. Read alongside PR-AUC, never alone."
        />
        <KpiCard
          label="Precision in top 100 alerts"
          value={top100 ? formatPercent(top100.precision, { digits: 0 }) : '—'}
          sub={
            top100
              ? `${top100.positives} of the 100 highest-scored alerts carry the supplied laundering label — computed on this cohort, not the full population.`
              : 'Unavailable'
          }
        />
      </section>

      <InfoNote tone="warn" title="Read every number on this page with its scope" className="mb-5">
        <p>{cohort.scope}</p>
        <p className="mt-1.5">
          Full-population <span className="mono-id">PR-AUC</span>, <span className="mono-id">ROC-AUC</span> and per-alert feature attributions are{' '}
          <strong className="text-[var(--text)]">not</strong> in the supplied files. Nothing on this page invents them.
        </p>
      </InfoNote>

      {/* Threshold explorer */}
      <section className="panel mb-5 p-5 sm:p-6" aria-labelledby="threshold-heading">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Operating point</p>
            <h2 id="threshold-heading" className="t-h2 mt-1 text-[var(--text)]">
              Threshold explorer
            </h2>
            <p className="t-sm mt-1 max-w-[62ch] text-[var(--muted)]">
              Move the cut-off across the supplied scores. Everything is measured against the supplied laundering label inside the 2,000-alert cohort.
            </p>
          </div>
          <span className="badge badge-accent tabular">Cut-off ≥ {active ? active.threshold.toFixed(2) : '—'}</span>
        </div>

        {sweep.length > 0 && active ? (
          <>
            <label className="block">
              <span className="sr-only">Risk score threshold</span>
              <input
                type="range"
                className="sx-range w-full"
                min={0}
                max={sweep.length - 1}
                step={1}
                value={Math.min(thresholdIndex, sweep.length - 1)}
                onChange={(event) => setThresholdChoice(Number(event.target.value))}
                aria-valuetext={`Threshold ${active.threshold.toFixed(2)}`}
              />
              <span className="t-micro mt-1 flex justify-between text-[var(--faint)]">
                <span>{sweep[0]?.threshold.toFixed(2)}</span>
                <span>supplied minimum</span>
                <span>{sweep[sweep.length - 1]?.threshold.toFixed(2)}</span>
              </span>
            </label>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]">
              <div>
                <ThresholdSweepChart sweep={sweep} activeThreshold={active.threshold} />
              </div>
              <div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    { label: 'Precision', value: active.precision !== null ? formatPercent(active.precision) : '—' },
                    { label: 'Recall (cohort)', value: active.recall !== null ? formatPercent(active.recall) : '—' },
                    { label: 'F1', value: active.f1 !== null ? active.f1.toFixed(3) : '—' },
                    { label: 'Alerts selected', value: formatNumber(active.selected) },
                  ].map((item) => (
                    <div key={item.label} className="rounded-[var(--radius-sm)] border border-[var(--line)] px-3 py-2.5">
                      <p className="t-micro text-[var(--faint)]">{item.label}</p>
                      <p className="display-num mt-1 text-[1.25rem] text-[var(--text)]">{item.value}</p>
                    </div>
                  ))}
                </div>
                {confusion ? (
                  <div className="mt-3 grid grid-cols-2 gap-2 text-center">
                    {[
                      { label: 'True positives', value: confusion.tp, tone: 'text-[var(--ok)]' },
                      { label: 'False positives', value: confusion.fp, tone: 'text-[var(--warn)]' },
                      { label: 'False negatives', value: confusion.fn, tone: 'text-[var(--danger)]' },
                      { label: 'True negatives', value: confusion.tn, tone: 'text-[var(--muted)]' },
                    ].map((cell) => (
                      <div key={cell.label} className="rounded-[var(--radius-sm)] bg-[var(--inset)] px-3 py-2">
                        <p className={`display-num text-[1.2rem] ${cell.tone}`}>{formatNumber(cell.value)}</p>
                        <p className="t-micro text-[var(--faint)]">{cell.label}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
                <p className="t-micro mt-3 text-[var(--faint)]">{evaluation.threshold_analysis.scope_note}</p>
              </div>
            </div>
          </>
        ) : (
          <p className="t-sm text-[var(--muted)]">No threshold sweep is available for the supplied scores.</p>
        )}
      </section>

      {/* Curves */}
      <section className="mb-5 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="panel p-4 sm:p-5">
          <h3 className="t-h3 text-[var(--text)]">Precision-recall curve</h3>
          <p className="t-micro mb-3 mt-1 text-[var(--faint)]">Cohort-scoped, recomputed from supplied scores and labels.</p>
          <PrCurveChart data={evaluation.pr_curve} height={230} />
        </div>
        <div className="panel p-4 sm:p-5">
          <h3 className="t-h3 text-[var(--text)]">ROC curve</h3>
          <p className="t-micro mb-3 mt-1 text-[var(--faint)]">Cohort-scoped. The high AUC reflects easy separation at the top of the score range.</p>
          <RocCurveChart data={evaluation.roc_curve} height={230} />
        </div>
        <div className="panel p-4 sm:p-5">
          <h3 className="t-h3 text-[var(--text)]">Risk score distribution</h3>
          <p className="t-micro mb-3 mt-1 text-[var(--faint)]">
            {formatNumber(cohort.n)} alerts · {formatNumber(cohort.positives)} supplied positives ({formatPercent(cohort.base_rate)})
          </p>
          <RiskHistogramChart buckets={evaluation.risk_histogram} height={230} />
        </div>
      </section>

      {/* Top-k + SHAP */}
      <section className="mb-5 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,.95fr)_minmax(0,1.05fr)]">
        <div className="panel p-5 sm:p-6">
          <p className="eyebrow">Queue realism</p>
          <h2 className="t-h2 mb-1 mt-1 text-[var(--text)]">Precision at queue depth</h2>
          <p className="t-sm mb-4 max-w-[60ch] text-[var(--muted)]">
            If an analyst only works the top K alerts by risk score, this is how many carry the supplied laundering label. Measured inside the supplied
            cohort.
          </p>
          <div className="table-wrap">
            <table className="data-table min-w-[440px]">
              <thead>
                <tr>
                  <th scope="col">Top K</th>
                  <th scope="col" className="num">
                    Positives
                  </th>
                  <th scope="col" className="num">
                    Precision
                  </th>
                  <th scope="col" className="num">
                    Lift vs base rate
                  </th>
                </tr>
              </thead>
              <tbody>
                {evaluation.top_k.map((row) => (
                  <tr key={row.k}>
                    <td className="tabular font-semibold text-[var(--text)]">Top {formatNumber(row.k)}</td>
                    <td className="num tabular">{formatNumber(row.positives)}</td>
                    <td className="num tabular font-semibold text-[var(--accent)]">{formatPercent(row.precision)}</td>
                    <td className="num tabular">{row.lift_vs_cohort_base_rate !== null ? `${row.lift_vs_cohort_base_rate.toFixed(2)}×` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="t-micro mt-3 text-[var(--faint)]">
            Lift is relative to the cohort base rate of {formatPercent(cohort.base_rate)} — not the full-population rate, which is far lower.
          </p>
        </div>

        <div className="panel p-5 sm:p-6">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="t-h2 text-[var(--text)]">Global feature attributions</h2>
            <span className="badge badge-medium">Aggregate only</span>
          </div>
          <p className="t-sm mb-3 max-w-[62ch] text-[var(--muted)]">
            Mean absolute SHAP value per feature, as supplied. These explain the model overall — there is no per-alert attribution file, so we never
            claim to know why one specific alert scored high.
          </p>
          <TopFeaturesChart features={evaluation.top_features} height={260} />
          <p className="t-micro mt-2 text-[var(--faint)]">
            {model.feature_names_available
              ? 'Feature names are embedded in the booster.'
              : 'The booster itself stores 53 unnamed inputs; these labels come from the supplied evaluation file.'}
          </p>
        </div>
      </section>

      {/* Claims ledger + missing metrics */}
      <section className="mb-5 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)]">
        <div className="panel p-5 sm:p-6">
          <h2 className="t-h2 mb-1 text-[var(--text)]">Claims ledger</h2>
          <p className="t-sm mb-4 text-[var(--muted)]">Every headline claim is checked against a supplied artifact. Unsupported claims stay visible and marked.</p>
          <div className="table-wrap">
            <table className="data-table min-w-[560px]">
              <thead>
                <tr>
                  <th scope="col">Claim</th>
                  <th scope="col">Status</th>
                  <th scope="col">Artifact value</th>
                  <th scope="col">Source</th>
                </tr>
              </thead>
              <tbody>
                {evaluation.claims.map((claim) => (
                  <tr key={claim.claim}>
                    <td className="text-[var(--text-2)]">{claim.claim}</td>
                    <td>
                      <span className={claim.status === 'verified' ? 'badge badge-low' : 'badge badge-medium'}>
                        {claim.status === 'verified' ? <CheckCircle2 size={12} aria-hidden="true" /> : <XCircle size={12} aria-hidden="true" />}
                        {claim.status}
                      </span>
                    </td>
                    <td className="tabular">{claim.artifact_value !== null ? claim.artifact_value.toFixed(4) : '—'}</td>
                    <td className="t-micro mono-id text-[var(--faint)]">{claim.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel p-5 sm:p-6">
          <h2 className="t-h2 mb-1 flex items-center gap-2 text-[var(--text)]">
            <FileWarning size={18} className="text-[var(--warn)]" aria-hidden="true" /> Not supplied
          </h2>
          <p className="t-sm mb-4 text-[var(--muted)]">Metrics and evidence a judge may expect that the artifacts do not contain.</p>
          {evaluation.missing_metrics.length === 0 ? (
            <p className="t-sm text-[var(--muted)]">No missing metrics were recorded.</p>
          ) : (
            <ul className="space-y-2.5">
              {evaluation.missing_metrics.map((item) => (
                <li key={item.name} className="flex gap-2.5">
                  <CircleSlash size={15} className="mt-0.5 shrink-0 text-[var(--faint)]" aria-hidden="true" />
                  <div>
                    <p className="t-sm font-semibold text-[var(--text)]">{item.name}</p>
                    <p className="t-sm text-[var(--muted)]">{item.reason}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Model artifact + scoring probe */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)]">
        <div className="panel p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="t-h2 flex items-center gap-2 text-[var(--text)]">
              <Cpu size={18} className="text-[var(--accent)]" aria-hidden="true" /> Model artifact
            </h2>
            <span className={model.loaded ? 'badge badge-low' : 'badge badge-high'}>{model.loaded ? 'Booster loads' : 'Not loaded'}</span>
          </div>
          <DataGrid
            items={[
              { label: 'Artifact', value: model.artifact, mono: true },
              { label: 'SHA-256', value: truncateHash(model.artifact_sha256, 20), mono: true },
              { label: 'File size', value: formatBytes(model.artifact_size_bytes) },
              { label: 'Input features', value: `${model.num_features} (names embedded: ${model.feature_names_available ? 'yes' : 'no'})` },
              { label: 'Boosted rounds', value: model.num_boosted_rounds !== undefined ? formatNumber(model.num_boosted_rounds) : '—' },
              { label: 'Objective', value: model.objective, mono: true },
              { label: 'scale_pos_weight', value: model.scale_pos_weight.toFixed(2) },
              { label: 'Saved with XGBoost', value: model.xgboost_version_saved, mono: true },
              { label: 'Runtime library', value: model.library_version ?? '—', mono: true },
              { label: 'Per-alert SHAP', value: model.per_alert_shap_available ? 'Available' : 'Not supplied' },
            ]}
          />
          {model.smoke_check ? (
            <p className="t-micro mt-3 text-[var(--faint)]">
              Smoke check: {model.smoke_check.executed ? 'executed' : 'not executed'} on input <span className="mono-id">{model.smoke_check.input}</span>{' '}
              (output {model.smoke_check.raw_output}). {model.smoke_check.purpose}
            </p>
          ) : null}
          {model.missing_pipeline_components.length > 0 ? (
            <div className="mt-4">
              <p className="t-micro mb-2 text-[var(--faint)]">Missing before live scoring is trustworthy</p>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {model.missing_pipeline_components.map((component) => (
                  <li key={component} className="t-sm flex items-start gap-2 text-[var(--text-2)]">
                    <CircleSlash size={14} className="mt-0.5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                    {component}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="space-y-4">
          <div className="panel p-5 sm:p-6">
            <h2 className="t-h2 mb-1 flex items-center gap-2 text-[var(--text)]">
              <FlaskConical size={18} className="text-[var(--accent)]" aria-hidden="true" /> Live scoring probe
            </h2>
            <p className="t-sm mb-3 text-[var(--muted)]">
              Call <span className="mono-id">POST /api/predict</span>. The endpoint refuses with a structured 503 rather than return a score built from a
              guessed feature vector.
            </p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={runPredictProbe} disabled={probing}>
              <Play size={14} aria-hidden="true" /> {probing ? 'Calling…' : 'Try /api/predict'}
            </button>
            {probeError ? (
              <p className="field-error mt-3" role="alert">
                {probeError}
              </p>
            ) : null}
            {probe ? (
              <div className="mt-3 overflow-hidden rounded-[var(--radius-sm)] border border-[var(--line)]">
                <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--inset)] px-3 py-2">
                  <span className="t-micro mono-id text-[var(--muted)]">HTTP {probe.status}</span>
                  <span className={probe.status === 503 ? 'badge badge-medium' : 'badge badge-low'}>
                    {probe.status === 503 ? 'Honest refusal' : 'Response'}
                  </span>
                </div>
                <pre className="max-h-[260px] overflow-auto p-3 text-[0.72rem] leading-relaxed text-[var(--text-2)]">{JSON.stringify(probe.body, null, 2)}</pre>
              </div>
            ) : null}
          </div>

          <div className="panel p-5 sm:p-6">
            <h2 className="t-h2 mb-1 flex items-center gap-2 text-[var(--text)]">
              <Gauge size={18} className="text-[var(--accent)]" aria-hidden="true" /> Champion vs challengers
            </h2>
            <p className="t-sm mb-4 text-[var(--muted)]">{data.champion_challenger_rule}</p>
            <ul className="space-y-2.5">
              {data.champion_challenger.map((row) => (
                <li key={row.name} className="rounded-[var(--radius-sm)] border border-[var(--line)] px-3.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="t-sm flex items-center gap-2 font-semibold text-[var(--text)]">
                      <Activity size={14} className="text-[var(--accent)]" aria-hidden="true" /> {row.name}
                    </span>
                    <span className={row.status === 'measured' ? 'badge badge-low' : 'badge badge-medium'}>{row.status}</span>
                  </div>
                  {row.metrics ? (
                    <p className="t-micro mono-id mt-1.5 text-[var(--muted)]">
                      test PR-AUC {row.metrics.test_pr_auc.toFixed(4)} · test ROC-AUC {row.metrics.test_roc_auc.toFixed(4)} · top-100 precision{' '}
                      {formatPercent(row.metrics.top_100_cohort_precision)}
                    </p>
                  ) : null}
                  <p className="t-sm mt-1.5 text-[var(--muted)]">{row.note}</p>
                </li>
              ))}
            </ul>
            <InfoNote title="No challenger numbers are invented" className="mt-3">
              A challenger enters this table only when its evaluation artifact is supplied and reproducible.
            </InfoNote>
          </div>
        </div>
      </section>
    </div>
  );
}
