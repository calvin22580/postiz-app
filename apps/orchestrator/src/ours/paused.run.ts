// OURS (2026-12-27): what a run does when its post is paused
// (ours/publishing/paused.posts.ts). It ends, and the post stays in the queue.
import { Context } from '@temporalio/activity';
import { WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import { TypedSearchAttributes } from '@temporalio/common';
import type { Integration, Post, PrismaClient } from '@prisma/client';
import type { TemporalService } from 'nestjs-temporal-core';
import { organizationId as organizationIdSearchParam, postId as postIdSearchParam } from '@gitroom/nestjs-libraries/temporal/temporal.search.attribute';
import type { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { BadBody } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { lastSend } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { heldByPause, nextDate, PAUSED_COMMENT_MESSAGE, pausedNow } from '@gitroom/nestjs-libraries/ours/publishing/paused.posts';
import { POST_WORKFLOW } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { nameThePost } from './delivery.notice';

type Temporal = Pick<TemporalService, 'client'>;
type Root = Pick<
  Post, 'id' | 'organizationId' | 'integrationId' | 'state' | 'publishDate' | 'createdAt' | 'updatedAt' | 'intervalInDays' | 'content'
> & { integration?: { providerIdentifier: string } };

// Read by every workflow version just before it sends.
export async function holdForPause(db: PrismaClient, notifications: NotificationService, temporal: Temporal, root: Root) {
  const pause = await heldByPause(db, root);
  if (!pause) return false;
  const { id, organizationId, intervalInDays, content } = root;
  // The platform was already asked: the run goes on and reads how that ended.
  const { workflowId } = Context.current().info.workflowExecution;
  const asked = await db.oursPostSend.findFirst({
    where: { organizationId, workflowId, postId: id, state: { not: 'PREPARING' } }, select: { id: true },
  });
  if (asked) return false;
  if ((intervalInDays ?? 0) > 0) {
    // The hourly search gives one still in the queue a run for its next date.
    // A series that has begun would end here, so its next run starts now.
    if (root.state !== 'QUEUE') await startNext(temporal, root);
    return true;
  }
  if (!pause.endedAt) await tellOnce(db, notifications, pause.id, organizationId, content);
  return true;
}

// As the workflow starts its own next run, which this one doesn't get to.
async function startNext(temporal: Temporal, root: Root) {
  const { id: postId, organizationId } = root;
  const dueAt = nextDate(root);
  try {
    await temporal.client.getRawClient()!.workflow.start(POST_WORKFLOW, {
      // the same one when this is asked twice
      workflowId: `post_${postId}_${dueAt}`,
      taskQueue: 'main',
      // it sends as soon as it runs
      startDelay: Math.max(0, dueAt - Date.now()),
      args: [{ taskQueue: root.integration!.providerIdentifier.split('-')[0].toLowerCase(), postId, organizationId, dueAt }],
      typedSearchAttributes: new TypedSearchAttributes([
        { key: postIdSearchParam, value: postId },
        { key: organizationIdSearchParam, value: organizationId },
      ]),
    });
  } catch (err) {
    if (!(err instanceof WorkflowExecutionAlreadyStartedError)) throw err;
  }
}

// One notice for each pause, however many posts wait. It never stops the run.
async function tellOnce(
  db: PrismaClient, notifications: NotificationService, id: string, organizationId: string, content: string
) {
  try {
    const { count } = await db.oursPostPause.updateMany({ where: { id, organizationId, toldAt: null }, data: { toldAt: new Date() } });
    if (count) await notifications.inAppNotification(
      organizationId, 'A post is waiting because your posts are paused',
      nameThePost('Its time has come, but nothing goes out while your posts are paused. When you start them again in the calendar, you can choose a new time for it.', content),
      true, false, 'info'
    );
  } catch (err) {
    console.error(`Could not tell the owner about a paused post: ${(err as Error)?.message}`);
  }
}

// Its time has come and a pause holds it. One the platform was already asked
// about isn't waiting: its run finds out how that ended.
export async function waitsForOwner(db: PrismaClient, id: string) {
  const post = await db.post.findUnique({
    where: { id, deletedAt: null },
    select: {
      state: true, organizationId: true, integrationId: true, publishDate: true, createdAt: true, updatedAt: true, intervalInDays: true,
    },
  });
  const repeats = (post?.intervalInDays ?? 0) > 0;
  if (!post || post.state === 'DRAFT' || (post.state !== 'QUEUE' && !repeats)) return false;
  if (+post.publishDate > Date.now() || !await heldByPause(db, post)) return false;
  return repeats || !await lastSend(db, post.organizationId, id);
}

// A comment with a delay of its own. One without goes out with its post.
export async function requireUnpausedComment(
  db: PrismaClient, { organizationId, id, providerIdentifier }: Integration, comment: Pick<Post, 'delay'>
) {
  if (comment.delay && await pausedNow(db, organizationId, id)) {
    throw new BadBody(providerIdentifier, '{}', '{}', PAUSED_COMMENT_MESSAGE);
  }
}

// An automatic repost or comment by a paused channel is left out.
export { pausedNow };
export async function pausedPlug(db: PrismaClient, plugId: string) {
  const plug = await db.plugs.findUnique({ where: { id: plugId }, select: { organizationId: true, integrationId: true } });
  return !!plug && pausedNow(db, plug.organizationId, plug.integrationId);
}
