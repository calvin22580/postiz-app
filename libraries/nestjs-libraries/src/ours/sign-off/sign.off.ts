// OURS (2026-12-27): the owner's sign-off for a team member's posts. Off unless
// OURS_SIGN_OFF=true. See ours/docs/owner-sign-off.md.
//
// The owner chooses, person by person, whose posts wait for their yes. A
// waiting post is kept as a draft, which nothing sends, and only the owner can
// put it in the queue. This file is the lock on that queue: every write that
// queues a post passes one of the two checks below, in its own transaction, on
// the rows as they are then:
//   - createOrUpdatePost, through prepareCalendarWrite (calendar.intent.ts);
//   - a new state or date, through standardSchedule (standard.write.ts).
// They fail closed. While the owner checks anyone's posts, a write that doesn't
// say who is asking (the public API, an AI assistant, a route added later) can
// only leave drafts. A new way to schedule posts has to say who with `writes`.
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Post, Prisma } from '@prisma/client';
import type { CreatePostDto, Post as Edit } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';

type Env = Record<string, string | undefined>;
export const signOffOn = (env: Env = process.env) => (env.OURS_SIGN_OFF || '').trim().toLowerCase() === 'true';

export type SignOffDb = Pick<
  Prisma.TransactionClient, 'post' | 'userOrganization' | 'oursSignOffMember' | 'oursSignOffRequest'
>;
type Row = Pick<Post, 'id' | 'group' | 'state' | 'parentPostId' | 'deletedAt'>;

export const OWNER_CHECKS_MESSAGE = 'The owner checks your posts before they go out, so only they can do this.';
export const WAITING_MESSAGE = 'This post is waiting for the owner’s yes. Only the owner can schedule it.';
export const GONE_OUT_MESSAGE = 'This post has already gone out. Ask the owner to change it.';
export const MOVE_MESSAGE = 'The owner has already approved this post. To change its time, open it and send it to them again.';

// Refused before anything of the request was written, so the editor may offer
// a retry at once (calendar.save.ts), and a drag shows these words.
export const signOffRefusal = (message: string) =>
  new ForbiddenException({ statusCode: 403, message, calendarRefused: true });

// Approving the week's written posts has its own route, which someone whose
// posts wait can't use (sign.off.guard.ts).
export const GUARDED_ROUTE = Symbol('guarded route');
type Writer = string | typeof GUARDED_ROUTE;

// Who is asking for a write: kept with the post as it is submitted, or with the
// transaction for a new date. Never taken from what the client sends.
const writers = new WeakMap<object, Writer>();
export const writes = (target: object, who: Writer | undefined) => {
  if (who) writers.set(target, who);
};

// What someone whose posts wait asked for: the owner's yes, or their own post back.
type Ask = { userId: string; asap: boolean } | { userId: string; takeBack: true };
const asks = new WeakMap<Edit, Ask>();

// Someone's place in the business, and whether their posts wait. Never the owner's.
export async function signOffMember(db: SignOffDb, organizationId: string, userId: string) {
  const place = await db.userOrganization.findFirst({
    where: { organizationId, userId, disabled: false }, select: { role: true },
  });
  if (!place) return null;
  const owner = place.role === 'SUPERADMIN';
  const waits = !owner && !!(await db.oursSignOffMember.findFirst({ where: { organizationId, userId }, select: { id: true } }));
  return { owner, waits };
}

// Whether the owner checks the posts of anyone who is still in the business.
async function checksAnyone(db: SignOffDb, organizationId: string) {
  const people = await db.oursSignOffMember.findMany({ where: { organizationId }, select: { userId: true } });
  return !!people.length && !!(await db.userOrganization.findFirst({
    where: { organizationId, userId: { in: people.map((p) => p.userId) }, disabled: false, role: { not: 'SUPERADMIN' } },
    select: { id: true },
  }));
}

// The waiting posts among these rows, or that these rows are replies in.
async function waitingAmong(db: SignOffDb, organizationId: string, rows: Pick<Row, 'group'>[]) {
  const groups = [...new Set(rows.map((row) => row.group))];
  if (!groups.length) return [];
  const drafts = await db.post.findMany({
    where: { organizationId, group: { in: groups }, state: 'DRAFT', parentPostId: null, deletedAt: null }, select: { id: true },
  });
  if (!drafts.length) return [];
  const waiting = await db.oursSignOffRequest.findMany({
    where: { organizationId, postId: { in: drafts.map((post) => post.id) }, status: { in: ['WAITING', 'CHANGES'] } },
    select: { postId: true },
  });
  return waiting.map((request) => request.postId);
}

async function mayQueue(db: SignOffDb, organizationId: string, who: Writer | undefined, waiting: boolean) {
  if (!who) return !waiting && !(await checksAnyone(db, organizationId));
  if (who === GUARDED_ROUTE) return !waiting;
  const person = await signOffMember(db, organizationId, who);
  return !!person && (person.owner || (!person.waits && !waiting));
}

// The calendar, before it reserves or writes anything. Whoever is signed in is
// noted for the check in the write itself. When their posts wait, whatever they
// pressed saves a draft: with a request to the owner, or without one when they
// chose to save a draft. Returns the channels that now wait.
export async function prepareSignOff(
  db: SignOffDb, organizationId: string, body: CreatePostDto, existing: Map<string, Row>, userId: string | undefined
) {
  const asked = new Set<string>();
  if (!userId) return asked;
  for (const post of body.posts) writes(post, userId);
  const person = await signOffMember(db, organizationId, userId);
  if (!person || person.owner) return asked;
  const rootOf = (post: Edit) => {
    const row = existing.get(post.value[0]?.id);
    return row?.deletedAt ? undefined : row;
  };
  if (!person.waits) {
    if (body.type === 'draft') return asked;
    const queued = body.posts.filter((post) => body.type !== 'update' || rootOf(post)?.state !== 'DRAFT');
    const touched = queued.flatMap((post) => [
      ...post.value.map((part) => existing.get(part.id)).filter((row) => !!row), ...(post.group ? [{ group: post.group }] : []),
    ]);
    if ((await waitingAmong(db, organizationId, touched)).length) throw signOffRefusal(WAITING_MESSAGE);
    return asked;
  }
  if (body.posts.some((post) => rootOf(post)?.state === 'PUBLISHED')) throw signOffRefusal(GONE_OUT_MESSAGE);
  for (const post of body.posts) {
    if (body.type === 'draft') asks.set(post, { userId, takeBack: true });
    // new details for a draft: it waits, or doesn't, as it did
    else if (body.type !== 'update' || rootOf(post)?.state !== 'DRAFT') {
      asks.set(post, { userId, asap: body.type === 'now' });
      asked.add(post.integration.id);
    }
  }
  body.type = 'draft';
  return asked;
}

// Every save of a post, in its transaction. Returns what to do once it is saved.
export async function holdForSignOff(db: SignOffDb, organizationId: string, body: Edit, state: string) {
  if (!signOffOn()) return undefined;
  if (state === 'draft') {
    const ask = asks.get(body);
    return ask && ((root: Post) => record(db, organizationId, root, ask));
  }
  const ids = body.value.map((part) => part.id).filter(Boolean);
  const touched = await db.post.findMany({
    where: { organizationId, deletedAt: null, OR: [{ id: { in: ids } }, { group: { in: body.group ? [body.group] : [] } }] },
    select: { state: true, group: true },
  });
  const waiting = await waitingAmong(db, organizationId, touched);
  const who = writers.get(body);
  if (await mayQueue(db, organizationId, who, !!waiting.length)) {
    // only the owner gets here with a waiting post, and what they queued is what they approved
    return waiting.length
      ? async (root: Post) => { if (root.state === 'QUEUE') await approved(db, organizationId, [...waiting, root.id], who as string); }
      : undefined;
  }
  // New details for a draft are fine from anyone, as long as all of it stays one.
  const refused = () => new ForbiddenException(waiting.length ? WAITING_MESSAGE : OWNER_CHECKS_MESSAGE);
  if (state !== 'update' || !touched.length || touched.some((row) => row.state !== 'DRAFT')) throw refused();
  return async (root: Post) => {
    if (await db.post.count({ where: { organizationId, group: root.group, deletedAt: null, state: { not: 'DRAFT' } } })) throw refused();
  };
}

// A new state or date that puts a stored post in the queue, in its transaction.
// A waiting post never gets there this way, whoever asks: the owner approves it
// by saving it.
export async function assertSignedOff(db: SignOffDb, organizationId: string, id: string) {
  if (!signOffOn()) return;
  const post = await db.post.findFirst({ where: { organizationId, id }, select: { group: true } });
  if (!post) return;
  const waiting = (await waitingAmong(db, organizationId, [post])).length > 0;
  if (waiting || !(await mayQueue(db, organizationId, writers.get(db), false))) {
    throw new ForbiddenException(waiting ? WAITING_MESSAGE : OWNER_CHECKS_MESSAGE);
  }
}

async function record(db: SignOffDb, organizationId: string, root: Post, ask: Ask) {
  if (root.state !== 'DRAFT' || root.parentPostId) throw new ConflictException(WAITING_MESSAGE);
  const where = { organizationId, postId: root.id };
  if ('takeBack' in ask) {
    await db.oursSignOffRequest.deleteMany({ where: { ...where, askedBy: ask.userId } });
    return;
  }
  const { userId: askedBy, asap } = ask;
  const before = await db.oursSignOffRequest.findFirst({ where, select: { status: true } });
  if (!before) {
    await db.oursSignOffRequest.create({ data: { ...where, askedBy, asap }, select: { id: true } });
    return;
  }
  await db.oursSignOffRequest.updateMany({
    where,
    data: {
      askedBy, asap, status: 'WAITING', askedAt: new Date(), remindedAt: null, decidedBy: null, decidedAt: null,
      // already on the owner's list, so they aren't emailed about it again
      ...(before.status === 'WAITING' ? {} : { toldAt: null }),
    },
  });
}

const approved = (db: SignOffDb, organizationId: string, postIds: string[], decidedBy: string) =>
  db.oursSignOffRequest.updateMany({
    where: { organizationId, postId: { in: postIds }, status: { in: ['WAITING', 'CHANGES'] } },
    data: { status: 'APPROVED', decidedBy, decidedAt: new Date() },
  });
