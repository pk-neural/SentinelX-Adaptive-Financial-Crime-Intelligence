import type { Metadata } from 'next';
import ModelClient from './ModelClient';

export const metadata: Metadata = {
  title: 'Model intelligence',
};

export default function Page() {
  return <ModelClient />;
}
