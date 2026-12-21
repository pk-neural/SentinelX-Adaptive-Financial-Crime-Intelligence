export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="sx-mark-a" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop stopColor="#6ff3df" />
          <stop offset="0.55" stopColor="#3ee6cd" />
          <stop offset="1" stopColor="#2d7fd3" />
        </linearGradient>
      </defs>
      <path
        d="M20 2.5 35 8.2v11.3c0 8.3-5.7 14.6-15 18-9.3-3.4-15-9.7-15-18V8.2L20 2.5Z"
        fill="#0b1c27"
        stroke="url(#sx-mark-a)"
        strokeWidth="1.8"
      />
      <path d="M13.2 13.4 26.8 26.6M26.8 13.4 13.2 26.6" stroke="url(#sx-mark-a)" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="20" cy="20" r="2.5" fill="#061017" stroke="#6ff3df" strokeWidth="1.4" />
      <path d="M20 6.2v4.2M20 29.6v4.2" stroke="#6ff3df" strokeWidth="1.3" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

export function LogoLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark size={compact ? 30 : 36} />
      <span className="flex flex-col leading-none">
        <span className="font-[var(--font-display)] text-[1.08rem] font-semibold tracking-[0.12em] text-[var(--text)]">
          SENTINEL<span className="text-[var(--accent)]">X</span>
        </span>
        {!compact && (
          <span className="mt-1 text-[0.58rem] font-semibold uppercase tracking-[0.16em] text-[var(--faint)]">
            Financial Crime Intelligence
          </span>
        )}
      </span>
    </span>
  );
}
