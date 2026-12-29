export const dynamic = 'force-dynamic';
// OURS: the hands-off month screen. New route, see apps/frontend/src/ours/month.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { MonthPage } from '@gitroom/frontend/ours/month/month.page';

export const metadata: Metadata = {
  title: `${brand.name} Your month`,
  description: '',
};

export default function Page() {
  return <MonthPage />;
}
