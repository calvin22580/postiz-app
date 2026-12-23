// OURS: where Settings lands after deleting the account (QA R21-007).
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { AccountClosed } from '@gitroom/frontend/ours/account/account.closed';

export const dynamic = 'force-dynamic';

export const generateMetadata = (): Metadata => ({
  title: `Account closed | ${brand.name}`,
  description: '',
});

export default function Page() {
  return <AccountClosed />;
}
