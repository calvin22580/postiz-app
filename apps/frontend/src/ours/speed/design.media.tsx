'use client';
// OURS: Design Media, fetched when it is opened. It opens over a post that may
// not be saved yet, so a failed download offers Close, not only a refresh.
import { DidNotLoad, windowPart } from '@gitroom/frontend/ours/speed/load.later';

export const DesignMedia = windowPart(
  () => import('@gitroom/frontend/components/launches/polonto'),
  'default',
  ({ closeModal }) => <DidNotLoad onClose={closeModal} />
);
