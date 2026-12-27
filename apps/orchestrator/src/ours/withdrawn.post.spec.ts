// OURS (2026-12-21): the owner puts a scheduled post back to draft, but its run
// is still asleep because stopping it failed. Run the frozen workflow against
// the real activities: nothing may be sent and the draft must stay a draft.
import { beforeEach, expect, it, vi } from 'vitest';
import { ActivityFailure, ApplicationFailure, RetryState } from '@temporalio/common';
import { PostWithdrawn } from '@gitroom/nestjs-libraries/ours/publishing/send.errors';
import { PostActivity } from '../activities/post.activity';
import { postWorkflowV113 } from '../workflows/post-workflows/post.workflow.v1.1.3';

const { queues, sleep } = vi.hoisted(() => ({ queues: { main: {}, provider: {} }, sleep: vi.fn() }));
vi.mock('@temporalio/workflow', async () => ({
  ...await import('@temporalio/common'),
  defineSignal: vi.fn(), setHandler: vi.fn(), sleep, startChild: vi.fn(),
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
let pauses: object[] = [];
const startNext = vi.fn();
const sends = {
  post: { findUnique: async () => ({ ...row }), updateMany: async ({ data }: any) => { Object.assign(row, data); return { count: 1 }; } },
  oursPostSend: { findMany: async (): Promise<object[]> => [], findFirst: async (): Promise<object> => null!, updateMany: async () => ({ count: 0 }), deleteMany: async () => ({ count: 0 }) },
  oursPostPause: { findMany: async () => pauses, updateMany: async () => ({ count: 0 }) },
  $transaction: async (run: (tx: unknown) => unknown) => run(sends),
};

const post = {
  id: 'post', organizationId: 'org', integrationId: 'channel', group: 'group', settings: '{}',
  publishDate: new Date(), state: 'QUEUE',
  integration: { id: 'channel', providerIdentifier: 'example', organizationId: 'org' },
};
let row = { ...post };
const posts = {
  getPostById: async () => ({ ...row }),
  getPostsRecursively: async () => [{ ...row }],
  getPostState: async () => ({ ...row }),
  changeState: vi.fn(async (_id: string, state: string) => { row.state = state; }),
  updatePost: vi.fn(async () => { row.state = 'PUBLISHED'; }),
};
const publish = vi.fn();
const run = (postNow = false) =>
  postWorkflowV113({ taskQueue: 'provider', organizationId: 'org', postId: 'post', postNow });

beforeEach(() => {
  vi.resetAllMocks();
  pauses = [];
  row = { ...post };
  posts.changeState.mockImplementation(async (_id, state) => { row.state = state; });
  posts.updatePost.mockImplementation(async () => { row.state = 'PUBLISHED'; });
  publish.mockResolvedValue([{ postId: 'live', releaseURL: 'https://example.invalid/live', status: 'success' }]);
  const activity = new PostActivity(posts as any, null!, null!, null!, null!, null!, { client: { getRawClient: () => ({ workflow: { start: startNext } }) } } as any, null!);
  Object.assign(activity, { publishDb: sends });
  queues.main = {
    getPost: activity.getPost.bind(activity),
    getPostsList: activity.getPostsList.bind(activity),
    changeState: activity.changeState.bind(activity),
    updatePost: activity.updatePost.bind(activity),
    inAppNotification: vi.fn(), sendWebhooks: vi.fn(),
  };
  queues.provider = { postSocialPending: publish, internalPlugs: () => [], globalPlugs: () => [] };
});

it('sends a post that is still scheduled when its run wakes', async () => {
  await run();
  expect(publish).toHaveBeenCalledTimes(1);
  expect(row.state).toBe('PUBLISHED');
});

it('does not send a post put back to draft while its run slept', async () => {
  sleep.mockImplementation(async () => { row.state = 'DRAFT'; });
  await run();
  expect(publish).not.toHaveBeenCalled();
  expect(row.state).toBe('DRAFT');
});

it('leaves the draft alone when it was put back before its run first read it', async () => {
  row.state = 'DRAFT';
  await run();
  expect(publish).not.toHaveBeenCalled();
  expect(row.state).toBe('DRAFT');
});

it('repeats a published post, but not one put back to draft', async () => {
  row = { ...row, state: 'PUBLISHED', intervalInDays: 7 } as typeof row;
  await run(true);
  expect(publish).toHaveBeenCalledTimes(1);
  row.state = 'DRAFT';
  await run(true);
  expect(publish).toHaveBeenCalledTimes(1);
  expect(row.state).toBe('DRAFT');
});

it('still marks a scheduled post that cannot be loaded as failed', async () => {
  queues.main = { ...queues.main, getPostsList: () => [] };
  await run();
  expect(publish).not.toHaveBeenCalled();
  expect(row.state).toBe('ERROR');
});

it('leaves a post saved again as an old run was about to send it to its new run', async () => {
  const fails = (details: unknown[]) => publish.mockImplementation(async () => {
    const { message } = new PostWithdrawn('example');
    throw new ActivityFailure('failed', 'postSocialPending', '1', RetryState.NON_RETRYABLE_FAILURE, 'worker',
      ApplicationFailure.create({ message, type: 'bad_body', nonRetryable: true, details }));
  });
  // as Temporal hands it to the activity
  const { changeState } = queues.main as any;
  Object.assign(queues.main, { changeState: (id: string, state: string, err: any, body: any) =>
    changeState(id, state, JSON.parse(JSON.stringify(err)), body) });
  fails(new PostWithdrawn('example').details!);
  await run();
  expect(row.state).toBe('QUEUE');
  fails([]);
  await run();
  expect(row.state).toBe('ERROR');
});

// OURS (2026-12-27): the owner paused their posts (paused.run.ts).
it('keeps a paused post in the queue, and a repeating one going', async () => {
  pauses = [{ id: 'pause', channelId: null, startedAt: new Date(0), endedAt: null }];
  await run();
  expect(row.state).toBe('QUEUE');
  row = { ...row, state: 'PUBLISHED', intervalInDays: 7 } as typeof row;
  await run(true);
  // its next run starts, and it stays as it was
  expect(row.state).toBe('PUBLISHED');
  expect(startNext).toHaveBeenCalledTimes(1);
  expect(publish).not.toHaveBeenCalled();
});
