export const dynamic = 'force-dynamic';
// OURS: one campaign. New route, see apps/frontend/src/ours/campaigns.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { CampaignPage } from '@gitroom/frontend/ours/campaigns/campaign.page';

export const metadata: Metadata = {
  title: `${brand.name} Promote something`,
  description: '',
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <CampaignPage id={(await params).id} />;
}
