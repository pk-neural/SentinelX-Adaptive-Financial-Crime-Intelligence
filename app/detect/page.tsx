import type { Metadata } from 'next';
import { Suspense } from 'react';
import DetectClient, { DetectLoading } from './DetectClient';

export const metadata: Metadata = {
  title: 'Detection queue',
};

export default function Page() {
  return (
    <Suspense fallback={<DetectLoading />}>
      <DetectClient />
    </Suspense>
  );
}
