import type { Metadata } from 'next';
import { Suspense } from 'react';
import DocsClient, { DocsLoading } from './DocsClient';

export const metadata: Metadata = {
  title: 'Docs · Technical documentation',
};

export default function Page() {
  return (
    <Suspense fallback={<DocsLoading />}>
      <DocsClient />
    </Suspense>
  );
}
