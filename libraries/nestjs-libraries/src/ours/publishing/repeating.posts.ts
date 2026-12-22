// OURS (2026-12-22): repeating posts in the Calendar list view (QA R11-001).
// Upstream stores a repeating post once, with its first date and an interval,
// and expands it into occurrences only for the calendar's date range
// (`getPosts`). The list query left every repeating post out, so a repeating
// schedule or draft was in Week but missing from List under every filter. The
// list now shows each repeating post once, at its next occurrence from now
// (the stored date stays in `actualDate`, as in `getPosts`, so the editor opens
// the post as saved). Published stays as upstream has it: the posts that went
// out, never a date still to come.
import dayjs, { Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { State } from '@prisma/client';
import type { PostListStateFilter } from '@gitroom/nestjs-libraries/dtos/posts/get.posts.list.dto';

dayjs.extend(utc);

// The first occurrence on or after `from` of a post first dated `firstDate`
// that repeats every `intervalInDays` days. Shared with upstream's calendar
// expansion (`getPosts`), so List and Week agree on the dates.
export function occurrenceFrom(firstDate: Dayjs, intervalInDays: number, from: Dayjs) {
  if (!from.isAfter(firstDate)) return firstDate;
  const skip = Math.ceil(from.diff(firstDate, 'day', true) / intervalInDays);
  return firstDate.add(skip * intervalInDays, 'day');
}

type Row = { publishDate: Date; intervalInDays?: number | null; [key: string]: any };
type Where = Record<string, any>;
type Page = { where: Where; skip?: number; take?: number };

// The repeating posts a filter lists, whatever their stored date: their next
// occurrence is always from now on. Scheduled also lists a series that has
// already gone out once (its post is then PUBLISHED), since it goes out again.
export function repeatingWhere(where: Where, stateFilter: PostListStateFilter): Where | null {
  if (stateFilter === 'published') return null;
  // the list's date window (ours/publishing/list.window.ts) is the only
  // `OR` and `publishDate` of the list query
  const { OR, publishDate, ...rest } = where;
  return {
    ...rest,
    ...(stateFilter === 'scheduled' ? { state: { in: [State.QUEUE, State.PUBLISHED] } } : {}),
    intervalInDays: { gte: 1 },
  };
}

// One page of the list, oldest first, with the repeating posts placed at their
// next occurrence among the other posts. `where` is the list query, which
// leaves repeating posts out; `find` runs it with the given where, skip and
// take; `count` counts it. Only the page's share of the other posts is read.
export async function listWithRepeating<T extends Row>(
  query: { where: Where; skip: number; limit: number; stateFilter: PostListStateFilter; now: Date },
  find: (page: Page) => Promise<T[]>,
  count: (where: Where) => Promise<number>
): Promise<[T[], number]> {
  const { where, skip, limit, stateFilter } = query;
  const extra = repeatingWhere(where, stateFilter);
  if (!extra) {
    return Promise.all([find({ where, skip, take: limit }), count(where)]);
  }

  const now = dayjs.utc(query.now);
  const repeating = (await find({ where: extra }))
    .filter((row) => (row.intervalInDays || 0) >= 1)
    .map((row) => ({
      ...row,
      publishDate: occurrenceFrom(dayjs.utc(row.publishDate), row.intervalInDays!, now).toDate(),
      actualDate: row.publishDate,
    }))
    .sort((a, b) => a.publishDate.getTime() - b.publishDate.getTime());

  // Each repeating post moves the other posts at most one place down, so the
  // page's other posts are among the `limit + repeating.length` that end at
  // `skip + limit`.
  const offset = Math.max(0, skip - repeating.length);
  const [others, total] = await Promise.all([
    find({ where, skip: offset, take: skip + limit - offset }),
    count(where),
  ]);
  if (offset > 0 && !others.length) return [[], total + repeating.length];

  // Repeating posts dated before the first post read are on earlier pages; on
  // the same date the other post comes first.
  const first = others[0]?.publishDate.getTime();
  const before = offset > 0 ? repeating.filter((row) => row.publishDate.getTime() < first).length : 0;
  const merged: T[] = [];
  let r = before;
  for (const row of others) {
    while (r < repeating.length && repeating[r].publishDate.getTime() < row.publishDate.getTime()) merged.push(repeating[r++]);
    merged.push(row);
  }
  merged.push(...repeating.slice(r));

  const start = skip - (offset + before);
  return [merged.slice(start, start + limit), total + repeating.length];
}
