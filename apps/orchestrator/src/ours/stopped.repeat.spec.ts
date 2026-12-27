// OURS (2026-12-22): a repeating post went out, and its run sleeps until the
// next repeat. The owner turns the repeat off with "Just update the post
// details", which saves without restarting the run. Run the frozen workflow
// and its repeat child against the real activities: once the repeat is off,
// or the post deleted, nothing more may be sent.
import { beforeEach, expect, it, vi } from 'vitest';
import { PostActivity } from '../activities/post.activity';
import { postWorkflowV113 } from '../workflows/post-workflows/post.workflow.v1.1.3';

const { queues, sleep, startChild } = vi.hoisted(() => ({
  queues: { main: {}, provider: {} }, sleep: vi.fn(), startChild: vi.fn(),
}));
vi.mock('@temporalio/workflow', async () => ({
  ...await import('@temporalio/common'),
  defineSignal: vi.fn(), setHandler: vi.fn(), sleep, startChild,
  proxyActivities: ({ taskQueue }: { taskQueue?: string }) => new Proxy({}, {
    get: (_, key) => (...args: any[]) =>
      Reflect.get(taskQueue ? queues.provider : queues.main, key)(...args),
  }),
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {}, NotificationType: String }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service', () => ({ WebhooksService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));
// OURS (2026-12-22): the activities read and settle this run's record of sends (post.send.ts)
vi.mock('@temporalio/activity', async (original) => ({
  ...await original<typeof import('@temporalio/activity')>(),
  Context: { current: () => ({ info: { workflowExecution: { workflowId: 'post_post', runId: 'run' }, workflowType: 'postWorkflowV113' } }) },
}));
const sends = {
  post: { findUnique: async () => ({ organizationId: 'org' }) },
  oursPostSend: { findMany: async (): Promise<object[]> => [], updateMany: async () => ({ count: 0 }) },
  oursPostPause: { findMany: async (): Promise<object[]> => [] },
};

const day = 24 * 60 * 60 * 1000;
const post = {
  id: 'post', organizationId: 'org', integrationId: 'channel', group: 'group', settings: '{}',
  publishDate: new Date(), state: 'QUEUE', intervalInDays: 7 as number | null,
  deletedAt: null as Date | null, error: null as string | null,
  integration: { id: 'channel', providerIdentifier: 'example', organizationId: 'org' },
};
let row = { ...post };
const posts = {
  getPostById: async () => ({ ...row }),
  getPostsRecursively: async () => (row.deletedAt ? [] : [{ ...row }]),
  getPostState: async () => (row.deletedAt ? null : { ...row }),
  changeState: vi.fn(),
  updatePost: vi.fn(),
};
const publish = vi.fn();
// what the owner does while the run sleeps until the next repeat
let owner: () => void;
const sleeps: number[] = [];
const run = (postNow = false) =>
  postWorkflowV113({ taskQueue: 'provider', organizationId: 'org', postId: 'post', postNow });

beforeEach(() => {
  vi.resetAllMocks();
  row = { ...post };
  sleeps.length = 0;
  owner = () => {};
  posts.changeState.mockImplementation(async (_id, state, err) => { row.state = state; row.error = err; });
  posts.updatePost.mockImplementation(async () => { row.state = 'PUBLISHED'; });
  publish.mockResolvedValue([{ postId: 'live', releaseURL: 'https://example.invalid/live', status: 'success' }]);
  // the first sleep after a send is the wait for the next repeat
  sleep.mockImplementation(async (ms: number) => {
    sleeps.push(ms);
    if (publish.mock.calls.length === 1 && sleeps.length === 2) owner();
  });
  // the repeat child runs once; its own next repeat is only recorded
  startChild.mockImplementation(async (_workflow, { args }) => {
    if (startChild.mock.calls.length === 1) await postWorkflowV113(args[0]);
  });
  const activity = new PostActivity(posts as any, null!, null!, null!, null!, null!, null!, null!);
  Object.assign(activity, { publishDb: sends });
  queues.main = {
    getPost: activity.getPost.bind(activity),
    getPostsList: activity.getPostsList.bind(activity),
    changeState: activity.changeState.bind(activity),
    updatePost: activity.updatePost.bind(activity),
    inAppNotification: vi.fn(), sendWebhooks: vi.fn(),
  };
  queues.provider = { postSocialPending: publish, internalPlugs: (): never[] => [], globalPlugs: (): never[] => [] };
});

it('keeps repeating while the repeat is on', async () => {
  await run();
  expect(publish).toHaveBeenCalledTimes(2);
  expect(startChild).toHaveBeenCalledTimes(2);
  expect(startChild.mock.calls[0][1].args[0].postNow).toBe(true);
  expect(row.state).toBe('PUBLISHED');
});

it('sends nothing more once the owner turns the repeat off', async () => {
  // "Just update the post details" saves the post without a repeat, leaves
  // its state alone and does not restart the run
  owner = () => { row.intervalInDays = null; };
  await run();
  expect(publish).toHaveBeenCalledTimes(1);
  expect(row.state).toBe('PUBLISHED');
  expect(row.error).toBeNull();
});

it('sends nothing more once the owner deletes the repeating post', async () => {
  // deleting terminates the run; this is the run that outlived it
  owner = () => { row.deletedAt = new Date(); };
  await run();
  expect(publish).toHaveBeenCalledTimes(1);
  expect(posts.changeState).not.toHaveBeenCalled();
});

it('waits the old interval once when the owner changes it, then follows the new one', async () => {
  owner = () => { row.intervalInDays = 1; };
  await run();
  expect(publish).toHaveBeenCalledTimes(2);
  // scheduling sleep, then the repeat sleeps of the run and of its child
  expect(sleeps).toHaveLength(3);
  expect(Math.round(sleeps[1] / day)).toBe(7);
  expect(Math.round(sleeps[2] / day)).toBe(1);
});

it('still sends a post that was repeating and is now posted again', async () => {
  // "Post now" or republish saves the post back in the queue and restarts
  // the run
  row = { ...row, state: 'QUEUE', intervalInDays: null };
  await run();
  expect(publish).toHaveBeenCalledTimes(1);
  expect(startChild).not.toHaveBeenCalled();
  expect(row.state).toBe('PUBLISHED');
});

it('does not send again a post another run published while this one slept', async () => {
  row.intervalInDays = null;
  sleep.mockImplementation(async () => { row.state = 'PUBLISHED'; });
  await run();
  expect(publish).not.toHaveBeenCalled();
  expect(row.state).toBe('PUBLISHED');
  expect(row.error).toBeNull();
});

it('still records a failure reported with the post it failed', async () => {
  row = { ...row, state: 'PUBLISHED', intervalInDays: null };
  await (queues.main as any).changeState('post', 'ERROR', 'comment failed', [{ ...row }]);
  expect(posts.changeState).toHaveBeenCalledTimes(1);
});

it('does not send a failed repeating post from a run that outlived the failure', async () => {
  // the frozen workflows end a series at its first failure; only a run that
  // was not stopped, or a stale "Already posted", can still reach it
  row = { ...row, state: 'ERROR', error: 'bad body' };
  await run(true);
  expect(publish).not.toHaveBeenCalled();
  expect(posts.changeState).not.toHaveBeenCalled();
  expect(row).toMatchObject({ state: 'ERROR', error: 'bad body' });
});

it('does not send a published post whose interval is not a positive number of days', async () => {
  for (const intervalInDays of [0, -1]) {
    row = { ...row, state: 'PUBLISHED', intervalInDays };
    await run(true);
  }
  expect(publish).not.toHaveBeenCalled();
  expect(row.state).toBe('PUBLISHED');
});

it('leaves a repeating post that went out as it is when a stale run finds it already posted', async () => {
  row = { ...row, state: 'PUBLISHED' };
  await run();
  expect(publish).not.toHaveBeenCalled();
  expect(posts.changeState).not.toHaveBeenCalled();
  expect(row).toMatchObject({ state: 'PUBLISHED', error: null });
  // and its next repeats still go out: this one and the one after it
  await run(true);
  expect(publish).toHaveBeenCalledTimes(2);
});

it('keeps a failed post\'s reason when a stale run finds it already posted', async () => {
  row = { ...row, state: 'ERROR', error: 'bad body' };
  await run();
  expect(posts.changeState).not.toHaveBeenCalled();
  expect(row.error).toBe('bad body');
});

it('decides without reading the channel or its credentials', async () => {
  const read = posts.getPostById;
  posts.getPostById = async () => { throw new Error('cannot decrypt the channel token'); };
  try {
    row = { ...row, state: 'PUBLISHED', intervalInDays: null };
    await expect((queues.main as any).changeState('post', 'ERROR', 'No Post')).resolves.toBeUndefined();
    expect(posts.changeState).not.toHaveBeenCalled();
  } finally {
    posts.getPostById = read;
  }
});

it('throws for a retry, writing nothing, when the state read fails', async () => {
  const read = posts.getPostState;
  posts.getPostState = async () => { throw new Error('database unavailable'); };
  try {
    row = { ...row, state: 'PUBLISHED', intervalInDays: null };
    await expect((queues.main as any).changeState('post', 'ERROR', 'No Post')).rejects.toThrow('database unavailable');
    expect(posts.changeState).not.toHaveBeenCalled();
  } finally {
    posts.getPostState = read;
  }
});
