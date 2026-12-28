'use client';
// OURS: parts of the app that are downloaded when they are needed, not with
// every page. Upstream puts the post editor, charts, admin tools and billing
// screens in the first download of the Calendar, about 2.4 MB of code before
// anything shows. Most files in this folder stand in for one upstream module and
// fetch the real one when it is first drawn: next/with-ours.mjs points the imports
// here, so upstream's files stay as they are. first.billing and media.windows are
// imported by upstream's layout instead (UPSTREAM_PATCHES.md).
import { ComponentProps, ComponentType, FC, useEffect, useState } from 'react';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { tryAgain } from '@gitroom/frontend/ours/speed/try.again';

// Whether the owner's connection works: any answer from our own address will do,
// "not found" too. This one comes from the Worker in front of the app
// (ours/deploy/cloudflare/src/hidden.paths.ts), so it comes at once even while
// the app restarts. No answer in five seconds counts as no connection.
export const ASKED = '/api/docs';

export const siteAnswers = async () => {
  try {
    await fetch(ASKED, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(5000) });
    return true;
  } catch {
    return false;
  }
};

// Shown in place of a part that still didn't arrive, for example when the
// connection is gone or a new version of the app went live meanwhile.
export const DidNotLoad: FC<{ onClose?: () => void }> = ({ onClose }) => {
  const t = useT();
  const [ourSide, setOurSide] = useState<boolean>();
  useEffect(() => {
    siteAnswers().then(setOurSide);
  }, []);

  // a moment, so that the message doesn't change while it is being read
  if (ourSide === undefined) return <LoadingComponent />;

  return (
    <div role="alert" className="flex flex-col items-center gap-[12px] mx-auto my-[40px] max-w-[420px] rounded-[12px] bg-newBgColorInner p-[24px] text-center text-[14px] text-newTextColor">
      <p>
        {ourSide
          ? t('ours_part_not_loaded_our_side', 'This part of the page didn’t load. It looks like a problem on our side. Please refresh the page in a moment.')
          : t('ours_part_not_loaded', 'This part of the page didn’t load. Check your connection, then refresh the page.')}
      </p>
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

// For a window opened over unsaved work. next/dynamic remembers a failure until the
// page is refreshed, which loses that work: this tries again each time it is opened.
export const windowPart = <M, K extends keyof M>(
  load: () => Promise<M>,
  name: K,
  failed: FC<ComponentProps<M[K] & ComponentType<any>>>
) => {
  type Props = ComponentProps<M[K] & ComponentType<any>>;
  let real: FC<Props> | undefined;
  const fetched = async () => {
    const all = await load();
    real = all[name] as FC<Props>;
    return all;
  };
  const Window: FC<Props> = (props) => {
    const [Shown, setShown] = useState(() => real);
    useEffect(() => {
      if (!Shown) part(fetched, name, failed as FC).then((got) => setShown(() => got as FC<Props>));
    }, [Shown]);
    return Shown ? <Shown {...props} /> : <LoadingComponent />;
  };
  return Object.assign(Window, { fetched });
};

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
