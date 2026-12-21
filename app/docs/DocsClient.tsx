'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowRight, BookOpen, Download, FileText, RefreshCw } from 'lucide-react';
import {
  EmptyState,
  ErrorPanel,
  InfoNote,
  PageIntro,
  Skeleton,
  SkeletonPanel,
} from '@/components/ui';
import { formatTimestamp } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { DocDetail } from '@/lib/types';

interface DocIndexResponse {
  items: {
    slug: string;
    title: string;
    summary: string;
    filename: string;
    available: boolean;
    words: number;
    updated_at: string;
  }[];
}

export function DocsLoading() {
  return (
    <div className="page-wrap space-y-5">
      <Skeleton className="h-9 w-80" />
      <Skeleton className="h-4 w-2/3" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <SkeletonPanel rows={7} />
        <SkeletonPanel rows={14} />
      </div>
    </div>
  );
}

export default function DocsClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const spKey = searchParams.toString();
  const slug = searchParams.get('doc') || 'tech-note';

  const index = useApi<DocIndexResponse>('/api/docs');
  const doc = useApi<DocDetail>(`/api/docs/${encodeURIComponent(slug)}`);

  const selectDoc = useCallback(
    (next: string) => {
      const params = new URLSearchParams(spKey);
      params.set('doc', next);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, spKey]
  );

  function download() {
    if (!doc.data) return;
    const blob = new Blob([doc.data.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = doc.data.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const items = index.data?.items ?? [];

  return (
    <div className="page-wrap">
      <PageIntro
        eyebrow="Module 08 · Docs"
        title="Technical documentation, written for review"
        description="Technical note, architecture, API reference, limitations, demo script, pitch narrative and artifact inventory. Every figure matches what the API reports."
        actions={
          <Link href="/docs/?doc=demo-script" className="btn btn-secondary">
            <BookOpen size={15} aria-hidden="true" /> Open demo script
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[270px_minmax(0,1fr)] lg:items-start">
        <aside className="panel p-3 lg:sticky lg:top-20" aria-label="Documentation index">
          <div className="lg:hidden">
            <label htmlFor="doc-select" className="field-label px-2">
              Choose a document
            </label>
            <select id="doc-select" className="field-select mb-2" value={slug} onChange={(event) => selectDoc(event.target.value)}>
              {items.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.title}
                </option>
              ))}
            </select>
          </div>
          <nav className="hidden space-y-1 lg:block">
            {index.loading && !index.data
              ? [0, 1, 2, 3, 4, 5, 6].map((item) => <Skeleton key={item} className="h-14 w-full" />)
              : items.map((item) => {
                  const active = item.slug === slug;
                  return (
                    <button
                      key={item.slug}
                      type="button"
                      onClick={() => selectDoc(item.slug)}
                      className={`w-full rounded-[var(--radius-sm)] border px-3 py-2.5 text-left transition-colors ${
                        active ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-transparent hover:border-[var(--line)] hover:bg-white/[0.02]'
                      }`}
                      aria-current={active ? 'page' : undefined}
                    >
                      <span className={`t-sm block font-medium ${active ? 'text-[var(--text)]' : 'text-[var(--text-2)]'}`}>{item.title}</span>
                      <span className="t-micro mt-0.5 line-clamp-2 block text-[var(--muted)]">{item.summary}</span>
                    </button>
                  );
                })}
          </nav>
          <div className="mt-3 border-t border-[var(--line)] px-2 pt-3">
            <Link href="/docs/?doc=artifacts" className="link-accent t-sm inline-flex items-center gap-1.5">
              Verify artifact hashes <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </aside>

        <article className="panel min-w-0 p-5 sm:p-7" aria-live="polite">
          {doc.loading && !doc.data ? (
            <SkeletonPanel rows={16} />
          ) : doc.error && !doc.data ? (
            <ErrorPanel message={doc.error} onRetry={doc.reload} title="Document could not be loaded" />
          ) : doc.data ? (
            <>
              <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] pb-5">
                <div className="min-w-0">
                  <p className="eyebrow mb-2">{doc.data.filename}</p>
                  <h2 className="t-h1">{doc.data.title}</h2>
                  <p className="t-sm mt-2 text-[var(--muted)]">{doc.data.summary}</p>
                  <p className="t-micro mt-2 text-[var(--muted)]">
                    {doc.data.words.toLocaleString('en-US')} words · updated {formatTimestamp(doc.data.updated_at)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={download}>
                    <Download size={14} aria-hidden="true" /> Download .md
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => doc.reload()} aria-label="Reload document">
                    <RefreshCw size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="prose-sx">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    a: ({ href, children }) =>
                      href && /^https?:\/\//.test(href) ? (
                        <a href={href} target="_blank" rel="noreferrer">
                          {children}
                        </a>
                      ) : (
                        <Link href={href ?? '#'}>{children}</Link>
                      ),
                    table: ({ children }) => (
                      <div className="table-wrap">
                        <table className="data-table compact">{children}</table>
                      </div>
                    ),
                  }}
                >
                  {doc.data.content}
                </ReactMarkdown>
              </div>
            </>
          ) : (
            <EmptyState icon={<FileText size={22} aria-hidden="true" />} title="Document not found" description="Choose another document from the index." />
          )}
        </article>
      </div>

      <div className="mt-5">
        <InfoNote tone="info" title="Stay inside the evidence">
          These documents describe the supplied artifacts and the running application only. Where a pipeline component or metric was not supplied,
          the docs say so and the UI shows the same gap.
        </InfoNote>
      </div>
    </div>
  );
}
