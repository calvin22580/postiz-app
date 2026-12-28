'use client';
// OURS (2026-12-28): with the server or the connection away, the calendar and
// the media library read as empty: "No posts", "You don't have any media yet",
// no channels. An owner thought everything they had scheduled was gone. This
// says it couldn't be loaded, and that nothing is lost. SWR keeps trying by
// itself, and the notice goes when an answer arrives.
import { FC } from 'react';
import useSWR from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// An error page is not an answer: SWR only tries again after a failure.
export const answered = async (response: Response) => {
  if (response.status >= 400) throw new Error(`${response.status}`);
  return response.json();
};

export const DidNotLoad: FC<{ what: 'posts' | 'media' }> = ({ what }) => {
  const t = useT();
  return (
    <div role="alert" className="mx-auto my-[12px] w-full max-w-[520px] rounded-[12px] bg-newColColor p-[16px] text-center text-[14px] leading-[1.6] text-newTextColor">
      {what === 'media'
        ? t('ours_media_not_loaded', 'We couldn’t load your photos and videos. They’re safe. Check your connection: we’ll keep trying.')
        : t('ours_calendar_not_loaded', 'We couldn’t load your calendar. Your posts and channels are safe, and scheduled posts still go out. Check your connection: we’ll keep trying.')}
    </div>
  );
};

// The channel list is read by the page around the calendar: without a fetcher
// this only looks at how that went.
export const CalendarDidNotLoad: FC<{ failed: boolean }> = ({ failed }) => {
  const { data, error } = useSWR('/integrations/list', null);
  return failed || (error && !data) ? <DidNotLoad what="posts" /> : null;
};
