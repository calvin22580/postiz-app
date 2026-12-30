export const dynamic = 'force-dynamic';
// OURS: photos into scheduled posts. New route, see apps/frontend/src/ours/photo-posts.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { PhotoPostsPage } from '@gitroom/frontend/ours/photo-posts/photo.posts.page';

export const metadata: Metadata = {
  title: `${brand.name} Photos to posts`,
  description: '',
};

export default function Page() {
  return <PhotoPostsPage />;
}
