// OURS (2026-12-16): exercise the activity boundary without a Temporal worker.
import { expect, it, vi } from 'vitest';
import type { Integration, Post } from '@prisma/client';
import { PostActivity } from '../activities/post.activity';

vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {}, NotificationType: String }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service', () => ({ WebhooksService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));

it('keeps the live parent published, fails only the skipped comment and avoids ambiguous webhooks', async () => {
  const posts = { updatePost: vi.fn(), changeState: vi.fn() };
  const webhooks = { getWebhooks: vi.fn() };
  const activity = new PostActivity(
    posts as any, null!, null!, null!, null!, webhooks as any, null!, null!
  );
  await activity.updatePost('parent', '', '');
  const [result] = await activity.postComment('', undefined, {} as Integration, [{ id: 'child' } as Post]);
  // The workflow always forwards each result to updatePost, even if skipped.
  expect(result.status).toBe('skipped');
  await activity.updatePost('child', result.postId, result.releaseURL);
  expect(posts.updatePost.mock.calls).toEqual([['parent', '', '']]);
  expect(posts.changeState.mock.calls).toEqual([['child', 'ERROR', expect.stringContaining('comment')]]);
  await activity.sendWebhooks('', 'org', 'channel');
  expect(webhooks.getWebhooks).not.toHaveBeenCalled();
});
