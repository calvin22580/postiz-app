'use client';
// OURS (2026-12-27): what Day shows when it has nothing to draw. Day is made
// of the channels' posting times and the day's posts, so a new owner with no
// channel saw an empty white screen, and Day is what a phone opens on.
import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useAddProvider } from '@gitroom/frontend/components/launches/add.provider.component';
import { useDidNotLoad } from '@gitroom/frontend/ours/calendar/did.not.load';

export const EmptyDay: FC = () => {
  const t = useT();
  const { integrations, loading } = useCalendar();
  const addChannel = useAddProvider();
  const none = !integrations.length;
  const didNotLoad = useDidNotLoad();
  // its posts may be on their way, or CalendarDidNotLoad says why there are none
  if ((loading && !none) || didNotLoad) return null;
  return (
    <div
      className="flex flex-1 flex-col items-center justify-center gap-[8px] px-[16px] py-[32px] text-center"
      data-testid="empty-day"
    >
      <h2 className="text-[18px] font-[600] leading-[1.35]">
        {none
          ? t('ours_empty_day_title', 'Connect your first channel')
          : t('ours_empty_day_no_posts', 'No posts to show for this day')}
      </h2>
      <p className="max-w-[300px] text-[14px] leading-[1.5] text-textItemBlur">
        {none
          ? t('ours_empty_day_text', 'Your posting times will show here, ready for you to fill.')
          : t('ours_empty_day_no_posts_text', 'Choose Create Post to add one.')}
      </p>
      {none && (
        <button
          type="button"
          onClick={addChannel}
          className="mt-[10px] min-h-[44px] rounded-[10px] bg-btnPrimary px-[22px] text-[15px] font-[600] text-white focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2"
        >
          {t('add_channel', 'Add Channel')}
        </button>
      )}
    </div>
  );
};
