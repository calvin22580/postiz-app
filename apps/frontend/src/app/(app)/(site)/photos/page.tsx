export const dynamic = 'force-dynamic';
// OURS: the Photos screen. New route, see apps/frontend/src/ours/photos.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { PhotosPage } from '@gitroom/frontend/ours/photos/photos.page';

export const metadata: Metadata = {
  title: `${brand.name} Photos`,
  description: '',
};

export default function Page() {
  return <PhotosPage />;
}
