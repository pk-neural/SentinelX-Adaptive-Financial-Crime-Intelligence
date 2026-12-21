'use client';

import { FormEvent, useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Bot,
  Clock,
  CornerDownRight,
  Download,
  FileText,
  GitBranch,
  Network,
  Route,
  Search,
  Send,
  Share2,
  ShieldAlert,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AlertDrawer } from '@/components/AlertDrawer';
import { GraphCanvas } from '@/components/GraphCanvas';
import {
  DataGrid,
  EmptyState,
  ErrorPanel,
  InfoNote,
  KpiCard,
  PageIntro,
  SectionHeader,
  Skeleton,
  SkeletonPanel,
  Spinner,
  Tabs,
} from '@/components/ui';
import { apiFetch, apiSend, buildQuery, triggerDownload } from '@/lib/api';
import {
  formatCurrency,
  formatNumber,
  formatPercent,
  formatTimestamp,
  riskBadgeClass,
  shortAccount,
} from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type {
  AssistantResponse,
  Cycle,
  EntityResponse,
  GraphEdge,
  GraphResponse,
  InvestigationResponse,
} from '@/lib/types';

interface CyclesResponse {
  cycles: Cycle[];
  count: number;
  scope_note: string;
  verified_complete: boolean;
}

interface PathResponse {
  source: string;
  target: string;
  found: boolean;
  hops: number | null;
  nodes: string[];
  edges: (GraphEdge & { present?: boolean })[];
  note: string;
}

const HOPS_OPTIONS = [1, 2, 3];
const NODE_OPTIONS = [60, 120, 240, 400];

export function ConnectLoading() {
  return (
    <div className="page-wrap space-y-5">
      <Skeleton className="h-9 w-80" />
      <Skeleton className="h-4 w-2/3" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <Skeleton key={item} className="h-28 w-full" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <SkeletonPanel rows={10} height={520} />
        <SkeletonPanel rows={8} />
      </div>
    </div>
  );
}

function CycleCard({ cycle, onFocus }: { cycle: Cycle; onFocus: (account: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="panel-flat p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono-id text-[0.82rem] text-[var(--accent)]">{cycle.id}</span>
            <span className="badge badge-blue">{cycle.length}-account loop</span>
            {cycle.complete ? <span className="badge badge-accent">Complete</span> : <span className="badge badge-medium">Partial</span>}
          </div>
          <p className="t-sm mt-2 break-all text-[var(--muted)]">
            {cycle.nodes.map((node) => shortAccount(node, 12)).join(' → ')} → {shortAccount(cycle.nodes[0], 12)}
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? 'Hide edges' : 'Show edges'}
        </button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div>
          <p className="t-micro text-[var(--muted)]">Volume</p>
          <p className="tabular t-sm text-[var(--text)]">{formatCurrency(cycle.amount_total)}</p>
        </div>
        <div>
          <p className="t-micro text-[var(--muted)]">Transactions</p>
          <p className="tabular t-sm text-[var(--text)]">{formatNumber(cycle.tx_count)}</p>
        </div>
        <div>
          <p className="t-micro text-[var(--muted)]">Peak risk</p>
          <p className="tabular t-sm text-[var(--text)]">{cycle.max_risk !== null ? cycle.max_risk.toFixed(2) : '—'}</p>
        </div>
        <div>
          <p className="t-micro text-[var(--muted)]">Window</p>
          <p className="tabular t-sm text-[var(--text)]">
            {cycle.first_seen ? formatTimestamp(cycle.first_seen, { short: true }) : '—'}
          </p>
        </div>
      </div>
      {open ? (
        <div className="table-wrap mt-3">
          <table className="data-table compact">
            <thead>
              <tr>
                <th>From</th>
                <th>To</th>
                <th className="num">Tx</th>
                <th className="num">Amount</th>
                <th className="num">Max risk</th>
              </tr>
            </thead>
            <tbody>
              {cycle.edges.map((edge, index) => (
                <tr key={`${edge.source}-${edge.target}-${index}`}>
                  <td>
                    <button type="button" className="link-accent mono-id" onClick={() => onFocus(edge.source)}>
                      {shortAccount(edge.source, 12)}
                    </button>
                  </td>
                  <td>
                    <button type="button" className="link-accent mono-id" onClick={() => onFocus(edge.target)}>
                      {shortAccount(edge.target, 12)}
                    </button>
                  </td>
                  <td className="num">{formatNumber(edge.tx_count)}</td>
                  <td className="num">{formatCurrency(edge.total_amt)}</td>
                  <td className="num">{edge.max_risk !== null ? edge.max_risk.toFixed(2) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {cycle.evidence_alert_ids?.length ? (
        <p className="t-micro mt-3 text-[var(--muted)]">
          Evidence alerts:{' '}
          {cycle.evidence_alert_ids.slice(0, 6).map((id, index) => (
            <span key={id}>
              {index > 0 ? ', ' : ''}
              <Link className="link-accent mono-id" href={`/detect/?q=${encodeURIComponent(id)}`}>
                {id}
              </Link>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

function NetworkTab({
  alertId,
  focusParam,
  onParams,
}: {
  alertId: string | null;
  focusParam: string | null;
  onParams: (patch: Record<string, string | null>) => void;
}) {
  const investigation = useApi<InvestigationResponse>(alertId ? `/api/investigation/${encodeURIComponent(alertId)}` : null);
  const cyclesState = useApi<CyclesResponse>('/api/graph/cycles');
  const analytics = useApi<{
    node_count: number;
    edge_count: number;
    weak_component_count: number;
    largest_component_share: number;
    cycle_count: number;
    cycle_node_count: number;
  }>('/api/graph/analytics');

  const [focusInput, setFocusInput] = useState(focusParam ?? '');
  const [hops, setHops] = useState(2);
  const [maxNodes, setMaxNodes] = useState(120);
  const [minRisk, setMinRisk] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerAlert, setDrawerAlert] = useState<string | null>(null);
  const [pathSource, setPathSource] = useState(focusParam ?? '');
  const [pathTarget, setPathTarget] = useState('');
  const [pathResult, setPathResult] = useState<PathResponse | null>(null);
  const [pathError, setPathError] = useState<string | null>(null);
  const [pathLoading, setPathLoading] = useState(false);

  const alertAccounts = useMemo(() => {
    const alert = investigation.data?.alert;
    if (!alert) return null;
    return { sender: alert.sender_account, receiver: alert.receiver_account };
  }, [investigation.data]);

  const effectiveFocus = focusInput.trim() || alertAccounts?.sender || (alertId ? null : null);
  const graphPath = useMemo(
    () =>
      `/api/graph${buildQuery({
        focus: effectiveFocus,
        hops,
        max_nodes: maxNodes,
        min_risk: minRisk ? Number(minRisk) : null,
      })}`,
    [effectiveFocus, hops, maxNodes, minRisk]
  );
  const graphState = useApi<GraphResponse>(graphPath);
  const entityState = useApi<EntityResponse>(
    selectedId ? `/api/graph/entities/${encodeURIComponent(selectedId)}` : null
  );

  const graph = graphState.data;
  const entity = entityState.data;

  const selectNode = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) setPathSource((prev) => prev || id);
  }, []);

  const submitFocus = useCallback(
    (event?: FormEvent) => {
      event?.preventDefault();
      const value = focusInput.trim().toUpperCase();
      onParams({ account: value || null, alert: value ? null : alertId });
    },
    [alertId, focusInput, onParams]
  );

  const focusAccount = useCallback(
    (account: string) => {
      setFocusInput(account);
      onParams({ account, alert: null });
      setSelectedId(account);
    },
    [onParams]
  );

  async function runPath(event: FormEvent) {
    event.preventDefault();
    const source = pathSource.trim().toUpperCase();
    const target = pathTarget.trim().toUpperCase();
    if (source.length < 3 || target.length < 3) {
      setPathError('Enter two account identifiers (at least 3 characters each).');
      return;
    }
    setPathLoading(true);
    setPathError(null);
    setPathResult(null);
    try {
      const result = await apiFetch<PathResponse>(
        `/api/graph/path${buildQuery({ source, target, max_hops: 6 })}`
      );
      setPathResult(result);
    } catch (err) {
      setPathError(err instanceof Error ? err.message : 'Path search failed.');
    } finally {
      setPathLoading(false);
    }
  }

  const sortedNodes = useMemo(() => {
    if (!graph) return [];
    return [...graph.nodes].sort((a, b) => {
      if (a.on_cycle !== b.on_cycle) return a.on_cycle ? -1 : 1;
      return b.degree - a.degree;
    });
  }, [graph]);

  const activeAlertEdge =
    alertId && investigation.data
      ? { source: investigation.data.alert.sender_account, target: investigation.data.alert.receiver_account }
      : null;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Graph nodes"
          value={analytics.data ? formatNumber(analytics.data.node_count) : '—'}
          sub={analytics.data ? `${formatNumber(analytics.data.weak_component_count)} connected components` : 'Account entities in verified graph'}
          icon={<Network size={17} aria-hidden="true" />}
        />
        <KpiCard
          label="Directed edges"
          value={analytics.data ? formatNumber(analytics.data.edge_count) : '—'}
          sub="Account-to-account flows reconciled with alerts"
          icon={<Share2 size={17} aria-hidden="true" />}
        />
        <KpiCard
          label="Verified cycles"
          value={analytics.data ? formatNumber(analytics.data.cycle_count) : '—'}
          sub={analytics.data ? `${formatNumber(analytics.data.cycle_node_count)} accounts sit on a loop` : 'Supplied cycle samples'}
          tone="warn"
          icon={<GitBranch size={17} aria-hidden="true" />}
        />
        <KpiCard
          label="Largest component"
          value={analytics.data ? formatPercent(analytics.data.largest_component_share, { digits: 1 }) : '—'}
          sub="Share of accounts in the main connected component"
        />
      </div>

      {alertId ? (
        <div className="panel-flat flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="eyebrow mb-1">Alert context</p>
            {investigation.loading && !investigation.data ? (
              <p className="t-sm text-[var(--muted)]">Loading alert {alertId}…</p>
            ) : investigation.data ? (
              <p className="t-sm text-[var(--text)]">
                <span className="mono-id text-[var(--accent)]">{investigation.data.alert.id}</span> ·{' '}
                {formatCurrency(investigation.data.alert.amount_paid)} · {shortAccount(investigation.data.alert.sender_account)} →{' '}
                {shortAccount(investigation.data.alert.receiver_account)} ·{' '}
                <span className={`badge ${riskBadgeClass(investigation.data.triage.category)}`}>
                  Risk {investigation.data.alert.risk_score.toFixed(2)}
                </span>
              </p>
            ) : (
              <p className="t-sm text-[var(--danger)]">{investigation.error ?? 'Alert not found.'}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {alertAccounts ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setFocusInput(alertAccounts.sender);
                    onParams({ account: alertAccounts.sender, alert: alertId });
                  }}
                >
                  Focus sender
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setFocusInput(alertAccounts.receiver);
                    onParams({ account: alertAccounts.receiver, alert: alertId });
                  }}
                >
                  Focus receiver
                </button>
              </>
            ) : null}
            <Link href={`/detect/?q=${encodeURIComponent(alertId)}`} className="btn btn-ghost btn-sm">
              Back to queue
            </Link>
          </div>
        </div>
      ) : null}

      <form className="panel p-4 sm:p-5" onSubmit={submitFocus}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))_auto] md:items-end">
          <div>
            <label htmlFor="connect-account" className="field-label">
              Focus account
            </label>
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--faint)]" aria-hidden="true" />
              <input
                id="connect-account"
                className="field-input mono-id pl-9 uppercase"
                placeholder="e.g. 812D1AC00"
                value={focusInput}
                onChange={(event) => setFocusInput(event.target.value.toUpperCase())}
                maxLength={40}
              />
            </div>
          </div>
          <div>
            <label htmlFor="connect-hops" className="field-label">
              Hops
            </label>
            <select id="connect-hops" className="field-select" value={hops} onChange={(event) => setHops(Number(event.target.value))}>
              {HOPS_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value} hop{value > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="connect-max" className="field-label">
              Max nodes
            </label>
            <select id="connect-max" className="field-select" value={maxNodes} onChange={(event) => setMaxNodes(Number(event.target.value))}>
              {NODE_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="connect-risk" className="field-label">
              Min edge risk
            </label>
            <select id="connect-risk" className="field-select" value={minRisk} onChange={(event) => setMinRisk(event.target.value)}>
              <option value="">Any</option>
              <option value="80">80+</option>
              <option value="90">90+</option>
              <option value="95">95+</option>
              <option value="99">99+</option>
            </select>
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary">
              Apply
            </button>
            {focusInput || focusParam ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setFocusInput('');
                  onParams({ account: null, alert: null });
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
        <p className="field-hint mt-3">
          Without a focus account the view shows the highest-degree accounts. Click any node or account below to inspect its evidence.
        </p>
      </form>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section className="panel p-4 sm:p-5" aria-label="Transaction network">
          <SectionHeader
            title={graph?.focus ? `Network around ${shortAccount(graph.focus)}` : 'Graph overview'}
            description={
              graph
                ? `${formatNumber(graph.node_count)} nodes · ${formatNumber(graph.edge_count)} edges · ${graph.truncated ? 'truncated to fit' : 'complete view'} · ${graph.selection_note}`
                : 'Loading the verified account graph…'
            }
          />
          {graphState.error && !graph ? (
            <ErrorPanel message={graphState.error} onRetry={graphState.reload} title="Graph could not be loaded" />
          ) : graphState.loading && !graph ? (
            <SkeletonPanel rows={10} height={520} />
          ) : graph ? (
            <>
              <GraphCanvas
                nodes={graph.nodes}
                edges={graph.edges}
                focusId={graph.focus}
                alertEdge={activeAlertEdge}
                selectedId={selectedId}
                onSelect={selectNode}
                height={520}
              />
              <div className="mt-4">
                <p className="field-label">Accounts in view ({sortedNodes.length})</p>
                <div className="scroll-thin mt-2 flex max-h-36 flex-wrap gap-2 overflow-y-auto">
                  {sortedNodes.slice(0, 48).map((node) => (
                    <button
                      key={node.id}
                      type="button"
                      className="chip mono-id"
                      data-active={selectedId === node.id}
                      onClick={() => selectNode(node.id)}
                    >
                      {shortAccount(node.id, 12)}
                      <span className="t-micro text-[var(--muted)]">deg {node.degree}</span>
                      {node.on_cycle ? <span className="dot bg-[var(--warn)]" aria-label="On a cycle" /> : null}
                    </button>
                  ))}
                </div>
                {sortedNodes.length > 48 ? (
                  <p className="t-micro mt-2 text-[var(--muted)]">Showing the 48 most connected accounts of {sortedNodes.length}.</p>
                ) : null}
              </div>
            </>
          ) : null}
        </section>

        <div className="space-y-4">
          <section className="panel p-4 sm:p-5" aria-label="Account dossier">
            <SectionHeader
              title={selectedId ? `Account ${shortAccount(selectedId, 14)}` : 'Account dossier'}
              description={selectedId ? 'Verified graph and alert evidence for this account.' : 'Select a node or an account chip to open its dossier.'}
            />
            {!selectedId ? (
              <EmptyState
                icon={<Network size={20} aria-hidden="true" />}
                title="No account selected"
                description="Click a node in the graph, or choose an account from the list below the canvas."
              />
            ) : entityState.loading && !entity ? (
              <SkeletonPanel rows={8} />
            ) : entityState.error && !entity ? (
              <ErrorPanel message={entityState.error} onRetry={entityState.reload} title="Account could not be loaded" />
            ) : entity ? (
              <div className="space-y-4">
                <DataGrid
                  items={[
                    { label: 'Degree', value: formatNumber(entity.summary.degree) },
                    { label: 'Alerts', value: formatNumber(entity.summary.alert_count) },
                    { label: 'In / out tx', value: `${formatNumber(entity.summary.incoming_tx_count)} / ${formatNumber(entity.summary.outgoing_tx_count)}` },
                    { label: 'In / out volume', value: `${formatCurrency(entity.summary.incoming_amount)} / ${formatCurrency(entity.summary.outgoing_amount)}` },
                    { label: 'Peak risk', value: entity.summary.max_risk !== null ? entity.summary.max_risk.toFixed(2) : '—' },
                    { label: 'On verified cycle', value: entity.summary.on_cycle ? 'Yes' : 'No' },
                    { label: 'Counterparties', value: formatNumber(entity.summary.counterparty_count) },
                    { label: 'First / last seen', value: `${entity.summary.first_seen ? formatTimestamp(entity.summary.first_seen, { short: true }) : '—'} → ${entity.summary.last_seen ? formatTimestamp(entity.summary.last_seen, { short: true }) : '—'}` },
                  ]}
                />
                {entity.cycles.length ? (
                  <div>
                    <p className="field-label">Cycles involving this account</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {entity.cycles.map((cycle) => (
                        <span key={cycle.id} className="badge badge-medium">
                          {cycle.id} · {cycle.length} accounts
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="t-sm text-[var(--muted)]">No supplied cycle sample includes this account.</p>
                )}
                <div>
                  <p className="field-label">Alerts ({entity.alerts.length}{entity.summary.alert_count > entity.alerts.length ? ` of ${entity.summary.alert_count}` : ''})</p>
                  <div className="mt-2 space-y-1.5">
                    {entity.alerts.slice(0, 8).map((alert) => (
                      <button
                        key={alert.id}
                        type="button"
                        onClick={() => setDrawerAlert(alert.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-left transition-colors hover:border-[var(--accent)]"
                      >
                        <span className="min-w-0">
                          <span className="mono-id t-sm text-[var(--accent)]">{alert.id}</span>
                          <span className="t-micro ml-2 text-[var(--muted)]">{formatCurrency(alert.amount_paid)}</span>
                        </span>
                        <span className="tabular t-sm text-[var(--text)]">{alert.risk_score.toFixed(2)}</span>
                      </button>
                    ))}
                  </div>
                  {entity.alerts.length ? (
                    <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => setDrawerAlert(entity.alerts[0].id)}>
                      Open top alert dossier <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>

          <section className="panel p-4 sm:p-5" aria-label="Path finder">
            <SectionHeader title="Shortest path" description="Find the shortest undirected chain between two accounts (up to 6 hops)." />
            <form onSubmit={runPath} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="path-source" className="field-label">
                    Source account
                  </label>
                  <input
                    id="path-source"
                    className="field-input mono-id uppercase"
                    value={pathSource}
                    onChange={(event) => setPathSource(event.target.value.toUpperCase())}
                    placeholder="812D1AC00"
                  />
                </div>
                <div>
                  <label htmlFor="path-target" className="field-label">
                    Target account
                  </label>
                  <input
                    id="path-target"
                    className="field-input mono-id uppercase"
                    value={pathTarget}
                    onChange={(event) => setPathTarget(event.target.value.toUpperCase())}
                    placeholder="81235E8B0"
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-secondary btn-sm" disabled={pathLoading}>
                {pathLoading ? <Spinner size={14} /> : <Route size={14} aria-hidden="true" />} Find path
              </button>
            </form>
            {pathError ? (
              <p className="field-error mt-3" role="alert">
                {pathError}
              </p>
            ) : null}
            {pathResult ? (
              pathResult.found ? (
                <div className="mt-4">
                  <p className="t-sm text-[var(--muted)]">
                    {pathResult.hops} hop{pathResult.hops === 1 ? '' : 's'} found between the accounts.
                  </p>
                  <ol className="mt-2 space-y-1.5">
                    {pathResult.nodes.map((node, index) => (
                      <li key={`${node}-${index}`} className="flex items-center gap-2">
                        {index > 0 ? <CornerDownRight size={14} className="text-[var(--faint)]" aria-hidden="true" /> : null}
                        <button type="button" className="link-accent mono-id t-sm" onClick={() => selectNode(node)}>
                          {shortAccount(node, 16)}
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : (
                <p className="t-sm mt-3 text-[var(--muted)]">{pathResult.note}</p>
              )
            ) : null}
          </section>
        </div>
      </div>

      <section aria-label="Verified cycles">
        <SectionHeader
          eyebrow="Structure evidence"
          title="Verified cycle samples"
          description={cyclesState.data ? `${cyclesState.data.count} complete directed loops checked edge by edge · ${cyclesState.data.scope_note}` : 'Checking supplied cycle samples against the graph.'}
        />
        {cyclesState.loading && !cyclesState.data ? (
          <SkeletonPanel rows={6} />
        ) : cyclesState.error && !cyclesState.data ? (
          <ErrorPanel message={cyclesState.error} onRetry={cyclesState.reload} title="Cycles could not be loaded" />
        ) : cyclesState.data ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {cyclesState.data.cycles.map((cycle) => (
              <CycleCard key={cycle.id} cycle={cycle} onFocus={focusAccount} />
            ))}
          </div>
        ) : null}
      </section>

      <InfoNote tone="info" title="What this graph can and cannot show">
        Nodes are send and receive accounts from the 2,000 supplied top-alert transactions. There are no customer names, KYC records or external
        sanctions lists in the artifact, so identity resolution is limited to account and bank identifiers.
      </InfoNote>

      <AlertDrawer alertId={drawerAlert} onClose={() => setDrawerAlert(null)} />
    </div>
  );
}

function AssistantTab({ alertId }: { alertId: string | null }) {
  const [alertInput, setAlertInput] = useState(alertId ?? 'SX-0001');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<AssistantResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initial = useApi<AssistantResponse>(alertId ? `/api/assistant/${encodeURIComponent(alertId)}` : null);
  const shown = result ?? initial.data;

  async function ask(nextQuestion: string) {
    const id = alertInput.trim().toUpperCase();
    if (!id) {
      setError('Enter an alert ID to ground the answer.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await apiSend<AssistantResponse>('/api/assistant', 'POST', {
        alert_id: id,
        question: nextQuestion.trim() || null,
      });
      setResult(response);
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The assistant could not answer.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <section className="panel p-4 sm:p-5">
        <SectionHeader
          title="Evidence assistant"
          description="Answers are composed deterministically from the supplied alert and graph artifacts. No external LLM is called and every claim cites its source."
        />
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="assistant-alert" className="field-label">
              Grounding alert
            </label>
            <input
              id="assistant-alert"
              className="field-input mono-id uppercase"
              value={alertInput}
              onChange={(event) => setAlertInput(event.target.value.toUpperCase())}
              placeholder="SX-0001"
              maxLength={20}
            />
          </div>
          <div>
            <label htmlFor="assistant-question" className="field-label">
              Question (optional)
            </label>
            <textarea
              id="assistant-question"
              className="field-textarea"
              rows={3}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Why is this alert ranked first? Is the sender on a cycle?"
              maxLength={500}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? <Spinner size={14} /> : <Send size={14} aria-hidden="true" />} Ask the evidence assistant
          </button>
        </form>
        {error ? (
          <p className="field-error mt-3" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-5">
          <p className="field-label">Suggested questions</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(shown?.follow_up_questions?.length
              ? shown.follow_up_questions
              : ['Why is this alert ranked first?', 'Is either account on a verified cycle?', 'What should an analyst do next?']
            ).map((item) => (
              <button key={item} type="button" className="chip" disabled={loading} onClick={() => void ask(item)}>
                {item}
              </button>
            ))}
          </div>
        </div>
        {shown ? (
          <div className="mt-5 space-y-2 border-t border-[var(--line)] pt-4">
            <p className="t-micro text-[var(--muted)]">
              Mode: {shown.mode.replaceAll('_', ' ')} · external LLM used: {shown.external_llm_used ? 'yes' : 'no'} · generated{' '}
              {formatTimestamp(shown.generated_at)}
            </p>
            <p className="t-sm text-[var(--muted)]">
              Analyze any alert in full detail from{' '}
              <Link className="link-accent" href={`/detect/?q=${encodeURIComponent(shown.alert_id)}`}>
                the detection queue
              </Link>
              .
            </p>
          </div>
        ) : null}
      </section>

      <section className="panel p-4 sm:p-5" aria-live="polite">
        {initial.loading && !result ? (
          <SkeletonPanel rows={8} />
        ) : initial.error && !result && alertId ? (
          <ErrorPanel message={initial.error} onRetry={initial.reload} title="Assistant evidence could not be loaded" />
        ) : shown ? (
          <div className="space-y-5">
            <div>
              <p className="eyebrow mb-2">Answer · alert {shown.alert_id}</p>
              {shown.question ? <p className="t-sm mb-2 text-[var(--muted)]">Q: {shown.question}</p> : null}
              <p className="t-body text-[var(--text)]">{shown.answer}</p>
            </div>
            {shown.grounded_claims.length ? (
              <div>
                <p className="field-label">Grounded claims</p>
                <ol className="mt-2 space-y-2.5">
                  {shown.grounded_claims.map((claim) => (
                    <li key={claim.id} className="panel-inset p-3">
                      <div className="flex items-start gap-2">
                        <span className="badge badge-accent shrink-0">{claim.id}</span>
                        <div className="min-w-0">
                          <p className="t-sm text-[var(--text)]">{claim.statement}</p>
                          <p className="t-micro mt-1 text-[var(--muted)]">Source: {claim.source}</p>
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
            {shown.evidence.length ? (
              <div>
                <p className="field-label">Evidence</p>
                <div className="table-wrap mt-2">
                  <table className="data-table compact">
                    <thead>
                      <tr>
                        <th>Field</th>
                        <th>Value</th>
                        <th>Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.evidence.map((row, index) => (
                        <tr key={`${row.label}-${index}`}>
                          <td>{row.label}</td>
                          <td className="tabular">{row.value}</td>
                          <td className="t-micro text-[var(--muted)]">{row.source}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
            {shown.limitations.length ? (
              <InfoNote tone="warn" title="Limitations">
                <ul className="list-disc space-y-1 pl-4">
                  {shown.limitations.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </InfoNote>
            ) : null}
          </div>
        ) : (
          <EmptyState
            icon={<Bot size={20} aria-hidden="true" />}
            title="Ask a grounded question"
            description="Type an alert ID and a question, or pick a suggested question. Answers cite the artifact fields they use."
          />
        )}
      </section>
    </div>
  );
}


function TimelineTab({ alertId }: { alertId: string | null }) {
  const state = useApi<InvestigationResponse>(
    alertId ? `/api/investigation/${encodeURIComponent(alertId)}` : null
  );
  const data = state.data;

  if (!alertId) {
    return (
      <div className="panel p-5">
        <EmptyState
          icon={<Clock size={20} aria-hidden="true" />}
          title="No alert selected"
          description="Open any alert from the detection queue to see its account timeline and deterministic signals."
          action={
            <Link href="/detect/" className="btn btn-primary btn-sm">
              Open detection queue <ArrowRight size={14} aria-hidden="true" />
            </Link>
          }
        />
      </div>
    );
  }
  if (state.loading && !data) return <SkeletonPanel rows={10} />;
  if (state.error && !data) return <ErrorPanel message={state.error} onRetry={state.reload} title="Timeline could not be loaded" />;
  if (!data) return null;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <section className="panel p-4 sm:p-5" aria-label="Account transaction timeline">
        <SectionHeader
          title={`Transaction timeline · ${data.alert.sender_account} → ${data.alert.receiver_account}`}
          description={`${data.timeline.length} of ${data.timeline_total} transactions involving either account, ordered by time.`}
        />
        <ol className="space-y-2">
          {data.timeline.map((item) => (
            <li key={item.id} className={`rounded-lg border p-3 ${item.is_current ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--line)]'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <Link className="mono-id t-sm text-[var(--accent)]" href={`/detect/?q=${encodeURIComponent(item.id)}`}>
                  {item.id}
                </Link>
                {item.is_current ? <span className="badge badge-accent">Current alert</span> : null}
                <span className={`badge ${riskBadgeClass(item.risk_score >= 99 ? 'high' : item.risk_score >= 97 ? 'medium' : 'low')}`}>
                  {item.risk_score.toFixed(2)}
                </span>
                <span className="t-micro ml-auto tabular text-[var(--muted)]">{formatTimestamp(item.timestamp, { short: true })}</span>
              </div>
              <p className="t-sm mt-1.5 break-all text-[var(--text)]">
                {shortAccount(item.sender_account, 12)} → {shortAccount(item.receiver_account, 12)} · {formatCurrency(item.amount_paid)} · {item.payment_format}
              </p>
              <p className="t-micro mt-1 text-[var(--muted)]">
                {item.from_bank} → {item.to_bank} · supplied label: {item.is_laundering ? 'laundering' : 'legitimate'}
              </p>
            </li>
          ))}
        </ol>
      </section>
      <div className="space-y-4">
        <section className="panel p-4 sm:p-5" aria-label="Signals">
          <SectionHeader title="Signals" description="Deterministic rules evaluated on the supplied alert and graph." />
          <ul className="space-y-2">
            {data.signals.map((signal) => (
              <li key={signal.code} className="panel-inset p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="t-sm font-medium text-[var(--text)]">{signal.label}</span>
                  <span className="badge badge-blue">{signal.severity}</span>
                </div>
                <p className="t-sm mt-1 text-[var(--muted)]">{signal.detail}</p>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel p-4 sm:p-5" aria-label="Recommended actions">
          <SectionHeader title="Recommended next steps" description="Suggested analyst actions grounded in the evidence above." />
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-[var(--text-2)]">
            {data.recommended_actions.map((action) => (
              <li key={action}>{action}</li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

function BriefTab({ alertId }: { alertId: string | null }) {
  const state = useApi<string>(
    alertId ? `/api/briefs/${encodeURIComponent(alertId)}?format=md` : null
  );
  if (!alertId) {
    return (
      <div className="panel p-5">
        <EmptyState
          icon={<FileText size={20} aria-hidden="true" />}
          title="No alert selected"
          description="Open any alert and choose Evidence brief to preview the downloadable Markdown/PDF brief."
          action={
            <Link href="/detect/" className="btn btn-primary btn-sm">
              Open detection queue <ArrowRight size={14} aria-hidden="true" />
            </Link>
          }
        />
      </div>
    );
  }
  return (
    <section className="panel p-5 sm:p-7">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-4">
        <div>
          <p className="eyebrow mb-1">Evidence brief</p>
          <h2 className="t-h2">Alert {alertId}</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => triggerDownload(`/api/briefs/${encodeURIComponent(alertId)}?format=md`, `sentinelx_evidence_brief_${alertId}.md`)}>
            <Download size={14} aria-hidden="true" /> Markdown
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => triggerDownload(`/api/briefs/${encodeURIComponent(alertId)}?format=pdf`, `sentinelx_evidence_brief_${alertId}.pdf`)}>
            <Download size={14} aria-hidden="true" /> PDF
          </button>
        </div>
      </div>
      {state.loading && state.data === null ? (
        <SkeletonPanel rows={14} />
      ) : state.error ? (
        <ErrorPanel message={state.error} onRetry={state.reload} title="Brief could not be generated" />
      ) : state.data ? (
        <div className="prose-sx">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{state.data}</ReactMarkdown>
        </div>
      ) : null}
    </section>
  );
}

export default function ConnectClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const spKey = searchParams.toString();

  const rawTab = searchParams.get('tab');
  const tab = rawTab === 'assistant' || rawTab === 'timeline' || rawTab === 'brief' ? rawTab : 'network';
  const alertId = searchParams.get('alert');
  const focusParam = searchParams.get('account');

  const onParams = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(spKey);
      Object.entries(patch).forEach(([key, value]) => {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      });
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, spKey]
  );

  return (
    <div className="page-wrap">
      <PageIntro
        eyebrow="Module 03 · Connect"
        title="Follow the money through verified structure"
        description="A reconciled account graph built from the supplied alert transactions. Trace counterparties, verify cycles edge by edge, and ground every answer in the supplied evidence."
        actions={
          <>
            <Link href="/docs/?doc=artifacts" className="btn btn-secondary">
              <ShieldAlert size={15} aria-hidden="true" /> Artifact manifest
            </Link>
            <Link href={`/detect/?q=${encodeURIComponent(alertId ?? 'SX-0001')}`} className="btn btn-primary">
              Open top alert <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </>
        }
      />
      <Tabs
        ariaLabel="Connect views"
        controlsPanels
        active={tab}
        onChange={(id) => onParams({ tab: id === 'network' ? null : id })}
        tabs={[
          { id: 'network', label: 'Network & cycles' },
          { id: 'timeline', label: 'Timeline' },
          { id: 'brief', label: 'Evidence brief' },
          { id: 'assistant', label: 'Evidence assistant' },
        ]}
        className="mb-5"
      />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'assistant' ? (
          <AssistantTab alertId={alertId} />
        ) : tab === 'timeline' ? (
          <TimelineTab alertId={alertId} />
        ) : tab === 'brief' ? (
          <BriefTab alertId={alertId} />
        ) : (
          <NetworkTab key={`${alertId ?? ''}:${focusParam ?? ''}`} alertId={alertId} focusParam={focusParam} onParams={onParams} />
        )}
      </div>
    </div>
  );
}
