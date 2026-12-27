export const dynamic = 'force-dynamic';
// OURS: posts waiting for the owner's yes. New route, see apps/frontend/src/ours/sign-off.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { ApprovalsPage } from '@gitroom/frontend/ours/sign-off/approvals.page';

export const metadata: Metadata = {
  title: `${brand.name} Approvals`,
  description: '',
};

export default function Page() {
  return <ApprovalsPage />;
}
