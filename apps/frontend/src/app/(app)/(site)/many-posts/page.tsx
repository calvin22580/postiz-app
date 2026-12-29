export const dynamic = 'force-dynamic';
// OURS: many posts at once. New route, see apps/frontend/src/ours/many-posts.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { ManyPostsPage } from '@gitroom/frontend/ours/many-posts/many.posts.page';

export const metadata: Metadata = {
  title: `${brand.name} Add many posts`,
  description: '',
};

export default function Page() {
  return <ManyPostsPage />;
}
