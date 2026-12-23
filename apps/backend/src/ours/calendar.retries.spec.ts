// OURS (2026-12-15): two independent workers against a disposable PostgreSQL
// socket. Exercise dashboard validation, channel transactions and allowances.
import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { CalendarPlanGuard } from './calendar.plan.guard';
import { stripeClient } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';
import { monthlyPrice, paidSubscription } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe.fixture';
import { standardCounter } from '@gitroom/nestjs-libraries/ours/plans/autumn/scheduler';
import { STANDARD_RENEWAL_GRACE_MS } from '@gitroom/nestjs-libraries/ours/plans/standard.period';
// OURS (2026-12-17): use the same provider fake for both database clients.
import { enableScheduler } from '@gitroom/nestjs-libraries/ours/plans/autumn/scheduler.fixture';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { PrismaClient, type Organization } from '@prisma/client';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { PostsController } from '@gitroom/backend/api/routes/posts.controller';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';
import { SCHEDULER_STANDARD } from '@gitroom/nestjs-libraries/ours/plans/scheduler.plans';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { CalendarRepository } from '@gitroom/nestjs-libraries/ours/plans/calendar.repository';
import { CalendarService } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { TRIAL_PLAN } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { ErasureRepository } from '@gitroom/nestjs-libraries/ours/erasure/erasure.repository';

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

const socket = process.env.OURS_CALENDAR_TEST_SOCKET;
function storage() {
  if (!socket || !/^\/(?:private\/)?tmp\/kn-db\.\w{8}$/.test(socket) || !statSync(socket + '/.s.PGSQL.55737').isSocket()) {
    throw new Error('Expected the disposable PostgreSQL socket');
  }
  const model = new PrismaClient({
    datasourceUrl: 'postgresql://localqa@localhost:55737/postgres?schema=calendar_test&host=' + socket,
  });
  onTestFinished(() => model.$disconnect());
  return model;
}

function worker(model: PrismaClient, org: Organization) {
  const db = { model } as never;
  const repo = new PostsRepository(db, db, db, db, db, db, { decryptFields: (row: unknown) => row } as never);
  const provider = { getSocialIntegration: () => ({ maxLength: () => 5000, checkValidity: () => true }) };
  const integrations = {
    getIntegrationsList: (organizationId: string) => model.integration.findMany({ where: { organizationId }, select: { id: true } }),
    getIntegrationById: (organizationId: string, id: string) => model.integration.findFirst({
      where: { organizationId, id }, select: { id: true, providerIdentifier: true },
    }),
  };
  const posts = new PostsService(repo, provider as never, integrations as never, null, null, null, null, null, null);
  const workflow = vi.spyOn(posts, 'startWorkflow').mockResolvedValue(undefined);
  const billing = new PlanRepository(db, db, db, db);
  const plans = new PlanService(billing, integrations as never);
  const claim = vi.spyOn(plans, 'claim');
  const refund = vi.spyOn(plans, 'giveBack');
  // Pause after Calendar has reverified access but before its write transaction starts.
  const beforeWrite = vi.fn(async () => {});
  const afterWrite = vi.fn();
  const store = new CalendarRepository(db, { model: {
    $transaction: async (...args: Parameters<PrismaClient['$transaction']>) => {
      const writing = args[1]?.isolationLevel === 'RepeatableRead';
      if (writing) await beforeWrite();
      const result = await model.$transaction(...args);
      if (writing) afterWrite();
      return result;
    },
  } } as never);
  const controller = new PostsController(posts, new CalendarService(posts, store, plans), null, null);
  const save = (type: string, ...posts: ReturnType<typeof channel>[]) => controller.createPost(org, {
    type, posts, tags: [], shortLink: false, date: '2099-08-01T10:30:00',
  });
  const guard = new CalendarPlanGuard(new Reflector(), plans, posts, store);
  const guarded = async (post: ReturnType<typeof channel>) => {
    const request = { method: 'POST', org, body: { type: 'schedule', posts: [post] } };
    await guard.canActivate(new ExecutionContextHost([request], PostsController, controller.createPost));
    return save('schedule', post);
  };
  return { repo, store, workflow, plans, billing, claim, refund, save, posts, guarded, beforeWrite, afterWrite };
}

const temporaryId = (): string => randomUUID();
const channel = (id: string, calendarSaveId: string = randomUUID(), content = 'Initial') => ({
  integration: { id }, calendarSaveId, group: temporaryId(), settings: {},
  value: [{ id: temporaryId(), image: [] as never[], delay: 0, content }],
});
const duplicate = { status: 409, response: { calendarAlreadySaved: true, message: expect.any(String) } };

async function fixture() {
  const model = storage();
  const other = storage();
  const org = await model.organization.create({ data: { name: 'Fictional bakery' }, select: { id: true } }) as Organization;
  const where = { organizationId: org.id };
  await model.oursPlanSubscription.create({ data: { ...where, plan: 'trial', trialEndsAt: new Date('2099-01-01') } });
  const integration = () => model.integration.create({
    data: { ...where, name: 'Example', providerIdentifier: 'sandbox', type: 'social', internalId: randomUUID(), token: '' },
    select: { id: true },
  });
  const { id } = await integration();
  const usage = async () => (await other.oursUsageCounter.findFirst({
    where: { ...where, metric: 'postsScheduled' }, select: { used: true },
  }))?.used ?? 0;
  const read = () => other.post.findMany({ where, select: {
    id: true, content: true, group: true, settings: true, state: true, publishDate: true, updatedAt: true, deletedAt: true,
  } });
  const count = () => other.oursCalendarSave.count({ where });
  return { model, other, where, id, integration, usage, read, count, a: worker(model, org), b: worker(other, org) };
}

// Sign the same fictional checkout and paid invoice the local webhook receives.
// Stripe SDK responses, Autumn transport and workflow dispatch are simulated.
async function paidPilot() {
  const context = await fixture();
  const { model, where, a } = context;
  const { organizationId } = where;
  onTestFinished(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
  const plan = SCHEDULER_STANDARD;
  const price = monthlyPrice(plan, 'usd');
  const secret = 'whsec_fixture';
  for (const [key, value] of Object.entries({
    OURS_BILLING_MODE: 'stripe', OURS_SCHEDULER_STANDARD_MODE: 'test', FRONTEND_URL: 'http://localhost:4200',
    OURS_STRIPE_STANDARD_PRICE_ID: price.id, OURS_STRIPE_SECRET_KEY: 'sk_test_fixture', OURS_STRIPE_WEBHOOK_SECRET: secret,
  })) vi.stubEnv(key, value);
  const provider = enableScheduler(organizationId);
  const { control, calls } = provider;
  control.offline = true;
  await model.oursPlanSubscription.update({ where, data: { trialEndsAt: new Date(Date.now() + 86400_000) } });
  await model.oursUsageCounter.createMany({ data: ['publicTrialSignups', 'schedulerTrialSignups'].map(
    metric => ({ ...where, period: 'lifetime', metric, used: 1 }),
  ) });
  const stripe = stripeClient();
  const id = 'sub_' + randomUUID();
  const customer = 'cus_1';
  const owner = { id: customer, metadata: where, livemode: false };
  const metadata = { ...where, plan: plan.key, standardCustomer: customer };
  const page = { id: 'cs_' + randomUUID(), object: 'checkout.session', mode: 'subscription', livemode: false,
    customer, client_reference_id: organizationId, metadata };
  const paid = paidSubscription({ id, metadata, billing_cycle_anchor: Math.floor(Date.now() / 1000) - 3600 }, plan, 'usd');
  vi.spyOn(stripe.prices, 'list').mockResolvedValue({ data: [price] } as never);
  vi.spyOn(stripe.customers, 'search').mockResolvedValue({ data: [owner], has_more: false } as never);
  vi.spyOn(stripe.customers, 'retrieve').mockResolvedValue(owner as never);
  vi.spyOn(stripe.subscriptions, 'list').mockResolvedValue({ data: [], has_more: false } as never);
  vi.spyOn(stripe.subscriptions, 'retrieve').mockResolvedValue(paid as never);
  const checkout = vi.spyOn(stripe.checkout.sessions, 'create').mockResolvedValue({ ...page, url: 'https://fixture.invalid' } as never);
  const deliver = async (type: string, object: object) => {
    const payload = JSON.stringify({ id: 'evt_' + randomUUID(), object: 'event', created: Math.floor(Date.now() / 1000),
      type, data: { object }, livemode: false });
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
    expect(await a.plans.paymentWebhook('stripe', Buffer.from(payload), signature)).toEqual({ ok: true, retry: false });
  };
  await a.plans.changePlan(organizationId, plan.key, true);
  await deliver('checkout.session.completed', { ...page, status: 'complete', subscription: id, payment_status: 'unpaid' });
  await deliver('invoice.paid', { object: 'invoice', subscription: id, customer, livemode: false, billing_reason: 'subscription_create' });
  expect(calls).toEqual([]);
  expect(await model.oursCheckoutReservation.count({ where: {
    ...where, outcome: 'completed', externalId: id, settledAt: { not: null }, sessionDigest: { not: null },
  } })).toBe(1);
  const { standardPaidFrom } = await model.oursPlanSubscription.findUniqueOrThrow({ where });
  const period = standardCounter(standardPaidFrom, id);
  const verify = async (total: number, receipts = total) => {
    expect(checkout).toHaveBeenCalledOnce();
    expect(await context.count()).toBe(receipts);
    expect(await context.read()).toHaveLength(total);
    expect(await a.billing.getUsage(organizationId, 'trial')).toEqual({});
    expect((await a.billing.getUsage(organizationId, period)).postsScheduled ?? 0).toBe(total);
    expect(await model.oursUsageCounter.count({ where: { ...where, metric: { startsWith: 'pending:' } } })).toBe(0);
  };
  return { ...context, ...provider, verify };
}

describe.skipIf(!socket)('Calendar retry exclusion on PostgreSQL', () => {
  it('guards the paid Calendar during an outage, recognises replay and keeps verified edits', async () => {
    const { a, b, id, read, verify, control, customers } = await paidPilot();
    const first = channel(id);
    await expect(a.guarded(first)).rejects.toMatchObject({ status: 503 });
    await verify(0);
    expect(a.workflow).not.toHaveBeenCalled();
    control.offline = false;
    await a.guarded(first);
    await verify(1);
    expect(a.workflow).toHaveBeenCalledOnce();
    expect([...customers.values()][0].grants[1]).toMatchObject({ usage: 1, remaining: 999_999 });
    control.offline = true;
    await expect(b.guarded(channel(id, first.calendarSaveId))).rejects.toMatchObject({
      ...duplicate, response: { ...duplicate.response, savedIntegrationIds: [id] },
    });
    await expect(b.guarded(channel(randomUUID(), first.calendarSaveId))).rejects.toMatchObject({ status: 503 });
    await expect(b.guarded(channel(id))).rejects.toMatchObject({ status: 503 });
    expect(b.workflow).not.toHaveBeenCalled();
    await verify(1);
    const [root] = await read();
    const edit = channel(id, randomUUID(), 'Edited');
    edit.value[0].id = root.id;
    edit.group = root.group;
    await b.guarded(edit);
    expect(await read()).toMatchObject([{ id: root.id, state: 'QUEUE', content: 'Edited' }]);
    expect(b.claim).not.toHaveBeenCalled();
    await verify(1, 2);
  });

  it('reconciles a lost intermediate reply between two independently authorised paid saves', async () => {
    const { a, b, id, where, verify, control, customers, calls, read } = await paidPilot();
    control.offline = false;
    // B has already reserved and reverified. Hold its commit until A's
    // absolute update lands, then lose A's reply only after B commits.
    let startFirst: () => void, applied: () => void, committed: () => void;
    const ready = new Promise<void>(resolve => { startFirst = resolve; });
    const landed = new Promise<void>(resolve => { applied = resolve; });
    const saved = new Promise<void>(resolve => { committed = resolve; });
    b.beforeWrite.mockImplementationOnce(async () => {
      startFirst();
      await landed;
    });
    b.afterWrite.mockImplementationOnce(() => committed());
    const second = b.guarded(channel(id, randomUUID(), 'Second'));
    await ready;
    control.lose = 'balances.update';
    const observations: number[][] = [];
    control.afterUpdate = async () => {
      control.afterUpdate = undefined;
      const posts = [...customers.values()][0].grants[1];
      observations.push([posts.usage, (await read()).length]);
      applied();
      await saved;
      observations.push([posts.usage, (await read()).length]);
    };
    await Promise.all([a.guarded(channel(id, randomUUID(), 'First')), second]);
    expect(observations).toEqual([[1, 1], [1, 2]]);
    expect(control.lose).toBe('');
    expect([...customers.values()][0].grants[1].usage).toBe(2);
    await verify(2);
    expect(a.workflow).toHaveBeenCalledOnce();
    expect(b.workflow).toHaveBeenCalledOnce();
    await a.plans.assertActive(where.organizationId);
    expect(calls.filter(m => m === 'balances.update')).toHaveLength(3);
  });

  it('counts one saved root when two Autumn workers reserve and the usage reply is lost', async () => {
    const { model, a, b, id, where, read, usage, count } = await fixture();
    onTestFinished(() => { vi.unstubAllEnvs(); });
    for (const [key, value] of Object.entries({
      OURS_BILLING_MODE: 'stripe', OURS_SCHEDULER_STANDARD_MODE: 'test', FRONTEND_URL: 'http://localhost:4200',
      OURS_STRIPE_STANDARD_PRICE_ID: 'price_example', OURS_STRIPE_SECRET_KEY: 'sk_test_fixture',
      OURS_STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
    })) vi.stubEnv(key, value);
    const { customers, control } = enableScheduler(where.organizationId);
    await model.oursPlanSubscription.update({ where, data: { trialEndsAt: new Date(Date.now() + 86400_000) } });
    await model.oursUsageCounter.createMany({ data: ['publicTrialSignups', 'schedulerTrialSignups'].map(
      metric => ({ ...where, period: 'lifetime', metric, used: 1 }),
    ) });
    await a.plans.assertActive(where.organizationId);
    const first = channel(id);
    const save = a.store.save.bind(a.store);
    vi.spyOn(a.store, 'save').mockImplementationOnce(async (...args) => {
      control.lose = 'balances.update';
      await b.save('schedule', channel(id, first.calendarSaveId, 'Corrected'));
      return save(...args);
    });
    await expect(a.save('schedule', first)).rejects.toMatchObject(duplicate);
    await expect(a.save('schedule', first)).rejects.toMatchObject(duplicate);
    expect(await read()).toMatchObject([{ content: 'Corrected', state: 'QUEUE' }]);
    expect(await count()).toBe(1);
    expect(await usage()).toBe(1);
    expect(await model.oursUsageCounter.count({ where: { ...where, metric: { startsWith: 'pending:' } } })).toBe(0);
    expect([...customers.values()][0].grants[1]).toMatchObject({ usage: 1, remaining: 14 });
    expect(a.workflow).not.toHaveBeenCalled();
    expect(b.workflow).toHaveBeenCalledOnce();
  });

  it('recognises a lost receipt at the last place before reserving again', async () => {
    const { a, b, id, where, usage, read, count } = await fixture();
    const limit = TRIAL_PLAN.limits.postsScheduled;
    for (let i = 1; i < limit; i++) await a.plans.claim(where.organizationId, 'postsScheduled');
    const first = channel(id);
    const receipt = await a.save('schedule', first);
    const [saved] = await read();
    expect(receipt).toEqual([{ postId: saved.id, integration: id }]);
    expect([first.value[0].id, first.calendarSaveId]).not.toContain(saved.id);
    expect(saved.settings).not.toContain(first.calendarSaveId);
    const retry = { ...channel(id, first.calendarSaveId, 'Changed'), settings: { different: true }, date: '2099-09-01T10:30:00' };
    await expect(b.save('now', retry)).rejects.toMatchObject(duplicate);
    await expect(b.save('draft', retry)).rejects.toMatchObject(duplicate);
    await expect(b.save('update', retry)).rejects.toMatchObject(duplicate);
    expect(b.claim).not.toHaveBeenCalled();
    expect(b.workflow).not.toHaveBeenCalled();
    expect(await usage()).toBe(limit);
    expect(await read()).toEqual([saved]);
    expect(await count()).toBe(1);
  });

  it.each(['new', 'stored'])('a late %s original loses to a changed retry after both reserved', async source => {
    const { a, b, id, read, usage, count } = await fixture();
    const first = channel(id);
    const retry = channel(id, first.calendarSaveId, 'Corrected');
    if (source === 'stored') {
      await a.save('draft', channel(id));
      a.workflow.mockClear();
      const [draft] = await read();
      for (const request of [first, retry]) {
        request.group = draft.group;
        request.value[0].id = draft.id;
      }
    }
    const save = a.store.save.bind(a.store);
    vi.spyOn(a.store, 'save').mockImplementationOnce(async (...args) => {
      await b.save('now', retry);
      return save(...args);
    });
    await expect(a.save('schedule', first)).rejects.toMatchObject(duplicate);
    expect(await read()).toMatchObject([{ state: 'QUEUE', content: 'Corrected' }]);
    expect(await count()).toBe(source === 'stored' ? 2 : 1);
    expect(a.refund).toHaveBeenCalledOnce();
    expect(a.workflow).not.toHaveBeenCalled();
    expect(b.workflow).toHaveBeenCalledOnce();
    expect(await usage()).toBe(1);
  });

  it('reports only the committed request keys when a later channel loses a race', async () => {
    const { a, b, id, integration, read, usage, count } = await fixture();
    const first = channel(id);
    const next = channel((await integration()).id);
    const last = channel((await integration()).id);
    const save = a.store.save.bind(a.store);
    vi.spyOn(a.store, 'save').mockImplementationOnce(save).mockImplementationOnce(async (...args) => {
      await b.save('now', channel(next.integration.id, next.calendarSaveId, 'New wording'));
      return save(...args);
    });
    const conflict = await a.save('schedule', first, next, last).catch(error => error);
    expect(conflict.status).toBe(409);
    expect(conflict.getResponse()).toEqual({
      ...duplicate.response, savedIntegrationIds: expect.arrayContaining([id, next.integration.id]),
    });
    expect(conflict.getResponse().savedIntegrationIds).toHaveLength(2);
    expect(a.refund).toHaveBeenCalledTimes(2);
    expect(a.workflow).toHaveBeenCalledOnce();
    expect(b.workflow).toHaveBeenCalledOnce();
    expect(await usage()).toBe(2);
    expect(await count()).toBe(2);
    expect((await read()).map(p => p.content).sort()).toEqual(['Initial', 'New wording']);

    // The same channel under another save ID and a matching pair in a
    // different business must not count towards the reordered retry.
    const other = await fixture();
    await other.model.oursCalendarSave.create({
      data: { ...other.where, integrationId: last.integration.id, saveId: last.calendarSaveId },
    });
    await expect(b.save('draft', last, channel(id), next)).rejects.toMatchObject({
      status: 409, response: { calendarAlreadySaved: true, savedIntegrationIds: [next.integration.id] },
    });
    expect(await count()).toBe(2);
  });

  it.each([false, true])('does not mistake a different constraint failure for a duplicate (prior channel %s)', async prior => {
    const { a, b, id, integration, count, read, usage } = await fixture();
    const first = channel(id);
    const before = prior ? [channel((await integration()).id)] : [];
    const write = a.repo.createOrUpdatePost.bind(a.repo);
    const spy = vi.spyOn(a.repo, 'createOrUpdatePost');
    if (prior) spy.mockImplementationOnce(write);
    spy.mockImplementationOnce(async (...args) => {
      const result = await write(...args);
      const tx = args[9];
      const row = result.posts[0];
      await tx.post.create({ data: {
        id: row.id, organizationId: row.organizationId, integrationId: row.integrationId,
        group: row.group, content: 'Collision', publishDate: row.publishDate,
      } });
      return result;
    });
    const failed = a.save('schedule', ...before, first);
    await expect(failed).rejects.toMatchObject({ status: 409 });
    await expect(failed).rejects.not.toMatchObject(duplicate);
    expect(await count()).toBe(before.length);
    expect(await read()).toHaveLength(before.length);
    expect(await usage()).toBe(before.length);
    await b.save('schedule', first);
    expect(await count()).toBe(before.length + 1);
    expect(await usage()).toBe(before.length + 1);
  });

  it('holds off a competing worker while the winning write is still uncommitted', async () => {
    const { a, b, id, other, read, usage, count } = await fixture();
    const first = channel(id);
    let started: () => void;
    const competing = new Promise<void>(resolve => { started = resolve; });
    // Release the winner only once the second worker has entered its
    // own transaction and attempted the same claim.
    other.$use((params, next) => {
      const result = next(params);
      if (params.runInTransaction && params.model === 'OursCalendarSave' && params.action === 'create') started();
      return result;
    });
    const write = a.repo.createOrUpdatePost.bind(a.repo);
    let check: Promise<void>;
    vi.spyOn(a.repo, 'createOrUpdatePost').mockImplementationOnce(async (...args) => {
      const result = await write(...args);
      expect(await read()).toEqual([]);
      expect(await count()).toBe(0);
      check = expect(b.save('schedule', channel(id, first.calendarSaveId, 'Changed'))).rejects.toMatchObject(duplicate);
      await competing;
      return result;
    });
    await a.save('schedule', first);
    await check;
    expect(await read()).toMatchObject([{ state: 'QUEUE', content: 'Initial' }]);
    expect(await count()).toBe(1);
    expect(a.workflow).toHaveBeenCalledOnce();
    expect(b.workflow).not.toHaveBeenCalled();
    expect(b.refund).toHaveBeenCalledOnce();
    expect(await usage()).toBe(1);
  });

  it('rolls a second channel back with its key and lets only that channel retry', async () => {
    const { a, b, id, integration, read, count, usage } = await fixture();
    const first = channel(id);
    const next = channel((await integration()).id);
    const write = a.repo.createOrUpdatePost.bind(a.repo);
    vi.spyOn(a.repo, 'createOrUpdatePost').mockImplementationOnce(write).mockImplementationOnce(async (...args) => {
      await write(...args);
      throw new Error('Rollback after writing');
    });
    await expect(a.save('schedule', first, next)).rejects.toThrow('Rollback after writing');
    expect(await read()).toHaveLength(1);
    expect(await count()).toBe(1);
    expect(await usage()).toBe(1);
    expect(a.refund).toHaveBeenCalledOnce();
    await expect(b.save('schedule', next, first)).rejects.toMatchObject({
      status: 409, response: { calendarAlreadySaved: true, savedIntegrationIds: [id] },
    });
    await b.save('schedule', channel(next.integration.id, next.calendarSaveId, 'Corrected'));
    expect((await read()).map(row => row.content).sort()).toEqual(['Corrected', 'Initial']);
    expect(await count()).toBe(2);
    expect(await usage()).toBe(2);
    expect(a.workflow).toHaveBeenCalledOnce();
    expect(b.workflow).toHaveBeenCalledOnce();
  });

  it('scopes a save to business and channel, permits reopening and erases only the deleted business', async () => {
    const { a, b, id, where, integration, model, count } = await fixture();
    const other = await fixture();
    const first = channel(id);
    await other.model.oursCalendarSave.create({
      data: { ...other.where, integrationId: id, saveId: first.calendarSaveId },
    });
    await a.save('draft', first);
    await b.save('draft', channel((await integration()).id, first.calendarSaveId));
    await b.save('draft', channel(id));
    expect(await count()).toBe(3);
    const db = { model } as never;
    await model.organization.update({ where: { id: where.organizationId }, data: { deletedAt: new Date() }, select: { id: true } });
    // OURS (2026-12-22): the sign-up source goes too; billing counters stay.
    await model.oursUsageCounter.createMany({ data: [where, other.where].flatMap(({ organizationId }) => [
      { organizationId, period: 'signupSource', metric: 'home', used: 1 },
      { organizationId, period: 'lifetime', metric: 'publicTrialSignups', used: 1 },
    ]) });
    const counters = (organizationId: string) => model.oursUsageCounter.findMany({
      where: { organizationId, period: { in: ['signupSource', 'lifetime'] } }, select: { period: true }, orderBy: { period: 'asc' },
    });
    await new ErasureRepository(db, db, db).eraseOrganisation(where.organizationId);
    expect(await counters(where.organizationId)).toEqual([{ period: 'lifetime' }]);
    expect(await counters(other.where.organizationId)).toEqual([{ period: 'lifetime' }, { period: 'signupSource' }]);
    expect(await count()).toBe(0);
    expect(await other.count()).toBe(1);
  });
});

// OURS (2026-12-17): the billing suite verifies signed decisions. Exercise
// the persisted interval here, including time spent inside writes.
describe.skipIf(!socket)('Standard write boundaries on PostgreSQL', () => {
  async function paid() {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => { vi.useRealTimers(); });
    const end = new Date('2030-02-28T12:00:00Z');
    vi.setSystemTime(+end - 1000);
    const context = await fixture();
    const { model, where } = context;
    await model.oursPlanSubscription.update({
      where, data: {
        plan: SCHEDULER_STANDARD.key, paymentProvider: 'stripe', externalId: randomUUID(), trialEndsAt: null,
        standardPaidFrom: new Date('2030-01-31T12:00:00Z'), standardPaidThrough: end,
      },
    });
    const db = { model } as never;
    const connections = new IntegrationRepository(db, db, db, db, db, db, {
      encrypt: (text: string) => text, decryptFields: (row: unknown) => row, encryptFields: (row: unknown) => row,
    } as never);
    const connect = (internalId: string, refresh?: string) => connections.createOrUpdateIntegration(
      undefined, false, where.organizationId, 'Fixture', undefined, 'social', internalId, 'sandbox', '', '', 0,
      undefined, false, refresh
    );
    // Access runs on past the paid period while its renewal is on the way.
    const stopped = new Date(+end + STANDARD_RENEWAL_GRACE_MS);
    return { ...context, end, stopped, connect, connections };
  }

  // OURS (2026-12-17): exercise real writes after preflight, including
  // older Stripe Standard rows with neither invoice field populated.
  it.each([['manual', SCHEDULER_STANDARD.key], ['stripe', 'starter']])(
    'keeps %s %s scheduling and connections available without Standard dates', async (paymentProvider, plan) => {
      const { a, id, model, where, connect, count } = await paid();
      await model.oursPlanSubscription.update({
        where, data: { paymentProvider, plan, standardPaidFrom: null, standardPaidThrough: null },
      });
      await a.save('schedule', channel(id));
      await connect('new');
      expect(await count()).toBe(1);
      expect(await model.integration.count({ where })).toBe(2);
    }
  );

  it.each(['rollback', 'end', 'rollback then end', 'four-plan switch'])('blocks undated Standard after %s', async transition => {
    const { a, model, where, id, connect, read } = await paid();
    const orgId = where.organizationId;
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', 'test');
    onTestFinished(() => { vi.unstubAllEnvs(); });
    const { externalId } = await model.oursPlanSubscription.update({
      where, data: { standardPaidFrom: null, standardPaidThrough: null }, select: { externalId: true },
    });
    expect((await a.plans.current(orgId)).status).toBe('ended');
    if (transition !== 'end') vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', undefined);
    if (transition === 'end' || transition === 'rollback then end') {
      await a.plans.applyBillingUpdate('stripe', {
        state: 'ended', orgId, externalId, terminal: true, endedAt: new Date(),
      });
      expect((await a.plans.current(orgId)).row.plan).toBe('trial');
    }
    if (transition === 'four-plan switch') {
      vi.stubEnv('OURS_BILLING_MODE', 'test');
      vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'true');
    }
    const writes = await Promise.allSettled([
      a.repo.createOrUpdatePost('schedule', orgId, '2099-01-01', channel(id) as never, [], 'WEB'),
      connect('late'),
    ]);
    expect(writes.map(result => result.status === 'rejected' ? result.reason.status : 'saved')).toEqual([403, 403]);
    expect((await a.plans.current(orgId)).status).toBe('ended');
    await expect(a.plans.claim(orgId, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    expect(await read()).toEqual([]);
    expect(await model.integration.count({ where })).toBe(1);
  });

  it('rejects an end change between the initial plan read and the locked claim', async () => {
    const { a, other, where, end, id, count } = await paid();
    const claim = a.billing.claimStandard.bind(a.billing);
    vi.spyOn(a.billing, 'claimStandard').mockImplementationOnce(async (...args) => {
      await other.oursPlanSubscription.update({ where, data: { standardPaidThrough: new Date(+end + 1000) } });
      return claim(...args);
    });
    await expect(a.save('schedule', channel(id))).rejects.toMatchObject({ status: 403 });
    expect(await count()).toBe(0);
    expect(await other.oursUsageCounter.count({ where })).toBe(0);
    expect(a.workflow).not.toHaveBeenCalled();
  });

  it.each(['repurchase', 'start', 'end'])('refunds the exact reservation on a pre-cutoff %s change', async change => {
    const { a, b, id, model, where, end, count, read } = await paid();
    const orgId = where.organizationId;
    const { externalId, standardPaidFrom } = (await a.plans.current(orgId)).row;
    const claim = a.plans.claim.bind(a.plans);
    a.claim.mockImplementationOnce(async (...args) => {
      const ticket = await claim(...args);
      if (change === 'repurchase') {
        await b.plans.applyBillingUpdate('stripe', {
          state: 'ended', orgId, externalId, terminal: true, endedAt: new Date(),
        });
        await b.billing.applyBillingUpdate('stripe', {
          state: 'live', orgId, externalId: randomUUID(), planKey: SCHEDULER_STANDARD.key,
          standardPeriod: { standardPaidFrom, standardPaidThrough: end },
        }, new Date());
      } else {
        await model.oursPlanSubscription.update({
          where, data: change === 'start' ? { standardPaidFrom: new Date(+standardPaidFrom + 1000) }
            : { standardPaidThrough: new Date(+end + 1000) },
        });
      }
      return ticket;
    });
    const post = channel(id);
    await expect(a.save('schedule', post)).rejects.toMatchObject({ status: 403 });
    expect(await read()).toEqual([]);
    expect(await count()).toBe(0);
    expect(a.workflow).not.toHaveBeenCalled();
    expect(a.refund).toHaveBeenCalledOnce();
    const counters = () => model.oursUsageCounter.findMany({ where, select: { period: true, used: true } });
    const old = await counters();
    expect(old).toEqual([{ period: expect.any(String), used: 0 }]);
    await b.save('schedule', channel(id, post.calendarSaveId));
    expect(await count()).toBe(1);
    expect(b.workflow).toHaveBeenCalledOnce();
    expect((await b.plans.allowance(orgId, 'postsScheduled')).used).toBe(1);
    if (change === 'repurchase') {
      expect(await counters()).toHaveLength(2);
      expect(await counters()).toContainEqual(old[0]);
    }
  });

  it('returns the old unit when payment changes before rescheduling a published post', async () => {
    const { a, id, other, where, read, usage } = await paid();
    await a.save('draft', channel(id));
    const [draft] = await read();
    await a.repo.changeState(draft.id, 'PUBLISHED');
    const failed = await read();
    a.workflow.mockClear();
    const calendar = new CalendarService(a.posts, a.store, a.plans);
    const retry = () => calendar.changeDate(where.organizationId, draft.id, '2099-09-01', 'schedule');
    const claim = a.plans.claim.bind(a.plans);
    a.claim.mockImplementationOnce(async (...args) => {
      const ticket = await claim(...args);
      await other.oursPlanSubscription.update({ where, data: { externalId: randomUUID() } });
      return ticket;
    });
    await expect(retry()).rejects.toMatchObject({ status: 403 });
    expect(await read()).toEqual(failed);
    expect(a.workflow).not.toHaveBeenCalled();
    expect(await usage()).toBe(0);
    await retry();
    expect((await read())[0].state).toBe('QUEUE');
    expect(a.workflow).toHaveBeenCalledOnce();
    expect((await a.plans.allowance(where.organizationId, 'postsScheduled')).used).toBe(1);
  });

  it('keeps scheduling and connections open until the renewal wait is over', async () => {
    const { a, id, stopped, connect, count } = await paid();
    vi.setSystemTime(+stopped - 1000);
    await a.save('schedule', channel(id));
    await connect('new');
    expect(await count()).toBe(1);
    vi.setSystemTime(stopped);
    await expect(a.save('schedule', channel(id))).rejects.toMatchObject({ status: 403 });
    await expect(connect('late')).rejects.toMatchObject({ status: 403 });
    expect(await count()).toBe(1);
  });

  it('rolls back an in-flight calendar save and its key, returns the allowance and never dispatches', async () => {
    const { a, id, model, stopped, usage, count, read } = await paid();
    model.$use(async (args, next) => {
      const result = await next(args);
      if (args.model === 'Post' && args.action === 'upsert') vi.setSystemTime(stopped);
      return result;
    });
    await expect(a.save('schedule', channel(id))).rejects.toMatchObject({ status: 403 });
    expect(await read()).toEqual([]);
    expect(await count()).toBe(0);
    expect(await usage()).toBe(0);
    expect(a.workflow).not.toHaveBeenCalled();
  });

  it('refuses to spend a previous month’s reservation even when the next payment wins the race', async () => {
    const { a, id, model, where, end, count, read } = await paid();
    const claim = a.plans.claim.bind(a.plans);
    a.claim.mockImplementationOnce(async (...args) => {
      const ticket = await claim(...args);
      vi.setSystemTime(end);
      await model.oursPlanSubscription.update({
        where, data: { standardPaidFrom: end, standardPaidThrough: new Date('2030-03-31T12:00:00Z') },
      });
      return ticket;
    });
    await expect(a.save('schedule', channel(id))).rejects.toMatchObject({ status: 403 });
    expect(await read()).toEqual([]);
    expect(await count()).toBe(0);
    expect(await model.oursUsageCounter.count({ where: { ...where, used: { gt: 0 } } })).toBe(0);
    await a.save('schedule', channel(id));
    expect(await count()).toBe(1);
    expect(a.workflow).toHaveBeenCalledOnce();
  });

  it('keeps the queue editable and drafts available, blocks direct schedules, retries and promotion', async () => {
    const { a, id, where, stopped, usage, read } = await paid();
    const org = where.organizationId;
    await a.save('schedule', channel(id));
    const [queued] = await read();
    vi.setSystemTime(stopped);
    const edit = channel(id);
    edit.value[0].id = queued.id;
    await a.save('schedule', edit);
    await a.save('draft', channel(id));
    const draft = (await read()).find(row => row.state === 'DRAFT')!;
    await expect(a.posts.changePostStatus(org, draft.id, 'schedule')).rejects.toMatchObject({ status: 403 });
    await expect(a.repo.createOrUpdatePost('schedule', org, '2099-01-01', channel(id) as never, [], 'WEB'))
      .rejects.toMatchObject({ status: 403 });
    await a.repo.changeState(queued.id, 'ERROR');
    await expect(a.repo.changeDate(org, queued.id, '2099-01-01', false)).rejects.toMatchObject({ status: 403 });
    expect((await read()).map(row => row.state).sort()).toEqual(['DRAFT', 'ERROR']);
    expect(await usage()).toBe(1);
  });

  it('serialises the last place and blocks new, copied, restored and disguised connections after expiry', async () => {
    const { connect, connections, integration, model, where, stopped, id } = await paid();
    await integration();
    await integration();
    await connect('refresh');
    const adds = await Promise.allSettled([connect('a'), connect('b')]);
    expect(adds.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(adds.find(result => result.status === 'rejected')).toMatchObject({ reason: { status: 403 } });
    await model.integration.updateMany({ where: { ...where, internalId: { in: ['a', 'b'] } }, data: { deletedAt: new Date() } });
    vi.setSystemTime(stopped);
    await connect('refresh');
    await expect(connect('new', id)).rejects.toMatchObject({ status: 403 });
    await expect(connect('a')).rejects.toMatchObject({ status: 403 });
    await expect(connect('b')).rejects.toMatchObject({ status: 403 });
    await expect(connections.copyInBetweenIntegration(where.organizationId, id)).rejects.toMatchObject({ status: 403 });
    await expect(connections.updateIntegration(id, { ...where, internalId: 'new-page' }, {
      providerIdentifier: 'sandbox', internalId: (await model.integration.findFirstOrThrow({
        where: { ...where, id }, select: { internalId: true },
      })).internalId,
    })).rejects.toMatchObject({ status: 403 });
    expect(await model.integration.count({ where: { ...where, deletedAt: null } })).toBe(4);
  });

  it('checks time after waiting behind a billing decision', async () => {
    const { model, other, where, stopped, connect } = await paid();
    let start!: () => void;
    const waiting = new Promise<void>(resolve => { start = resolve; });
    model.$use((args, next) => {
      const result = next(args);
      if (args.model === 'OursPlanSubscription' && args.action === 'update') start();
      return result;
    });
    let refused: Promise<unknown>;
    await other.$transaction(async tx => {
      await tx.oursPlanSubscription.update({ where, data: { updatedAt: new Date() } });
      refused = expect(connect('late')).rejects.toMatchObject({ status: 403 });
      await waiting;
      vi.setSystemTime(stopped);
    });
    await refused;
    expect(await other.integration.count({ where })).toBe(1);
  });
});
