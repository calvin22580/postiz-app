// OURS (2026-12-27): saving a post that would go out straight away, while the
// owner's posts are paused or for a time that passed during a pause
// (paused.posts.ts). Called by upstream's PostsService.createPost (one marked
// line), which every way of creating a post goes through, before any write.
import type { Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { PAST_SCHEDULE_MESSAGE, refusal } from './channel.availability';
import { heldByPause, pausedNow } from './paused.posts';

dayjs.extend(utc);

export const PAUSED_POST_NOW_MESSAGE =
  'Your posts are paused, so this can’t go out now. Start your posts again first, or choose a later time.';

type Request = Pick<CreatePostDto, 'type' | 'date' | 'inter'> & {
  posts: { integration: { id: string }; date?: string; value: { id?: string }[] }[];
};

export async function settlePausedSave(
  db: Pick<Prisma.TransactionClient, 'post' | 'oursPostPause'>, organizationId: string, body: Request, now = Date.now()
) {
  if (body.type !== 'now' && body.type !== 'schedule') return;
  for (const post of body.posts) {
    // The editor sends UTC without an offset. A time that has passed is sent at once.
    const publishDate = dayjs.utc(post.date || body.date).toDate();
    if (body.type === 'schedule' && +publishDate > now) continue;
    if (await pausedNow(db, organizationId, post.integration.id)) throw refusal(PAUSED_POST_NOW_MESSAGE);
    if (body.type === 'now') continue;
    // Its time passed during a pause that has ended, so its run would hold it
    // again. The owner has just chosen to send it: from now on, like Post now.
    // A repeating post would lose its time of day, so that is theirs to choose.
    const id = post.value[0]?.id;
    const saved = id && await db.post.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: { organizationId: true, createdAt: true, updatedAt: true },
    });
    // as it is about to be saved
    const saving = saved && { ...saved, integrationId: post.integration.id, intervalInDays: body.inter || null, publishDate };
    if (!saving || !await heldByPause(db, saving)) continue;
    if (body.inter) throw refusal(PAST_SCHEDULE_MESSAGE);
    post.date = new Date(now).toISOString();
  }
}
