'use client';
// OURS (2026-12-28): a phone's calendar opens on today, and posts scheduled in
// one go start tomorrow, so Day looked empty to an owner who had just filled
// the week after it. When Day or Week shows nothing, this says when the next
// post is due and goes there. Nothing about a day that has been.
import { FC, useCallback, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import dayjs from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { expandPostsList } from '@gitroom/helpers/utils/posts.list.minify';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { isUSCitizen } from '@gitroom/frontend/components/launches/helpers/isuscitizen.utils';
import { fromUtc, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { subscribeReloads } from '@gitroom/frontend/ours/calendar/calendar.hold';
import { focusRing } from '@gitroom/frontend/ours/first-week/first.week.prompt';

dayjs.extend(isoWeek);

// The next post to go out for the customer and channels on the calendar.
const useNextPost = (on: boolean, customer: string | null, channels: string[] | null) => {
  const fetch = useFetch();
  const query = new URLSearchParams({
    page: '0',
    limit: '1',
    state: 'scheduled',
    customer: customer || '',
    ...(channels ? { integrations: channels.join(',') } : {}),
  }).toString();
  const load = useCallback(async () => {
    const response = await fetch(`/posts/list?${query}`);
    if (!response.ok) throw new Error('load failed');
    return expandPostsList(await response.json()).posts[0] || null;
  }, [query]);
  return useSWR<{ publishDate: string } | null>(on ? `ours-next-post-${query}` : null, load, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });
};

export const NextPostNote: FC = () => {
  const t = useT();
  const { display, startDate, endDate, customer, posts, loading, integrations, selectedChannels, setFilters } = useCalendar();
  const box = useRef<HTMLDivElement>(null);
  const empty =
    (display === 'day' || display === 'week') &&
    !loading &&
    !posts.length &&
    !!integrations.length &&
    selectedChannels?.length !== 0 &&
    endDate >= newDayjs().format('YYYY-MM-DD');
  // upstream hands over a day's posts one render after it stops loading, so an
  // empty one is looked at once more
  const shown = [display, startDate, endDate, customer].join();
  const [emptyShown, setEmptyShown] = useState('');
  useEffect(() => setEmptyShown(empty ? shown : ''), [empty, shown]);
  const on = empty && emptyShown === shown;
  const { data, mutate } = useNextPost(on, customer, selectedChannels);
  useEffect(() => subscribeReloads(() => void mutate()), [mutate]);

  const next = on && data ? fromUtc(data.publishDate) : null;
  // one on the screen already: the calendar is a moment behind
  const later = next && next.format('YYYY-MM-DD') > endDate ? next : null;
  const range = later && (display === 'day' ? [later, later] : [later.startOf('isoWeek'), later.endOf('isoWeek')]);
  return (
    <div ref={box} role="status" tabIndex={-1} className="outline-none empty:hidden" data-testid="next-post-note">
      {later && (
        <p className="text-[14px] leading-[1.45]">
          {t('ours_next_post', 'Your next post is scheduled for {{day}} at {{time}}.', {
            day: later.format('dddd L'),
            time: later.format(isUSCitizen() ? 'hh:mm A' : 'LT'),
            interpolation: { escapeValue: false },
          })}{' '}
          <button
            type="button"
            className={clsx('rounded-[4px] font-[600] underline underline-offset-4', focusRing)}
            onClick={() => {
              // the button goes with the line, and focus would go with it
              box.current?.focus({ preventScroll: true });
              setFilters({ display: display as 'day' | 'week', customer, startDate: range[0].format('YYYY-MM-DD'), endDate: range[1].format('YYYY-MM-DD') });
            }}
          >
            {t('ours_next_post_go', 'Go to it')}
          </button>
        </p>
      )}
    </div>
  );
};
