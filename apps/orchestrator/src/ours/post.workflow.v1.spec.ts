// OURS (2026-12-22): our post workflow against the real activities, with the
// clock, the database and the platform played by the test. Every version that
// can still be running goes through the same tests.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityFailure, ApplicationFailure, RetryState, TimeoutFailure, TimeoutType } from '@temporalio/common';

const { flow, activity } = vi.hoisted(() => ({
  flow: {
    call: null as any, wait: null as any, startChild: vi.fn(), start: vi.fn(), poke: () => {},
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

import { WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import { PostActivity } from '../activities/post.activity';
import { sendStore } from '@gitroom/nestjs-libraries/ours/publishing/send.test.store';
import { missedMessage, notSentMessage, POST_WORKFLOW } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { currentSend } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { LostAnswer, PlatformBusy } from '@gitroom/nestjs-libraries/ours/publishing/send.errors';
import { oursPostWorkflowV1 } from './post.workflow.v1';
import { oursPostWorkflowV2 } from './post.workflow.v2';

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
let workflow: typeof oursPostWorkflowV1 | typeof oursPostWorkflowV2;

// A repeat asks for its post as V2 does. V1 hands a new date over, which is
// tested on its own below, and only finishes one it had begun itself.
const run = async (args: Partial<Parameters<typeof oursPostWorkflowV1>[0]> = {}) => {
  activity.info = {
    workflowExecution: { workflowId: args.dueAt ? 'post_root_' + Date.now() : 'post_root', runId: 'run' }, workflowType: args.dueAt ? POST_WORKFLOW : workflow.name,
  };
  let input = { taskQueue: 'example', postId: 'root', organizationId: 'org', ...args };
  for (;;) {
    flow.run = {};
    try {
      return await workflow(input);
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
  flow.start.mockReset();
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
    null!, { getWebhooks: async (): Promise<any[]> => [] } as any,
    { client: { getRawClient: () => ({ workflow: { start: flow.start } }) } } as any, null!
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
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe.each([oursPostWorkflowV1, oursPostWorkflowV2])('%o', (version) => {
  beforeEach(() => { workflow = version; });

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
    vi.stubEnv('FRONTEND_URL', ''); // a developer's own .env would add the link
    answers = [refuse];
    await run();
    expect(notices).toMatchObject([{ type: 'fail', message: 'Too long. The post: “Fresh loaves cakes” It didn’t go out on Example (Bakery).' }]);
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
});

it('never asks the owner to post again when only a comment was refused', async () => {
  workflow = oursPostWorkflowV2;
  db.posts.push({ ...root, id: 'comment', parentPostId: 'root', content: 'Order by six' });
  answers = [() => undefined, signedOut];
  await run();
  expect(root.state).toBe('PUBLISHED');
  const { message } = notices.find(({ type }) => type === 'fail')!;
  expect(message).toContain('Your post itself is live. The channel needs to be reconnected.');
  expect(message).not.toContain('post again');
});

// The clocks in the United Kingdom go forward on 28/03/2027 and back on 31/10/2027.
describe('a repeating post and the clocks', () => {
  const at9 = (day: string, offset = 'Z') => +new Date(`${day}T09:00:00${offset}`);
  const SUMMER = '+01:00';
  // one run after another, as each starts the next
  const series = async (runs: number) => {
    let args: any = {};
    for (let i = 0; i < runs; i++) {
      await run(args);
      args = next();
    }
    return sent.map(({ at: time }) => time);
  };
  const begin = (first: number, intervalInDays: number) => {
    vi.setSystemTime(first - HOUR);
    Object.assign(root, { publishDate: new Date(first), intervalInDays });
  };
  beforeEach(() => { workflow = oursPostWorkflowV2; });

  it('stays at nine o’clock when they go forward', async () => {
    begin(at9('2027-03-26'), 1);
    expect(await series(4)).toEqual([
      at9('2027-03-26'), at9('2027-03-27'), at9('2027-03-28', SUMMER), at9('2027-03-29', SUMMER),
    ]);
  });

  it('stays at nine o’clock when they go back, and once a day', async () => {
    begin(at9('2027-10-23', SUMMER), 7);
    expect(await series(3)).toEqual([at9('2027-10-23', SUMMER), at9('2027-10-30', SUMMER), at9('2027-11-06')]);
  });

  it('follows the owner’s own time zone', async () => {
    db.owner.timezoneName = 'America/New_York';
    begin(at9('2027-03-13', '-05:00'), 1);
    expect(await series(2)).toEqual([at9('2027-03-13', '-05:00'), at9('2027-03-14', '-04:00')]);
  });

  it('stays with the date it is sending when the next one is after the change', async () => {
    begin(at9('2027-03-27') - 30 * DAY, 1);
    vi.setSystemTime(at9('2027-03-27') - HOUR);
    answers = [busy];
    await run();
    expect(sent).toEqual([{ at: at9('2027-03-27') + MINUTE, what: 'post' }]);
    expect(next()).toMatchObject({ dueAt: at9('2027-03-28', SUMMER) });
  });

  it('carries on in days of 24 hours when its next date can’t be read', async () => {
    begin(at9('2027-01-05'), 1);
    broken = { nextRepeat: 10_000 };
    await run();
    expect(next()).toMatchObject({ dueAt: at9('2027-01-06') });
  });

  // "Just update the post details" changes the date without starting its run again.
  describe('that the owner moves while its next run waits', () => {
    const due = at9('2027-01-06');
    const day = (time: number) => new Date(time).toISOString().slice(5, 16);
    // The series went out on `last`. What the owner saves then, and the next two times it goes out.
    const moves = async (last: string, interval: number, saves: [string, any][], told: boolean) => {
      Object.assign(root, { publishDate: new Date(last), intervalInDays: interval, state: 'PUBLISHED' });
      vi.setSystemTime(+new Date(last));
      for (const [when, change] of saves) at(+new Date(when), () => {
        Object.assign(root, typeof change === 'string' ? { publishDate: new Date(change) } : change);
        if (told) flow.poke();
      });
      let args: any = { dueAt: +new Date(last) };
      while (sent.length < 3) {
        await run(args);
        args = next();
      }
      // One that was never told may say that it skipped a date from before the change.
      expect(notices.filter(({ type }) => type !== 'success' && (told || type !== 'info'))).toEqual([]);
      return sent.slice(1).map(({ at: time }) => day(time));
    };

    const MONDAY = '2027-01-11T09:00Z';
    const cases: [string, string, number, [string, any][], string[]][] = [
      ['to later that day', MONDAY, 1, [['2027-01-12T07:00Z', '2027-01-12T15:00Z']], ['01-12T15:00', '01-13T15:00']],
      ['an hour later', MONDAY, 1, [['2027-01-12T07:00Z', '2027-01-12T10:00Z']], ['01-12T10:00', '01-13T10:00']],
      ['to later on a day it already went out', MONDAY, 1, [['2027-01-11T12:00Z', '2027-01-11T21:00Z']], ['01-12T21:00', '01-13T21:00']],
      ['from Monday to Friday', MONDAY, 7, [['2027-01-12T12:00Z', '2027-01-15T09:00Z']], ['01-15T09:00', '01-22T09:00']],
      ['from Monday to Friday, by an earlier card', MONDAY, 7, [['2027-01-12T12:00Z', '2027-01-08T09:00Z']], ['01-15T09:00', '01-22T09:00']],
      ['to the Saturday before', MONDAY, 7, [['2027-01-12T12:00Z', '2027-01-16T09:00Z']], ['01-16T09:00', '01-23T09:00']],
      ['three weeks on', MONDAY, 7, [['2027-01-12T12:00Z', '2027-02-03T09:00Z']], ['02-03T09:00', '02-10T09:00']],
      ['twenty days on, every thirty days', MONDAY, 30, [['2027-01-13T12:00Z', '2027-01-31T09:00Z']], ['01-31T09:00', '03-02T09:00']],
      ['far ahead, and back once its old date has passed', MONDAY, 1, [
        ['2027-01-11T12:00Z', '2027-02-01T09:00Z'], ['2027-01-14T12:00Z', '2027-01-16T09:00Z'],
      ], ['01-16T09:00', '01-17T09:00']],
      ['to the wrong year, and back', MONDAY, 7, [
        ['2027-01-12T12:00Z', '2028-01-17T09:00Z'], ['2027-01-18T10:00Z', '2027-01-25T09:00Z'],
      ], ['01-25T09:00', '02-01T09:00']],
      ['to every day', MONDAY, 7, [['2027-01-12T12:00Z', { intervalInDays: 1 }]], ['01-13T09:00', '01-14T09:00']],
      ['nowhere: only the text', MONDAY, 1, [['2027-01-12T08:59Z', {}], ['2027-01-12T09:00Z', {}]], ['01-12T09:00', '01-13T09:00']],
      ['nowhere: the repeat off and on again', MONDAY, 1, [
        ['2027-01-11T12:00Z', { intervalInDays: null }], ['2027-01-11T12:05Z', { intervalInDays: 1 }],
      ], ['01-12T09:00', '01-13T09:00']],
    ];
    it.each(cases)('%s, goes out once for each date', async (_, last, interval, saves, dates) => {
      expect(await moves(last, interval, saves, true)).toEqual(dates);
    });
    it.each(cases)('%s, does the same when its run could not be told', async (_, last, interval, saves, dates) => {
      expect(await moves(last, interval, saves, false)).toEqual(dates);
    });

    it.each([
      [true, ['01-12T06:00', '01-13T06:00']],
      // it finds out at the old time
      [false, ['01-13T06:00', '01-14T06:00']],
    ])('to an earlier time, goes out then (told: %s)', async (told, dates) => {
      expect(await moves(MONDAY, 1, [['2027-01-11T12:00Z', '2027-01-12T06:00Z']], told)).toEqual(dates);
    });

    // the run that is due waits for a later time, as the owner moved it just before
    const waits = async (until: number, whileWaiting: () => void) => {
      Object.assign(root, { publishDate: new Date(until), intervalInDays: 7, state: 'PUBLISHED' });
      vi.setSystemTime(due);
      whileWaiting();
      await run({ dueAt: due });
      expect(sent).toHaveLength(1);
      expect(sent[0].at).toBeGreaterThanOrEqual(until);
      expect(sent[0].at - until).toBeLessThanOrEqual(MINUTE);
    };

    it('goes out when it is told of another change just as its time comes', async () => {
      await waits(due + 6 * HOUR, () => at(due + 6 * HOUR, () => { vi.setSystemTime(due + 6 * HOUR + MINUTE); flow.poke(); }));
    });

    it.each([
      ['its date was read', 'getPostsList'],
      ['it was read to be sent', 'postSocialPending'],
    ])('goes out at the new time when they move it just after %s', async (_, before) => {
      const { call } = flow;
      let moved = false;
      flow.call = async (name: string, args: any[], options: any) => {
        if (name === before && !moved) {
          moved = true;
          root.publishDate = new Date(due + 6 * HOUR);
        }
        return call(name, args, options);
      };
      Object.assign(root, { publishDate: new Date(due - 7 * DAY), intervalInDays: 7, state: 'PUBLISHED' });
      vi.setSystemTime(due);
      await run({ dueAt: due });
      expect(sent).toEqual([{ at: due + 6 * HOUR, what: 'post' }]);
      expect(notices.map(({ type }) => type)).toEqual(['success']);
    });

    // `looks`: the platform asks for one more look before it publishes
    it.each([1, 2])('goes out at the new time when they move it while its media is prepared (look %i)', async (looks) => {
      platform = prepares;
      checks = [...Array(looks - 1).fill((): void => undefined), () => { root.publishDate = new Date(due + 6 * HOUR); }];
      Object.assign(root, { publishDate: new Date(due - 7 * DAY), intervalInDays: 7, state: 'PUBLISHED' });
      vi.setSystemTime(due);
      await run({ dueAt: due });
      expect(sent).toHaveLength(1);
      expect(sent[0].at - due - 6 * HOUR).toBeLessThan(MINUTE);
      expect(sent[0].at).toBeGreaterThanOrEqual(due + 6 * HOUR);
      expect(notices.map(({ type }) => type)).toEqual(['success']);
      expect(next()).toMatchObject({ dueAt: due + 7 * DAY + 6 * HOUR });
    });

    // the last look has been, and the platform hasn't been asked yet
    it('goes out at the new time when they move it just before its last step', async () => {
      const { call } = flow;
      let steps = 0;
      flow.call = async (name: string, args: any[], options: any) => {
        // the second one publishes
        if (name === 'finalizeRepeat' && ++steps === 2) root.publishDate = new Date(due + 6 * HOUR);
        return call(name, args, options);
      };
      platform = prepares;
      Object.assign(root, { publishDate: new Date(due - 7 * DAY), intervalInDays: 7, state: 'PUBLISHED' });
      vi.setSystemTime(due);
      await run({ dueAt: due });
      expect(sent).toHaveLength(1);
      expect(sent[0].at).toBeGreaterThanOrEqual(due + 6 * HOUR);
      expect(sent[0].at - due - 6 * HOUR).toBeLessThan(MINUTE);
      expect(notices.map(({ type }) => type)).toEqual(['success']);
    });

    it('is never early when its date could not be read for a day', async () => {
      const { call } = flow;
      let asked = 0;
      flow.call = async (name: string, args: any[], options: any) => {
        if (name !== 'nextRepeat' || ++asked !== 2) return call(name, args, options);
        await flow.wait(DAY);
        throw new ActivityFailure('failed', name, '1', RetryState.TIMEOUT, 'worker', new TimeoutFailure('stopped', undefined, TimeoutType.SCHEDULE_TO_CLOSE));
      };
      await waits(due + 14 * DAY, () => {});
    });

    it('ends when the repeat is turned off', async () => {
      Object.assign(root, { publishDate: new Date(due), intervalInDays: 1, state: 'PUBLISHED' });
      vi.setSystemTime(due);
      at(due + HOUR, () => { root.intervalInDays = null; flow.poke(); });
      await run({ dueAt: due });
      const args = next();
      flow.startChild.mockReset();
      await run(args);
      expect(sent).toHaveLength(1);
      expect(flow.startChild).not.toHaveBeenCalled();
    });

    it('ends when they saved it again instead, however late that is due', async () => {
      begin(at9('2027-01-02'), 1);
      Object.assign(root, { publishDate: new Date(due + 6 * HOUR), updatedAt: new Date(due - HOUR) });
      vi.setSystemTime(due);
      await run({ dueAt: due });
      expect(Date.now()).toBe(due);
      expect(sent).toEqual([]);
      expect(flow.startChild).not.toHaveBeenCalled();
    });

    it('goes out once a day when they choose another time zone', async () => {
      const spring = at9('2027-04-05', SUMMER);
      begin(at9('2027-03-10'), 1);
      Object.assign(root, { state: 'PUBLISHED', updatedAt: new Date(at9('2027-03-10')) });
      db.owner.timezoneName = 'Africa/Accra';
      vi.setSystemTime(spring);
      await run({ dueAt: spring });
      await run(next());
      expect(sent.map(({ at: time }) => time)).toEqual([at9('2027-04-05'), at9('2027-04-06')]);
    });

    it('goes out once a day when they choose it just after it was sent', async () => {
      const spring = at9('2027-04-05', SUMMER);
      begin(at9('2027-03-10'), 1);
      root.state = 'PUBLISHED';
      vi.setSystemTime(spring);
      const { call } = flow;
      flow.call = async (name: string, args: any[], options: any) => {
        if (name === 'nextRepeat') db.owner.timezoneName = 'Africa/Accra';
        return call(name, args, options);
      };
      await run({ dueAt: spring });
      expect(sent).toHaveLength(1);
      expect(next()).toMatchObject({ dueAt: at9('2027-04-06') });
    });
  });

  it.each([-1, 0])('goes out once with an interval of %s days', async (intervalInDays) => {
    begin(at9('2027-01-05'), intervalInDays);
    await run();
    expect(sent).toHaveLength(1);
    expect(flow.startChild).not.toHaveBeenCalled();
    Object.assign(root, { state: 'QUEUE' });
    db.sends.length = sent.length = 0;
    vi.setSystemTime(at9('2027-01-05') + 5 * HOUR);
    await run();
    expect(sent).toEqual([]);
    expect(root).toMatchObject({ state: 'ERROR', error: missedMessage });
  });

  describe('that began on V1', () => {
    // V1 starts its next run by itself, and that run asks for the post
    const old = async (dueAt: number) => {
      vi.setSystemTime(dueAt);
      activity.info = {
        workflowExecution: { workflowId: 'post_root_AbCdEfGhIj', runId: 'run' }, workflowType: 'oursPostWorkflowV1',
      };
      await oursPostWorkflowV1({ taskQueue: 'example', postId: 'root', organizationId: 'org', dueAt, misses: 1 });
    };

    it.each([
      ['on its date', '2027-01-06', 'Z', 0, 0],
      ['an hour late, after the clocks went forward', '2027-03-29', SUMMER, HOUR, HOUR],
      ['an hour early, after they went back', '2027-11-01', 'Z', -HOUR, 0],
    ])('moves to V2 %s and goes out once', async (_, day, offset, late, sentLate) => {
      const due = at9(day, offset);
      begin(offset === 'Z' && day > '2027-04' ? at9('2027-10-01', SUMMER) : at9('2027-01-02'), 1);
      root.state = 'PUBLISHED';
      await old(due + late);
      expect(sent).toEqual([]);
      expect(notices).toEqual([]);
      expect(root.state).toBe('PUBLISHED');
      expect(flow.startChild).not.toHaveBeenCalled();
      const [name, options] = flow.start.mock.calls[0];
      expect(name).toBe(POST_WORKFLOW);
      expect(options).toMatchObject({
        workflowId: 'post_root_AbCdEfGhIj-oursPostWorkflowV2', workflowIdReusePolicy: 'REJECT_DUPLICATE',
        args: [{ taskQueue: 'example', postId: 'root', organizationId: 'org', dueAt: due }],
      });
      await run(options.args[0]);
      expect(sent).toEqual([{ at: due + sentLate, what: 'post' }]);
      expect(next().dueAt - due).toBe(DAY);
    });

    it('moves to V2 after a date that failed too', async () => {
      const due = at9('2027-01-06');
      begin(at9('2027-01-02'), 1);
      root.state = 'ERROR';
      await old(due);
      expect(sent).toEqual([]);
      expect(flow.start.mock.calls[0]).toMatchObject([POST_WORKFLOW, { args: [{ dueAt: due }] }]);
      await run(flow.start.mock.calls[0][1].args[0]);
      expect(sent).toEqual([{ at: due, what: 'post' }]);
      expect(root.state).toBe('PUBLISHED');
    });

    it('is asked for once when the answer to the first time was lost', async () => {
      begin(at9('2027-01-02'), 1);
      root.state = 'PUBLISHED';
      flow.start.mockRejectedValue(new WorkflowExecutionAlreadyStartedError('there', 'post_root_AbCdEfGhIj', 'x'));
      await old(at9('2027-01-06'));
      expect(sent).toEqual([]);
      expect(root.state).toBe('PUBLISHED');
    });

    it('finishes a date it had begun to send, and never sends it twice', async () => {
      const due = at9('2027-01-06');
      begin(at9('2027-01-02'), 1);
      root.state = 'PUBLISHED';
      const { call } = flow;
      let stops = 1;
      let lists = 0;
      flow.call = async (name: string, args: any[], options: any) => {
        // the server from before this change read it, and was replaced while it was sending
        if (name === 'getPostsList' && !lists++) return wire([{ ...root }]);
        if (name !== 'postSocialPending' || !stops--) return call(name, args, options);
        await call(name, args, options);
        db.sends[0].state = 'SENDING';
        throw new ActivityFailure('failed', name, '1', RetryState.TIMEOUT, 'worker', new TimeoutFailure('stopped', undefined, TimeoutType.HEARTBEAT));
      };
      await old(due);
      expect(flow.start).not.toHaveBeenCalledWith(POST_WORKFLOW, expect.anything());
      expect(sent).toHaveLength(1);
      expect(notices).toMatchObject([{ type: 'fail', subject: 'Check your post on Example (Bakery)' }]);
      expect(flow.startChild).toHaveBeenCalledTimes(1);
    });

    it('can no longer send what it had only prepared', async () => {
      begin(at9('2027-01-02'), 1);
      root.state = 'PUBLISHED';
      db.sends.push({ organizationId: 'org', workflowId: 'post_root_AbCdEfGhIj', rootId: 'root', postId: 'root', runId: 'run', state: 'PREPARING' } as any);
      await old(at9('2027-01-06'));
      expect(flow.start).toHaveBeenCalledTimes(1);
      expect(db.sends[0].runId).toBe('');
    });

    it('says so when that date is long past', async () => {
      begin(at9('2027-01-02'), 1);
      root.state = 'PUBLISHED';
      await old(at9('2027-01-06') + 13 * HOUR);
      await run(flow.start.mock.calls[0][1].args[0]);
      expect(sent).toEqual([]);
      expect(notices).toMatchObject([{ type: 'info', subject: 'A repeating post was skipped on Example (Bakery)' }]);
      expect(next()).toMatchObject({ dueAt: at9('2027-01-07') });
    });

    it('can be moved forward again after it was moved far ahead', async () => {
      begin(at9('2028-01-17'), 7);
      root.state = 'PUBLISHED';
      await old(at9('2027-01-18'));
      const { args: [args] } = flow.start.mock.calls[0][1];
      expect(args.dueAt).toBe(at9('2028-01-17'));
      at(at9('2027-01-18') + HOUR, () => { root.publishDate = new Date(at9('2027-01-25')); flow.poke(); });
      await run(args);
      expect(sent).toEqual([{ at: at9('2027-01-25'), what: 'post' }]);
    });

    it('just ends when the owner saved it again', async () => {
      begin(at9('2027-01-02'), 1);
      await old(at9('2027-01-06'));
      expect(flow.start).not.toHaveBeenCalled();
      expect(sent).toEqual([]);
    });
  });
});
