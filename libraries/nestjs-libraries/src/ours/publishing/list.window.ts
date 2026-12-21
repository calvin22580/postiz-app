// OURS (2026-12-21): the Calendar list view's date window. Upstream shows only
// upcoming posts outside the Published filter, so a draft whose date has passed
// vanished from Draft and All while Month still showed it. A draft is
// unfinished work whatever its date, so it is exempt from the "from now" bound.
import { State } from '@prisma/client';

export function listDateWindow(stateFilter: string, now: Date) {
  // Published posts were already posted, so fetch all of them.
  if (stateFilter === 'published' || stateFilter === 'draft') return {};
  if (stateFilter === 'all') {
    return { OR: [{ publishDate: { gte: now } }, { state: State.DRAFT }] };
  }
  return { publishDate: { gte: now } };
}
