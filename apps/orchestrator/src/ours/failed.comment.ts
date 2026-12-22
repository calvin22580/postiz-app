// OURS (2026-12-22): the frozen workflows report every failure against the
// first post, also when that post went out in this run and only a comment
// failed. Marked failed, a live post invites the owner to post it again.
import { Context } from '@temporalio/activity';
import type { Post, PrismaClient } from '@prisma/client';
import type { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { settleOpen } from '@gitroom/nestjs-libraries/ours/publishing/post.send';

// True when this failure is recorded where it belongs.
export async function recordRunFailure(
  db: PrismaClient, posts: PostsService, id: string, err?: any, thread?: Post[]
) {
  const { workflowId } = Context.current().info.workflowExecution;
  const current = await posts.getPostState(id);
  if (!current) return false;
  const { organizationId } = current;
  // Whatever was still open is settled now: the owner may change the post.
  await settleOpen(db, organizationId, workflowId);
  const sends = await db.oursPostSend.findMany({
    where: { organizationId, workflowId, state: 'SENT' }, select: { postId: true, releaseId: true, releaseURL: true },
  });
  const sent = (postId: string) => sends.find((send) => send.postId === postId);
  const live = sent(id);
  // Live, but the platform refused a part of it, such as the cover picture
  // (PublishedWithError): upstream shows that on the post, with its link.
  if (!live || (err?.activityType !== 'postComment' && err?.cause?.type === 'bad_body')) return false;
  if (current.state === 'QUEUE') await posts.updatePost(id, live.releaseId || '', live.releaseURL || '');
  for (const comment of Array.isArray(thread) ? thread : []) {
    if (comment.id !== id && !sent(comment.id)) await posts.changeState(comment.id, 'ERROR', err, [comment]);
  }
  return true;
}
