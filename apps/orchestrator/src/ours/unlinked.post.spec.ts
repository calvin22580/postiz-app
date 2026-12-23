// OURS (2026-12-16): run the frozen workflow with separate activity queues.
import { beforeEach, expect, it, vi } from 'vitest';
import { ActivityFailure, RetryState } from '@temporalio/common';
import type { Integration, Post } from '@prisma/client';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { PostActivity } from '../activities/post.activity';
import { postWorkflowV112 } from '../workflows/post-workflows/post.workflow.v1.1.2';
import { postWorkflowV113 } from '../workflows/post-workflows/post.workflow.v1.1.3';
import { publishedWithoutMediaIdNote } from '@gitroom/nestjs-libraries/ours/instagram/instagram.recovery';

const queues = vi.hoisted(() => ({ main: {}, provider: {} }));
vi.mock('@temporalio/workflow', async () => ({
  ...await import('@temporalio/common'),
  defineSignal: vi.fn(), setHandler: vi.fn(), sleep: vi.fn(),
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
  Context: { current: () => ({ info: { workflowExecution: { workflowId: 'post_parent', runId: 'run' }, workflowType: 'postWorkflowV113' } }) },
}));
const sends = {
  post: { findUnique: async () => ({ organizationId: 'org' }) },
  oursPostSend: { findMany: async (): Promise<object[]> => [], updateMany: async () => ({ count: 0 }) },
};

const parent = {
  id: 'parent', organizationId: 'org', integrationId: 'channel', group: 'thread',
  integration: { providerIdentifier: 'example', organizationId: 'org' }, state: 'QUEUE',
};
const comments = [{ id: 'child' }, { id: 'reply' }];
const published = { ...parent, state: 'PUBLISHED', releaseId: '', releaseURL: '' };
const db = { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() };
const repository = new PostsRepository(
  { model: { post: db } } as any, null!, null!, null!, null!, null!, null!
);
const webhooks = { getWebhooks: vi.fn() };
const activity = new PostActivity(
  repository as any, null!, null!, null!, null!, webhooks as any, null!, null!
);
Object.assign(activity, { publishDb: sends });
const publish = vi.fn();
const comment = vi.fn();
const run = () => postWorkflowV112({ taskQueue: 'provider', organizationId: 'org', postId: 'parent' });
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(repository, 'getPostState').mockResolvedValue(published as any); // OURS (2026-12-17): unrelated status lookup
  db.findUnique.mockResolvedValue(published);
  db.update.mockResolvedValue(published);
  db.updateMany.mockResolvedValue({ count: 2 });
  publish.mockResolvedValue([{ postId: '', releaseURL: '', status: 'success' }]);
  comment.mockImplementation(async (...args: Parameters<PostActivity['postComment']>) => {
    try {
      return await activity.postComment(...args);
    } catch (err) {
      throw new ActivityFailure('failed', 'postComment', '1', RetryState.NON_RETRYABLE_FAILURE, undefined, err as Error);
    }
  });
  queues.provider = { postSocialPending: publish, postComment: comment };
  queues.main = {
    getPost: () => parent, getPostsList: () => [parent, ...comments],
    isCommentable: () => true, inAppNotification: vi.fn(),
    updatePost: activity.updatePost.bind(activity),
    changeState: (id: string, state: 'ERROR', err: unknown, body: Post[]) =>
      activity.changeState(id, state, wire(err), wire(body)),
  };
});

it('never gives even a pre-upgrade updatePost a successful result for an unsent comment', async () => {
  const oldUpdate = vi.fn();
  await expect(activity.postComment('', undefined, {} as Integration, comments as Post[])
    .then(results => results.forEach(r => oldUpdate(r.id, r.postId, r.releaseURL))))
    .rejects.toMatchObject({ type: 'bad_body', nonRetryable: true });
  expect(oldUpdate).not.toHaveBeenCalled();
  await activity.sendWebhooks('', 'org', 'channel');
  expect(webhooks.getWebhooks).not.toHaveBeenCalled();
});

it('V112 records the unsent thread once, retaining the live parent', async () => {
  expect(await run()).toBe(false);
  expect(publish).toHaveBeenCalledTimes(1);
  expect(comment).toHaveBeenCalledTimes(1);
  expect(db.update).toHaveBeenCalledTimes(1);
  expect(db.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining({
      organizationId: 'org', group: 'thread', integrationId: 'channel',
      id: { in: ['child', 'reply'] }, parentPostId: { not: null }, state: 'QUEUE',
    }),
    data: { state: 'ERROR', error: expect.stringContaining('comment') },
  });
});

// OURS (2026-12-19): V113 skips the comments itself; the provider's note tells the owner.
it('V113 keeps the live parent, sends no comment and passes the note to the owner', async () => {
  publish.mockResolvedValue([{ postId: '', releaseURL: '', status: 'success', note: publishedWithoutMediaIdNote }]);
  const setPostNote = vi.fn().mockResolvedValue(true);
  const sendWebhooks = vi.fn();
  Object.assign(queues.main, { getPostsList: () => [{ ...parent, settings: '{}', integration: { ...parent.integration, id: 'channel' } }, ...comments], setPostNote, sendWebhooks });
  Object.assign(queues.provider, { internalPlugs: () => [], globalPlugs: () => [] });
  await postWorkflowV113({ taskQueue: 'provider', organizationId: 'org', postId: 'parent' });
  expect(publish).toHaveBeenCalledTimes(1);
  expect(comment).not.toHaveBeenCalled();
  expect(db.update).toHaveBeenCalledTimes(1);
  expect(db.update.mock.calls[0][0].data).toMatchObject({ state: 'PUBLISHED', releaseId: '' });
  expect(setPostNote).toHaveBeenCalledExactlyOnceWith('parent', publishedWithoutMediaIdNote);
  expect(vi.mocked(queues.main as any).inAppNotification).toHaveBeenCalledWith(
    'org', expect.stringContaining('A note about your post'), publishedWithoutMediaIdNote, true, false, 'info'
  );
  expect(sendWebhooks).toHaveBeenCalledWith('parent', 'org', 'channel');
});

it('surfaces exhausted comment storage errors without a parent ERROR or republication', async () => {
  db.updateMany.mockRejectedValue(new Error('storage unavailable'));
  await expect(run()).rejects.toThrow('storage unavailable');
  expect(publish).toHaveBeenCalledTimes(1);
  expect(db.update).toHaveBeenCalledTimes(1);
  expect(db.update).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: 'parent' }, data: expect.objectContaining({ state: 'PUBLISHED' }),
  }));
});

it('consumes an in-flight 211ef03d result and protects the parent after exhausted updatePost retries', async () => {
  comment.mockResolvedValue([{ postId: 'skipped-comment:child', releaseURL: '', status: 'skipped' }]);
  db.update.mockResolvedValueOnce(published).mockRejectedValue(new Error('write failed'));
  const updatePost = vi.fn(async (...args: Parameters<PostActivity['updatePost']>) => {
    try {
      return await activity.updatePost(...args);
    } catch (err) {
      throw new ActivityFailure('failed', 'updatePost', '2', RetryState.MAXIMUM_ATTEMPTS_REACHED, undefined, err as Error);
    }
  });
  Object.assign(queues.main, { updatePost });
  expect(await run()).toBe(false);
  expect(db.update).toHaveBeenCalledTimes(2);
  expect(db.update.mock.calls[1][0].data.state).toBe('ERROR');
  expect(db.updateMany).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledTimes(1);
});

it('preserves ordinary provider IDs and failures and never masks failed parent writes', async () => {
  await activity.updatePost('child', 'real-id', '');
  expect(db.update.mock.calls[0][0].data.releaseId).toBe('real-id');
  db.findUnique.mockResolvedValue(null);
  await activity.changeState('parent', 'ERROR', { activityType: 'updatePost' }, [parent, ...comments]);
  expect(db.update.mock.calls[1][0].data.state).toBe('ERROR');
  expect(db.updateMany).not.toHaveBeenCalled();
});

it('accepts a real comment from a legacy provider on the upgraded main queue', async () => {
  await activity.updatePost('child', 'provider-id', 'https://example.invalid/comment');
  expect(db.update).toHaveBeenCalledWith({
    where: { id: 'child' },
    data: expect.objectContaining({ state: 'PUBLISHED', releaseId: 'provider-id' }),
  });
  expect(db.findUnique).not.toHaveBeenCalled();
});

it('can roll back the provider queue to a recorded skip without saving its ID', async () => {
  await activity.updatePost('child', 'skipped-comment:child', '');
  expect(db.update).toHaveBeenCalledWith({
    where: { id: 'child' },
    data: { state: 'ERROR', error: expect.stringContaining('comment') },
    include: expect.any(Object),
  });
});

it('does not turn a failed repeat into a success based on its previous publication', async () => {
  const publishedAt = '2026-12-01T15:00:00Z';
  db.findUnique.mockResolvedValue(null);
  await activity.changeState('parent', 'ERROR', { activityType: 'updatePost' },
    [{ ...parent, publishedAt }, ...comments]);
  expect(db.findUnique.mock.calls[0][0].where).toMatchObject({
    organizationId: 'org', id: 'parent', state: 'PUBLISHED', releaseId: '',
    publishedAt: { gt: new Date(publishedAt) },
  });
  expect(db.update.mock.calls[0][0].data.state).toBe('ERROR');
  expect(db.updateMany).not.toHaveBeenCalled();
});
