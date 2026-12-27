// OURS (2026-12-27): the promise of the owner's sign-off, on a real
// PostgreSQL: a post that waits for the owner's yes is a draft, and no route
// puts it in the queue but the owner's own. Runs the signed-in routes, the
// posts service both other routes use (the public API and AI assistants), and
// our calendar and sign-off services. Only providers, Temporal and email are fakes.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import 'reflect-metadata';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { type Organization, PrismaClient, type Role } from '@prisma/client';
import { PostsController } from '@gitroom/backend/api/routes/posts.controller';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { calendarSession, type CalendarRequest } from '@gitroom/nestjs-libraries/ours/plans/calendar.editor';
import { CalendarRepository } from '@gitroom/nestjs-libraries/ours/plans/calendar.repository';
import { CalendarService } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { GONE_OUT_MESSAGE, GUARDED_ROUTE, MOVE_MESSAGE, OWNER_CHECKS_MESSAGE, WAITING_MESSAGE, writes } from '@gitroom/nestjs-libraries/ours/sign-off/sign.off';
import { SignOffRepository } from '@gitroom/nestjs-libraries/ours/sign-off/sign.off.repository';
import { SignOffService } from '@gitroom/nestjs-libraries/ours/sign-off/sign.off.service';

vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/agent/agent.graph.service', () => ({ AgentGraphService: class {} }));
vi.mock('@gitroom/nestjs-libraries/short-linking/short.link.service', () => ({ ShortLinkService: class {} }));
vi.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({ UploadFactory: { createStorage: () => ({}) } }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/services/encryption.service', () => ({ EncryptionService: class {}, integrationEncryptedFields: [] }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({ MediaService: class {} }));
vi.mock('@gitroom/nestjs-libraries/openai/openai.service', () => ({ OpenaiService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/automations/automation.service', () => ({ AutomationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('sharp', () => ({ default: vi.fn() }));

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

const date = '2099-08-01T10:30:00';
const later = '2099-08-02T10:30:00';
const MINUTE = 60_000;
type Type = 'draft' | 'schedule' | 'now' | 'update';
type Part = { id?: string; content?: string };

describe.skipIf(!onThisMachine(url))('the owner’s sign-off on PostgreSQL', () => {
  const orgs: string[] = [];
  const users: string[] = [];
  const sent: { to: string; subject: string; html: string }[] = [];
  let db: PrismaClient;
  let posts: PostsService;
  let controller: PostsController;
  let signOff: SignOffService;
  let repository: SignOffRepository;
  let refusesMail = false;
  let workflow: ReturnType<typeof vi.spyOn>;
  let org: Organization;
  let channel: string;
  let other: string;
  let owner: Person;
  let member: Person;
  let teammate: Person;
  type Person = { id: string; email: string; req: CalendarRequest };

  const person = async (role: Role, name: string): Promise<Person> => {
    const user = await db.user.create({
      data: { email: `${name}-${randomUUID()}@example.test`, password: 'x', providerName: 'LOCAL', timezone: 0, activated: true },
    });
    users.push(user.id);
    await db.userOrganization.create({ data: { organizationId: org.id, userId: user.id, role } });
    return { id: user.id, email: user.email, req: { user, cookies: { auth: 'session-of-' + user.id }, headers: {} } as unknown as CalendarRequest };
  };
  const newChannel = async (name: string) => (await db.integration.create({
    data: { internalId: randomUUID(), organizationId: org.id, name, providerIdentifier: 'sandbox', type: 'social', token: 'x' }, select: { id: true },
  })).id;
  const body = (type: Type, parts: Part[], more: Record<string, unknown> = {}, when = date) => ({
    type, date: when, tags: [] as never[], shortLink: false,
    posts: [{
      integration: { id: channel }, settings: {},
      value: parts.map(({ id, content = 'Fresh bread from 8 on Saturday' }) => ({ id, content, delay: 0, image: [] as never[] })), ...more,
    }],
  });
  const as = (who: Person, input: ReturnType<typeof body>) =>
    controller.createPost(org, input, who.req) as Promise<{ postId: string; waiting?: boolean }[]>;
  // the public API, an AI assistant, or anything else that says nothing about who asks
  const direct = async (input: ReturnType<typeof body>, how: 'API' | 'MCP' = 'API') =>
    posts.createPost(org.id, await posts.mapTypeToPost(structuredClone(input) as never, org.id), how);
  const post = (id: string) => db.post.findUniqueOrThrow({ where: { id } });
  const request = (postId: string) => db.oursSignOffRequest.findUnique({ where: { postId } });
  const check = (who: Person, waits = true) => signOff.choose(org.id, owner.id, who.id, { waits, organizationId: org.id });
  const session = (who: Person) => calendarSession(org.id, who.req)!;
  const refused = (message: string) => ({ status: 403, message });
  const waitingPost = async (type: Type = 'schedule') => (await as(member, body(type, [{}])))[0].postId;
  const queued = () => db.post.count({ where: { organizationId: org.id, state: 'QUEUE' } });

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    await db.$connect();
    const model = { model: db } as never;
    const plans = new PlanService(new PlanRepository(model, model, model, model), null as never);
    vi.spyOn(plans, 'current').mockResolvedValue({ status: 'active', plan: { teamMembers: true } } as never);
    vi.spyOn(plans, 'claim').mockResolvedValue({ period: 'test' } as never);
    vi.spyOn(plans, 'giveBack').mockResolvedValue(undefined as never);
    const provider = { checkValidity: () => true, maxLength: () => 200 };
    const integrations = { getIntegrationById: (organizationId: string, id: string) => db.integration.findFirst({ where: { organizationId, id } }) };
    posts = new PostsService(
      new PostsRepository(model, model, model, model, model, model, { decryptFields: (row: unknown) => row } as never),
      { getSocialIntegration: () => provider } as never, integrations as never, null as never, null as never, null as never,
      null as never, null as never, null as never
    );
    workflow = vi.spyOn(posts, 'startWorkflow').mockResolvedValue(undefined);
    const calendar = new CalendarService(posts, new CalendarRepository(model, model), plans);
    controller = new PostsController(posts, calendar, null as never, null as never);
    repository = new SignOffRepository(model, model);
    signOff = new SignOffService(repository, calendar, posts, plans, {
      hasProvider: () => true,
      emailService: {
        sendEmail: async (to: string, subject: string, html: string): Promise<unknown> => {
          sent.push({ to, subject, html });
          if (refusesMail) throw new Error('rejected');
          return undefined;
        },
      },
    } as never, { getSocialIntegration: () => provider } as never);
  });
  beforeEach(async () => {
    vi.stubEnv('OURS_SIGN_OFF', 'true');
    vi.stubEnv('OURS_ALLOW_DIRECT_POSTING', 'true');
    vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
    org = await db.organization.create({ data: { name: 'Fictional Bakery' } });
    orgs.push(org.id);
    owner = await person('SUPERADMIN', 'olive');
    member = await person('USER', 'milo');
    teammate = await person('ADMIN', 'tess');
    channel = await newChannel('Bakery');
    other = await newChannel('Bakery two');
    await check(member);
    workflow.mockClear();
    sent.length = 0;
    refusesMail = false;
  });
  afterEach(async () => {
    // whatever a test did, nothing that waits is anything but a draft
    const open = await db.oursSignOffRequest.findMany({ where: { organizationId: org.id, status: { in: ['WAITING', 'CHANGES'] } } });
    const states = await db.post.findMany({ where: { id: { in: open.map((row) => row.postId) }, deletedAt: null }, select: { state: true } });
    expect(states.filter(({ state }) => state !== 'DRAFT')).toEqual([]);
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    const where = { organizationId: { in: orgs } };
    for (const table of ['oursSignOffNote', 'oursSignOffRequest', 'oursSignOffMember', 'oursCalendarSave', 'post', 'integration', 'userOrganization'] as const) {
      await (db?.[table] as unknown as { deleteMany(args: unknown): Promise<unknown> })?.deleteMany({ where });
    }
    await db?.user.deleteMany({ where: { id: { in: users } } });
    await db?.organization.deleteMany({ where: { id: { in: orgs } } });
    await db?.$disconnect();
  });

  it('keeps a member’s post as a draft, whichever button they press', async () => {
    for (const type of ['schedule', 'now'] as const) {
      const [saved] = await as(member, body(type, [{}]));
      expect(saved.waiting).toBe(true);
      expect((await post(saved.postId)).state).toBe('DRAFT');
      expect(await request(saved.postId)).toMatchObject({ status: 'WAITING', askedBy: member.id, asap: type === 'now' });
    }
    const [draft] = await as(member, body('draft', [{}]));
    expect(await request(draft.postId)).toBeNull();
    expect(await queued()).toBe(0);
    // the workflow that sends a post is only ever told it is a draft
    for (const [, , , state] of workflow.mock.calls) expect(state).toBe('DRAFT');
  });

  it('refuses every other way into the queue for a waiting post', async () => {
    const id = await waitingPost();
    const { group } = await post(id);
    const before = await post(id);
    const tries: [string, () => Promise<unknown>][] = [
      ['a teammate’s Schedule', () => as(teammate, body('schedule', [{ id }], { group }))],
      ['a teammate’s Post now', () => as(teammate, body('now', [{ id }], { group }))],
      ['a teammate naming only its group', () => as(teammate, body('schedule', [{}], { group }))],
      ['the public API’s status', () => posts.changePostStatus(org.id, id, 'schedule')],
      ['the public API’s schedule', () => direct(body('schedule', [{ id }], { group }))],
      ['the public API’s post now', () => direct(body('now', [{ id }], { group }))],
      ['an assistant’s schedule', () => direct(body('schedule', [{ id }], { group }), 'MCP')],
      ['an unmarked write naming only its group', () => direct(body('schedule', [{}], { group }))],
    ];
    for (const [name, attempt] of tries) {
      await expect(attempt(), name).rejects.toMatchObject({ status: 403 });
      expect(await post(id), name).toEqual(before);
    }
    // a drag, and a new date from the API, keep a draft a draft
    await controller.changeDate(org, id, later, 'schedule', undefined, member.req);
    await controller.changeDate(org, id, date, 'schedule', undefined, teammate.req);
    await posts.changeDate(org.id, id, later, 'schedule');
    expect((await post(id)).state).toBe('DRAFT');
    expect(await queued()).toBe(0);
  });

  it('refuses a reply of a waiting post made into a post of its own', async () => {
    const [{ postId }] = await as(member, body('schedule', [{}, { content: 'And coffee' }]));
    const reply = await db.post.findFirstOrThrow({ where: { parentPostId: postId } });
    await expect(as(teammate, body('schedule', [{ id: reply.id }]))).rejects.toMatchObject(refused(WAITING_MESSAGE));
    await expect(direct(body('schedule', [{ id: reply.id }]))).rejects.toMatchObject(refused(WAITING_MESSAGE));
    await expect(posts.changePostStatus(org.id, reply.id, 'schedule')).rejects.toMatchObject(refused(WAITING_MESSAGE));
    expect(await queued()).toBe(0);
  });

  it('goes on holding a waiting post that a draft save turned round, replaced or copied', async () => {
    const saves: [string, (input: ReturnType<typeof body>) => Promise<unknown>][] = [
      ['a teammate', (input) => as(teammate, input)], ['the public API', (input) => direct(input)],
      ['an assistant', (input) => direct(input, 'MCP')], ['the member', (input) => as(member, { ...input, type: 'update' })],
    ];
    // nobody left to check, so only the waiting post itself is in the way
    const paused = (disabled: boolean) => db.userOrganization.updateMany({ where: { organizationId: org.id, userId: member.id }, data: { disabled } });
    for (const [name, save] of saves) {
      const [{ postId }] = await as(member, body('schedule', [{}, { content: 'And coffee' }]));
      const reply = await db.post.findFirstOrThrow({ where: { parentPostId: postId } });
      await signOff.note(org.id, owner.id, postId, { text: 'Which shop?' });
      const { group } = await post(postId);
      await save(body('draft', [{ id: reply.id, content: 'And coffee' }, { id: postId }], { group }));
      expect(await post(postId), name).toMatchObject({ state: 'DRAFT', parentPostId: reply.id });
      expect(await request(postId), name).toBeNull();
      expect(await request(reply.id), name).toMatchObject({ status: 'WAITING', askedBy: member.id });
      const seen = (await signOff.list(org.id, owner.id)).find(({ id }) => id === reply.id);
      expect(seen, name).toMatchObject({ parts: [{ text: 'And coffee' }, { text: 'Fresh bread from 8 on Saturday' }], notes: [{ text: 'Which shop?' }] });
      await paused(true);
      for (const id of [postId, reply.id]) {
        await expect(as(teammate, body('schedule', [{ id }])), name).rejects.toMatchObject(refused(WAITING_MESSAGE));
        await expect(direct(body('schedule', [{ id }])), name).rejects.toMatchObject(refused(WAITING_MESSAGE));
        await expect(posts.changePostStatus(org.id, id, 'schedule'), name).rejects.toMatchObject(refused(WAITING_MESSAGE));
      }
      await paused(false);
      // the same words saved as new posts in its place
      const now = await post(reply.id);
      const [fresh] = (await direct(body('draft', [{}], { group: now.group }))) as { postId: string }[];
      expect(await request(fresh.postId), name).toMatchObject({ status: 'WAITING', askedBy: member.id });
      await expect(as(teammate, body('schedule', [{ id: fresh.postId }])), name).rejects.toMatchObject(refused(WAITING_MESSAGE));
    }
    expect(await queued()).toBe(0);
  });

  it('lets a write that says nothing about who asks leave only drafts, while anyone is checked', async () => {
    for (const how of ['API', 'MCP'] as const) {
      await expect(direct(body('schedule', [{}]), how)).rejects.toMatchObject(refused(OWNER_CHECKS_MESSAGE));
      await expect(direct(body('now', [{}]), how)).rejects.toMatchObject(refused(OWNER_CHECKS_MESSAGE));
      await expect(direct(body('update', [{}]), how)).rejects.toMatchObject(refused(OWNER_CHECKS_MESSAGE));
    }
    const [{ postId }] = await direct(body('draft', [{}])) as { postId: string }[];
    await direct(body('update', [{ id: postId, content: 'New words' }]));
    expect(await post(postId)).toMatchObject({ state: 'DRAFT', content: 'New words' });
    await expect(posts.changePostStatus(org.id, postId, 'schedule')).rejects.toMatchObject(refused(OWNER_CHECKS_MESSAGE));
    // nobody left to check: everything is as it was before
    await check(member, false);
    await posts.changePostStatus(org.id, postId, 'schedule');
    await direct(body('schedule', [{}]));
    expect(await queued()).toBe(2);
  });

  it('lets the week’s written posts be approved, whose route has its own guard, but never a waiting post', async () => {
    const approve = async (input: ReturnType<typeof body>) => {
      const mapped = await posts.mapTypeToPost(input as never, org.id);
      for (const one of mapped.posts) writes(one, GUARDED_ROUTE);
      return posts.createPost(org.id, mapped, 'WEB');
    };
    await approve(body('schedule', [{}]));
    expect(await queued()).toBe(1);
    const id = await waitingPost();
    await expect(approve(body('schedule', [{ id }]))).rejects.toMatchObject(refused(WAITING_MESSAGE));
    expect((await post(id)).state).toBe('DRAFT');
  });

  it('stops checking for somebody who has left or was paused', async () => {
    await db.userOrganization.updateMany({ where: { organizationId: org.id, userId: member.id }, data: { disabled: true } });
    await direct(body('schedule', [{}]));
    expect(await queued()).toBe(1);
  });

  it('lets the owner and the rest of the team schedule their own posts', async () => {
    for (const who of [owner, teammate]) {
      const [saved] = await as(who, body('schedule', [{}]));
      expect(saved.waiting).toBeUndefined();
      expect((await post(saved.postId)).state).toBe('QUEUE');
    }
    expect(await db.oursSignOffRequest.count({ where: { organizationId: org.id } })).toBe(0);
  });

  it('takes a scheduled post off the calendar when the member changes it, and refuses one that has gone out', async () => {
    const [{ postId }] = await as(owner, body('schedule', [{}]));
    await expect(controller.changeDate(org, postId, later, 'schedule', undefined, member.req)).rejects.toMatchObject(refused(MOVE_MESSAGE));
    await expect(controller.changeDate(org, postId, later, 'update', undefined, member.req)).rejects.toMatchObject(refused(MOVE_MESSAGE));
    await as(member, body('update', [{ id: postId, content: 'Half price bread' }]));
    expect(await post(postId)).toMatchObject({ state: 'DRAFT', content: 'Half price bread' });
    expect(await request(postId)).toMatchObject({ status: 'WAITING', askedBy: member.id });
    await db.post.update({ where: { id: postId }, data: { state: 'PUBLISHED' } });
    for (const type of ['update', 'schedule', 'draft'] as const) {
      await expect(as(member, body(type, [{ id: postId }]))).rejects.toMatchObject(refused(GONE_OUT_MESSAGE));
    }
    await expect(controller.changeDate(org, postId, later, 'schedule', undefined, member.req)).rejects.toMatchObject(refused(GONE_OUT_MESSAGE));
    await db.oursSignOffRequest.deleteMany({ where: { postId } });
  });

  it('leaves the channels a member didn’t change where they are, and asks about the others', async () => {
    const both = (type: Type, ids: string[] = [], words: string[] = []) => {
      const input = body(type, [{}]);
      input.posts = [channel, other].map((id, i) => ({
        ...input.posts[0], integration: { id }, value: [{ ...input.posts[0].value[0], id: ids[i], content: words[i] ?? 'Fresh bread from 8 on Saturday' }],
      }));
      return input;
    };
    const ids = (await as(owner, both('schedule'))).map(({ postId }) => postId);
    const before = await post(ids[0]);
    const saved = await as(member, both('schedule', ids, [undefined, 'Fresh bread at shop two']));
    expect(saved).toHaveLength(2);
    expect(saved.find(({ postId }) => postId === ids[0])?.waiting).toBeUndefined();
    expect(saved.find(({ postId }) => postId === ids[1])).toMatchObject({ waiting: true });
    expect(await post(ids[0])).toEqual(before);
    expect(await request(ids[0])).toBeNull();
    expect(await post(ids[1])).toMatchObject({ state: 'DRAFT', content: 'Fresh bread at shop two' });

    // one of them has gone out since: the other can still be sent again
    await db.post.update({ where: { id: ids[0] }, data: { state: 'PUBLISHED' } });
    await as(member, both('update', ids, [undefined, 'Fresh bread at both']));
    expect(await post(ids[1])).toMatchObject({ state: 'DRAFT', content: 'Fresh bread at both' });
    expect((await post(ids[0])).state).toBe('PUBLISHED');
    await expect(as(member, both('update', ids, ['Stale bread', 'Fresh bread']))).rejects.toMatchObject(refused(GONE_OUT_MESSAGE));
  });

  it('asks again about anything a member changes on a scheduled post, not only its words', async () => {
    const [{ postId }] = await as(owner, body('schedule', [{}, { content: 'And coffee' }]));
    const reply = await db.post.findFirstOrThrow({ where: { parentPostId: postId } });
    const same = () => body('schedule', [{ id: postId }, { id: reply.id, content: 'And coffee' }]);
    const sent = async (input: ReturnType<typeof body>) => {
      const before = await post(postId);
      await as(member, input);
      const waits = (await post(postId)).state === 'DRAFT';
      // back as it was, for the next one
      await db.oursSignOffRequest.deleteMany({ where: { organizationId: org.id } });
      await db.post.updateMany({ where: { id: { in: [postId, reply.id] } }, data: { state: 'QUEUE', deletedAt: null } });
      if (waits) await as(owner, same());
      expect((await post(postId)).content).toBe(before.content);
      return waits;
    };
    expect(await sent(same())).toBe(false);
    const one = same().posts[0];
    const changes: [string, ReturnType<typeof body>][] = [
      ['date', { ...same(), date: later }],
      ['repeat', { ...same(), inter: 7 } as never],
      ['settings', { ...same(), posts: [{ ...one, settings: { title: 'Sale' } }] }],
      ['picture', { ...same(), posts: [{ ...one, value: [{ ...one.value[0], image: [{ id: 'a', path: 'https://app.example.test/a.jpg' }] as never[] }, one.value[1]] }] }],
      ['pause', { ...same(), posts: [{ ...one, value: [one.value[0], { ...one.value[1], delay: 5 }] }] }],
      ['reply', { ...same(), posts: [{ ...one, value: [one.value[0], { ...one.value[1], content: 'And tea' }] }] }],
      ['now', { ...same(), type: 'now' }],
    ];
    for (const [name, input] of changes) expect(await sent(input), name).toBe(true);
  });

  it('approves exactly what the owner saw, and queues it once', async () => {
    const id = await waitingPost();
    const [seen] = await signOff.list(org.id, owner.id);
    expect(seen).toMatchObject({ id, status: 'WAITING', mine: false, askedBy: member.email, parts: [{ text: 'Fresh bread from 8 on Saturday' }] });
    await as(member, body('schedule', [{ id, content: 'Free bread for everyone' }]));
    const old = { version: seen.version.toISOString() };
    await expect(signOff.approve(org.id, session(owner), id, old)).rejects.toMatchObject({ status: 409 });
    expect((await post(id)).state).toBe('DRAFT');
    const [now] = await signOff.list(org.id, owner.id);
    const version = now.version.toISOString();
    for (const who of [member, teammate]) {
      await expect(signOff.approve(org.id, session(who), id, { version })).rejects.toMatchObject({ status: 403 });
    }
    const twice = await Promise.allSettled([1, 2].map(() => signOff.approve(org.id, session(owner), id, { version })));
    expect(twice.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await post(id)).toMatchObject({ state: 'QUEUE', content: 'Free bread for everyone', publishDate: new Date(date + 'Z') });
    expect(await request(id)).toMatchObject({ status: 'APPROVED', decidedBy: owner.id });
    expect(await signOff.list(org.id, owner.id)).toEqual([]);
    expect(await queued()).toBe(1);
  });

  it('approves a post with its replies, its repeat and an assistant’s draft as they are', async () => {
    const input = { ...body('schedule', [{}, { content: 'And coffee' }]), inter: 7 };
    const [{ postId }] = await as(member, input);
    const [seen] = await signOff.list(org.id, owner.id);
    expect(seen).toMatchObject({ repeats: 7, parts: [{ text: 'Fresh bread from 8 on Saturday' }, { text: 'And coffee' }] });
    await signOff.approve(org.id, session(owner), postId, { version: seen.version.toISOString() });
    expect(await post(postId)).toMatchObject({ state: 'QUEUE', intervalInDays: 7 });
    expect(await db.post.findFirst({ where: { parentPostId: postId, deletedAt: null } })).toMatchObject({ state: 'QUEUE', content: 'And coffee' });

    const [{ postId: draft }] = await direct(body('draft', [{}]), 'MCP') as { postId: string }[];
    await db.oursSignOffRequest.create({ data: { organizationId: org.id, postId: draft, askedBy: member.id } });
    const [waiting] = await signOff.list(org.id, owner.id);
    await signOff.approve(org.id, session(owner), draft, { version: waiting.version.toISOString() });
    expect((await post(draft)).state).toBe('QUEUE');
  });

  it('takes the owner’s Schedule in the editor as their yes, and their draft as not yet', async () => {
    const id = await waitingPost();
    await as(owner, body('draft', [{ id }]));
    expect(await request(id)).toMatchObject({ status: 'WAITING' });
    await as(owner, body('schedule', [{ id, content: 'Fresh bread, tidied up' }]));
    expect(await post(id)).toMatchObject({ state: 'QUEUE', content: 'Fresh bread, tidied up' });
    expect(await request(id)).toMatchObject({ status: 'APPROVED', decidedBy: owner.id });
  });

  it('carries notes both ways, and a post sent back can be sent again', async () => {
    const id = await waitingPost();
    await expect(signOff.note(org.id, teammate.id, id, { text: 'Hello' })).rejects.toMatchObject({ status: 404 });
    await expect(signOff.note(org.id, member.id, id, { text: 'Hello', sendBack: true })).rejects.toMatchObject({ status: 403 });
    await signOff.note(org.id, owner.id, id, { text: 'Say which shop', sendBack: true });
    await signOff.note(org.id, member.id, id, { text: 'Both of them?' });
    const [mine] = await signOff.list(org.id, member.id);
    expect(mine).toMatchObject({ status: 'CHANGES', mine: true, notes: [{ text: 'Say which shop', mine: false }, { text: 'Both of them?', mine: true }] });
    // sent back is still not a yes
    await expect(as(teammate, body('schedule', [{ id }]))).rejects.toMatchObject(refused(WAITING_MESSAGE));
    await as(member, body('schedule', [{ id, content: 'Fresh bread at both shops' }]));
    expect(await request(id)).toMatchObject({ status: 'WAITING', toldAt: null });
    expect(await signOff.list(org.id, teammate.id)).toEqual([]);
  });

  it('shows the owner where links go, and says when there is more to look at', async () => {
    const seen = async (part: object, more: Record<string, unknown> = {}) => {
      const input = body('schedule', [{}], more);
      Object.assign(input.posts[0].value[0], part);
      const [{ postId }] = await as(member, input);
      return (await signOff.list(org.id, owner.id)).find(({ id }) => id === postId)!;
    };
    expect(await seen({ content: '<p>Fresh bread</p>' })).toMatchObject({ more: false, parts: [{ text: 'Fresh bread' }] });
    expect((await seen({ content: '<p>Book <a href="https://example.test/offer">here</a></p>' })).parts[0].text).toContain('https://example.test/offer');
    expect((await seen({ content: '<p>Bread</p>' }, { settings: { post_type: 'post' } })).more).toBe(false);
    for (const [part, more] of [
      [{ content: '<p>Bread</p><img src="https://example.test/a.png">' }], [{ delay: 5 }], [{}, { settings: { post_type: 'story' } }],
      [{ image: [{ id: 'a', path: 'https://app.example.test/a.mp4', thumbnail: 'https://app.example.test/a.jpg' }] }],
    ]) expect((await seen(part, more)).more, JSON.stringify([part, more])).toBe(true);
  });

  it('gives the member their post back as an ordinary draft', async () => {
    const id = await waitingPost();
    await expect(signOff.takeBack(org.id, owner.id, id)).rejects.toMatchObject({ status: 409 });
    await signOff.takeBack(org.id, member.id, id);
    expect(await request(id)).toBeNull();
    expect((await post(id)).state).toBe('DRAFT');
    // still theirs, so still not theirs to schedule
    await as(member, body('schedule', [{ id }]));
    expect((await post(id)).state).toBe('DRAFT');
    // and Save as draft in the editor does the same, also once nobody checks them
    await as(member, body('draft', [{ id }]));
    expect(await request(id)).toBeNull();
    await as(member, body('schedule', [{ id }]));
    await check(member, false);
    expect((await signOff.overview(org.id, member.id)).marks).toMatchObject([{ postId: id, mine: true }]);
    await expect(as(member, body('schedule', [{ id }]))).rejects.toMatchObject(refused(WAITING_MESSAGE));
    await as(member, body('draft', [{ id }]));
    expect(await request(id)).toBeNull();
    await as(member, body('schedule', [{ id }]));
    expect((await post(id)).state).toBe('QUEUE');
  });

  it('keeps every business to itself', async () => {
    const id = await waitingPost();
    const stranger = owner;
    org = await db.organization.create({ data: { name: 'Fictional Florist' } });
    orgs.push(org.id);
    await db.userOrganization.create({ data: { organizationId: org.id, userId: stranger.id, role: 'SUPERADMIN' } });
    expect(await signOff.list(org.id, stranger.id)).toEqual([]);
    expect(await signOff.overview(org.id, stranger.id)).toMatchObject({ people: [], marks: [] });
    await expect(signOff.note(org.id, stranger.id, id, { text: 'Hello' })).rejects.toMatchObject({ status: 404 });
    await expect(signOff.approve(org.id, session(stranger), id, { version: new Date().toISOString() })).rejects.toMatchObject({ status: 409 });
    await expect(signOff.choose(org.id, stranger.id, member.id, { waits: false, organizationId: org.id })).rejects.toMatchObject({ status: 404 });
  });

  it('lets only the owner choose, and never themselves', async () => {
    for (const who of [member, teammate]) {
      await expect(signOff.choose(org.id, who.id, member.id, { waits: false, organizationId: org.id })).rejects.toMatchObject({ status: 403 });
      expect(await signOff.overview(org.id, who.id)).toMatchObject({ owner: false, people: [] });
    }
    await expect(check(owner)).rejects.toMatchObject({ status: 404 });
    // a page still open on another business
    await expect(signOff.choose(org.id, owner.id, teammate.id, { waits: true, organizationId: 'another' })).rejects.toMatchObject({ status: 409 });
    expect((await signOff.overview(org.id, owner.id)).people).toMatchObject([
      { email: member.email, waits: true }, { email: teammate.email, waits: false },
    ]);
  });

  it('emails the owner once, reminds them once, and passes each note on once', async () => {
    const id = await waitingPost();
    await as(member, { ...body('schedule', [{}]), posts: [{ ...body('schedule', [{}]).posts[0], integration: { id: other } }] });
    const now = Date.now();
    const mine = () => sent.filter(({ to }) => [owner.email, member.email].includes(to)).splice(0);
    await signOff.sweep(now);
    expect(mine()).toEqual([]);
    await Promise.all([signOff.sweep(now + 6 * MINUTE), signOff.sweep(now + 6 * MINUTE)]);
    expect(mine()).toMatchObject([{ to: owner.email, subject: '2 posts waiting for your yes' }]);
    expect(mine()[0].html).not.toContain('Fresh bread');
    sent.length = 0;
    await db.post.update({ where: { id }, data: { publishDate: new Date(now + 60 * MINUTE) } });
    await signOff.sweep(now + 7 * MINUTE);
    await signOff.sweep(now + 8 * MINUTE);
    expect(mine()).toMatchObject([{ to: owner.email, subject: '1 post due soon still needs your yes' }]);
    sent.length = 0;
    await signOff.note(org.id, owner.id, id, { text: 'Say <b>which</b> shop', sendBack: true });
    await signOff.sweep(Date.now() + 6 * MINUTE);
    await signOff.sweep(Date.now() + 7 * MINUTE);
    expect(mine()).toMatchObject([{ to: member.email }]);
    expect(mine()[0].html).toContain('Say &lt;b&gt;which&lt;/b&gt; shop');
  });

  it('tries an email that was turned away again for an hour, and then leaves it', async () => {
    const id = await waitingPost();
    const now = Date.now();
    const mine = () => sent.splice(0).filter(({ to }) => to === owner.email).length;
    refusesMail = true;
    for (const minutes of [6, 7]) {
      await signOff.sweep(now + minutes * MINUTE);
      expect(mine()).toBe(1);
    }
    await signOff.sweep(now + 70 * MINUTE);
    expect(mine()).toBe(1);
    refusesMail = false;
    await signOff.sweep(now + 71 * MINUTE);
    expect(mine()).toBe(0);
    // one that is more than a day old is never written about
    await db.oursSignOffRequest.update({ where: { postId: id }, data: { toldAt: null } });
    await signOff.sweep(now + 25 * 60 * MINUTE);
    expect(mine()).toBe(0);
  });

  it('changes nothing while it is switched off', async () => {
    vi.stubEnv('OURS_SIGN_OFF', '');
    const [{ postId }] = await as(member, body('schedule', [{}]));
    expect((await post(postId)).state).toBe('QUEUE');
    await direct(body('schedule', [{}]));
    expect(await signOff.overview(org.id, owner.id)).toMatchObject({ on: false, people: [], marks: [] });
    await expect(signOff.list(org.id, owner.id)).rejects.toMatchObject({ status: 404 });
    expect(await db.oursSignOffRequest.count({ where: { organizationId: org.id } })).toBe(0);
  });
});
