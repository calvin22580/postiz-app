export const dynamic = 'force-dynamic';
// OURS: the "What this brought you" screen. New route, see apps/frontend/src/ours/brought.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { BroughtPage } from '@gitroom/frontend/ours/brought/brought.page';

export const metadata: Metadata = {
  title: `${brand.name} What this brought you`,
  description: '',
};

export default function Page() {
  return <BroughtPage />;
}
