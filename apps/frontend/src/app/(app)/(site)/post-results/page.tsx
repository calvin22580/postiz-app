export const dynamic = 'force-dynamic';
// OURS: "How your posts did". New route, see apps/frontend/src/ours/post-results.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { PostResultsPage } from '@gitroom/frontend/ours/post-results/post.results.page';

export const metadata: Metadata = {
  title: `${brand.name} How your posts did`,
  description: '',
};

export default function Page() {
  return <PostResultsPage />;
}
