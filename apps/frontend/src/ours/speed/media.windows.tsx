'use client';
// OURS (2026-12-27): upstream mounts these on every page, where they wait, drawing
// nothing, for something to ask for the media library or a picture's settings.
// They bring the whole media library with them (uploads, thumbnails), so they are
// fetched at the first click, tap or key press, or once the page has been quiet.
// They are drawn only once both have arrived: a try with no connection leaves
// nothing broken behind, and the next click tries again.
import { FC, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { part, whenQuiet } from '@gitroom/frontend/ours/speed/load.later';

const library = () => import('@gitroom/frontend/components/media/media.component');
const settings = () => import('@gitroom/frontend/components/launches/helpers/media.settings.component');

const ShowMediaBoxModal = dynamic(() => part(library, 'ShowMediaBoxModal', () => null), { ssr: false });
const MediaSettingsLayout = dynamic(() => part(settings, 'MediaSettingsLayout', () => null), { ssr: false });

const starts = ['pointerdown', 'keydown'] as const;

export const MediaWindows: FC = () => {
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (arrived) return;
    const fetchBoth = () => Promise.all([library(), settings()]).then(() => setArrived(true));
    const start = () => {
      fetchBoth().catch((): void => undefined);
    };
    starts.forEach((name) => window.addEventListener(name, start, { capture: true }));
    whenQuiet(fetchBoth);
    return () => starts.forEach((name) => window.removeEventListener(name, start, { capture: true }));
  }, [arrived]);
  return arrived ? (
    <>
      <ShowMediaBoxModal />
      <MediaSettingsLayout />
    </>
  ) : null;
};
