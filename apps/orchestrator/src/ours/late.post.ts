// OURS (2026-12-22): what a run finds when it wakes. After an outage a post
// could go out at its old time though the owner had moved it, or days late
// without a word, or never. Now a moved post waits for its new time, and a
// post more than two hours late is held back and the owner is told.
import { Context } from '@temporalio/activity';
import type { Post, PrismaClient } from '@prisma/client';
import type { TemporalService } from 'nestjs-temporal-core';
import type { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { lastSend, movedLater } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { LostAnswer } from '@gitroom/nestjs-libraries/ours/publishing/send.errors';
import { isOurWorkflow, LATE_MS, missedMessage } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';
import { withdrawn } from './withdrawn.post';
import { nameThePost } from './delivery.notice';
import { holdForPause, waitsForOwner } from './paused.run';

type Root = Pick<Post, 'id' | 'organizationId' | 'state' | 'intervalInDays' | 'publishDate' | 'updatedAt' | 'content'>;
type Saved = Pick<Post, 'integrationId' | 'createdAt'>;

const DAY = 24 * 60 * 60 * 1000;

// A date the owner has only just saved is a decision, however old it is. A
// repeating post waits for its next date instead (reanchorInterval).
const missed = ({ state, intervalInDays, publishDate, updatedAt }: Root) =>
  state === 'QUEUE' && !intervalInDays &&
  Date.now() - Math.max(+new Date(publishDate), +new Date(updatedAt || 0)) > LATE_MS;

// The owner is told first: once the post is marked failed nothing finds it
// again. What they save meanwhile stands: false, and the post isn't held back.
// So what they are told has to be true of that post as well.
async function holdBack(
  db: PrismaClient, notifications: NotificationService, { id, organizationId, updatedAt, content }: Root, platform: string,
  [subject, message, error] = ['Your post didn’t go out', missedMessage, missedMessage]
) {
  await notifications.inAppNotification(
    organizationId, subject, nameThePost(message, content), true, false, 'fail'
  );
  const { count } = await db.post.updateMany({
    where: { id, organizationId, state: 'QUEUE', updatedAt, deletedAt: null }, data: { state: 'ERROR', error },
  });
  // for the admin's list of failures, as PostsRepository.changeState does
  if (count) await db.errors.create({ data: { message: error, organizationId, platform, postId: id } }).catch(() => {});
  return count > 0;
}

const carriesOn = () => {
  try {
    return isOurWorkflow(Context.current().info.workflowType);
  } catch {
    return false;
  }
};

// Read by every workflow version just before it sends.
export async function leaveUnsent(
  db: PrismaClient, notifications: NotificationService, temporal: Pick<TemporalService, 'client'>, root: Root & Saved & { integration?: { providerIdentifier: string } }
) {
  if (withdrawn(root, carriesOn()) || movedLater(root)) return true;
  if (await holdForPause(db, notifications, temporal, root)) return true;
  if (!missed(root)) return false;
  // The platform was already asked, before the outage: the run goes on and
  // reads how that ended (post.send.ts).
  if (await lastSend(db, root.organizationId, root.id)) return false;
  if (await holdBack(db, notifications, root, root.integration?.providerIdentifier || '') || !carriesOn()) return true;
  // Changed just now, by the owner or by the hourly search: our own workflow
  // tries this again in a moment and finds the post as it is then.
  throw new Error('The post was changed while it was being held back');
}

// The hourly search ends for good when it fails three times
// (missingPostWorkflow), so an outage or one bad post must never do that.
export const keepSearching = (search: () => Promise<void>) => search().catch((err) => {
  if (Context.current().info.attempt < 3) throw err;
  console.error(`The hourly search for missing posts failed: ${err?.message}`);
});
export const skipBadPost = (postId: string, err: any) =>
  console.error(`The hourly search could not handle post ${postId}: ${err?.message}`);

// A repeating post keeps its first date, so the hourly search, which reaches
// back two days, can't see one whose run was lost. Its new run waits for the
// next date. One that is already waiting reads the post again and waits on.
export const waitingRepeats = (db: PrismaClient) => db.post.findMany({
  where: {
    state: 'QUEUE', deletedAt: null, parentPostId: null, intervalInDays: { gt: 0 },
    integration: { refreshNeeded: false, inBetweenSteps: false, disabled: false, deletedAt: null },
    publishDate: { lt: new Date(Date.now() - 2 * DAY) },
  },
  select: {
    id: true, organizationId: true, publishDate: true, intervalInDays: true,
    integration: { select: { providerIdentifier: true } },
  },
});

// The same for any other post: it was never sent and nobody was told.
export async function holdBackForgotten(db: PrismaClient, notifications: NotificationService) {
  const forgotten = await db.post.findMany({
    where: {
      state: 'QUEUE', deletedAt: null, parentPostId: null, integration: { deletedAt: null },
      OR: [{ intervalInDays: null }, { intervalInDays: 0 }],
      publishDate: { gte: new Date(Date.now() - 7 * DAY), lt: new Date(Date.now() - 2 * DAY) },
    },
    select: {
      id: true, organizationId: true, state: true, intervalInDays: true, publishDate: true, updatedAt: true, content: true,
      integration: { select: { providerIdentifier: true } },
    },
  });
  for (const root of forgotten.filter(missed)) {
    const { id, organizationId, updatedAt, integration: { providerIdentifier } } = root;
    try {
      const sent = await lastSend(db, organizationId, id);
      if (await waitsForOwner(db, id)) continue;
      // as PostsRepository.updatePost does, unless the owner saved it meanwhile
      if (sent?.state === 'SENT') await db.post.updateMany({
        where: { id, organizationId, state: 'QUEUE', updatedAt, deletedAt: null },
        data: { state: 'PUBLISHED', releaseId: sent.releaseId || '', releaseURL: sent.releaseURL || '', publishedAt: new Date() },
      });
      else if (!sent) await holdBack(db, notifications, root, providerIdentifier);
      else await holdBack(db, notifications, root, providerIdentifier, [
        'Check your post', new LostAnswer(providerIdentifier).message, 'Could not confirm the post status',
      ]);
    } catch (err) {
      skipBadPost(id, err);
    }
  }
}
