'use client';
// OURS (2026-12-27): the open calendar and the bell say what happened to a
// post without a reload. Upstream asks for the posts again once an hour, so
// after Post now a refused post went on looking fine. While a post is going
// out we ask every few seconds, and again when the owner comes back to the
// tab. A repeating post is watched the first time only: its later dates share
// one stored state.
import { useEffect, useRef } from 'react';
import { useSWRConfig } from 'swr';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';

type Due = { state: string; publishDate: string | Date };

const SECOND = 1000;
const MINUTE = 60 * SECOND;

// How long after its time the newest post that should be out by now is still
// waiting. A busy platform is asked again for much longer than this: the
// hourly refresh and coming back to the tab cover that.
export const waitingFor = (posts: Due[], now = Date.now()) =>
  Math.min(
    ...posts
      .filter(({ state }) => state === 'QUEUE')
      .map(({ publishDate }) => now - fromUtc(publishDate as string).valueOf())
      .filter((late) => late >= 0 && late < 15 * MINUTE)
  );

// `key` is the shown view's own in SWR, which knows whether it is being read
// now (signed out, that read never ends: did.not.load.tsx) or has failed, and
// then tries again by itself.
export const useFreshCalendar = (posts: Due[], reload: () => void, key: string) => {
  const { cache, mutate } = useSWRConfig();
  const latest = useRef({ posts, reload, key });
  latest.current = { posts, reload, key };
  useEffect(() => {
    let last = Date.now();
    let watching = false;
    // a second request would throw away a slow first one's answer
    const reading = (name: string) => !!cache.get(name)?.isValidating;
    const failed = (name: string) => !!cache.get(name)?.error;
    const refresh = () => {
      last = Date.now();
      latest.current.reload();
    };
    const bell = () => {
      if (!reading('notifications-list') && !failed('notifications-list')) mutate('notifications-list');
    };
    const tick = setInterval(() => {
      const { posts: shown, key: view } = latest.current;
      if (document.hidden || reading(view) || failed(view)) return;
      const late = waitingFor(shown);
      if (late < 2 * MINUTE || (late < Infinity && Date.now() - last >= MINUTE)) {
        watching = true;
        refresh();
        bell();
      } else if (watching && late === Infinity && !reading('notifications-list')) {
        // the notice is written just after the post is marked as failed, so an
        // answer already on its way may be too old to have it
        watching = false;
        bell();
      }
    }, 10 * SECOND);
    // SWR asks for the bell itself then. After an outage its next try at the
    // calendar can be many minutes away, so a failed one is asked for too.
    const back = () => {
      if (!document.hidden && !reading(latest.current.key) && Date.now() - last >= 30 * SECOND) refresh();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', back);
    };
  }, [cache, mutate]);
};
