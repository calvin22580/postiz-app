'use client';
// OURS (2026-12-27): offers back the new post that was being written when the
// page went away (kept.post.ts), at the top of the calendar.
import { FC, useEffect, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { ReconnectBanner } from '@gitroom/frontend/components/launches/reconnect.suggested';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { fromUtc, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { useChannelLabel } from '@gitroom/frontend/ours/channels/channel.label';
import { dropKeptPost, KeptPost, keptPosts, leftOut, putBack } from '@gitroom/frontend/ours/editor/kept.post';

const button =
  'inline-flex min-h-[36px] items-center justify-center rounded-[8px] px-[12px] py-[6px] text-[13px] font-[500] mobile:min-h-[44px] mobile:flex-1';

// React shows a name as it is, so "&" mustn't become "&amp;"
const plain = { interpolation: { escapeValue: false } };

// the first words of it, or of a channel's own version
const firstWords = ({ global, internal }: KeptPost) =>
  [...global, ...internal.flatMap(({ value }) => value)]
    .map(({ content }) => stripHtmlValidation('normal', content || '', false, true).replace(/\s+/g, ' ').trim())
    .find(Boolean);

const Kept: FC<{ kept: KeptPost; onGone: () => void }> = ({ kept, onGone }) => {
  const t = useT();
  const fetch = useFetch();
  const modal = useModals();
  const toaster = useToaster();
  const { integrations, reloadCalendarView } = useCalendar();
  const label = useChannelLabel(integrations);
  const [busy, setBusy] = useState(false);
  const words = firstWords(kept);
  // one switched off or removed since can't be taken off in the editor
  const left = leftOut(kept, integrations);
  const named = (ids: string[]) =>
    integrations.filter(({ id }) => ids.includes(id)).map((channel) => label(channel)).join(', ');
  // one removed since has no name any more
  const removed = (ids: string[]) => ids.some((id) => !integrations.some((channel) => channel.id === id));
  const offered = useRef(false);
  useEffect(() => {
    offered.current = true;
    return () => {
      offered.current = false;
    };
  }, []);

  const drop = () => {
    dropKeptPost(kept);
    onGone();
  };
  const open = async () => {
    if (busy) return;
    let date = kept.date;
    // its time has gone by, and scheduling a new post for then sends it at once
    if (!fromUtc(date).isAfter(newDayjs())) {
      setBusy(true);
      const asked = offered.current;
      const slot = await fetch('/posts/find-slot').then((res) => (res.ok ? res.json() : null)).catch(() => null);
      setBusy(false);
      // deleted, or the calendar was left, while the time was looked up
      if (asked && !offered.current) return;
      if (!slot?.date) {
        toaster.show('We couldn’t open the editor. Please try again.', 'warning');
        return;
      }
      // another editor was opened meanwhile: this one waits its turn
      if (useLaunchStore.getState().integrations.length) return;
      date = slot.date;
    }
    drop();
    putBack(kept);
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
          selectedChannels={left.ticked}
          reopenModal={open}
          mutate={reloadCalendarView}
          date={fromUtc(date)}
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
        t('ours_kept_post_text', 'It hasn’t been saved or scheduled. If you’d changed a channel’s settings, set them again.') +
        (left.channels.length
          ? ' ' + (!removed(left.channels)
              ? t('ours_kept_post_off', 'It can’t go to {{names}} now, so check where it goes.', { names: named(left.channels), ...plain })
              : t('ours_kept_post_channels', 'It can’t go to every channel you’d chosen any more, so check where it goes.'))
          : '') +
        (left.words.length
          ? ' ' + [
              named(left.words) &&
                t('ours_kept_post_words', 'The words you’d written only for {{names}} will be left out. To keep them, connect or turn on the channel again before you carry on.', { names: named(left.words), ...plain }),
              removed(left.words) &&
                t('ours_kept_post_words_gone', 'The words you’d written only for a channel you’ve removed will be left out.'),
            ].filter(Boolean).join(' ')
          : '') +
        (fromUtc(kept.date).isAfter(newDayjs())
          ? ''
          : ' ' + t('ours_kept_post_time', 'The time you’d chosen has passed, so it opens at your next free time.'))
      }
    >
      <div className="flex gap-[8px]">
        <button type="button" className={`${button} bg-btnPrimary text-white`} onClick={open} aria-disabled={busy}>
          {t('ours_kept_post_open', 'Carry on writing')}
        </button>
        <button type="button" className={`${button} border border-newTableBorder`} onClick={drop}>
          {t('ours_kept_post_drop', 'Delete it')}
        </button>
      </div>
    </ReconnectBanner>
  );
};

export const KeptPostNotice: FC = () => {
  const user = useUser();
  const { integrations } = useCalendar();
  const [posts, setPosts] = useState<KeptPost[]>([]);
  // storage is the browser's, so not while the server draws the page
  useEffect(() => setPosts(keptPosts(user)), [user?.id, user?.orgId]);
  // the editor needs the channel list
  if (!integrations.length) {
    return null;
  }
  return (
    <>
      {posts.map((kept) => (
        <Kept
          key={kept.editor}
          kept={kept}
          onGone={() => setPosts((all) => all.filter(({ editor }) => editor !== kept.editor))}
        />
      ))}
    </>
  );
};
