// OURS (2026-12-21): the Calendar list view's date window. Upstream shows only
// upcoming posts outside the Published filter, so a draft or a failed post whose
// date has passed vanished from the list while Month still showed it. A draft is
// unfinished work and a failed post needs the owner's attention, whatever the
// date, so Draft drops the "from now" bound and All exempts both. Posts that
// went out before now stay under Published only, as upstream has it (All is
// oldest first, so they would bury what is still to come); one moved to a
// later date is under All too. The List view says what All includes
// (apps/frontend/src/ours/calendar/list.filter.note.tsx).
import { State } from '@prisma/client';
import type { PostListStateFilter } from '@gitroom/nestjs-libraries/dtos/posts/get.posts.list.dto';

export function listDateWindow(stateFilter: PostListStateFilter, now: Date) {
  // Published posts were already posted, so fetch all of them.
  if (stateFilter === 'published' || stateFilter === 'draft') return {};
  if (stateFilter === 'all') {
    return {
      OR: [
        { publishDate: { gte: now } },
        { state: { in: [State.DRAFT, State.ERROR] } },
      ],
    };
  }
  return { publishDate: { gte: now } };
}
