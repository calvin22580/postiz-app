// OURS (2026-12-22): repeating posts in the Calendar list view (QA R11-001).
// Upstream stores a repeating post once, with its first date and an interval,
// and expands it into occurrences only for the calendar's date range
// (`getPosts`). The list query left every repeating post out, so a repeating
// schedule or draft was in Week but missing from List under every filter. The
// list now shows each repeating post once, at its next occurrence from now
// (the stored date stays in `actualDate`, as in `getPosts`, so the editor opens
// the post as saved); a failed one stays at the date it failed on. Published
// stays as upstream has it: the posts that went out, never a date still to come.
import dayjs, { Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { State } from '@prisma/client';
import type { PostListStateFilter } from '@gitroom/nestjs-libraries/dtos/posts/get.posts.list.dto';
import { listDateWindow } from '@gitroom/nestjs-libraries/ours/publishing/list.window';

dayjs.extend(utc);

// The first occurrence on or after `from` of a post first dated `firstDate`
// that repeats every `intervalInDays` days: the same rule as upstream's calendar
// expansion (`getPosts`), so List and Week agree on the dates.
export function occurrenceFrom(firstDate: Dayjs, intervalInDays: number, from: Dayjs) {
  if (!from.isAfter(firstDate)) return firstDate;
  const skip = Math.ceil(from.diff(firstDate, 'day', true) / intervalInDays);
  return firstDate.add(skip * intervalInDays, 'day');
}

type Row = { id: string; publishDate: Date; state?: State | string; intervalInDays?: number | null; [key: string]: any };
type Where = Record<string, any>;
type Direction = 'asc' | 'desc';
type Order = [{ publishDate: Direction }, { id: 'asc' }];
type Page = { where: Where; skip?: number; take?: number; orderBy?: Order };

// Upstream's order, plus the post's id for posts of the same date (a post on
// several channels is one row per channel, all at one date), so two reads of
// the list agree on the order and paging never repeats or drops a post.
const listOrder = (direction: Direction): Order => [{ publishDate: direction }, { id: 'asc' }];
const byDateThenId = (a: Row, b: Row) =>
  a.publishDate.getTime() - b.publishDate.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// The repeating posts a filter lists, whatever their stored date: their next
// occurrence is always from now on. Scheduled also lists a series that has
// already gone out once (its post is then PUBLISHED), since it goes out again.
// `where` is upstream's list query without our date window, so every scope in
// it (organisation, channel, customer, deleted) carries over unchanged.
export function repeatingWhere(where: Where, stateFilter: PostListStateFilter): Where | null {
  if (stateFilter === 'published') return null;
  return {
    ...where,
    ...(stateFilter === 'scheduled' ? { state: { in: [State.QUEUE, State.PUBLISHED] } } : {}),
    intervalInDays: { gte: 1 },
  };
}

// The list query with our date window (ours/publishing/list.window.ts) added
// alongside it, never in place of any of its conditions.
function windowed(where: Where, stateFilter: PostListStateFilter, now: Date): Where {
  const window = listDateWindow(stateFilter, now);
  return Object.keys(window).length ? { AND: [where, window] } : where;
}

// A repeating post at its next occurrence from now, with its stored date in
// `actualDate`. A failed one has stopped (the workflow starts no next
// occurrence), so it stays at the date it failed on, like other failed posts.
function nextOccurrence<T extends Row>(row: T, now: Dayjs): T {
  if (row.state === State.ERROR) return row;
  return {
    ...row,
    publishDate: occurrenceFrom(dayjs.utc(row.publishDate), row.intervalInDays!, now).toDate(),
    actualDate: row.publishDate,
  };
}

// One page of the list, with the repeating posts placed at their next
// occurrence among the other posts. `where` is upstream's list query, which
// leaves repeating posts out and has no date window (applied here, with the
// same `now` as the repeating posts); `find` runs it with the given where,
// skip, take and order; `count` counts it. Only the page's share of the other
// posts is read.
export async function listWithRepeating<T extends Row>(
  query: { where: Where; skip: number; limit: number; stateFilter: PostListStateFilter; orderDirection: Direction; now: Date },
  find: (page: Page) => Promise<T[]>,
  count: (where: Where) => Promise<number>
): Promise<[T[], number]> {
  const { where, skip, limit, stateFilter } = query;
  const orderBy = listOrder(query.orderDirection);
  const listed = windowed(where, stateFilter, query.now);
  const extra = repeatingWhere(where, stateFilter);
  if (!extra) {
    return Promise.all([find({ where: listed, skip, take: limit, orderBy }), count(listed)]);
  }

  const now = dayjs.utc(query.now);
  const series = (rows: T[]) => rows
    .filter((row) => (row.intervalInDays || 0) >= 1)
    .map((row) => nextOccurrence(row, now))
    .sort(byDateThenId);

  // On the first page the other posts are the first `limit`, however many
  // repeating posts there are, so all three reads go at once.
  if (skip === 0) {
    const [repeating, others, total] = await Promise.all([
      find({ where: extra, orderBy }).then(series),
      find({ where: listed, skip: 0, take: limit, orderBy }),
      count(listed),
    ]);
    return [merge(repeating, others, 0).slice(0, limit), total + repeating.length];
  }

  const repeating = series(await find({ where: extra, orderBy }));
  // Each repeating post moves the other posts at most one place down, so the
  // page's other posts are among the `limit + repeating.length` that end at
  // `skip + limit`.
  const offset = Math.max(0, skip - repeating.length);
  const [others, total] = await Promise.all([
    find({ where: listed, skip: offset, take: skip + limit - offset, orderBy }),
    count(listed),
  ]);
  if (offset > 0 && !others.length) return [[], total + repeating.length];

  // Repeating posts before the first post read are on earlier pages; on the
  // same date the other post comes first.
  const first = others[0]?.publishDate.getTime();
  const before = offset > 0 ? repeating.filter((row) => row.publishDate.getTime() < first).length : 0;
  const start = skip - (offset + before);
  return [merge(repeating, others, before).slice(start, start + limit), total + repeating.length];
}

// The other posts with the repeating posts from `from` on placed by date; on
// the same date the other post comes first.
function merge<T extends Row>(repeating: T[], others: T[], from: number): T[] {
  const merged: T[] = [];
  let r = from;
  for (const row of others) {
    while (r < repeating.length && repeating[r].publishDate.getTime() < row.publishDate.getTime()) merged.push(repeating[r++]);
    merged.push(row);
  }
  merged.push(...repeating.slice(r));
  return merged;
}
