// OURS: what the calendar says before a post is queued on a platform that
// charges us for each one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalendarService } from './calendar.service';
import { ChargedPostsService, type Wanted } from './charged.posts.service';

const LINK = 'No links here';
const full = (month: string, next: string) =>
  `You’ve used your 5 X posts for ${month}. Choose a date in ${next}, or leave X out.`;

type Row = Record<string, any>;
let waiting: Row[];
let sent: Record<string, number>;
const service = new ChargedPostsService(
  {
    platforms: async (_: string, ids: string[]) => ids.map((id) => ({ id, providerIdentifier: id.split('-')[0] })),
    sent: async ({ period }: Row) => sent[period] ?? 0,
    threads: async () => waiting,
  } as any,
  {
    getSocialIntegration: (id: string) => id === 'x'
      ? { sending: { monthly: 5, refuses: (text: string) => (text.includes('.com') ? LINK : undefined) } } : { sending: {} },
  } as any
);
const row = (id: string, date: string, extra: Row = {}) => ({
  id, parentPostId: null as string | null, group: id, integrationId: 'x-1', state: 'QUEUE', publishDate: new Date(date), updatedAt: new Date(date), createdAt: new Date('2026-12-28T09:00:00Z'), intervalInDays: null as number | null, ...extra,
});
const rows = (count: number, date: string) => Array.from({ length: count }, (_, i) => row(`${date}-${i}`, date));
const post = (date: string, extra: Partial<Wanted> = {}): Wanted => ({ integrationId: 'x-1', date, texts: ['Hello'], ...extra });
const check = (...posts: Wanted[]) => service.check('org', posts).then(
  () => 'fine', (err) => { expect(err.getResponse()).toMatchObject({ calendarRefused: true }); return err.getResponse().message; }
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T10:00:00Z') });
  waiting = [];
  sent = {};
});
afterEach(() => { vi.useRealTimers(); });

describe('the words', () => {
  it('are checked in the post and its replies, on that platform only', async () => {
    expect(await check(post('2027-01-20', { texts: ['Hello', '<p>See shop.com</p>'] }))).toBe(LINK);
    expect(await check(post('2027-01-20', { integrationId: 'facebook-1', texts: ['See shop.com'] }))).toBe('fine');
  });

  it('are checked in the replies that move along with a dragged post', async () => {
    waiting = [row('mine', '2027-01-20T09:00:00Z', { content: 'Hello' }), row('reply', '2027-01-20T09:00:00Z', { group: 'mine', parentPostId: 'mine', content: 'See shop.com' })];
    expect(await check(post('2027-01-25T09:00:00', { id: 'mine', moved: true }))).toBe(LINK);
    waiting[1].content = 'See you there';
    expect(await check(post('2027-01-25T09:00:00', { id: 'mine', moved: true }))).toBe('fine');
  });

  it('are checked in replies still to come, which have their places already', async () => {
    sent['2027-01'] = 5;
    expect(await check(post('2027-01-15T09:00:00', { id: 'live', waiting: true, texts: ['See shop.com'] }))).toBe(LINK);
    expect(await check(post('2027-01-15T09:00:00', { id: 'live', waiting: true, texts: ['A reply'] }))).toBe('fine');
  });
});

describe('the month', () => {
  it('adds what was sent, what is waiting and what is asked for', async () => {
    sent['2027-01'] = 2;
    waiting = rows(2, '2027-01-20T09:00:00Z');
    expect(await check(post('2027-01-21T09:00:00'))).toBe('fine');
    expect(await check(post('2027-01-21T09:00:00', { texts: ['Hello', 'A reply'] }))).toBe(full('January', 'February'));
    expect(await check(post('2027-01-21T09:00:00'), post('2027-01-22T09:00:00', { integrationId: 'x-2' }))).toBe(full('January', 'February'));
    expect(await check(post('2027-02-01T09:00:00'))).toBe('fine');
  });

  it('is the one the post is for, also over the new year', async () => {
    waiting = rows(5, '2027-12-03T09:00:00Z');
    expect(await check(post('2027-12-31T23:59:00'))).toBe(full('December', 'January'));
    expect(await check(post('2028-01-01T00:00:00'))).toBe('fine');
  });

  it('counts a post that is due now, and one posted now, in this month', async () => {
    waiting = rows(5, '2027-01-15T09:59:00Z');
    expect(await check(post('2027-01-15T10:00:00'))).toBe(full('January', 'February'));
  });

  it('doesn’t count a stored post twice when it is edited or moved', async () => {
    waiting = [
      ...rows(3, '2027-01-20T09:00:00Z'), row('mine', '2027-01-20T09:00:00Z'),
      row('reply', '2027-01-20T09:00:00Z', { group: 'mine', parentPostId: 'mine' }),
    ];
    expect(await check(post('2027-01-25T09:00:00', { id: 'mine', texts: ['Hello', 'A reply'] }))).toBe('fine');
    expect(await check(post('2027-01-25T09:00:00', { id: 'mine', texts: ['Hello', 'One', 'Two'] }))).toBe(full('January', 'February'));
  });

  it('leaves out the replies of a thread that failed, also when it is tried again', async () => {
    const replies = Array.from({ length: 4 }, (_, i) => row(`reply-${i}`, '2027-01-10T09:00:00Z', { group: 'failed', parentPostId: 'failed' }));
    waiting = [row('failed', '2027-01-10T09:00:00Z', { state: 'ERROR' }), ...replies];
    expect(await check(post('2027-01-20T09:00:00', { texts: ['Hello', '1', '2', '3', '4'] }))).toBe('fine');
    expect(await check(post('2027-01-20T09:00:00', { id: 'failed', texts: ['Hello', '1', '2', '3', '4'] }))).toBe('fine');
  });

  it('counts all of a failed thread that is dragged to a new date', async () => {
    waiting = [
      row('failed', '2027-01-10T09:00:00Z', { state: 'ERROR' }), row('reply', '2027-01-10T09:00:00Z', { group: 'failed', parentPostId: 'failed' }),
      ...rows(3, '2027-02-10T09:00:00Z'),
    ];
    expect(await check(post('2027-02-20T09:00:00', { id: 'failed', moved: true }))).toBe('fine');
    waiting.push(row('one more', '2027-02-10T09:00:00Z'));
    expect(await check(post('2027-02-20T09:00:00', { id: 'failed', moved: true }))).toBe(full('February', 'March'));
  });

  it('counts the replies still to come under a post that is out', async () => {
    sent['2027-01'] = 1;
    waiting = [
      row('live', '2027-01-15T09:00:00Z', { state: 'PUBLISHED' }),
      row('one', '2027-01-15T09:00:00Z', { group: 'live', parentPostId: 'live' }),
      row('two', '2027-01-15T09:00:00Z', { group: 'live', parentPostId: 'one' }),
      row('out', '2027-01-15T09:00:00Z', { group: 'live', parentPostId: 'two', state: 'PUBLISHED' }),
    ];
    expect(await check(post('2027-01-20T09:00:00', { texts: ['Hello', 'One'] }))).toBe('fine');
    expect(await check(post('2027-01-20T09:00:00', { texts: ['Hello', 'One', 'Two'] }))).toBe(full('January', 'February'));
  });

  it('forgets replies that never followed a post from days ago', async () => {
    waiting = [
      row('live', '2027-01-12T09:00:00Z', { state: 'PUBLISHED' }),
      row('stuck', '2027-01-12T09:00:00Z', { group: 'live', parentPostId: 'live' }),
      ...rows(4, '2027-01-20T09:00:00Z'),
    ];
    expect(await check(post('2027-01-21T09:00:00'))).toBe('fine');
  });

  it('counts a thread that was dragged in the month of its first post', async () => {
    waiting = [row('mine', '2027-02-20T09:00:00Z'), row('reply', '2027-01-20T09:00:00Z', { group: 'mine', parentPostId: 'mine' })];
    expect(await check(post('2027-02-21T09:00:00', { texts: ['1', '2', '3'] }))).toBe('fine');
    expect(await check(post('2027-02-21T09:00:00', { texts: ['1', '2', '3', '4'] }))).toBe(full('February', 'March'));
    expect(await check(post('2027-01-21T09:00:00', { texts: ['1', '2', '3', '4', '5'] }))).toBe('fine');
  });

  it('lets a post be changed or shortened when the month is already over', async () => {
    sent['2027-01'] = 5;
    waiting = [row('mine', '2027-01-20T09:00:00Z'), row('reply', '2027-01-20T09:00:00Z', { group: 'mine', parentPostId: 'mine' })];
    expect(await check(post('2027-01-25T09:00:00', { id: 'mine', texts: ['Hello', 'A reply'] }))).toBe('fine');
    expect(await check(post('2027-01-20T09:00:00', { id: 'mine' }))).toBe('fine');
    // shortened, and moved to where there is room for the shorter one only
    waiting.push(...rows(4, '2027-02-10T09:00:00Z'));
    expect(await check(post('2027-02-20T09:00:00', { id: 'mine' }))).toBe('fine');
    expect(await check(post('2027-01-20T09:00:00', { id: 'mine', texts: ['Hello', 'One', 'Two'] }))).toBe(full('January', 'February'));
  });

  it('moves the replies along with a dragged post', async () => {
    waiting = [
      row('mine', '2027-01-20T09:00:00Z'), row('reply', '2027-01-20T09:00:00Z', { group: 'mine', parentPostId: 'mine' }),
      ...rows(4, '2027-02-10T09:00:00Z'),
    ];
    expect(await check(post('2027-02-20T09:00:00', { id: 'mine', moved: true }))).toBe(full('February', 'March'));
  });

  it('counts every date of a repeating post', async () => {
    expect(await check(post('2027-02-01T09:00:00', { every: 7 }))).toBe('fine');
    expect(await check(post('2027-02-01T09:00:00', { every: 5 }))).toBe(full('February', 'March'));
    // published first on 1 January: 22 and 29 January are left
    waiting = [row('weekly', '2027-01-01T09:00:00Z', { state: 'PUBLISHED', intervalInDays: 7 })];
    sent['2027-01'] = 2;
    expect(await check(post('2027-01-30T09:00:00'))).toBe('fine');
    expect(await check(post('2027-01-30T09:00:00', { texts: ['Hello', 'A reply'] }))).toBe(full('January', 'February'));
    expect(await check(post('2027-02-02T09:00:00', { texts: ['Hello', 'A reply'] }))).toBe(full('February', 'March'));
  });

  // The editor offers whole days, but the server once took any number.
  it.each([0.4, -1, 1e300])('counts a post that repeats every %s days once, asked for or stored', async (every) => {
    sent['2027-01'] = 4;
    expect(await check(post('2027-01-20T09:00:00', { every }))).toBe('fine');
    waiting = [row('odd', '2027-01-20T09:00:00Z', { intervalInDays: every }), row('sent', '2027-01-02T09:00:00Z', { state: 'PUBLISHED', intervalInDays: every })];
    sent['2027-01'] = 3;
    expect(await check(post('2027-01-21T09:00:00'))).toBe('fine');
    sent['2027-01'] = 4;
    expect(await check(post('2027-01-21T09:00:00'))).toBe(full('January', 'February'));
  });

  it('counts a repeating post that began years ago', async () => {
    waiting = [row('daily', '2020-01-01T09:00:00Z', { state: 'PUBLISHED', updatedAt: new Date('2027-01-15T09:00:00Z'), intervalInDays: 4 })];
    // 16, 20, 24 and 28 January
    expect(await check(post('2027-01-20T09:00:00'))).toBe('fine');
    sent['2027-01'] = 1;
    expect(await check(post('2027-01-20T09:00:00'))).toBe(full('January', 'February'));
  });

  it('counts the new date of a repeating post that has gone out', async () => {
    waiting = [row('weekly', '2027-01-08T09:00:00Z', { state: 'PUBLISHED', intervalInDays: 7 })];
    // 20 and 27 January, in place of 22 and 29 January
    const change = post('2027-01-20T09:00:00', { id: 'weekly', every: 7, again: true, texts: ['Hello', 'A reply'] });
    sent['2027-01'] = 1;
    expect(await check(change)).toBe('fine');
    sent['2027-01'] = 2;
    expect(await check(change)).toBe(full('January', 'February'));
  });

  it('leaves out a date that a repeating post has missed, which waits for its next one', async () => {
    // from 1 January: 22 and 29 January are left
    sent['2027-01'] = 3;
    expect(await check(post('2027-01-01T09:00:00', { every: 7 }))).toBe('fine');
    sent['2027-01'] = 4;
    expect(await check(post('2027-01-01T09:00:00', { every: 7 }))).toBe(full('January', 'February'));
    // an hour late still goes out now
    sent['2027-01'] = 3;
    expect(await check(post('2027-01-15T09:00:00', { every: 7 }))).toBe(full('January', 'February'));
  });

  it('counts the replies still to come under a repeating post, and its later dates', async () => {
    // 22 and 29 January are left, two posts each, and today's reply
    waiting = [
      row('weekly', '2027-01-15T09:00:00Z', { state: 'PUBLISHED', intervalInDays: 7 }),
      row('reply', '2027-01-15T09:00:00Z', { group: 'weekly', parentPostId: 'weekly' }),
    ];
    expect(await check(post('2027-01-30T09:00:00'))).toBe(full('January', 'February'));
    const change = { id: 'weekly', every: 7, again: true };
    expect(await check(post('2027-01-15T09:00:00', { ...change, texts: ['Hello', 'A reply'] }))).toBe('fine');
    expect(await check(post('2027-01-15T09:00:00', { ...change, texts: ['Hello', 'A reply', 'Another'] }))).toBe(full('January', 'February'));
    // added after it went out, so it follows from the next date on
    waiting[1].createdAt = new Date('2027-01-15T09:30:00Z');
    expect(await check(post('2027-01-30T09:00:00'))).toBe('fine');
    waiting[1] = { ...waiting[1], createdAt: new Date('2026-12-28T09:00:00Z'), state: 'PUBLISHED' };
    expect(await check(post('2027-01-30T09:00:00'))).toBe('fine');
  });

  it('counts a repeating post on after a date that failed, until it has stopped', async () => {
    const failed = { state: 'ERROR', intervalInDays: 7 };
    // 22 and 29 January are left
    waiting = [row('weekly', '2027-01-01T09:00:00Z', { ...failed, updatedAt: new Date('2027-01-08T09:01:00Z') }), ...rows(3, '2027-01-20T09:00:00Z')];
    expect(await check(post('2027-01-30T09:00:00'))).toBe(full('January', 'February'));
    waiting[0].updatedAt = new Date('2027-01-06T09:01:00Z');
    expect(await check(post('2027-01-30T09:00:00'))).toBe('fine');
  });

  it('holds a failed repeating post to the month when it is scheduled again, not when it is only changed', async () => {
    waiting = [row('weekly', '2027-01-01T09:00:00Z', { state: 'ERROR', intervalInDays: 7, updatedAt: new Date('2027-01-08T09:01:00Z') })];
    sent['2027-01'] = 5;
    expect(await check(post('2027-01-20T09:00:00', { id: 'weekly', every: 7 }))).toBe(full('January', 'February'));
    expect(await check(post('2027-01-01T09:00:00', { id: 'weekly', every: 7, again: true }))).toBe('fine');
    // stopped a week ago: a change sends nothing
    waiting[0].updatedAt = new Date('2027-01-06T09:01:00Z');
    expect(await check(post('2027-01-01T09:00:00', { id: 'weekly', every: 7, again: true }))).toBe('fine');
  });

  it('lets a repeating post that has gone out be changed, whatever is left', async () => {
    waiting = [row('weekly', '2027-01-01T09:00:00Z', { state: 'PUBLISHED', intervalInDays: 7 })];
    sent['2027-01'] = 5;
    const change = { id: 'weekly', every: 7, again: true };
    expect(await check(post('2027-01-01T09:00:00', change))).toBe('fine');
    expect(await check(post('2027-01-01T09:00:00', { ...change, texts: ['See shop.com'] }))).toBe(LINK);
    expect(await check(post('2027-01-01T09:00:00', { ...change, texts: ['Hello', 'A reply'] }))).toBe(full('January', 'February'));
  });
});

describe('the calendar', () => {
  const refusal = new Error('refused');
  const calendar = (stored: Row[] = []) => {
    const charged = { check: vi.fn(async (_: string, posts: Wanted[]) => { if (posts.length) throw refusal; }) };
    const plans = { claim: vi.fn(async (): Promise<undefined> => undefined), retry: vi.fn(async (): Promise<undefined> => undefined), giveBack: vi.fn() };
    const store = {
      existing: async () => new Map(stored.map((one) => [one.id, one])), assertUnsaved: vi.fn(), assertNotSending: vi.fn(),
      pages: async () => new Map(), save: vi.fn(async () => 'saved'), member: vi.fn(),
    };
    const posts = {
      createPost: vi.fn(async () => 'created'),
      changeDate: (_o: string, id: string, _d: string, _a: string, write: any) => write(stored.find((one) => one.id === id), vi.fn()),
    };
    return { charged, plans, store, posts, service: new CalendarService(posts as any, store as any, plans as any, charged as any) };
  };
  const body = (type: string, extra: Row = {}) => ({
    type, date: '2027-01-20T09:00:00', shortLink: false, tags: [],
    posts: [{ integration: { id: 'x-1' }, settings: {}, value: [{ id: 'a', content: 'Hello' }, { id: 'b', content: 'A reply' }] }], ...extra,
  }) as any;

  it.each(['schedule', 'now', 'update'])('asks before it reserves or writes anything: %s', async (type) => {
    const one = calendar();
    await expect(one.service.createPost('org', body(type, { inter: 7 }))).rejects.toBe(refusal);
    expect(one.charged.check).toHaveBeenCalledWith('org', [{
      integrationId: 'x-1', id: 'a', texts: ['Hello', 'A reply'], every: 7, again: false, waiting: false,
      date: type === 'now' ? new Date('2027-01-15T10:00:00Z') : '2027-01-20T09:00:00',
    }]);
    expect(one.plans.claim).not.toHaveBeenCalled();
    expect(one.posts.createPost).not.toHaveBeenCalled();
  });

  it.each([0.4, 1.5, -1])('refuses a repeat every %s days before anything else', async (inter) => {
    const one = calendar();
    for (const type of ['schedule', 'draft']) {
      await expect(one.service.createPost('org', body(type, { inter }))).rejects.toMatchObject({ status: 400, response: { calendarRefused: true } });
    }
    expect(one.charged.check).not.toHaveBeenCalled();
    expect(one.posts.createPost).not.toHaveBeenCalled();
    expect(await one.service.createPost('org', body('draft', { inter: 0 }))).toBe('created');
  });

  it('leaves drafts alone', async () => {
    expect(await calendar().service.createPost('org', body('draft'))).toBe('created');
    const draft = calendar([row('a', '2027-01-20T09:00:00Z', { state: 'DRAFT' })]);
    expect(await draft.service.createPost('org', body('update', { inter: 7 }))).toBe('created');
  });

  it('asks about changed words of a post that is out only when it was already repeating', async () => {
    const once = calendar([row('a', '2027-01-10T09:00:00Z', { state: 'PUBLISHED' })]);
    expect(await once.service.createPost('org', body('update'))).toBe('created');
    // an update starts nothing, so a repeat added to it now sends nothing more
    expect(await once.service.createPost('org', body('update', { inter: 7 }))).toBe('created');
    const one = calendar([row('a', '2027-01-10T09:00:00Z', { state: 'PUBLISHED', intervalInDays: 7 })]);
    await expect(one.service.createPost('org', body('update', { inter: 7 }))).rejects.toBe(refusal);
    expect(one.charged.check).toHaveBeenLastCalledWith('org', [expect.objectContaining({ id: 'a', every: 7, again: true })]);
  });

  it('asks about the replies still to come under a post that is out', async () => {
    const live = (date: string) => calendar([
      row('a', date, { state: 'PUBLISHED' }), row('b', date, { group: 'a', parentPostId: 'a' }), row('c', date, { group: 'a', parentPostId: 'b', state: 'PUBLISHED' }),
      row('late', date, { group: 'a', parentPostId: 'c', createdAt: new Date('2027-01-15T09:30:00Z') }),
    ]);
    const thread = body('update');
    thread.posts[0].value.push({ id: 'c', content: 'Out already' }, { id: 'late', content: 'Added since' }, { id: 'new', content: 'Never sent' });
    const one = live('2027-01-15T09:00:00Z');
    await expect(one.service.createPost('org', thread)).rejects.toBe(refusal);
    expect(one.charged.check).toHaveBeenCalledWith('org', [expect.objectContaining({ id: 'a', texts: ['A reply'], again: false, waiting: true })]);
    // days later they don't follow any more
    expect(await live('2027-01-10T09:00:00Z').service.createPost('org', thread)).toBe('created');
  });

  it('tells a retry that its first copy was saved, not that the month is full', async () => {
    const one = calendar();
    const saved = new Error('already saved');
    one.store.assertUnsaved.mockResolvedValueOnce(undefined).mockRejectedValueOnce(saved);
    const again = body('schedule');
    again.posts[0].calendarSaveId = '2f0c2a52-6d1e-4f0f-8a53-0a3f3f1c9d11';
    await expect(one.service.createPost('org', again)).rejects.toBe(saved);
  });

  it('asks when a post is dragged to another date, and not for a draft', async () => {
    const stored = { ...row('a', '2027-01-20T09:00:00Z'), content: 'Hello', creationMethod: 'WEB', parentPostId: null as string | null, deletedAt: null as Date | null, integration: { name: 'X' } };
    const queued = calendar([stored]);
    await expect(queued.service.changeDate('org', 'a', '2027-02-20T09:00:00', 'schedule')).rejects.toBe(refusal);
    expect(queued.store.save).not.toHaveBeenCalled();
    const draft = calendar([{ ...stored, state: 'DRAFT' }]);
    expect(await draft.service.changeDate('org', 'a', '2027-02-20T09:00:00', 'schedule')).toBe('saved');
  });
});
