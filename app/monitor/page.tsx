import type { Metadata } from 'next';
import MonitorClient from './MonitorClient';

export const metadata: Metadata = {
  title: 'Monitor · Drift & snapshots',
};

export default function Page() {
  return <MonitorClient />;
}
