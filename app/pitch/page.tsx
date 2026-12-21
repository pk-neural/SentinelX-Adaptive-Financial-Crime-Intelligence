import type { Metadata } from 'next';
import PitchClient from './PitchClient';

export const metadata: Metadata = {
  title: 'Pitch · WCE Hackathon 2027',
};

export default function Page() {
  return <PitchClient />;
}
