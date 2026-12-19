// OURS: the assistant connector's consent screen. New route, see
// apps/frontend/src/ours/connector/consent.page.tsx. Its path starts with
// /oauth/authorize, so upstream's proxy lets signed-out visitors in: they sign
// in and come back here.
import { Metadata } from 'next';
import { cookies } from 'next/headers';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { ConsentPage } from '@gitroom/frontend/ours/connector/consent.page';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: `Connect an app to ${brand.name}`,
};

export default async function Page() {
  const auth = (await cookies()).get('auth');
  return <ConsentPage logged={!!auth?.name} />;
}
