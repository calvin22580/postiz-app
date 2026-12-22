// OURS (2026-12-22): what a run finds when it wakes. After an outage a post
// could go out at its old time though the owner had moved it, or days late
// without a word, or never. Now a moved post waits for its new time, and a
// post more than two hours late is held back and the owner is told.
import { Context } from '@temporalio/activity';
import type { Post, PrismaClient } from '@prisma/client';
import type { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import type { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { movedLater } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { LATE_MS, missedMessage, POST_WORKFLOW } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { withdrawn } from './withdrawn.post';
import { nameThePost } from './delivery.notice';

type Root = Pick<Post, 'id' | 'organizationId' | 'state' | 'intervalInDays' | 'publishDate' | 'updatedAt' | 'content'>;

const DAY = 24 * 60 * 60 * 1000;

// A date the owner has only just saved is a decision, however old it is. A
// repeating post waits for its next date instead (reanchorInterval).
const missed = ({ state, intervalInDays, publishDate, updatedAt }: Root) =>
  state === 'QUEUE' && !intervalInDays &&
  Date.now() - Math.max(+new Date(publishDate), +new Date(updatedAt || 0)) > LATE_MS;

async function holdBack(posts: PostsService, notifications: NotificationService, root: Root) {
  await posts.changeState(root.id, 'ERROR', missedMessage, [root]);
  await notifications.inAppNotification(
    root.organizationId, 'Your post didn’t go out', nameThePost(missedMessage, root.content), true, false, 'fail'
  );
}

const carriesOn = () => {
  try {
    return Context.current().info.workflowType === POST_WORKFLOW;
  } catch {
    return false;
  }
};

// Read by every workflow version just before it sends.
export async function leaveUnsent(posts: PostsService, notifications: NotificationService, root: Root) {
  if (withdrawn(root, carriesOn()) || movedLater(root)) return true;
  if (!missed(root)) return false;
  await holdBack(posts, notifications, root);
  return true;
}

// A repeating post keeps its first date, so the hourly search, which reaches
// back two days, can't see one whose run was lost. Its run waits for the next
// date, and one that is already waiting takes no notice.
export const waitingRepeats = (db: PrismaClient) => db.post.findMany({
  where: {
    state: 'QUEUE', deletedAt: null, parentPostId: null, intervalInDays: { gt: 0 },
    integration: { refreshNeeded: false, inBetweenSteps: false, disabled: false, deletedAt: null },
    publishDate: { lt: new Date(Date.now() - 2 * DAY) },
  },
  select: { id: true, organizationId: true, publishDate: true, integration: { select: { providerIdentifier: true } } },
});

// The same for any other post: it was never sent and nobody was told.
export async function holdBackForgotten(db: PrismaClient, posts: PostsService, notifications: NotificationService) {
  const forgotten = await db.post.findMany({
    where: {
      state: 'QUEUE', deletedAt: null, parentPostId: null, integration: { deletedAt: null },
      OR: [{ intervalInDays: null }, { intervalInDays: 0 }],
      publishDate: { gte: new Date(Date.now() - 7 * DAY), lt: new Date(Date.now() - 2 * DAY) },
    },
    select: {
      id: true, organizationId: true, state: true, intervalInDays: true, publishDate: true, updatedAt: true, content: true,
    },
  });
  for (const root of forgotten) {
    if (missed(root)) await holdBack(posts, notifications, root);
  }
}
