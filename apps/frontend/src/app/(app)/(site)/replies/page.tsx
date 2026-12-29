export const dynamic = 'force-dynamic';
// OURS: the "Replies" screen. New route, see apps/frontend/src/ours/replies.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { RepliesPage } from '@gitroom/frontend/ours/replies/replies.page';

export const metadata: Metadata = {
  title: `${brand.name} Replies`,
  description: '',
};

export default function Page() {
  return <RepliesPage />;
}
