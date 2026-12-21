import type { Metadata } from 'next';
import { Suspense } from 'react';
import FeedbackClient, { FeedbackLoading } from './FeedbackClient';

export const metadata: Metadata = {
  title: 'Feedback · Analyst reviews',
};

export default function Page() {
  return (
    <Suspense fallback={<FeedbackLoading />}>
      <FeedbackClient />
    </Suspense>
  );
}
