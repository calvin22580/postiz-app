export const dynamic = 'force-dynamic';
// OURS: "Use Kanosena in Claude" (the assistant connector). New route, see apps/frontend/src/ours/connector.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { ConnectorPage } from '@gitroom/frontend/ours/connector/connector.page';

export const metadata: Metadata = {
  title: `Use ${brand.name} in Claude`,
  description: '',
};

export default function Page() {
  return <ConnectorPage />;
}
