export const dynamic = 'force-dynamic';
// OURS (2026-12-27): the "Link page" screen. New route, see apps/frontend/src/ours/link-page.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { LinkPageScreen } from '@gitroom/frontend/ours/link-page/link.page.screen';

export const metadata: Metadata = {
  title: `${brand.name} Link page`,
  description: '',
};

export default function Page() {
  return <LinkPageScreen />;
}
