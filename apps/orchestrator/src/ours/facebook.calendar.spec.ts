// OURS (2026-12-17): real signed-in Calendar write path, private PostgreSQL,
// simulated Temporal dispatch and provider acceptance only.
import 'reflect-metadata';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { deleteCalendarPosts } from '@gitroom/frontend/ours/calendar/calendar.delete';
import { channelSaves, sendChannels } from '@gitroom/frontend/ours/calendar/calendar.save';
import type { CalendarRequest } from '@gitroom/nestjs-libraries/ours/plans/calendar.editor';
import { randomUUID } from 'node:crypto';
import { Context } from '@temporalio/activity';
import type { Organization, PrismaClient } from '@prisma/client';
import * as capability from '@gitroom/nestjs-libraries/ours/publishing/facebook.capability';
import { approvePage, revokePage, scopeWorkspace } from '@gitroom/nestjs-libraries/ours/publishing/facebook.operator';
import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';
import { afterEach, expect, onTestFinished, vi } from 'vitest';
import { PostsController } from '@gitroom/backend/api/routes/posts.controller';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { CalendarRepository } from '@gitroom/nestjs-libraries/ours/plans/calendar.repository';
import { CalendarService } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { PostActivity } from '../activities/post.activity';
import { client, enrol, pg } from './facebook.test.store';
import { sendPageRequest } from './facebook.feed';

vi.mock('./facebook.feed', () => ({ sendPageRequest: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({
  IntegrationService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/agent/agent.graph.service', () => ({
  AgentGraphService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/short-linking/short.link.service', () => ({
  ShortLinkService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({
  UploadFactory: { createStorage: () => ({}) },
}));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/services/encryption.service', () => ({
  EncryptionService: class {},
  integrationEncryptedFields: [],
}));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({
  MediaService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/openai/openai.service', () => ({ OpenaiService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({
  RefreshIntegrationService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/automations/automation.service', () => ({
  AutomationService: class {},
}));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('sharp', () => ({ default: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({
  NotificationService: class {},
  NotificationType: String,
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service', () => ({
  WebhooksService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({
  SubscriptionService: class {},
}));

const send = vi.mocked(sendPageRequest);
const ok = { id: '123_456', permalink_url: 'https://www.facebook.com/123/posts/456' };
const held = { type: 'bad_body', nonRetryable: true };
const refused = { status: 409 };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  send.mockReset();
});

const request = { headers: { auth: 'fictional' }, user: { id: 'tester', sessionsValidAfter: null } } as unknown as CalendarRequest;
const date = new Date('2098-07-12T14:05:00.000Z');

function writer(model: PrismaClient, org: Organization, date: Date, ownerId: string) {
  const db = { model } as never;
  const repo = new PostsRepository(db, db, db, db, db, db, {
    decryptFields: (row: unknown) => row,
  } as never);
  const fallback = vi.fn().mockResolvedValue([]);
  const provider = {
    getSocialIntegration: () => ({
      maxLength: () => 5000,
      checkValidity: () => true,
      editor: 'normal',
      post: fallback,
      postPending: fallback,
    }),
  };
  const integrations = {
    getIntegrationById: (organizationId: string, id: string) =>
      model.integration.findFirst({
        where: { organizationId, id },
        select: { id: true, providerIdentifier: true },
      }),
    decryptTokens: (data: unknown) => data,
  };
  const posts = new PostsService(
    repo,
    provider as never,
    integrations as never,
    { getMediaById: (id: string) => model.media.findFirst({ where: { organizationId: org.id, id } }) } as never,
    null,
    null,
    null,
    null,
    null
  );
  const workflow = vi.spyOn(posts, 'startWorkflow').mockResolvedValue(undefined);
  const plans = new PlanService(new PlanRepository(db, db, db, db), null);
  const calendar = new CalendarService(posts, new CalendarRepository(db, db), plans);
  const controller = new PostsController(posts, calendar, null, null);
  const worker = new PostActivity(
    posts,
    null,
    provider as never,
    integrations as never,
    null,
    null,
    null,
    null
  );
  Object.assign(worker, { publishDb: model });
  const session = { ...request, user: { ...request.user, id: ownerId } } as CalendarRequest;
  const save = (
    id: string,
    group: string,
    rootId: string,
    calendarSaveId: string = randomUUID(),
    content = 'Sample',
    image: { id: string; path: string }[] = [],
    type = 'schedule',
    when = date,
    calendarCheck?: string
  ) =>
    controller.createPost(org, {
      type,
      tags: [],
      shortLink: false,
      date: when.toISOString().slice(0, 19),
      posts: [
        {
          integration: { id },
          calendarSaveId, calendarCheck,
          group,
          settings: {},
          value: [{ id: rootId, image, delay: 0, content }],
        },
      ],
    }, session);
  return { repo, posts, worker, fallback, workflow, save, controller, session };
}

async function setup(message = 'Sample', pageId = '123') {
  const db = client();
  const other = client();
  const org = (await db.organization.create({
    data: { name: 'Example' },
    select: { id: true },
  })) as Organization;
  const organizationId = org.id;
  const where = { organizationId };
  await db.oursPlanSubscription.create({
    data: { ...where, plan: 'trial', trialEndsAt: new Date('2099-01-01') },
  });
  const { id } = await db.integration.create({
    data: {
      organizationId,
      name: 'Page',
      providerIdentifier: 'facebook',
      type: 'social',
      internalId: pageId, rootInternalId: 'login', scopes: '["pages_manage_posts"]',
      token: 'fictional',
    },
    select: { id: true },
  });
  const { id: ownerId } = await db.user.create({
    data: { email: randomUUID() + '@example.invalid', providerName: 'LOCAL', timezone: 0 }, select: { id: true },
  });
  await db.userOrganization.create({ data: { organizationId, userId: ownerId, role: 'SUPERADMIN' } });
  const a = writer(db, org, date, ownerId);
  const b = writer(other, org, date, ownerId);
  const saveId = randomUUID();
  const editorGroup = makeId(10);
  const editorId = makeId(10);
  const activation = JSON.stringify([organizationId, id, '123', ownerId]);
  if (pageId === '123') {
    await enrol(db, { organizationId, integrationId: id, pageId, ownerId });
    vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
  }
  const create = (w = a, content = message) =>
    w.save(id, editorGroup, editorId, saveId, '<p dir="auto">' + content + '</p>');
  return { db, other, org, where, id, ownerId, a, b, saveId, editorGroup, editorId, activation, create };
}

function due(id: string) {
  vi.spyOn(Date, 'now').mockReturnValue(+date + 1000);
  vi.spyOn(Context, 'current').mockReturnValue({
    info: { workflowType: 'postWorkflowV112', workflowExecution: { workflowId: 'post_' + id, runId: 'run' } },
  } as Context);
}

pg('rejects rich text and binds exactly one new WEB root before dispatch', async () => {
  const { db, where, a, b, id, editorGroup, create } = await setup();
  await expect(create(a, '<strong>Changed</strong>')).rejects.toMatchObject(refused);
  expect(await db.post.count({ where })).toBe(0);
  expect(await db.oursCalendarSave.count({ where })).toBe(0);
  expect(a.workflow).not.toHaveBeenCalled();
  const results = await Promise.allSettled([
    create(),
    create(b),
    b.save(id, editorGroup, randomUUID()),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const post = await db.post.findFirstOrThrow({ where });
  expect(await db.post.count({ where })).toBe(1);
  expect(await db.oursFacebookIntent.findFirst({ where })).toMatchObject({
    postId: post.id,
    postGroup: post.group,
  });
  expect(a.workflow.mock.calls.length + b.workflow.mock.calls.length).toBe(1);
});

pg(
  'an unrelated provider in the pilot workspace can be replaced, dispatched normally and deleted',
  async () => {
    const { a, b, org, activation, create, where, db } = await setup();
    const { id } = await db.integration.create({
      data: { ...where, name: 'Other', providerIdentifier: 'sandbox', type: 'social', internalId: '789', token: 'fictional' },
      select: { id: true },
    });
    await create();
    vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
    const [{ postId }] = await b.save(id, randomUUID(), randomUUID());
    const original = await db.post.findFirstOrThrow({ where: { ...where, id: postId } });
    const [{ postId: replacement }] = await b.save(id, original.group, randomUUID());
    expect(replacement).not.toBe(original.id);
    const [root] = await a.worker.getPostsList(org.id, replacement);
    vi.spyOn(Context, 'current').mockReturnValue({
      info: {
        workflowType: 'postWorkflowV112',
        workflowExecution: { workflowId: 'post_' + root.id, runId: 'other' },
      },
    } as Context);
    await a.worker.postSocialPending(root.integration, [root]);
    expect(a.fallback).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    await a.worker.updatePost(root.id, 'other', 'https://example.invalid/other');
    expect(await db.post.findFirst({ where: { ...where, id: root.id } })).toMatchObject({
      state: 'PUBLISHED', releaseId: 'other',
    });
    await b.controller.deletePost(org, root.group);
    expect(await db.post.count({ where: { ...where, deletedAt: null } })).toBe(1);
  }
);

pg.each([true, false])(
  'protects the actual Calendar root before, during and after a simulated send, receipt %s',
  async (confirmed) => {
    const { db, other, org, where, a, b, id, editorGroup, editorId, activation, create } =
      await setup();
    await create();
    const post = await other.post.findFirstOrThrow({ where });
    expect(post.id).not.toBe(editorId);
    expect(post.group).not.toBe(editorGroup);
    due(post.id);
    const execution = { workflowId: 'post_' + post.id, runId: 'run' };
    vi.spyOn(Context, 'current').mockReturnValue({
      info: { workflowType: 'postWorkflowV112', workflowExecution: execution },
    } as Context);
    const [root] = await a.worker.getPostsList(org.id, post.id);
    const run = () => a.worker.postSocialPending(root.integration, [root]);
    const replace = () => b.save(id, post.group, randomUUID());
    await expect(replace()).rejects.toMatchObject(refused);
    vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
    await expect(run()).rejects.toMatchObject(held);
    expect(send).not.toHaveBeenCalled();

    let start!: () => void;
    let resume!: () => void;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    send.mockImplementation(async () => {
      start();
      await gate;
      if (!confirmed) throw new Error('Simulated lost response');
      return ok;
    });
    vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
    const result = run().catch((e) => e);
    await Promise.race([
      started,
      result.then((e) => {
        throw e;
      }),
    ]);
    try {
      expect(await other.oursFacebookPublish.count({ where })).toBe(1);
      vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
      await expect(b.worker.postSocial(root.integration, [root])).rejects.toMatchObject(held);
      const attempts = [
        b.save(id, post.group, post.id, randomUUID(), 'Edited'),
        b.save(id, randomUUID(), post.id),
        replace(),
        b.save(id, editorGroup, randomUUID()),
        b.save(id, randomUUID(), editorId),
        b.controller.deletePost(org, post.group),
        b.controller.changeDate(org, post.id, '2099-08-01T10:30:00', 'schedule'),
        b.posts.changePostStatus(org.id, post.id, 'draft'),
      ];
      await Promise.all(attempts.map((p) => expect(p).rejects.toMatchObject(refused)));
      expect(b.workflow).not.toHaveBeenCalled();
      expect(await other.post.count({ where })).toBe(1);
      expect(await other.oursCalendarSave.count({ where })).toBe(1);
      expect(await other.post.findFirst({ where })).toEqual(post);

      // Even a wholly fresh composer is held with activation off.
      await expect(b.save(id, makeId(10), makeId(10))).rejects.toMatchObject(refused);
    } finally {
      resume();
    }
    expect(await result).toMatchObject(confirmed ? [{ postId: ok.id }] : held);
    await expect(b.worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
    vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
    if (confirmed) await a.worker.updatePost(post.id, ok.id, ok.permalink_url);
    else await a.worker.changeState(post.id, 'ERROR', 'Simulated lost response', [root]);
    await expect(replace()).rejects.toMatchObject(refused);
    await expect(b.controller.deletePost(org, post.group)).rejects.toMatchObject(refused);
    expect(await other.post.findFirst({ where: { ...where, id: post.id } })).toMatchObject({
      state: confirmed ? 'PUBLISHED' : 'ERROR',
      content: 'Sample',
      deletedAt: null,
      group: post.group,
      releaseId: confirmed ? ok.id : null,
    });
    expect(a.fallback).not.toHaveBeenCalled();
    expect(b.fallback).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  }
);

pg('blocks duplicates after a lost Calendar reply with one allowance debit, even across a fresh composer', async () => {
  const { db, where, a, b, id, editorId, editorGroup, create } = await setup();
  await create();
  await expect(create(b)).rejects.toMatchObject({ response: { calendarAlreadySaved: true } });
  await expect(b.save(id, editorGroup, makeId(10))).rejects.toMatchObject(refused);
  await expect(b.save(id, makeId(10), editorId)).rejects.toMatchObject(refused);
  await expect(b.save(id, makeId(10), makeId(10))).rejects.toMatchObject(refused);
  expect(await db.oursUsageCounter.findFirst({ where: { ...where, metric: 'postsScheduled' } })).toMatchObject({ used: 1 });
  expect(await db.oursFacebookIntent.count({ where })).toBe(1);
  expect(a.workflow).toHaveBeenCalledOnce();
  expect(b.workflow).not.toHaveBeenCalled();
});

pg('only an exact pre-due queued edit survives and a stale worker cannot poison it', async () => {
  const { db, where, a, b, id, create, org } = await setup();
  const [{ postId }] = await create();
  const [old] = await a.worker.getPostsList(org.id, postId);
  await expect(b.save(id, old.group, makeId(10))).rejects.toMatchObject(refused);
  const next = '<p dir="auto">Tea &amp; cakes £5!</p><p>Today only.</p>';
  const loaded = await b.controller.getPostsByGroup(org, old.group, b.session);
  await expect(b.save(id, old.group, postId, randomUUID(), next, [], 'update')).rejects.toMatchObject(refused);
  const data = {
    type: 'schedule' as const, date: date.toISOString().slice(0, 19), tags: [] as string[], shortLink: false,
    posts: [{
      integration: { id }, group: old.group, automationId: '',
      value: [{ id: makeId(10), content: next, image: [] as string[], delay: 0 }],
      settings: { post_type: 'post', url: '', title: '', text_format_preset_id: '', made_with_ai: false },
    }],
  };
  const submit = vi.fn(async (_url: string, init: RequestInit) =>
    Response.json(await b.controller.createPost(org, JSON.parse(String(init.body)), b.session)));
  const result = await sendChannels(submit, data, channelSaves(data, [loaded], () => 'update'), [loaded], new Map());
  await submit.mock.results[0].value;
  expect(result.status).toBe('saved');
  expect(JSON.parse(String(submit.mock.calls[0][1].body)).posts[0].value[0].id).toBe(postId);
  await expect(a.save(id, old.group, postId, randomUUID(), 'Stale', [], 'schedule', date,
    'calendarCheck' in loaded ? String(loaded.calendarCheck) : undefined)).rejects.toMatchObject(refused);
  expect(await db.oursFacebookIntent.count({ where: { ...where, state: 'SUPERSEDED' } })).toBe(1);
  expect(await db.oursUsageCounter.findFirst({ where: { ...where, metric: 'postsScheduled' } })).toMatchObject({ used: 1 });
  due(postId);
  await expect(a.worker.postSocialPending(old.integration, [old])).rejects.toMatchObject(held);
  await a.worker.changeState(postId, 'ERROR', 'stale', [old]);
  const [updated] = await b.worker.getPostsList(org.id, postId);
  expect(updated).toMatchObject({ id: postId, state: 'QUEUE', content: 'Tea & cakes £5!\nToday only.' });
  send.mockResolvedValue(ok);
  await b.worker.postSocialPending(updated.integration, [updated]);
  await b.worker.updatePost(postId, ok.id, ok.permalink_url);
  await a.worker.changeState(postId, 'ERROR', 'late', [updated]);
  expect(await db.post.findFirst({ where })).toMatchObject({ state: 'PUBLISHED', releaseId: ok.id });
  expect(send).toHaveBeenCalledOnce();
});

pg('reschedules in the editor and cancels before claim, never by an unversioned retry', async () => {
  const { db, where, a, b, id, create, org } = await setup();
  const [{ postId }] = await create();
  const [old] = await a.worker.getPostsList(org.id, postId);
  const later = new Date(+date + 60_000);
  await expect(b.controller.changeDate(org, postId, later.toISOString(), 'schedule')).rejects.toMatchObject(refused);
  const loaded = await b.controller.getPostsByGroup(org, old.group, b.session);
  await b.save(id, old.group, postId, randomUUID(), 'Sample', [], 'schedule', later,
    'calendarCheck' in loaded ? String(loaded.calendarCheck) : undefined);
  const [root] = await a.worker.getPostsList(org.id, postId);
  expect(+root.publishDate).toBe(+later);
  due(postId);
  await expect(a.worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  await a.worker.changeState(postId, 'ERROR', 'early stale wake', [root]);
  expect(await db.post.findFirst({ where })).toMatchObject({ state: 'QUEUE' });
  await a.controller.deletePost(org, root.group);
  expect(await db.oursFacebookIntent.count({ where: { ...where, state: 'CANCELLED' } })).toBe(1);
  vi.spyOn(Date, 'now').mockReturnValue(+later + 1);
  await expect(b.worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
});

async function withPhoto() {
  const fixture = await setup();
  const { db, where, a, id, editorGroup, editorId, saveId } = fixture;
  vi.stubEnv('OURS_FACEBOOK_PHOTO_ORIGIN', 'https://images.example.invalid');
  const photo = await db.media.create({
    data: { ...where, name: 'example.jpg', path: 'https://images.example.invalid/approved.jpg' },
    select: { id: true, path: true },
  });
  const submit = (images = [photo]) =>
    a.save(id, editorGroup, editorId, saveId, '<p>Sample</p>', images);
  return { ...fixture, photo, submit };
}

pg.each(['confirmed', 'upload timeout', 'invalid upload', 'lost feed'])(
  'one photo, one claim, no repeats after %s', async phase => {
    const { db, where, a, b, org, photo, submit } = await withPhoto();
    const [{ postId }] = await submit();
    const [root] = await a.worker.getPostsList(org.id, postId);
    due(postId);
    const uncertain = new Error('simulated lost acknowledgement');
    if (phase === 'upload timeout') send.mockRejectedValueOnce(uncertain);
    else send.mockResolvedValueOnce(phase === 'invalid upload' ? { id: '123_456' } : { id: '987' });
    if (phase === 'lost feed') send.mockRejectedValueOnce(uncertain);
    else send.mockResolvedValueOnce(ok);
    const run = (worker: typeof a.worker) => worker.postSocialPending(root.integration, [root]);
    if (phase === 'confirmed') {
      for (const worker of [a.worker, b.worker]) await expect(run(worker)).resolves.toMatchObject([{ postId: ok.id }]);
    } else {
      for (const worker of [a.worker, b.worker]) await expect(run(worker)).rejects.toMatchObject(held);
      await a.worker.changeState(postId, 'ERROR', uncertain, [root]);
      expect(await db.post.findFirst({ where })).toMatchObject({ state: 'ERROR', error: expect.stringContaining('on hold') });
      expect(await db.oursFacebookPilot.findFirst({ where })).toMatchObject({ heldPostId: postId });
    }
    expect(await db.oursFacebookIntent.findFirst({ where })).toMatchObject({ state: phase === 'confirmed' ? 'CONFIRMED' : 'HELD' });
    const uploaded = phase === 'confirmed' || phase === 'lost feed';
    expect(send).toHaveBeenCalledTimes(uploaded ? 2 : 1);
    expect(send.mock.calls[0][3]).toBe(true);
    expect(JSON.parse(send.mock.calls[0][2])).toEqual({ url: photo.path, published: false });
    if (uploaded) expect(JSON.parse(send.mock.calls[1][2])).toEqual({
      attached_media: [{ media_fbid: '987' }], message: 'Sample', published: true,
    });
    expect(a.fallback).not.toHaveBeenCalled();
    expect(b.fallback).not.toHaveBeenCalled();
  }
);

pg('rejects missing, cross-business, multiple and changed media before Graph', async () => {
  const { db, a, org, where, photo, submit } = await withPhoto();
  const foreign = await db.organization.create({ data: { name: 'Other' }, select: { id: true } });
  const wrong = await db.media.create({
    data: { organizationId: foreign.id, name: 'example.jpg', path: photo.path }, select: { id: true, path: true },
  });
  for (const images of [[wrong], [photo, photo], [{ ...photo, id: randomUUID() }], [{ ...photo, path: photo.path + '.mp4' }]]) {
    await expect(submit(images)).rejects.toMatchObject(refused);
  }
  expect(await db.oursCalendarSave.count({ where })).toBe(0);
  const [{ postId }] = await submit();
  const [root] = await a.worker.getPostsList(org.id, postId);
  await db.media.updateMany({ where, data: { deletedAt: new Date() } });
  due(postId);
  await expect(a.worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
});

pg('the worker and writer both require the exact independent enrolment and activation', async () => {
  const { db, where, a, create, org, activation } = await setup();
  vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
  await expect(create()).rejects.toMatchObject(refused);
  vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
  const [{ postId }] = await create();
  const [root] = await a.worker.getPostsList(org.id, postId);
  await db.oursFacebookPilot.deleteMany({ where });
  due(postId);
  vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
  await expect(a.worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
  expect(a.fallback).not.toHaveBeenCalled();
});

pg('a changed ready photo cannot be substituted by the editor or the worker', async () => {
  const { db, a, org, where, submit } = await withPhoto();
  const [{ postId }] = await submit();
  const [root] = await a.worker.getPostsList(org.id, postId);
  await db.media.updateMany({ where, data: { path: 'https://images.example.invalid/changed.jpg' } });
  await a.controller.getPostsByGroup(org, root.group, a.session);
  due(postId);
  await expect(a.worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  expect(await db.post.findFirst({ where })).toMatchObject({ image: root.image });
  expect(send).not.toHaveBeenCalled();
});

pg.each([true, false])('another independent schedule can proceed only after confirmation %s', async confirmed => {
  const { db, a, b, where, create, id, org } = await setup();
  const [{ postId }] = await create();
  const [{ postId: nextId }] = await b.save(id, makeId(10), makeId(10), randomUUID(), 'More news');
  const [root] = await a.worker.getPostsList(org.id, postId);
  const [next] = await b.worker.getPostsList(org.id, nextId);
  due(postId);
  if (confirmed) send.mockResolvedValueOnce(ok);
  else send.mockRejectedValueOnce(new Error('simulated loss'));
  send.mockResolvedValueOnce({ id: '123_789', permalink_url: 'https://www.facebook.com/123/posts/789' });
  const first = a.worker.postSocialPending(root.integration, [root]);
  if (confirmed) await expect(first).resolves.toMatchObject([{ postId: ok.id }]);
  else await expect(first).rejects.toMatchObject(held);
  due(nextId);
  const second = b.worker.postSocialPending(next.integration, [next]);
  if (confirmed) await expect(second).resolves.toMatchObject([{ postId: '123_789' }]);
  else await expect(second).rejects.toMatchObject(held);
  expect(send).toHaveBeenCalledTimes(confirmed ? 2 : 1);
  expect(await db.oursFacebookPublish.count({ where })).toBe(confirmed ? 2 : 1);
  expect(await db.oursUsageCounter.findFirst({ where: { ...where, metric: 'postsScheduled' } })).toMatchObject({ used: 2 });
});

pg('the normal editor can schedule a single photo without a caption, selector or manual IDs', async () => {
  const { a, b, org, id, where, photo, db } = await withPhoto();
  const data = {
    type: 'schedule' as const, date: date.toISOString().slice(0, 19), tags: [] as string[], shortLink: false,
    posts: [{
      integration: { id }, group: makeId(10), automationId: '',
      value: [{ id: makeId(10), content: '<p dir="auto"></p>', image: [photo], delay: 0 }],
      settings: { post_type: 'post', url: '', title: '', text_format_preset_id: '' },
    }],
  };
  const submit = vi.fn(async (_url: string, init: RequestInit) =>
    Response.json(await a.controller.createPost(org, JSON.parse(String(init.body)), a.session)));
  const result = await sendChannels(submit, data, channelSaves(data, [], () => 'schedule'), [], new Map());
  await submit.mock.results[0].value;
  expect(result.status).toBe('saved');
  const post = await db.post.findFirstOrThrow({ where });
  expect(post.publishDate.toISOString()).toBe(date.toISOString());
  const [root] = await b.worker.getPostsList(org.id, post.id);
  due(post.id);
  send.mockResolvedValueOnce({ id: '987' }).mockResolvedValueOnce(ok);
  await expect(b.worker.postSocialPending(root.integration, [root])).resolves.toMatchObject([{ postId: ok.id }]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(JSON.parse(send.mock.calls[1][2]).message).toBe('');
});

pg('refuses missing or different owners and unsupported actions before any durable write', async () => {
  const { db, org, where, a, id, saveId, editorGroup, editorId } = await setup();
  const channel = {
    integration: { id }, group: editorGroup, calendarSaveId: saveId, settings: { post_type: 'post' },
    value: [{ id: editorId, content: '<p>Sample</p>', image: [] as string[], delay: 0 }],
  };
  const body = { type: 'schedule', date: date.toISOString().slice(0, 19), tags: [] as string[], shortLink: false, posts: [channel] };
  const user = await db.user.create({
    data: { email: randomUUID() + '@example.invalid', providerName: 'LOCAL', timezone: 0 },
    select: { id: true, sessionsValidAfter: true },
  });
  await db.userOrganization.create({ data: { ...where, userId: user.id } });
  await expect(a.controller.createPost(org, body)).rejects.toMatchObject(refused);
  await expect(a.controller.createPost(org, body, { ...request, user } as CalendarRequest)).rejects.toMatchObject(refused);
  for (const change of [
    { type: 'draft' }, { type: 'now' }, { type: 'update' }, { inter: 1 }, { shortLink: true },
    { posts: [{ ...channel, settings: { post_type: 'story' } }] },
    { posts: [{ ...channel, settings: { made_with_ai: true } }] },
    { posts: [{ ...channel, calendarSaveId: undefined }] },
    { posts: [{ ...channel, value: [...channel.value, { ...channel.value[0], id: makeId(10) }] }] },
  ]) {
    await expect(a.controller.createPost(org, JSON.parse(JSON.stringify({ ...body, ...change })), a.session)).rejects.toMatchObject(refused);
  }
  expect(await db.post.count({ where })).toBe(0);
  expect(await db.oursCalendarSave.count({ where })).toBe(0);
  expect(await db.oursFacebookIntent.count({ where })).toBe(0);
  expect(a.workflow).not.toHaveBeenCalled();
});

pg.each(['before', 'after'])('V112 failure %s receipt commit cannot hide publication', async order => {
  const { db, other, org, a, b, where, create } = await setup();
  const [{ postId }] = await create();
  const [root] = await a.worker.getPostsList(org.id, postId);
  due(postId);
  const fail = () => b.worker.changeState(postId, 'ERROR', 'lost ACK', [root]);
  const read = () => other.post.findFirstOrThrow({ where: { ...where, id: postId } });
  let snapshot = root;
  send.mockImplementationOnce(async () => {
    if (order === 'before') {
      await fail();
      expect(await read()).toMatchObject({ state: 'ERROR', error: expect.stringContaining('on hold') });
      [snapshot] = await b.worker.getPostsList(org.id, postId);
    }
    return ok;
  });
  await a.worker.postSocialPending(root.integration, [root]);
  const published = await read();
  const row = await db.oursFacebookPublish.findFirstOrThrow({ where });
  expect(row.confirmedAt).toBeInstanceOf(Date);
  expect(published).toMatchObject({ state: 'PUBLISHED', error: null, publishedAt: row.confirmedAt,
    releaseId: ok.id, releaseURL: ok.permalink_url });
  expect(await db.oursFacebookPilot.findFirst({ where })).toMatchObject({ heldPostId: null });
  await fail();
  await b.worker.changeState(postId, 'ERROR', 'No Post');
  const [current] = await b.worker.getPostsList(org.id, postId);
  await b.worker.changeState(postId, 'ERROR', 'Already posted', [current]);
  for (const post of [root, snapshot, current]) {
    await expect(b.worker.postSocialPending(post.integration, [post])).resolves.toMatchObject([{ postId: ok.id }]);
    await b.worker.updatePost(postId, ok.id, ok.permalink_url);
  }
  await expect(b.worker.updatePost(postId, '123_999', ok.permalink_url)).rejects.toThrow('receipt');
  await expect(b.worker.updatePost(postId, ok.id, ok.permalink_url + '1')).rejects.toThrow('receipt');
  expect(await read()).toEqual(published);
  expect(send).toHaveBeenCalledTimes(1);
  expect(b.fallback).not.toHaveBeenCalled();
});

pg.each(['content', 'marker'])('Calendar %s mismatch after acceptance rolls back the receipt and keeps the Page reserved', async drift => {
  const { db, other, org, a, b, where, create } = await setup();
  const [{ postId }] = await create();
  const [root] = await a.worker.getPostsList(org.id, postId);
  due(postId);
  send.mockImplementationOnce(async () => {
    if (drift === 'marker') await other.oursCalendarSave.deleteMany({ where });
    else await other.post.updateMany({ where: { ...where, id: postId }, data: { content: 'Drift' } });
    return ok;
  });
  for (const { worker } of [a, b]) {
    await expect(worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  }
  await expect(b.worker.updatePost(postId, ok.id, ok.permalink_url)).rejects.toThrow('receipt');
  expect(await db.oursFacebookPublish.findFirst({ where })).toMatchObject({ confirmedAt: null, releaseId: null });
  expect(await db.oursFacebookIntent.findFirst({ where })).toMatchObject({ state: 'HELD' });
  expect(await db.oursFacebookPilot.findFirst({ where })).toMatchObject({ heldPostId: postId });
  expect(send).toHaveBeenCalledTimes(1);
});

pg.each([
  { post_id: ok.id, published: true }, { post_id: ok.id }, { published: true },
  { published: 'false' }, { permalink_url: ok.permalink_url }, { is_published: true },
])('contradictory private upload %j holds without a feed request', async evidence => {
  const { db, org, where, a, b, submit } = await withPhoto();
  const [{ postId }] = await submit();
  const [root] = await a.worker.getPostsList(org.id, postId);
  due(postId);
  send.mockResolvedValueOnce({ id: '987', ...evidence }).mockResolvedValue(ok);
  for (const { worker } of [a, b]) {
    await expect(worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  }
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][3]).toBe(true);
  expect(await db.oursFacebookPublish.findFirst({ where })).toMatchObject({ confirmedAt: null, photoId: null });
  expect(await db.oursFacebookPilot.findFirst({ where })).toMatchObject({ heldPostId: postId });
});

pg('Calendar returns the fixed hold warning and filters unrecognised raw error text', async () => {
  const { db, org, where, a, b, create } = await setup();
  const [{ postId }] = await create();
  const [root] = await a.worker.getPostsList(org.id, postId);
  due(postId);
  const range = () => b.repo.getPosts(org.id, {
    startDate: '2098-07-12', endDate: '2098-07-13', customer: undefined,
  });
  send.mockRejectedValueOnce(new Error('private detail'));
  await expect(a.worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  await a.worker.changeState(postId, 'ERROR', 'private detail', [root]);
  const [card] = await range();
  expect(card.error).toBe('Publishing is on hold. Check the Facebook Page and contact support before posting again.');
  await db.post.updateMany({ where: { ...where, id: postId }, data: { error: card.error + ' private detail' } });
  expect((await range())[0].error).toBeNull();
});

pg.each(['cancel first', 'claim first', 'lost reply', 'stale group'])(
  'Calendar deletion confirms only the matching committed root, %s', async order => {
    const { a, b, create, org, db, where } = await setup();
    const [{ postId }] = await create();
    const [root] = await a.worker.getPostsList(org.id, postId);
    due(postId);
    const warn = vi.fn();
    const refresh = vi.fn();
    const group = order === 'stale group' ? 'obsolete' : root.group;
    const request = vi.fn(async () => {
      try {
        const reply = await b.controller.deletePost(org, group);
        if (order === 'lost reply') throw new Error('lost');
        return Response.json(reply);
      } catch (error) {
        if (error instanceof Error && 'status' in error && error.status === 409) return Response.json({}, { status: 409 });
        throw error;
      }
    });
    const remove = () => deleteCalendarPosts(request, [{ group, id: postId }], warn, refresh);
    const run = () => a.worker.postSocialPending(root.integration, [root]);
    if (order === 'claim first') {
      send.mockImplementationOnce(async () => {
        expect(await remove()).toBe(false);
        return ok;
      });
      await expect(run()).resolves.toMatchObject([{ postId: ok.id }]);
    } else {
      expect(await remove()).toBe(order === 'cancel first');
      if (order !== 'stale group') await expect(run()).rejects.toMatchObject(held);
    }
    expect(request).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    if (order === 'cancel first') expect(warn).not.toHaveBeenCalled();
    else expect(warn).toHaveBeenCalledWith('Cancellation was not confirmed. Check the Page before posting again.');
    const cancelled = order === 'cancel first' || order === 'lost reply';
    expect(!!(await db.post.findFirstOrThrow({ where })).deletedAt).toBe(cancelled);
    expect(send).toHaveBeenCalledTimes(order === 'claim first' ? 1 : 0);
  }
);

pg('a timeout during private upload cannot turn a subsequent confirmed feed into a Calendar failure', async () => {
  const { db, org, where, a, b, submit } = await withPhoto();
  const [{ postId }] = await submit();
  const [root] = await a.worker.getPostsList(org.id, postId);
  due(postId);
  send.mockImplementationOnce(async () => {
    await expect(b.controller.deletePost(org, root.group)).rejects.toMatchObject(refused);
    await b.worker.changeState(postId, 'ERROR', 'timeout', [root]);
    return { id: '987', published: false };
  }).mockResolvedValueOnce(ok);
  await expect(a.worker.postSocialPending(root.integration, [root])).resolves.toMatchObject([{ postId: ok.id }]);
  expect(await db.post.findFirst({ where })).toMatchObject({
    state: 'PUBLISHED', deletedAt: null, releaseId: ok.id, error: null,
  });
  expect(await db.oursFacebookPilot.findFirst({ where })).toMatchObject({ heldPostId: null });
  expect(send).toHaveBeenCalledTimes(2);
});

pg('a disabled worker failure holds the due revision without a claim or provider call', async () => {
  const { db, org, where, a, b, activation, create } = await setup();
  const [{ postId }] = await create();
  const [root] = await a.worker.getPostsList(org.id, postId);
  due(postId);
  vi.stubEnv('OURS_FACEBOOK_PILOT', undefined);
  await expect(a.worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  await b.worker.changeState(postId, 'ERROR', 'disabled', [root]);
  vi.stubEnv('OURS_FACEBOOK_PILOT', activation);
  await expect(a.worker.postSocialPending(root.integration, [root])).rejects.toMatchObject(held);
  expect(await db.post.findFirst({ where })).toMatchObject({ state: 'ERROR' });
  expect(await db.oursFacebookIntent.findFirst({ where })).toMatchObject({ state: 'HELD' });
  expect(await db.oursFacebookPilot.findFirst({ where })).toMatchObject({ heldPostId: null });
  expect(await db.oursFacebookPublish.count({ where })).toBe(0);
  expect(send).not.toHaveBeenCalled();
});

// OURS (2026-12-17): exercise the actual operator protocol against two
// independent clients. No workflow, provider or production boot is used.
async function supervised(pageId: string, customer = false) {
  const f = await setup('Sample', pageId);
  const { db, where, ownerId, id: integrationId, other } = f;
  const audit = { ...where, actor: 'operator', reason: 'offline verification' };
  if (customer) await db.oursUsageCounter.createMany({
    data: ['schedulerTrialSignups', 'publicTrialSignups'].map(metric => ({ ...where, period: 'lifetime', metric, used: 1 })),
  });
  onTestFinished(async () => {
    await db.oursFacebookGrant.deleteMany({ where });
    await db.oursFacebookControl.deleteMany();
    await db.integration.updateMany({ where, data: { deletedAt: new Date() } });
    await db.oursFacebookPilot.deleteMany({ where });
    await db.oursFacebookIntent.deleteMany({ where });
  });
  const scope = () => scopeWorkspace(db, { ...audit, customer, ownerId });
  const channel = () => db.integration.findFirstOrThrow({ where: { ...where, id: integrationId } });
  const input = async (expectedPreviousId: string | null = null) => ({
    ...audit, pageId, integrationId, ownerId, expectedPreviousId,
    generation: (await db.oursFacebookScope.findUniqueOrThrow({ where })).generation,
    connectedAt: (await channel()).updatedAt, authorityVerified: true as const, dispatchDrained: true as const,
  });
  const revoke = (grantId: string) => revokePage(other, { ...audit, grantId });
  const approve = async (previous?: string) => approvePage(db, await input(previous));
  return { ...f, scope, input, approve, revoke, channel };
}

pg('one boot, one concurrent approval winner, claim before revoke, then a fresh customer approval and edit', async () => {
  const owner = await supervised('701');
  await expect(owner.scope()).rejects.toMatchObject(refused);
  const boot = vi.spyOn(capability, 'pilotBoot').mockReturnValue('one-boot');
  await owner.scope();
  await expect(owner.create()).rejects.toMatchObject(refused);
  const approval = await owner.input();
  const races = await Promise.allSettled([owner.db, owner.other].map(db => approvePage(db, approval)));
  const winners = races.filter(r => r.status === 'fulfilled');
  expect(winners).toHaveLength(1);
  const grant = (winners[0] as PromiseFulfilledResult<string>).value;
  const [{ postId }] = await owner.create();
  const [post] = await owner.a.worker.getPostsList(owner.org.id, postId);
  due(postId);
  const publish = () => owner.a.worker.postSocialPending(post.integration, [post]);
  const customer = await supervised('702', true);
  await expect(customer.create()).rejects.toMatchObject(refused);
  expect(await customer.db.oursUsageCounter.count({ where: { ...customer.where, metric: 'postsScheduled' } })).toBe(0);
  await customer.scope();
  await expect(customer.approve(grant)).rejects.toMatchObject(refused);
  send.mockImplementationOnce(async () => {
    await owner.revoke(grant);
    await expect(customer.approve(grant)).rejects.toMatchObject(refused);
    return { id: '701_11', permalink_url: 'https://www.facebook.com/701/posts/11' };
  });
  await expect(publish()).resolves.toMatchObject([{ postId: '701_11' }]);
  await expect(publish()).rejects.toMatchObject(held);
  await expect(owner.revoke(grant)).rejects.toMatchObject(refused);
  vi.mocked(Date.now).mockReturnValue(+date - 5000);
  await expect(customer.create()).rejects.toMatchObject(refused);
  await expect(customer.approve()).rejects.toMatchObject(refused);
  const next = await customer.approve(grant);
  const { create, a, b, org, id, db, where } = customer;
  const [{ postId: second }] = await create();
  const [old] = await a.worker.getPostsList(org.id, second);
  const edit = await b.controller.getPostsByGroup(org, old.group, b.session);
  await b.save(id, old.group, second, randomUUID(), 'Edited', [], 'schedule', date,
    'calendarCheck' in edit ? String(edit.calendarCheck) : undefined);
  const [root] = await a.worker.getPostsList(org.id, second);
  due(second);
  const run = () => b.worker.postSocialPending(root.integration, [root]);
  send.mockResolvedValueOnce({ id: '702_22', permalink_url: 'https://www.facebook.com/702/posts/22' });
  await expect(run()).resolves.toMatchObject([{ postId: '702_22' }]);
  await expect(run()).resolves.toMatchObject([{ postId: '702_22' }]);
  boot.mockRestore();
  vi.stubEnv('OURS_FACEBOOK_PILOT', JSON.stringify([org.id, id, '702', customer.ownerId]));
  await expect(run()).rejects.toMatchObject(held);
  await expect(a.save(id, makeId(10), makeId(10), randomUUID(), 'New', [], 'schedule',
    new Date(+date + 60000))).rejects.toMatchObject(refused);
  await customer.revoke(next);
  expect(await db.oursFacebookIntent.count({ where: { ...where, grantId: next, state: 'CONFIRMED' } })).toBe(1);
  expect(await db.oursUsageCounter.findFirst({ where: { ...where, metric: 'postsScheduled' } })).toMatchObject({ used: 1 });
  expect(send).toHaveBeenCalledTimes(2);
  expect(b.fallback).not.toHaveBeenCalled();
});

pg.each(['login', 'pick'])('same ID and token after %s never restore permission', async mode => {
  vi.spyOn(capability, 'pilotBoot').mockReturnValue('boot');
  const f = await supervised('703');
  const { db, org, where, a, id, other } = f;
  await f.scope();
  const approval = await f.input();
  const grant = await f.approve();
  const [{ postId }] = await f.create();
  const [post] = await a.worker.getPostsList(org.id, postId);
  const store = { model: other } as never;
  const connections = new IntegrationRepository(store, store, null, null, null, null, {
    encrypt: (x: string) => x, encryptFields: (x: unknown) => x, decryptFields: (x: unknown) => x,
  } as never);
  if (mode === 'login') {
    await connections.createOrUpdateIntegration(undefined, false, org.id, 'Page', undefined,
      'social', '703', 'facebook', 'fictional', '', 0, undefined, false, undefined, undefined, undefined, 'login');
  } else {
    await other.integration.updateMany({ where, data: { deletedAt: new Date() } });
    const login = await other.integration.create({ data: {
      ...where, internalId: 'login', rootInternalId: 'login', token: 'fictional', name: 'Login',
      type: 'social', providerIdentifier: 'facebook', inBetweenSteps: true,
    } });
    await connections.updateIntegration(login.id, { ...where, internalId: '703', token: 'fictional', inBetweenSteps: false }, login);
  }
  await db.integration.updateMany({ where: { ...where, id }, data: { updatedAt: approval.connectedAt } });
  expect((await f.input()).generation).not.toBe(approval.generation);
  await expect(a.save(id, makeId(10), makeId(10), randomUUID(), 'More')).rejects.toMatchObject(refused);
  due(postId);
  await expect(a.worker.postSocialPending(post.integration, [post])).rejects.toMatchObject(held);
  await f.revoke(grant);
  await expect(f.approve(grant)).rejects.toMatchObject(refused);
  await a.controller.deletePost(org, post.group);
  await expect(f.approve(grant)).resolves.toBeTruthy();
  await expect(a.worker.postSocialPending(post.integration, [post])).rejects.toMatchObject(held);
  expect(send).not.toHaveBeenCalled();
});

pg('revoke between preflight and save rolls back Calendar, usage and intent even after replacement', async () => {
  vi.spyOn(capability, 'pilotBoot').mockReturnValue('boot');
  const f = await supervised('704');
  await f.scope();
  const first = await f.approve();
  const write = f.a.repo.createOrUpdatePost.bind(f.a.repo);
  vi.spyOn(f.a.repo, 'createOrUpdatePost').mockImplementationOnce(async (...args) => {
    await f.revoke(first);
    await approvePage(f.other, await f.input(first));
    return write(...args);
  });
  await expect(f.create()).rejects.toMatchObject(refused);
  const { db, where } = f;
  expect(await db.oursCalendarSave.count({ where })).toBe(0);
  expect(await db.oursFacebookIntent.count({ where })).toBe(0);
  expect(await db.post.count({ where })).toBe(0);
  expect(await db.oursUsageCounter.findFirst({ where: { ...where, metric: 'postsScheduled' } })).toMatchObject({ used: 0 });
  expect(f.a.workflow).not.toHaveBeenCalled();
});

pg('refuses stale credentials, hard-off claim and revoke-first delivery, preserving HELD without a claim', async () => {
  const boot = vi.spyOn(capability, 'pilotBoot').mockReturnValue('boot');
  const f = await supervised('705');
  await f.scope();
  const grant = await f.approve();
  const [{ postId }] = await f.create();
  const [post] = await f.a.worker.getPostsList(f.org.id, postId);
  due(postId);
  const worker = f.a.worker;
  await expect(worker.postSocialPending({ ...post.integration, token: 'stale' }, [post])).rejects.toMatchObject(held);
  boot.mockReturnValue('another-boot');
  await expect(worker.postSocialPending(post.integration, [post])).rejects.toMatchObject(held);
  boot.mockRestore();
  await expect(worker.postSocialPending(post.integration, [post])).rejects.toMatchObject(held);
  await f.revoke(grant);
  vi.spyOn(capability, 'pilotBoot').mockReturnValue('boot');
  await expect(worker.postSocialPending(post.integration, [post])).rejects.toMatchObject(held);
  await worker.changeState(postId, 'ERROR', 'held', [post]);
  await expect(f.approve(grant)).rejects.toMatchObject(refused);
  expect(await f.db.oursFacebookPublish.count({ where: f.where })).toBe(0);
  expect(await f.db.oursFacebookIntent.findFirst({ where: f.where })).toMatchObject({ state: 'HELD' });
  expect(send).not.toHaveBeenCalled();
});

pg('an authorised Page does not authorise another Page, a mixed request, direct write or date move', async () => {
  const { a, db, org, where, id } = await setup();
  const { id: second } = await db.integration.create({
    data: { ...where, name: 'Second', providerIdentifier: 'facebook', type: 'social', internalId: '789', token: 'fictional' },
    select: { id: true },
  });
  const channel = (id: string) => ({
    integration: { id }, group: makeId(10), calendarSaveId: randomUUID(), settings: { post_type: 'post' },
    value: [{ id: makeId(10), content: '<p>Sample</p>', image: [] as string[], delay: 0 }],
  });
  const when = date.toISOString().slice(0, 19);
  const body = { type: 'schedule', date: when, tags: [] as string[], shortLink: false, posts: [channel(id), channel(second)] };
  await expect(a.controller.createPost(org, body, a.session)).rejects.toMatchObject(refused);
  await expect(a.save(second, makeId(10), makeId(10))).rejects.toMatchObject(refused);
  await expect(a.repo.createOrUpdatePost('schedule', org.id, when, channel(second) as never, [], 'API')).rejects.toMatchObject(refused);
  const post = await db.post.create({ data: {
    ...where, integrationId: second, group: makeId(10), content: 'Legacy', publishDate: date, state: 'ERROR',
  } });
  await expect(a.controller.changeDate(org, post.id, when, 'schedule')).rejects.toMatchObject(refused);
  await expect(a.repo.changeDate(org.id, post.id, when, false)).rejects.toMatchObject(refused);
  expect(await db.oursUsageCounter.count({ where: { ...where, metric: 'postsScheduled' } })).toBe(0);
  expect(a.workflow).not.toHaveBeenCalled();
});

pg('only an exclusive final Page with posting scope can be approved, while a separate ordinary workspace still schedules', async () => {
  vi.spyOn(capability, 'pilotBoot').mockReturnValue('boot');
  const f = await supervised('706');
  const other = await supervised('707');
  await f.scope();
  const { db, where } = f;
  await db.integration.updateMany({ where, data: { scopes: '[]' } });
  await expect(f.approve()).rejects.toMatchObject(refused);
  await db.integration.updateMany({ where, data: { scopes: '["pages_manage_posts"]' } });
  const duplicate = await db.integration.create({ data: {
    ...other.where, internalId: '706', providerIdentifier: 'facebook', token: 'fictional', type: 'social', name: 'Duplicate',
  } });
  await expect(f.approve()).rejects.toMatchObject(refused);
  await db.integration.updateMany({ where: { ...other.where, id: duplicate.id }, data: { deletedAt: new Date() } });
  await f.approve();
  await db.integration.updateMany({ where: { ...other.where, id: duplicate.id }, data: { deletedAt: null } });
  await expect(other.a.save(duplicate.id, makeId(10), makeId(10))).rejects.toMatchObject(refused);
  await other.create();
  expect(other.a.workflow).toHaveBeenCalledOnce();
  expect(await db.oursFacebookIntent.count({ where: other.where })).toBe(0);
});
