'use client';
// OURS: parts of the app that are downloaded when they are needed, not with
// every page. Upstream puts the post editor, charts, admin tools and billing
// screens in the first download of the Calendar, about 2.4 MB of code before
// anything shows. Most files in this folder stand in for one upstream module and
// fetch the real one when it is first drawn: next/with-ours.mjs points the imports
// here, so upstream's files stay as they are. first.billing and media.windows are
// imported by upstream's layout instead (UPSTREAM_PATCHES.md).
import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A phone that drops its connection for a moment gets two more tries.
export const tryAgain = async <T,>(load: () => Promise<T>, pauses = [500, 2000]): Promise<T> => {
  for (const pause of pauses) {
    try {
      return await load();
    } catch {
      await wait(pause);
    }
  }
  return load();
};

// Shown in place of a part that still didn't arrive, for example when the
// connection is gone or a new version of the app went live meanwhile.
export const DidNotLoad: FC<{ onClose?: () => void }> = ({ onClose }) => {
  const t = useT();
  return (
    <div role="alert" className="flex flex-col items-center gap-[12px] mx-auto my-[40px] max-w-[420px] rounded-[12px] bg-newBgColorInner p-[24px] text-center text-[14px] text-newTextColor">
      <p>{t('ours_part_not_loaded', 'This part of the page didn’t load. Check your connection, then refresh the page.')}</p>
      <button
        type="button"
        className="h-[40px] px-[16px] rounded-[8px] bg-btnPrimary text-white"
        onClick={() => window.location.reload()}
      >
        {t('ours_refresh_page', 'Refresh the page')}
      </button>
      {onClose && (
        <button type="button" className="h-[40px] px-[16px] rounded-[8px] bg-btnSimple text-btnText" onClick={onClose}>
          {t('close', 'Close')}
        </button>
      )}
    </div>
  );
};

// For next/dynamic: the named component, or the message above.
export const part = <M, K extends keyof M>(load: () => Promise<M>, name: K, failed: FC = DidNotLoad) =>
  tryAgain(load).then(
    (all) => all[name],
    (): M[K] => failed as unknown as M[K]
  );

// Fetches something the owner is likely to open next, once the page has loaded
// and the browser has nothing else to do. Never for someone saving data.
export const whenQuiet = (load: () => Promise<unknown>) => {
  if (typeof window === 'undefined') return;
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const go = () => {
    load().catch((): void => undefined);
  };
  const soon = () =>
    setTimeout(() => ('requestIdleCallback' in window ? window.requestIdleCallback(go, { timeout: 10000 }) : go()), 2500);
  if (document.readyState === 'complete') soon();
  else window.addEventListener('load', soon, { once: true });
};
