'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BookOpen,
  ClipboardCheck,
  Cpu,
  FolderKanban,
  LayoutDashboard,
  Menu,
  Presentation,
  Radar,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { LogoLockup } from '@/components/Logo';
import { GOVERNANCE_NOTICE } from '@/lib/constants';
import { useEscape, useLockBody } from '@/lib/hooks';

const NAV_ITEMS = [
  { href: '/', label: 'Overview', index: '01', icon: LayoutDashboard, match: 'overview' },
  { href: '/detect/', label: 'Detection', index: '02', icon: Radar, match: 'detect' },
  { href: '/connect/', label: 'Connect', index: '03', icon: Share2, match: 'connect' },
  { href: '/monitor/', label: 'Monitor', index: '04', icon: Activity, match: 'monitor' },
  { href: '/feedback/', label: 'Feedback', index: '05', icon: ClipboardCheck, match: 'feedback' },
  { href: '/cases/', label: 'Cases', index: '06', icon: FolderKanban, match: 'cases' },
  { href: '/model/', label: 'Model Intelligence', index: '07', icon: Cpu, match: 'model' },
  { href: '/docs/', label: 'Documentation', index: '08', icon: BookOpen, match: 'docs' },
];

const ROUTE_META: Record<string, { eyebrow: string; title: string }> = {
  overview: { eyebrow: 'Signal Room', title: 'Overview' },
  detect: { eyebrow: 'Module 01', title: 'Detection & Alert Triage' },
  connect: { eyebrow: 'Module 02', title: 'Graph Investigation' },
  monitor: { eyebrow: 'Module 03', title: 'Monitoring & Drift' },
  feedback: { eyebrow: 'Module 04', title: 'Analyst Feedback' },
  cases: { eyebrow: 'Workflow', title: 'Case Management' },
  model: { eyebrow: 'Assurance', title: 'Model Intelligence' },
  docs: { eyebrow: 'Judge Kit', title: 'Documentation' },
  pitch: { eyebrow: 'Judge Kit', title: 'Six-Slide Pitch' },
};

function matchPath(pathname: string): string {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/') return 'overview';
  const first = clean.split('/')[1];
  return first in ROUTE_META ? first : 'overview';
}

function SidebarContent({ active, onNavigate }: { active: string; onNavigate?: () => void }) {
  return (
    <>
      <Link href="/" className="mb-7 px-2" onClick={onNavigate} aria-label="SentinelX overview">
        <LogoLockup />
      </Link>

      <p className="t-micro mb-2 px-3 text-[var(--faint)]">Workspace</p>
      <nav aria-label="Primary navigation" className="flex flex-col gap-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="nav-link"
              data-active={active === item.match}
              aria-current={active === item.match ? 'page' : undefined}
              onClick={onNavigate}
            >
              <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>{item.label}</span>
              <span className="nav-index">{item.index}</span>
            </Link>
          );
        })}
      </nav>

      <div className="mt-5 border-t border-[var(--line)] pt-4">
        <p className="t-micro mb-2 px-3 text-[var(--faint)]">Judge kit</p>
        <Link
          href="/pitch/"
          className="nav-link"
          data-active={active === 'pitch'}
          aria-current={active === 'pitch' ? 'page' : undefined}
          onClick={onNavigate}
        >
          <Presentation size={17} strokeWidth={1.9} aria-hidden="true" />
          <span>Pitch deck</span>
          <span className="nav-index">09</span>
        </Link>
      </div>

      <div className="mt-auto px-2 pt-6">
        <div className="panel-flat px-3 py-3">
          <div className="flex items-center gap-2 text-[var(--ok)]">
            <span className="dot" aria-hidden="true" />
            <span className="t-micro">Artifacts verified</span>
          </div>
          <p className="t-sm mt-1.5 text-[var(--muted)]">
            2,000 alerts · 1,959 edges · 4 cycle samples
          </p>
          <p className="mt-2 text-[0.68rem] text-[var(--faint)]">SentinelX v1.0 · WCE Hackathon 2027</p>
        </div>
      </div>
    </>
  );
}

function GlobalQuickJump() {
  const router = useRouter();
  const [value, setValue] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    const query = value.trim();
    if (!query) return;
    const alertMatch = query.toUpperCase().match(/^SX-\d{4}$/);
    if (alertMatch) {
      router.push(`/connect/?alert=${alertMatch[0]}`);
    } else {
      router.push(`/detect/?q=${encodeURIComponent(query)}`);
    }
    setValue('');
  }

  return (
    <form onSubmit={submit} className="relative hidden w-[min(340px,30vw)] md:block" role="search">
      <Search
        size={15}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--faint)]"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="field-input min-h-[38px]! rounded-full! bg-[rgba(4,10,17,.62)]! py-1.5! pl-9! pr-14! text-[0.82rem]"
        placeholder="Jump to SX-0001 or an account…"
        aria-label="Jump to an alert ID or search accounts"
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-[var(--line)] px-1.5 py-0.5 text-[0.6rem] font-semibold text-[var(--faint)] lg:block">
        Enter
      </kbd>
    </form>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const active = matchPath(pathname);
  const meta = ROUTE_META[active] ?? ROUTE_META.overview;
  const [menuState, setMenuState] = useState<{ open: boolean; path: string }>({ open: false, path: pathname });
  const menuOpen = menuState.open && menuState.path === pathname;
  const setMenuOpen = (open: boolean) => setMenuState({ open, path: pathname });
  useEscape(menuOpen, () => setMenuOpen(false));
  useLockBody(menuOpen);

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <aside className="sidebar" aria-label="SentinelX sidebar">
        <SidebarContent active={active} />
      </aside>

      {menuOpen ? (
        <>
          <div className="scrim lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden="true" />
          <aside className="mobile-drawer lg:hidden" aria-label="Mobile navigation">
            <button
              type="button"
              className="icon-btn absolute right-3 top-3"
              onClick={() => setMenuOpen(false)}
              aria-label="Close navigation menu"
              data-autofocus
            >
              <X size={18} aria-hidden="true" />
            </button>
            <SidebarContent active={active} onNavigate={() => setMenuOpen(false)} />
          </aside>
        </>
      ) : null}

      <div className="app-main">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
          >
            <Menu size={19} aria-hidden="true" />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="hidden min-w-0 sm:block">
              <p className="t-micro text-[var(--faint)]">{meta.eyebrow}</p>
              <p className="truncate font-[var(--font-display)] text-[0.96rem] font-semibold tracking-[-0.01em] text-[var(--text)]">
                {meta.title}
              </p>
            </div>
            <div className="sm:hidden">
              <LogoLockup compact />
            </div>
          </div>

          <GlobalQuickJump />

          <Link href="/detect/" className="icon-btn md:hidden" aria-label="Search alerts">
            <Search size={18} aria-hidden="true" />
          </Link>

          <div className="hidden items-center gap-2 rounded-full border border-[rgba(88,217,160,.24)] bg-[var(--ok-soft)] px-3 py-1.5 text-[0.7rem] font-semibold text-[#a8ecc9] sm:flex">
            <ShieldCheck size={13} aria-hidden="true" />
            <span>Human-in-the-loop</span>
          </div>
        </header>

        <main id="main-content" className="page-wrap" tabIndex={-1}>
          {children}
        </main>

        <footer className="page-footer">
          <div className="mx-auto flex max-w-[1640px] items-start gap-2.5">
            <ShieldAlert size={15} className="mt-0.5 shrink-0 text-[var(--warn)]" aria-hidden="true" />
            <p>
              <span className="font-semibold text-[var(--text-2)]">Governance notice.</span> {GOVERNANCE_NOTICE}
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
