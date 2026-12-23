export const dynamic = 'force-dynamic';
// OURS: the guided first week. New route, see apps/frontend/src/ours/first-week.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { FirstWeekPage } from '@gitroom/frontend/ours/first-week/first.week.page';

export const metadata: Metadata = {
  title: `${brand.name} Your first week`,
  description: '',
};

export default function Page() {
  return <FirstWeekPage />;
}
