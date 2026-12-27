'use client';
// OURS (2026-12-27): offers back the new post that was being written when the
// page went away (kept.post.ts), at the top of the calendar.
import { FC, useEffect, useState } from 'react';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { ReconnectBanner } from '@gitroom/frontend/components/launches/reconnect.suggested';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { dropKeptPost, KeptPost, keptPost, putBack } from '@gitroom/frontend/ours/editor/kept.post';

const button =
  'inline-flex min-h-[36px] items-center justify-center rounded-[8px] px-[12px] py-[6px] text-[13px] font-[500] mobile:min-h-[44px] mobile:flex-1';

// the first words of it, or of a channel's own version
const firstWords = ({ global, internal }: KeptPost) =>
  [...global, ...internal.flatMap(({ value }) => value)]
    .map(({ content }) => stripHtmlValidation('normal', content || '', false, true).replace(/\s+/g, ' ').trim())
    .find(Boolean);

export const KeptPostNotice: FC = () => {
  const t = useT();
  const user = useUser();
  const modal = useModals();
  const { integrations, reloadCalendarView } = useCalendar();
  const [kept, setKept] = useState<KeptPost>();
  // storage is the browser's, so not while the server draws the page
  useEffect(() => setKept(keptPost(user)), [user?.id, user?.orgId]);
  if (!kept || !integrations.length) {
    return null;
  }

  const words = firstWords(kept);
  const drop = () => {
    dropKeptPost();
    setKept(undefined);
  };
  const open = () => {
    drop();
    const { date, selectedChannels } = putBack(kept);
    modal.openModal({
      id: 'add-edit-modal',
      closeOnClickOutside: false,
      removeLayout: true,
      closeOnEscape: false,
      withCloseButton: false,
      askClose: true,
      fullScreen: true,
      classNames: { modal: 'w-[100%] max-w-[1400px] text-textColor' },
      children: (
        <AddEditModal
          allIntegrations={integrations.map((p) => ({ ...p }))}
          integrations={integrations}
          selectedChannels={selectedChannels}
          reopenModal={open}
          mutate={reloadCalendarView}
          date={date}
        />
      ),
      size: '80%',
      title: '',
    });
  };

  return (
    <ReconnectBanner
      title={t('ours_kept_post', 'You were writing a post')}
      description={
        (words ? `“${words.length > 80 ? words.slice(0, 80).trim() + '…' : words}” ` : '') +
        t('ours_kept_post_text', 'It hasn’t been saved or scheduled. If you’d changed a channel’s settings, set them again.')
      }
    >
      <div className="flex gap-[8px]">
        <button type="button" className={`${button} bg-btnPrimary text-white`} onClick={open}>
          {t('ours_kept_post_open', 'Carry on writing')}
        </button>
        <button type="button" className={`${button} border border-newTableBorder`} onClick={drop}>
          {t('ours_kept_post_drop', 'Delete it')}
        </button>
      </div>
    </ReconnectBanner>
  );
};
