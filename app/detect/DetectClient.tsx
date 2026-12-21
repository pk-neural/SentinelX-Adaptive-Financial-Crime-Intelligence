'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Download, Filter, GitBranch, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { AlertDrawer } from '@/components/AlertDrawer';
import { EmptyState, ErrorPanel, Pagination, PageIntro, Skeleton, TableSkeleton } from '@/components/ui';
import { buildQuery, triggerDownload } from '@/lib/api';
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  formatTimestamp,
  riskBadgeClass,
  shortAccount,
} from '@/lib/format';
import { useApi, useDebouncedValue } from '@/lib/hooks';
import type { AlertListResponse, Facets } from '@/lib/types';

interface Filters {
  q: string;
  from_bank: string;
  to_bank: string;
  payment_format: string;
  priority: string;
  date_from: string;
  date_to: string;
  risk_min: string;
  risk_max: string;
  sort: string;
  page: number;
}

const EMPTY_FILTERS: Filters = {
  q: '',
  from_bank: '',
  to_bank: '',
  payment_format: '',
  priority: '',
  date_from: '',
  date_to: '',
  risk_min: '',
  risk_max: '',
  sort: 'risk_desc',
  page: 1,
};

const SORTS = [
  { value: 'risk_desc', label: 'Risk score: highest first' },
  { value: 'risk_asc', label: 'Risk score: lowest first' },
  { value: 'time_desc', label: 'Time: newest first' },
  { value: 'time_asc', label: 'Time: oldest first' },
  { value: 'amount_desc', label: 'Amount paid: largest first' },
  { value: 'amount_asc', label: 'Amount paid: smallest first' },
];

function parseFilters(params: URLSearchParams): Filters {
  return {
    q: params.get('q') ?? '',
    from_bank: params.get('from_bank') ?? '',
    to_bank: params.get('to_bank') ?? '',
    payment_format: params.get('payment_format') ?? '',
    priority: params.get('priority') ?? '',
    date_from: params.get('date_from') ?? '',
    date_to: params.get('date_to') ?? '',
    risk_min: params.get('risk_min') ?? '',
    risk_max: params.get('risk_max') ?? '',
    sort: params.get('sort') ?? 'risk_desc',
    page: Math.max(1, Number(params.get('page') ?? '1') || 1),
  };
}

function toQuery(filters: Filters): string {
  const params: Record<string, string | number | null | undefined> = {
    q: filters.q.trim() || undefined,
    from_bank: filters.from_bank || undefined,
    to_bank: filters.to_bank || undefined,
    payment_format: filters.payment_format || undefined,
    priority: filters.priority || undefined,
    date_from: filters.date_from || undefined,
    date_to: filters.date_to || undefined,
    risk_min: filters.risk_min || undefined,
    risk_max: filters.risk_max || undefined,
    sort: filters.sort !== 'risk_desc' ? filters.sort : undefined,
    page: filters.page > 1 ? filters.page : undefined,
  };
  return buildQuery(params).replace(/^\?/, '');
}

function activeCount(filters: Filters): number {
  let count = 0;
  if (filters.q.trim()) count += 1;
  if (filters.from_bank) count += 1;
  if (filters.to_bank) count += 1;
  if (filters.payment_format) count += 1;
  if (filters.priority) count += 1;
  if (filters.date_from) count += 1;
  if (filters.date_to) count += 1;
  if (filters.risk_min) count += 1;
  if (filters.risk_max) count += 1;
  return count;
}

export default function DetectClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const spKey = searchParams.toString();

  const [filters, setFilters] = useState<Filters>(() => parseFilters(new URLSearchParams(spKey)));
  const [searchText, setSearchText] = useState(filters.q);
  const [showFilters, setShowFilters] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const lastPushed = useRef(spKey);
  const debouncedSearch = useDebouncedValue(searchText, 320);

  useEffect(() => {
    if (spKey !== lastPushed.current) {
      const next = parseFilters(new URLSearchParams(spKey));
      lastPushed.current = spKey;
      setFilters(next);
      setSearchText(next.q);
    }
  }, [spKey]);

  const pushFilters = useCallback(
    (next: Filters) => {
      const qs = toQuery(next);
      if (qs === lastPushed.current) return;
      lastPushed.current = qs;
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router]
  );

  const update = useCallback(
    (patch: Partial<Filters>, opts: { resetPage?: boolean } = {}) => {
      setFilters((current) => {
        const next: Filters = { ...current, ...patch };
        if (opts.resetPage !== false) next.page = 1;
        if (patch.priority !== undefined) next.priority = patch.priority;
        pushFilters(next);
        return next;
      });
    },
    [pushFilters]
  );

  useEffect(() => {
    if (debouncedSearch === filters.q) return;
    const timer = window.setTimeout(() => update({ q: debouncedSearch }), 0);
    return () => window.clearTimeout(timer);
  }, [debouncedSearch, filters.q, update]);

  const facetsState = useApi<Facets>('/api/alerts/facets');

  const listQuery = useMemo(
    () =>
      buildQuery({
        q: filters.q.trim() || undefined,
        from_bank: filters.from_bank || undefined,
        to_bank: filters.to_bank || undefined,
        payment_format: filters.payment_format || undefined,
        priority: filters.priority || undefined,
        date_from: filters.date_from || undefined,
        date_to: filters.date_to || undefined,
        risk_min: filters.risk_min || undefined,
        risk_max: filters.risk_max || undefined,
        sort: filters.sort,
        page: filters.page,
        page_size: 25,
      }),
    [filters]
  );
  const listState = useApi<AlertListResponse>(`/api/alerts${listQuery}`);
  const data = listState.data;

  const clearAll = () => {
    setSearchText('');
    lastPushed.current = '';
    setFilters(EMPTY_FILTERS);
    router.replace(pathname, { scroll: false });
  };

  const exportUrl = `/api/alerts/export${buildQuery({
    q: filters.q.trim() || undefined,
    from_bank: filters.from_bank || undefined,
    to_bank: filters.to_bank || undefined,
    payment_format: filters.payment_format || undefined,
    priority: filters.priority || undefined,
    date_from: filters.date_from || undefined,
    date_to: filters.date_to || undefined,
    risk_min: filters.risk_min || undefined,
    risk_max: filters.risk_max || undefined,
    sort: filters.sort,
  })}`;

  const count = activeCount(filters);
  const dateError =
    filters.date_from && filters.date_to && filters.date_from > filters.date_to
      ? 'The start date falls after the end date. Adjust one of them.'
      : null;
  const riskError =
    filters.risk_min && filters.risk_max && Number(filters.risk_min) > Number(filters.risk_max)
      ? 'Minimum risk is above maximum risk.'
      : null;

  const filtersPanel = (
    <div className="panel p-4 sm:p-5" aria-label="Alert filters">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="t-h3 flex items-center gap-2 text-[var(--text)]">
          <SlidersHorizontal size={15} className="text-[var(--accent)]" aria-hidden="true" />
          Filters
        </h2>
        {count > 0 ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearAll}>
            <RotateCcw size={13} aria-hidden="true" /> Clear ({count})
          </button>
        ) : null}
      </div>

      <div className="space-y-4">
        <label className="block">
          <span className="field-label">Search</span>
          <span className="relative block">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--faint)]" aria-hidden="true" />
            <input
              className="field-input pl-9"
              value={searchText}
              maxLength={120}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Alert ID, account, bank"
            />
          </span>
        </label>

        <fieldset>
          <legend className="field-label">Priority band</legend>
          <div className="flex flex-wrap gap-1.5">
            {[
              { value: '', label: 'All' },
              { value: 'high', label: 'High ≥ 99.0' },
              { value: 'medium', label: 'Medium 97–99' },
              { value: 'low', label: 'Low < 97.0' },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                className="chip"
                data-active={filters.priority === option.value}
                aria-pressed={filters.priority === option.value}
                onClick={() => update({ priority: option.value })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="field-label">Risk score presets</legend>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className="chip"
              data-active={filters.risk_min === '99' && !filters.risk_max}
              onClick={() => update(filters.risk_min === '99' && !filters.risk_max ? { risk_min: '', risk_max: '' } : { risk_min: '99', risk_max: '' })}
            >
              Score ≥ 99
            </button>
            <button
              type="button"
              className="chip"
              data-active={filters.risk_min === '97' && !filters.risk_max}
              onClick={() => update(filters.risk_min === '97' && !filters.risk_max ? { risk_min: '', risk_max: '' } : { risk_min: '97', risk_max: '' })}
            >
              Score ≥ 97
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="block">
              <span className="t-micro mb-1 block text-[var(--faint)]">Min score</span>
              <input
                className="field-input"
                type="number"
                inputMode="decimal"
                min={95}
                max={100}
                step={0.01}
                value={filters.risk_min}
                onChange={(event) => update({ risk_min: event.target.value })}
                placeholder="95.65"
              />
            </label>
            <label className="block">
              <span className="t-micro mb-1 block text-[var(--faint)]">Max score</span>
              <input
                className="field-input"
                type="number"
                inputMode="decimal"
                min={95}
                max={100}
                step={0.01}
                value={filters.risk_max}
                onChange={(event) => update({ risk_max: event.target.value })}
                placeholder="99.98"
              />
            </label>
          </div>
        </fieldset>

        <label className="block">
          <span className="field-label">From bank</span>
          <select className="field-select" value={filters.from_bank} onChange={(event) => update({ from_bank: event.target.value })}>
            <option value="">All sending banks</option>
            {facetsState.data?.banks_from.map((bank) => (
              <option key={bank} value={bank}>
                {bank}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="field-label">To bank</span>
          <select className="field-select" value={filters.to_bank} onChange={(event) => update({ to_bank: event.target.value })}>
            <option value="">All receiving banks</option>
            {facetsState.data?.banks_to.map((bank) => (
              <option key={bank} value={bank}>
                {bank}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="field-label">Payment format</span>
          <select className="field-select" value={filters.payment_format} onChange={(event) => update({ payment_format: event.target.value })}>
            <option value="">All formats</option>
            {facetsState.data?.payment_formats.map((format) => (
              <option key={format} value={format}>
                {format} ({formatNumber(facetsState.data?.payment_format_counts[format]?.total ?? 0)})
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="field-label">Date from</span>
            <input
              className="field-input"
              type="date"
              value={filters.date_from}
              min="2022-09-09"
              max="2022-09-18"
              onChange={(event) => update({ date_from: event.target.value })}
            />
          </label>
          <label className="block">
            <span className="field-label">Date to</span>
            <input
              className="field-input"
              type="date"
              value={filters.date_to}
              min="2022-09-09"
              max="2022-09-18"
              onChange={(event) => update({ date_to: event.target.value })}
            />
          </label>
        </div>
        {facetsState.data ? (
          <p className="t-micro text-[var(--faint)]">
            Supplied window: {facetsState.data.date_min.slice(0, 10)} to {facetsState.data.date_max.slice(0, 10)}
          </p>
        ) : null}
        {dateError ? (
          <p className="field-error" role="alert">
            {dateError}
          </p>
        ) : null}
        {riskError ? (
          <p className="field-error" role="alert">
            {riskError}
          </p>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="page-wrap">
      <PageIntro
        eyebrow="Module 01 · Detection"
        title="Detection queue"
        description="All 2,000 supplied top-alert transactions, ranked by the model's risk score. Filter, inspect the evidence, and record a human decision without leaving the queue."
        actions={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!data || data.total === 0 || Boolean(dateError || riskError)}
              onClick={() => triggerDownload(exportUrl, 'sentinelx_alerts_export.csv')}
            >
              <Download size={15} aria-hidden="true" /> Export CSV
            </button>
            <Link href="/connect/" className="btn btn-primary">
              <GitBranch size={15} aria-hidden="true" /> Open Connect
            </Link>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
        {[
          { label: 'Matching alerts', value: data ? formatNumber(data.summary.count) : null },
          { label: 'Supplied positives', value: data ? formatNumber(data.summary.positives) : null },
          { label: 'Supplied label rate', value: data ? formatPercent(data.summary.label_rate) : null },
          { label: 'Average risk score', value: data ? (data.summary.avg_risk !== null ? data.summary.avg_risk.toFixed(2) : '—') : null },
          { label: 'Total amount paid', value: data ? formatCurrency(data.summary.total_amount, { compact: true }) : null },
        ].map((item) => (
          <div key={item.label} className="panel px-3.5 py-3">
            <p className="t-micro text-[var(--faint)]">{item.label}</p>
            {item.value === null ? (
              <Skeleton className="mt-2 h-6 w-20" />
            ) : (
              <p className="display-num mt-1 text-[1.35rem] leading-none text-[var(--text)]">{item.value}</p>
            )}
          </div>
        ))}
      </div>

      <div className="mb-3 flex items-center justify-between gap-2 xl:hidden">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setShowFilters((value) => !value)}
          aria-expanded={showFilters}
          aria-controls="detect-filters"
        >
          {showFilters ? <X size={14} aria-hidden="true" /> : <Filter size={14} aria-hidden="true" />}
          {showFilters ? 'Hide filters' : 'Show filters'}
          {count > 0 ? <span className="badge badge-accent">{count}</span> : null}
        </button>
        <span className="t-micro text-[var(--faint)]">{data ? `${formatNumber(data.total)} results` : 'Loading…'}</span>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_minmax(0,1fr)] xl:gap-5">
        <aside id="detect-filters" className={`${showFilters ? 'block' : 'hidden'} xl:block`}>
          <div className="xl:sticky xl:top-[84px]">{filtersPanel}</div>
        </aside>

        <section className="min-w-0" aria-label="Alert results">
          <div className="panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2">
                <h2 className="t-h3 text-[var(--text)]">Ranked alerts</h2>
                {data ? <span className="badge badge-accent tabular">{formatNumber(data.total)}</span> : null}
              </div>
              <label className="flex items-center gap-2">
                <span className="t-micro text-[var(--faint)]">Sort</span>
                <select
                  className="field-select min-h-[36px]! w-auto! py-1.5! text-[0.8rem]"
                  value={filters.sort}
                  onChange={(event) => update({ sort: event.target.value })}
                >
                  {SORTS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {listState.loading && !data ? (
              <TableSkeleton rows={10} />
            ) : listState.error ? (
              <div className="p-5">
                <ErrorPanel message={listState.error} onRetry={listState.reload} title="Alerts could not be loaded" />
              </div>
            ) : data && data.items.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={<Search size={20} aria-hidden="true" />}
                  title="No alerts match these filters"
                  description={
                    dateError || riskError
                      ? 'Fix the filter values highlighted on the left, then try again.'
                      : 'Widen the date range, lower the minimum risk score, or clear the filters to see the full 2,000-alert cohort.'
                  }
                  action={
                    count > 0 ? (
                      <button type="button" className="btn btn-primary btn-sm" onClick={clearAll}>
                        <RotateCcw size={14} aria-hidden="true" /> Clear all filters
                      </button>
                    ) : undefined
                  }
                />
              </div>
            ) : data ? (
              <>
                <ul className="divide-y divide-[var(--line)] md:hidden" aria-label="Ranked alerts" aria-busy={listState.loading}>
                  {data.items.map((alert) => (
                    <li key={alert.id}>
                      <button
                        type="button"
                        className={`flex w-full flex-col gap-1.5 px-4 py-3 text-left ${selectedId === alert.id ? 'bg-[var(--accent-soft)]' : ''}`}
                        onClick={() => setSelectedId(alert.id)}
                        aria-label={`Open alert ${alert.id}`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="mono-id link-accent font-semibold">{alert.id}</span>
                          <span className={riskBadgeClass(alert.risk_category)}>{alert.risk_score.toFixed(2)}</span>
                        </span>
                        <span className="block break-all text-[0.78rem] text-[var(--text-2)]">
                          {alert.sender_account} <span className="text-[var(--faint)]">→</span> {alert.receiver_account}
                        </span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.75rem] text-[var(--muted)]">
                          <span>{alert.payment_format}</span>
                          <span>·</span>
                          <span className="tabular">{formatCurrency(alert.amount_paid, { compact: true })}</span>
                          <span>·</span>
                          <span>{formatTimestamp(alert.timestamp, { short: true })}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className={alert.is_laundering === 1 ? 'badge badge-high' : 'badge badge-low'}>
                            {alert.is_laundering === 1 ? 'Laundering' : 'Not labeled'}
                          </span>
                          <span className="text-[0.72rem] text-[var(--faint)]">Rank #{alert.rank}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="table-wrap hidden md:block">
                  <table className="data-table min-w-[620px]">
                    <thead>
                      <tr>
                        <th scope="col">Alert</th>
                        <th scope="col">Time (UTC)</th>
                        <th scope="col">Flow</th>
                        <th scope="col" className="hidden 2xl:table-cell">
                          Format
                        </th>
                        <th scope="col" className="num">
                          Amount paid
                        </th>
                        <th scope="col" className="num">
                          Risk
                        </th>
                        <th scope="col">Supplied label</th>
                        <th scope="col" className="num">
                          Rank
                        </th>
                      </tr>
                    </thead>
                    <tbody aria-busy={listState.loading}>
                      {data.items.map((alert) => (
                        <tr
                          key={alert.id}
                          className={`cursor-pointer ${selectedId === alert.id ? 'bg-[var(--accent-soft)]' : ''}`}
                          onClick={() => setSelectedId(alert.id)}
                        >
                          <td>
                            <button
                              type="button"
                              className="mono-id link-accent text-left font-semibold"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedId(alert.id);
                              }}
                              aria-label={`Open alert ${alert.id}`}
                            >
                              {alert.id}
                            </button>
                          </td>
                          <td className="whitespace-nowrap text-[var(--muted)]">{formatTimestamp(alert.timestamp, { short: true })}</td>
                          <td>
                            <div className="mono-id text-[0.76rem] text-[var(--text-2)]">
                              {shortAccount(alert.sender_account, 11)} <span className="text-[var(--faint)]">→</span>{' '}
                              {shortAccount(alert.receiver_account, 11)}
                            </div>
                            <div className="t-micro text-[var(--faint)]">
                              {alert.from_bank} → {alert.to_bank}
                            </div>
                          </td>
                          <td className="hidden whitespace-nowrap text-[var(--muted)] 2xl:table-cell">{alert.payment_format}</td>
                          <td className="num tabular whitespace-nowrap">{formatCurrency(alert.amount_paid, { compact: true })}</td>
                          <td className="num">
                            <span className={riskBadgeClass(alert.risk_category)}>{alert.risk_score.toFixed(2)}</span>
                          </td>
                          <td>
                            <span className={alert.is_laundering === 1 ? 'badge badge-high' : 'badge badge-low'}>
                              {alert.is_laundering === 1 ? 'Laundering' : 'Not labeled'}
                            </span>
                          </td>
                          <td className="num tabular text-[var(--muted)]">#{alert.rank}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-[var(--line)] px-3 py-2 sm:px-5">
                  <Pagination
                    page={data.page}
                    totalPages={data.total_pages}
                    total={data.total}
                    pageSize={data.page_size}
                    onPage={(page) => update({ page }, { resetPage: false })}
                  />
                </div>
              </>
            ) : null}
          </div>

          <p className="t-micro mt-3 text-[var(--faint)]">
            Supplied labels come from the dataset&apos;s <span className="mono-id">Is Laundering</span> column. Risk scores are the model scores as
            supplied in the top-alert cohort (95.65–99.98). A human review is stored separately and never overwrites the supplied label.
          </p>
        </section>
      </div>

      <AlertDrawer alertId={selectedId} onClose={() => setSelectedId(null)} onChanged={listState.reload} />
    </div>
  );
}

export function DetectLoading() {
  return (
    <div className="page-wrap space-y-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-2/3" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Skeleton className="h-[420px] w-full" />
        <div className="panel">
          <TableSkeleton rows={8} />
        </div>
      </div>
    </div>
  );
}
