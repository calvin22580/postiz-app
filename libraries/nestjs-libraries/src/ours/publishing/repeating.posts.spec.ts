// OURS (2026-12-22): Calendar → List shows each repeating post once, at its next
// occurrence from now, and a repeating draft under Draft (QA R11-001). Before,
// the list query left out every post with an interval, under every filter.
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { listWithRepeating, occurrenceFrom } from './repeating.posts';
import { LIST_ALL_NOTE } from '@gitroom/frontend/ours/calendar/list.filter.note';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';

vi.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({ PrismaRepository: class {}, PrismaTransaction: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/encryption.service', () => ({ EncryptionService: class {}, integrationEncryptedFields: [] }));

dayjs.extend(utc);

type Row = Record<string, any>;
const now = new Date('2026-12-22T09:00:00Z');
const org = 'org-a';

// Just enough of Prisma's where, order, skip and take for the list queries.
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) return true;
    if (key === 'AND') return (condition as Row[]).every((part) => matches(row, part));
    if (key === 'OR') return (condition as Row[]).some((part) => matches(row, part));
    const value = row[key];
    if (condition instanceof Date || condition === null || typeof condition !== 'object') return value === condition;
    if ('in' in condition) return condition.in.includes(value);
    if ('gte' in condition) return value !== null && value >= condition.gte;
    if ('not' in condition) return value !== condition.not;
    return matches(value, condition);
  });
}

const channel = (organizationId = org) => ({ id: `channel-${organizationId}`, organizationId, deletedAt: null, customerId: null, providerIdentifier: 'sandbox', name: 'Shop', picture: '' });
const post = (id: string, state: string, publishDate: string, extra: Row = {}) => ({
  id, state, publishDate: new Date(publishDate), organizationId: org, error: null, group: id,
  deletedAt: null, parentPostId: null, intervalInDays: null, integration: channel(), ...extra,
});

function database(rows: Row[]) {
  const calls: Row[] = [];
  const findMany = async (args: Row) => {
    calls.push(args);
    const direction = args.orderBy?.publishDate === 'desc' ? -1 : 1;
    const found = rows
      .filter((row) => matches(row, args.where))
      .sort((a, b) => direction * (a.publishDate.getTime() - b.publishDate.getTime()));
    return found.slice(args.skip || 0, args.take === undefined ? undefined : (args.skip || 0) + args.take);
  };
  const count = async (args: Row) => rows.filter((row) => matches(row, args.where)).length;
  return { db: { model: { post: { findMany, count } } }, calls };
}

async function list(rows: Row[], state: 'all' | 'scheduled' | 'draft' | 'published', page = 0, limit = 20) {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  try {
    const { db, calls } = database(rows);
    const repository = new PostsRepository(db as never, db as never, db as never, db as never, db as never, db as never, {} as never);
    const result = await repository.getPostsList(org, { state, page, limit });
    return { ...result, calls, ids: result.posts.map((p: Row) => p.id) };
  } finally {
    vi.useRealTimers();
  }
}

const rows = [
  post('one-off', 'QUEUE', '2026-12-24T10:00:00Z'),
  // weekly from Wednesday 16/12: next on Wednesday 23/12
  post('weekly', 'QUEUE', '2026-12-16T11:30:00Z', { intervalInDays: 7 }),
  // first date still to come: listed on it
  post('daily-later', 'QUEUE', '2026-12-30T08:00:00Z', { intervalInDays: 1 }),
  // went out once already, and goes out again every two days
  post('running', 'PUBLISHED', '2026-12-01T07:00:00Z', { intervalInDays: 2 }),
  post('draft-series', 'DRAFT', '2026-12-17T12:00:00Z', { intervalInDays: 2 }),
  post('draft', 'DRAFT', '2026-12-26T12:00:00Z'),
  post('published', 'PUBLISHED', '2026-12-20T10:00:00Z'),
  post('deleted-series', 'QUEUE', '2026-12-16T11:30:00Z', { intervalInDays: 7, deletedAt: new Date() }),
  post('other-team-series', 'QUEUE', '2026-12-16T11:30:00Z', { intervalInDays: 7, organizationId: 'org-b', integration: channel('org-b') }),
  post('comment-of-series', 'QUEUE', '2026-12-16T11:30:00Z', { intervalInDays: 7, parentPostId: 'weekly' }),
];

describe('Calendar list with repeating posts (R11-001)', () => {
  it('lists each repeating post once under All, at its next occurrence from now, in date order', async () => {
    const { posts, total, ids } = await list(rows, 'all');
    expect(ids).toEqual(['running', 'weekly', 'draft-series', 'one-off', 'draft', 'daily-later']);
    expect(total).toBe(6);
    const byId = Object.fromEntries(posts.map((p: Row) => [p.id, p]));
    expect(byId.weekly.publishDate).toEqual(new Date('2026-12-23T11:30:00Z'));
    expect(byId['daily-later'].publishDate).toEqual(new Date('2026-12-30T08:00:00Z'));
    expect(byId.running.publishDate).toEqual(new Date('2026-12-23T07:00:00Z'));
    // the editor opens the post as saved, as it does from Week
    expect(byId.weekly.actualDate).toEqual(new Date('2026-12-16T11:30:00Z'));
    expect(byId.weekly.intervalInDays).toBe(7);
    expect(byId['one-off'].actualDate).toBeUndefined();
  });

  it('lists repeating schedules under Scheduled, including a series that already went out once', async () => {
    expect((await list(rows, 'scheduled')).ids).toEqual(['running', 'weekly', 'one-off', 'daily-later']);
  });

  it('lists a repeating draft under Draft', async () => {
    expect((await list(rows, 'draft')).ids).toEqual(['draft-series', 'draft']);
  });

  it('keeps Published to posts that went out, as upstream has it', async () => {
    const { ids, calls } = await list(rows, 'published');
    expect(ids).toEqual(['published']);
    expect(calls).toHaveLength(1);
  });

  it('keeps repeating posts to this team, live and top-level', async () => {
    const { calls } = await list(rows, 'all');
    const repeating = calls.find((call) => call.where.intervalInDays?.gte === 1)!;
    expect(repeating.where.AND).toEqual([{ OR: [{ organizationId: org }] }]);
    expect(repeating.where).toMatchObject({ deletedAt: null, parentPostId: null, integration: { deletedAt: null, organizationId: org } });
    // the date window is not applied: a series' next date is always from now on
    expect(repeating.where.OR).toBeUndefined();
  });

  it('has the List note say how a repeating post is listed', () => {
    expect(LIST_ALL_NOTE).toContain('A repeating post is listed once, at its next date.');
  });
});

describe('Pages of the list with repeating posts', () => {
  // brute force: every page equals the same slice of the whole list
  const others = Array.from({ length: 23 }, (_, i) =>
    post(`p${i}`, 'QUEUE', dayjs.utc(now).add(Math.floor(i / 2) * 5 + 1, 'hour').toISOString()));
  const repeats = [0, 3, 3, 17, 40, 200].map((hours, i) =>
    post(`r${i}`, 'QUEUE', dayjs.utc(now).add(hours + 1, 'hour').subtract(7, 'day').toISOString(), { intervalInDays: 7 }));
  const all = [...others, ...repeats];

  it('pages through every post once, in date order, whatever the page size', async () => {
    const whole = (await list(all, 'all', 0, 100)).posts;
    expect(whole).toHaveLength(29);
    const times = whole.map((p: Row) => p.publishDate.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    for (const limit of [1, 2, 3, 4, 5, 7, 10, 29, 30]) {
      const seen: string[] = [];
      for (let page = 0; page * limit < 32; page++) {
        const result = await list(all, 'all', page, limit);
        expect(result.total).toBe(29);
        expect(result.ids).toEqual(whole.slice(page * limit, page * limit + limit).map((p: Row) => p.id));
        expect(result.hasMore).toBe((page + 1) * limit < 29);
        seen.push(...result.ids);
      }
      expect(seen.sort()).toEqual(whole.map((p: Row) => p.id).sort());
    }
  });

  it('reads only the page and the repeating posts, not every earlier post', async () => {
    const calls: Row[] = [];
    await listWithRepeating(
      { where: {}, skip: 40, limit: 20, stateFilter: 'all', now },
      async (page) => { calls.push(page); return calls.length === 1 ? repeats : []; },
      async () => 0
    );
    expect(calls[0]).toEqual({ where: { intervalInDays: { gte: 1 } } });
    // each of the 6 repeating posts can push one other post onto this page
    expect(calls[1]).toMatchObject({ skip: 34, take: 26 });
  });
});

describe('Next occurrence', () => {
  it('is the first date until it passes, then the next one on the grid', () => {
    const first = dayjs.utc('2026-12-16T11:30:00Z');
    expect(occurrenceFrom(first, 7, dayjs.utc('2026-12-10T00:00:00Z')).toISOString()).toBe('2026-12-16T11:30:00.000Z');
    expect(occurrenceFrom(first, 7, first).toISOString()).toBe('2026-12-16T11:30:00.000Z');
    expect(occurrenceFrom(first, 7, dayjs.utc('2026-12-16T11:31:00Z')).toISOString()).toBe('2026-12-23T11:30:00.000Z');
    expect(occurrenceFrom(first, 7, dayjs.utc('2026-12-23T11:30:00Z')).toISOString()).toBe('2026-12-23T11:30:00.000Z');
  });

  it("is the same date Week shows first from now", async () => {
    vi.useFakeTimers({ now, toFake: ['Date'] });
    try {
      const { db } = database(rows);
      const repository = new PostsRepository(db as never, db as never, db as never, db as never, db as never, db as never, {} as never);
      const week = await repository.getPosts(org, { startDate: now.toISOString(), endDate: '2026-12-31T23:59:59Z' } as never);
      const listed = (await repository.getPostsList(org, { state: 'all', page: 0, limit: 20 })).posts;
      for (const id of ['weekly', 'running', 'draft-series', 'daily-later']) {
        const firstInWeek = week.filter((p: Row) => p.id === id).map((p: Row) => p.publishDate.getTime()).sort()[0];
        expect(listed.find((p: Row) => p.id === id)!.publishDate.getTime()).toBe(firstInWeek);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
