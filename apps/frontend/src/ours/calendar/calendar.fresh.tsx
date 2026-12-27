'use client';
// OURS (2026-12-27): the open calendar and the bell say what happened to a
// post without a reload. Upstream asks for the posts again once an hour, so
// after Post now a refused post went on looking fine, and while the server
// was down the month looked empty. While a post is going out we ask every few
// seconds, and again when the owner comes back to the tab. A repeating post is
// watched the first time only: its later dates share one stored state.
import { FC, useEffect, useRef } from 'react';
import { useSWRConfig } from 'swr';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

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
  useEffect(() => {
    let last = Date.now();
    // a second request would throw away a slow first one's answer
    let asking = false;
    const refresh = () => {
      last = Date.now();
      asking = true;
      const done = () => { asking = false; };
      latest.current.reload().then(done, done);
      mutate('notifications-list');
    };
    const tick = setInterval(() => {
      const late = waitingFor(latest.current.posts);
      if (document.hidden || asking || latest.current.failed) return;
      if (late < 2 * MINUTE || (late < Infinity && Date.now() - last >= MINUTE)) refresh();
    }, 10 * SECOND);
    const back = () => {
      if (!document.hidden && !asking && Date.now() - last >= 30 * SECOND) refresh();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', back);
    };
  }, [mutate]);
};

// An error page from the server is no answer. Read as one, it looked like a
// calendar with nothing in it.
export const answered = (response: Response) => {
  if (response.status >= 500) throw new Error(`The server answered ${response.status}`);
  return response;
};

export const NotLoaded: FC<{ what: 'posts' | 'media' | 'notifications'; failed: boolean; retry: () => void }> = ({ what, failed, retry }) => {
  const t = useT();
  if (!failed) return null;
  const words = {
    posts: t('ours_posts_not_loaded', 'We couldn’t load your posts just now. This doesn’t delete or change any of them.'),
    media: t('ours_media_not_loaded', 'We couldn’t load your media just now. This doesn’t delete any of it.'),
    notifications: t('ours_notifications_not_loaded', 'We couldn’t load your notifications just now.'),
  };
  return (
    <div role="alert" data-testid={`${what}-not-loaded`} className="rounded-[8px] bg-btnSimple px-[16px] py-[12px] text-center text-[14px] leading-[1.6] text-btnText">
      {words[what]}{' '}
      <button type="button" className="underline underline-offset-4" onClick={retry}>
        {t('try_again', 'Try again')}
      </button>
    </div>
  );
};
