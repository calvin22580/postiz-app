// OURS (2026-12-22): our post workflow against the real activities, with the
// clock, the database and the platform played by the test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityFailure, ApplicationFailure, RetryState, TimeoutFailure, TimeoutType } from '@temporalio/common';

const { flow, activity } = vi.hoisted(() => ({
  flow: {
    call: null as any, wait: null as any, startChild: vi.fn(), poke: () => {},
    // those waiting for a condition without a time limit
    waiting: [] as (() => void)[],
    // the current run, and how it starts over (continueAsNew)
    run: {}, Restart: class { constructor(public args: any) {} },
  },
  activity: { info: undefined as any },
}));
vi.mock('@temporalio/workflow', async () => ({
  ...await import('@temporalio/common'),
  defineSignal: vi.fn(),
  setHandler: (_: unknown, handler: () => void) => {
    flow.waiting = [];
    flow.poke = () => { handler(); flow.waiting.forEach(look => look()); };
  },
  sleep: async (ms: number | string) => { await flow.wait(typeof ms === 'number' ? ms : 20_000); },
  condition: async (met: () => boolean, ms?: number) => {
    if (ms === undefined && !met()) await new Promise<void>(resolve => flow.waiting.push(() => { if (met()) resolve(); }));
    if (ms !== undefined) await flow.wait(ms, met);
    return met();
  },
  continueAsNew: async (args: any) => { throw new flow.Restart(args); },
  startChild: flow.startChild,
  proxyActivities: (options: any) => new Proxy({}, { get: (_, name) => (...args: any[]) => flow.call(name, args, options) }),
}));
vi.mock('@temporalio/activity', async (original) => ({
  ...await original<typeof import('@temporalio/activity')>(),
  Context: { current: () => activity },
}));
vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: async () => {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {}, NotificationType: String }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service', () => ({ WebhooksService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));

import { PostActivity } from '../activities/post.activity';
import { sendStore } from '@gitroom/nestjs-libraries/ours/publishing/send.test.store';
import { missedMessage, notSentMessage, POST_WORKFLOW } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { currentSend } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { LostAnswer, PlatformBusy } from '@gitroom/nestjs-libraries/ours/publishing/send.errors';
import { oursPostWorkflowV1 } from './post.workflow.v1';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = +new Date('2026-12-22T09:00:00Z');

let db: ReturnType<typeof sendStore>;
let root: any;
const comments = () => db.posts.slice(1);
const notices: { at: number; subject: string; message: string; type: string }[] = [];
const sent: { at: number; what: string }[] = [];
// what the platform does with the next requests; empty: it takes them
let answers: ((step: string) => unknown)[] = [];
// something that happens at a moment, whatever the workflow is doing
let events: { at: number; run: () => void }[] = [];
// activities that fail before they do anything
let broken: Record<string, number> = {};

const at = (time: number, run: () => void) => events.push({ at: time, run });
const wire = (value: any) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

const publish = async (step: string, id: string) => {
  await currentSend()!.claim();
  const answer = answers.shift()?.(step);
  if (answer !== 'lost') sent.push({ at: Date.now(), what: step });
  currentSend()!.landed = true;
  return [{ id, postId: step + '-' + sent.length, releaseURL: 'https://platform.example/' + sent.length, status: 'success' }];
};
const provider = {
  identifier: 'example', editor: 'normal', sending: { publishes: () => true },
  post: (_id: string, _token: string, [post]: any[]) => publish('post', post.id),
  comment: (_id: string, _post: string, _last: string, _token: string, [post]: any[]) => publish('comment', post.id),
};

// One that takes the media first and publishes in finalizePost, a part at a
// time. Like Facebook stories, LinkedIn and X it asks for one more look before
// it publishes ("confirmed"), and takes a second look at that for a lost post.
let parts = 1;
// what the status check answers, instead of the usual
let checks: ((data: any) => unknown)[] = [];
const prepares = {
  ...provider,
  postPending: async (_id: string, _token: string, [post]: any[]) => [{ id: post.id, postId: '', releaseURL: '', status: 'pending', pendingData: { done: 0 } }],
  checkPostStatus: async (_token: string, data: any) => {
    const answer = checks.shift()?.(data);
    if (answer) return answer;
    if (data.confirmed) throw ApplicationFailure.create({ type: 'bad_body', message: 'It may be live', nonRetryable: true });
    return { status: 'ready', pendingData: { ...data, confirmed: !!data.asked } };
  },
  finalizePost: async (_token: string, { done, confirmed }: any) => {
    if (!confirmed) return { status: 'pending', pendingData: { done, asked: true } };
    const [{ postId, releaseURL }] = await publish('part ' + (done + 1), 'root');
    return done + 1 < parts ? { status: 'pending', pendingData: { done: done + 1 } } : { status: 'completed', postId, releaseURL };
  },
};
let platform: any;
let activities: PostActivity;

const run = async (args: Partial<Parameters<typeof oursPostWorkflowV1>[0]> = {}) => {
  activity.info = {
    workflowExecution: { workflowId: args.dueAt ? 'post_root_' + Date.now() : 'post_root', runId: 'run' }, workflowType: POST_WORKFLOW,
  };
  let input = { taskQueue: 'example', postId: 'root', organizationId: 'org', ...args };
  for (;;) {
    flow.run = {};
    try {
      return await oursPostWorkflowV1(input);
    } catch (err) {
      if (!(err instanceof flow.Restart)) throw err;
      input = err.args;
    }
  }
};
const next = () => flow.startChild.mock.calls.at(-1)?.[1].args[0];
const busy = () => { throw new PlatformBusy('example'); };
const lost = () => { throw new LostAnswer('example'); };
const signedOut = () => { throw ApplicationFailure.create({ type: 'refresh_token', message: 'Expired', nonRetryable: true }); };
const refuse = () => { throw ApplicationFailure.create({ type: 'bad_body', message: 'Too long', nonRetryable: true }); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  flow.startChild.mockReset();
  notices.length = sent.length = 0;
  answers = [];
  events = [];
  broken = {};
  platform = provider;
  parts = 1;
  checks = [];
  const post = {
    id: 'root', organizationId: 'org', integrationId: 'channel', group: 'g', parentPostId: null as string | null, deletedAt: null as Date | null,
    state: 'QUEUE', content: '<p>Fresh loaves & cakes</p>', settings: '{}', image: '[]', delay: 0, error: null as unknown,
    publishDate: new Date(NOW + 10 * MINUTE), updatedAt: new Date(NOW), intervalInDays: null as number | null,
    integration: { id: 'channel', organizationId: 'org', name: 'Bakery', providerIdentifier: 'example', internalId: 'page', token: 't' },
  };
  root = post;
  db = sendStore([post]);

  const posts = {
    getPostById: async () => ({ ...root }),
    getPostsRecursively: async () => (root.deletedAt ? [] : db.posts.map(row => ({ ...row }))),
    getPostState: async (id: string) => ({ ...db.posts.find(row => row.id === id), integration: root.integration }),
    changeState: async (id: string, state: string, error: unknown) => { Object.assign(db.posts.find(row => row.id === id)!, { state, error }); },
    updatePost: async (id: string, releaseId: string, releaseURL: string) => {
      Object.assign(db.posts.find(row => row.id === id)!, { state: 'PUBLISHED', releaseId, releaseURL });
    },
    updateTags: async (_org: string, list: any[]) => list,
    updateMedia: async (): Promise<any[]> => [],
  };
  activities = new PostActivity(
    posts as any,
    { inAppNotification: async (_org: string, subject: string, message: string, _email: boolean, _digest: boolean, type: string) => {
      notices.push({ at: Date.now(), subject, message, type });
    } } as any,
    { getSocialIntegration: () => platform } as any,
    { decryptTokens: async (integration: any) => integration } as any,
    null!, { getWebhooks: async (): Promise<any[]> => [] } as any, null!, null!
  );
  Object.assign(activities, { publishDb: db, refreshTokenWithCause: async () => false, internalPlugs: async (): Promise<any[]> => [], globalPlugs: async (): Promise<any[]> => [] });

  flow.wait = async (ms: number, met: () => boolean = () => false) => {
    const { run: mine } = flow;
    const end = Date.now() + Math.max(0, ms);
    for (;;) {
      await new Promise(setImmediate);
      // what a run that started over left behind
      if (mine !== flow.run) return new Promise(() => {});
      events.sort((a, b) => a.at - b.at);
      if (met() || !events.length || events[0].at > end) break;
      const event = events.shift()!;
      vi.setSystemTime(Math.max(Date.now(), event.at));
      event.run();
    }
    if (!met()) vi.setSystemTime(end);
  };
  flow.call = async (name: string, args: any[], options: any) => {
    const giveUp = Date.now() + (options.scheduleToCloseTimeout === '1 day' ? DAY : 2 * HOUR);
    for (;;) {
      try {
        if (broken[name]-- > 0) throw new Error('database unavailable');
        return wire(await (activities as any)[name](...args.map(wire)));
      } catch (err: any) {
        const failure = err instanceof TimeoutFailure || err instanceof ApplicationFailure ? err : ApplicationFailure.fromError(err);
        // the scheduler's own retries
        if (options.scheduleToCloseTimeout && !(failure as ApplicationFailure).nonRetryable && Date.now() < giveUp) {
          await flow.wait(10 * MINUTE);
          continue;
        }
        throw new ActivityFailure('failed', name, '1', RetryState.MAXIMUM_ATTEMPTS_REACHED, 'worker', failure);
      }
    }
  };
});
afterEach(() => vi.useRealTimers());

it('sends a post once, at its time, and tells the owner', async () => {
  await run();
  expect(sent).toEqual([{ at: NOW + 10 * MINUTE, what: 'post' }]);
  expect(root).toMatchObject({ state: 'PUBLISHED', releaseId: 'post-1' });
  expect(notices).toMatchObject([{ type: 'success', subject: 'Your post has been published on Example' }]);
  expect(flow.startChild).not.toHaveBeenCalled();
});

describe('a post the owner changed while its run waited', () => {
  it('goes out at an earlier time once the run is told', async () => {
    at(NOW + MINUTE, () => { root.publishDate = new Date(NOW + 3 * MINUTE); flow.poke(); });
    await run();
    expect(sent).toEqual([{ at: NOW + 3 * MINUTE, what: 'post' }]);
  });

  it('goes out at the later time even when the run was never told', async () => {
    at(NOW + MINUTE, () => { root.publishDate = new Date(NOW + 5 * HOUR); });
    await run();
    expect(sent).toEqual([{ at: NOW + 5 * HOUR, what: 'post' }]);
  });

  it.each([['draft', { state: 'DRAFT' }], ['deleted', { deletedAt: new Date(NOW) }]])('is not sent when it is %s', async (_, change) => {
    at(NOW + MINUTE, () => Object.assign(root, change));
    await run();
    expect(sent).toEqual([]);
    expect(notices).toEqual([]);
  });

  it('is sent as it is now after a wait for a busy platform', async () => {
    answers = [busy];
    at(NOW + 10 * MINUTE + 1, () => { root.publishDate = new Date(NOW + 2 * HOUR); });
    await run();
    expect(sent).toEqual([{ at: NOW + 2 * HOUR, what: 'post' }]);
  });
});

describe('a busy platform', () => {
  it('is asked again until it takes the post, without a word to the owner', async () => {
    answers = [busy, busy, busy];
    await run();
    expect(sent).toEqual([{ at: NOW + (10 + 1 + 5 + 10) * MINUTE, what: 'post' }]);
    expect(notices.map(({ type }) => type)).toEqual(['success']);
  });

  it('is given up on after an hour and a half, and the owner is told what to do', async () => {
    answers = Array(7).fill(busy);
    await run();
    expect(sent).toEqual([]);
    expect(root.state).toBe('ERROR');
    expect(notices).toMatchObject([{ type: 'fail', at: NOW + 101 * MINUTE, subject: 'Your post didn’t go out on Example (Bakery)' }]);
    expect(notices[0].message).toContain('Post it again a little later. The post: “Fresh loaves cakes”');
  });
});

it('never repeats a post whose answer was lost: the owner is asked to look first', async () => {
  answers = [lost];
  await run();
  expect(root.state).toBe('ERROR');
  expect(notices).toMatchObject([{ type: 'fail', subject: 'Check your post on Example (Bakery)', message: expect.stringContaining('may already be live') }]);
  expect(Date.now()).toBe(NOW + 10 * MINUTE);
});

it('gives the platform’s own reason for a refusal', async () => {
  answers = [refuse];
  await run();
  expect(notices).toMatchObject([{ type: 'fail', message: 'Too long. The post: “Fresh loaves cakes”' }]);
});

describe('our own trouble', () => {
  it('a worker that stops after asking the platform never leads to a second post', async () => {
    const { post } = provider;
    provider.post = async (...args) => { await post(...args); return new Promise(() => {}); };
    const { call } = flow;
    flow.call = async (name: string, args: any[], options: any) => {
      if (name !== 'postSocialPending' || sent.length) return call(name, args, options);
      void call(name, args, options);
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      throw new ActivityFailure('failed', name, '1', RetryState.TIMEOUT, 'worker', new TimeoutFailure('stopped', undefined, TimeoutType.HEARTBEAT));
    };
    try {
      await run();
    } finally {
      provider.post = post;
    }
    expect(sent).toHaveLength(1);
    expect(root.state).toBe('ERROR');
    expect(notices[0].message).toContain('may already be live');
  });

  it('a worker that stops after it stored the post as published still leads to the rest', async () => {
    const { call } = flow;
    let stops = 1;
    flow.call = async (name: string, args: any[], options: any) => {
      if (name !== 'postSocialPending' || !stops--) return call(name, args, options);
      // as the guard of approved Facebook posts does (facebook.publish.ts)
      Object.assign(root, { state: 'PUBLISHED', releaseId: 'live', releaseURL: 'https://platform.example/live' });
      throw new ActivityFailure('failed', name, '1', RetryState.TIMEOUT, 'worker', new TimeoutFailure('stopped', undefined, TimeoutType.HEARTBEAT));
    };
    const webhooks = vi.fn();
    const plugs = vi.fn().mockResolvedValue([]);
    Object.assign(activities, { sendWebhooks: webhooks, globalPlugs: plugs });
    await run();
    expect(sent).toEqual([]);
    expect(webhooks).toHaveBeenCalledExactlyOnceWith('live', 'org', 'channel');
    expect(plugs).toHaveBeenCalledTimes(1);
    expect(root).toMatchObject({ state: 'PUBLISHED', releaseId: 'live' });
    expect(notices).toMatchObject([{ type: 'success', message: expect.stringContaining('https://platform.example/live') }]);
  });

  it('a worker that stops before that sends the post once', async () => {
    const { call } = flow;
    let stops = 2;
    flow.call = async (name: string, args: any[], options: any) => {
      if (name === 'postSocialPending' && stops-- > 0) {
        throw new ActivityFailure('failed', name, '1', RetryState.TIMEOUT, 'worker', new TimeoutFailure('stopped', undefined, TimeoutType.HEARTBEAT));
      }
      return call(name, args, options);
    };
    await run();
    expect(sent).toHaveLength(1);
    expect(root.state).toBe('PUBLISHED');
  });

  it('a database that is away for an hour delays the record, not the truth', async () => {
    broken = { updatePost: 6 };
    await run();
    expect(sent).toHaveLength(1);
    expect(root.state).toBe('PUBLISHED');
    expect(notices.map(({ type }) => type)).toEqual(['success']);
  });

  it('something of ours that stays down is not blamed on the platform', async () => {
    broken = { postSocialPending: 99 };
    await run();
    expect(root).toMatchObject({ state: 'ERROR', error: notSentMessage });
    expect(notices[0].message).toContain('Something went wrong on our side');
  });

  it('holds back a post that is more than two hours late', async () => {
    broken = { getPostsList: 15 };
    await run();
    expect(sent).toEqual([]);
    expect(root).toMatchObject({ state: 'ERROR', error: missedMessage });
    expect(notices).toMatchObject([{ type: 'fail', subject: 'Your post didn’t go out' }]);
  });
});

// The outage took both the run and the hourly search. They wake together.
describe('a late post that changes while its owner is told', () => {
  const during = (change: () => object) => {
    broken = { getPostsList: 15 };
    const { findFirst } = db.oursPostSend;
    // the last thing read before the notice
    db.oursPostSend.findFirst = async (query: any) => {
      db.oursPostSend.findFirst = findFirst;
      Object.assign(root, change(), { updatedAt: new Date() });
      return findFirst(query);
    };
  };

  it('is never sent once the hourly search held it back', async () => {
    during(() => ({ state: 'ERROR', error: missedMessage }));
    await run();
    expect(sent).toEqual([]);
    expect(root).toMatchObject({ state: 'ERROR', error: missedMessage });
    expect(notices).toMatchObject([{ subject: 'Your post didn’t go out' }]);
  });

  it('goes out at the time the owner chose', async () => {
    let chosen = 0;
    during(() => {
      chosen = Date.now() + 5 * HOUR;
      return { publishDate: new Date(chosen) };
    });
    await run();
    expect(sent).toEqual([{ at: chosen, what: 'post' }]);
    expect(root.state).toBe('PUBLISHED');
  });
});

describe('the hourly search', () => {
  it('leaves a repeating post alone while its old series is sending it', async () => {
    const signalWithStart = vi.fn();
    const terminate = vi.fn().mockResolvedValue(undefined);
    const workflow = { signalWithStart, getHandle: () => ({ terminate }), list: () => [{ workflowId: 'post_root_old' }] };
    root.intervalInDays = 7;
    Object.assign((activities as any)._postService, { searchForMissingThreeHoursPosts: async () => [root] });
    Object.assign(activities, { _temporalService: { client: { getRawClient: () => ({ workflow }) } } });
    db.post.findMany = async () => [];
    db.sends.push({ workflowId: 'post_root_old', rootId: 'root', postId: 'root', organizationId: 'org', state: 'PROCESSING', updatedAt: new Date(NOW + 1) });
    activity.info = { attempt: 1 };
    await activities.searchForMissingThreeHoursPosts();
    expect(terminate).not.toHaveBeenCalled();
    expect(signalWithStart).not.toHaveBeenCalled();
    // just sent, and not marked yet
    db.sends[0].state = 'SENT';
    await activities.searchForMissingThreeHoursPosts();
    expect(terminate).not.toHaveBeenCalled();
    root.updatedAt = new Date(Date.now() + 1000); // saved again
    await activities.searchForMissingThreeHoursPosts();
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(signalWithStart).toHaveBeenCalledTimes(1);
  });
});

describe('a platform that takes the media first', () => {
  beforeEach(() => { platform = prepares; });

  it('publishes each part once', async () => {
    parts = 3;
    await run();
    expect(sent.map(({ what }) => what)).toEqual(['part 1', 'part 2', 'part 3']);
    expect(root).toMatchObject({ state: 'PUBLISHED', releaseId: 'part 3-3' });
    expect(notices.map(({ type }) => type)).toEqual(['success']);
  });

  it('is asked again when it is busy, without a warning that the post may be live', async () => {
    answers = [busy, busy];
    await run();
    expect(sent.map(({ what }) => what)).toEqual(['part 1']);
    expect(notices.map(({ type }) => type)).toEqual(['success']);
  });

  it('is believed when it knows the post is out after its answer was lost', async () => {
    answers = [lost];
    checks = [() => undefined, () => undefined, () => ({ status: 'pending' }), () => ({ status: 'completed', postId: 'live', releaseURL: 'url' })];
    await run();
    expect(root).toMatchObject({ state: 'PUBLISHED', releaseId: 'live' });
    expect(notices.map(({ type }) => type)).toEqual(['success']);
  });

  it('is never asked twice when it doesn’t know', async () => {
    answers = [lost];
    await run();
    expect(sent).toEqual([]);
    expect(answers).toEqual([]);
    expect(notices).toMatchObject([{ subject: 'Check your post on Example (Bakery)' }]);
  });

  it('that refuses a later part leaves the owner knowing the first one is live', async () => {
    parts = 2;
    answers = [() => undefined, refuse];
    await run();
    expect(sent).toHaveLength(1);
    expect(notices).toMatchObject([{
      subject: 'Check your post on Example (Bakery)', message: expect.stringContaining('Some of this is already live on Example, but the rest couldn’t be sent: Too long.'),
    }]);
  });

  it('that is busy for too long halfway says so, and never that the post wasn’t sent', async () => {
    parts = 2;
    answers = [() => undefined, ...Array(20).fill(busy)];
    await run();
    expect(sent).toHaveLength(1);
    expect(notices).toMatchObject([{
      subject: 'Check your post on Example (Bakery)', message: expect.stringContaining('Some of this is already live on Example'),
    }]);
  });

  it('that signs the channel out halfway says so too', async () => {
    parts = 2;
    answers = [() => undefined, signedOut];
    await run();
    expect(root).toMatchObject({ state: 'ERROR', error: 'Could not confirm the post status' });
    expect(notices).toMatchObject([{
      subject: 'Check your post on Example (Bakery)', message: expect.stringContaining('the rest couldn’t be sent: the channel needs to be reconnected.'),
    }]);
  });

  it('that no longer accepts the sign-in asks for a new one, not for a look at the channel', async () => {
    answers = [signedOut];
    await run();
    expect(notices).toMatchObject([{ subject: 'Your post didn’t go out on Example (Bakery)', message: expect.stringContaining('needs to be reconnected') }]);
  });

  it('is asked again when a new sign-in could not be asked for', async () => {
    answers = [signedOut];
    const { call } = flow;
    let down = 1;
    flow.call = async (name: string, args: any[], options: any) => {
      if (name !== 'refreshTokenWithCause') return call(name, args, options);
      if (down-- > 0) throw new ActivityFailure('failed', name, '1', RetryState.MAXIMUM_ATTEMPTS_REACHED, 'worker', undefined);
      return { accessToken: 'new' };
    };
    await run();
    expect(sent).toHaveLength(1);
    expect(notices.map(({ type }) => type)).toEqual(['success']);
  });

  it.each([['before', false], ['after', true]])('gets a post once when the worker stops %s it was asked', async (_, asked) => {
    const { call } = flow;
    let stops = 1;
    flow.call = async (name: string, args: any[], options: any) => {
      // the second call publishes, the first one asks for one more look
      if (name !== 'finalizePost' || !args[1].confirmed || stops-- <= 0) return call(name, args, options);
      if (asked) {
        await call(name, args, options);
        db.sends[0].state = 'SENDING';
        checks = [() => ({ status: 'completed', postId: 'live', releaseURL: 'url' })];
      }
      throw new ActivityFailure('failed', name, '1', RetryState.TIMEOUT, 'worker', new TimeoutFailure('stopped', { url: 'media_publish' }, TimeoutType.HEARTBEAT));
    };
    await run();
    expect(sent).toHaveLength(1);
    expect(root.state).toBe('PUBLISHED');
    expect(notices.map(({ type }) => type)).toEqual(['success']);
  });

  it.each([null, 1])('sends what the owner saved while the media was being prepared (repeats: %s)', async (intervalInDays) => {
    root.intervalInDays = intervalInDays;
    checks = [() => { Object.assign(root, { group: 'edited', content: 'New words', updatedAt: new Date() }); }];
    await run();
    expect(sent).toHaveLength(1);
    expect(db.sends[0]).toMatchObject({ postGroup: 'edited', state: 'SENT' });
    expect(notices.map(({ type }) => type)).toEqual(['success']);
    expect(flow.startChild).toHaveBeenCalledTimes(intervalInDays ? 1 : 0);
  });

  it('is waited for when its status can’t be read for a while', async () => {
    checks = Array(6).fill(() => { throw new Error('unavailable'); });
    await run();
    expect(root.state).toBe('PUBLISHED');
    expect(sent).toHaveLength(1);
  });
});

it('tries an automatic action once, whatever went wrong', async () => {
  const processInternalPlug = vi.fn().mockRejectedValue(new Error('socket hang up'));
  const processPlug = vi.fn().mockRejectedValue(new Error('socket hang up'));
  const { call } = flow;
  flow.call = async (name: string, args: any[], options: any) => {
    if (name === 'internalPlugs') return [{ type: 'internal-plug', plugName: 'repost', delay: 0 }];
    if (name === 'globalPlugs') return [{ type: 'global', plugId: 'likes', delay: HOUR, totalRuns: 3 }];
    if (name === 'processInternalPlug' || name === 'processPlug') expect(options.retry.maximumAttempts).toBe(1);
    if (name === 'processInternalPlug') return processInternalPlug();
    if (name === 'processPlug') return processPlug();
    return call(name, args, options);
  };
  await run();
  expect(processInternalPlug).toHaveBeenCalledTimes(1);
  expect(processPlug).toHaveBeenCalledTimes(1);
  expect(root.state).toBe('PUBLISHED');
});

it('stops an automatic action’s later runs when its answer was lost, not when it was refused', async () => {
  const processPlug = vi.fn(async ({ plugId }: any) => (plugId === 'lost' ? lost() : refuse()));
  const { call } = flow;
  flow.call = async (name: string, args: any[], options: any) => {
    if (name === 'globalPlugs') return ['lost', 'refused'].map(plugId => ({ type: 'global', plugId, delay: HOUR, totalRuns: 3 }));
    if (name !== 'processPlug') return call(name, args, options);
    return processPlug(args[0]).catch((err) => { throw new ActivityFailure('failed', name, '1', RetryState.MAXIMUM_ATTEMPTS_REACHED, 'worker', err); });
  };
  await run();
  expect(processPlug.mock.calls.map(([{ plugId }]) => plugId)).toEqual(['lost', 'refused', 'refused', 'refused']);
});

it('calls the owner’s webhooks once, also when one doesn’t answer', async () => {
  const webhooks = vi.fn().mockRejectedValue(new Error('timeout'));
  const { call } = flow;
  flow.call = async (name: string, args: any[], options: any) => {
    if (name !== 'sendWebhooks') return call(name, args, options);
    expect(options.retry.maximumAttempts).toBe(1);
    return webhooks();
  };
  await run();
  expect(webhooks).toHaveBeenCalledTimes(1);
  expect(root.state).toBe('PUBLISHED');
});

// The hourly search wakes every waiting post, also one that is being sent. The
// post still reads as waiting until its failure is stored.
it.each([
  ['refused', [refuse]], ['unclear', [lost]], ['signed out', [signedOut]], ['busy for too long', Array(7).fill(busy)], ['refused and repeats', [refuse]],
])('tells the owner about a post that is %s, also when its run was woken while it was sending', async (what, first) => {
  root.intervalInDays = what.includes('repeats') ? 1 : null;
  answers = first.map((answer: () => unknown) => () => { flow.poke(); return answer(); });
  const { call } = flow;
  flow.call = async (name: string, args: any[], options: any) => {
    // several reads before it writes
    if (name === 'changeState') for (let i = 0; i < 5; i++) await new Promise(setImmediate);
    return call(name, args, options);
  };
  await run();
  expect(root.state).toBe('ERROR');
  expect(notices).toMatchObject([{ type: 'fail' }]);
  expect(flow.startChild).toHaveBeenCalledTimes(root.intervalInDays ? 1 : 0);
});

it('sends a post that was saved again while its failure was being told', async () => {
  answers = [refuse];
  const { call } = flow;
  flow.call = async (name: string, args: any[], options: any) => {
    if (name === 'inAppNotification' && !sent.length) {
      Object.assign(root, { state: 'QUEUE', group: 'edited', publishDate: new Date(Date.now() + HOUR) });
      db.sends.length = 0;
      flow.poke();
    }
    return call(name, args, options);
  };
  await run();
  expect(sent).toEqual([{ at: NOW + 10 * MINUTE + HOUR, what: 'post' }]);
  expect(root.state).toBe('PUBLISHED');
});

describe('comments', () => {
  const thread = (count: number) => {
    for (let i = 1; i <= count; i++) db.posts.push({ ...root, id: 'comment' + i, parentPostId: 'root', integration: undefined });
  };

  it('follow the post in order', async () => {
    thread(2);
    await run();
    expect(sent.map(({ what }) => what)).toEqual(['post', 'comment', 'comment']);
    expect(comments().map(({ state }) => state)).toEqual(['PUBLISHED', 'PUBLISHED']);
  });

  it('that fail leave the live post published and stop the ones after them', async () => {
    thread(3);
    root.intervalInDays = 1;
    answers = [() => undefined, () => undefined, refuse];
    await run();
    expect(sent.map(({ what }) => what)).toEqual(['post', 'comment']);
    expect(root.state).toBe('PUBLISHED');
    expect(comments().map(({ state }) => state)).toEqual(['PUBLISHED', 'ERROR', 'ERROR']);
    expect(notices.at(-1)).toMatchObject({
      type: 'fail', subject: 'A comment didn’t go out on Example (Bakery)',
      message: expect.stringContaining('Your post itself is live. Too long. The comments after it weren’t sent.'),
    });
    expect(next()).toMatchObject({ misses: 0 });
  });

  it('go on after one the owner took out at the last moment', async () => {
    thread(3);
    const removed = () => { db.posts[2].deletedAt = new Date(); return undefined as unknown; };
    const { comment } = provider;
    provider.comment = async (...args) => {
      if (args[4][0].id === 'comment2') removed();
      return comment(...args);
    };
    try {
      await run();
    } finally {
      provider.comment = comment;
    }
    expect(sent.map(({ what }) => what)).toEqual(['post', 'comment', 'comment']);
    expect(notices.map(({ type }) => type)).toEqual(['success']);
  });

  it('whose answer was lost are never sent twice', async () => {
    thread(1);
    answers = [() => undefined, lost];
    await run();
    expect(sent).toHaveLength(1);
    expect(root.state).toBe('PUBLISHED');
    expect(notices.at(-1)!.message).toContain('We couldn’t confirm a comment under it');
  });
});

describe('a repeating post', () => {
  const due = NOW + 10 * MINUTE;
  beforeEach(() => { root.intervalInDays = 1; });

  it('starts the next one on its own date, however long this one took', async () => {
    answers = [busy, busy];
    await run();
    expect(next()).toMatchObject({ dueAt: due + DAY, misses: 0 });
    expect(Date.now()).toBe(due + DAY);
  });

  it('carries on after a failure and says so', async () => {
    answers = [refuse];
    await run();
    expect(notices[0].message).toContain('the next one still goes out as planned');
    expect(next()).toMatchObject({ dueAt: due + DAY, misses: 1 });
    await run(next());
    expect(sent).toEqual([{ at: due + DAY, what: 'post' }]);
    expect(root.state).toBe('PUBLISHED');
    expect(next()).toMatchObject({ dueAt: due + 2 * DAY, misses: 0 });
  });

  it('stops after five failures in a row and says so', async () => {
    root.state = 'ERROR';
    vi.setSystemTime(due);
    answers = [refuse];
    await run({ dueAt: due, misses: 4 });
    expect(notices[0].message).toContain('failed 5 times in a row, so we’ve stopped repeating it');
    expect(flow.startChild).not.toHaveBeenCalled();
  });

  it('sends nothing once the repeat is turned off, or once the owner saved it again', async () => {
    vi.setSystemTime(due + DAY);
    Object.assign(root, { state: 'PUBLISHED', intervalInDays: null });
    await run({ dueAt: due + DAY });
    Object.assign(root, { state: 'QUEUE', intervalInDays: 1 });
    await run({ dueAt: due + DAY });
    expect(sent).toEqual([]);
    expect(notices).toEqual([]);
    expect(flow.startChild).not.toHaveBeenCalled();
  });

  it('skips one that is more than two hours late, and keeps to its dates', async () => {
    root.state = 'PUBLISHED';
    vi.setSystemTime(due + DAY + 5 * HOUR);
    await run({ dueAt: due + DAY, misses: 2 });
    expect(sent).toEqual([]);
    expect(notices).toMatchObject([{ type: 'info', subject: 'A repeating post was skipped on Example (Bakery)' }]);
    expect(root.state).toBe('PUBLISHED');
    expect(next()).toMatchObject({ dueAt: due + 2 * DAY, misses: 2 });
  });

  it('does the same for its first one', async () => {
    broken = { getPostsList: 15 };
    await run();
    expect(notices[0]).toMatchObject({ subject: 'A repeating post was skipped on Example (Bakery)' });
    expect(sent).toEqual([{ at: due + DAY, what: 'post' }]);
  });

  // The save couldn't end this run, because the scheduler couldn't be reached.
  it.each([['published', []], ['failed', [refuse]]])('starts over when it is saved again after it was %s', async (_, first) => {
    answers = [...first];
    const saved = due + 3 * HOUR;
    at(saved, () => {
      Object.assign(root, { state: 'QUEUE', group: 'edited', publishDate: new Date(due + 5 * HOUR), intervalInDays: 2 });
      db.sends.length = 0;
      flow.poke();
    });
    await run();
    expect(sent.map(({ at: time }) => time)).toEqual([...(first.length ? [] : [due]), due + 5 * HOUR]);
    expect(flow.startChild).toHaveBeenCalledTimes(1);
    expect(next()).toMatchObject({ dueAt: due + 5 * HOUR + 2 * DAY, misses: 0 });
  });

  it('carries on when it is woken for nothing', async () => {
    at(due + 3 * HOUR, () => flow.poke());
    await run();
    expect(sent).toHaveLength(1);
    expect(next()).toMatchObject({ dueAt: due + DAY });
  });

  describe('that was saved again long after its first date', () => {
    beforeEach(() => { root.publishDate = new Date(due - 30 * DAY); });

    it('goes out on its next date', async () => {
      await run();
      expect(sent).toEqual([{ at: due, what: 'post' }]);
      expect(notices.map(({ type }) => type)).toEqual(['success']);
      expect(next()).toMatchObject({ dueAt: due + DAY });
    });

    it('stays with that date while the platform is busy', async () => {
      answers = [busy];
      await run();
      expect(sent).toEqual([{ at: due + MINUTE, what: 'post' }]);
      expect(next()).toMatchObject({ dueAt: due + DAY });
    });

    it('is reported at once when its answer was lost', async () => {
      answers = [lost];
      await run();
      expect(notices).toMatchObject([{ at: due, subject: 'Check your post on Example (Bakery)' }]);
      expect(next()).toMatchObject({ dueAt: due + DAY, misses: 1 });
    });

    it('goes out on the new date when the owner moves it at the last moment', async () => {
      answers = [busy];
      at(due + 1, () => { root.publishDate = new Date(due + 3 * DAY); });
      await run();
      expect(sent).toEqual([{ at: due + 3 * DAY, what: 'post' }]);
    });
  });
});

it('sends nothing on a channel that is off or signed out, and says which', async () => {
  root.integration.disabled = true;
  await run();
  expect(root).toMatchObject({ state: 'ERROR', error: 'Channel disabled' });
  Object.assign(root, { state: 'QUEUE' });
  Object.assign(root.integration, { disabled: false, refreshNeeded: true });
  await run();
  expect(root.error).toBe('Refresh channel needed');
  expect(sent).toEqual([]);
  expect(notices.map(({ message }) => message)).toEqual([
    expect.stringContaining('switched off'), expect.stringContaining('needs to be reconnected'),
  ]);
});

// OURS (2026-12-27): the owner paused their posts (paused.run.ts).
describe('while posts are paused', () => {
  const due = NOW + 10 * MINUTE;
  const pause = (startedAt = NOW, channelId: string | null = null, change: object = {}) =>
    db.pauses.push({ id: 'pause-' + db.pauses.length, organizationId: 'org', channelId, startedAt: new Date(startedAt), endedAt: null, toldAt: null, ...change });
  const start = () => db.pauses.forEach(row => { row.endedAt ??= new Date(); });
  // the hourly search, on the hour, and the runs it starts
  const search = async () => {
    const started: string[] = [];
    Object.assign(activities, {
      _temporalService: { client: { getRawClient: () => ({ workflow: {
        signalWithStart: async (_type: string, { workflowId }: any) => { started.push(workflowId); },
        list: async function* () {}, getHandle: () => ({ terminate: async () => {} }),
      } }) } },
    });
    (activities as any)._postService.searchForMissingThreeHoursPosts = async () => (root.state === 'QUEUE' ? [{ ...root }] : []);
    db.post.findMany = (find => async (query: any) => (query.where.publishDate ? [] : find(query)))(db.post.findMany);
    activity.info = { ...activity.info, attempt: 1 };
    await activities.searchForMissingThreeHoursPosts();
    return started;
  };

  it.each([['every channel', null], ['its channel', 'channel']])('keeps a post in the queue when %s is paused, and tells the owner once', async (_, channelId) => {
    pause(NOW, channelId);
    await run();
    await run();
    expect(sent).toEqual([]);
    expect(root).toMatchObject({ state: 'QUEUE', error: null, publishDate: new Date(due) });
    expect(notices).toEqual([{ at: due, type: 'info', subject: 'A post is waiting because your posts are paused', message: expect.stringContaining('The post: “Fresh loaves cakes”') }]);
  });

  it('sends as usual when another channel or another business is paused, or the pause ended before', async () => {
    pause(NOW, 'other');
    pause(NOW, null, { organizationId: 'other' });
    pause(NOW, null, { endedAt: new Date(NOW + MINUTE) });
    await run();
    expect(sent).toEqual([{ at: due, what: 'post' }]);
  });

  it.each([[1], [90], [5 * 60], [3 * 24 * 60]])('never sends it by itself once the owner starts again %i minutes later', async (minutes) => {
    pause();
    await run();
    vi.setSystemTime(due + minutes * MINUTE);
    start();
    expect(await search()).toEqual([]);
    await run();
    expect(sent).toEqual([]);
    expect(root.state).toBe('QUEUE');
  });

  it('sends it at the new time the owner gives it, or straight away with Post now', async () => {
    pause();
    await run();
    vi.setSystemTime(due + HOUR + 20_000);
    start();
    Object.assign(root, { publishDate: new Date(due + 5 * HOUR), updatedAt: new Date() });
    await run();
    // Post now saves the start of this minute, which is before the pause ended
    db.sends.length = 0;
    vi.setSystemTime(due + 6 * HOUR + 50_000);
    pause(due + 5.5 * HOUR);
    start();
    vi.setSystemTime(due + 6 * HOUR + 55_000);
    Object.assign(root, { state: 'QUEUE', publishDate: new Date(due + 6 * HOUR), updatedAt: new Date() });
    await run();
    expect(sent.map(({ at: time }) => time)).toEqual([due + 5 * HOUR, due + 6 * HOUR + 55_000]);
  });

  it('holds a post whose media was still being prepared, also when the pause was over in seconds', async () => {
    platform = prepares;
    const { checkPostStatus } = prepares;
    vi.spyOn(prepares, 'checkPostStatus').mockImplementationOnce(async (...args: Parameters<typeof checkPostStatus>) => {
      pause(Date.now());
      vi.setSystemTime(Date.now() + 5000);
      start();
      vi.setSystemTime(Date.now() + 5000);
      return checkPostStatus(...args);
    });
    await run();
    expect(sent).toEqual([]);
    expect(root.state).toBe('QUEUE');
  });

  it('lets the hourly search start the run of a post that isn’t due yet', async () => {
    pause();
    expect(await search()).toEqual(['post_root']);
    vi.setSystemTime(due + MINUTE);
    expect(await search()).toEqual([]);
    // the platform took it, and its run was lost before it could say so
    db.sends.push({ workflowId: 'post_root', postId: 'root', rootId: 'root', organizationId: 'org', state: 'SENT', releaseId: '1', releaseURL: '', runId: 'old' });
    expect(await search()).toEqual(['post_root']);
  });

  it('is seen at the last moment, before the platform is asked', async () => {
    const { post } = provider;
    provider.post = async (...args) => { if (!db.pauses.length) pause(due); return post(...args); };
    try {
      await run();
    } finally {
      provider.post = post;
    }
    expect(sent).toEqual([]);
    expect(root).toMatchObject({ state: 'QUEUE', error: null });
    expect(db.sends[0].state).toBe('PREPARING');
  });

  it('holds a post the platform was too busy for, and one of a platform that takes the media first', async () => {
    answers = [busy];
    at(due + 1, () => pause(due + 1));
    await run();
    expect(sent).toEqual([]);
    expect(root.state).toBe('QUEUE');
    db.pauses.length = db.sends.length = 0;
    platform = prepares;
    checks = [() => { pause(due); return undefined; }];
    await run();
    expect(sent).toEqual([]);
    expect(root).toMatchObject({ state: 'QUEUE', error: null });
  });

  it('finishes a post that is already partly live', async () => {
    platform = prepares;
    parts = 2;
    checks = [undefined!, undefined!, () => { pause(Date.now()); return undefined; }].map(check => check ?? (() => undefined));
    await run();
    expect(sent.map(({ what }) => what)).toEqual(['part 1', 'part 2']);
    expect(root.state).toBe('PUBLISHED');
  });

  it('leaves out a delayed comment and says so, and lets the others follow their post', async () => {
    const add = (id: string, delay: number) => db.posts.push({ ...root, id, parentPostId: 'root', delay });
    add('one', 0);
    add('two', 30);
    at(due + MINUTE, () => pause(due + MINUTE));
    await run();
    expect(sent.map(({ what }) => what)).toEqual(['post', 'comment']);
    expect(root.state).toBe('PUBLISHED');
    expect(comments().map(({ state }) => state)).toEqual(['PUBLISHED', 'ERROR']);
    expect(notices.at(-1)!.message).toContain('were paused before this comment was due');
  });

  it('leaves out automatic reposts and comments', async () => {
    const service = { processPlugs: vi.fn(), processInternalPlug: vi.fn() };
    Object.assign(activities, { _integrationService: service });
    Object.assign(db, { plugs: { findUnique: async () => ({ organizationId: 'org', integrationId: 'channel' }) } });
    pause(NOW, 'channel');
    const plug = { plugId: 'plug', postId: 'live', delay: 1, totalRuns: 3, currentRun: 1 };
    const repost = { post: 'live', originalIntegration: 'other', integration: 'channel', plugName: 'p', orgId: 'org', delay: 0, information: {} };
    expect(await activities.processPlug(plug)).toBe(false);
    await activities.processInternalPlug(repost);
    expect(service.processPlugs).not.toHaveBeenCalled();
    expect(service.processInternalPlug).not.toHaveBeenCalled();
  });

  describe('a repeating post', () => {
    beforeEach(() => { root.intervalInDays = 1; });

    it('skips the dates of the pause and carries on with the next one', async () => {
      pause();
      await run();
      expect(root.state).toBe('QUEUE');
      // the search finds it, and its run waits for the next date
      for (const hours of [1, 2, 3]) {
        vi.setSystemTime(due + hours * HOUR);
        expect(await search()).toEqual(['post_root']);
        await run();
      }
      // the last of these waited for a date that is paused too
      expect(Date.now()).toBe(due + DAY);
      expect(sent).toEqual([]);
      at(due + DAY + 5 * HOUR, start);
      vi.setSystemTime(due + DAY + 3 * HOUR);
      await run();
      expect(sent).toEqual([{ at: due + 2 * DAY, what: 'post' }]);
      expect(notices.map(({ type }) => type)).toEqual(['success']);
    });

    // the run a paused one starts for the next date
    const nextRun = vi.fn();
    beforeEach(() => {
      nextRun.mockReset();
      Object.assign(activities, { _temporalService: { client: { getRawClient: () => ({ workflow: { start: nextRun } }) } } });
    });

    it.each([['PUBLISHED'], ['ERROR']])('does so when an earlier date was %s, and stays that way', async (state) => {
      Object.assign(root, { state });
      vi.setSystemTime(due + DAY);
      pause(due + HOUR);
      await run({ dueAt: due + DAY });
      expect(sent).toEqual([]);
      expect(root.state).toBe(state);
      expect(flow.startChild).not.toHaveBeenCalled();
      expect(nextRun).toHaveBeenCalledExactlyOnceWith(POST_WORKFLOW, expect.objectContaining({
        workflowId: `post_root_${due + 2 * DAY}`, startDelay: DAY, args: [{ taskQueue: 'example', postId: 'root', organizationId: 'org', dueAt: due + 2 * DAY }],
      }));
      start();
      vi.setSystemTime(due + 2 * DAY);
      await run(nextRun.mock.calls[0][1].args[0]);
      expect(sent).toEqual([{ at: due + 2 * DAY, what: 'post' }]);
    });

    it('does so when the pause began as it was about to be sent', async () => {
      Object.assign(root, { state: 'PUBLISHED' });
      vi.setSystemTime(due + DAY);
      const { post } = provider;
      vi.spyOn(provider, 'post').mockImplementationOnce(async (...args: Parameters<typeof post>) => { pause(Date.now()); return post(...args); });
      await run({ dueAt: due + DAY });
      expect(sent).toEqual([]);
      expect(root.state).toBe('PUBLISHED');
      expect(nextRun).toHaveBeenCalledTimes(1);
    });

    it('is not sent again when its repeat is turned off after a pause', async () => {
      Object.assign(root, { state: 'PUBLISHED' });
      vi.setSystemTime(due + DAY);
      pause(due + HOUR);
      await run({ dueAt: due + DAY });
      start();
      // "Just update the post details" keeps its state and first date
      Object.assign(root, { intervalInDays: null, updatedAt: new Date() });
      expect(await search()).toEqual([]);
      vi.setSystemTime(due + 2 * DAY);
      await run(nextRun.mock.calls[0][1].args[0]);
      expect(sent).toEqual([]);
      expect(root.state).toBe('PUBLISHED');
    });
  });
});
