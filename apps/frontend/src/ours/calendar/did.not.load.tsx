'use client';
// OURS (2026-12-28): with the server or the connection away, the calendar and
// the media library read as empty: "No posts", "You don't have any media yet",
// no channels. An owner thought everything they had scheduled was gone. This
// says it couldn't be loaded, and that nothing is lost. SWR keeps trying by
// itself, Try again asks at once, and the notice goes when an answer arrives.
import { FC } from 'react';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// An error page is not an answer: SWR only tries again after a failure. Signed
// out, trying again would only ask the owner once more to sign in
// (editor/signed.out.tsx), so what is on the screen stays.
export const answered = async (response: Response) => {
  if (response.status === 401) return new Promise<never>(() => {});
  if (response.status >= 400) throw new Error(`${response.status}`);
  return response.json();
};

export const DidNotLoad: FC<{ what: 'posts' | 'media' | 'notifications'; retry: () => void }> = ({ what, retry }) => {
  const t = useT();
  return (
    <div role="alert" className="mx-auto my-[12px] w-full max-w-[520px] rounded-[12px] bg-newColColor p-[16px] text-center text-[14px] leading-[1.6] text-newTextColor">
      {what === 'media'
        ? t('ours_media_not_loaded', 'We couldn’t load your photos and videos. They’re safe. We’ll keep trying. If this doesn’t go away, check your connection.')
        : what === 'notifications'
        ? t('ours_notifications_not_loaded', 'We couldn’t load your notifications just now.')
        : t('ours_calendar_not_loaded', 'We couldn’t load your calendar. Your posts and channels are safe. We’ll keep trying. If this doesn’t go away, check your connection.')}{' '}
      <button type="button" className="underline underline-offset-4" onClick={retry}>
        {t('try_again', 'Try again')}
      </button>
    </div>
  );
};

export const useDidNotLoad = () => {
  const { failed } = useCalendar();
  const { data: channels, error } = useIntegrationList();
  return failed || (!!error && !channels?.length);
};

export const CalendarDidNotLoad: FC = () => {
  const { reloadCalendarView } = useCalendar();
  const { mutate: reloadChannels } = useIntegrationList();
  const retry = () => {
    reloadCalendarView();
    reloadChannels();
  };
  return useDidNotLoad() ? <DidNotLoad what="posts" retry={retry} /> : null;
};
