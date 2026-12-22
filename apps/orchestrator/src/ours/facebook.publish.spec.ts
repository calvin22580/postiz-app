// OURS (2026-12-17): real PostgreSQL on a private disposable socket only.
// Simulate Graph and Temporal. Never use a provider or an application DB URL.
import { randomUUID } from 'node:crypto';
import { AutomationService } from '@gitroom/nestjs-libraries/database/prisma/automations/automation.service';
import { occurrence } from '@gitroom/nestjs-libraries/ours/publishing/calendar.intent';
import { notSentMessage } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { client, enrol, pg, withoutRecord } from './facebook.test.store';
import { type Integration, type Post } from '@prisma/client';
import { Context } from '@temporalio/activity';
import { ActivityFailure, RetryState, TimeoutFailure, TimeoutType } from '@temporalio/common';
import { it, vi, expect, afterEach } from 'vitest';
import { guardedPublish } from './guarded.publish';
import { sendPageRequest } from './facebook.feed';
import { PostActivity } from '../activities/post.activity';
import { postWorkflowV112 } from '../workflows/post-workflows/post.workflow.v1.1.2';
import { postWorkflowV113 } from '../workflows/post-workflows/post.workflow.v1.1.3';

const queues = vi.hoisted(() => ({ activities: {} }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({
  OrganizationService: class {},
}));
vi.mock('./facebook.feed', () => ({ sendPageRequest: vi.fn() }));
vi.mock('@temporalio/workflow', async () => ({
  ...(await import('@temporalio/common')),
  defineSignal: vi.fn(),
  setHandler: vi.fn(),
  sleep: vi.fn(),
  proxyActivities: () =>
    new Proxy(
      {},
      {
        get:
          (_, key) =>
          (...args: any[]) =>
            Reflect.get(queues.activities, key)(...args),
      }
    ),
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({
  PostsService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({
  NotificationService: class {},
  NotificationType: String,
}));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({
  IntegrationService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({
  RefreshIntegrationService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service', () => ({
  WebhooksService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({
  SubscriptionService: class {},
}));

const send = vi.mocked(sendPageRequest);
const ok = { id: '123_456', permalink_url: 'https://www.facebook.com/123/posts/456' };
const held = {
  type: 'bad_body',
  nonRetryable: true,
  message: expect.stringContaining('reconcile'),
};
// OURS (2026-12-22): nothing was claimed or asked, so it is safe to try again
const notSent = { nonRetryable: true, message: notSentMessage, details: [{ outcome: 'busy' }] };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  send.mockReset();
});

it('leaves other providers alone', async () => {
  await expect(
    guardedPublish(null!, { providerIdentifier: 'other' } as Integration, [], [])
  ).resolves.toBeUndefined();
});

async function fixture(enrolled = true, internalId = '123') {
  const db = client();
  const { id: organizationId } = await db.organization.create({
    data: { name: 'Example' },
    select: { id: true },
  });
  const data = {
    organizationId,
    name: 'Page',
    providerIdentifier: 'facebook',
    type: 'social',
    internalId, rootInternalId: 'login', scopes: '["pages_manage_posts"]',
    token: 'fictional',
  };
  const integration = await db.integration
    .create({ data, select: { id: true, updatedAt: true } })
    .then((row) => ({ ...data, ...row } as Integration));
  const post = await db.post.create({
    data: {
      organizationId,
      integrationId: integration.id,
      group: 'example',
      publishDate: new Date(),
      content: 'Sample',
      settings: '{"__type":"facebook"}',
      image: '[]',
      creationMethod: 'WEB',
    },
  });
  const saveId = randomUUID();
  const { id: ownerId } = await db.user.create({
    data: { email: randomUUID() + '@example.invalid', providerName: 'LOCAL', timezone: 0 }, select: { id: true },
  });
  await db.userOrganization.create({ data: { organizationId, userId: ownerId, role: 'SUPERADMIN' } });
  const activation = JSON.stringify([organizationId, integration.id, internalId, ownerId]);
  if (enrolled) {
    await db.oursCalendarSave.create({
      data: { organizationId, integrationId: integration.id, saveId },
    });
    const grantId = await enrol(db, { organizationId, integrationId: integration.id, pageId: '123', ownerId });
    await db.oursFacebookIntent.create({
      data: {
        grantId,
        organizationId,
        saveId,
        integrationId: integration.id,
        pageId: '123',
        editorGroup: randomUUID(),
        editorRootId: randomUUID(),
        postGroup: post.group,
        postId: post.id,
        ownerId, publishDate: post.publishDate, approvedHash: occurrence(post.content, post.publishDate, post.image),
      },
    });
    vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
  }
  const execution = { runId: 'run', workflowId: 'post_' + post.id };
  vi.spyOn(Context, 'current').mockReturnValue({
    info: { workflowType: 'postWorkflowV112', workflowExecution: execution },
  } as Context);
  const item = { id: post.id, message: post.content, settings: JSON.parse(post.settings!) };
  const run = (store = db, p = post, mapped = item) =>
    guardedPublish(store, integration, [p], [mapped])!;
  const where = { organizationId, postId: post.id };
  send.mockResolvedValue(ok);
  return { db, run, where, post, item, integration, execution, activation };
}

pg(
  'one committed claim wins across clients even while the first request is in flight',
  async () => {
    const { db, run, where, item } = await fixture();
    const other = client();
    let unblock!: () => void;
    const gate = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    send.mockImplementation(async () => {
      await gate;
      return ok;
    });
    const attempts = [run(), run(other), run(), run(other)];
    const first = await Promise.race(attempts.map((p) => p.catch((e) => e)));
    unblock();
    const results = await Promise.allSettled(attempts);
    expect(first).toMatchObject(held);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    expect(await db.oursFacebookPublish.count({ where })).toBe(1);
    await expect(run(other)).resolves.toMatchObject([
      { postId: ok.id, releaseURL: ok.permalink_url },
    ]);
    await expect(run(other, undefined, { ...item, message: 'Changed' })).rejects.toMatchObject(
      held
    );
    expect(send).toHaveBeenCalledTimes(1);
  }
);

pg.each([
  { ...ok, id: '123_457' },
  { ...ok, permalink_url: ok.permalink_url + '?unexpected=1' },
  null,
  {},
  { ...ok, error: {} },
  { ...ok, id: '999_456' },
  { ...ok, permalink_url: '' },
  { ...ok, permalink_url: 'https://www.facebook.com.example.invalid/post' },
])('holds an invalid receipt across clients (%j)', async (result) => {
  const { run, db, where } = await fixture();
  send.mockResolvedValue(result);
  await expect(run()).rejects.toMatchObject(held);
  await expect(run(client())).rejects.toMatchObject(held);
  expect(await db.oursFacebookPublish.findFirst({ where })).toMatchObject({
    confirmedAt: null,
    releaseId: null,
  });
  expect(send).toHaveBeenCalledTimes(1);
});

pg('never retries or surfaces a transport failure', async () => {
  const { run } = await fixture();
  send.mockRejectedValue(new Error('sensitive upstream response'));
  const failure = await run().catch((error) => error);
  // OURS (2026-12-22): Facebook was asked, so the owner is told to look first
  expect(failure).toMatchObject({ ...held, details: [{ outcome: 'unconfirmed' }] });
  expect(JSON.stringify(failure)).not.toContain('sensitive');
  await expect(run(client())).rejects.toMatchObject(held);
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0][2])).toEqual({ message: 'Sample', published: true });
});

pg('blocks ordinary fallback on the configured Page across businesses without exposing identities', async () => {
  const first = await fixture();
  send.mockRejectedValueOnce(new Error('lost feed response'));
  await expect(first.run()).rejects.toMatchObject(held);
  const second = await fixture(false);
  const [organizationId, integrationId, pageId, ownerId] = JSON.parse(second.activation);
  await expect(second.db.oursFacebookPilot.create({
    data: { organizationId, integrationId, pageId, ownerId },
  })).rejects.toMatchObject({ code: 'P2002' });
  const failure = await second.run().catch(e => e);
  expect(failure).toMatchObject(held);
  expect(failure.details[0].outcome).toBeUndefined(); // OURS (2026-12-22): this one was never asked for
  for (const field of JSON.parse(first.activation)) expect(JSON.stringify(failure)).not.toContain(field);
  const other = await fixture(false, '555');
  await expect(other.run()).resolves.toBeUndefined();
  expect(send).toHaveBeenCalledTimes(1);
  expect(await second.db.oursFacebookPublish.count({ where: second.where })).toBe(0);
});

pg('a failed receipt write leaves a permanent hold, never a success', async () => {
  const { db, run, where } = await fixture();
  send.mockImplementationOnce(async () => {
    await client().oursFacebookPublish.updateMany({ where, data: { runId: 'changed' } });
    return ok;
  });
  await expect(run()).rejects.toMatchObject(held);
  await expect(run(client())).rejects.toMatchObject(held);
  expect(await db.oursFacebookPublish.findFirst({ where })).toMatchObject({ confirmedAt: null });
  expect(send).toHaveBeenCalledTimes(1);
});

pg('fails closed on unavailable storage and tenant, channel or scope mismatch', async () => {
  const { run, post, item, integration, db } = await fixture();
  await expect(guardedPublish(null!, integration, [post], [item])).rejects.toMatchObject(notSent);
  await expect(run(db, { ...post, organizationId: 'other' })).rejects.toMatchObject(held);
  await expect(
    guardedPublish(
      db,
      { ...integration, organizationId: 'other' },
      [{ ...post, organizationId: 'other' }],
      [item]
    )
  ).rejects.toMatchObject(held);
  await expect(run(db, { ...post, integrationId: 'other' })).rejects.toMatchObject(held);
  await expect(run(db, post, { ...item, settings: { made_with_ai: true } })).rejects.toMatchObject(
    held
  );
  await expect(run(db, { ...post, image: '[{}]' })).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
});

pg('requires the exact activation even before claim and on retry', async () => {
  const { run, activation, db, integration, post, item, execution } = await fixture();
  const fields: string[] = JSON.parse(activation);
  for (const flag of [
    undefined,
    'true',
    ...fields.map((_, i) => JSON.stringify(fields.map((v, j) => (i === j ? 'wrong' : v)))),
  ]) {
    vi.stubEnv('OURS_FACEBOOK_PILOT', flag);
    await expect(run()).rejects.toMatchObject(held);
  }
  vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
  await expect(
    guardedPublish(db, { ...integration, internalId: '456' }, [post], [item])
  ).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
  await run();
  execution.runId = 'retry';
  vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
  await expect(run(client())).rejects.toMatchObject(held);
  vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
  await expect(run(client())).resolves.toMatchObject([{ postId: ok.id }]);
  expect(send).toHaveBeenCalledTimes(1);
});

pg('a missing ledger row never releases a previously claimed intent', async () => {
  const { db, where, run } = await fixture();
  await run();
  await db.oursFacebookPublish.deleteMany({ where });
  await expect(run(client())).rejects.toMatchObject(held);
  expect(send).toHaveBeenCalledTimes(1);
});

pg('a missing Calendar marker or failed read cannot permit either path', async () => {
  const { db, where, run } = await fixture();
  vi.spyOn(db.oursFacebookIntent, 'findFirst').mockRejectedValueOnce(new Error('unavailable'));
  await expect(run()).rejects.toMatchObject(notSent);
  await db.oursCalendarSave.deleteMany({ where: { organizationId: where.organizationId } });
  await expect(run(client())).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
});

pg('holds a claim with no intent instead of selecting the provider', async () => {
  const { run, db, where } = await fixture(false);
  await db.oursFacebookPublish.create({
    data: {
      ...where,
      saveId: randomUUID(),
      workflowId: 'post_' + where.postId,
      runId: 'earlier',
    },
  });
  await expect(run()).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
});

// OURS (2026-12-19): the current workflow (V113) and runs still in flight on V112.
pg.each([
  ['postWorkflowV112', true, postWorkflowV112],
  ['postWorkflowV112', false, postWorkflowV112],
  ['postWorkflowV113', true, postWorkflowV113],
  ['postWorkflowV113', false, postWorkflowV113],
] as const)(
  '%s loses the first activity ACK, durable receipt = %s',
  async (workflowType, confirmed, workflow) => {
    const { db, integration, post, execution } = await fixture();
    vi.mocked(Context.current).mockReturnValue({
      info: { workflowType, workflowExecution: execution },
    } as Context);
    const fallback = vi.fn();
    const worker = new PostActivity(
      { updateTags: (_org: string, p: Post[]) => p, updateMedia: (): never[] => [] } as any,
      null!,
      {
        getSocialIntegration: () => ({ editor: 'normal', postPending: fallback, post: fallback }),
      } as any,
      { decryptTokens: () => integration } as any,
      null!,
      null!,
      null!,
      null!
    );
    Object.assign(worker, { publishDb: db });
    if (!confirmed) send.mockRejectedValue(new Error('Response lost after acceptance'));
    const original = { ...post, integration };
    const changeState = vi.fn();
    const updatePost = vi.fn();
    let attempts = 0;
    const publish = async () => {
      const result = await worker.postSocialPending(integration, [post]).catch((e) => e);
      const first = ++attempts === 1;
      if (!first && Array.isArray(result)) return result;
      const cause = first ? new TimeoutFailure('lost', undefined, TimeoutType.HEARTBEAT) : result;
      throw new ActivityFailure(
        'failed',
        'postSocialPending',
        String(attempts),
        RetryState.NON_RETRYABLE_FAILURE,
        undefined,
        cause
      );
    };
    queues.activities = {
      getPost: () => original,
      getPostsList: () => [original],
      postSocialPending: publish,
      changeState,
      updatePost,
      inAppNotification: vi.fn(),
      sendWebhooks: vi.fn(),
      internalPlugs: (): never[] => [],
      globalPlugs: (): never[] => [],
    };
    await workflow({
      taskQueue: 'facebook',
      postId: post.id,
      organizationId: post.organizationId,
    });
    expect(attempts).toBe(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();
    if (confirmed) {
      expect(updatePost).toHaveBeenCalledExactlyOnceWith(post.id, ok.id, ok.permalink_url);
      expect(changeState).not.toHaveBeenCalled();
    } else {
      expect(updatePost).not.toHaveBeenCalled();
      expect(changeState.mock.calls[0][1]).toBe('ERROR');
      expect(changeState.mock.calls[0][2].cause).toMatchObject({
        type: 'bad_body', nonRetryable: true, message: expect.stringContaining('may already be live'),
      });
    }
  }
);

pg('configured destination with no approval records cannot fall back', async () => {
  const { activation, run } = await fixture(false);
  vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
  await expect(run()).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
});

pg('an ordinary root on the held destination never selects the provider, even with activation off', async () => {
  const { db, integration, post, item, run, execution } = await fixture();
  const other = await db.post.create({
    data: { organizationId: integration.organizationId, integrationId: integration.id,
      group: 'fresh', content: post.content, publishDate: post.publishDate, image: '[]', settings: post.settings },
  });
  vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
  execution.workflowId = 'post_' + other.id;
  await expect(run(db, other, { ...item, id: other.id })).rejects.toMatchObject(held);
  await db.oursFacebookIntent.deleteMany({ where: { organizationId: integration.organizationId } });
  await expect(run(db, other, { ...item, id: other.id })).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
});

pg('a legacy workflow can use an unrelated channel but cannot acquire a pilot claim', async () => {
  const unrelated = await fixture(false, '555');
  const bound = await fixture();
  vi.spyOn(Context, 'current').mockReturnValue({
    info: { workflowType: 'postWorkflowV105', workflowExecution: bound.execution },
  } as Context);
  await expect(unrelated.run()).resolves.toBeUndefined();
  await expect(bound.run()).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
});

// OURS (2026-12-17): exercise the activity boundary, including continuations
// originally queued before enrolment and notices sent by the frozen workflow.
function activities(db: ReturnType<typeof client>) {
  const dispatch = vi.fn().mockResolvedValue([]);
  const notice = vi.fn();
  const worker = new PostActivity(
    {
      updateTags: (_org: string, posts: Post[]) => posts, updateMedia: (): never[] => [],
      getPostState: (id: string) => db.post.findUnique({ where: { id }, select: { state: true } }),
    } as never,
    { inAppNotification: notice } as never,
    { getSocialIntegration: () => ({
      identifier: 'example', editor: 'normal', post: dispatch, postPending: dispatch, comment: dispatch, finalizePost: dispatch,
    }) } as never,
    { decryptTokens: (row: Integration) => row } as never,
    null!, null!, null!, null!
  );
  Object.assign(worker, { publishDb: db });
  withoutRecord(worker, db);
  return { worker, dispatch, notice };
}

function routes(worker: PostActivity, { integration, post, execution }: Awaited<ReturnType<typeof fixture>>) {
  // OURS (2026-12-22): in the run of this post, not of the last fixture
  vi.mocked(Context.current).mockReturnValue({
    info: { workflowType: 'postWorkflowV112', workflowExecution: execution },
  } as Context);
  return [
    () => worker.postSocial(integration, [post]),
    () => worker.postSocialPending(integration, [post]),
    () => worker.finalizePost(integration, { postType: 'story', attempting: 0, confirmed: true }),
    () => worker.postComment(integration.internalId + '_456', undefined, integration, [post]),
  ];
}

pg.each(['enabled', 'unset', 'mismatched'])('cross-workspace ordinary routes with activation %s', async mode => {
  const first = await fixture();
  send.mockRejectedValueOnce(new Error('lost feed acknowledgement'));
  await expect(first.run()).rejects.toMatchObject(held);
  const second = await fixture(false);
  const other = await fixture(false, '555');
  const { worker, dispatch } = activities(second.db);
  vi.stubEnv('OURS_FACEBOOK_PILOT', mode === 'enabled' ? first.activation :
    mode === 'unset' ? undefined : JSON.stringify(['another', 'channel', '999', 'owner']));
  for (const run of routes(worker, second)) {
    const failure = await run().catch(e => e);
    expect(failure).toMatchObject(held);
    for (const value of [...JSON.parse(first.activation), first.post.id]) {
      expect(JSON.stringify(failure)).not.toContain(value);
    }
  }
  expect(dispatch).not.toHaveBeenCalled();
  expect(await second.db.oursFacebookPublish.count({ where: second.where })).toBe(0);
  expect(await first.db.oursFacebookPilot.findFirst({
    where: { organizationId: first.where.organizationId },
  })).toMatchObject({ heldPostId: first.post.id });
  for (const run of routes(worker, other)) await run();
  expect(dispatch).toHaveBeenCalledTimes(4);
  expect(send).toHaveBeenCalledTimes(1);
});

pg('enrolment alone fences a previously ordinary Page and confirmation only permits matching replay', async () => {
  const second = await fixture(false);
  const { worker, dispatch } = activities(second.db);
  await worker.postSocialPending(second.integration, [second.post]);
  const first = await fixture();
  vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
  await expect(worker.postSocialPending(second.integration, [second.post])).rejects.toMatchObject(held);
  vi.stubEnv('OURS_FACEBOOK_PILOT', first.activation);
  await expect(first.run()).resolves.toMatchObject([{ postId: ok.id }]);
  await expect(first.run(client())).resolves.toMatchObject([{ postId: ok.id }]);
  vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
  await expect(worker.postSocial(second.integration, [second.post])).rejects.toMatchObject(held);
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
});

pg('stale, ambiguous or unreadable destinations cannot authorise ordinary delivery', async () => {
  const second = await fixture(false);
  const { worker, dispatch } = activities(second.db);
  const check = vi.spyOn(second.db.oursFacebookPilot, 'count').mockRejectedValue(new Error('private details'));
  for (const internalId of ['456', '', '0123', 'me']) {
    await expect(worker.finalizePost({ ...second.integration, internalId }, {})).rejects.toMatchObject(held);
  }
  expect(check).not.toHaveBeenCalled();
  for (const run of routes(worker, second)) {
    const failure = await run().catch(e => e);
    expect(failure).toMatchObject(notSent);
    expect(JSON.stringify(failure)).not.toContain('private details');
  }
  expect(check).toHaveBeenCalledTimes(4);
  for (const run of routes(worker, {
    ...second, integration: { ...second.integration, providerIdentifier: 'instagram' },
  })) await run();
  expect(dispatch).toHaveBeenCalledTimes(4);
  expect(check).toHaveBeenCalledTimes(4);
});

pg.each(['before dispatch', 'in flight', 'after confirmation'])(
  'V112 timeout %s gives the notification service a neutral subject and body', async phase => {
    const { db, post, integration, where } = await fixture();
    const { worker, notice, dispatch } = activities(db);
    const original = { ...post, integration };
    const webhook = vi.fn();
    let release!: () => void;
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    const wait = new Promise<void>(resolve => { release = resolve; });
    let pending: Promise<unknown> | undefined;
    send.mockImplementationOnce(async () => {
      started();
      if (phase === 'in flight') await wait;
      return ok;
    });
    queues.activities = {
      getPost: () => original, getPostsList: () => [original],
      postSocialPending: async () => {
        if (phase !== 'before dispatch') {
          pending = worker.postSocialPending(integration, [post]);
          await (phase === 'in flight' ? ready : pending);
        }
        throw new ActivityFailure('lost', 'postSocialPending', '1', RetryState.NON_RETRYABLE_FAILURE,
          undefined, new TimeoutFailure('timeout', 'stage', TimeoutType.HEARTBEAT));
      },
      changeState: worker.changeState.bind(worker),
      inAppNotification: worker.inAppNotification.bind(worker), sendWebhooks: webhook,
    };
    const root = { organizationId: post.organizationId, id: post.id };
    try {
      expect(await postWorkflowV112({
        taskQueue: 'facebook', organizationId: post.organizationId, postId: post.id,
      })).toBe(false);
      expect(notice).toHaveBeenCalledExactlyOnceWith(post.organizationId, 'Check your Facebook post',
        'Check Calendar and the Facebook Page before posting again to avoid a duplicate. The post: “Sample”',
        true, false, 'fail');
      expect(webhook).not.toHaveBeenCalled();
      expect(await db.post.findFirst({ where: root })).toMatchObject({
        state: phase === 'after confirmation' ? 'PUBLISHED' : 'ERROR',
      });
    } finally {
      release();
      await pending;
    }
    expect(dispatch).not.toHaveBeenCalled();
    if (phase === 'before dispatch') {
      expect(send).not.toHaveBeenCalled();
      expect(await db.oursFacebookPublish.count({ where })).toBe(0);
    } else {
      expect(send).toHaveBeenCalledTimes(1);
      expect(await db.post.findFirst({ where: root })).toMatchObject({
        state: 'PUBLISHED', releaseId: ok.id, error: null,
      });
    }
  }
);

it('forwards other provider timeouts, other failures and successes unchanged', async () => {
  const { worker, notice } = activities(null!);
  const subject = "We couldn't confirm your post on Facebook";
  const body = "Your post was sent to Facebook, but we couldn't confirm it was published. Please check your Page account before posting again to avoid duplicates.";
  for (const args of [
    [subject.replace('Facebook', 'Instagram'), body.replace('Facebook', 'Instagram'), 'fail'],
    [subject, 'Invalid media', 'fail'],
    [subject, body, 'success'],
  ] as const) {
    await worker.inAppNotification('org', args[0], args[1], true, true, args[2]);
    expect(notice).toHaveBeenLastCalledWith('org', args[0], args[1], true, true, args[2]);
  }
});

pg('automation replies and private messages respect the same Page boundary', async () => {
  const first = await fixture();
  const second = await fixture(false);
  const other = await fixture(false, '555');
  vi.stubEnv('AUTOMATIONS_VERIFY_TOKEN', 'fictional');
  const reply = vi.fn().mockResolvedValue({ id: 'reply' });
  const dm = vi.fn().mockResolvedValue({ id: 'message' });
  const updateRun = vi.fn();
  const run = (integration: Integration) => {
    const service = new AutomationService({
      getRun: () => ({
        status: 'QUEUED', platform: integration.providerIdentifier,
        organizationId: integration.organizationId, integrationId: integration.id,
        automation: { activated: true, data: JSON.stringify({ reply: ['Example'], dm: ['Example'] }) },
      }),
      recipientIds: (): string[] => [], isOptedOut: () => false, updateRun,
    } as never, {
      getSocialIntegration: () => ({ reply, dm }),
      getAllAutomations: () => [{
        identifier: 'facebook',
        actions: ['reply', 'dm'].map(type => ({ type, methodName: type, scopes: [] as string[] })),
      }],
    } as never, {
      getIntegrationById: () => integration, getGrantedScopes: (): string[] => [],
    } as never, null!, null!, null!, null!);
    Object.assign(service, { publishDb: second.db });
    return service.runAutomation('example');
  };
  for (const flag of [first.activation, undefined, other.activation]) {
    vi.stubEnv('OURS_FACEBOOK_PILOT', flag);
    await run(second.integration);
    expect(updateRun).toHaveBeenLastCalledWith('example', {
      status: 'SKIPPED', reason: 'Delivery is on hold. Check the channel before sending again.',
    });
  }
  expect(reply).not.toHaveBeenCalled();
  expect(dm).not.toHaveBeenCalled();
  vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
  await run(other.integration);
  expect(reply).toHaveBeenCalledTimes(1);
  expect(dm).toHaveBeenCalledTimes(1);
  expect(updateRun).toHaveBeenLastCalledWith('example', { status: 'SENT', reason: null });
});

pg('scheduler marker alone holds pending, ordinary, finalisation and comments before Page selection', async () => {
  const f = await fixture(false, '897');
  const { worker, dispatch } = activities(f.db);
  const marker = { organizationId: f.where.organizationId, period: 'lifetime', used: 1 };
  await f.db.oursUsageCounter.create({ data: { ...marker, metric: 'publicTrialSignups' } });
  await worker.postSocialPending(f.integration, [f.post]);
  expect(dispatch).toHaveBeenCalledOnce();
  dispatch.mockClear();
  await f.db.oursUsageCounter.create({ data: { ...marker, used: 0, metric: 'schedulerTrialSignups' } });
  for (const run of routes(worker, f)) await expect(run()).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});

pg('a legacy intent without a grant never authorises a claim even with an exact retained binding', async () => {
  const f = await fixture();
  await f.db.oursFacebookIntent.updateMany({ where: f.where, data: { grantId: null } });
  await expect(f.run()).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
  expect(await f.db.oursFacebookPublish.count({ where: f.where })).toBe(0);
});
