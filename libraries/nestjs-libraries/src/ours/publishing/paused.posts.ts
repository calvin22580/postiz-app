// OURS (2026-12-27): an owner can pause every post of the business, or one
// channel's, and start again later. Whether a post may go out is read here,
// from the pauses and the post as it is now, never from the workflow, so it
// holds for every version of it.
//
// A post whose time passes during a pause stays in the queue with its old date
// and is held, also once the pause has ended: only a new date, Post now or
// putting it back to draft settles it. A repeating post skips that date and
// carries on with its next one.
//
// This doesn’t look at OURS_PAUSE_POSTS (post.pause.service.ts), which only
// offers the screens: switching that off never sends what an owner paused.
import type { OursPostPause, Post, Prisma } from '@prisma/client';
import { LATE_MS } from './send.outcome';

type PauseDb = Pick<Prisma.TransactionClient, 'oursPostPause'>;
type Due = Pick<Post, 'organizationId' | 'integrationId' | 'publishDate' | 'createdAt' | 'updatedAt' | 'intervalInDays'>;
type Pause = Pick<OursPostPause, 'id' | 'channelId' | 'startedAt' | 'endedAt'>;

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const repeats = ({ intervalInDays }: Pick<Post, 'intervalInDays'>) => (intervalInDays ?? 0) > 0;

const covering = (organizationId: string, channelId: string) => ({
  organizationId, OR: [{ channelId: null as string | null }, { channelId }],
});

export const pausedNow = async (db: PauseDb, organizationId: string, channelId: string) =>
  !!await db.oursPostPause.findFirst({ where: { ...covering(organizationId, channelId), endedAt: null }, select: { id: true } });

// A repeating post keeps its first date: the one it last came round to.
function lastDate(post: Due, now: number) {
  const first = +new Date(post.publishDate);
  if (!repeats(post) || now < first) return first;
  const interval = post.intervalInDays! * DAY;
  return first + Math.floor((now - first) / interval) * interval;
}

// When a series is due after that. A run can be a moment early.
export const nextDate = (post: Due, now = Date.now()) => lastDate(post, now + MINUTE) + post.intervalInDays! * DAY;

const covers = (pause: Pick<Pause, 'channelId'>, post: Due) => !pause.channelId || pause.channelId === post.integrationId;

// A pause that has ended still holds a post whose time came while it was on.
function heldSince(post: Due, { startedAt, endedAt }: Pause, now: number) {
  const end = +new Date(endedAt!);
  const due = lastDate(post, now);
  // One still waiting to be sent when the pause began counts too.
  if (due > end || due < +new Date(startedAt) - LATE_MS || +new Date(post.createdAt) > end) return false;
  // Post now saves the start of the minute, which can be just before the end.
  // A later edit of the words isn't one, nor is a series coming round again.
  const saved = +new Date(post.updatedAt);
  if (due === +new Date(post.publishDate) && due > end - MINUTE && saved > end && saved < due + 2 * MINUTE) return false;
  // Later, a repeating post is due on its next date, not on this one. The
  // extra minutes cover a run that read the post just before.
  return !repeats(post) || now - due <= LATE_MS + 10 * MINUTE;
}

// The pause that holds a post whose time has come: one that is on, or one
// that has ended.
export const pauseHolding = <T extends Pause>(post: Due, pauses: T[], now = Date.now()): T | undefined =>
  pauses.find((pause) => !pause.endedAt && covers(pause, post)) ??
  pauses.find((pause) => pause.endedAt && covers(pause, post) && heldSince(post, pause, now));

export async function heldByPause(db: PauseDb, post: Due) {
  const pauses = await db.oursPostPause.findMany({
    where: covering(post.organizationId, post.integrationId), orderBy: { startedAt: 'desc' },
    select: { id: true, channelId: true, startedAt: true, endedAt: true },
  });
  return pauseHolding(post, pauses);
}

export const PAUSED_COMMENT_MESSAGE =
  'Your posts were paused before this comment was due, so it wasn’t sent. You can add it on the platform itself.';
