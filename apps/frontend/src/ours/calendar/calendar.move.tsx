// OURS (2026-12-22): a dragged card sends the post as the owner saw it. If a
// teammate has saved or moved it since, the server refuses the move with a
// 409; the calendar reloads and says why (QA R12-005, calendar.version.ts).
// While the move saves, the card is held (calendar.hold.ts, QA R14-003).
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useShownRefusals } from '@gitroom/frontend/ours/calendar/calendar.drop';
import { useOtherChannels } from '@gitroom/frontend/ours/calendar/use.other.channels';
import { cardHeld, CardHold, holdCards, holdUntilReloaded, subscribeHolds } from './calendar.hold';

dayjs.extend(utc);

type Card = { id?: string; group?: string; state?: string; publishDate?: string | Date; actualDate?: string | Date };
type Version = { group: string; state: string; publishDate: string };
type Translate = (key: string, fallback: string) => string;

export { cardHeld, holdCards } from './calendar.hold';
export type { CardHold } from './calendar.hold';

export function useCardHeld(id?: string) {
  return useSyncExternalStore(subscribeHolds, () => cardHeld(id), () => undefined);
}

// In the card's coloured header, over its tags and hover actions (which can't
// be used while it is held), so it never covers the Sandbox badge or the
// post's text (QA R15-002). The phone Month card has no header and shows only
// the channel picture: there the whole card is tinted instead.
export function CardSaving({ hold, display }: { hold?: CardHold; display?: string }) {
  const t = useT();
  if (!hold) return null;
  const phoneMonth = display === 'month';
  return (
    <div
      role="status"
      className={clsx(
        'absolute z-[15] inset-x-0 top-0 h-[24px] flex items-center justify-center rounded-t-[10px] bg-btnPrimary text-white text-[11px] whitespace-nowrap overflow-hidden cursor-wait',
        phoneMonth && 'mobile:inset-0 mobile:h-auto mobile:rounded-[10px] mobile:opacity-80'
      )}
    >
      <span className={clsx('animate-pulse', phoneMonth && 'mobile:sr-only')}>
        {hold === 'deleting' ? t('ours_card_deleting', 'Deleting…') : t('ours_card_saving', 'Saving…')}
      </span>
    </div>
  );
}

// A repeating post's card shows one occurrence; its stored date is actualDate.
function shownVersion(post?: Card): Version | undefined {
  const date = post?.actualDate || post?.publishDate;
  if (!post?.group || !post.state || !date || !dayjs.utc(date).isValid()) return undefined;
  return { group: post.group, state: post.state, publishDate: dayjs.utc(date).toISOString() };
}

export function calendarCardVersion(post?: Card) {
  const shown = shownVersion(post);
  return shown ? { calendarCard: shown } : {};
}

export async function refusedMove(response: Response, t: Translate) {
  if (response.status !== 409) return undefined;
  const result = await response.clone().json().catch(() => null);
  return result?.calendarStale === true || typeof result?.message !== 'string'
    ? t('ours_move_stale', 'This post changed after your calendar loaded, so it wasn’t moved. Your calendar now shows the latest version. Check it, then move it again if you still want to.')
    : result.message;
}

// PUT /posts/:id/date, reloading the calendar with an explanation on a 409,
// and showing a refusal meant for the owner (a channel disabled since, QA
// R13-003) in the editor's words. The same function for the cell's whole
// life, so upstream's drop target needn't list it; it always uses the current
// calendar view. The card is held
// until the server answers. When the calendar then reloads (on a refusal, or
// `reloads`: the caller reloads it after any answer but a 500), the card stays
// held until the reload shows the post as the server has it, so its next move
// sends that version (QA R14-003).
// A move the caller doesn't reload after ("Just update the post details") is
// reloaded here once saved. The caller shows its new date straight away, but
// only on screen: the calendar's cache would keep the old date, and a later
// reload that brings that date back (a teammate moved it back) would look
// unchanged, leave the card on the date it no longer has and refuse every
// move of it; going to another week and back would show the old date too.
// Once a waiting post has moved, its copies for other channels may follow
// (use.other.channels.ts), each as a move of its own card.
export function useCalendarMove() {
  const fetch = useShownRefusals(useFetch());
  const toaster = useToaster();
  const t = useT();
  const { reloadCalendarView } = useCalendar();
  const otherChannels = useOtherChannels();
  const latest = useRef({ fetch, toaster, t, reloadCalendarView, otherChannels });
  useLayoutEffect(() => {
    latest.current = { fetch, toaster, t, reloadCalendarView, otherChannels };
  });
  const move = useCallback((id: string, reloads: boolean, init: RequestInit) => holdCards([id], 'moving', async () => {
    const { fetch, toaster, t, reloadCalendarView } = latest.current;
    const response = await fetch(`/posts/${id}/date`, init);
    const message = await refusedMove(response, t);
    const reload = message !== undefined || (!reloads && response.status >= 200 && response.status < 300);
    if (reload || (reloads && response.status !== 500)) holdUntilReloaded([id], 'moving');
    if (reload) reloadCalendarView();
    if (message !== undefined) toaster.show(message, 'warning');
    return response;
  }), []);
  const moveOthers = useCallback(async ({ date, action, calendarCard }: { date: string; action: string; calendarCard?: Version }) => {
    if (action !== 'schedule') return;
    const others = await latest.current.otherChannels.toMove(calendarCard);
    if (!others.length) return;
    // the question can stay open past the new time: they would go out at once
    if (!dayjs.utc(date).isAfter(dayjs())) {
      const { toaster, t } = latest.current;
      toaster.show(t('ours_move_others_late', 'That time has passed, so the other channels weren’t moved.'), 'warning');
      return;
    }
    const left: typeof others = [];
    for (const other of others) {
      const [{ id, state, publishDate }] = other.posts;
      const response = await move(id, true, {
        method: 'PUT',
        body: JSON.stringify({ date, action, ...calendarCardVersion({ group: other.group, state, publishDate }) }),
      }).catch(() => undefined);
      if (!response || response.status < 200 || response.status >= 300) left.push(other);
    }
    const { toaster, t, reloadCalendarView, otherChannels } = latest.current;
    if (left.length) {
      toaster.show(
        t('ours_move_others_failed', 'We couldn’t move it for {{channels}}. Check its time in Calendar.', {
          channels: await otherChannels.names(left),
          interpolation: { escapeValue: false },
        }),
        'warning'
      );
    }
    reloadCalendarView();
  }, [move]);
  return useCallback(async (id: string, reloads: boolean, init: RequestInit) => {
    const response = await move(id, reloads, init);
    // the caller reloads the calendar first, without waiting for the answer
    if (response.status >= 200 && response.status < 300) void moveOthers(JSON.parse(String(init.body)));
    return response;
  }, [move, moveOthers]);
}
