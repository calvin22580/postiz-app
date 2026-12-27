export const dynamic = 'force-dynamic';
// OURS (2026-12-27): the Ideas screen. New route, see apps/frontend/src/ours/ideas.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { IdeasPage } from '@gitroom/frontend/ours/ideas/ideas.page';

export const metadata: Metadata = {
  title: `${brand.name} Ideas`,
  description: '',
};

export default function Page() {
  return <IdeasPage />;
}
