// OURS (2026-12-22): a run can outlive the owner's decision. Saving with
// "Just update the post details" does not restart the run, and the frozen
// workflows start their repeat child with postNow, which skips the queue check.
// So the activities decide from the post as it is now, never from the run.
import type { Post } from '@prisma/client';
import type { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';

// Nothing is left to send for a post put back to draft, or for one that is no
// longer waiting in the queue and no longer repeats: the owner turned its
// repeat off, or another run already sent it. "Post now" and republishing put
// the post back in the queue, so they still send.
export const withdrawn = (root: Pick<Post, 'state' | 'intervalInDays'>) =>
  root.state === 'DRAFT' || (root.state !== 'QUEUE' && !root.intervalInDays);

// The run that found nothing to send reports "No Post" with no post attached.
// It must not mark a withdrawn post failed: a draft stays a draft, and a post
// that went out stays published. Failures reported with the post they failed
// are still recorded.
export async function keepsWithdrawnState(
  posts: PostsService, id: string, body?: unknown
) {
  const current = await posts.getPostState(id);
  if (current?.state === 'DRAFT') return true;
  if (!current || body || current.state === 'QUEUE') return false;
  const root = await posts.getPostById(id, current.organizationId);
  return !!root && withdrawn(root);
}
