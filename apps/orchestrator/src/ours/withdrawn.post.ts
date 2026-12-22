// OURS (2026-12-22): a run can outlive the owner's decision. Saving with
// "Just update the post details" does not restart the run, and the frozen
// workflows start their repeat child with postNow, which skips the queue check.
// So the activities decide from the post as it is now, never from the run.
import type { Post } from '@prisma/client';
import type { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { movedLater } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { sendOutcome } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';

// Something is left to send only for a post waiting in the queue, or for a
// published post that still repeats. Nothing is left for a draft, for a post
// whose repeat the owner turned off, or for a failed post: the frozen
// workflows end a series at its first failure, and the owner's retry puts the
// post back in the queue. "Post now" and republishing do too, so they still send.
// Our own workflow carries a series on after a failure (`carriesOn`).
export const withdrawn = (root: Pick<Post, 'state' | 'intervalInDays'>, carriesOn = false) =>
  root.state !== 'QUEUE' &&
  !((root.state === 'PUBLISHED' || (carriesOn && root.state === 'ERROR')) && (root.intervalInDays ?? 0) > 0);

// The run that found nothing to send reports "No Post" with no post attached.
// It must not mark a withdrawn post failed: a draft stays a draft, a post that
// went out stays published and a failed post keeps its reason. "Already posted"
// comes from a run that found the post no longer queued, so it leaves the post
// as it is too. Other failures reported with the post they failed are still
// recorded. Reads only the post's state, never its channel or credentials. A
// failed read throws, as it does on main, so Temporal retries the activity
// rather than overwriting a post it could not read.
export async function keepsWithdrawnState(
  posts: PostsService, id: string, body?: unknown, err?: any
) {
  const current = await posts.getPostState(id);
  if (!current) return false;
  if (current.state === 'DRAFT') return true;
  // OURS (2026-12-22): a queued post moved to a later time still goes out then,
  // and one saved again just as an old run would send it is for its new run.
  if (current.state === 'QUEUE') return (!body && movedLater(current)) || sendOutcome(err?.cause) === 'withdrawn';
  return err === 'Already posted' || (!body && withdrawn(current));
}
