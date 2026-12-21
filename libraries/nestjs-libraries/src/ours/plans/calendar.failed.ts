// OURS (2026-12-21): a failed post publishes again only when the owner says so.
// "Update" on a failed post saves it as "schedule", which puts it back in the
// queue and starts its workflow (PostsService.createPost). At its old time
// that sleeps for zero and posts the edited text straight away (QA R03-005).
// Dragging it onto the current hour's slot does the same through a date move
// (PostsService.changeDate). The editor and the drag ask first only for
// published and queued posts, so the owner chooses here: a later time, or
// "Post now".
import { BadRequestException } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';

dayjs.extend(utc);

// The same words as the past-time refusal for other posts, so the owner
// always sees one message.
export const FAILED_RETRY_MESSAGE =
  'That time has already passed. Choose a later time, or use Post now to publish straight away.';

type SavedRoot = { state: string };

function assertLater(date: string | undefined, now: number) {
  // The editor and the drag send UTC without an offset. No grace: unlike a
  // new post, the old time of a failed post was not chosen just now. A
  // missing or unreadable date is refused too, as it can't be shown to be
  // later.
  const when = dayjs.utc(date);
  if (!date || !when.isValid() || when.valueOf() <= now) {
    // Refused before any reservation or write, so nothing needs undoing.
    throw new BadRequestException({ statusCode: 400, message: FAILED_RETRY_MESSAGE, calendarRefused: true });
  }
}

export function assertFailedRetryChosen(
  body: CreatePostDto, existing: Map<string, SavedRoot>, now = Date.now()
) {
  // "Post now" is the owner's choice, a draft stays unpublished and an
  // update keeps the post failed without restarting anything.
  if (body.type !== 'schedule') return;
  for (const post of body.posts) {
    if (existing.get(post.value[0]?.id)?.state !== 'ERROR') continue;
    assertLater(post.date || body.date, now);
  }
}

// A date move with "schedule" puts a failed post back in the queue.
export function assertFailedMoveLater(
  post: SavedRoot, date: string, action: 'schedule' | 'update', now = Date.now()
) {
  if (action !== 'schedule' || post.state !== 'ERROR') return;
  assertLater(date, now);
}
