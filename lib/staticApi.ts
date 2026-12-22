import type {
  Alert,
  AlertListResponse,
  AlertSummary,
  AuditEntry,
  AuditResponse,
  CaseListResponse,
  CaseSummary,
  FeedbackListResponse,
  FeedbackRecord,
} from '@/lib/types';

export type StaticPayload = { type: 'json'; data: unknown } | { type: 'text'; text: string };

const DATA_BASE = process.env.NEXT_PUBLIC_STATIC_API_BASE || '/api-data';
const DEFAULT_HIGH = 99;
const DEFAULT_MEDIUM = 97;
const STATUS_VALUES = ['open', 'in_review', 'escalated', 'closed'];
const SORT_OPTIONS: Record<string, { field: 'risk_score' | 'timestamp_ms' | 'amount_paid'; reverse: boolean }> = {
  risk_desc: { field: 'risk_score', reverse: true },
  risk_asc: { field: 'risk_score', reverse: false },
  time_desc: { field: 'timestamp_ms', reverse: true },
  time_asc: { field: 'timestamp_ms', reverse: false },
  amount_desc: { field: 'amount_paid', reverse: true },
  amount_asc: { field: 'amount_paid', reverse: false },
};

const fileCache = new Map<string, Promise<StaticPayload | null>>();

function loadFile(rel: string, expect: 'json' | 'text'): Promise<StaticPayload | null> {
  const key = `${expect}:${rel}`;
  const cached = fileCache.get(key);
  if (cached) return cached;
  const promise = fetch(`${DATA_BASE}/${rel}`)
    .then(async (response) => {
      if (!response.ok) return null;
      const contentType = response.headers.get('content-type') || '';
      if (expect === 'json') {
        if (!contentType.includes('application/json')) return null;
        return { type: 'json', data: await response.json() } as StaticPayload;
      }
      if (contentType.includes('application/json') || contentType.includes('text/html')) return null;
      return { type: 'text', text: await response.text() } as StaticPayload;
    })
    .catch(() => null);
  fileCache.set(key, promise);
  return promise;
}

async function loadJson<T>(rel: string): Promise<T | null> {
  const payload = await loadFile(rel, 'json');
  return payload?.type === 'json' ? (payload.data as T) : null;
}

function json(data: unknown): StaticPayload {
  return { type: 'json', data };
}

function parseDay(value: string | null, end: boolean): number | null {
  if (!value) return null;
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [year, month, day] = text.split('-').map(Number);
    return Date.UTC(year, month - 1, day, end ? 23 : 0, end ? 59 : 0, end ? 59 : 0);
  }
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid date '${value}'. Use YYYY-MM-DD or ISO-8601.`);
  }
  return parsed;
}

function parseRisk(value: string | null, name: string): number | null {
  if (value === null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    throw new Error(`${name} must be between 0 and 100.`);
  }
  return parsed;
}

function parseThreshold(value: string | null, fallback: number): number {
  if (value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    throw new Error('threshold must be between 0 and 100.');
  }
  return parsed;
}

function riskCategory(score: number, high: number, medium: number): Alert['risk_category'] {
  if (score >= high) return 'high';
  if (score >= medium) return 'medium';
  return 'low';
}

function filterAlerts(alerts: Alert[], params: URLSearchParams): Alert[] {
  const sort = params.get('sort') || 'risk_desc';
  const sortSpec = SORT_OPTIONS[sort];
  if (!sortSpec) {
    throw new Error(`Unsupported sort '${sort}'. Choose one of: ${Object.keys(SORT_OPTIONS).join(', ')}.`);
  }
  const priority = params.get('priority') || '';
  if (priority && !['high', 'medium', 'low'].includes(priority)) {
    throw new Error('priority must be high, medium or low.');
  }
  const riskMin = parseRisk(params.get('risk_min'), 'risk_min');
  const riskMax = parseRisk(params.get('risk_max'), 'risk_max');
  if (riskMin !== null && riskMax !== null && riskMin > riskMax) {
    throw new Error('risk_min cannot be greater than risk_max.');
  }
  const startMs = parseDay(params.get('date_from'), false);
  const endMs = parseDay(params.get('date_to'), true);
  if (startMs !== null && endMs !== null && startMs > endMs) {
    throw new Error('date_from cannot be after date_to.');
  }
  const high = parseThreshold(params.get('high'), DEFAULT_HIGH);
  const medium = parseThreshold(params.get('medium'), DEFAULT_MEDIUM);

  const needle = (params.get('q') || '').trim().toLowerCase();
  const bankValue = (params.get('bank') || '').trim();
  const fromValue = (params.get('from_bank') || '').trim();
  const toValue = (params.get('to_bank') || '').trim();
  const formatValue = (params.get('payment_format') || '').trim();

  const results = alerts.filter((alert) => {
    if (needle) {
      const haystack = [
        alert.id,
        alert.sender_account,
        alert.receiver_account,
        alert.from_bank,
        alert.to_bank,
        alert.payment_format,
        alert.label,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    if (bankValue && bankValue !== alert.from_bank && bankValue !== alert.to_bank) return false;
    if (fromValue && alert.from_bank !== fromValue) return false;
    if (toValue && alert.to_bank !== toValue) return false;
    if (formatValue && alert.payment_format !== formatValue) return false;
    if (startMs !== null && alert.timestamp_ms < startMs) return false;
    if (endMs !== null && alert.timestamp_ms > endMs) return false;
    if (riskMin !== null && alert.risk_score < riskMin) return false;
    if (riskMax !== null && alert.risk_score > riskMax) return false;
    if (priority && riskCategory(alert.risk_score, high, medium) !== priority) return false;
    return true;
  });

  const { field, reverse } = sortSpec;
  results.sort((a, b) => {
    const av = a[field];
    const bv = b[field];
    if (av !== bv) return (av < bv ? -1 : 1) * (reverse ? -1 : 1);
    return (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) * (reverse ? -1 : 1);
  });

  if (high === DEFAULT_HIGH && medium === DEFAULT_MEDIUM) return results;
  return results.map((alert) => ({
    ...alert,
    risk_category: riskCategory(alert.risk_score, high, medium),
    model_prediction: alert.risk_score >= high ? 'flagged' : 'not_flagged',
  }));
}

function summarizeAlerts(alerts: Alert[]): AlertSummary {
  if (!alerts.length) {
    return { count: 0, positives: 0, label_rate: 0, avg_risk: null, max_risk: null, total_amount: 0 };
  }
  const positives = alerts.reduce((sum, alert) => sum + alert.is_laundering, 0);
  const totalRisk = alerts.reduce((sum, alert) => sum + alert.risk_score, 0);
  const totalAmount = alerts.reduce((sum, alert) => sum + alert.amount_paid, 0);
  return {
    count: alerts.length,
    positives,
    label_rate: Math.round((positives / alerts.length) * 1e6) / 1e6,
    avg_risk: Math.round((totalRisk / alerts.length) * 1e4) / 1e4,
    max_risk: Math.max(...alerts.map((alert) => alert.risk_score)),
    total_amount: Math.round(totalAmount * 100) / 100,
  };
}

async function alertsList(params: URLSearchParams): Promise<StaticPayload | null> {
  const alerts = await loadJson<Alert[]>('alerts.json');
  if (!alerts) return null;
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
  const rawPageSize = Number.parseInt(params.get('page_size') || '25', 10) || 25;
  if (rawPageSize < 1 || rawPageSize > 100) {
    throw new Error('page_size must be between 1 and 100.');
  }
  const filtered = filterAlerts(alerts, params);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / rawPageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * rawPageSize;
  const high = parseThreshold(params.get('high'), DEFAULT_HIGH);
  const medium = parseThreshold(params.get('medium'), DEFAULT_MEDIUM);
  const response: AlertListResponse = {
    items: filtered.slice(start, start + rawPageSize),
    total,
    page: safePage,
    page_size: rawPageSize,
    total_pages: totalPages,
    summary: summarizeAlerts(filtered),
    sort: params.get('sort') || 'risk_desc',
    thresholds: { high, medium },
  };
  return json(response);
}

async function casesList(params: URLSearchParams): Promise<StaticPayload | null> {
  const store = await loadJson<{ items: CaseSummary[]; total: number }>('cases-list.json');
  if (!store) return null;
  const limit = Number.parseInt(params.get('limit') || '50', 10) || 50;
  const offset = Number.parseInt(params.get('offset') || '0', 10) || 0;
  const statusFilter = params.get('status') || '';
  const priority = params.get('priority') || '';
  const q = (params.get('q') || '').trim().toLowerCase();
  const filtered = store.items.filter((item) => {
    if (statusFilter && item.status !== statusFilter) return false;
    if (priority && item.priority !== priority) return false;
    if (q) {
      const haystack = [item.title, item.case_ref, item.assignee, item.description].join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
  const statusCounts: Record<string, number> = {};
  STATUS_VALUES.forEach((status) => {
    statusCounts[status] = store.items.filter((item) => item.status === status).length;
  });
  const response: CaseListResponse = {
    items: filtered.slice(offset, offset + limit),
    total: filtered.length,
    limit,
    offset,
    status_counts: statusCounts,
    total_cases: store.items.length,
  };
  return json(response);
}

async function feedbackList(params: URLSearchParams): Promise<StaticPayload | null> {
  const store = await loadJson<{ items: FeedbackRecord[] }>('feedback-list.json');
  if (!store) return null;
  const limit = Number.parseInt(params.get('limit') || '50', 10) || 50;
  const offset = Number.parseInt(params.get('offset') || '0', 10) || 0;
  const decision = params.get('decision') || '';
  const q = (params.get('q') || '').trim().toLowerCase();
  const filtered = store.items
    .filter((item) => {
      if (decision && item.decision !== decision) return false;
      if (q) {
        const haystack = [item.transaction_id, item.case_ref, item.reviewer_id, item.notes].join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.updated_at !== b.updated_at) return a.updated_at < b.updated_at ? 1 : -1;
      return a.transaction_id < b.transaction_id ? -1 : a.transaction_id > b.transaction_id ? 1 : 0;
    });
  const response: FeedbackListResponse = {
    items: filtered.slice(offset, offset + limit),
    total: filtered.length,
    limit,
    offset,
  };
  return json(response);
}

async function auditList(params: URLSearchParams): Promise<StaticPayload | null> {
  const store = await loadJson<{ items: AuditEntry[] }>('feedback-audit.json');
  if (!store) return null;
  const limit = Math.min(200, Number.parseInt(params.get('limit') || '50', 10) || 50);
  const offset = Number.parseInt(params.get('offset') || '0', 10) || 0;
  const entityType = params.get('entity_type') || '';
  const entityId = (params.get('entity_id') || '').toUpperCase();
  const filtered = store.items.filter((item) => {
    if (entityType && item.entity_type !== entityType) return false;
    if (entityId && item.entity_id.toUpperCase() !== entityId) return false;
    return true;
  });
  const response: AuditResponse = {
    items: filtered.slice(offset, offset + limit),
    total: filtered.length,
    limit,
    offset,
  };
  return json(response);
}

async function monitorHistory(params: URLSearchParams): Promise<StaticPayload | null> {
  const store = await loadJson<{ items: unknown[]; total: number }>('monitor-history.json');
  if (!store) return null;
  const limit = Math.min(50, Number.parseInt(params.get('limit') || '20', 10) || 20);
  return json({ items: store.items.slice(0, limit), total: store.total, limit });
}

async function monitorCompare(params: URLSearchParams): Promise<StaticPayload | null> {
  const preset = params.get('preset') || 'thirds';
  if (preset !== 'thirds' && preset !== 'calendar') return null;
  const threshold = Number(params.get('threshold') || '99');
  if (!Number.isFinite(threshold)) return null;
  const payload = await loadJson<unknown>(`monitor/compare-${preset}-${threshold.toFixed(1)}.json`);
  return payload ? json(payload) : null;
}

function csvField(value: unknown): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function alertsToCsv(alerts: Alert[]): string {
  const rows: string[][] = [
    [
      'Alert ID',
      'Source Row',
      'Timestamp',
      'From Bank',
      'Account',
      'To Bank',
      'Account.1',
      'Amount Paid',
      'Amount Received',
      'Payment Format',
      'Is Laundering',
      'risk_score',
      'Risk Category',
      'Rank',
    ],
  ];
  alerts.forEach((alert) => {
    rows.push([
      alert.id,
      String(alert.source_row),
      alert.timestamp,
      alert.from_bank,
      alert.sender_account,
      alert.to_bank,
      alert.receiver_account,
      alert.amount_paid.toFixed(2),
      alert.amount_received.toFixed(2),
      alert.payment_format,
      String(alert.is_laundering),
      alert.risk_score.toFixed(2),
      alert.risk_category,
      String(alert.rank),
    ]);
  });
  return rows.map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}

export async function staticFallback(path: string, method = 'GET'): Promise<StaticPayload | null> {
  const verb = method.toUpperCase();
  if (verb !== 'GET') return null;
  const url = new URL(path, 'https://static.local');
  const segments = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  if (segments[0] !== 'api') return null;
  const rest = segments.slice(1);
  const params = url.searchParams;

  if (rest.length === 0) return null;
  const [head, second, third] = rest;

  if (rest.length === 1) {
    switch (head) {
      case 'overview':
        return loadFile('overview.json', 'json');
      case 'evaluation':
        return loadFile('evaluation.json', 'json');
      case 'model':
        return loadFile('model.json', 'json');
      case 'artifacts':
        return loadFile('artifacts.json', 'json');
      case 'docs':
        return loadFile('docs.json', 'json');
      case 'cases':
        return casesList(params);
      case 'feedback':
        return feedbackList(params);
      case 'audit':
        return auditList(params);
      case 'graph':
        return loadFile('graph.json', 'json');
      case 'alerts':
        return alertsList(params);
      default:
        return null;
    }
  }

  if (head === 'alerts') {
    if (second === 'facets') return loadFile('facets.json', 'json');
    if (second === 'export') {
      const payload = await loadFile('alerts.json', 'json');
      if (!payload || payload.type !== 'json') return null;
      const filtered = filterAlerts(payload.data as Alert[], params);
      return { type: 'text', text: alertsToCsv(filtered) };
    }
    if (rest.length === 2) {
      const payload = await loadFile('alerts.json', 'json');
      if (!payload || payload.type !== 'json') return null;
      const al = (payload.data as Alert[]).find((item) => item.id.toUpperCase() === second.toUpperCase());
      return al ? json(al) : null;
    }
    return null;
  }

  if (head === 'docs' && rest.length === 2) {
    return loadFile(`docs/${second}.json`, 'json');
  }

  if (head === 'graph') {
    if (rest.length === 2 && second === 'cycles') return loadFile('graph-cycles.json', 'json');
    if (rest.length === 2 && second === 'analytics') return loadFile('graph-analytics.json', 'json');
    if (rest.length === 3 && second === 'entities') {
      return loadFile(`entities/${encodeURIComponent(third)}.json`, 'json');
    }
    return null;
  }

  if (head === 'investigation' && rest.length === 2) {
    return loadFile(`investigations/${encodeURIComponent(second)}.json`, 'json');
  }

  if (head === 'assistant' && rest.length === 2) {
    return loadFile(`assistant/${encodeURIComponent(second)}.json`, 'json');
  }

  if (head === 'briefs' && rest.length === 2) {
    const format = params.get('format') || 'md';
    if (format === 'md') {
      return loadFile(`briefs/${encodeURIComponent(second)}.md`, 'text');
    }
    return null;
  }

  if (head === 'cases') {
    if (rest.length === 2) {
      return loadFile(`cases/${encodeURIComponent(second.toUpperCase())}.json`, 'json');
    }
    return null;
  }

  if (head === 'feedback') {
    if (rest.length === 2 && second === 'analytics') return loadFile('feedback-analytics.json', 'json');
    if (rest.length === 2 && second === 'audit') return auditList(params);
    if (rest.length === 2) {
      const payload = await loadFile('feedback-list.json', 'json');
      if (!payload || payload.type !== 'json') return null;
      const items = (payload.data as { items: FeedbackRecord[] }).items;
      const found = items.find((item) => item.transaction_id.toUpperCase() === second.toUpperCase());
      return found ? json(found) : null;
    }
    return null;
  }

  if (head === 'monitor') {
    if (second === 'compare') return monitorCompare(params);
    if (second === 'history') {
      if (rest.length === 2) return monitorHistory(params);
      if (rest.length === 3) {
        return loadFile(`monitor-snapshots/${encodeURIComponent(third)}.json`, 'json');
      }
    }
    return null;
  }

  return null;
}

export async function staticDownload(url: string): Promise<Blob | null> {
  const parsed = new URL(url, 'https://static.local');
  const segments = parsed.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  if (segments[0] !== 'api') return null;

  if (segments[1] === 'alerts' && segments[2] === 'export') {
    const payload = await loadFile('alerts.json', 'json');
    if (!payload || payload.type !== 'json') return null;
    try {
      const filtered = filterAlerts(payload.data as Alert[], parsed.searchParams);
      return new Blob([alertsToCsv(filtered)], { type: 'text/csv' });
    } catch {
      return null;
    }
  }

  if (segments[1] === 'briefs' && segments.length === 3) {
    const format = parsed.searchParams.get('format') || 'md';
    if (format !== 'md') return null;
    const payload = await loadFile(`briefs/${encodeURIComponent(segments[2])}.md`, 'text');
    if (!payload || payload.type !== 'text') return null;
    return new Blob([payload.text], { type: 'text/markdown' });
  }

  return null;
}
