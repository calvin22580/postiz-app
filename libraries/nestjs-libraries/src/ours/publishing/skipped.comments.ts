// OURS (2026-12-16): the frozen workflows report comment failures against
// the root, passing the original thread and a JSON-encoded ActivityFailure.
import type { Post, Prisma } from '@prisma/client';

export const skippedCommentsMessage =
  'The post was published without an ID, so its comments were not sent.';

export async function recordSkippedComments(
  db: Pick<Prisma.TransactionClient, 'post'>,
  id: string,
  failure: { activityType?: string } | undefined,
  thread: Post[] | undefined
) {
  // updatePost also covers a failed write for an old skipped-comment result.
  if (failure?.activityType !== 'postComment' && failure?.activityType !== 'updatePost') return;
  if (!Array.isArray(thread) || thread.length < 2 || thread[0]?.id !== id) return;
  const [{ organizationId, group, integrationId, publishedAt }, ...comments] = thread;
  if (!organizationId || !group || !integrationId) return;

  const scope = { organizationId, group, integrationId, deletedAt: null };
  const parent = await db.post.findUnique({
    where: {
      ...scope, id, parentPostId: null, state: 'PUBLISHED', releaseId: '',
      // A failed repeat's root write can leave an earlier occurrence on file.
      ...(publishedAt ? { publishedAt: { gt: new Date(publishedAt) } } : {}),
    },
    include: { integration: { select: { providerIdentifier: true } } },
  });
  if (!parent) return;

  // One idempotent write. Never fall back to failing the root on a DB error.
  await db.post.updateMany({
    where: {
      ...scope, id: { in: comments.map(comment => comment.id) },
      parentPostId: { not: null }, state: 'QUEUE',
    },
    data: { state: 'ERROR', error: skippedCommentsMessage },
  });
  return parent;
}
