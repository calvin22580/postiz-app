// OURS (2026-12-27): the owner's sign-off for a team member's posts. Off unless
// OURS_SIGN_OFF=true. See ours/docs/owner-sign-off.md.
//
// The owner chooses, person by person, whose posts wait for their yes. A
// waiting post is kept as a draft, which nothing sends, and only the owner can
// put it in the queue. This file is the lock on that queue: every write that
// queues a post passes one of the two checks below, in its own transaction, on
// the rows as they are then:
//   - createOrUpdatePost, through prepareCalendarWrite (calendar.intent.ts);
//   - a stored post put in the queue, through standardSchedule (standard.write.ts).
// A draft save can't get round them either: a post saved from one that waits,
// or from a part of it, waits too (follow).
// They fail closed. While the owner checks anyone's posts, a write that doesn't
// say who is asking (the public API, an AI assistant, a route added later) can
// only leave drafts. A new way to schedule posts has to say who with `writes`.
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Post, Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { CreatePostDto, Post as Edit } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';

dayjs.extend(utc);

type Env = Record<string, string | undefined>;
export const signOffOn = (env: Env = process.env) => (env.OURS_SIGN_OFF || '').trim().toLowerCase() === 'true';

export type SignOffDb = Pick<
  Prisma.TransactionClient, 'post' | 'userOrganization' | 'oursSignOffMember' | 'oursSignOffRequest' | 'oursSignOffNote'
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

// The waiting posts among these rows, or that these rows share a thread with.
// Any part counts: a save can make the main post a reply.
async function waitingAmong(db: SignOffDb, organizationId: string, rows: Pick<Row, 'group'>[]) {
  const groups = [...new Set(rows.map((row) => row.group))];
  if (!groups.length) return [];
  const drafts = await db.post.findMany({
    where: { organizationId, group: { in: groups }, state: 'DRAFT', deletedAt: null }, select: { id: true },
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
// chose to save a draft. Returns the channels that now wait, and the posts left
// as they are: the editor sends every channel of a post, and one the owner has
// approved keeps its place when nothing about it changed.
export async function prepareSignOff(
  db: SignOffDb, organizationId: string, body: CreatePostDto, existing: Map<string, Row>, userId: string | undefined
) {
  const asked = new Set<string>();
  const kept: { postId: string; integration: string }[] = [];
  const result = { asked, kept };
  if (!userId) return result;
  for (const post of body.posts) writes(post, userId);
  const person = await signOffMember(db, organizationId, userId);
  if (!person || person.owner) return result;
  const rootOf = (post: Edit) => {
    const row = existing.get(post.value[0]?.id);
    return row?.deletedAt ? undefined : row;
  };
  // what they sent goes back to being theirs, also once nobody checks them
  if (body.type === 'draft') for (const post of body.posts) asks.set(post, { userId, takeBack: true });
  if (!person.waits) {
    if (body.type === 'draft') return result;
    const queued = body.posts.filter((post) => body.type !== 'update' || rootOf(post)?.state !== 'DRAFT');
    const touched = queued.flatMap((post) => [
      ...post.value.map((part) => existing.get(part.id)).filter((row) => !!row), ...(post.group ? [{ group: post.group }] : []),
    ]);
    if ((await waitingAmong(db, organizationId, touched)).length) throw signOffRefusal(WAITING_MESSAGE);
    return result;
  }
  const changed: Edit[] = [];
  for (const post of body.posts) {
    const root = rootOf(post);
    const same = (root?.state === 'QUEUE' && ['schedule', 'update'].includes(body.type)) || (root?.state === 'PUBLISHED' && body.type === 'update');
    if (same && (await unchanged(db, organizationId, body, post, root))) kept.push({ postId: root.id, integration: post.integration.id });
    else changed.push(post);
  }
  body.posts = changed;
  if (body.posts.some((post) => rootOf(post)?.state === 'PUBLISHED')) throw signOffRefusal(GONE_OUT_MESSAGE);
  for (const post of body.posts) {
    // new details for a draft: it waits, or doesn't, as it did
    if (body.type !== 'draft' && (body.type !== 'update' || rootOf(post)?.state !== 'DRAFT')) {
      asks.set(post, { userId, asap: body.type === 'now' });
      asked.add(post.integration.id);
    }
  }
  body.type = 'draft';
  return result;
}

const isSet = (value: unknown): boolean =>
  Array.isArray(value) ? value.some(isSet)
    : value && typeof value === 'object' ? Object.values(value).some(isSet)
    : value !== undefined && value !== null && value !== '' && value !== false && value !== 0 && value !== '0';

export const parsed = <T>(json: string | null, fallback: T): T => {
  try {
    return (JSON.parse(json || '') as T) ?? fallback;
  } catch {
    return fallback;
  }
};

// The settings that say something, in a fixed order. The post type every post
// has, and a closing post that is switched off, don't.
export const settingsSet = (settings: Record<string, unknown>) =>
  Object.entries(settings).filter(([key, value]) => key !== '__type' && isSet(value) && (key !== 'thread_finisher' || settings.active_thread_finisher))
    .sort(([a], [b]) => (a < b ? -1 : 1));

// The post, then each reply in its order.
export function inOrder<T extends { id: string; parentPostId: string | null }>(rootId: string, parts: T[]) {
  const thread: T[] = [];
  for (let next = parts.find((part) => part.id === rootId); next && !thread.includes(next);) {
    thread.push(next);
    const { id } = next;
    next = parts.find((part) => part.parentPostId === id);
  }
  return thread;
}

type Media = { path?: string; alt?: string; thumbnail?: string; thumbnailTimestamp?: number };
const mediaKey = (list: Media[]) =>
  JSON.stringify((Array.isArray(list) ? list : []).map((m) => [m?.path || '', m?.alt || '', m?.thumbnail || '', m?.thumbnailTimestamp || 0]));

// Whether a save would leave the stored post exactly as it is. Anything not
// plainly the same counts as a change, which the owner is asked about.
async function unchanged(db: SignOffDb, organizationId: string, body: CreatePostDto, post: Edit, root: Row) {
  if (body.shortLink && post.value.some((part) => /https?:/i.test(part.content))) return false;
  const rows = await db.post.findMany({
    where: { organizationId, group: root.group, deletedAt: null },
    select: {
      id: true, parentPostId: true, integrationId: true, content: true, image: true, delay: true, settings: true, publishDate: true,
      intervalInDays: true, automationId: true, tags: { select: { tag: { select: { name: true } } } },
    },
  });
  const [stored, ...replies] = inOrder(root.id, rows);
  if (!stored || rows.length !== post.value.length || replies.length + 1 !== rows.length) return false;
  const names = (list: (string | undefined)[]) => JSON.stringify(list.filter(Boolean).sort());
  return stored.integrationId === post.integration.id &&
    dayjs.utc(post.date || body.date).isSame(stored.publishDate) &&
    (body.inter ? +body.inter : null) === stored.intervalInDays &&
    (post.automationId === undefined || (post.automationId || null) === stored.automationId) &&
    names((body.tags || []).map((tag) => tag.label)) === names(stored.tags.map(({ tag }) => tag.name)) &&
    JSON.stringify(settingsSet((post.settings || {}) as Record<string, unknown>)) === JSON.stringify(settingsSet(parsed(stored.settings, {}))) &&
    [stored, ...replies].every((row, i) => {
      const part = post.value[i];
      return part.id === row.id && part.content === row.content && (part.delay || 0) === (row.delay || 0) &&
        mediaKey((part.image || []) as Media[]) === mediaKey(parsed<Media[]>(row.image, []));
    });
}

// Every save of a post, in its transaction. Returns what to do once it is saved.
export async function holdForSignOff(db: SignOffDb, organizationId: string, body: Edit, state: string) {
  if (!signOffOn()) return undefined;
  const ids = body.value.map((part) => part.id).filter(Boolean);
  const touched = await db.post.findMany({
    where: { organizationId, deletedAt: null, OR: [{ id: { in: ids } }, { group: { in: body.group ? [body.group] : [] } }] },
    select: { state: true, group: true },
  });
  const waiting = await waitingAmong(db, organizationId, touched);
  if (state === 'draft') {
    const ask = asks.get(body);
    if (!ask && !waiting.length) return undefined;
    return async (root: Post) => {
      await follow(db, organizationId, waiting, root);
      if (ask) await record(db, organizationId, root, ask);
    };
  }
  const who = writers.get(body);
  if (await mayQueue(db, organizationId, who, !!waiting.length)) {
    // only the owner gets here with a waiting post, and what they queued is what they approved
    return waiting.length
      ? async (root: Post) => { if (root.state === 'QUEUE') await approved(db, organizationId, waiting, root, who as string); }
      : undefined;
  }
  // New details for a draft are fine from anyone, as long as all of it stays one.
  const refused = () => new ForbiddenException(waiting.length ? WAITING_MESSAGE : OWNER_CHECKS_MESSAGE);
  if (state !== 'update' || !touched.length || touched.some((row) => row.state !== 'DRAFT')) throw refused();
  return async (root: Post) => {
    if (await db.post.count({ where: { organizationId, group: root.group, deletedAt: null, state: { not: 'DRAFT' } } })) throw refused();
    await follow(db, organizationId, waiting, root);
  };
}

// A stored post put in the queue by a new state or date, in its transaction.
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

// Which of these waiting posts are still there, as drafts of their own.
async function stillWaiting(db: SignOffDb, organizationId: string, ids: string[]) {
  const rows = await db.post.findMany({
    where: { organizationId, id: { in: ids }, state: 'DRAFT', parentPostId: null, deletedAt: null }, select: { id: true },
  });
  return new Set(rows.map((row) => row.id));
}

// A draft saved from a waiting post, or from a part of it, waits as well. When
// the post it came from is now a reply, or gone, its request and notes move.
async function follow(db: SignOffDb, organizationId: string, waiting: string[], root: Post) {
  const from = waiting.filter((id) => id !== root.id);
  if (!from.length || root.state !== 'DRAFT') return;
  const still = await stillWaiting(db, organizationId, from);
  const moved = from.filter((id) => !still.has(id));
  if (!waiting.includes(root.id)) {
    const { askedBy, status, asap, askedAt, toldAt, remindedAt, decidedBy, decidedAt } = await db.oursSignOffRequest.findFirstOrThrow({
      where: { organizationId, postId: moved[0] ?? from[0] },
    });
    const data = { askedBy, status, asap, askedAt, toldAt, remindedAt, decidedBy, decidedAt };
    await db.oursSignOffRequest.upsert({
      where: { postId: root.id }, create: { organizationId, postId: root.id, ...data }, update: data, select: { id: true },
    });
  }
  if (!moved.length) return;
  await db.oursSignOffRequest.deleteMany({ where: { organizationId, postId: { in: moved } } });
  await db.oursSignOffNote.updateMany({ where: { organizationId, postId: { in: moved } }, data: { postId: root.id } });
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

// The owner queued this post, and with it whatever part of a waiting one it
// holds. One that is still a draft of its own goes on waiting.
async function approved(db: SignOffDb, organizationId: string, waiting: string[], root: Post, decidedBy: string) {
  const still = await stillWaiting(db, organizationId, waiting);
  await db.oursSignOffRequest.updateMany({
    where: { organizationId, postId: { in: [root.id, ...waiting.filter((id) => !still.has(id))] }, status: { in: ['WAITING', 'CHANGES'] } },
    data: { status: 'APPROVED', decidedBy, decidedAt: new Date() },
  });
}
