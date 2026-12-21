'use client';

import { CSSProperties, ReactNode, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Inbox,
  LoaderCircle,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useEscape, useLockBody } from '@/lib/hooks';

/* ------------------------------- primitives ------------------------------ */
export function Skeleton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" />;
}

export function Spinner({ size = 16, label }: { size?: number; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2" role={label ? 'status' : undefined}>
      <LoaderCircle size={size} className="spin text-[var(--accent)]" aria-hidden="true" />
      {label ? <span className="t-sm text-[var(--muted)]">{label}</span> : null}
    </span>
  );
}

export function PageIntro({
  eyebrow,
  title,
  description,
  actions,
  children,
}: {
  eyebrow: string;
  title: string;
  description: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="mb-7 flex flex-col gap-5 lg:mb-9 lg:flex-row lg:items-end lg:justify-between">
      <div className="max-w-3xl">
        <p className="eyebrow mb-3">{eyebrow}</p>
        <h1 className="t-h1 text-[var(--text)]">{title}</h1>
        <div className="t-body mt-3">{description}</div>
        {children}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">{actions}</div> : null}
    </header>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  action,
  className = '',
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between ${className}`}>
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-1.5">{eyebrow}</p> : null}
        <h2 className="t-h2 text-[var(--text)]">{title}</h2>
        {description ? <p className="t-sm mt-1.5 max-w-[72ch] text-[var(--muted)]">{description}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  icon,
  tone = 'default',
  className = '',
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  tone?: 'default' | 'accent' | 'danger' | 'warn';
  className?: string;
}) {
  const toneClass =
    tone === 'accent'
      ? 'text-[var(--accent)]'
      : tone === 'danger'
        ? 'text-[var(--danger)]'
        : tone === 'warn'
          ? 'text-[var(--warn)]'
          : 'text-[var(--text)]';
  return (
    <div className={`panel p-4 sm:p-5 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="t-micro text-[var(--muted)]">{label}</p>
        {icon ? <span className="text-[var(--faint)]">{icon}</span> : null}
      </div>
      <p className={`display-num mt-2.5 text-[clamp(1.7rem,3vw,2.25rem)] leading-none ${toneClass}`}>{value}</p>
      {sub ? <p className="t-sm mt-2.5 text-[var(--muted)]">{sub}</p> : null}
    </div>
  );
}

export function InfoNote({
  tone = 'info',
  title,
  children,
  className = '',
}: {
  tone?: 'info' | 'warn' | 'danger' | 'accent';
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const palette =
    tone === 'warn'
      ? { border: 'rgba(245,184,90,.3)', bg: 'var(--warn-soft)', color: 'var(--warn)', Icon: AlertTriangle }
      : tone === 'danger'
        ? { border: 'rgba(255,116,130,.34)', bg: 'var(--danger-soft)', color: 'var(--danger)', Icon: ShieldAlert }
        : tone === 'accent'
          ? { border: 'rgba(62,230,205,.28)', bg: 'var(--accent-soft)', color: 'var(--accent)', Icon: Inbox }
          : { border: 'var(--line)', bg: 'rgba(150,180,201,.06)', color: 'var(--muted)', Icon: AlertTriangle };
  const Icon = palette.Icon;
  return (
    <div
      className={`flex items-start gap-3 rounded-[var(--radius-sm)] border px-3.5 py-3 ${className}`}
      style={{ borderColor: palette.border, background: palette.bg }}
    >
      <Icon size={16} className="mt-0.5 shrink-0" style={{ color: palette.color }} aria-hidden="true" />
      <div className="min-w-0">
        {title ? <p className="t-sm mb-0.5 font-semibold text-[var(--text)]">{title}</p> : null}
        <div className="t-sm text-[var(--text-2)]">{children}</div>
      </div>
    </div>
  );
}

/* ----------------------------- async states ----------------------------- */
export function SkeletonPanel({ rows = 4, className = '', height }: { rows?: number; className?: string; height?: number }) {
  return (
    <div className={`panel p-5 ${className}`} role="status" aria-label="Loading content">
      <Skeleton className="h-3 w-28" />
      <Skeleton className="mt-3 h-6 w-52 max-w-[70%]" />
      {height ? (
        <Skeleton className="mt-5 w-full" style={{ height }} />
      ) : (
        <div className="mt-5 space-y-3">
          {Array.from({ length: rows }).map((_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      )}
    </div>
  );
}

export function TableSkeleton({ rows = 6, columns = 6 }: { rows?: number; columns?: number }) {
  return (
    <div className="panel overflow-hidden" role="status" aria-label="Loading table">
      <div className="flex gap-4 border-b border-[var(--line)] px-4 py-3">
        {Array.from({ length: columns }).map((_, index) => (
          <Skeleton key={index} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 border-b border-[rgba(150,180,201,.08)] px-4 py-3.5 last:border-0">
          {Array.from({ length: columns }).map((_, c) => (
            <Skeleton key={c} className={`h-4 ${c === 0 ? 'w-24' : 'flex-1'}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function ErrorPanel({
  message,
  onRetry,
  title = 'This view could not load',
  className = '',
}: {
  message: string;
  onRetry?: () => void;
  title?: string;
  className?: string;
}) {
  return (
    <div className={`panel flex flex-col items-start gap-4 p-6 ${className}`} role="alert">
      <div
        className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-sm)]"
        style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
      >
        <AlertTriangle size={20} aria-hidden="true" />
      </div>
      <div>
        <h3 className="t-h3 text-[var(--text)]">{title}</h3>
        <p className="t-sm mt-1.5 max-w-[62ch] text-[var(--muted)]">{message}</p>
      </div>
      {onRetry ? (
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          <RefreshCw size={15} aria-hidden="true" /> Retry
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-center px-6 py-12 text-center ${className}`}>
      <div
        className="mb-4 flex h-12 w-12 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--line)]"
        style={{ background: 'rgba(150,180,201,.06)', color: 'var(--accent)' }}
      >
        {icon ?? <Inbox size={21} aria-hidden="true" />}
      </div>
      <h3 className="t-h3 text-[var(--text)]">{title}</h3>
      <p className="t-sm mt-1.5 max-w-[48ch] text-[var(--muted)]">{description}</p>
      {action ? <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function InlineLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-8" role="status">
      <Spinner size={17} />
      <span className="t-sm text-[var(--muted)]">{label}</span>
    </div>
  );
}

/* --------------------------------- tabs --------------------------------- */
export function Tabs({
  tabs,
  active,
  onChange,
  ariaLabel,
  className = '',
  controlsPanels = false,
}: {
  tabs: { id: string; label: string; count?: number }[];
  active: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  className?: string;
  controlsPanels?: boolean;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`scroll-thin flex gap-1 overflow-x-auto border-b border-[var(--line)] ${className}`}
    >
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={controlsPanels ? `panel-${tab.id}` : undefined}
            onClick={() => onChange(tab.id)}
            className={`relative flex min-h-[42px] shrink-0 items-center gap-2 px-3.5 text-[0.84rem] font-semibold transition-colors ${
              selected ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span className="tabular rounded-full bg-[rgba(150,180,201,.12)] px-1.5 py-0.5 text-[0.65rem] text-[var(--muted)]">
                {tab.count}
              </span>
            ) : null}
            {selected ? (
              <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[var(--accent)]" aria-hidden="true" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------- pagination ------------------------------ */
export function Pagination({
  page,
  totalPages,
  total,
  pageSize,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
}) {
  if (total === 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] px-1 pt-3.5">
      <p className="t-sm text-[var(--muted)]">
        Showing <span className="tabular text-[var(--text-2)]">{start.toLocaleString()}–{end.toLocaleString()}</span> of{' '}
        <span className="tabular text-[var(--text-2)]">{total.toLocaleString()}</span>
      </p>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className="icon-btn"
          onClick={() => onPage(Math.max(1, page - 1))}
          disabled={page <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft size={17} aria-hidden="true" />
        </button>
        <span className="t-sm tabular min-w-[76px] text-center text-[var(--text-2)]">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onPage(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          aria-label="Next page"
        >
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/* --------------------------- overlay / drawer --------------------------- */
export function Overlay({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  variant = 'drawer',
  width,
  labelledBy,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  variant?: 'drawer' | 'modal';
  width?: number;
  labelledBy?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEscape(open, onClose);
  useLockBody(open);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      const target = panelRef.current?.querySelector<HTMLElement>(
        '[data-autofocus], button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      target?.focus();
    }, 30);
    return () => {
      window.clearTimeout(timer);
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy || 'overlay-title'}
        className={`overlay-panel ${variant === 'drawer' ? 'drawer-panel' : 'modal-panel'}`}
        style={width && variant === 'drawer' ? { width: `min(${width}px, 100vw)` } : undefined}
      >
        <div className="overlay-head">
          <div className="min-w-0">
            <h2 id={labelledBy || 'overlay-title'} className="t-h2 text-[var(--text)]">
              {title}
            </h2>
            {subtitle ? <div className="t-sm mt-1 text-[var(--muted)]">{subtitle}</div> : null}
          </div>
          <button type="button" className="icon-btn shrink-0" onClick={onClose} aria-label="Close dialog">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="overlay-body scroll-thin">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--line)] px-5 py-4">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------ key-value rows -------------------------- */
export function DataGrid({ items }: { items: { label: string; value: ReactNode; mono?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="t-micro text-[var(--faint)]">{item.label}</dt>
          <dd className={`mt-1 break-words text-[0.88rem] text-[var(--text-2)] ${item.mono ? 'mono-id' : ''}`}>
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function RiskMeter({ score, max = 100 }: { score: number; max?: number }) {
  const pct = Math.max(0, Math.min(100, (score / max) * 100));
  return (
    <div className="flex items-center gap-3">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[rgba(150,180,201,.14)]" aria-hidden="true">
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            background: 'linear-gradient(90deg, #f5b85a 0%, #ff7482 72%, #ff9ba5 100%)',
          }}
        />
      </div>
      <span className="display-num tabular text-[1.05rem] text-[var(--text)]">{score.toFixed(2)}</span>
    </div>
  );
}
