'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Search, Sparkles, TriangleAlert } from 'lucide-react';
import { apiSend } from '@/lib/api';
import type { NlSearchResponse } from '@/lib/types';

const FALLBACK_EXAMPLES = [
  'Which alerts are part of a cycle?',
  'Compare the first and last third of the alert window',
  'Investigate SX-0001',
  'Show top alerts by risk',
  'Who does 812D1AC00 transact with?',
];

export function NlSearchBox({
  initialQuery = '',
  autoFocus = false,
  onResult,
}: {
  initialQuery?: string;
  autoFocus?: boolean;
  onResult?: (result: NlSearchResponse | null) => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [result, setResult] = useState<NlSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState('');

  async function run(text: string) {
    const trimmed = text.trim();
    if (!trimmed) {
      setError('Type a question about the alerts, accounts, cycles or time windows.');
      return;
    }
    if (trimmed.length > 300) {
      setError('Keep the question under 300 characters.');
      return;
    }
    setLoading(true);
    setError(null);
    setLastSubmitted(trimmed);
    try {
      const response = await apiSend<NlSearchResponse>('/api/search/nl', 'POST', { query: trimmed });
      setResult(response);
      onResult?.(response);
    } catch (err) {
      setResult(null);
      onResult?.(null);
      setError(err instanceof Error ? err.message : 'The search could not be completed.');
    } finally {
      setLoading(false);
    }
  }

  const examples = result?.examples?.length ? result.examples : FALLBACK_EXAMPLES;

  return (
    <div className="space-y-3">
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void run(query);
        }}
      >
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Ask SentinelX in plain language</span>
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--faint)]" aria-hidden="true" />
          <input
            className="field-input pl-10"
            value={query}
            autoFocus={autoFocus}
            maxLength={300}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="e.g. Which alerts sit on a cycle? Or: compare the first and last week"
            aria-invalid={Boolean(error)}
          />
        </label>
        <button type="submit" className="btn btn-primary shrink-0" disabled={loading}>
          {loading ? 'Searching…' : 'Run search'}
          {!loading ? <ArrowRight size={15} aria-hidden="true" /> : null}
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="t-micro mr-1 text-[var(--faint)]">Try</span>
        {examples.slice(0, 5).map((example) => (
          <button
            key={example}
            type="button"
            className="chip"
            onClick={() => {
              setQuery(example);
              void run(example);
            }}
          >
            {example}
          </button>
        ))}
      </div>

      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[rgba(255,116,130,.34)] bg-[var(--danger-soft)] px-3.5 py-3">
          <p className="t-sm text-[var(--text-2)]">{error}</p>
          {lastSubmitted ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void run(lastSubmitted)}>
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {loading ? (
        <div className="panel space-y-2.5 p-4" role="status" aria-live="polite">
          <div className="skeleton h-3 w-24" />
          <div className="skeleton h-4 w-11/12" />
          <div className="skeleton h-4 w-7/12" />
          <span className="sr-only">Running grounded search…</span>
        </div>
      ) : null}

      {result && !loading ? (
        <div
          className={`panel p-4 sm:p-5 ${result.supported ? '' : 'border-[rgba(245,184,90,.3)]'}`}
          aria-live="polite"
        >
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <span className={result.supported ? 'badge badge-low' : 'badge badge-medium'}>
              {result.supported ? <Sparkles size={12} aria-hidden="true" /> : <TriangleAlert size={12} aria-hidden="true" />}
              {result.supported ? result.intent.replaceAll('_', ' ') : 'not supported'}
            </span>
            <span className="t-micro text-[var(--faint)]">
              Deterministic intent router · no external LLM · grounded in supplied artifacts
            </span>
          </div>
          <p className="t-body whitespace-pre-line text-[var(--text)]">{result.answer}</p>
          {result.supported && result.navigation ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => router.push(result.navigation as string)}>
                Open in workspace <ArrowRight size={14} aria-hidden="true" />
              </button>
              <span className="t-micro mono-id text-[var(--faint)]">{result.navigation}</span>
            </div>
          ) : null}
          {!result.supported ? (
            <p className="t-sm mt-3 text-[var(--muted)]">
              The router recognises questions about cycles, alert details, accounts, top alerts and time-window comparisons. Pick one of the examples above.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
