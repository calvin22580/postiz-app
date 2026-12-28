'use client';
// OURS (2026-12-27): pausing posts on the Calendar screen: the notice while
// something is paused or waiting, "Pause all posts" under the channel list, the
// same choice in a channel's menu, and a mark on the cards of waiting posts.
// All of them show nothing while pausing isn't offered.
import { FC, useEffect, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { Button } from '@gitroom/react/form/button';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { keyboardButton } from '@gitroom/frontend/ours/a11y/keyboard.choice';
import { calendarCardText } from '@gitroom/frontend/ours/calendar/calendar.card.text';
import { channelLabel } from '@gitroom/frontend/ours/channels/channel.label';
import { PostPause, PostPauseOverview, usePostPause, usePostPauseActions, useWaitingPost } from '@gitroom/frontend/ours/post-pause/post.pause.hooks';

const plain = { interpolation: { escapeValue: false } };
const SHOWN = 5;
const SIMPLE = 'w-full rounded-[8px] !bg-btnSimple !text-btnText';

const useChannelName = () => {
  const { integrations } = useCalendar();
  const t = useT();
  return (id: string) => {
    const channel = integrations.find((one) => one.id === id);
    return channel ? channelLabel(integrations, channel) : t('ours_pause_a_channel', 'one channel');
  };
};

// Pausing asks first and starting again doesn't: nothing goes out by starting.
const usePauseChoices = () => {
  const t = useT();
  const toaster = useToaster();
  const modal = useModals();
  const nameOf = useChannelName();
  const { reloadCalendarView } = useCalendar();
  const { pause, start } = usePostPauseActions();
  const failed = () =>
    toaster.show(t('ours_pause_failed', 'We couldn’t do that. Please try again.'), 'warning');

  const choose = () =>
    modal.openModal({
      title: t('ours_pause_waiting_title', 'Choose what happens to these posts'),
      withCloseButton: true,
      // the modal opens outside the calendar, so it is given what it needs from there
      children: (close) => <WaitingPosts close={close} reload={reloadCalendarView} nameOf={nameOf} />,
    });

  return {
    choose,
    pause: async (channelId?: string) => {
      const name = channelId && nameOf(channelId);
      const sure = await deleteDialog(
        (name
          ? t('ours_pause_channel_text', 'Nothing will go out on {{name}} until you start it again.', { name, ...plain })
          : t('ours_pause_all_text', 'Nothing will go out on any channel until you start your posts again.')) +
          ' ' +
          t('ours_pause_text_rest', 'Posts whose time comes while they’re paused will wait for you to choose a new time. Repeating posts skip those dates, and automatic comments and reposts due in that time are left out. A post that is being sent right now may still go out.'),
        t('ours_pause_confirm', 'Pause posts'),
        name
          ? t('ours_pause_channel_title', 'Pause posts on {{name}}?', { name, ...plain })
          : t('ours_pause_all_title', 'Pause all posts?'),
        t('ours_pause_cancel', 'Cancel')
      );
      if (sure && !(await pause(channelId))) failed();
    },
    start: async (channelId?: string) => {
      const next = await start(channelId);
      if (!next) return failed();
      if (next.on && next.waiting) return choose();
      // the notice still says what else is paused
      if (next.on && (next.all || next.channels.length)) return;
      toaster.show(t('ours_pause_started', 'Your posts are going out as planned again.'), 'success');
    },
  };
};

const WaitingPosts: FC<{ close: () => void; reload: () => void; nameOf: (id: string) => string }> = ({ close, reload, nameOf }) => {
  const t = useT();
  const toaster = useToaster();
  const { data } = usePostPause();
  const { settle } = usePostPauseActions();
  const [busy, setBusy] = useState<'move' | 'draft' | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const waiting = data?.on ? data.waiting : 0;
  const posts = data?.on ? data.posts : [];

  const all = (choice: 'move' | 'draft') => async () => {
    setBusy(choice);
    let next = await settle(choice);
    while (next?.on && next.waiting && next.done) next = await settle(choice);
    setBusy(null);
    reload();
    if (!next) {
      toaster.show(t('ours_pause_waiting_failed', 'We couldn’t change all of them. Please try again.'), 'warning');
      return;
    }
    if (next.on && next.waiting) return setSkipped(next.skipped);
    toaster.show(
      choice === 'move'
        ? t('ours_pause_moved', 'Done. Your posts have new times in the calendar.')
        : t('ours_pause_drafted', 'Done. Your posts are drafts now.'),
      'success'
    );
    close();
  };

  if (!waiting) {
    return <p className="text-[14px]">{t('ours_pause_none_waiting', 'No posts are waiting.')}</p>;
  }
  return (
    <div className="flex w-full flex-col gap-[20px] text-[14px] text-newTextColor" data-testid="waiting-posts">
      <p className="leading-[1.5]">
        {skipped.length > 0
          ? t('ours_pause_skipped', 'These need you to open them in the calendar and choose a time there. They won’t go out until you do.')
          : t('ours_pause_waiting_text', 'Their time passed while your posts were paused, so they haven’t gone out. They won’t until you choose.')}
      </p>
      <ul className="flex flex-col rounded-[10px] border border-newBorder">
        {posts.slice(0, SHOWN).map((post) => (
          <li key={post.id} className="flex flex-col gap-[2px] border-b border-newBorder px-[14px] py-[10px] last:border-b-0">
            <span className="truncate">{calendarCardText(post.content) || t('ours_pause_no_text', 'A post without words')}</span>
            <span className="text-[13px] text-textItemBlur">
              {nameOf(post.channelId)}, {newDayjs(post.publishDate).format('L LT')}
            </span>
          </li>
        ))}
        {waiting > SHOWN && (
          <li className="px-[14px] py-[10px] text-[13px] text-textItemBlur">
            {t('ours_pause_more', 'and {{count}} more', { count: waiting - SHOWN })}
          </li>
        )}
      </ul>
      <div className="flex flex-col gap-[14px]">
        {!skipped.length && (
          <div className="flex flex-col gap-[6px]">
            <Button type="button" onClick={all('move')} disabled={!!busy} loading={busy === 'move'} className="w-full rounded-[8px]">
              {t('ours_pause_move', 'Move them to the next free times')}
            </Button>
            <p className="text-[13px] text-textItemBlur">
              {t('ours_pause_move_text', 'In the same order on each channel, at its usual posting times. Check any that mention a day or date.')}
            </p>
          </div>
        )}
        <Button type="button" secondary={true} onClick={all('draft')} disabled={!!busy} loading={busy === 'draft'} className={SIMPLE}>
          {t('ours_pause_draft', 'Turn them into drafts')}
        </Button>
        <Button type="button" secondary={true} onClick={close} disabled={!!busy} className={SIMPLE}>
          {t('ours_pause_later', 'Decide later')}
        </Button>
      </div>
    </div>
  );
};

const NoticeButton: FC<{ onClick: () => unknown; label?: string; children: string }> = ({ onClick, label, children }) => {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button" disabled={busy} aria-label={label}
      onClick={async () => {
        setBusy(true);
        await onClick();
        setBusy(false);
      }}
      className="h-[36px] mobile:h-[44px] px-[14px] rounded-[8px] bg-btnPrimary text-white text-[13px] font-[500] whitespace-nowrap disabled:opacity-60 mobile:w-full focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2 focus-visible:ring-offset-newBgColorInner"
    >
      {children}
    </button>
  );
};

const NoticeRow: FC<{ title: string; text: string; children?: React.ReactNode }> = ({ title, text, children }) => (
  <div className="flex items-center gap-[12px] p-[16px] rounded-[12px] bg-newTableHeader border border-newTableBorder border-s-[3px] border-s-btnPrimary mobile:flex-wrap">
    <div className="flex-1 min-w-0 mobile:basis-full flex flex-col gap-[2px]">
      <div className="text-[14px] font-[600] break-words">{title}</div>
      <div className="text-[13px] text-textItemBlur">{text}</div>
    </div>
    {children}
  </div>
);

// Above the calendar for as long as something is paused or waiting.
export const PostPauseNotice: FC = () => {
  const t = useT();
  const nameOf = useChannelName();
  const { data, mutate } = usePostPause(true);
  const { posts } = useCalendar();
  // a waiting post may have been settled in the editor: the calendar reads its posts again then
  const count = data?.on ? data.waiting + data.passed : 0;
  useEffect(() => {
    if (count) void mutate();
  }, [posts, count, mutate]);
  const { start, choose } = usePauseChoices();
  if (!data?.on || (!data.all && !data.channels.length && !data.waiting)) return null;
  const { all, channels, canManage, passed, waiting } = data;
  const ask = canManage ? '' : ' ' + t('ours_pause_ask', 'The owner or an admin can start them again.');
  const startAgain = t('ours_pause_start', 'Start posts again');
  return (
    <div role="status" data-testid="post-pause-notice" className="flex flex-col gap-[8px]">
      {all && (
        <NoticeRow
          title={t('ours_pause_on', 'All your posts are paused')}
          text={
            (passed
              ? t('ours_pause_on_passed', 'Nothing is going out. Posts waiting for a new time: {{count}}.', { count: passed })
              : t('ours_pause_on_text', 'Nothing will go out until you start them again.')) + ask
          }
        >
          {canManage && <NoticeButton onClick={() => start()}>{startAgain}</NoticeButton>}
        </NoticeRow>
      )}
      {channels.map((id) => (
        <NoticeRow
          key={id}
          title={t('ours_pause_channel_on', 'Posts on {{name}} are paused', { name: nameOf(id), ...plain })}
          text={
            (all
              ? t('ours_pause_channel_also', 'This channel was paused on its own, so it stays paused when you start the others.')
              : passed && channels.length === 1
              ? t('ours_pause_on_passed', 'Nothing is going out. Posts waiting for a new time: {{count}}.', { count: passed })
              : t('ours_pause_on_text', 'Nothing will go out until you start them again.')) + ask
          }
        >
          {canManage && (
            <NoticeButton onClick={() => start(id)} label={`${startAgain}: ${nameOf(id)}`}>{startAgain}</NoticeButton>
          )}
        </NoticeRow>
      ))}
      {waiting > 0 && (
        <NoticeRow
          title={t('ours_pause_waiting', 'Posts that didn’t go out while paused: {{count}}', { count: waiting })}
          text={
            canManage
              ? t('ours_pause_waiting_line', 'They won’t go out until you choose what happens to them.')
              : t('ours_pause_waiting_ask', 'They won’t go out until the owner or an admin chooses what happens to them.')
          }
        >
          {canManage && <NoticeButton onClick={choose}>{t('ours_pause_choose', 'Choose')}</NoticeButton>}
        </NoticeRow>
      )}
    </div>
  );
};

const mayPause = (data?: PostPauseOverview): data is PostPause => !!data?.on && data.offered && data.canManage;

// Under the channel list.
export const PauseAllPosts: FC = () => {
  const t = useT();
  const { data } = usePostPause();
  const { integrations } = useCalendar();
  const { pause } = usePauseChoices();
  if (!mayPause(data) || data.all || !integrations.length) return null;
  return (
    <button
      type="button" onClick={() => pause()}
      className="group-[.sidebar]:hidden min-h-[44px] w-full rounded-[8px] text-[13px] text-textItemBlur hover:text-newTextColor hover:bg-boxFocused focus-visible:ring-2 focus-visible:ring-btnPrimary"
    >
      {t('ours_pause_all', 'Pause all posts')}
    </button>
  );
};

// In a channel's menu, above Disable.
export const PauseChannelChoice: FC<{ id: string; close: () => void; returnTo: () => Element | null | undefined }> = ({
  id, close, returnTo,
}) => {
  const t = useT();
  const { data } = usePostPause();
  const { pause, start } = usePauseChoices();
  if (!data?.on || !data.canManage) return null;
  const isPaused = data.channels.includes(id);
  if (!isPaused && !data.offered) return null;
  return (
    <div
      className="flex gap-[12px] items-center py-[8px] px-[10px]"
      onClick={() => {
        close();
        void (isPaused ? start(id) : pause(id));
      }}
      {...keyboardButton({ returnTo })}
    >
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden="true">
        {isPaused ? <path d="M4.5 2.5v11l9-5.5-9-5.5Z" /> : <path d="M4 2.5h2.5v11H4v-11ZM9.5 2.5H12v11H9.5v-11Z" />}
      </svg>
      <div className="text-[14px]">
        {isPaused ? t('ours_pause_start', 'Start posts again') : t('ours_pause_confirm', 'Pause posts')}
      </div>
    </div>
  );
};

// On the calendar card of a post whose time passed while it was paused.
export const PausedPostMarker: FC<{ id: string }> = ({ id }) => {
  const t = useT();
  const isWaiting = useWaitingPost();
  return isWaiting(id) ? (
    // peer: the card keeps a line for its text below it
    <div className="peer text-start text-[12px] font-[600]" data-paused="" data-testid="paused-post-marker">
      {t('ours_pause_card', 'Not sent: paused')}
    </div>
  ) : null;
};
