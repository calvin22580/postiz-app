'use client';
// OURS (2026-12-27): upstream mounts these on every page, where they wait, drawing
// nothing, for something to ask for the media library or a picture's settings.
// They bring the whole media library with them (uploads, thumbnails), so they are
// fetched at the first click, tap or key press, or once the page has been quiet.
// Whatever asks for them carries the same code, so they are always there first.
import { FC, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { part, tryAgain, whenQuiet } from '@gitroom/frontend/ours/speed/load.later';

const library = () => import('@gitroom/frontend/components/media/media.component');
const settings = () => import('@gitroom/frontend/components/launches/helpers/media.settings.component');

const ShowMediaBoxModal = dynamic(() => part(library, 'ShowMediaBoxModal', () => null), { ssr: false });
const MediaSettingsLayout = dynamic(() => part(settings, 'MediaSettingsLayout', () => null), { ssr: false });

const starts = ['pointerdown', 'keydown'] as const;

export const MediaWindows: FC = () => {
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    const want = () => setWanted(true);
    starts.forEach((start) => window.addEventListener(start, want, { once: true, capture: true }));
    whenQuiet(() => tryAgain(library).then(want));
    return () => starts.forEach((start) => window.removeEventListener(start, want, { capture: true }));
  }, []);
  return wanted ? (
    <>
      <ShowMediaBoxModal />
      <MediaSettingsLayout />
    </>
  ) : null;
};
