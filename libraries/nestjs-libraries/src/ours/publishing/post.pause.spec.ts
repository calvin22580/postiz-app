// OURS (2026-12-27): pausing posts, starting again, and what happens to the
// posts whose time passed. How the sender obeys a pause is tested with the
// workflow (apps/orchestrator/src/ours/post.workflow.v1.spec.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException } from '@nestjs/common';

vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/calendar.service', () => ({ CalendarService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({ PrismaRepository: class {} }));

import { pauseHolding } from './paused.posts';
import { PAST_SCHEDULE_MESSAGE } from './channel.availability';
import { PAUSED_POST_NOW_MESSAGE, settlePausedSave } from './paused.save';
import { PostPauseService } from './post.pause.service';

const HOUR = 60 * 60 * 1000;
const NOW = +new Date('2027-01-11T12:00:00Z');
const ago = (hours: number) => new Date(NOW - hours * HOUR);
const post = (id: string, hours: number, change: object = {}): any => ({
  id, organizationId: 'org', integrationId: 'page', publishDate: ago(hours), createdAt: ago(200), updatedAt: ago(200),
  intervalInDays: null, content: '<p>' + id + '</p>', batchId: null, group: 'group-' + id, ...change,
});
const pauseRow = (from: number, to: number | null, channelId: string | null = null): any => ({
  id: `pause-${from}-${channelId}`, channelId, startedAt: ago(from), endedAt: to === null ? null : ago(to),
});

let pauses: any[];
let waiting: any[];
const slots = ['2027-01-11T18:00:00', '2027-01-12T09:00:00', '2027-01-12T18:00:00'];
const posts = { findFreeDateTime: vi.fn(), changePostStatus: vi.fn() };
const calendar = { changeDate: vi.fn() };
const settled = (id: string) => { waiting = waiting.filter((row) => row.id !== id); };
const service = new PostPauseService({
  pauses: async () => pauses.map((row) => ({ ...row })),
  hasChannel: async (_org: string, id: string) => ['page', 'shop'].includes(id),
  start: async (_org: string, channelId: string | null) => { pauses.unshift({ id: 'new', channelId, startedAt: new Date(), endedAt: null }); },
  end: async (_org: string, channelId: string | null) => pauses.forEach((row) => {
    if (row.channelId === channelId) row.endedAt ??= new Date();
  }),
  overdue: async (_org: string, _since: Date, id?: string) => waiting.filter((row) => !id || row.id === id),
} as any, posts as any, calendar as any);
const settle = (choice: 'move' | 'draft') => service.settle('org', true, { organizationId: 'org', choice });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubEnv('OURS_PAUSE_POSTS', 'true');
  vi.resetAllMocks();
  pauses = [];
  waiting = [];
  let used = 0;
  posts.findFreeDateTime.mockImplementation(async () => slots[used++]);
  posts.changePostStatus.mockImplementation(async (_org, id) => settled(id));
  calendar.changeDate.mockImplementation(async (_org, id) => settled(id));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('a post is held', () => {
  const held = (row: any, ...rows: any[]) => !!pauseHolding(row, rows, NOW);

  it('when its time came during a pause, also long after it ended', () => {
    expect(held(post('a', 5), pauseRow(10, 4))).toBe(true);
    expect(held(post('a', 500, { createdAt: ago(900) }), pauseRow(800, 400))).toBe(true);
    // it was still waiting to be sent when the pause began
    expect(held(post('a', 11), pauseRow(10, 4))).toBe(true);
  });

  it('not when it was due before or after, on another channel, or made since', () => {
    expect(held(post('a', 13), pauseRow(10, 4))).toBe(false);
    expect(held(post('a', 3), pauseRow(10, 4))).toBe(false);
    expect(held(post('a', 5), pauseRow(10, 4, 'shop'))).toBe(false);
    expect(held(post('a', 5, { createdAt: ago(1) }), pauseRow(10, 4))).toBe(false);
  });

  it('unless it was sent with Post now just after, which an edit of its words later is not', () => {
    const minutes = (count: number) => new Date(NOW - count * 60_000);
    const due = (saved: Date, change: object = {}) => post('a', 0, { publishDate: minutes(60), updatedAt: saved, ...change });
    const ended = { ...pauseRow(10, null), endedAt: minutes(59.3) };
    expect(held(due(minutes(59.2)), ended)).toBe(false);
    expect(held(due(minutes(30)), ended)).toBe(true);
    // a series put back in the queue on a later date
    expect(held(due(minutes(59.2), { publishDate: new Date(+minutes(60) - 48 * HOUR), intervalInDays: 1 }), ended)).toBe(true);
  });

  it('by a repeat’s own date only while that date is due', () => {
    const daily = (hours: number) => post('a', 24 * 30 + hours, { intervalInDays: 1, createdAt: ago(900) });
    expect(held(daily(1), pauseRow(10, 0.5))).toBe(true);
    expect(held(daily(5), pauseRow(10, 4))).toBe(false);
    expect(held(daily(0.1), pauseRow(10, 4))).toBe(false);
  });
});

describe('saving a post that would go out at once', () => {
  const save = async (body: object, saved: any = null) => {
    const sent: any = { type: 'schedule', date: '2027-01-11T07:00:00', posts: [{ integration: { id: 'page' }, value: [{ id: 'a' }] }], ...body };
    await settlePausedSave({
      oursPostPause: { findFirst: async () => pauses.find((row) => !row.endedAt) ?? null, findMany: async () => pauses },
      post: { findFirst: async () => saved },
    } as any, 'org', sent);
    return sent.posts[0].date;
  };

  it('is refused while posts are paused, unless it is for later or a draft', async () => {
    pauses = [pauseRow(1, null)];
    for (const body of [{ type: 'now' }, {}, { inter: 7 }]) {
      await expect(save(body)).rejects.toMatchObject({ response: { message: PAUSED_POST_NOW_MESSAGE, calendarRefused: true } });
    }
    for (const body of [{ date: '2027-01-11T12:01:00' }, { type: 'draft' }, { type: 'update' }]) await save(body);
  });

  it('goes out now when its old time fell in a pause that has ended', async () => {
    pauses = [pauseRow(10, 4)];
    expect(await save({}, post('a', 5))).toBe('2027-01-11T12:00:00.000Z');
    // nothing else changes
    expect(await save({ date: '2027-01-11T09:00:00' }, post('a', 3))).toBeUndefined();
    expect(await save({})).toBeUndefined();
    // as it is being saved: its repeat turned off, on a channel that was paused
    pauses = [pauseRow(10, 4, 'page')];
    expect(await save({}, post('a', 5, { intervalInDays: 7, integrationId: 'shop' }))).toBe('2027-01-11T12:00:00.000Z');
    pauses = [];
    expect(await save({}, post('a', 5))).toBeUndefined();
  });

  it('is refused for a repeating post that would only be skipped', async () => {
    pauses = [pauseRow(10, 0.5)];
    const soon = { date: '2027-01-11T11:00:00', inter: 7 };
    await expect(save(soon, post('a', 1))).rejects.toMatchObject({ response: { message: PAST_SCHEDULE_MESSAGE } });
    expect(await save({ ...soon, date: '2027-01-11T07:00:00' }, post('a', 5))).toBeUndefined();
  });
});

describe('pausing', () => {
  it('is only offered when switched on, to the owner and admins of the business on the screen', async () => {
    const body = { organizationId: 'org' };
    await expect(service.pause('org', false, body)).rejects.toMatchObject({ status: 403 });
    await expect(service.pause('org', true, { organizationId: 'other' })).rejects.toMatchObject({ status: 409 });
    await expect(service.pause('org', true, { ...body, channelId: 'theirs' })).rejects.toMatchObject({ status: 404 });
    vi.stubEnv('OURS_PAUSE_POSTS', '');
    await expect(service.pause('org', true, body)).rejects.toMatchObject({ status: 404 });
    expect(pauses).toEqual([]);
    expect(await service.overview('org', true)).toEqual({ on: false });
  });

  it('says what is paused and what waits, once however often it is pressed', async () => {
    await service.pause('org', true, { organizationId: 'org', channelId: 'page' });
    await service.pause('org', true, { organizationId: 'org', channelId: 'page' });
    waiting = [post('a', 0)];
    const shown = await service.pause('org', true, { organizationId: 'org' });
    expect(pauses).toHaveLength(2);
    expect(shown).toMatchObject({ on: true, all: true, channels: ['page'], passed: 1, waiting: 0, posts: [], ids: ['a'] });
  });

  it('can always be ended, also once it is switched off', async () => {
    await service.pause('org', true, { organizationId: 'org' });
    vi.stubEnv('OURS_PAUSE_POSTS', '');
    expect(await service.overview('org', true)).toMatchObject({ on: true, offered: false, all: true });
    waiting = [post('a', 0)];
    expect(await service.start('org', true, { organizationId: 'org' })).toMatchObject({ on: true, all: false, waiting: 1 });
    waiting = [];
    expect(await service.overview('org', true)).toEqual({ on: false });
  });

  it('starting everything again leaves a channel paused on its own', async () => {
    pauses = [pauseRow(5, null), pauseRow(9, null, 'shop')];
    waiting = [post('a', 2), post('b', 2, { integrationId: 'shop' })];
    expect(await service.start('org', true, { organizationId: 'org' })).toMatchObject({
      all: false, channels: ['shop'], waiting: 1, passed: 1, posts: [{ id: 'a' }],
    });
    // nothing was sent, moved or changed by it
    expect(posts.changePostStatus).not.toHaveBeenCalled();
    expect(calendar.changeDate).not.toHaveBeenCalled();
  });
});

describe('posts whose time passed', () => {
  beforeEach(() => { pauses = [pauseRow(10, 1)]; });

  it('move to the next free times in order, one post for several channels staying together', async () => {
    waiting = [
      post('a', 9, { batchId: 'both' }), post('a2', 9, { batchId: 'both', integrationId: 'shop' }), post('b', 8), post('c', 7),
    ];
    expect(await settle('move')).toMatchObject({ done: 4, waiting: 0, skipped: [] });
    expect(calendar.changeDate.mock.calls).toEqual([
      ['org', 'a', slots[0], 'schedule'], ['org', 'a2', slots[0], 'schedule'], ['org', 'b', slots[1], 'schedule'], ['org', 'c', slots[2], 'schedule'],
    ]);
  });

  it('go back to drafts', async () => {
    waiting = [post('a', 9), post('b', 8)];
    expect(await settle('draft')).toMatchObject({ done: 2, waiting: 0 });
    expect(posts.changePostStatus.mock.calls).toEqual([['org', 'a', 'draft'], ['org', 'b', 'draft']]);
    expect(calendar.changeDate).not.toHaveBeenCalled();
  });

  it('stay as they are when only the editor may move them', async () => {
    waiting = [post('a', 9), post('b', 8)];
    calendar.changeDate.mockImplementation(async (_org, id) => {
      if (id === 'a') throw new ConflictException('Open this post in the Calendar editor to change its date or time.');
      settled(id);
    });
    expect(await settle('move')).toMatchObject({ done: 1, waiting: 1, skipped: ['a'], posts: [{ id: 'a' }] });
  });

  it('are left alone when someone just changed them, or paused their channel again', async () => {
    waiting = [post('a', 9), post('b', 8)];
    calendar.changeDate.mockImplementation(async (_org, id) => { settled(id); settled('b'); });
    expect(await settle('move')).toMatchObject({ done: 1 });
    waiting = [post('c', 5)];
    pauses.unshift(pauseRow(0, null, 'page'));
    expect(await settle('move')).toMatchObject({ done: 0, waiting: 0, passed: 1 });
  });

  it('are changed a few at a time, and a failure of ours is not taken for a refusal', async () => {
    waiting = Array.from({ length: 30 }, (_, i) => post('p' + i, 9 - i / 10));
    expect(await settle('draft')).toMatchObject({ done: 20, waiting: 10 });
    posts.changePostStatus.mockRejectedValue(new Error('database unavailable'));
    await expect(settle('draft')).rejects.toThrow('database unavailable');
    await expect(service.settle('org', false, { organizationId: 'org', choice: 'move' })).rejects.toMatchObject({ status: 403 });
  });
});
