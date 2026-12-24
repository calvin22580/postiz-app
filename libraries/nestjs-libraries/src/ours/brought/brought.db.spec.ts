// OURS: what only a real PostgreSQL can show about "What this brought you":
// a business sees its own posts, sends, clicks and answer and never another's,
// clicks at the same moment all count, and a problem is put in its own month.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { BroughtRepository } from './brought.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

const [FROM, TO] = [new Date('2026-12-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z')];
const day = (date: string) => new Date(`${date}T10:00:00Z`);

describe.skipIf(!onThisMachine(url))('what this brought you on PostgreSQL', () => {
  let db: PrismaClient;
  let repository: BroughtRepository;
  const orgs: string[] = [];

  // a business with one post of each kind, and one of each of our rows
  const business = async (name: string) => {
    const { id: organizationId } = await db.organization.create({ data: { name }, select: { id: true } });
    orgs.push(organizationId);
    const channel = async (providerIdentifier: string) =>
      (await db.integration.create({ data: { organizationId, internalId: randomUUID(), name, providerIdentifier, type: 'social', token: 'none' }, select: { id: true } })).id;
    const [facebook, sandbox] = [await channel('facebook'), await channel('sandbox')];
    const post = async (label: string, data: object) =>
      (await db.post.create({
        data: { organizationId, integrationId: facebook, group: randomUUID(), content: `${name} ${label}`, state: 'PUBLISHED', publishDate: day('2026-12-05'), ...data },
        select: { id: true },
      })).id;
    const once = await post('once', { publishedAt: day('2026-12-05') });
    const comment = await post('comment', { publishedAt: day('2026-12-05'), parentPostId: once });
    await post('deleted', { publishedAt: day('2026-12-05'), deletedAt: day('2026-12-06') });
    await post('queued', { state: 'QUEUE' });
    // sent in December, had a problem in January
    const repeating = await post('repeating', { state: 'ERROR', publishDate: day('2026-12-08'), publishedAt: day('2026-12-15'), intervalInDays: 7 });
    await db.errors.create({ data: { organizationId, postId: repeating, message: 'no', platform: 'facebook', createdAt: day('2027-01-05') } });
    const failed = await post('failed', { state: 'ERROR' });
    await post('test', { state: 'ERROR', integrationId: sandbox });
    const send = (postId: string, at: string, state: 'SENT' | 'UNCONFIRMED' = 'SENT', rootId = postId) =>
      db.oursPostSend.create({ data: { organizationId, postId, rootId, workflowId: randomUUID(), runId: 'r', state, createdAt: day('2026-11-29'), updatedAt: day(at) } });
    await send(repeating, '2026-12-08');
    await send(repeating, '2026-12-15');
    await send(repeating, '2027-01-05', 'UNCONFIRMED');
    await send(comment, '2026-12-05', 'SENT', once);
    const link = (await repository.addLink(organizationId, { code: randomUUID().slice(0, 8), label: 'Bio', url: 'https://kett.test/' }))!;
    await repository.saveAnswer(organizationId, '2026-12', { answer: 'yes', note: name });
    return { organizationId, once, repeating, failed, link };
  };

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    await db.$connect();
    const model = { model: db } as never;
    repository = new BroughtRepository(model, model, model, model, model);
  });
  afterAll(async () => {
    const where = { organizationId: { in: orgs } };
    await db?.oursMonthAnswer.deleteMany({ where });
    await db?.oursLinkClicks.deleteMany({ where });
    await db?.oursCountedLink.deleteMany({ where });
    await db?.oursPostSend.deleteMany({ where });
    await db?.errors.deleteMany({ where });
    await db?.post.deleteMany({ where: { ...where, parentPostId: { not: null } } });
    await db?.post.deleteMany({ where });
    await db?.integration.deleteMany({ where });
    await db?.organization.deleteMany({ where: { id: { in: orgs } } });
    await db?.$disconnect();
  });

  it('gives a business its own month and nobody else’s', async () => {
    const mine = await business('Kett Plumbing');
    const other = await business('Someone else');
    const org = mine.organizationId;

    const sends = await repository.sends(org, FROM, TO);
    expect(sends.filter((s) => s.postId === s.rootId).map((s) => [s.postId, s.updatedAt])).toEqual([
      [mine.repeating, day('2026-12-15')], [mine.repeating, day('2026-12-08')],
    ]);
    // asked with the other business's ids too, as a mistake in the service would
    const ids = [mine.repeating, other.repeating, other.once];
    const posts = await repository.posts(org, ids, FROM, TO);
    expect(posts.map((p) => p.content).sort()).toEqual(['Kett Plumbing once', 'Kett Plumbing repeating']);
    expect(await repository.recorded(org, [...ids, mine.once])).toEqual(new Map([[mine.repeating, 2]]));
    expect(await repository.firstOut(org)).toEqual(day('2026-12-05'));

    await repository.changeLink(org, mine.link.id, 'https://kett.test/new');
    expect(await repository.changeLink(org, other.link.id, 'https://kett.test/new')).toBe(false);
    expect((await repository.links(org)).map((l) => [l.id, l.url])).toEqual([[mine.link.id, 'https://kett.test/new']]);
    expect((await repository.links(other.organizationId))[0].url).toBe('https://kett.test/');

    expect(await repository.answer(org, '2026-12')).toMatchObject({ note: 'Kett Plumbing' });
    await repository.saveAnswer(org, '2026-12', { answer: 'no', note: null });
    expect(await repository.answer(other.organizationId, '2026-12')).toMatchObject({ answer: 'yes', note: 'Someone else' });

    // ten at once, and one the month after
    await Promise.all(Array.from({ length: 10 }, () => repository.addClick(org, mine.link.id, '2026-12-20')));
    await repository.addClick(org, mine.link.id, '2027-01-02');
    await repository.addClick(other.organizationId, other.link.id, '2026-12-20');
    expect(await repository.clicks(org, '2026-12')).toEqual(new Map([[mine.link.id, 10]]));
    expect(await repository.firstClicks(org)).toEqual(new Map([[mine.link.id, '2026-12-20']]));
  });

  it('puts a repeating post’s problem in the month it happened, and leaves out one that went out after all', async () => {
    const { organizationId: org, failed } = await business('Kett Bakery');
    const [january, february] = [new Date('2027-01-01T00:00:00Z'), new Date('2027-02-01T00:00:00Z')];
    expect(await repository.failed(org, FROM, TO, [])).toBe(1);
    expect(await repository.failed(org, FROM, TO, [failed])).toBe(0);
    expect(await repository.failed(org, january, february, [])).toBe(1);
  });
});
