import type { Metadata } from 'next';
import { Suspense } from 'react';
import CasesClient, { CasesLoading } from './CasesClient';

export const metadata: Metadata = {
  title: 'Cases · Investigation workspace',
};

export default function Page() {
  return (
    <Suspense fallback={<CasesLoading />}>
      <CasesClient />
    </Suspense>
  );
}
