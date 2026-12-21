export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatCurrency(
  value: number | null | undefined,
  opts: { compact?: boolean; digits?: number } = {}
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (opts.compact && Math.abs(value) >= 1000) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      notation: 'compact',
      maximumFractionDigits: value >= 1_000_000 ? 2 : 1,
    }).format(value);
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: opts.digits ?? 2,
    maximumFractionDigits: opts.digits ?? 2,
  }).format(value);
}

/** Formats a ratio (0.276) as a percentage. Set alreadyPercent for values like 86.0. */
export function formatPercent(
  value: number | null | undefined,
  opts: { digits?: number; alreadyPercent?: boolean; signed?: boolean } = {}
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const pct = opts.alreadyPercent ? value : value * 100;
  const sign = opts.signed && pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(opts.digits ?? 1)}%`;
}

export function formatDeltaPercent(
  value: number | null | undefined,
  digits = 1
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}%`;
}

export function formatTimestamp(iso: string | null | undefined, opts: { seconds?: boolean; short?: boolean } = {}): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const month = date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = String(date.getUTCDate()).padStart(2, '0');
  const year = date.getUTCFullYear();
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  if (opts.short) return `${month} ${day} · ${hh}:${mm}`;
  return `${month} ${day}, ${year} · ${hh}:${mm}${opts.seconds ? `:${String(date.getUTCSeconds()).padStart(2, '0')}` : ''} UTC`;
}

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (Number.isNaN(diff)) return iso;
  const abs = Math.abs(diff);
  const suffix = diff >= 0 ? 'ago' : 'from now';
  if (abs < 60_000) return 'just now';
  if (abs < 3_600_000) return `${Math.floor(abs / 60_000)}m ${suffix}`;
  if (abs < 86_400_000) return `${Math.floor(abs / 3_600_000)}h ${suffix}`;
  return `${Math.floor(abs / 86_400_000)}d ${suffix}`;
}

export function shortAccount(account: string, length = 10): string {
  if (!account) return '—';
  return account.length <= length ? account : `${account.slice(0, length - 1)}…`;
}

export const decisionLabels: Record<string, string> = {
  suspicious: 'Suspicious',
  likely_legitimate: 'Likely legitimate',
  needs_review: 'Needs review',
};

export const statusLabels: Record<string, string> = {
  open: 'Open',
  in_review: 'In review',
  escalated: 'Escalated',
  closed: 'Closed',
};

export const priorityLabels: Record<string, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

export const relationshipLabels: Record<string, string> = {
  current_alert: 'Current alert',
  same_direction: 'Same direction',
  reverse_direction: 'Reverse direction',
  shares_812D1AC00: 'Shares sender',
  shares_81235E8B0: 'Shares receiver',
};

export function prettyRelationship(value: string): string {
  if (relationshipLabels[value]) return relationshipLabels[value];
  if (value.startsWith('shares_')) return `Shares ${value.slice(7)}`;
  return value.replaceAll('_', ' ');
}

export function riskBadgeClass(category: string): string {
  if (category === 'high') return 'badge badge-high';
  if (category === 'medium') return 'badge badge-medium';
  return 'badge badge-low';
}

export function severityBadgeClass(severity: string): string {
  if (severity === 'high' || severity === 'attention' || severity === 'critical') return 'badge badge-high';
  if (severity === 'medium' || severity === 'notice') return 'badge badge-medium';
  if (severity === 'low' || severity === 'info') return 'badge badge-low';
  return 'badge';
}

export function decisionBadgeClass(decision: string): string {
  if (decision === 'suspicious') return 'badge badge-high';
  if (decision === 'needs_review') return 'badge badge-medium';
  if (decision === 'likely_legitimate') return 'badge badge-low';
  return 'badge';
}

export function caseStatusBadgeClass(status: string): string {
  if (status === 'escalated') return 'badge badge-high';
  if (status === 'in_review') return 'badge badge-medium';
  if (status === 'closed') return 'badge badge-low';
  return 'badge badge-blue';
}

export function casePriorityBadgeClass(priority: string): string {
  if (priority === 'critical') return 'badge badge-high';
  if (priority === 'high') return 'badge badge-medium';
  if (priority === 'medium') return 'badge badge-blue';
  return 'badge badge-low';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function truncateHash(hash: string, length = 12): string {
  return hash ? `${hash.slice(0, length)}…` : '—';
}
