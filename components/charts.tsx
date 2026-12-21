'use client';

import type { CSSProperties } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DriftCategoricalRow,
  DriftNumericRow,
  RiskBucket,
  ThresholdMetrics,
  TopFeature,
} from '@/lib/types';

const tooltipStyle: CSSProperties = {
  background: 'rgba(8, 16, 26, 0.97)',
  border: '1px solid var(--line-strong)',
  borderRadius: 10,
  fontSize: 12,
  color: 'var(--text-2)',
  boxShadow: 'var(--shadow-2)',
  padding: '8px 10px',
};

const gridStroke = 'rgba(150, 180, 201, 0.1)';
const tickStyle = { fill: 'var(--muted)', fontSize: 11 };
const legendStyle = { fontSize: 12, color: 'var(--text-2)' };

function truncateFeature(name: string, max = 23): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

/* -------------------------- global SHAP features ------------------------- */
export function TopFeaturesChart({ features, height = 280 }: { features: TopFeature[]; height?: number }) {
  if (!features.length) {
    return <p className="t-sm text-[var(--muted)]">No global feature-importance values were supplied.</p>;
  }
  const data = features.map((feature) => ({ ...feature, short: truncateFeature(feature.feature) }));
  return (
    <div style={{ width: '100%', height }} role="img" aria-label="Bar chart of global mean absolute SHAP values by feature">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 18, bottom: 4, left: 4 }}>
          <CartesianGrid stroke={gridStroke} horizontal={false} />
          <XAxis type="number" tick={tickStyle} tickLine={false} axisLine={false} />
          <YAxis
            type="category"
            dataKey="short"
            width={142}
            tick={tickStyle}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: 'rgba(150,180,201,.06)' }}
            formatter={(value) => [Number(value).toFixed(4), 'Mean |SHAP|']}
            labelFormatter={(label) => String(label)}
          />
          <Bar dataKey="mean_abs_shap" radius={[0, 4, 4, 0]} barSize={15}>
            {data.map((entry, index) => (
              <Cell
                key={entry.feature}
                fill={index === 0 ? 'var(--accent)' : index < 3 ? 'var(--accent-blue)' : 'rgba(114,169,255,.48)'}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* -------------------------- risk score histogram ------------------------- */
export function RiskHistogramChart({ buckets, height = 230 }: { buckets: RiskBucket[]; height?: number }) {
  const data = buckets.map((bucket) => ({
    label: bucket.bin_start.toFixed(1),
    positives: bucket.positives,
    negatives: bucket.count - bucket.positives,
    total: bucket.count,
    band: `${bucket.bin_start.toFixed(2)}–${bucket.bin_end.toFixed(2)}`,
  }));
  return (
    <div style={{ width: '100%', height }} role="img" aria-label="Stacked bar chart of supplied alerts by risk-score band and cohort label">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 2, left: -18 }} barCategoryGap="14%">
          <CartesianGrid stroke={gridStroke} vertical={false} />
          <XAxis dataKey="label" tick={tickStyle} tickLine={false} axisLine={false} interval={2} />
          <YAxis tick={tickStyle} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip
            contentStyle={tooltipStyle}
            cursor={{ fill: 'rgba(150,180,201,.06)' }}
            labelFormatter={(_, payload) => {
              const row = payload?.[0]?.payload as { band?: string } | undefined;
              return `Risk ${row?.band ?? ''}`;
            }}
            formatter={(value, name) => [Number(value).toLocaleString(), name === 'positives' ? 'Labeled laundering' : 'Not labeled laundering']}
          />
          <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
          <Bar dataKey="positives" stackId="risk" fill="var(--danger)" name="Labeled laundering" radius={[0, 0, 3, 3]} />
          <Bar dataKey="negatives" stackId="risk" fill="rgba(114,169,255,.5)" name="Not labeled laundering" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------- PR curve -------------------------------- */
export function PrCurveChart({
  data,
  height = 250,
}: {
  data: { selected: number; recall: number; precision: number }[];
  height?: number;
}) {
  return (
    <div style={{ width: '100%', height }} role="img" aria-label="Precision-recall curve computed over the supplied top-alert cohort">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: -14 }}>
          <defs>
            <linearGradient id="pr-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.32} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={gridStroke} />
          <XAxis
            type="number"
            dataKey="recall"
            domain={[0, 1]}
            tickFormatter={(value) => `${Math.round(Number(value) * 100)}%`}
            tick={tickStyle}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            domain={[0, 1]}
            tickFormatter={(value) => `${Math.round(Number(value) * 100)}%`}
            tick={tickStyle}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value, name) => [
              `${(Number(value) * 100).toFixed(1)}%`,
              name === 'precision' ? 'Precision' : 'Recall',
            ]}
            labelFormatter={(value) => `Cohort recall ${(Number(value) * 100).toFixed(1)}%`}
          />
          <Area
            type="monotone"
            dataKey="precision"
            stroke="var(--accent)"
            strokeWidth={2.2}
            fill="url(#pr-fill)"
            dot={false}
            activeDot={{ r: 4, fill: 'var(--accent)' }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------- ROC curve ------------------------------- */
export function RocCurveChart({
  data,
  height = 250,
}: {
  data: { fpr: number; tpr: number }[];
  height?: number;
}) {
  return (
    <div style={{ width: '100%', height }} role="img" aria-label="ROC curve computed over the supplied top-alert cohort with chance diagonal">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: -14 }}>
          <CartesianGrid stroke={gridStroke} />
          <XAxis
            type="number"
            dataKey="fpr"
            domain={[0, 1]}
            tickFormatter={(value) => `${Math.round(Number(value) * 100)}%`}
            tick={tickStyle}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            domain={[0, 1]}
            tickFormatter={(value) => `${Math.round(Number(value) * 100)}%`}
            tick={tickStyle}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value, name) => [
              `${(Number(value) * 100).toFixed(1)}%`,
              name === 'tpr' ? 'True positive rate' : 'False positive rate',
            ]}
            labelFormatter={(value) => `Cohort FPR ${(Number(value) * 100).toFixed(1)}%`}
          />
          <ReferenceLine
            segment={[
              { x: 0, y: 0 },
              { x: 1, y: 1 },
            ]}
            stroke="rgba(150,180,201,.35)"
            strokeDasharray="4 4"
          />
          <Line
            type="monotone"
            dataKey="tpr"
            stroke="var(--accent-blue)"
            strokeWidth={2.2}
            dot={false}
            activeDot={{ r: 4, fill: 'var(--accent-blue)' }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* --------------------------- threshold explorer -------------------------- */
export function ThresholdSweepChart({
  sweep,
  activeThreshold,
  height = 230,
}: {
  sweep: ThresholdMetrics[];
  activeThreshold: number;
  height?: number;
}) {
  const data = sweep.map((row) => ({
    threshold: row.threshold,
    precision: row.precision ?? 0,
    recall: row.recall ?? 0,
    f1: row.f1 ?? 0,
    selected: row.selected,
  }));
  return (
    <div style={{ width: '100%', height }} role="img" aria-label="Precision, recall and F1 against risk threshold over the supplied alert cohort">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: -16 }}>
          <CartesianGrid stroke={gridStroke} />
          <XAxis
            dataKey="threshold"
            type="number"
            domain={['dataMin', 'dataMax']}
            tickFormatter={(value) => Number(value).toFixed(1)}
            tick={tickStyle}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            domain={[0, 1]}
            tickFormatter={(value) => `${Math.round(Number(value) * 100)}%`}
            tick={tickStyle}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(value) => `Threshold ${Number(value).toFixed(2)}`}
            formatter={(value, name) => [`${(Number(value) * 100).toFixed(1)}%`, String(name).toUpperCase()]}
          />
          <Legend wrapperStyle={legendStyle} iconType="plainline" iconSize={16} />
          <ReferenceLine x={activeThreshold} stroke="var(--accent)" strokeOpacity={0.45} strokeDasharray="3 3" />
          <Line type="monotone" dataKey="precision" name="Precision" stroke="var(--accent)" strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="recall" name="Recall" stroke="var(--warn)" strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="f1" name="F1" stroke="var(--accent-blue)" strokeWidth={1.8} strokeDasharray="4 4" dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* -------------------------- monitoring drift bar ------------------------- */
export function DriftPsiChart({
  numeric,
  categorical,
  height = 230,
}: {
  numeric: DriftNumericRow[];
  categorical: DriftCategoricalRow[];
  height?: number;
}) {
  const rows = [
    ...numeric
      .filter((row) => row.available && row.psi !== null)
      .map((row) => ({ label: row.label.replace(' (UTC)', ''), psi: row.psi as number, kind: 'numeric' })),
    ...categorical
      .filter((row) => row.available && row.psi !== null)
      .map((row) => ({ label: row.label.replace(' (top 7 + Other)', ''), psi: row.psi as number, kind: 'categorical' })),
  ];
  if (!rows.length) {
    return <p className="t-sm text-[var(--muted)]">Drift is unavailable for these windows.</p>;
  }
  const maxValue = Math.max(0.35, ...rows.map((row) => row.psi)) * 1.12;
  return (
    <div style={{ width: '100%', height }} role="img" aria-label="Population Stability Index by observable field between baseline and comparison window">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 22, bottom: 4, left: 4 }}>
          <CartesianGrid stroke={gridStroke} horizontal={false} />
          <XAxis type="number" domain={[0, maxValue]} tick={tickStyle} tickLine={false} axisLine={false} tickFormatter={(v) => Number(v).toFixed(2)} />
          <YAxis type="category" dataKey="label" width={128} tick={tickStyle} tickLine={false} axisLine={false} />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value) => [Number(value).toFixed(3), 'PSI']}
            cursor={{ fill: 'rgba(150,180,201,.06)' }}
          />
          <Bar dataKey="psi" radius={[0, 4, 4, 0]} barSize={15}>
            {rows.map((row) => (
              <Cell
                key={row.label}
                fill={
                  row.psi >= 0.25
                    ? 'var(--danger)'
                    : row.psi >= 0.1
                      ? 'var(--warn)'
                      : 'rgba(62,230,205,.72)'
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------- feedback decision bars ------------------------ */
export function DecisionBars({
  values,
}: {
  values: { label: string; value: number; color: string }[];
}) {
  const total = values.reduce((sum, item) => sum + item.value, 0);
  return (
    <div className="space-y-3">
      {values.map((item) => {
        const pct = total ? (item.value / total) * 100 : 0;
        return (
          <div key={item.label}>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <span className="t-sm text-[var(--text-2)]">{item.label}</span>
              <span className="tabular text-sm text-[var(--text)]">
                {item.value.toLocaleString()} <span className="text-[var(--faint)]">· {pct.toFixed(1)}%</span>
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[rgba(150,180,201,.12)]" aria-hidden="true">
              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: item.color }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
