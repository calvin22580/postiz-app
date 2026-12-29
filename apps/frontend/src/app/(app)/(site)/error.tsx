'use client';
// OURS (2026-12-28): a screen's own code didn't arrive (the signal dropped, or a
// new version went live meanwhile), or it stopped. Without this the whole page
// went white, menu included, with no way back but a reload.
import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';
import { DidNotLoad } from '@gitroom/frontend/ours/speed/load.later';

export default function SiteError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <div className="flex flex-1 items-center justify-center p-[20px]">
      <DidNotLoad />
    </div>
  );
}
