// OURS (2026-12-24): where a team invitation email leads, signed in or not.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { JoinTeam } from '@gitroom/frontend/ours/team/join.team';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: `${brand.name} Team invitation`,
  description: '',
  referrer: 'no-referrer',
  robots: { index: false },
};

export default async function Page() {
  return <JoinTeam />;
}
