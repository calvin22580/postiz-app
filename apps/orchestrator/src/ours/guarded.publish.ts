// OURS (2026-12-17): only a completed negative lookup permits fallback.
// Disabling a worker or losing storage must never release an enrolled post.
import type { Integration, Post, PrismaClient } from '@prisma/client';
import type {
  PostDetails,
  PostResponse,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { pageHoldMessage } from '@gitroom/nestjs-libraries/ours/publishing/calendar.intent';
import type { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { dispatching } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { publishPage } from './facebook.publish';
import { keepsWithdrawnState } from './withdrawn.post';
import { waitsForOwner } from './paused.run';

export async function guardedPublish(
  db: PrismaClient,
  integration: Integration,
  posts: Post[],
  mapped: PostDetails[]
): Promise<PostResponse[] | undefined> {
  await dispatching(); // OURS (2026-12-22): never publish twice
  if (integration.providerIdentifier === 'facebook') {
    return publishPage(db, integration, posts, mapped);
  }
}

// Frozen updatePost and "No Post" carry no workspace or revision. Resolve the
// workspace via the worker's internal post-state read. Neither can authorise
// a new write against an approved root.
export async function guardedStatus(
  db: PrismaClient, posts: PostsService, id: string,
  result?: { releaseId: string; releaseURL: string }
) {
  const current = await posts.getPostState(id);
  if (!current) return true;
  if (current.integration.providerIdentifier !== 'facebook') return false;
  const { organizationId } = current;
  const scope = { organizationId, postId: id };
  const intent = await db.oursFacebookIntent.findFirst({
    where: scope, orderBy: { createdAt: 'desc' },
  });
  if (!intent) return false;
  if (!result) return true;
  const row = await db.oursFacebookPublish.findFirst({
    where: { ...scope, saveId: intent.saveId, workflowId: 'post_' + id },
  });
  if (intent.state !== 'CONFIRMED' || !row?.confirmedAt ||
      row.releaseId !== result.releaseId || row.releaseURL !== result.releaseURL ||
      !await db.post.findFirst({
        where: { organizationId, id, group: intent.postGroup, integrationId: intent.integrationId,
          state: 'PUBLISHED', ...result, publishedAt: row.confirmedAt, deletedAt: null },
        select: { id: true },
      })) throw new Error('Publication does not match the confirmed receipt.');
  return true;
}

// V112 supplies its original snapshot with provider failures. A stale run
// must never mark an edited revision, cancelled root or published post ERROR.
export async function recordHeldOutcome(
  db: PrismaClient, posts: PostsService, id: string, body?: (Post & { integration?: Integration })[],
  err?: unknown
) {
  // OURS (2026-12-22): a run that outlived the owner's draft, stopped repeat or failure leaves the post as it is.
  if (await keepsWithdrawnState(posts, id, body, err)) return true;
  // OURS (2026-12-27): nor does a run that found the post paused.
  if (!body && await waitsForOwner(db, id)) return true;
  const root = Array.isArray(body) && body[0];
  if (!root || root.id !== id || !root.organizationId || !root.group || !root.integration) {
    return guardedStatus(db, posts, id);
  }
  if (root.integration.providerIdentifier !== 'facebook') return false;
  const { organizationId, group, integrationId } = root;
  const scope = { organizationId, postId: id };
  const intent = await db.oursFacebookIntent.findFirst({
    where: { ...scope, postGroup: group },
  });
  if (!intent) return !!await db.oursFacebookIntent.findFirst({ where: scope, select: { postId: true } });
  // An earlier sleep can wake after a reschedule and load the new group.
  if (+intent.publishDate > Date.now() || intent.integrationId !== integrationId) return true;
  await db.$transaction(async tx => {
    const held = await tx.oursFacebookIntent.updateMany({
      where: { ...scope, postGroup: group, saveId: intent.saveId, state: { in: ['QUEUED', 'HELD'] } },
      data: { state: 'HELD' },
    });
    if (held.count !== 1) return;
    await tx.post.updateMany({
      where: { organizationId, id, integrationId, group, state: 'QUEUE', releaseId: null,
        releaseURL: null, publishedAt: null, deletedAt: null },
      data: { state: 'ERROR', error: pageHoldMessage },
    });
  });
  return true;
}
