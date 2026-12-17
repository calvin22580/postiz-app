// OURS (2026-12-17): only a completed negative lookup permits fallback.
// Disabling a worker or losing storage must never release an enrolled post.
import type { Integration, Post, PrismaClient } from '@prisma/client';
import type {
  PostDetails,
  PostResponse,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { publishPage } from './facebook.publish';

export async function guardedPublish(
  db: PrismaClient,
  integration: Integration,
  posts: Post[],
  mapped: PostDetails[]
): Promise<PostResponse[] | undefined> {
  if (integration.providerIdentifier === 'facebook') {
    return publishPage(db, integration, posts, mapped);
  }
}

// V112 supplies its original snapshot with provider failures. A stale run
// must never mark an edited revision, cancelled root or published post ERROR.
export async function recordHeldOutcome(db: PrismaClient, id: string, body?: (Post & { integration?: Integration })[]) {
  const root = Array.isArray(body) && body[0];
  if (!root || root.id !== id || !root.organizationId || !root.group ||
      root.integration?.providerIdentifier !== 'facebook') return false;
  const { organizationId, group } = root;
  const key = { organizationId, postId: id, postGroup: group };
  const intent = await db.oursFacebookIntent.findFirst({ where: key });
  if (!intent) return false;
  // An earlier sleep can wake after a reschedule and load the new group.
  if (+intent.publishDate > Date.now()) return true;
  await db.$transaction(async tx => {
    await tx.oursFacebookIntent.updateMany({ where: { ...key, state: 'QUEUED' }, data: { state: 'HELD' } });
    await tx.post.updateMany({
      where: { organizationId, id, group, state: 'QUEUE', releaseId: null, deletedAt: null },
      data: { state: 'ERROR', error: 'Publishing is on hold. Check the Facebook Page and contact support before posting again.' },
    });
  });
  return true;
}
