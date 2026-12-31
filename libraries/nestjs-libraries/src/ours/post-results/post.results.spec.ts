// OURS: "How your posts did": a missing number is never a 0, real and made-up
// numbers never mix, and the platforms are asked gently.
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { readNumbers, totalOf } from '@gitroom/nestjs-libraries/ours/post-results/post.results.config';
import { PostResultsDto } from '@gitroom/nestjs-libraries/ours/post-results/dtos/post.results.dto';
import { PostResultsRepository } from '@gitroom/nestjs-libraries/ours/post-results/post.results.repository';
import { PostResultsService } from '@gitroom/nestjs-libraries/ours/post-results/post.results.service';

vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));

const NOW = new Date('2026-12-27T13:00:00Z');
const HOUR = 60 * 60 * 1000;
const ago = (days: number) => new Date(NOW.getTime() - days * 24 * HOUR);
const series = (label: string, ...totals: (number | string)[]) => ({
  label,
  data: totals.map((total) => ({ total: String(total), date: '2026-12-27' })),
  percentageChange: 0,
});
const nothing = { views: null, likes: null, comments: null, shares: null, clicks: null };

const channel = (id: string, providerIdentifier: string, more = {}) => ({
  id, name: `${id} page`, customName: null as string | null, picture: null as string | null, providerIdentifier, disabled: false, refreshNeeded: false, ...more,
});
const post = (id: string, integrationId: string, days: number, more = {}) => ({
  id, group: `g-${id}`, integrationId, publishDate: ago(days), publishedAt: ago(days), intervalInDays: null as number | null,
  releaseId: `r-${id}`, releaseURL: `https://example.test/${id}`, ...more,
});
const result = (postId: string, numbers: Partial<typeof nothing> | Record<string, number> = {}, more = {}) => ({
  postId, releaseId: `r-${postId}`, ...nothing, ...numbers, checkedAt: NOW, measuredAt: Object.keys(numbers).length ? NOW : null, ...more,
});

const PROVIDERS: Record<string, unknown> = {
  facebook: { name: 'Facebook Page', postAnalytics: vi.fn() },
  instagram: { name: 'Instagram\n(Facebook Business)', postAnalytics: vi.fn() },
  x: { name: 'X', postAnalytics: vi.fn(), noPostNumbers: () => 'X charges us.' },
  discord: { name: 'Discord' },
  sandbox: { name: 'Sandbox (test only, never publishes)', postAnalytics: vi.fn() },
};

const setUp = (channels: ReturnType<typeof channel>[], posts: ReturnType<typeof post>[], results: ReturnType<typeof result>[] = []) => {
  const repository = {
    channels: vi.fn(async () => channels),
    posts: vi.fn(async (_org: string, since: Date) => posts.filter((p) => p.publishedAt >= since)),
    contents: vi.fn(async (_org: string, ids: string[]) =>
      ids.map((id) => ({ id, content: `<p>Post ${id}</p>`, image: '[]' as string | null }))),
    results: vi.fn(async () => results),
    channelWorks: vi.fn(async () => true),
    save: vi.fn(async (..._args: unknown[]) => undefined),
  };
  const checkPostAnalytics = vi.fn(async (_org: string, _id: string, _days: number): Promise<unknown> => [series('Likes', 3)]);
  const service = new PostResultsService(
    repository as never,
    { checkPostAnalytics } as never,
    { getSocialIntegration: (id: string) => PROVIDERS[id] } as never
  );
  return { service, repository, checkPostAnalytics };
};

beforeEach(() => {
  vi.stubEnv('OURS_POST_RESULTS', 'true');
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('reading what a platform reported', () => {
  it('keeps a real 0 and leaves what is missing unknown', () => {
    expect(readNumbers([series('Reactions', 0), series('Impressions', 210), series('Clicks', '')])).toEqual({
      ...nothing, views: 210, likes: 0,
    });
    expect(readNumbers([])).toBeNull();
    expect(readNumbers([series('Engagement', 12), series('Saves', 4)])).toBeNull();
    expect(readNumbers([series('Likes', 'n/a')])).toBeNull();
  });

  it('takes one number where a platform reports two for the same thing', () => {
    expect(readNumbers([series('Reach', 90), series('Views', 140), series('Reposts', 2), series('Shares', 5)])).toMatchObject({ views: 140, shares: 5 });
    // people reached isn't views
    expect(readNumbers([series('Unique Impressions', 90), series('Likes', 1)])).toMatchObject({ views: null, likes: 1 });
  });

  it('adds up daily numbers, the Sandbox’s too', () => {
    expect(readNumbers([series('Simulated Likes', 2, 3)])).toEqual({ ...nothing, likes: 5 });
  });
});

it('totals only what is known, and compares only a full earlier period', () => {
  const now = [{ ...nothing, likes: 4 }, nothing];
  expect(totalOf('likes', now, [{ ...nothing, likes: 1 }], true)).toEqual({ value: 4, from: 1, before: 1, beforeFrom: 1 });
  expect(totalOf('likes', now, [{ ...nothing, likes: 1 }], false)).toEqual({ value: 4, from: 1, before: null, beforeFrom: null });
  expect(totalOf('clicks', now, [nothing], true)).toEqual({ value: null, from: 0, before: null, beforeFrom: 0 });
});

it('checks what is asked for', async () => {
  const errors = async (query: object) => (await validate(plainToInstance(PostResultsDto, query))).map((e) => e.property);
  expect(await errors({ days: '90', sort: 'clicks', limit: '40', offset: '20', channel: 'c1' })).toEqual([]);
  expect(await errors({ days: '31', sort: 'worst', limit: '101', offset: '-1', channel: 'x'.repeat(101) })).toEqual(['days', 'sort', 'channel', 'limit', 'offset']);
});

describe('the page', () => {
  const channels = [channel('fb', 'facebook'), channel('ig', 'instagram', { customName: 'Our café' }), channel('x1', 'x'), channel('dc', 'discord')];

  it('is not there while it is switched off', async () => {
    vi.stubEnv('OURS_POST_RESULTS', '');
    const { service, repository } = setUp(channels, []);
    expect(service.status()).toEqual({ on: false });
    await expect(service.overview('o1', {}, NOW)).rejects.toMatchObject({ status: 404 });
    expect(repository.posts).not.toHaveBeenCalled();
  });

  it('ranks the best first, unknown last, and never turns unknown into 0', async () => {
    const { service, checkPostAnalytics } = setUp(
      channels,
      [post('a', 'fb', 1), post('b', 'ig', 2), post('c', 'fb', 3), post('d', 'x1', 4), post('old', 'fb', 40)],
      [result('a', { likes: 0, comments: 0 }), result('b', { views: 50, likes: 9, shares: 2 }), result('c'), result('old', { likes: 7 })]
    );
    const page = await service.overview('o1', {}, NOW);
    expect(page.list.map((p) => p.id)).toEqual(['b', 'a', 'c', 'd']);
    expect(page.list[1]).toMatchObject({ likes: 0, comments: 0, shares: null, views: null, clicks: null, text: 'Post a' });
    expect(page.list[2]).toMatchObject(nothing);
    expect(page.posts).toEqual({ value: 4, before: 1, repeated: false, counted: 3 });
    // one of this period's three has no likes yet, so they aren't compared
    expect(page.totals).toMatchObject({ likes: { value: 9, from: 2, before: null, beforeFrom: null }, clicks: { value: null, from: 0, before: null } });
    // only one platform gave views
    expect(page.totals.views).toMatchObject({ value: 50, from: 1 });
    expect(page.channels.map((c) => [c.name, c.platform, c.posts, c.noNumbers, !!c.totals])).toEqual([
      ['fb page', 'Facebook Page', 2, null, true],
      ['Our café', 'Instagram', 1, null, true],
      ['x1 page', 'X', 1, 'X charges us.', false],
      ['dc page', 'Discord', 0, 'Discord doesn’t give us numbers for posts.', false],
    ]);
    expect(checkPostAnalytics).not.toHaveBeenCalled();
    expect(page.checking).toEqual({ left: 0, again: null });
  });

  it('never adds up views across platforms', async () => {
    const { service } = setUp(channels, [post('a', 'fb', 1), post('b', 'ig', 2)], [result('a', { views: 9 }), result('b', { views: 50 })]);
    expect((await service.overview('o1', {}, NOW)).totals.views).toBeNull();
    expect((await service.overview('o1', { channel: 'ig' }, NOW)).totals.views).toMatchObject({ value: 50, from: 1 });
  });

  it('compares only with a period whose posts nearly all have numbers', async () => {
    const earlier = ['a', 'b', 'c', 'd', 'e'].map((id, i) => post(id, 'fb', 40 + i));
    const before = async (measured: number) =>
      (await setUp(channels, [post('now', 'fb', 1), ...earlier], [
        result('now', { likes: 5 }),
        ...earlier.map((p, i) => result(p.id, i < measured ? { likes: 1 } : {})),
      ]).service.overview('o1', {}, NOW)).totals.likes?.before;
    expect([await before(3), await before(4), await before(5)]).toEqual([null, 4, 5]);
  });

  it('doesn’t say “down” while this period’s numbers are missing, or when only some have one', async () => {
    const posts = [post('a', 'fb', 1), post('b', 'fb', 2), post('c', 'ig', 3), post('d', 'fb', 40), post('e', 'fb', 41), post('f', 'ig', 42)];
    const old = [result('d', { likes: 30, comments: 4 }), result('e', { likes: 20 }), result('f', { likes: 40 })];
    const totals = async (...now: ReturnType<typeof result>[]) => (await setUp(channels, posts, [...now, ...old]).service.overview('o1', {}, NOW)).totals;
    // the signed-out channel's new post has no numbers, however many the others have
    expect((await totals(result('a', { likes: 9 }), result('b', { likes: 8 }))).likes).toMatchObject({ value: 17, before: null });
    const all = await totals(result('a', { likes: 9, comments: 2 }), result('b', { likes: 8, comments: 3 }), result('c', { likes: 1 }));
    expect(all.likes).toMatchObject({ value: 18, before: 90 });
    // only one of Facebook's two earlier posts has its comments; Instagram gives none
    expect(all.comments).toMatchObject({ value: 5, before: null });
  });

  it('compares each channel, so a big one that is missing is never a drop', async () => {
    const many = (prefix: string, days: number) => Array.from({ length: 10 }, (_, i) => post(`${prefix}${i}`, 'fb', days + i / 10));
    const facebook = [...many('n', 2), ...many('o', 40)];
    const { service } = setUp(
      channels,
      [...facebook, post('ig-now', 'ig', 3), post('ig-old', 'ig', 41)],
      [...facebook.map((p) => result(p.id, { likes: 10 })), result('ig-old', { likes: 500 })]
    );
    expect((await service.overview('o1', {}, NOW)).totals.likes).toMatchObject({ value: 100, before: null });
  });

  it('still compares while a post of today has no numbers yet', async () => {
    const { service } = setUp(channels, [post('new', 'fb', 0.2), post('a', 'fb', 2), post('b', 'fb', 40)], [result('a', { likes: 4 }), result('b', { likes: 3 })]);
    expect((await service.overview('o1', {}, NOW)).totals.likes).toMatchObject({ value: 4, before: 3 });
  });

  it('compares nothing when a repeating post went out in the earlier period too', async () => {
    const page = async (started: number, every: number) =>
      (await setUp(
        channels,
        [post('r', 'fb', 2, { publishDate: ago(started), intervalInDays: every }), post('a', 'fb', 40)],
        [result('r', { likes: 9 }), result('a', { likes: 3 })]
      ).service.overview('o1', {}, NOW));
    const [weekly, started, rare] = [await page(58, 7), await page(16, 7), await page(162, 80)];
    expect([weekly.posts.repeated, weekly.totals.likes?.before]).toEqual([true, null]);
    // it started in this period, or last went out before the earlier one
    expect([started.posts.repeated, started.totals.likes?.before]).toEqual([false, 3]);
    expect([rare.posts.repeated, rare.totals.likes?.before]).toEqual([false, 3]);
  });

  it('compares a number only some channels give', async () => {
    const { service } = setUp(
      channels,
      [post('a', 'fb', 1), post('b', 'ig', 2), post('c', 'ig', 3), post('d', 'fb', 40), post('e', 'ig', 41)],
      [result('a', { clicks: 6, likes: 1 }), result('b', { likes: 1 }), result('c', { likes: 1 }), result('d', { clicks: 4, likes: 1 }), result('e', { likes: 1 })]
    );
    expect((await service.overview('o1', {}, NOW)).totals.clicks).toEqual({ value: 6, from: 1, before: 4, beforeFrom: 1 });
  });

  it('sorts by one number or by date, and hands out the list in parts', async () => {
    const { service, repository } = setUp(
      channels,
      [post('a', 'fb', 3), post('b', 'fb', 2), post('c', 'fb', 1)],
      [result('a', { clicks: 5, likes: 1 }), result('b', { likes: 8 }), result('c', { clicks: 2 })]
    );
    const ids = async (query: PostResultsDto) => (await service.overview('o1', query, NOW)).list.map((p) => p.id);
    expect(await ids({ sort: 'clicks' })).toEqual(['a', 'c', 'b']);
    expect(await ids({ sort: 'newest' })).toEqual(['c', 'b', 'a']);
    const part = await service.overview('o1', { sort: 'newest', limit: 1, offset: 1 }, NOW);
    expect([part.list.map((p) => p.id), part.more]).toEqual([['b'], 1]);
    expect(repository.contents).toHaveBeenLastCalledWith('o1', ['b']);
  });

  it('counts whole London days, today included', async () => {
    const { service, repository } = setUp(channels, []);
    // just after midnight in London during summer time
    const page = await service.overview('o1', { days: 7 }, new Date('2026-07-07T23:30:00Z'));
    expect(page.from).toBe('2026-07-01T23:00:00.000Z');
    expect(repository.posts.mock.calls[0][1].toISOString()).toBe('2026-06-24T23:00:00.000Z');
  });

  it('counts days where the owner is, once they have a time zone of their own', async () => {
    const { service } = setUp(channels, []);
    // still the evening of 06/07 in New York
    const at = new Date('2026-07-07T02:00:00Z');
    const page = await service.overview('o1', { days: 7 }, at, 'America/New_York');
    expect(page.timezone).toBe('America/New_York');
    expect(page.from).toBe('2026-06-30T04:00:00.000Z');
    expect((await service.overview('o1', { days: 7 }, at, null)).timezone).toBe('Europe/London');
  });

  it('shows no number from an earlier time a repeating post went out', async () => {
    const { service } = setUp(channels, [post('a', 'fb', 1, { intervalInDays: 7, releaseId: 'new' })], [result('a', { likes: 80 })]);
    expect((await service.overview('o1', {}, NOW)).list).toMatchObject([{ id: 'a', repeats: true, likes: null }]);
  });

  it('never puts Sandbox numbers beside real ones', async () => {
    const both = [channel('sb', 'sandbox'), channel('fb', 'facebook')];
    const test = post('t', 'sb', 1);
    const made = result('t', { likes: 40 });
    const alone = await setUp([both[0]], [test], [made]).service.overview('o1', {}, NOW);
    expect([alone.simulated, alone.channels.map((c) => c.id), alone.totals.likes?.value]).toEqual([true, ['sb'], 40]);
    // a real channel whose posts are older than this
    const quiet = await setUp(both, [test], [made]).service.overview('o1', {}, NOW);
    expect([quiet.simulated, quiet.channels.map((c) => c.id), quiet.posts.value]).toEqual([false, ['fb'], 0]);
    const real = await setUp(both, [test, post('a', 'fb', 1)], [made, result('a', { likes: 2 })]).service.overview('o1', {}, NOW);
    expect([real.simulated, real.channels.map((c) => c.id), real.totals.likes?.value]).toEqual([false, ['fb'], 2]);
  });

  it('shows only web pictures and links, and cuts long text between characters', async () => {
    const { service, repository } = setUp(channels, [post('a', 'fb', 1, { releaseURL: 'javascript:alert(1)' })], [result('a', { likes: 1 })]);
    const seen = async (image: string | null, content = 'x') => {
      repository.contents.mockResolvedValueOnce([{ id: 'a', content, image }]);
      return (await service.overview('o1', {}, NOW)).list[0];
    };
    expect(await seen('[{"path":"https://m.test/a.jpg"}]')).toMatchObject({ picture: 'https://m.test/a.jpg', url: null });
    expect((await seen('[{"path":"https://m.test/a.mp4","thumbnail":"https://m.test/t.jpg"}]')).picture).toBe('https://m.test/t.jpg');
    for (const image of ['[{"path":"https://m.test/a.mp4"}]', '[{"path":"javascript:x"}]', 'broken', null]) {
      expect((await seen(image)).picture).toBeNull();
    }
    const text = (await seen(null, '🍰'.repeat(300))).text;
    expect(text).toBe(`${'🍰'.repeat(199)}…`);
  });
});

describe('asking the platforms', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

  it('asks about missing and old numbers in the background, and not again at once', async () => {
    const { service, repository, checkPostAnalytics } = setUp(
      [channel('fb', 'facebook'), channel('x1', 'x'), channel('ig', 'instagram', { refreshNeeded: true })],
      [post('new', 'fb', 1), post('fresh', 'fb', 2), post('old', 'fb', 3), post('empty', 'fb', 4), post('settled', 'fb', 31), post('lost', 'fb', 2, { releaseId: 'missing' }), post('paid', 'x1', 1), post('out', 'ig', 1)],
      [
        result('fresh', { likes: 1 }, { checkedAt: new Date(NOW.getTime() - 5 * HOUR) }),
        result('old', { likes: 1 }, { checkedAt: new Date(NOW.getTime() - 7 * HOUR) }),
        result('empty', {}, { checkedAt: new Date(NOW.getTime() - 2 * HOUR) }),
        result('settled', { likes: 1 }, { checkedAt: new Date(ago(31).getTime() + 30.5 * 24 * HOUR) }),
      ]
    );
    const page = await service.overview('o1', {}, NOW);
    expect(page.checking).toEqual({ left: 1, again: 5 });
    await settle();
    expect(checkPostAnalytics.mock.calls.map((c) => c[1])).toEqual(['new', 'old', 'empty']);
    expect(repository.save).toHaveBeenCalledWith('o1', 'new', 'r-new', { ...nothing, likes: 3 });
    await service.overview('o1', {}, new Date(NOW.getTime() + 10_000));
    await settle();
    expect(checkPostAnalytics).toHaveBeenCalledTimes(3);
    await service.overview('o1', {}, new Date(NOW.getTime() + 61_000));
    await settle();
    expect(checkPostAnalytics).toHaveBeenCalledTimes(6);
  });

  it('asks about at most 30 posts a round, this period first', async () => {
    const posts = Array.from({ length: 50 }, (_, i) => post(`p${i}`, 'fb', i + 1));
    const { service, checkPostAnalytics } = setUp([channel('fb', 'facebook')], posts);
    expect((await service.overview('o1', {}, NOW)).checking.left).toBe(50);
    await settle();
    expect(checkPostAnalytics.mock.calls.map((c) => c[1])).toEqual(posts.slice(0, 30).map((p) => p.id));
  });

  it('leaves a channel for later when it fails or is signed out, and asks the others', async () => {
    const { service, repository, checkPostAnalytics } = setUp(
      [channel('fb', 'facebook'), channel('ig', 'instagram')],
      [post('a', 'fb', 1), post('b', 'fb', 2), post('c', 'ig', 3), post('d', 'ig', 4)]
    );
    checkPostAnalytics.mockImplementation(async (_org, id) => {
      if (id === 'a') throw new Error('down');
      return [];
    });
    repository.channelWorks.mockResolvedValue(false);
    await service.overview('o1', {}, NOW);
    await settle();
    expect(checkPostAnalytics.mock.calls.map((c) => c[1]).sort()).toEqual(['a', 'c']);
    // nothing reported is remembered as nothing, not as 0
    expect(repository.save.mock.calls).toEqual([['o1', 'c', 'r-c', null]]);
  });

  it('waits an hour after a repeating post, whose last numbers upstream still keeps', async () => {
    const again = post('a', 'fb', 0.03, { intervalInDays: 7 });
    const { service, checkPostAnalytics } = setUp([channel('fb', 'facebook')], [again]);
    expect((await service.overview('o1', {}, NOW)).checking).toEqual({ left: 0, again: null });
    await service.overview('o1', {}, new Date(NOW.getTime() + HOUR));
    await settle();
    expect(checkPostAnalytics).toHaveBeenCalledTimes(1);
  });

  it('stops asking a channel after three empty answers in a row', async () => {
    const { service, checkPostAnalytics } = setUp([channel('fb', 'facebook')], [1, 2, 3, 4, 5, 6].map((day) => post(`p${day}`, 'fb', day)));
    checkPostAnalytics.mockImplementation(async (_org, id) => (id === 'p2' ? [series('Likes', 1)] : []));
    await service.overview('o1', {}, NOW);
    await settle();
    expect(checkPostAnalytics.mock.calls.map((c) => c[1])).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });

  it('gives up on a platform that never answers, and leaves it alone until it does', async () => {
    vi.useFakeTimers();
    const { service, repository, checkPostAnalytics } = setUp([channel('fb', 'facebook')], [post('a', 'fb', 1), post('b', 'fb', 2)]);
    let answer: (data: unknown) => void = () => undefined;
    checkPostAnalytics.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await service.overview('o1', {}, NOW);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(checkPostAnalytics).toHaveBeenCalledTimes(1);
    expect(repository.save.mock.calls).toEqual([['o1', 'a', 'r-a', null]]);
    await service.overview('o1', {}, new Date(NOW.getTime() + 61_000));
    await vi.advanceTimersByTimeAsync(10);
    expect(checkPostAnalytics).toHaveBeenCalledTimes(1);
    answer([]);
    await vi.advanceTimersByTimeAsync(10);
    await service.overview('o1', {}, new Date(NOW.getTime() + 122_000));
    await vi.advanceTimersByTimeAsync(10);
    expect(checkPostAnalytics).toHaveBeenCalledTimes(3);
  });

  it('lets the channels take turns', async () => {
    const busy = Array.from({ length: 40 }, (_, i) => post(`b${i}`, 'fb', i / 10));
    const { service, checkPostAnalytics } = setUp([channel('fb', 'facebook'), channel('ig', 'instagram')], [...busy, post('older', 'ig', 20)]);
    await service.overview('o1', {}, NOW);
    await settle();
    expect(checkPostAnalytics.mock.calls.map((c) => c[1]).sort()).toEqual([...busy.slice(0, 29).map((p) => p.id), 'older'].sort());
  });

  it('leaves out a channel that isn’t answering, and looks again in a minute', async () => {
    vi.useFakeTimers();
    const stuck = Array.from({ length: 40 }, (_, i) => post(`s${i}`, 'fb', i / 10));
    const { service, checkPostAnalytics } = setUp([channel('fb', 'facebook'), channel('ig', 'instagram')], [...stuck, post('other', 'ig', 20)]);
    checkPostAnalytics.mockImplementation((_org, id) => (id === 'other' ? Promise.resolve([series('Likes', 3)]) : new Promise(() => undefined)));
    await service.overview('o1', {}, NOW);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(checkPostAnalytics.mock.calls.map((c) => c[1])).toEqual(['s0', 'other']);
    // nobody else to ask: look again in a minute, not every few seconds
    vi.spyOn(service['_postResultsRepository'], 'results').mockResolvedValue([result('other', { likes: 3 })] as never);
    expect((await service.overview('o1', {}, new Date(NOW.getTime() + 200_000))).checking).toEqual({ left: 40, again: 60 });
  });
});

describe('keeping the numbers', () => {
  const table = (...counts: number[]) => {
    const updateMany = vi.fn(async (_args: any) => ({ count: counts.shift() ?? 0 }));
    const createMany = vi.fn(async (_args: any) => ({ count: 1 }));
    return { updateMany, createMany, repo: new PostResultsRepository({ model: { oursPostResult: { updateMany, createMany } } } as never, {} as never, {} as never) };
  };
  const numbers = { ...nothing, likes: 4 };

  it('keeps the last value of a number that is left out this time', async () => {
    const { repo, updateMany, createMany } = table(1);
    await repo.save('o1', 'p1', 'r1', numbers);
    const { where, data } = updateMany.mock.calls[0][0];
    expect(where).toEqual({ organizationId: 'o1', postId: 'p1', releaseId: 'r1' });
    expect(data).toMatchObject({ likes: 4 });
    expect(data).not.toHaveProperty('views');
    expect(createMany).not.toHaveBeenCalled();
  });

  it('starts again when the post went out again', async () => {
    const { repo, updateMany } = table(0, 1);
    await repo.save('o1', 'p1', 'r2', numbers);
    expect(updateMany.mock.calls[1][0]).toMatchObject({ where: { organizationId: 'o1', postId: 'p1' }, data: { ...nothing, likes: 4, releaseId: 'r2' } });
  });

  it('remembers that nothing was reported, without a number', async () => {
    const { repo, createMany } = table(0, 0);
    await repo.save('o1', 'p1', 'r1', null);
    const [{ data: [row], skipDuplicates }] = createMany.mock.calls[0];
    expect(skipDuplicates).toBe(true);
    expect(Object.keys(row).sort()).toEqual(['checkedAt', 'organizationId', 'postId', 'releaseId']);
  });
});
