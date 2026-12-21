import type { Metadata } from 'next';
import { Suspense } from 'react';
import ConnectClient, { ConnectLoading } from './ConnectClient';

export const metadata: Metadata = {
  title: 'Connect · Graph investigation',
};

export default function Page() {
  return (
    <Suspense fallback={<ConnectLoading />}>
      <ConnectClient />
    </Suspense>
  );
}
