// OURS (2026-12-22): a dragged card sends the post as the owner saw it. If a
// teammate has saved or moved it since, the server refuses the move with a
// 409; the calendar reloads and says why (QA R12-005, calendar.version.ts).
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useShownRefusals } from '@gitroom/frontend/ours/calendar/calendar.drop';

dayjs.extend(utc);

type Card = { id?: string; group?: string; state?: string; publishDate?: string | Date; actualDate?: string | Date };
type Version = { group: string; state: string; publishDate: string };
type Translate = (key: string, fallback: string) => string;

// OURS (2026-12-22): one owner in one tab is never refused (QA R14-003).
// While a card's move or deletion waits for the server, the card is held: it
// can't be dragged, opened or deleted again, and it says it's saving.
export type CardHold = 'moving' | 'deleting';
const holds = new Map<string, CardHold>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const notify = () => listeners.forEach(listener => listener());

export function cardHeld(id?: string) {
  return id ? holds.get(id) : undefined;
}

export function useCardHeld(id?: string) {
  return useSyncExternalStore(subscribe, () => cardHeld(id), () => undefined);
}

// Holds the cards for the length of `work`. A card already held stays with
// the action that holds it.
export async function holdCards<T>(ids: (string | undefined)[], hold: CardHold, work: () => Promise<T>) {
  const taken = [...new Set(ids)].filter((id): id is string => !!id && !holds.has(id));
  taken.forEach(id => holds.set(id, hold));
  if (taken.length) notify();
  try {
    return await work();
  } finally {
    taken.forEach(id => holds.delete(id));
    if (taken.length) notify();
  }
}

export function CardSaving({ hold }: { hold?: CardHold }) {
  const t = useT();
  if (!hold) return null;
  return (
    <div className="absolute inset-0 z-[17] flex items-center justify-center rounded-[10px] cursor-wait">
      <div className="rounded-full bg-newBgColor text-textColor text-[11px] px-[8px] py-[2px] whitespace-nowrap shadow-md animate-pulse">
        {hold === 'deleting' ? t('ours_card_deleting', 'Deleting…') : t('ours_card_saving', 'Saving…')}
      </div>
    </div>
  );
}

// A repeating post's card shows one occurrence; its stored date is actualDate.
function shownVersion(post?: Card): Version | undefined {
  const date = post?.actualDate || post?.publishDate;
  if (!post?.group || !post.state || !date || !dayjs.utc(date).isValid()) return undefined;
  return { group: post.group, state: post.state, publishDate: dayjs.utc(date).toISOString() };
}

// After a move the server saved, a card can show its old copy until the
// calendar reloads. A move from that copy sends the post as the server saved
// it for this tab, so moving it again straight away isn't refused. A
// teammate's change since is still refused (QA R14-003).
const saved = new Map<string, { shown: Set<string>; version: Version }>();
const versionKey = (version: Version) => [version.group, version.state, version.publishDate].join('\n');

export function calendarCardVersion(post?: Card) {
  const shown = shownVersion(post);
  if (!shown) return {};
  const after = post?.id ? saved.get(post.id) : undefined;
  return { calendarCard: after?.shown.has(versionKey(shown)) ? after.version : shown };
}

function rememberMove(id: string, init: RequestInit, row: Card | null) {
  let sent: Version | undefined;
  try {
    sent = JSON.parse(String(init.body)).calendarCard;
  } catch {
    sent = undefined;
  }
  const version = shownVersion(row ?? undefined);
  if (!sent || !version) {
    saved.delete(id);
    return;
  }
  const before = saved.get(id);
  const shown = new Set(before && versionKey(before.version) === versionKey(sent) ? before.shown : []);
  shown.add(versionKey(sent));
  saved.set(id, { shown, version });
}

async function savedRow(response: Response): Promise<Card | null> {
  try {
    return await response.clone().json();
  } catch {
    return null;
  }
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
// R13-003) in the editor's words. The same function for the cell's whole life, so upstream's drop target
// needn't list it; it always uses the current calendar view. The card is held
// until the server answers.
export function useCalendarMove() {
  const fetch = useShownRefusals(useFetch());
  const toaster = useToaster();
  const t = useT();
  const { reloadCalendarView } = useCalendar();
  const latest = useRef({ fetch, toaster, t, reloadCalendarView });
  useLayoutEffect(() => {
    latest.current = { fetch, toaster, t, reloadCalendarView };
  }, [fetch, toaster, t, reloadCalendarView]);
  return useCallback((id: string, init: RequestInit) => holdCards([id], 'moving', async () => {
    const { fetch, toaster, t, reloadCalendarView } = latest.current;
    const response = await fetch(`/posts/${id}/date`, init);
    const message = await refusedMove(response, t);
    if (message !== undefined) {
      saved.delete(id);
      reloadCalendarView();
      toaster.show(message, 'warning');
    } else if (response.status >= 200 && response.status < 300) {
      rememberMove(id, init, await savedRow(response));
    }
    return response;
  }), []);
}
