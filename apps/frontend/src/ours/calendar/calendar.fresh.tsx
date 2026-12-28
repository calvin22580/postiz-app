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

// `reload` settles once the calendar has loaded; `failed` leaves an outage to
// SWR's own retries.
export const useFreshCalendar = (posts: Due[], reload: () => PromiseLike<unknown>, failed: boolean) => {
  const { mutate } = useSWRConfig();
  const latest = useRef({ posts, reload, failed });
  latest.current = { posts, reload, failed };
  // a second request would throw away a slow first one's answer
  const asking = useRef(false);
  // Signed out, no answer ever comes (did.not.load.tsx). Posts read later, such
  // as after the next save, mean the owner is back.
  useEffect(() => { asking.current = false; }, [posts]);
  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      last = Date.now();
      asking.current = true;
      const done = () => { asking.current = false; };
      latest.current.reload().then(done, done);
      mutate('notifications-list');
    };
    const tick = setInterval(() => {
      const late = waitingFor(latest.current.posts);
      if (document.hidden || asking.current || latest.current.failed) return;
      if (late < 2 * MINUTE || (late < Infinity && Date.now() - last >= MINUTE)) refresh();
    }, 10 * SECOND);
    const back = () => {
      if (!document.hidden && !asking.current && Date.now() - last >= 30 * SECOND) refresh();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', back);
    };
  }, [mutate]);
};
