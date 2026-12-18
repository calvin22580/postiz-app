export const dynamic = 'force-dynamic';
// OURS (2026-12-14): match the AI assistants menu.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { ConnectorPage } from '@gitroom/frontend/ours/connector/connector.page';

export const metadata: Metadata = {
  title: `AI assistants | ${brand.name}`,
  description: '',
};

export default function Page() {
  return <ConnectorPage />;
}
