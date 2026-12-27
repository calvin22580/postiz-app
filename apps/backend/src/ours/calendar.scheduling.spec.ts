// OURS: run the signed-in routes, validation, scheduling loop and Prisma
// repositories. Only the database, providers and background work are fakes.
import 'reflect-metadata';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { Prisma, type Organization, type State } from '@prisma/client';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { PostsController } from '@gitroom/backend/api/routes/posts.controller';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { CalendarRepository } from '@gitroom/nestjs-libraries/ours/plans/calendar.repository';
import { CalendarService, PAST_SCHEDULE_MESSAGE } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { SENDING_NOW_MESSAGE } from '@gitroom/nestjs-libraries/ours/publishing/post.send';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { allowancePeriod, PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { PAID_PLANS, TRIAL_PLAN } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import type { CalendarRequest } from '@gitroom/nestjs-libraries/ours/plans/calendar.editor';
import { FAILED_RETRY_MESSAGE } from '@gitroom/nestjs-libraries/ours/plans/calendar.failed';
import { CHANNEL_REMOVED_MESSAGE, channelDisabledMessage } from '@gitroom/nestjs-libraries/ours/publishing/channel.availability';
import { calendarEdit } from '@gitroom/frontend/ours/calendar/calendar.edit';
import { CalendarDateDto, type CalendarCardDto } from '@gitroom/nestjs-libraries/ours/plans/dtos/calendar.card.dto';
import { CalendarPlanGuard } from './calendar.plan.guard';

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
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('sharp', () => ({ default: vi.fn() }));

const org = { id: 'signed-in' } as Organization;
const date = '2099-08-01T10:30:00';
const limit = TRIAL_PLAN.limits.postsScheduled;
const channel = (id?: string, integration = 'a', ...replies: string[]) => ({
  group: 'editor-group', integration: { id: integration }, settings: {},
  value: [id, ...replies].map((id) => ({ id, content: 'A post', delay: 0, image: [] })),
});
const body = (type: string, ...posts: ReturnType<typeof channel>[]) =>
  ({ type, date, tags: [] as never[], shortLink: false, posts, organizationId: 'ignored' });
const stored = (id: string, state: State, parentPostId: string | null = null) => ({
  id, organizationId: org.id, state, group: id + '-group', integrationId: 'a', parentPostId, deletedAt: null as Date | null,
  creationMethod: 'WEB', updatedAt: new Date(0), integration: { providerIdentifier: 'sandbox' }, batchId: '',
  publishDate: undefined as Date | undefined, // set by `dated`, and by saves
});

function setup(used = 0, ...existing: ReturnType<typeof stored>[]) {
  const plan = { plan: 'trial', startedAt: new Date(), trialEndsAt: new Date('2100-01-01'), paymentProvider: 'none' };
  const usage = {
    findMany: async () => [] as never[],
    upsert: vi.fn(),
    updateMany: vi.fn(async ({ where, data }) => {
      expect(where).toMatchObject({ organizationId: org.id, metric: 'postsScheduled', period: allowancePeriod(plan).key });
      if ('lt' in where.used ? used >= where.used.lt : used <= where.used.gt) return { count: 0 };
      used += data.used.increment ?? -data.used.decrement;
      return { count: 1 };
    }),
  };
  const model = { oursPlanSubscription: { findUnique: async () => plan }, oursUsageCounter: usage };
  const prisma = { model } as never;
  // Each plan store uses the same in-memory Prisma client, including the
  // transaction wrapper when it is present.
  const stores = Array(PlanRepository.length).fill(prisma) as ConstructorParameters<typeof PlanRepository>;
  const plans = new PlanService(new PlanRepository(...stores), null as never);
  const refund = vi.spyOn(plans, 'giveBack');
  const rows = new Map(existing.map((row) => [row.id, row]));
  const beforeSave = vi.fn();
  const onWrite = vi.fn();
  let serial = 0;
  // Committed Calendar save keys (no rollback: only committed saves add one).
  const receipts: { organizationId: string; integrationId: string; saveId: string }[] = [];
  // Pictures in the media library that AI had a part in (ours/photos).
  const madeWithAi = new Set<string>();
  // Posts a run is sending now (post.send.ts).
  const sends: { rootId: string; state: string }[] = [];
  const member = {
    id: 'original-membership', userId: 'owner', updatedAt: new Date(1),
    user: { updatedAt: new Date(2) }, organization: { updatedAt: new Date(3) },
  };
  const access = {
    userOrganization: { findFirst: vi.fn(async () => member), updateMany: vi.fn(async () => ({ count: 1 })) },
    user: { updateMany: vi.fn(async () => ({ count: 1 })) },
    organization: { updateMany: vi.fn(async () => ({ count: 1 })) },
  };
  const database = (target: typeof rows) => ({
    ...access,
    integration: { findMany: async ({ where }: any) => where.id.in.map((id: string) => ({ id, providerIdentifier: 'sandbox' })) },
    oursFacebookPilot: { findFirst: async (): Promise<null> => null },
    oursFacebookIntent: { findFirst: async (): Promise<null> => null }, // OURS (2026-12-17): unenrolled fixture

    oursPlanSubscription: model.oursPlanSubscription, // OURS (2026-12-17): write-time plan read
    post: {
      findMany: async ({ where }: any) => [...target.values()].filter(
        (p) => p.organizationId === where.organizationId && (where.group ? p.group === where.group && !p.deletedAt :
          !where.OR ? [where.id.in ?? where.id].flat().includes(p.id) :
          where.OR[0].id.in.includes(p.id) ||
          // As CalendarRepository.existing(): every live row of the groups.
          (!p.deletedAt && where.OR[1].group.in.includes(p.group))
        )
      ),
      findUnique: async ({ where }: any) => {
        const row = target.get(where.id);
        if (!row) return null;
        const same = Object.entries(where).every(([key, value]) => {
          const storedValue = row[key as keyof typeof row];
          return value instanceof Date && storedValue instanceof Date
            ? storedValue.getTime() === value.getTime()
            : storedValue === value;
        });
        return same ? row : null;
      },
      findFirst: async ({ where }: any) => where.group
        ? [...target.values()].find((row) =>
            row.organizationId === where.organizationId && row.group === where.group &&
            !row.deletedAt && !row.parentPostId &&
            (!where.integrationId || where.integrationId === row.integrationId)
          ) ?? null
        : null,
      count: async ({ where }: any) => [...target.values()].filter(
        (p) => p.organizationId !== where.organizationId.not && where.id.in.includes(p.id)
      ).length,
      upsert: async ({ where, create, update }: any) => {
        onWrite(where.id);
        const old = target.get(where.id);
        const data = old ? update : create;
        // A new editor ID is the upsert lookup key, not the created row's ID.
        const row = {
          ...(old || stored('generated-' + ++serial, 'QUEUE')),
          group: data.group, integrationId: data.integration.connect.id, state: data.state ?? old?.state ?? 'QUEUE',
          parentPostId: data.parentPost?.connect?.id ?? null, batchId: data.batchId,
          publishDate: data.publishDate, updatedAt: new Date(),
        };
        target.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        onWrite(where.id);
        // As Prisma's @updatedAt: every update moves it on unless it is given.
        const row = { ...target.get(where.id), updatedAt: new Date(), ...data };
        target.set(where.id, row);
        return row;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, row] of target) {
          if (row.organizationId !== where.organizationId || row.group !== where.group || row.deletedAt) continue;
          if (where.integrationId && where.integrationId !== row.integrationId) continue;
          target.set(id, { ...row, ...data });
          count++;
        }
        return { count };
      },
    },
    tagsPosts: { deleteMany: vi.fn() },
    comments: { findMany: async (): Promise<never[]> => [] },
    oursPostSend: { findMany: async ({ where }: any) => sends.filter((row) => where.rootId.in.includes(row.rootId)) },
    oursPhotoCopy: { findMany: async ({ where }: any) => {
      expect(where).toMatchObject({ organizationId: org.id, madeWithAi: true });
      return where.mediaId.in.filter((id: string) => madeWithAi.has(id)).map((mediaId: string) => ({ mediaId }));
    } },
    oursCalendarSave: {
      create: async ({ data }: any) => (receipts.push(data), { id: 'receipt-' + receipts.length }),
      findMany: async ({ where }: any) => receipts.filter((row) => row.organizationId === where.organizationId &&
        where.OR.some((key: any) => key.integrationId === row.integrationId && key.saveId === row.saveId)
      ).map(({ integrationId }) => ({ integrationId })),
    },
  });
  const live = database(rows);
  const db = { model: { ...live, $transaction: async (run: (tx: typeof live) => Promise<unknown>) => run(live) } } as never;
  const transaction = { model: {
    $transaction: async (run: (tx: ReturnType<typeof database>) => Promise<unknown>, options: unknown) => {
      expect(options).toEqual({ isolationLevel: 'RepeatableRead' });
      beforeSave();
      const copy = new Map(rows);
      const result = await run(database(copy));
      for (const [key, row] of copy) rows.set(key, row);
      return result;
    },
  } };
  const repository = new PostsRepository(db, db, db, db, db, db, { decryptFields: (row: unknown) => row } as never);
  const provider = { checkValidity: () => true, maxLength: () => 100 };
  // channels disabled or removed since the editor chose them (QA R12-003)
  const off = new Set<string>();
  const removed = new Set<string>();
  const integrations = { getIntegrationById: async (_org: string, id: string) =>
    removed.has(id) ? null : ({ id, name: 'Sandbox · ' + id, providerIdentifier: 'sandbox', disabled: off.has(id) }) };
  const media = { getMediaById: async (id: string) => ({ id, organizationId: org.id, status: 'ready', path: 'https://media.invalid/ready.jpg' }) };
  const posts = new PostsService(
    repository, { getSocialIntegration: () => provider } as never, integrations as never,
    media as never, null, null, null, null, null
  );
  const workflow = vi.spyOn(posts, 'startWorkflow').mockResolvedValue(undefined);
  const store = new CalendarRepository(db, transaction as never);
  const calendar = new CalendarService(posts, store, plans);
  const guard = new CalendarPlanGuard(new Reflector(), plans, posts, store);
  const controller = new PostsController(posts, calendar, null, null);
  const save = async (input: ReturnType<typeof body>) => {
    const request = { method: 'POST', org, body: input };
    await guard.canActivate(new ExecutionContextHost([request], PostsController, controller.createPost));
    return controller.createPost(org, input);
  };
  const move = async (id: string, action: 'schedule' | 'update' = 'schedule', when = date, calendarCard?: CalendarCardDto) => {
    const request = { method: 'PUT', org, params: { id }, body: { action, date: when, calendarCard } };
    await guard.canActivate(new ExecutionContextHost([request], PostsController, controller.changeDate));
    return controller.changeDate(org, id, when, action, calendarCard && { calendarCard });
  };
  return { access, member, save, move, controller, plans, plan, posts, workflow, refund, usage, rows, onWrite, beforeSave, off, removed, sends, madeWithAi, used: () => used };
}

describe('signed-in calendar scheduling', () => {
  it('rejects malformed save IDs and incomplete keyed batches before any reservation', async () => {
    const app = setup();
    const valid = '63a54213-200d-4029-bf4f-c37e2349f1f0';
    const keyed = (calendarSaveId: unknown) => ({ ...channel(), calendarSaveId });
    for (const id of [null, '', 1, [valid], valid.toUpperCase(), valid + ' ', valid.replace('-4', '-3'), valid.replace('-b', '-f')]) {
      await expect(app.save(body('schedule', keyed(id)))).rejects.toMatchObject({ status: 400 });
    }
    await expect(app.save(body('schedule', keyed(valid), channel('other', 'b')))).rejects.toMatchObject({ status: 400 });
    await expect(app.save(body('schedule', keyed(valid), keyed(valid)))).rejects.toMatchObject({ status: 400 });
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it('asks for the “made with AI” label on every channel’s post with one of our AI-made pictures', async () => {
    const app = setup();
    app.madeWithAi.add('advert');
    const saved = vi.spyOn(app.posts, 'createPost');
    const withPictures = (integration: string, settings: object, ...images: string[][]) => {
      const post = channel(undefined, integration, ...images.slice(1).map(() => undefined as string));
      return { ...post, settings, value: post.value.map((part, i) => ({
        ...part, image: images[i].map((id) => ({ id, path: `https://media.invalid/${id}.jpg` })) as never[],
      })) };
    };
    await app.save(body('schedule',
      // the owner unticked it, and it's in a comment
      withPictures('a', { made_with_ai: false }, ['own'], ['own', 'advert']),
      withPictures('b', {}, ['own']), withPictures('c', { made_with_ai: true }, ['own']), channel(undefined, 'd')));
    const settings = saved.mock.calls[0][1].posts.map((post) => (post.settings as { made_with_ai?: boolean }).made_with_ai);
    expect(settings).toEqual([true, undefined, true, undefined]);
  });

  it('refuses to edit or move a post while it is being sent, and uses no allowance', async () => {
    const app = setup(0, stored('queued', 'QUEUE'));
    app.sends.push({ rootId: 'queued', state: 'SENDING' });
    const refused = { status: 400, message: SENDING_NOW_MESSAGE };
    await expect(app.save(body('schedule', channel('queued')))).rejects.toMatchObject({ ...refused, response: { calendarRefused: true } });
    await expect(app.save(body('update', channel('queued')))).rejects.toMatchObject(refused);
    await expect(app.move('queued')).rejects.toMatchObject(refused);
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    expect(app.used()).toBe(0);
    app.sends.length = 0;
    await app.move('queued');
    expect(app.workflow).toHaveBeenCalledTimes(1);
  });

  it('refuses to queue a post for a time that has passed, which would publish at once', async () => {
    const app = setup(0, stored('queued', 'QUEUE'), stored('live', 'PUBLISHED'), stored('draft', 'DRAFT'),
      stored('failed', 'ERROR'), stored('reply', 'QUEUE', 'queued'));
    const past = new Date(Date.now() - 60 * 60 * 1000).toISOString().slice(0, 19);
    const at = (type: string, when: string, ...posts: ReturnType<typeof channel>[]) => ({ ...body(type, ...posts), date: when });
    const own = { ...channel('own', 'b'), date: past };
    const refused = { status: 400, message: PAST_SCHEDULE_MESSAGE, response: { calendarRefused: true } };
    for (const request of [
      at('schedule', past, channel()), at('schedule', past, channel('new-id')), body('schedule', own),
      // No "already passed" dialog upstream for a draft (assistant drafts too) or a failed post.
      at('schedule', past, channel('draft')), at('schedule', past, channel('failed')),
      // A stored reply promoted to a root, or a post moved to another channel.
      at('schedule', past, channel('reply')), at('schedule', past, channel('queued', 'b')),
      // An update that adds a channel inserts a queued root the hourly sweep would publish.
      at('update', past, channel('added', 'b')),
    ]) {
      await expect(app.save(request)).rejects.toMatchObject(refused);
    }
    for (const id of ['queued', 'failed', 'live']) await expect(app.move(id, 'schedule', past)).rejects.toMatchObject(refused);
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    // "Post now", drafts, a slow save of "now", queued and published posts
    // (upstream asks first) and updates of stored posts are left alone.
    await app.save(at('now', past, channel()));
    await app.save(at('draft', past, channel('later-draft')));
    await app.save(at('schedule', new Date(Date.now() - 30 * 1000).toISOString().slice(0, 19), channel('just-now')));
    await app.save(at('schedule', past, channel('queued')));
    await app.save(at('update', past, channel('live')));
    await app.move('draft', 'schedule', past);
    await app.move('live', 'update', past);
    expect(app.rows.get('draft')?.state).toBe('DRAFT');
    expect(app.used()).toBe(2);
  });

  it('reports a committed save on a delayed retry instead of refusing its now-passed time', async () => {
    const app = setup();
    const keyed = (id: string | undefined, calendarSaveId: string) => ({ ...channel(id), calendarSaveId });
    const soon = new Date(Date.now() + 60 * 1000).toISOString().slice(0, 19);
    // The save commits under a generated ID, but its reply is lost. The
    // editor retries with its own ID and key once the time has passed.
    const request = { ...body('schedule', keyed('editor-id', '63a54213-200d-4029-bf4f-c37e2349f1f0')), date: soon };
    await app.save(request);
    expect(app.rows.has('editor-id')).toBe(false);
    const later = Date.now() + 60 * 60 * 1000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    await expect(app.save(request)).rejects.toMatchObject({
      status: 409, response: { calendarAlreadySaved: true, savedIntegrationIds: ['a'] },
    });
    // An unsaved request for the same passed time is still refused.
    await expect(app.save({ ...request, posts: [keyed(undefined, 'c8d3f1a2-5b6e-4f70-8a91-b2c3d4e5f607')] }))
      .rejects.toMatchObject({ status: 400, message: PAST_SCHEDULE_MESSAGE });
    expect(app.used()).toBe(1);
    expect(app.workflow).toHaveBeenCalledOnce();
  });

  it('enforces the same trial allowance as weekly approvals on every new queue entry', async () => {
    const app = setup(0, stored('draft', 'DRAFT'), stored('failed', 'ERROR'), stored('live', 'PUBLISHED'));
    for (let i = 0; i < limit; i++) await app.plans.claim(org.id, 'postsScheduled');
    await expect(app.plans.claim(org.id, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    for (const request of [
      body('schedule', channel()), body('schedule', channel('editor-id')), body('now', channel()),
      body('update', channel('unsaved')), body('schedule', channel('draft')),
      body('schedule', channel('live')), body('schedule', channel('failed', 'b')),
    ]) {
      await expect(app.save(request)).rejects.toMatchObject({ status: 403, message: expect.stringContaining('free trial') });
    }
    await expect(app.move('live')).rejects.toMatchObject({ status: 403, response: { planLimit: 'calendar-retry' } });
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    expect(app.used()).toBe(limit);
  });

  it('keeps queued edits, date moves, updates, drafts and cancellation free at the limit', async () => {
    const app = setup(limit, stored('queued', 'QUEUE'), stored('draft', 'DRAFT'), stored('live', 'PUBLISHED'));
    await app.save(body('schedule', channel('queued', 'a', 'new-comment')));
    await app.save(body('update', channel('live'), channel('draft')));
    await app.move('queued');
    await app.move('draft');
    await app.move('live', 'update');
    await app.save(body('draft', channel('new')));
    await app.save(body('draft', channel('queued')));
    await app.controller.deletePost(org, 'editor-group');
    expect(app.rows.get('live')?.state).toBe('PUBLISHED');
    expect(app.rows.get('draft')?.state).toBe('DRAFT');
    expect(app.rows.get('queued')?.state).toBe('DRAFT');
    expect(app.usage.updateMany).not.toHaveBeenCalled();
  });

  it('uses the paid billing period and limit, including for inserts through update', async () => {
    const starter = PAID_PLANS[0];
    const app = setup(starter.limits.postsScheduled - 1);
    app.plan.plan = starter.key;
    const [created] = await app.save(body('update', channel('unsaved')));
    expect(app.rows.get(created.postId)?.state).toBe('QUEUE');
    await expect(app.save(body('now', channel('second')))).rejects.toThrow(starter.name);
    expect(app.used()).toBe(starter.limits.postsScheduled);
  });

  it('reserves one per new channel root, keeping thread replies, the shared batch and independent dates', async () => {
    const app = setup(0, stored('queued', 'QUEUE'));
    const otherDate = '2099-08-07T16:00:00';
    const request = body('schedule', channel('queued'), channel('same-id', 'b', 'reply'), channel('same-id', 'c'));
    Object.assign(request.posts[2], { date: otherDate });
    const result = await app.save(request);
    expect(result.map((item) => item.integration)).toEqual(['a', 'b', 'c']);
    expect(app.used()).toBe(2);
    expect(app.rows.size).toBe(4);
    expect(app.rows.get(result[2].postId)).toMatchObject({ publishDate: new Date(otherDate) });
    expect(app.rows.get(result[1].postId)).toMatchObject({ publishDate: new Date(date) });
    expect(new Set([...app.rows.values()].map((p) => p.batchId)).size).toBe(1);
    expect(app.workflow).toHaveBeenCalledTimes(3);
  });

  // A request can reuse the original group when adding another channel.
  // Save that channel first or on its own without deleting the original.
  it.each(['draft', 'schedule'])('keeps the original when adding a channel via %s', async (type) => {
    for (const order of ['original first', 'new first', 'new only']) {
      const previous = { ...stored('original', 'QUEUE'), group: 'editor-group' };
      const reply = { ...stored('old-reply', 'QUEUE', 'original'), group: previous.group };
      const app = setup(1, previous, reply);
      const extra = channel('new', 'b');
      const edit = channel('original');
      const chosen = order === 'new only' ? [extra] : order === 'new first' ? [extra, edit] : [edit, extra];
      await app.save(body(type, ...chosen));
      const roots = [...app.rows.values()].filter((p) => !p.parentPostId && !p.deletedAt);
      expect(roots.map((p) => p.integrationId).sort()).toEqual(['a', 'b']);
      expect(app.rows.get('original')?.deletedAt).toBeNull();
      // A reply omitted by an actual edit still belongs to that edit's cleanup.
      expect(!!app.rows.get('old-reply')?.deletedAt).toBe(order !== 'new only');
      expect(app.used()).toBe(type === 'draft' ? 1 : 2);
    }
  });

  it.each(['draft', 'schedule'])('removes omitted replies when moving the same root via %s', async (type) => {
    const original = { ...stored('original', 'QUEUE'), group: 'editor-group' };
    const reply = { ...stored('reply', 'QUEUE', 'original'), group: original.group };
    const last = { ...stored('last', 'QUEUE', 'reply'), group: original.group };
    const app = setup(1, original, reply, last);
    await app.save(body(type, channel('original', 'b')));
    expect(app.rows.get('original')).toMatchObject({ integrationId: 'b', deletedAt: null });
    for (const id of ['reply', 'last']) {
      expect(app.rows.get(id)?.deletedAt).toBeInstanceOf(Date);
      expect(app.rows.get(id)?.parentPostId).toBeNull();
    }
    expect(app.used()).toBe(type === 'draft' ? 1 : 2);
  });

  it('counts draft approval and republishing once, then treats a second move as a queued edit', async () => {
    const app = setup(0, stored('draft', 'DRAFT'), stored('error', 'ERROR'), stored('published', 'PUBLISHED'));
    await app.save(body('schedule', channel('draft')));
    await app.save(body('now', channel('error')));
    await app.move('published');
    await app.move('published');
    expect(app.used()).toBe(2);
    expect([...app.rows.values()].every((p) => p.state === 'QUEUE')).toBe(true);
  });

  it('retries a failed post on the same channel without using another place, even at the limit', async () => {
    const app = setup(limit, stored('failed', 'ERROR'), stored('moved', 'ERROR'), stored('again', 'ERROR'));
    await app.save(body('schedule', channel('failed', 'a', 'new-comment')));
    await app.move('moved');
    await app.save(body('now', channel('again')));
    expect(['failed', 'moved', 'again'].map((id) => app.rows.get(id)?.state)).toEqual(['QUEUE', 'QUEUE', 'QUEUE']);
    expect(app.workflow).toHaveBeenCalledTimes(3);
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    expect(app.used()).toBe(limit);
  });

  it('still counts a failed post moved to another channel and refuses failed retries once the trial ends', async () => {
    const app = setup(0, stored('failed', 'ERROR'), stored('moved', 'ERROR'));
    await app.save(body('schedule', channel('failed', 'b')));
    expect(app.used()).toBe(1);
    // The trial ends after the guard has let the retry through.
    const validate = app.posts.validatePosts.bind(app.posts);
    vi.spyOn(app.posts, 'validatePosts').mockImplementationOnce(async (...args) => {
      app.plan.trialEndsAt = new Date(0);
      return validate(...args);
    });
    await expect(app.save(body('schedule', channel('moved')))).rejects.toThrow('free trial ended');
    expect(app.onWrite).toHaveBeenCalledTimes(1);
    await expect(app.move('moved')).rejects.toMatchObject({ status: 403, response: { planLimit: 'calendar-retry' } });
    await expect(app.save(body('schedule', channel('moved')))).rejects.toThrow('free trial ended');
    expect(app.rows.get('moved')?.state).toBe('ERROR');
    expect(app.used()).toBe(1);
  });

  it('does not mistake another channel, a reply or another organisation for a queued edit', async () => {
    const foreign = { ...stored('foreign', 'QUEUE'), organizationId: 'other' };
    const app = setup(limit, stored('root', 'QUEUE'), stored('reply', 'QUEUE', 'root'), foreign);
    for (const post of [channel('root', 'b'), channel('reply'), channel('foreign')]) {
      await expect(app.save(body('schedule', post))).rejects.toMatchObject({ status: 403 });
    }
    await expect(app.move('foreign')).rejects.toMatchObject({ status: 404 });
    await expect(app.move('reply')).rejects.toMatchObject({ status: 404 });
    expect(app.onWrite).not.toHaveBeenCalled();
  });

  it('refunds a partly reserved batch before saving anything when only one slot is left', async () => {
    const app = setup(limit - 1);
    // The marker lets the editor offer a retry with fewer channels at once.
    await expect(app.save(body('schedule', channel('one'), channel('two', 'b')))).rejects.toMatchObject({
      status: 403, message: expect.stringContaining('fewer channels'), response: { calendarRefused: true },
    });
    expect(app.refund).toHaveBeenCalledExactlyOnceWith(org.id, { metric: 'postsScheduled', period: 'trial' });
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    expect(app.used()).toBe(limit - 1);
  });

  it('marks a limit refusal before any write, with a free queued edit first or a single channel', async () => {
    const app = setup(limit, stored('queued', 'QUEUE'));
    for (const request of [body('schedule', channel('queued'), channel('new', 'b')), body('schedule', channel())]) {
      await expect(app.save(request)).rejects.toMatchObject({
        status: 403, message: expect.stringContaining('free trial'), response: { calendarRefused: true },
      });
    }
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    expect(app.used()).toBe(limit);
  });

  it('never marks a refusal that follows another channel’s write', async () => {
    const app = setup();
    app.onWrite.mockImplementation((id) => {
      if (id === 'two') throw new HttpException('Your plan allows two channel connections.', 403);
    });
    const failure = await app.save(body('schedule', channel('one'), channel('two', 'b'))).catch((error) => error);
    expect(failure).toBeInstanceOf(HttpException);
    expect(failure.getStatus()).toBe(403);
    expect(failure.getResponse()).not.toMatchObject({ calendarRefused: true });
    expect(app.rows.size).toBe(1);
  });

  it('rolls back the failing channel at a reply, keeps the committed channel and returns unused tickets', async () => {
    const app = setup();
    app.onWrite.mockImplementation((id) => { if (id === 'bad-reply') throw new Error('reply failed'); });
    await expect(app.save(body('schedule', channel('one'), channel('two', 'b', 'bad-reply'), channel('three', 'c'))))
      .rejects.toThrow('reply failed');
    expect(app.rows.size).toBe(1);
    expect(app.workflow).toHaveBeenCalledTimes(1);
    expect(app.refund).toHaveBeenCalledTimes(2);
    expect(app.used()).toBe(1);
  });

  it('never refunds a committed republish if the following comment cleanup fails', async () => {
    const app = setup(0, stored('failed', 'PUBLISHED'));
    vi.spyOn(app.posts, 'detachStaleAnchors').mockRejectedValueOnce(new Error('cleanup failed'));
    await expect(app.save(body('schedule', channel('failed'), channel('two', 'b')))).rejects.toThrow('cleanup failed');
    expect(app.rows.get('failed')?.state).toBe('QUEUE');
    expect(app.used()).toBe(1);
    expect(app.refund).toHaveBeenCalledTimes(1);
  });

  it('does not claim for bad input and refunds a republish whose date write fails', async () => {
    const app = setup(0, stored('failed', 'PUBLISHED'));
    const invalid = body('schedule', channel());
    invalid.posts[0].value[0].content = '';
    await expect(app.save(invalid)).rejects.toMatchObject({ status: 400 });
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    app.onWrite.mockImplementationOnce(() => { throw new Error('date failed'); });
    await expect(app.move('failed')).rejects.toThrow('date failed');
    expect(app.rows.get('failed')?.state).toBe('PUBLISHED');
    expect(app.refund).toHaveBeenCalledOnce();
    expect(app.used()).toBe(0);
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it('never re-queues a failed post at a time that has passed unless the owner chose Post now (R03-005)', async () => {
    const app = setup(0, stored('failed', 'ERROR'), stored('again', 'ERROR'), stored('live', 'PUBLISHED'));
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString().slice(0, 19);
    const at = (type: string, when: string, ...posts: ReturnType<typeof channel>[]) => ({ ...body(type, ...posts), date: when });
    const refused = { status: 400, message: FAILED_RETRY_MESSAGE, response: { calendarRefused: true } };
    for (const request of [
      // "Update" with the old time unchanged, however recently it failed.
      at('schedule', ago(60 * 60 * 1000), channel('failed')), at('schedule', ago(30 * 1000), channel('failed')),
      at('schedule', ago(0), channel('failed')),
      // Its own channel date, beside a new channel, or moved to another channel.
      body('schedule', { ...channel('failed'), date: ago(30 * 1000) }, channel('new-id', 'b')),
      at('schedule', ago(30 * 1000), channel('failed', 'b')),
    ]) {
      await expect(app.save(request)).rejects.toMatchObject(refused);
    }
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    // Saving the details keeps it failed and starts nothing. Published posts
    // are left to upstream's "republish?" question.
    await app.save(at('update', ago(30 * 1000), channel('failed'), channel('live')));
    await app.save(at('schedule', ago(30 * 1000), channel('live')));
    expect(app.rows.get('failed')?.state).toBe('ERROR');
    expect(app.workflow).toHaveBeenCalledOnce();
    // A deliberate retry: Post now, or a later time.
    await app.save(at('now', ago(60 * 60 * 1000), channel('failed')));
    await app.save(body('schedule', channel('again')));
    expect(app.rows.get('failed')?.state).toBe('QUEUE');
    expect(app.rows.get('again')).toMatchObject({ state: 'QUEUE', publishDate: new Date(date) });
    expect(app.workflow).toHaveBeenCalledTimes(3);
  });

  it('never re-queues a failed post dragged to a time that has passed, or to no readable time (R03-005)', async () => {
    const app = setup(0, stored('failed', 'ERROR'), stored('live', 'PUBLISHED'));
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString().slice(0, 19);
    const refused = { status: 400, message: FAILED_RETRY_MESSAGE, response: { calendarRefused: true } };
    // The current hour's slot is still open to a drop, a minute or an hour on.
    // A save's dates are checked by the DTO; a move's date is not.
    for (const when of [ago(60 * 1000), ago(59 * 60 * 1000), ago(0), 'not a date', '']) {
      await expect(app.move('failed', 'schedule', when)).rejects.toMatchObject(refused);
    }
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    expect(app.rows.get('failed')?.state).toBe('ERROR');
    // A published post keeps upstream's "republish?" question in the drag.
    await app.move('live', 'schedule', ago(60 * 1000));
    expect(app.rows.get('live')?.state).toBe('QUEUE');
    // A later time puts the failed post back in the queue.
    await app.move('failed');
    expect(app.rows.get('failed')).toMatchObject({ state: 'QUEUE', publishDate: new Date(date) });
    expect(app.workflow).toHaveBeenCalledTimes(2);
  });

  it('allows only one of several concurrent attempts for the last slot', async () => {
    const app = setup(limit - 1, stored('retry', 'PUBLISHED'));
    const results = await Promise.allSettled([
      app.save(body('schedule', channel('one'))), app.save(body('now', channel('two'))), app.move('retry'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected' && r.reason.status === 403)).toHaveLength(2);
    expect(app.used()).toBe(limit);
    expect(app.workflow).toHaveBeenCalledTimes(1);
  });

  it('refuses a stale free edit or date move if the post published in between', async () => {
    for (const move of [false, true]) {
      const app = setup(limit, stored('queued', 'QUEUE'));
      app.beforeSave.mockImplementationOnce(() => app.rows.set('queued', stored('queued', 'PUBLISHED')));
      await expect(move ? app.move('queued') : app.save(body('schedule', channel('queued'))))
        .rejects.toMatchObject({ status: 409 });
      expect(app.onWrite).not.toHaveBeenCalled();
      expect(app.workflow).not.toHaveBeenCalled();
    }
  });

  it('refunds the losing reservation on a concurrent approval of the same draft', async () => {
    const app = setup(0, stored('draft', 'DRAFT'));
    app.beforeSave.mockImplementationOnce(() => app.rows.set('draft', stored('draft', 'QUEUE')));
    await expect(app.save(body('schedule', channel('draft')))).rejects.toMatchObject({ status: 409 });
    expect(app.used()).toBe(0);
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it('returns the ticket when a concurrent write aborts the channel transaction', async () => {
    const app = setup(0, stored('failed', 'PUBLISHED'));
    app.onWrite.mockImplementationOnce(() => { throw Object.assign(new Error('write conflict'), { code: 'P2034' }); });
    await expect(app.move('failed')).rejects.toMatchObject({ status: 409 });
    expect(app.refund).toHaveBeenCalledOnce();
    expect(app.used()).toBe(0);
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it('rechecks trial expiry at claim time after the guard and validation', async () => {
    const app = setup();
    const validate = app.posts.validatePosts.bind(app.posts);
    vi.spyOn(app.posts, 'validatePosts').mockImplementationOnce(async (...args) => {
      app.plan.trialEndsAt = new Date(0);
      return validate(...args);
    });
    await expect(app.save(body('schedule', channel()))).rejects.toThrow('free trial ended');
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    expect(app.onWrite).not.toHaveBeenCalled();
  });

  it('keeps the expiry guard ahead of the allowance and leaves weekly WEB calls on their own ticket', async () => {
    const app = setup(0, stored('queued', 'QUEUE'));
    await app.plans.claim(org.id, 'postsScheduled');
    const weekly = await app.posts.mapTypeToPost(body('schedule', channel('weekly')) as never, org.id);
    await app.posts.createPost(org.id, weekly, 'WEB');
    expect(app.used()).toBe(1);
    app.plan.trialEndsAt = new Date(0);
    await expect(app.save(body('schedule', channel('new')))).rejects.toThrow('free trial ended');
    await app.save(body('schedule', channel('queued')));
    expect(app.used()).toBe(1);
  });
});

// The ordinary editor reads the group once, then sends separate requests
// for each save type. Guard even a draft-only request and an old client.
describe('signed-in Calendar edits of assistant posts', () => {
  const request = (id = 'owner', auth = 'first') => ({
    user: { id, sessionsValidAfter: null }, cookies: { auth }, headers: { auth: 'ignored' },
  }) as unknown as CalendarRequest;

  async function editor(state: State = 'DRAFT') {
    const initial = { ...stored('assistant', state), creationMethod: 'MCP', group: 'editor-group' };
    const app = setup(0, initial);
    const data = await app.controller.getPostsByGroup(org, initial.group, request());
    const loaded = JSON.parse(JSON.stringify(data));
    const input = (type: string) => body(type, ...calendarEdit([channel(initial.id)], [loaded]));
    const save = (type: string, req = request()) => app.controller.createPost(org, input(type), req);
    return { ...app, initial, input, save, loaded };
  }

  it.each(['draft', 'update', 'schedule', 'now'])('refuses stale %s before any channel consumes a place', async type => {
    const app = await editor();
    const next = { ...app.initial, state: 'QUEUE' as const, publishDate: new Date(date) };
    app.rows.set(next.id, next);
    const input = app.input(type);
    input.posts.unshift(channel('new', 'b'));
    await expect(app.controller.createPost(org, input, request())).rejects.toMatchObject({
      status: 409, message: expect.stringContaining('Copy your edits'),
    });
    expect(app.rows.get(next.id)).toEqual(next);
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it.each(['DRAFT', 'QUEUE', 'PUBLISHED', 'ERROR'] as const)('refuses old date requests for %s assistant posts', async state => {
    const app = await editor();
    app.rows.set('assistant', { ...app.initial, state });
    for (const action of ['schedule', 'update', undefined] as const) {
      await expect(app.controller.changeDate(org, 'assistant', date, action)).rejects.toMatchObject({
        status: 409, message: expect.stringContaining('editor'),
      });
    }
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it('resolves media on the opened version without repairing the assistant post', async () => {
    const initial = { ...stored('assistant', 'DRAFT'), creationMethod: 'MCP', group: 'editor-group',
      image: JSON.stringify([{ id: 'missing' }, { id: 'replaced', path: 'https://media.invalid/old.jpg' }]) };
    const app = setup(0, initial);
    const group = await app.controller.getPostsByGroup(org, initial.group, request());
    expect(group.posts[0].image.map(item => item.path)).toEqual(Array(2).fill('https://media.invalid/ready.jpg'));
    expect(app.onWrite).not.toHaveBeenCalled();
    await app.controller.createPost(org, body('draft', ...calendarEdit([channel(initial.id)], [group])), request());
    expect(app.onWrite).toHaveBeenCalledOnce();
  });

  it('refuses an old editor after rejoining or changing content in the same millisecond', async () => {
    const app = await editor();
    app.access.userOrganization.findFirst.mockResolvedValueOnce({ ...app.member, id: 'new-membership' });
    await expect(app.save('schedule')).rejects.toMatchObject({ status: 409 });
    const changed = { ...app.initial, content: 'A newer edit' };
    app.rows.set(changed.id, changed);
    await expect(app.save('schedule')).rejects.toMatchObject({ status: 409 });
    expect(app.usage.updateMany).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it.each(['userOrganization', 'user', 'organization'] as const)('rolls back and refunds a lost %s check', async key => {
    const app = await editor();
    app.access[key].updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(app.save('schedule')).rejects.toMatchObject({ status: 409 });
    expect(app.rows.get(app.initial.id)).toEqual(app.initial);
    expect(app.refund).toHaveBeenCalledOnce();
    expect(app.used()).toBe(0);
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it('requires the exact version, business, account and sign-in, even if still a draft', async () => {
    const app = await editor();
    for (const req of [request('member'), request('owner', 'second'), request('owner', '')]) {
      await expect(app.save('draft', req)).rejects.toMatchObject({ status: 409 });
    }
    await expect(app.controller.createPost({ ...org, id: 'other' }, app.input('draft'), request()))
      .rejects.toMatchObject({ status: 409 });
    app.rows.set(app.initial.id, { ...app.initial, updatedAt: new Date(1) });
    await expect(app.save('draft')).rejects.toMatchObject({ status: 409 });
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it('refuses missing checks, a group sweep or a stored root posted as a reply', async () => {
    const app = await editor('QUEUE');
    for (const part of [channel('assistant'), channel('new'), channel('new', 'b', 'assistant')]) {
      await expect(app.controller.createPost(org, body('draft', part), request())).rejects.toMatchObject({ status: 409 });
    }
    expect(app.onWrite).not.toHaveBeenCalled();
  });

  it('keeps separate channel checks and leaves new and duplicate forms alone', async () => {
    const { loaded } = await editor();
    const other = { integration: 'b', posts: [{ id: 'second' }], calendarCheck: 'other' };
    const duplicate = { ...channel('fresh'), group: 'fresh-group' };
    expect(calendarEdit([duplicate], [])).toEqual([duplicate]);
    expect(calendarEdit([channel('fresh', 'c')], [loaded, other])).toEqual([channel('fresh', 'c')]);
    expect(calendarEdit([channel('local-id', 'b', 'reply')], [loaded, other])[0]).toMatchObject({
      calendarCheck: 'other', value: [{ id: 'second' }, { id: 'reply' }],
    });
    expect(calendarEdit([channel('assistant')], [other, loaded])[0]).toMatchObject({ calendarCheck: loaded.calendarCheck });
  });

  it.each(['draft', 'schedule'])('rechecks the root inside the %s transaction and returns any place', async type => {
    const app = await editor();
    app.beforeSave.mockImplementationOnce(() =>
      app.rows.set(app.initial.id, { ...app.initial, updatedAt: new Date(1) }));
    await expect(app.save(type)).rejects.toMatchObject({ status: 409 });
    expect(app.beforeSave).toHaveBeenCalledOnce();
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    expect(app.used()).toBe(0);
  });

  it('allows a newly opened scheduled post to return to drafts deliberately', async () => {
    const app = await editor('QUEUE');
    await app.save('draft');
    expect(app.rows.get(app.initial.id)?.state).toBe('DRAFT');
    expect(app.used()).toBe(0);
  });
});

describe('just updating the details of a stored post', () => {
  const past = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 19);
  const at = (type: string, when: string, ...posts: ReturnType<typeof channel>[]) => ({ ...body(type, ...posts), date: when });
  const dated = (row: ReturnType<typeof stored>, publishDate: Date, integrationId = 'a') =>
    Object.assign(row, { publishDate, integrationId });

  it('keeps a queued channel at the time its workflow will post it', async () => {
    const queuedAt = new Date(Date.now() + 60 * 60 * 1000 + 123);
    const app = setup(0, dated(stored('queued', 'QUEUE'), queuedAt), dated(stored('second', 'QUEUE'), queuedAt, 'b'),
      dated(stored('moved', 'QUEUE'), queuedAt));
    const second = { ...channel('second', 'b', 'second-reply'), date: past() };
    await app.save(at('update', past(), channel('queued', 'a', 'reply'), second));
    // Both roots and their new replies.
    expect(app.rows.size).toBe(5);
    for (const row of app.rows.values()) expect(row.publishDate).toEqual(queuedAt);
    // A future date can't move it either: the update never restarts the workflow.
    await app.save(at('update', '2099-08-01T09:00:00', channel('queued')));
    expect(app.rows.get('queued')).toMatchObject({ state: 'QUEUE', publishDate: queuedAt });
    expect(app.used()).toBe(0);
    // Moved to another channel, it keeps its id, state and workflow, which
    // posts it there at the stored time.
    await app.save(at('update', past(), channel('moved', 'b')));
    expect(app.rows.get('moved')).toMatchObject({ integrationId: 'b', state: 'QUEUE', publishDate: queuedAt });
    expect(app.workflow).not.toHaveBeenCalled();
  });

  it('still saves the new date of a published, failed or draft post, and of a rescheduled one', async () => {
    const before = new Date('2099-01-01T08:00:00Z');
    const app = setup(0, dated(stored('live', 'PUBLISHED'), before), dated(stored('failed', 'ERROR'), before),
      dated(stored('draft', 'DRAFT'), before), dated(stored('queued', 'QUEUE'), before));
    const when = past();
    await app.save(at('update', when, channel('live'), channel('failed'), channel('draft')));
    for (const id of ['live', 'failed', 'draft']) expect(app.rows.get(id)?.publishDate).toEqual(new Date(when));
    expect(app.rows.get('live')?.state).toBe('PUBLISHED');
    // "Update and reschedule" restarts the workflow, so the date moves.
    await app.save(body('schedule', channel('queued')));
    expect(app.rows.get('queued')?.publishDate).toEqual(new Date(date));
    expect(app.workflow).toHaveBeenCalledOnce();
  });
});

// QA R12-003 review: a channel disabled or removed after the editor chose it
describe('a channel disabled or removed since it was chosen, through the Calendar route', () => {
  it('still saves an edit of a post queued before its channel was disabled, and its enabled siblings', async () => {
    const app = setup(0, stored('queued', 'QUEUE'), { ...stored('sibling', 'QUEUE'), integrationId: 'b' });
    app.off.add('a');
    // the editor's "Update" sends a queued post as a schedule
    await expect(app.save(body('schedule', channel('queued')))).resolves.toHaveLength(1);
    await expect(app.save(body('schedule', channel('queued'), channel('sibling', 'b')))).resolves.toHaveLength(2);
    // its enabled sibling saved as a draft, with the queued one in its own batch
    await expect(app.save(body('draft', channel('sibling', 'b')))).resolves.toHaveLength(1);
    expect(app.rows.get('queued')).toMatchObject({ state: 'QUEUE', integrationId: 'a' });
    expect(app.used()).toBe(0);
  });

  it('refuses a new schedule on the disabled channel before anything is written, and gives its place back', async () => {
    const app = setup();
    app.off.add('a');
    await expect(app.save(body('schedule', channel('new-a'), channel('new-b', 'b')))).rejects.toMatchObject({
      status: 400, response: { message: channelDisabledMessage('Sandbox · a'), calendarRefused: true },
    });
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.used()).toBe(0);
  });

  it('says a channel was removed, without a raw id, so the editor may offer the save again', async () => {
    const app = setup();
    app.removed.add('b');
    await expect(app.save(body('schedule', channel('new-a'), channel('new-b', 'b')))).rejects.toMatchObject({
      status: 400, response: { message: CHANNEL_REMOVED_MESSAGE, calendarRefused: true },
    });
    expect(app.onWrite).not.toHaveBeenCalled();
  });
});

// OURS (2026-12-22): the app's editor and cards send the version they loaded
// (QA R12-001, R12-005). Other callers send none and keep last-write-wins.
describe('versions sent by the app editor and calendar cards', () => {
  const when = new Date('2099-07-01T09:00:00Z');
  const queued = () => ({ ...stored('queued', 'QUEUE'), publishDate: when });
  const draft = () => ({ ...stored('draft', 'DRAFT'), publishDate: when });
  // What the editor sends, built by its own code from the group it opened.
  const opened = (id: string, updatedAt = new Date(0)) => ({ integration: 'a', group: id + '-group', posts: [{ id, updatedAt }] });
  const edit = (id: string, updatedAt?: Date) =>
    calendarEdit([{ ...channel(id), group: id + '-group' }], [opened(id, updatedAt)])[0];
  const stale = { status: 409, response: { calendarStale: true } };
  const card = (id: string, state = 'QUEUE', publishDate = when) =>
    ({ group: id + '-group', state, publishDate: publishDate.toISOString() }) as CalendarCardDto;

  it('refuses a stale update or schedule after a teammate saved the post as a draft', async () => {
    const app = setup(0, queued());
    // Tab B withdraws the post. Tab A still shows the scheduled version.
    await app.save(body('draft', edit('queued')));
    expect(app.rows.get('queued')?.state).toBe('DRAFT');
    app.onWrite.mockClear();
    app.workflow.mockClear();
    for (const type of ['update', 'schedule', 'now']) {
      await expect(app.save(body(type, edit('queued')))).rejects.toMatchObject({
        ...stale, response: { calendarStale: true, calendarRefused: true },
      });
    }
    expect(app.rows.get('queued')?.state).toBe('DRAFT');
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.workflow).not.toHaveBeenCalled();
    expect(app.usage.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a stale schedule after a teammate changed the draft', async () => {
    const app = setup(0, draft());
    await app.save(body('draft', edit('draft')));
    app.onWrite.mockClear();
    await expect(app.save(body('schedule', edit('draft')))).rejects.toMatchObject(stale);
    expect(app.rows.get('draft')?.state).toBe('DRAFT');
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.used()).toBe(0);
  });

  it('saves an unchanged post, and a caller with no version keeps last-write-wins', async () => {
    const app = setup(0, queued(), draft());
    await app.save(body('schedule', edit('draft')));
    expect(app.rows.get('draft')?.state).toBe('QUEUE');
    await app.save(body('draft', edit('queued')));
    // No version, as from older clients: upstream's behaviour, unchanged.
    await app.save(body('schedule', { ...channel('queued'), group: 'queued-group' }));
    expect(app.rows.get('queued')?.state).toBe('QUEUE');
  });

  it('checks again inside the write, after a save that lands between the check and the write', async () => {
    const app = setup(0, queued());
    app.beforeSave.mockImplementationOnce(() => {
      app.rows.set('queued', { ...app.rows.get('queued')!, updatedAt: new Date() });
    });
    await expect(app.save(body('update', edit('queued')))).rejects.toMatchObject(stale);
    expect(app.rows.get('queued')?.state).toBe('QUEUE');
  });

  it('rejects a malformed version before any write', async () => {
    const app = setup(0, queued());
    for (const calendarVersion of [null, 1, '', 'yesterday', '2026-12-22']) {
      await expect(app.save(body('update', { ...edit('queued'), calendarVersion } as never))).rejects.toMatchObject({ status: 400 });
    }
    expect(app.onWrite).not.toHaveBeenCalled();
  });

  it('refuses a drag from a card that a teammate has since edited or moved', async () => {
    const app = setup(0, queued());
    // A teammate edits the text in the editor, which gives the post a new group.
    await app.save(body('update', edit('queued')));
    app.onWrite.mockClear();
    await expect(app.move('queued', 'schedule', date, card('queued'))).rejects.toMatchObject(stale);
    expect(app.rows.get('queued')?.publishDate).toEqual(when);
    expect(app.onWrite).not.toHaveBeenCalled();

    const other = setup(0, queued());
    // A teammate drags it: same group, new date.
    await other.move('queued', 'schedule', '2099-07-05T09:00:00', card('queued'));
    const moved = other.rows.get('queued')!.publishDate;
    await expect(other.move('queued', 'schedule', date, card('queued'))).rejects.toMatchObject(stale);
    await expect(other.move('queued', 'schedule', date, card('queued', 'DRAFT', moved))).rejects.toMatchObject(stale);
    expect(other.rows.get('queued')?.publishDate).toEqual(moved);
    // The card as it is now, or no card at all (older clients), still moves it.
    await other.move('queued', 'schedule', '2099-07-06T09:00:00', card('queued', 'QUEUE', moved));
    await other.move('queued', 'schedule', date);
    expect(other.rows.get('queued')?.publishDate).toEqual(new Date(date));
  });

  it('validates the card body like the running app, leaving a body without one as it was', async () => {
    const pipe = new ValidationPipe({ transform: true });
    const read = (value: unknown) => pipe.transform(value, { type: 'body', metatype: CalendarDateDto });
    const old = { date, action: 'update' };
    const unversioned = await read(old);
    expect({ ...unversioned }).toEqual(old);
    expect(unversioned.calendarCard).toBeUndefined();
    const shown = card('queued');
    expect((await read({ ...old, calendarCard: shown })).calendarCard).toEqual(shown);
    for (const calendarCard of [{ ...shown, state: 'GONE' }, { ...shown, publishDate: 'soon' }, { ...shown, group: 1 }, 'card', []]) {
      await expect(read({ ...old, calendarCard })).rejects.toMatchObject({ status: 400 });
    }
  });

  // OURS (2026-12-22): one person saving in one tab is never refused (review of PR 216).
  const open = async (app: ReturnType<typeof setup>, group: string) => {
    const data = await app.controller.getPostsByGroup(org, group, undefined as never);
    return { integration: data.integration, group: data.group, posts: data.posts as { id: string; updatedAt: Date; image: unknown[] }[] };
  };

  // Media whose file the normaliser has replaced since the post was saved.
  const image = JSON.stringify([{ id: 'photo', path: 'https://media.invalid/original.mov' }]);

  it('opens a post whose media was refreshed since, and saves it', async () => {
    const app = setup(0, Object.assign(queued(), { image }));
    const loaded = await open(app, 'queued-group');
    // The editor shows the refreshed media, but reading it writes nothing.
    expect(JSON.stringify(loaded.posts[0].image)).toContain('ready.jpg');
    await app.posts.getPost(org.id, 'queued');
    expect(app.onWrite).not.toHaveBeenCalled();
    expect(app.rows.get('queued')?.updatedAt).toEqual(new Date(0));
    const [edited] = calendarEdit([{ ...channel('queued'), group: 'queued-group' }], [loaded]);
    edited.value[0].image = loaded.posts[0].image as never[];
    await expect(app.save(body('update', edited))).resolves.toBeDefined();
    expect(app.rows.get('queued')?.state).toBe('QUEUE');
  });

  it('saves each channel of one open editor in turn, and again after a refusal made before any write', async () => {
    const app = setup(0, Object.assign(queued(), { image }), Object.assign(draft(), { integrationId: 'b', image }));
    const loaded = [await open(app, 'queued-group'), await open(app, 'draft-group')];
    const [first, second] = calendarEdit([
      { ...channel('queued'), group: 'queued-group' }, { ...channel('draft', 'b'), group: 'draft-group' },
    ], loaded);
    const keyed = { ...first, calendarSaveId: '2f1d6c3e-8a4b-4c5d-9e6f-7a8b9c0d1e2f' };
    // "Just update" for the first channel, then "Schedule" for the second.
    await app.save(body('update', keyed));
    await expect(app.save({ ...body('schedule', second), date: '2001-01-01T09:00:00' }))
      .rejects.toMatchObject({ status: 400, message: PAST_SCHEDULE_MESSAGE });
    await app.save(body('schedule', second));
    expect(app.rows.get('draft')?.state).toBe('QUEUE');
    // A retry of the committed first save is recognised as saved, not stale.
    await expect(app.save(body('update', keyed))).rejects.toMatchObject({
      status: 409, response: { calendarAlreadySaved: true, savedIntegrationIds: ['a'] },
    });
  });

  it('refuses a drag from a card whose post was deleted since as stale, not missing', async () => {
    const app = setup(0, queued());
    await app.posts.deletePost(org.id, 'queued-group');
    await expect(app.move('queued', 'update', date, card('queued'))).rejects.toMatchObject({
      status: 409, response: { calendarStale: true, calendarRefused: true },
    });
    await expect(app.move('queued', 'update', date)).rejects.toMatchObject({ status: 404 });
  });

  it('says stale when the post was deleted or changed between the check and the write', async () => {
    const app = setup(0, queued());
    app.beforeSave.mockImplementationOnce(() => {
      app.rows.set('queued', { ...app.rows.get('queued')!, deletedAt: new Date() });
    });
    await expect(app.save(body('update', edit('queued')))).rejects.toMatchObject({
      status: 409, response: { calendarStale: true, calendarRefused: true },
    });

    // Two channels: the second goes stale after the first committed.
    const pair = setup(0, queued(), { ...draft(), integrationId: 'b' });
    const [first, second] = calendarEdit([
      { ...channel('queued'), group: 'queued-group' }, { ...channel('draft', 'b'), group: 'draft-group' },
    ], [opened('queued'), { ...opened('draft'), integration: 'b' }]);
    pair.beforeSave.mockImplementationOnce(() => undefined).mockImplementationOnce(() => {
      pair.rows.set('draft', { ...pair.rows.get('draft')!, updatedAt: new Date() });
    });
    const refusal = await pair.save(body('draft', first, second)).catch((error: HttpException) => error);
    expect(refusal).toMatchObject({ status: 409, response: { calendarStale: true } });
    expect((refusal as HttpException).getResponse()).not.toHaveProperty('calendarRefused');
  });

  it('says stale when a dragged post changes between the check and the write', async () => {
    const shown = card('queued');
    for (const change of [
      { updatedAt: new Date() },
      // The same millisecond as the version it showed: still a different date.
      { publishDate: new Date('2099-07-03T09:00:00Z') },
    ]) {
      const app = setup(0, queued());
      app.beforeSave.mockImplementationOnce(() => {
        app.rows.set('queued', { ...app.rows.get('queued')!, ...change });
      });
      await expect(app.move('queued', 'update', date, shown)).rejects.toMatchObject({
        status: 409, response: { calendarStale: true, calendarRefused: true },
      });
      expect(app.onWrite).not.toHaveBeenCalled();
    }
    // A competing transaction rolled the move back.
    const app = setup(0, queued());
    app.beforeSave.mockImplementationOnce(() => {
      throw new Prisma.PrismaClientKnownRequestError('write conflict', { code: 'P2034', clientVersion: 'test' });
    });
    await expect(app.move('queued', 'update', date, shown)).rejects.toMatchObject({
      status: 409, response: { calendarStale: true, calendarRefused: true },
    });
    // Without a card, as from older clients: the existing wording.
    app.beforeSave.mockImplementationOnce(() => {
      throw new Prisma.PrismaClientKnownRequestError('write conflict', { code: 'P2034', clientVersion: 'test' });
    });
    await expect(app.move('queued', 'update', date)).rejects.toMatchObject({ status: 409, message: 'This post changed. Refresh your calendar and try again.' });
  });
});
