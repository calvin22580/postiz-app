// @vitest-environment jsdom
// OURS: saving a list and taking it back, against a calendar that can forget
// to answer, sign the owner out or hold the list already.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';

const server = vi.hoisted(() => ({
  posts: [] as { id: string; channel: string; saveId: string; text: string }[],
  // answers in place of the usual ones, first come first served
  next: {} as Record<string, (() => Response)[]>,
  asked: [] as string[],
  out: new Set<string>(),
}));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const calendar = vi.hoisted(() => ({ fetch: undefined as any }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => calendar.fetch }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'org' }) }));
vi.mock('@gitroom/frontend/ours/profile/business.profile.hooks', () => ({
  BusinessSwitchedError: class extends Error {},
  readError: async (res: Response) => (await res.json()).message,
}));
vi.mock('@gitroom/frontend/components/layout/set.timezone', async () => {
  const dayjs = (await import('dayjs')).default;
  dayjs.extend((await import('dayjs/plugin/utc')).default);
  dayjs.extend((await import('dayjs/plugin/timezone')).default);
  return { newDayjs: (d?: string) => dayjs(d).tz('Europe/London'), getTimezone: () => 'Europe/London' };
});

import { ManyPostsChannel, useSaving } from './many.posts.hooks';
import { rowOf, setManyPosts, startAfresh, useManyPostsStore } from './many.posts.store';

const plain = (html: string) => html.replace(/<[^>]+>/g, '');
const usual: Record<string, (body: any) => unknown> = {
  '/posts': ({ posts }) =>
    posts.map(({ integration, calendarSaveId, value }: any) => {
      const post = { id: `p${server.posts.length}`, channel: integration.id, saveId: calendarSaveId, text: plain(value[0].content) };
      server.posts.push(post);
      return { postId: post.id, integration: post.channel };
    }),
  '/ours/many-posts/find': ({ saveId }) => {
    const post = server.posts.find((p) => p.saveId === saveId);
    return { saved: !!post, id: post?.id || null };
  },
  '/ours/many-posts/check': ({ posts }) => ({
    posts: posts.map(({ text, channels }: any) => ({
      already: server.posts.some((p) => p.text === text && channels.includes(p.channel)) ? '2027-01-05T09:00:00.000Z' : null,
      problems: [],
    })),
  }),
  '/ours/many-posts/undo': ({ posts }) => {
    const gone = posts.filter((id: string) => server.out.has(id));
    server.posts = server.posts.filter((p) => !posts.includes(p.id) || gone.includes(p.id));
    return { gone, left: [] };
  },
};
calendar.fetch = async (url: string, { body }: { body: string }) => {
  server.asked.push(url);
  const answer = server.next[url]?.shift();
  return answer ? answer() : json(usual[url](JSON.parse(body)));
};

const channel = (id: string): ManyPostsChannel => ({ id, identifier: 'facebook', name: id, suffix: null, why: null, needsPicture: false, choose: null, settings: {} });
const list = (texts: string[], to = ['fb']) => {
  const rows = texts.map((text) => rowOf({ text, pictures: [], channels: '', date: '', time: '', unread: '' }, null, ''));
  setManyPosts({ rows });
  return rows.map((r, i) => ({ key: r.key, channels: to, date: `2027-01-${10 + i}T09:00:00` }));
};
const saving = () => renderHook(() => useSaving([channel('fb'), channel('ig')])).result.current;
const now = () => useManyPostsStore.getState();

beforeEach(() => {
  Object.assign(server, { posts: [], next: {}, asked: [], out: new Set() });
  startAfresh('org');
});
afterEach(cleanup);

describe('saving a list', () => {
  it('carries on without what another tab finished meanwhile', async () => {
    const going = list(['A', 'B', 'C']);
    server.next['/posts'] = [() => json(usual['/posts']({ posts: [{ integration: { id: 'fb' }, calendarSaveId: now().rows[0].key, value: [{ content: 'A' }] }] })), () => json({}, 401)];
    const { start, carryOn } = saving();
    await act(() => start('schedule', going));
    expect(now()).toMatchObject({ step: 'saving', stopped: 'You’ve been signed out. Sign in again in another tab, then carry on here.' });
    // the other tab, with the same list
    server.posts.push({ id: 'x', channel: 'fb', saveId: 'other', text: 'B' });
    await act(() => carryOn());
    expect(server.posts.map((p) => p.text)).toEqual(['A', 'B', 'C']);
    expect(now().step).toBe('done');
    expect(now().rows.map((r) => r.problem)).toEqual(['', 'These words are already in your calendar for 05/01/2027.', '']);
  });

  it('looks again just before each save, as another tab may be at the same list', async () => {
    const going = list(['A', 'B']);
    server.next['/posts'] = [() => {
      server.posts.push({ id: 'a', channel: 'fb', saveId: now().rows[0].saveIds.get('fb')!, text: 'A' }, { id: 'x', channel: 'fb', saveId: 'other', text: 'B' });
      return json([{ postId: 'a', integration: 'fb' }]);
    }];
    const { start, undo } = saving();
    await act(() => start('schedule', going));
    expect(server.posts.map((p) => p.text)).toEqual(['A', 'B']);
    // the other one isn’t this list’s to take back, and the page says so
    await act(() => undo());
    expect(server.posts.map((p) => p.text)).toEqual(['B']);
    expect(now().rows.map((r) => r.there)).toEqual(['', '2027-01-05T09:00:00.000Z']);
  });

  it('lets one tab at a time look and save', async () => {
    const waiting: (() => void)[] = [];
    let held = false;
    const request = vi.fn(async (_: string, __: object, work: () => Promise<unknown>) => {
      while (held) await new Promise<void>((next) => waiting.push(next));
      held = true;
      try {
        return await work();
      } finally {
        held = false;
        waiting.shift()?.();
      }
    });
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
    try {
      const going = list(['A', 'B']);
      held = true;
      const { start } = saving();
      const run = act(() => start('schedule', going));
      await new Promise((r) => setTimeout(r, 20));
      expect(server.asked).toEqual([]);
      // the other tab saved the first one, and lets go
      server.posts.push({ id: 'x', channel: 'fb', saveId: 'other', text: 'A' });
      held = false;
      waiting.shift()?.();
      await run;
      expect(server.posts.map((p) => p.text)).toEqual(['A', 'B']);
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });

  it('takes a save that ended late for its own, not for somebody else’s', async () => {
    const going = list(['A']);
    // refused as far as we know, and yet it lands
    server.next['/posts'] = [() => json({ message: 'Bad' }, 400)];
    const { start, carryOn, undo } = saving();
    await act(() => start('schedule', going));
    server.posts.push({ id: 'a', channel: 'fb', saveId: now().rows[0].saveIds.get('fb')!, text: 'A' });
    setManyPosts({ finished: [] });
    await act(() => carryOn());
    expect(now().rows[0]).toMatchObject({ there: '', problem: '' });
    await act(() => undo());
    expect(server.posts).toEqual([]);
  });

  it('is a repeat on a channel that has its words already, and never one we lost', async () => {
    const going = list(['A']);
    server.next['/posts'] = [() => json({ message: 'Bad' }, 400)];
    const { start, carryOn } = saving();
    await act(() => start('schedule', going));
    // sent to one channel, and now for one more
    setManyPosts((s) => ({ finished: [], going: s.going.map((g) => ({ ...g, channels: ['fb', 'ig'] })) }));
    server.posts.push({ id: 'x', channel: 'ig', saveId: 'other', text: 'A' });
    await act(() => carryOn());
    expect(now().rows[0]).toMatchObject({ there: '2027-01-05T09:00:00.000Z', doubt: [] });
  });

  it('leaves a post waiting when its channel needs something first', async () => {
    const going = list(['A', 'B']);
    server.next['/ours/many-posts/check'] = [() => json({ posts: [{ already: null, problems: [{ channel: 'fb', problem: 'Needs connecting again.' }] }] })];
    const { start } = saving();
    await act(() => start('schedule', going));
    expect(server.posts.map((p) => p.text)).toEqual(['B']);
    expect(now().step).toBe('done');
    expect(now().rows.map((r) => r.problem)).toEqual(['fb: Needs connecting again.', '']);
  });

  it('says so, and can carry on, when something breaks', async () => {
    const going = list(['A'], ['gone']);
    const { start } = saving();
    await act(() => start('schedule', going));
    expect(now()).toMatchObject({ step: 'saving', stopped: 'Something went wrong. Please try again.' });
    expect(server.posts).toEqual([]);
  });

  it('stops without a word when the list is gone by its turn', async () => {
    const going = list(['A', 'B']);
    server.next['/posts'] = [() => {
      startAfresh('org');
      return json([]);
    }];
    const { start } = saving();
    await act(() => start('schedule', going).catch((e) => expect(e).toBeUndefined()));
    expect(server.posts).toEqual([]);
  });

  it('sends words again when the owner said so', async () => {
    const going = list(['A']);
    setManyPosts((s) => ({ rows: s.rows.map((r) => ({ ...r, again: true })) }));
    server.posts.push({ id: 'x', channel: 'fb', saveId: 'other', text: 'A' });
    const { start } = saving();
    await act(() => start('schedule', going));
    expect(server.posts).toHaveLength(2);
    expect(server.asked).toEqual(['/ours/many-posts/check', '/posts']);
  });

  it('stops before it sends anything when it can’t find out', async () => {
    server.next['/ours/many-posts/check'] = [() => json({ message: 'ThrottlerException: Too Many Requests' }, 429), () => json({ message: 'Internal server error' }, 500)];
    const { start, carryOn } = saving();
    const going = list(['A']);
    await act(() => start('schedule', going));
    expect(now().stopped).toBe('That’s as many as we can take for now. Try again in an hour.');
    await act(() => carryOn());
    expect(now().stopped).toBe('Something went wrong. Please try again.');
    expect(server.posts).toEqual([]);
    await act(() => carryOn());
    expect(server.posts).toHaveLength(1);
  });
});

describe('taking a list back', () => {
  it('says how many had gone out, and never offers those again', async () => {
    const { start, undo } = saving();
    const going = list(['A', 'B']);
    await act(() => start('schedule', going));
    server.out.add('p0');
    await act(async () => expect(await undo()).toBe(''));
    expect(now()).toMatchObject({ step: 'undone', gone: 1 });
    expect(now().rows.map((r) => [r.text, r.went, r.saveIds.size])).toEqual([['B', [], 0]]);
    expect(server.posts.map((p) => p.text)).toEqual(['A']);
  });

  it('stops half way without losing count, and ends what it began', async () => {
    const texts = Array.from({ length: 60 }, (_, i) => `Post ${i}`);
    const { start, undo } = saving();
    const going = list(texts);
    await act(() => start('schedule', going));
    expect(server.posts).toHaveLength(60);
    server.out.add('p0');
    const usualUndo = usual['/ours/many-posts/undo'];
    server.next['/ours/many-posts/undo'] = [
      () => json(usualUndo({ posts: now().rows.flatMap((r) => r.went.flatMap((w) => w.posts)).slice(0, 20) })),
      () => json({}, 500),
    ];
    await act(async () => expect(await undo()).toBe('Something went wrong. Please try again.'));
    expect(now()).toMatchObject({ step: 'done', gone: 1 });
    expect(now().rows.filter((r) => r.went.length)).toHaveLength(40);
    await act(async () => expect(await undo()).toBe(''));
    expect(now()).toMatchObject({ step: 'undone', gone: 1 });
    expect(now().rows).toHaveLength(59);
    expect(server.posts).toHaveLength(1);
  });
});
