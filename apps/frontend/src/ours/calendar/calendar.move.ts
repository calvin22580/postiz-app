// OURS (2026-12-22): a dragged card sends the post as the owner saw it. If a
// teammate has saved or moved it since, the server refuses the move with a
// 409; the calendar reloads and says why (QA R12-005, calendar.version.ts).
import { useCallback, useLayoutEffect, useRef } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { useShownRefusals } from '@gitroom/frontend/ours/calendar/calendar.drop';

dayjs.extend(utc);

type Card = { group?: string; state?: string; publishDate?: string | Date; actualDate?: string | Date };
type Translate = (key: string, fallback: string) => string;

// A repeating post's card shows one occurrence; its stored date is actualDate.
export function calendarCardVersion(post?: Card) {
  const date = post?.actualDate || post?.publishDate;
  if (!post?.group || !post.state || !date || !dayjs.utc(date).isValid()) return {};
  return { calendarCard: { group: post.group, state: post.state, publishDate: dayjs.utc(date).toISOString() } };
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
// life, so upstream's drop target needn't list it; it always uses the
// current calendar view.
export function useCalendarMove() {
  const fetch = useShownRefusals(useFetch());
  const toaster = useToaster();
  const t = useT();
  const { reloadCalendarView } = useCalendar();
  const latest = useRef({ fetch, toaster, t, reloadCalendarView });
  useLayoutEffect(() => {
    latest.current = { fetch, toaster, t, reloadCalendarView };
  }, [fetch, toaster, t, reloadCalendarView]);
  return useCallback(async (url: string, init: RequestInit) => {
    const { fetch, toaster, t, reloadCalendarView } = latest.current;
    const response = await fetch(url, init);
    const message = await refusedMove(response, t);
    if (message !== undefined) {
      reloadCalendarView();
      toaster.show(message, 'warning');
    }
    return response;
  }, []);
}
