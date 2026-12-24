export const dynamic = 'force-dynamic';
// OURS: the "Promote something" screen. New route, see apps/frontend/src/ours/campaigns.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { CampaignsPage } from '@gitroom/frontend/ours/campaigns/campaigns.page';

export const metadata: Metadata = {
  title: `${brand.name} Promote something`,
  description: '',
};

export default function Page() {
  return <CampaignsPage />;
}
