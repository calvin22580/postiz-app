// OURS: X's monthly number of posts, and no links, as a post goes out. The
// record of sends and the counter are in memory; nothing here contacts X.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const activity = vi.hoisted(() => ({ context: undefined as any }));
vi.mock('@temporalio/activity', async (original) => ({
  ...await original<typeof import('@temporalio/activity')>(),
  Context: { current: () => { if (!activity.context) throw new Error('no context'); return activity.context; } },
}));
vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: async () => {} }));

import { IntegrationManager, socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { XProvider } from '@gitroom/nestjs-libraries/integrations/social/x.provider';
import { sendOnce } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { sendStore } from '@gitroom/nestjs-libraries/ours/publishing/send.test.store';
import { POST_WORKFLOW } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { OursXProvider, X_ARTICLE_MESSAGE, X_LINK_MESSAGE } from './x.provider';

const provider = new OursXProvider();
const web = vi.fn();
const integration = { profile: 'bakery', organizationId: 'org' } as any;
const FULL = 'You’ve used your 100 X posts for January. Choose a date in February, or leave X out.';

let db: ReturnType<typeof sendStore>;
const post = (id: string, extra = {}) => ({
  id, content: '<p>Fresh bread today</p>', organizationId: 'org', parentPostId: null as string | null, deletedAt: null as Date | null, state: 'QUEUE', group: id,
  publishDate: new Date('2027-01-15T09:59:00Z'), intervalInDays: null as number | null, updatedAt: new Date(0), ...extra,
});
const used = () => db.counters.find((row) => row.organizationId === 'org' && row.metric === 'xPosts' && row.period === '2027-01')?.used;
const start = (id: string, runId = 'run') => {
  activity.context = { info: { workflowExecution: { workflowId: `post_${id}`, runId }, workflowType: POST_WORKFLOW } };
};
// the last step of a post, as the worker runs it
const send = (id: string, message = 'Fresh bread today') => {
  start(id);
  return sendOnce(db as any, provider, 'org', 'finish', undefined, () => provider.finalizePost(
    'oauth2:token', { message, settings: {}, mediaIds: [], processingIds: [], attempting: true, confirmed: true } as any, integration
  ));
};
const reply = (root: string, id: string, message: string) => {
  start(root);
  return sendOnce(db as any, provider, 'org', 'comment', { id, group: root }, () => provider.comment(
    'account', '1', undefined, 'oauth2:token', [{ id, message, settings: {}, media: [] }] as any, integration
  ));
};
const failure = (promise: Promise<unknown>) => promise.then(() => 'sent', (err) => err.message);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T10:00:00Z') });
  db = sendStore([post('a'), post('b'), post('reply', { parentPostId: 'a', group: 'a' })]);
  web.mockReset().mockImplementation(async () => new Response(JSON.stringify({ data: { id: '1' } })));
  vi.stubGlobal('fetch', web);
});

it("replaces upstream's X, without its reposts from other accounts", () => {
  const list = socialIntegrationList.filter((p) => p.identifier === 'x');
  expect(list).toHaveLength(1);
  expect(list[0]).toBeInstanceOf(OursXProvider);
  expect(new IntegrationManager().getInternalPlugs('x').internalPlugs).toEqual([]);
  expect(Reflect.getMetadata('custom:internal_plug', XProvider.prototype)).toHaveLength(1);
  expect(Reflect.getMetadata('custom:plug', OursXProvider.prototype)).toEqual([]);
  expect(Reflect.getMetadata('custom:rules:description', OursXProvider)).toContain('100 X posts a month');
});

it('keeps upstream’s rule for which request publishes', () => {
  expect(provider.sending.publishes('https://api.x.com/2/tweets', { method: 'POST' })).toBe(true);
  expect(provider.sending.publishes('https://api.x.com/2/media/upload', { method: 'POST' })).toBe(false);
});

it.each([
  ['See https://kanosena.com/guides', true], ['See kanosena.com', true], ['Book at salon.london', true], ['bit.ly/abc', true], ['See https://glow.spa/book', true], ['See www.glow.spa', true],
  ['Book at glow.spa', true], ['glow.spa/book, or call', true], ['Swim.kids.', true], ['See café.spa', true], ['\uFEFFshop.com', true],
  ['Email me@glow.spa', false], ['Email jo.music@shop.co.uk', false], ['A day at the spa. Music all night', false], ['See glow.spaces', false], ['#glow.spa', false], ['jo.music+news@shop.com', false],
  ['Email hello@shop.co.uk', false], ['Email hello@www.shop.co.uk', false], ['Open 9.30am to 5pm, £4.50 each', false], ['With @bakery and #bread', false],
])('reads "%s" as X does', (text, link) => {
  expect(provider.sending.refuses!(text)).toBe(link ? X_LINK_MESSAGE : undefined);
});

it('refuses articles, looks nobody up, and lets ordinary posts through', async () => {
  expect(await provider.checkValidity([[]], { post_type: 'article' })).toBe(X_ARTICLE_MESSAGE);
  expect(await provider.checkValidity([[]], {})).toBe(true);
  // before anything is saved, in the post or any of its replies
  const said = (...words: string[]) => provider.checkValidity([[]], {}, [], words.map((content) => ({ content })));
  expect(await said('<p>Order at kanosena.com</p>')).toBe(X_LINK_MESSAGE);
  expect(await said('<p>Hot soup</p>', '<p>Order at https://kanosena.com</p>')).toBe(X_LINK_MESSAGE);
  expect(await said('<p>Hot soup today</p>')).toBe(true);
  expect(await provider.mention()).toEqual([]);
  expect(web).not.toHaveBeenCalled();
});

describe('as it goes out', () => {
  it('counts the post and each reply', async () => {
    await send('a');
    await reply('a', 'reply', 'And cakes');
    expect(used()).toBe(2);
    expect(web).toHaveBeenCalledTimes(2);
  });

  it('refuses a link in a post or a reply before X is asked, and counts nothing', async () => {
    expect(await failure(send('a', 'Order at kanosena.com'))).toBe(X_LINK_MESSAGE);
    expect(await failure(reply('a', 'reply', '<p>Order at https://kanosena.com</p>'))).toBe(X_LINK_MESSAGE);
    expect(web).not.toHaveBeenCalled();
    expect(used()).toBeUndefined();
  });

  it('stops at the month’s last post', async () => {
    db.counters.push({ organizationId: 'org', period: '2027-01', metric: 'xPosts', used: 100 });
    expect(await failure(send('a'))).toBe(FULL);
    expect(web).not.toHaveBeenCalled();
    expect(used()).toBe(100);
    expect(db.sends[0].state).toBe('PREPARING');
  });

  it('looks at both rules before any picture is uploaded', async () => {
    const prepare = (content: string) => {
      start('b');
      const row = { ...db.posts.find(({ id }) => id === 'b'), id: 'b', group: 'b' };
      db.posts.find(({ id }) => id === 'b')!.content = content;
      return failure(sendOnce(db as any, provider, 'org', 'prepare', row, async () => { await web('upload'); return []; }));
    };
    expect(await prepare('<p>Order at kanosena.com</p>')).toBe(X_LINK_MESSAGE);
    db.counters.push({ organizationId: 'org', period: '2027-01', metric: 'xPosts', used: 100 });
    expect(await prepare('<p>Fresh bread</p>')).toBe(FULL);
    expect(web).not.toHaveBeenCalled();
    db.counters[0].used = 99;
    expect(await prepare('<p>Fresh bread</p>')).toBe('sent');
    expect(web).toHaveBeenCalledTimes(1);
    expect(used()).toBe(99);
  });

  it('sends a thread only when its replies fit in the month too, and hold no link', async () => {
    const prepare = (id: string) => {
      start(id);
      return failure(sendOnce(db as any, provider, 'org', 'prepare', { id, group: id } as any, async () => { await web('upload'); return []; }));
    };
    db.counters.push({ organizationId: 'org', period: '2027-01', metric: 'xPosts', used: 99 });
    expect(await prepare('a')).toBe('This needs 2 X posts in January, and you have 1 of your 100 left. Use fewer replies, choose a date in February, or leave X out.');
    expect(web).not.toHaveBeenCalled();
    expect(await prepare('b')).toBe('sent');
    db.counters[0].used = 98;
    expect(await prepare('a')).toBe('sent');
    db.posts.find(({ id }) => id === 'reply')!.content = '<p>Order at kanosena.com</p>';
    expect(await prepare('a')).toBe(X_LINK_MESSAGE);
    // taken out of the thread
    db.posts.find(({ id }) => id === 'reply')!.deletedAt = new Date();
    db.counters[0].used = 99;
    expect(await prepare('a')).toBe('sent');
    expect(web).toHaveBeenCalledTimes(3);
  });

  it('stops an article that was already prepared, and not an ordinary post', async () => {
    const pending = (post_type: string) => ({ message: 'Long', settings: { post_type, article_title: 'News' }, mediaIds: [], processingIds: [], attempting: true, confirmed: true }) as any;
    const finish = (id: string, post_type: string) => {
      start(id);
      return failure(sendOnce(db as any, provider, 'org', 'finish', undefined, () => provider.finalizePost('oauth2:token', pending(post_type), integration)));
    };
    expect(await finish('a', 'article')).toBe(X_ARTICLE_MESSAGE);
    expect(web).not.toHaveBeenCalled();
    expect(await finish('b', 'post')).toBe('sent');
  });

  it('asks X nothing for a repost or reply that waited for likes', async () => {
    const getPlug = async () => ({ plugFunction, data: '[{"name":"likesAmount","value":"1"},{"name":"post","value":"More"}]', integration: { ...integration, providerIdentifier: 'x', token: 'oauth2:token' } });
    const service = new IntegrationService(
      { getPlug } as any, null as never, new IntegrationManager(), null as never, null as never, null as never, null as never, null as never
    );
    let plugFunction = '';
    for (plugFunction of ['autoRepostPost', 'autoPlugPost']) {
      expect(await service.processPlugs({ plugId: 'plug', postId: '1', delay: 0, totalRuns: 3, currentRun: 1 })).toBe(true);
    }
    expect(web).not.toHaveBeenCalled();
  });

  it('stops an article that was scheduled before', async () => {
    const article = [{ id: 'a', message: 'Long', settings: { post_type: 'article' }, media: [] }] as any;
    expect(await failure(provider.postPending('account', 'oauth2:token', article, integration))).toBe(X_ARTICLE_MESSAGE);
    expect(web).not.toHaveBeenCalled();
  });

  it('gives the last place to one of two sent at once', async () => {
    db.counters.push({ organizationId: 'org', period: '2027-01', metric: 'xPosts', used: 99 });
    const run = (id: string) => {
      const context = { info: { workflowExecution: { workflowId: `post_${id}`, runId: 'run' }, workflowType: POST_WORKFLOW } };
      return context;
    };
    const { PostSend } = await import('@gitroom/nestjs-libraries/ours/publishing/post.send');
    const claim = async (id: string) => {
      const { info: { workflowExecution } } = run(id);
      const one = new PostSend(db as any, { organizationId: 'org', rootId: id, postId: id, ...workflowExecution }, provider, false);
      await one.begin(false);
      return failure(one.claim());
    };
    expect((await Promise.all([claim('a'), claim('b')])).sort()).toEqual([FULL, 'sent'].sort());
    expect(used()).toBe(100);
  });

  it('gives the place back when X refuses, and counts a retry once', async () => {
    web.mockImplementationOnce(async () => new Response('{"detail":"Too Many Requests"}', { status: 429 }));
    await send('a');
    expect(used()).toBe(1);
    web.mockImplementation(async () => new Response('{"detail":"You are not permitted to perform this action"}', { status: 403 }));
    expect(await failure(send('b'))).not.toBe('sent');
    expect(used()).toBe(1);
  });

  it.each([
    ['the record', 'oursPostSend'], ['the counter', 'oursUsageCounter'],
  ] as const)('gives the place back once when a write to %s fails for a moment', async (_, table) => {
    const refusal = async () => new Response('{"detail":"You are not permitted to perform this action"}', { status: 403 });
    const write = db[table].updateMany;
    db.counters.push({ organizationId: 'org', period: '2027-01', metric: 'xPosts', used: 5 });
    // more failures than one release repeats
    let down = 0;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    web.mockImplementation(async () => { down = 4; return refusal(); });
    db[table].updateMany = async (args: any) => {
      if (down && down--) throw new Error('database is away');
      return write(args);
    };
    db.$transaction = async (run) => {
      const before = structuredClone([db.sends, db.counters]);
      try { return await run(db); } catch (err) {
        db.sends.splice(0, Infinity, ...before[0]);
        db.counters.splice(0, Infinity, ...before[1]);
        throw err;
      }
    };
    expect(await failure(send('a'))).not.toContain('may already be live');
    expect(log).toHaveBeenCalledTimes(4);
    expect(used()).toBe(5);
    expect(db.sends[0].state).toBe('PREPARING');
    log.mockRestore();
  });

  // the database did what it was asked, and its answer was lost
  it.each([
    ['once', 1, 2, 'sent', 6], ['for as long as it is tried', 3, 1, 'too busy', 5],
  ])('takes a place back once, and never asks X on an unknown record, when the answer is lost %s', async (_, lost, asked, result, count) => {
    db.counters.push({ organizationId: 'org', period: '2027-01', metric: 'xPosts', used: 5 });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.$transaction = async (run) => {
      await run(db);
      if (lost-- > 0) throw new Error('connection closed');
    };
    web.mockImplementationOnce(async () => new Response('{"detail":"Too Many Requests"}', { status: 429 }));
    expect(await failure(send('a'))).toContain(result);
    expect(web).toHaveBeenCalledTimes(asked);
    expect(used()).toBe(count);
    expect(db.sends[0].state).toBe(count === 6 ? 'SENT' : 'PREPARING');
    log.mockRestore();
  });

  it('keeps the place when the answer is lost, because the post may be live', async () => {
    web.mockImplementation(async () => new Response('', { status: 504 }));
    expect(await failure(send('a'))).toContain('may already be live');
    expect(used()).toBe(1);
  });

  it('starts again the next month, and counts each workspace by itself', async () => {
    db.counters.push({ organizationId: 'org', period: '2026-12', metric: 'xPosts', used: 100 });
    db.counters.push({ organizationId: 'another', period: '2027-01', metric: 'xPosts', used: 100 });
    await send('a');
    expect(used()).toBe(1);
  });
});
