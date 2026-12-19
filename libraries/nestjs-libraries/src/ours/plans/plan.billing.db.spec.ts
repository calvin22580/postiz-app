// OURS (2026-12-17): exercise sandbox entitlements alongside signed receipts.
import { enableScheduler } from './autumn/scheduler.fixture';
import { CalendarRepository } from './calendar.repository';
import { standardConnection, standardSchedule } from './standard.write';
// OURS: the billing order rules on a real PostgreSQL (pre-launch,
// 12/12/2026). The plan row each decision locks first, and the billing
// revision on it, are what keep webhooks for one organisation in the order
// Stripe was read, across processes. This checks them against a real
// database, through the real PlanService and PlanRepository, each "process"
// on its own connection pool. Stripe is faked: no request leaves the test.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine (localhost) with this schema pushed and the Prisma client
// generated from it. Never point it at a shared or production database. It
// only writes plan, usage, checkout and billing records for
// organisation ids it makes up, and removes them afterwards.
import { SCHEDULER_PLANS } from './scheduler.plans';
import { monthlyPrice, paidSubscription } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe.fixture';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import Stripe from 'stripe';
import { Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { formatDay, PlanService, WEBHOOK_READS } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { stripeClient, StripePaymentProvider } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';
import { PAID_PLANS, trialDays } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { STANDARD_RENEWAL_GRACE_MS } from '@gitroom/nestjs-libraries/ours/plans/standard.period';
import type { BillingUpdate } from '@gitroom/nestjs-libraries/ours/plans/plan.payment';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

type Pause = () => Promise<void>;
const gate = () => {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
};

const WEBHOOK_SECRET = 'whsec_db_order_test';

describe.skipIf(!onThisMachine(url))('billing decisions on PostgreSQL', () => {
  const clients: PrismaClient[] = [];
  const orgs: string[] = [];
  type PlanWriteHook = (tx: Prisma.TransactionClient, data: Record<string, unknown>) => Promise<void>;
  // pause the next decision before it takes the plan row, just after, or right
  // before it writes the final plan entitlement change
  const pauses = {
    beforeLock: [] as Pause[],
    afterLock: [] as Pause[],
    beforePlanWrite: [] as PlanWriteHook[],
  };

  const wrapTx = (tx: Prisma.TransactionClient, pause?: Pause, beforePlanWrite?: PlanWriteHook) => {
    let waiting: Pause | undefined = pause;
    let beforeWrite: PlanWriteHook | undefined = beforePlanWrite;
    return new Proxy(tx, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (prop !== 'oursPlanSubscription') {
          return value;
        }
        return new Proxy(value, {
          get(model, name) {
            const method = Reflect.get(model, name);
            if (name !== 'update') {
              return method;
            }
            return async (args: unknown) => {
              const data = (args as { data?: Record<string, unknown> } | undefined)?.data;
              if (beforeWrite && data && 'plan' in data) {
                const hook = beforeWrite;
                beforeWrite = undefined;
                await hook(tx, data);
              }
              const out = await method.call(model, args);
              const next = waiting;
              waiting = undefined;
              await next?.();
              return out;
            };
          },
        });
      },
    });
  };

  // A PlanService on its own connection pool: another process, or the same
  // one after a restart
  const plansOn = () => {
    const db = new PrismaClient({ datasources: { db: { url } } });
    clients.push(db);
    const model = { model: db } as never;
    const transaction = {
      model: {
        $transaction: async (run: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
          await pauses.beforeLock.shift()?.();
          const pause = pauses.afterLock.shift();
          const beforePlanWrite = pauses.beforePlanWrite.shift();
          // generous waits: the test holds transactions open on purpose
          return db.$transaction((tx) => run(pause || beforePlanWrite ? wrapTx(tx, pause, beforePlanWrite) : tx), {
            maxWait: 30_000,
            timeout: 30_000,
          });
        },
      },
    } as never;
    const repo = new PlanRepository(model, model, model, transaction);
    const plans = new PlanService(
      repo,
      { getIntegrationsList: async (): Promise<unknown[]> => [] } as never
    );
    return { db, plans, repo };
  };

  const newOrg = () => {
    const id = randomUUID();
    orgs.push(id);
    return id;
  };
  // decision times an hour ago, a second apart, so "ended" is in the past
  const base = Math.floor((Date.now() - 3600_000) / 1000) * 1000;
  const t = (s: number) => new Date(base + s * 1000);
  const live = (orgId: string, externalId: string, planKey = 'starter'): BillingUpdate => ({
    state: 'live',
    orgId,
    externalId,
    planKey,
  });
  const ended = (orgId: string, externalId: string, endedAt: Date, terminal: boolean): BillingUpdate => ({
    state: 'ended',
    orgId,
    externalId,
    endedAt,
    terminal,
  });

  // Stripe for one test, as in plan.billing.spec.ts: each subscription as
  // Stripe has it now. Each read takes the next hold, if any: held 'before',
  // Stripe answers it when it's let go, with what is true then; held 'after',
  // Stripe answers at once and the answer comes back when it's let go.
  const fakeStripe = () => {
    const now = new Map<string, Stripe.Subscription>();
    const holds: { when: 'before' | 'after'; reached: () => void; released: Promise<void> }[] = [];
    const reads = vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockImplementation(async (event) => {
      const object = event.data.object as { object?: string; id?: string; subscription?: string };
      const id = object.object === 'subscription' ? object.id : object.subscription;
      const hold = holds.shift();
      hold?.reached();
      if (hold?.when === 'before') {
        await hold.released;
      }
      const seen = id ? now.get(id) : undefined;
      if (hold?.when === 'after') {
        await hold.released;
      }
      return seen ? ({ ...seen } as Stripe.Subscription) : null;
    });
    return {
      reads,
      set: (orgId: string, id: string, over: Record<string, unknown> = {}) =>
        now.set(id, paidSubscription({ id, metadata: { organizationId: orgId, plan: 'starter' }, ...over })),
      hold: (when: 'before' | 'after') => {
        const reached = gate();
        const released = gate();
        holds.push({ when, reached: reached.open, released: released.opened });
        return { reached: reached.opened, release: released.open };
      },
    };
  };
  const deliver = (plans: PlanService, orgId: string, id: string) => {
    const payload = JSON.stringify({
      id: `evt_${randomUUID()}`,
      object: 'event',
      type: 'customer.subscription.updated',
      data: { object: { object: 'subscription', id, metadata: { organizationId: orgId } } },
    });
    const header = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    return plans.paymentWebhook('stripe', Buffer.from(payload), header);
  };
  // checkout completing for a subscription; named: the organisation the
  // session names, if any
  const deliverCheckout = (plans: PlanService, id: string, named?: string) => {
    const payload = JSON.stringify({
      id: `evt_${randomUUID()}`,
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          object: 'checkout.session',
          id: `cs_${randomUUID()}`,
          subscription: id,
          ...(named ? { metadata: { organizationId: named } } : {}),
        },
      },
    });
    const header = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    return plans.paymentWebhook('stripe', Buffer.from(payload), header);
  };
  const OK = { ok: true, retry: false };

  let main: ReturnType<typeof plansOn>;
  let errorLog: ReturnType<typeof vi.spyOn>;
  beforeAll(async () => {
    main = plansOn();
    await main.db.$connect();
  });
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    Object.assign(process.env, {
      OURS_BILLING_MODE: 'stripe',
      OURS_STRIPE_SECRET_KEY: 'sk_test_x',
      OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
  });
  afterEach(() => {
    pauses.beforeLock.length = 0;
    pauses.afterLock.length = 0;
    pauses.beforePlanWrite.length = 0;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    delete process.env.OURS_BILLING_MODE;
    delete process.env.OURS_STRIPE_SECRET_KEY;
    delete process.env.OURS_STRIPE_WEBHOOK_SECRET;
  });
  afterAll(async () => {
    if (main) {
      await main.db.oursBillingReview.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.oursUsageCounter.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.oursCheckoutReservation.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.oursBillingSubscription.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.oursPlanSubscription.deleteMany({ where: { organizationId: { in: orgs } } });
    }
    await Promise.all(clients.map((c) => c.$disconnect()));
  });

  const status = async (orgId: string) => (await main.plans.current(orgId)).status;
  const revision = async (orgId: string) =>
    (await main.db.oursPlanSubscription.findUnique({ where: { organizationId: orgId }, select: { billingRevision: true } }))!
      .billingRevision;
  const records = (externalId: string) =>
    main.db.oursBillingSubscription.findMany({ where: { externalId }, select: { organizationId: true, state: true, terminal: true } });
  const trialEndsAt = async (orgId: string) =>
    (await main.db.oursPlanSubscription.findUnique({ where: { organizationId: orgId }, select: { trialEndsAt: true } }))!
      .trialEndsAt;
  const inSeconds = (date: Date) => Math.floor(date.getTime() / 1000);
  const pauseSave = () => {
    const reached = gate();
    const released = gate();
    pauses.beforeLock.push(async () => {
      reached.open();
      await released.opened;
    });
    return { reached: reached.opened, release: released.open };
  };

  // OURS (2026-12-17): reuse the identical delivery on invoice retries.
  const signed = (type: string, object: object, livemode = false, created = inSeconds(new Date())) => {
    const payload = JSON.stringify({ id: 'evt_' + randomUUID(), object: 'event', created, livemode, type, data: { object } });
    // Redelivery signs the same event again at the time of delivery.
    return (signature = stripeClient().webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET })) =>
      main.plans.paymentWebhook('stripe', Buffer.from(payload), signature);
  };

  // OURS (2026-12-17): use fictional SDK responses in both modes. The
  // signed page link, decisions and replay protection use real local rows.
  const standardFixture = async (livemode = false) => {
    const plan = SCHEDULER_PLANS[0];
    const price = { ...monthlyPrice(plan, 'usd'), livemode };
    vi.stubEnv('FRONTEND_URL', 'http://127.0.0.1:4200');
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', livemode ? 'live' : 'test');
    vi.stubEnv('OURS_STRIPE_STANDARD_PRICE_ID', price.id);
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', livemode ? 'rk_live_fictional' : 'rk_test_fictional');
    vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', String(livemode));
    const org = newOrg();
    const id = 'sub_' + randomUUID();
    const customer = 'cus_1';
    const metadata = { organizationId: org, plan: plan.key, standardCustomer: customer };
    const owner = { id: customer, metadata: { organizationId: org }, livemode };
    const page = { id: 'cs_' + randomUUID(), object: 'checkout.session', mode: 'subscription', livemode,
      customer, client_reference_id: org, metadata };
    const paid = paidSubscription({ id, metadata, livemode, billing_cycle_anchor: base / 1000 }, plan, 'usd');
    const invoice = paid.latest_invoice as Stripe.Invoice;
    for (const obj of [paid.items.data[0].price, invoice, invoice.lines.data[0], invoice.payments!.data[0]]) {
      obj.livemode = livemode;
    }
    await main.db.organization.create({ data: { id: org, name: 'Standard fixture' }, select: { id: true } });
    await main.db.oursUsageCounter.createMany({
      data: ['publicTrialSignups', 'schedulerTrialSignups'].map(metric =>
        ({ organizationId: org, metric, period: 'lifetime', used: 1 })),
    });
    onTestFinished(async () => { await main.db.organization.deleteMany({ where: { id: org } }); });
    const client = stripeClient();
    vi.spyOn(client.prices, 'list').mockResolvedValue({ data: [price] } as never);
    vi.spyOn(client.customers, 'search').mockResolvedValue({ data: [owner], has_more: false } as never);
    const getOwner = vi.spyOn(client.customers, 'retrieve').mockResolvedValue(owner as never);
    vi.spyOn(client.subscriptions, 'list').mockResolvedValue({ data: [], has_more: false } as never);
    const read = vi.spyOn(client.subscriptions, 'retrieve').mockResolvedValue(paid as never);
    const create = vi.spyOn(client.checkout.sessions, 'create')
      .mockResolvedValue({ ...page, url: 'https://fixture.invalid' } as never);
    const overview = () => main.plans.overview(org, true);
    const notice = { object: 'invoice', subscription: id, customer, livemode };
    const payment = signed('invoice.paid', { ...notice, billing_reason: 'subscription_create' }, livemode);
    const complete = { ...page, status: 'complete', subscription: id, payment_status: 'unpaid' };
    const bind = signed('checkout.session.completed', complete, livemode);
    const cancel = signed('customer.subscription.deleted', { object: 'subscription', id, customer, metadata, livemode }, livemode);
    const buy = () => main.plans.changePlan(org, plan.key, true);
    return { org, id, customer, metadata, owner, plan, price, page, paid, invoice, client, getOwner, read, create,
      overview, notice, payment, complete, bind, cancel, buy };
  };

  it('keeps Autumn out of Stripe activation and denies missing proof, mismatches and cancellation', async () => {
    const { org, buy, bind, payment, create, overview, read, paid, cancel } = await standardFixture();
    const { calls, customers, control, plans } = enableScheduler(org);
    const access = () => main.plans.assertActive(org);
    await overview();
    await access();
    expect([...customers.values()][0].grants.map(b => b.included_grant)).toEqual([3, 15]);
    const before = calls.length;
    control.offline = true;
    await buy();
    await bind();
    expect(await payment()).toEqual(OK);
    expect(await payment()).toEqual(OK);
    expect(await overview()).toMatchObject({ plan: { status: 'active' }, plans: [], billing: { canManage: true } });
    expect(calls).toHaveLength(before);
    expect(create).toHaveBeenCalledTimes(1);
    await expect(access()).rejects.toMatchObject({ status: 503 });
    await expect(main.plans.assertCanAddChannel(org)).rejects.toMatchObject({
      status: 503, response: { statusCode: 503, planLimit: 'channels', message: expect.stringMatching(/try again later/i) },
    });
    control.offline = false;
    control.slug = 'wrong-project';
    await expect(access()).rejects.toMatchObject({ status: 503 });
    expect(calls.at(-1)).toBe('organization.get');
    control.slug = 'kanosena';
    const where = { organizationId: org };
    const row = await main.db.oursPlanSubscription.findUniqueOrThrow({ where });
    await main.db.oursPlanSubscription.update({ where, data: { standardPaidThrough: null } });
    await expect(access()).rejects.toMatchObject({ status: 403 });
    await main.db.oursPlanSubscription.update({ where, data: { standardPaidThrough: row.standardPaidThrough } });
    const checkout = await main.db.oursCheckoutReservation.findFirstOrThrow({ where });
    await main.db.oursCheckoutReservation.updateMany({ where, data: { settledAt: null } });
    await expect(access()).rejects.toMatchObject({ status: 403 });
    await expect(main.plans.assertCanAddChannel(org)).rejects.toMatchObject({
      status: 403, response: { statusCode: 403, planLimit: 'channels' },
    });
    await main.db.oursCheckoutReservation.updateMany({ where, data: { settledAt: checkout.settledAt } });
    plans[1].price = 29;
    await expect(access()).rejects.toMatchObject({ status: 503 });
    expect(customers.size).toBe(1);
    plans[1].price = null;
    await access();
    const grants = [...customers.values()][1].grants;
    expect(grants.map(b => [b.included_grant, b.expires_at])).toEqual([
      [5, +row.standardPaidThrough], [1_000_000, +row.standardPaidThrough],
    ]);
    grants[1].expires_at++;
    await expect(main.plans.claim(org, 'postsScheduled')).rejects.toMatchObject({ status: 503 });
    grants[1].expires_at--;
    grants[1].usage++;
    grants[1].remaining--;
    await expect(main.plans.assertCanAddChannel(org)).rejects.toMatchObject({ status: 503 });
    expect(calls).not.toContain('balances.update');
    read.mockResolvedValue({ ...paid, status: 'canceled', ended_at: inSeconds(new Date()) } as never);
    expect(await cancel()).toEqual(OK);
    const after = calls.length;
    await expect(access()).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(after);
    expect(calls.some(m => m.startsWith('billing.'))).toBe(false);
  });

  it('consumes each Autumn hold only with the saved channel, including lost replies and exhaustion', async () => {
    const { org, overview } = await standardFixture();
    const { calls, customers, control } = enableScheduler(org);
    const claim = () => main.plans.claim(org, 'postsScheduled');
    const store = { model: main.db } as never;
    const calendar = new CalendarRepository(store, store);
    await overview();
    await expect(main.plans.claim(org, 'rewrites')).rejects.toMatchObject({ status: 403 });
    control.lose = 'balances.create';
    await expect(claim()).rejects.toMatchObject({ status: 503 });
    const ticket = await claim();
    expect(calls.filter(m => m === 'balances.create')).toHaveLength(2);
    const save = (hold = ticket.schedulerHold, abort = false) => calendar.save(org, undefined, async tx =>
      standardSchedule(main.db, tx, org, { id: 'new' }, async () => {
        if (abort) throw Error('rollback');
        return { posts: [{ id: 'fictional' }] };
      }), undefined, undefined, undefined, hold);
    await expect(save(ticket.schedulerHold, true)).rejects.toThrow('rollback');
    expect((await main.repo.getUsage(org, 'trial')).postsScheduled).toBeUndefined();
    control.lose = 'balances.update';
    await save();
    await expect(save()).rejects.toMatchObject({ status: 403 });
    await main.plans.giveBack(org, ticket);
    await main.plans.giveBack(org, ticket);
    expect((await main.repo.getUsage(org, 'trial')).postsScheduled).toBe(1);
    expect(calls.filter(m => m === 'balances.update')).toHaveLength(1);
    const where = { organizationId: org, period: 'trial', metric: 'postsScheduled' };
    await main.db.oursUsageCounter.updateMany({ where, data: { used: 14 } });
    const last = await Promise.allSettled([claim(), claim()]);
    expect(last.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const won = last.find(r => r.status === 'fulfilled');
    if (won?.status !== 'fulfilled') throw Error('No reservation');
    control.stale = true;
    await save(won.value.schedulerHold);
    expect([...customers.values()][0].grants[1]).toMatchObject({ usage: 15, remaining: 0, status: 'expired' });
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    expect(calls.filter(m => m === 'balances.create')).toHaveLength(2);
    expect((await main.repo.getUsage(org, 'trial')).postsScheduled).toBe(15);
  });

  it('repairs only the lost channel acknowledgement after a removal, even across workers', async () => {
    const { org, overview } = await standardFixture();
    const { customers, calls, control } = enableScheduler(org);
    await overview();
    const where = { organizationId: org };
    const connect = () => standardConnection(main.db, org, null, tx => tx.integration.create({
      data: { ...where, name: 'Local', type: 'social', providerIdentifier: 'sandbox', internalId: randomUUID(), token: '' },
      select: { id: true },
    }));
    try {
      await connect();
      control.lose = 'balances.update';
      const second = await connect();
      const [channels, posts] = [...customers.values()][0].grants;
      expect(channels.usage).toBe(2);
      expect((await main.repo.getUsage(org, channels.customer_id)).channels).toBe(1);
      await main.db.integration.delete({ where: { ...where, id: second.id } });
      const restart = plansOn();
      const access = () => restart.plans.assertActive(org);
      const writes = () => calls.filter(m => m === 'balances.update').length;
      // No other feature or value can borrow the missing reply.
      posts.usage = 2;
      posts.remaining -= 2;
      await expect(access()).rejects.toMatchObject({ status: 503 });
      posts.usage = 0;
      posts.remaining += 2;
      channels.usage = 0;
      channels.remaining = 3;
      await expect(access()).rejects.toMatchObject({ status: 503 });
      expect(writes()).toBe(2);
      channels.usage = 2;
      channels.remaining = 1;
      // A second interruption, this time before the correction takes effect.
      control.refuseUpdate = true;
      await expect(access()).rejects.toMatchObject({ status: 503 });
      expect(channels.usage).toBe(2);
      expect(writes()).toBe(3);
      control.refuseUpdate = false;
      await access();
      expect(channels.usage).toBe(1);
      await access();
      expect(writes()).toBe(4);
      // An acknowledged correction retires the exception.
      channels.usage = 2;
      channels.remaining = 1;
      await expect(access()).rejects.toMatchObject({ status: 503 });
      expect(writes()).toBe(4);
    } finally {
      await main.db.integration.deleteMany({ where });
    }
  });

  it('serialises Autumn channel additions, frees removed seats and recovers abandoned holds', async () => {
    const { org, overview } = await standardFixture();
    const { customers, calls } = enableScheduler(org);
    await overview();
    const where = { organizationId: org };
    const connect = () => standardConnection(main.db, org, null, tx => tx.integration.create({
      data: { ...where, name: 'Local', type: 'social', providerIdentifier: 'sandbox', internalId: randomUUID(), token: '' },
      select: { id: true },
    }));
    try {
      const first = await connect();
      await connect();
      await connect();
      await expect(connect()).rejects.toMatchObject({ status: 403 });
      const channels = [...customers.values()][0].grants[0];
      expect(channels).toMatchObject({ remaining: 0, usage: 3 });
      await main.db.integration.delete({ where: { ...where, id: first.id } });
      await main.plans.assertCanAddChannel(org);
      expect(channels).toMatchObject({ remaining: 1, usage: 2 });
      expect(calls.filter(m => m === 'balances.create')).toHaveLength(2);
      const ticket = await main.plans.claim(org, 'postsScheduled');
      const old = { ...where, metric: ticket.schedulerHold.metric };
      await main.db.oursUsageCounter.updateMany({ where: old, data: { createdAt: new Date(0) } });
      const second = await main.plans.claim(org, 'postsScheduled');
      expect(await main.db.oursUsageCounter.count({ where: old })).toBe(0);
      await main.plans.giveBack(org, second);
      expect((await main.repo.getUsage(org, 'trial')).postsScheduled).toBeUndefined();
    } finally {
      await main.db.integration.deleteMany({ where });
    }
  });

  it('requires a verified renewal for a new Autumn allowance and rejects an old reservation', async () => {
    const { org, buy, bind, payment, paid, invoice, notice } = await standardFixture();
    const { customers, calls } = enableScheduler(org);
    await buy();
    await bind();
    expect(await payment()).toEqual(OK);
    const ticket = await main.plans.claim(org, 'postsScheduled');
    expect(customers.size).toBe(1);
    const through = invoice.lines.data[0].period.end;
    const before = calls.length;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(through * 1000);
    await expect(main.plans.assertActive(org)).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(before);
    const item = paid.items.data[0];
    item.current_period_start = invoice.lines.data[0].period.start = through;
    item.current_period_end = invoice.lines.data[0].period.end = through + 30 * 86400;
    invoice.id = invoice.lines.data[0].invoice = invoice.payments!.data[0].invoice = 'in_autumn_cycle';
    invoice.billing_reason = 'subscription_cycle';
    const renewal = signed('invoice.paid', { ...invoice, ...notice });
    expect(await renewal()).toEqual(OK);
    expect(await renewal()).toEqual(OK);
    expect(calls).toHaveLength(before);
    const store = { model: main.db } as never;
    const write = vi.fn(async () => ({ posts: [{ id: 'new' }] }));
    await expect(new CalendarRepository(store, store).save(
      org, undefined, write, undefined, undefined, undefined, ticket.schedulerHold,
    )).rejects.toMatchObject({ status: 403 });
    expect(write).not.toHaveBeenCalled();
    await main.plans.assertActive(org);
    expect(customers.size).toBe(2);
    expect([...customers.values()][1].grants[1]).toMatchObject({
      usage: 0, remaining: 1_000_000, expires_at: item.current_period_end * 1000,
    });
    expect(calls.filter(m => m === 'balances.create')).toHaveLength(4);
  });

  it('protects direct schedules and never replaces a missing Autumn grant', async () => {
    const { org, overview } = await standardFixture();
    const { customers, calls, control } = enableScheduler(org);
    await overview();
    const write = vi.fn(async () => true);
    const schedule = () => standardSchedule(main.db, undefined, org, { id: 'new' }, write);
    control.offline = true;
    await expect(schedule()).rejects.toMatchObject({ status: 503 });
    expect(write).not.toHaveBeenCalled();
    control.offline = false;
    await schedule();
    expect((await main.repo.getUsage(org, 'trial')).postsScheduled).toBe(1);
    const grants = [...customers.values()][0].grants;
    expect(grants[1]).toMatchObject({ usage: 1, remaining: 14 });
    grants.pop();
    await expect(schedule()).rejects.toMatchObject({ status: 503 });
    expect(write).toHaveBeenCalledTimes(1);
    expect(calls.filter(m => m === 'balances.create')).toHaveLength(2);
    expect((await main.repo.getUsage(org, 'trial')).postsScheduled).toBe(1);
  });

  it('never calls Autumn for a reviewer, bad settings or live keys', async () => {
    const { org, overview, buy, create } = await standardFixture();
    const { calls } = enableScheduler(org);
    await overview();
    const claim = () => main.plans.claim(org, 'postsScheduled');
    for (const [name, value] of [
      ['OURS_HOSTED_TRIAL_GUARD', 'true'], ['OURS_STRIPE_SECRET_KEY', 'sk_live_fake'],
      ['OURS_SCHEDULER_AUTUMN_SECRET_KEY', 'am_sk_live_fake'], ['AUTUMN_SECRET_KEY', 'am_sk_test_legacy'],
      ['FRONTEND_URL', 'https://example.invalid'], ['OURS_SCHEDULER_AUTUMN_SECRET_KEY', undefined],
      ['OURS_ALLOW_DIRECT_POSTING', 'true'], ['NODE_ENV', 'production'],
    ]) {
      const previous = process.env[name];
      vi.stubEnv(name, value);
      await expect(claim()).rejects.toMatchObject({ status: 503 });
      await expect(buy()).rejects.toMatchObject({ status: 403 });
      expect(create).not.toHaveBeenCalled();
      vi.stubEnv(name, previous);
    }
    await main.db.oursUsageCounter.deleteMany({ where: { organizationId: org, metric: 'schedulerTrialSignups' } });
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    vi.stubEnv('OURS_SCHEDULER_AUTUMN_ORG_ID', 'different');
    await expect(main.plans.claim(org, 'rewrites')).resolves.toMatchObject({ period: 'trial' });
    expect(calls).toHaveLength(0);
  });

  // OURS (2026-12-17): the pair belongs to this business, for its lifetime.
  it.each([
    ['publicTrialSignups', 0], ['schedulerTrialSignups', 2],
    ['publicTrialSignups', null], ['schedulerTrialSignups', null],
  ] as const)('refuses new Standard checkout with %s=%s', async (metric, used) => {
    const { org, overview, buy, client, create } = await standardFixture();
    const where = { organizationId: org, period: 'lifetime', metric };
    if (used === null) await main.db.oursUsageCounter.deleteMany({ where });
    else await main.db.oursUsageCounter.updateMany({ where, data: { used } });
    await main.db.oursUsageCounter.create({ data: { ...where, period: 'trial', used: 1 } });
    expect(await overview()).toMatchObject({
      plans: [], billing: { canChange: false, testPayments: false },
    });
    await expect(buy()).rejects.toMatchObject({ status: 403 });
    expect(client.prices.list).not.toHaveBeenCalled();
    const { row } = await main.plans.current(org);
    expect(await main.repo.openCheckout(org, 'stripe', row)).toBeNull();
    expect(await main.repo.openCheckout(org, 'stripe')).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps a closed pilot restricted and allows Standard after trial expiry only when enabled', async () => {
    const { org, overview, buy, plan } = await standardFixture();
    const { row } = await main.plans.current(org);
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', undefined);
    expect(await overview()).toMatchObject({
      scheduler: true, plans: [], billing: { canChange: false, checkoutPending: false, testPayments: false },
    });
    await expect(main.plans.changePlan(org, 'starter', true)).rejects.toMatchObject({ status: 403 });
    await main.db.oursPlanSubscription.update({
      where: { organizationId: org }, data: { trialEndsAt: new Date(Date.now() - 1000) },
    });
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', 'test');
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    await expect(buy()).rejects.toMatchObject({ status: 403 });
    expect(await main.repo.openCheckout(org, 'stripe', row)).toBeNull();
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    expect(await overview()).toMatchObject({
      plan: { status: 'trial-ended' }, plans: [{ key: plan.key }], billing: { canChange: true },
    });
    await expect(main.plans.claim(org, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    expect(await buy()).toMatchObject({ plan: { status: 'trial-ended' }, billing: { checkoutPending: true } });
  });

  it('rechecks the pilot under the reservation lock after a successful Standard preflight', async () => {
    const { org, client, buy, create } = await standardFixture();
    expect(await main.plans.overview(org, false)).toMatchObject({
      plans: [], billing: { canChange: false, checkoutPending: false },
    });
    vi.mocked(client.subscriptions.list).mockImplementationOnce(() =>
      main.db.oursUsageCounter.deleteMany({
        where: { organizationId: org, period: 'lifetime', metric: 'publicTrialSignups' },
      }).then(() => ({ data: [], has_more: false })) as never);
    await expect(buy()).rejects.toMatchObject({ status: 409 });
    expect(create).not.toHaveBeenCalled();
    expect(await main.db.oursCheckoutReservation.count({ where: { organizationId: org } })).toBe(0);
  });

  it('keeps existing Standard management and renewal independent of pilot eligibility', async () => {
    const { org, buy, bind, payment, overview, invoice, notice, paid, read } = await standardFixture();
    await buy();
    expect((await overview()).billing).toMatchObject({ checkoutPending: true });
    await bind();
    expect(await payment()).toEqual(OK);
    await main.db.oursUsageCounter.deleteMany({ where: { organizationId: org, period: 'lifetime' } });
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    const before = await revision(org);
    invoice.billing_reason = 'subscription_cycle';
    invoice.id = 'in_existing';
    invoice.lines.data[0].invoice = invoice.id;
    invoice.payments!.data[0].invoice = invoice.id;
    const renewal = signed('invoice.paid', { ...invoice, ...notice });
    read.mockResolvedValueOnce({ ...paid, latest_invoice: null } as never);
    expect(await renewal()).toEqual({ ok: false, retry: true });
    expect(await revision(org)).toBe(before);
    expect((await overview()).billing.canManage).toBe(true);
    expect(await renewal()).toEqual(OK);
    expect(await revision(org)).toBeGreaterThan(before);
    expect(await overview()).toMatchObject({
      plan: { status: 'active' }, plans: [], billing: { canChange: false, canManage: true, checkoutPending: false },
    });
  });

  it.each([false, true])('verifies local Standard purchase, renewal and cancellation (livemode=%s)', async livemode => {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => { vi.useRealTimers(); });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { org, customer, metadata, owner, plan, price, paid, invoice, client, getOwner, read, create,
      overview, notice, payment, complete } = await standardFixture(livemode);
    const item = paid.items.data[0];
    const through = new Date('2030-02-28T12:00:00Z');
    item.current_period_end = invoice.lines.data[0].period.end = inSeconds(through);
    expect(await overview()).toMatchObject({
      plans: [{ key: plan.key, monthlyPence: 2900, limits: { channels: 5 } }],
      pricing: { currency: 'USD' }, billing: { testPayments: !livemode },
    });
    await expect(main.plans.changePlan(org, 'starter', true)).rejects.toMatchObject({ status: 400 });
    await expect(main.plans.changePlan(org, 'scheduler_team', true)).rejects.toMatchObject({ status: 400 });
    await main.plans.changePlan(org, plan.key, true);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'subscription', currency: 'usd', customer, line_items: [{ price: price.id, quantity: 1 }],
      // OURS (2026-12-18): the page also names our record of it.
      metadata: { ...metadata, reservation: expect.any(String) }, subscription_data: { metadata },
    }));
    await signed('checkout.session.completed', complete, !livemode)();
    await signed('invoice.paid', notice, !livemode)();
    expect(read).not.toHaveBeenCalled();
    expect(await payment()).toEqual({ ok: false, retry: true });
    expect(await revision(org)).toBe(0);
    await signed('checkout.session.completed', complete, livemode)();
    expect(await status(org)).toBe('trial');
    getOwner.mockResolvedValueOnce({ ...owner, livemode: !livemode } as never)
      .mockResolvedValueOnce({ ...owner, metadata: { organizationId: 'other' } } as never);
    await payment();
    await payment();
    read.mockResolvedValueOnce({ ...paid, id: 'sub_other' } as never)
      .mockResolvedValueOnce({ ...paid, livemode: !livemode } as never);
    await payment();
    await payment();
    await signed('invoice.paid', { ...notice, customer: 'cus_other' }, livemode)();
    expect(await revision(org)).toBe(0);
    expect(await payment()).toEqual(OK);
    expect(await overview()).toMatchObject({ plan: { key: plan.key, status: 'active' }, channels: { limit: 5 }, plans: [] });
    await main.plans.claim(org, 'postsScheduled');
    const started = (await main.plans.current(org)).row.startedAt;
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    await expect(main.plans.changePlan(org, plan.key, true)).rejects.toMatchObject({ status: 403 });
    expect(create).toHaveBeenCalledTimes(1);
    invoice.billing_reason = 'subscription_cycle';
    invoice.id = 'in_renewal';
    invoice.lines.data[0].invoice = invoice.id;
    invoice.payments!.data[0].invoice = invoice.id;
    const before = await revision(org);
    getOwner.mockResolvedValueOnce({ ...owner, id: 'cus_other' } as never);
    await payment();
    paid.items.data[0].price.id = 'price_substitute';
    await payment();
    expect(await revision(org)).toBe(before);
    paid.items.data[0].price.id = price.id;
    await payment();
    expect(await revision(org)).toBeGreaterThan(before);
    expect((await main.plans.current(org)).row.startedAt).toEqual(started);
    expect((await main.plans.allowance(org, 'postsScheduled')).used).toBe(1);
    vi.spyOn(client.billingPortal.configurations, 'list').mockResolvedValue({ data: [{
      id: 'bpc_1', livemode, active: true, is_default: true,
      features: { subscription_update: { enabled: false }, subscription_cancel: { enabled: true } },
    }] } as never);
    vi.spyOn(client.billingPortal.sessions, 'create').mockResolvedValue({ url: 'https://fixture.invalid/manage' } as never);
    expect(await main.plans.manageBilling(org, true)).toEqual({ url: 'https://fixture.invalid/manage' });
    // OURS (2026-12-17): no delivery at period end. The billing anchor,
    // trial start and webhook arrival are all different from this boundary.
    const peer = plansOn();
    vi.setSystemTime(+through - 1);
    await peer.plans.assertActive(org);
    // OURS (2026-12-19): a renewal can be a little late, so access waits
    // out the short grace before it stops
    vi.setSystemTime(through);
    await peer.plans.assertActive(org);
    vi.setSystemTime(+through + STANDARD_RENEWAL_GRACE_MS - 1);
    await peer.plans.assertActive(org);
    vi.setSystemTime(+through + STANDARD_RENEWAL_GRACE_MS);
    const stopped = async () => {
      expect(await overview()).toMatchObject({
        plan: { status: 'ended', trialEndsAt: null, key: plan.key },
        billing: { canManage: true, canChange: false }, plans: [], period: { resetsOn: null },
      });
      await expect(peer.plans.claim(org, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
      await expect(main.plans.assertCanAddChannel(org)).rejects.toMatchObject({ status: 403 });
      expect((await main.plans.allowance(org, 'postsScheduled')).used).toBe(1);
    };
    await stopped();
    expect(await main.plans.manageBilling(org, true)).toEqual({ url: 'https://fixture.invalid/manage' });
    const update = { object: 'subscription', id: paid.id, customer, metadata, livemode };
    await signed('invoice.payment_failed', notice, livemode)();
    read.mockResolvedValueOnce({ ...paid, status: 'past_due' } as never);
    await signed('customer.subscription.updated', update, livemode)();
    await signed('invoice.paid', notice, livemode)(); // expired invoice
    await stopped();
    expect(await records(paid.id)).toEqual([{ organizationId: org, state: 'live', terminal: false }]);

    vi.setSystemTime(+through + 3 * 86400_000);
    const next = new Date('2030-03-31T12:00:00Z');
    item.current_period_start = invoice.lines.data[0].period.start = inSeconds(through);
    item.current_period_end = invoice.lines.data[0].period.end = inSeconds(next);
    invoice.id = invoice.lines.data[0].invoice = invoice.payments!.data[0].invoice = 'in_next';
    const recovery = signed('invoice.paid', notice, livemode);
    invoice.status = 'open';
    await recovery();
    invoice.status = 'paid';
    await recovery('invalid');
    await stopped();
    expect(await recovery()).toEqual(OK);
    expect((await peer.plans.current(org)).row).toMatchObject({
      standardPaidFrom: through, standardPaidThrough: next, startedAt: started,
    });
    expect((await main.plans.allowance(org, 'postsScheduled')).used).toBe(0);
    await main.plans.assertCanAddChannel(org);
    const [, firstReplay, secondReplay] = await Promise.all([peer.plans.claim(org, 'postsScheduled'), recovery(), recovery()]);
    expect([firstReplay, secondReplay]).toEqual([OK, OK]);
    expect((await main.plans.allowance(org, 'postsScheduled')).used).toBe(1);
    // OURS (2026-12-17): a verified read repairs incomplete evidence
    // without granting a fresh allowance or trusting the billing anchor.
    const where = { organizationId: org };
    const gaps: Prisma.OursPlanSubscriptionUpdateInput[] = [
      { standardPaidFrom: null }, { standardPaidThrough: null }, { standardPaidFrom: null, standardPaidThrough: null },
    ];
    for (const missing of gaps) {
      await main.db.oursPlanSubscription.update({ where, data: missing });
      expect(await status(org)).toBe('ended');
      invoice.status = 'open';
      await recovery();
      expect(await status(org)).toBe('ended');
      invoice.status = 'paid';
      if (!('standardPaidThrough' in missing) || !('standardPaidFrom' in missing)) {
        // Still current and paid, but conflicts with the surviving boundary.
        item.current_period_start = invoice.lines.data[0].period.start = inSeconds(through) + 1;
        item.current_period_end = invoice.lines.data[0].period.end = inSeconds(next) + 1;
        await recovery();
        expect(await status(org)).toBe('ended');
        item.current_period_start = invoice.lines.data[0].period.start = inSeconds(through);
        item.current_period_end = invoice.lines.data[0].period.end = inSeconds(next);
      }
      expect(await recovery()).toEqual(OK);
      expect((await peer.plans.current(org)).row).toMatchObject({
        standardPaidFrom: through, standardPaidThrough: next, startedAt: started,
      });
      expect((await main.plans.allowance(org, 'postsScheduled')).used).toBe(1);
    }
    // A recoverable end followed by proof for the same period must
    // neither reopen the free trial nor give the customer another month.
    read.mockResolvedValueOnce({ ...paid, status: 'unpaid' } as never);
    await signed('customer.subscription.updated', update, livemode)();
    expect(await status(org)).toBe('ended');
    expect(await recovery()).toEqual(OK);
    expect(await status(org)).toBe('active');
    expect((await main.plans.allowance(org, 'postsScheduled')).used).toBe(1);
    read.mockResolvedValueOnce({ ...paid, status: 'canceled', ended_at: inSeconds(new Date()) } as never);
    expect(await signed('customer.subscription.deleted', update, livemode)()).toEqual(OK);
    expect(await status(org)).toBe('ended');
    await recovery(); // even a stale active provider read cannot revive a terminal subscription
    expect(await status(org)).toBe('ended');
    await expect(main.plans.claim(org, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
  });

  // OURS (2026-12-17): invoice discovery overtakes both named reads.
  it.each([false, true])('keeps simultaneous first payment reads valid (cancel first=%s)', async cancelFirst => {
    const { org, id, paid, invoice, complete, buy, read, cancel } = await standardFixture();
    await buy();
    const first = gate(), second = gate(), discovered = gate(), rereading = gate(), release = gate();
    let reads = 0;
    read.mockImplementation(async () => {
      const n = ++reads;
      if (n === 1) first.open();
      if (n === 2) second.open();
      if (n <= 2) await discovered.opened;
      // Read 3 discovers the organisation. Hold all three fresh answers
      // until both stale snapshots have gone through the repository.
      if (n === 4) discovered.open();
      if (n === 6) rereading.open();
      if (n >= 4 && n <= 6) await release.opened;
      return paid as never;
    });
    const checkout = signed('checkout.session.completed', { ...complete, payment_status: 'paid' })();
    await first.opened;
    const created = signed('customer.subscription.created', paid)();
    await second.opened;
    const payment = signed('invoice.paid', { ...invoice, object: 'invoice' })();
    await rereading.opened;
    const where = { organizationId: org, externalId: id };
    const pending = await main.db.oursCheckoutReservation.findFirstOrThrow({ where });
    const before = await main.db.oursPlanSubscription.findUniqueOrThrow({ where: { organizationId: org } });
    const sighting = await main.db.oursBillingSubscription.findFirstOrThrow({ where });
    if (cancelFirst) {
      read.mockResolvedValue({ ...paid, status: 'canceled', ended_at: inSeconds(new Date()) } as never);
      expect(await cancel()).toEqual(OK);
    }
    release.open();
    const results = await Promise.all([checkout, created, payment]);
    expect(pending.settledAt).toBeNull();
    expect(before).toMatchObject({ plan: 'trial', billingRevision: 1 });
    expect(sighting).toMatchObject({ decided: false, liveRevision: 1 });
    expect(await records(id)).toEqual([{ organizationId: org, state: cancelFirst ? 'ended' : 'live', terminal: cancelFirst }]);
    expect((await main.db.oursCheckoutReservation.findFirstOrThrow({ where })).settledAt).not.toBeNull();
    if (cancelFirst) {
      expect(await status(org)).toBe('ended');
      return;
    }
    expect(results).toEqual([OK, OK, OK]);
    expect(await status(org)).toBe('active');
    // If a named delivery wins, the invoice needs one more fresh read.
    expect(read.mock.calls.length).toBeLessThanOrEqual(7);
  });

  // OURS (2026-12-17): a signed trigger alone cannot change access.
  it.each(['incomplete', 'allocation', 'expired'])('recovers an invoice-first Standard purchase after a stale %s read', async reason => {
    const { org, paid, buy, bind, payment, read, overview } = await standardFixture();
    await buy();
    const stale = structuredClone(paid);
    if (reason === 'incomplete') {
      stale.status = 'incomplete';
      stale.latest_invoice = null;
    } else if (reason === 'allocation') {
      (stale.latest_invoice as Stripe.Invoice).payments!.data = [];
    } else {
      const period = { start: base / 1000 - 30 * 86400, end: base / 1000 };
      stale.items.data[0].current_period_start = period.start;
      stale.items.data[0].current_period_end = period.end;
      (stale.latest_invoice as Stripe.Invoice).lines.data[0].period = period;
    }
    read.mockResolvedValue(stale as never);
    expect(await payment()).toEqual({ ok: false, retry: true });
    expect(await bind()).toEqual(OK);
    expect(await payment()).toEqual({ ok: false, retry: true });
    expect(await revision(org)).toBe(0);
    expect(await status(org)).toBe('trial');
    expect((await overview()).billing).toMatchObject({ canChange: false, canManage: true });
    read.mockResolvedValue(paid as never);
    expect(await payment()).toEqual(OK);
    expect(await status(org)).toBe('active');
    read.mockResolvedValue(stale as never);
    expect(await payment()).toEqual(OK); // settled page
  });

  // OURS (2026-12-17): only the original signed creation time sets the
  // retry cutoff. A later verified delivery can still settle the purchase.
  it.each(['waiting for link', 'bound'])('bounds Standard first payment retries (%s)', async stage => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const created = inSeconds(new Date());
    const { org, id, buy, bind, read, paid, payment, overview, create } = await standardFixture();
    await buy();
    if (stage === 'bound') {
      await bind();
      read.mockResolvedValue({ ...paid, latest_invoice: null } as never);
    }
    const page = () => main.db.oursCheckoutReservation.findFirstOrThrow({ where: { organizationId: org } });
    for (const offset of [-1, 0, 1]) {
      vi.setSystemTime((created + 86400) * 1000 + offset);
      errorLog.mockClear();
      expect(await payment()).toEqual(offset < 0 ? { ok: false, retry: true } : OK);
      if (offset < 0) expect(errorLog).not.toHaveBeenCalled();
      else expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('Reconcile pending'));
      expect(await revision(org)).toBe(0);
      expect(await status(org)).toBe('trial');
      expect(await page()).toMatchObject({ settledAt: null, externalId: stage === 'bound' ? id : null });
      expect(await main.repo.schedulerCheckoutState(org, { paymentProvider: 'none', externalId: null })).toBe('pending');
    }
    if (stage === 'waiting for link') expect(await bind()).toEqual(OK);
    expect((await overview()).billing).toMatchObject({ canChange: false, canManage: true });
    expect((await page()).settledAt).toBeNull();
    read.mockResolvedValue(paid as never);
    expect(await payment()).toEqual(OK);
    expect(await status(org)).toBe('active');
    const settled = (await page()).settledAt;
    expect(settled).toBeInstanceOf(Date);
    await main.plans.claim(org, 'postsScheduled');
    expect(await payment()).toEqual(OK);
    expect((await page()).settledAt).toEqual(settled);
    expect(create).toHaveBeenCalledTimes(1);
    expect(await main.plans.allowance(org, 'postsScheduled')).toMatchObject({ used: 1 });
  });

  it.each(['previous still current', 'expired', 'empty allocation', 'open allocation', 'old invoice', 'future period'])
  ('recovers a settled Standard renewal after reading %s', async reason => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { org, id, buy, bind, read, paid, invoice, notice, overview, cancel } = await standardFixture();
    const start = dayjs.utc(base).add(1, 'month').unix();
    paid.items.data[0].current_period_start = invoice.lines.data[0].period.start = base / 1000;
    paid.items.data[0].current_period_end = invoice.lines.data[0].period.end = start;
    const first = signed('invoice.paid', { ...invoice, ...notice });
    await buy();
    await bind();
    expect(await first()).toEqual(OK);
    const ticket = await main.plans.claim(org, 'postsScheduled');
    const before = await revision(org);
    const next = structuredClone(paid);
    const bill = next.latest_invoice as Stripe.Invoice;
    bill.billing_reason = 'subscription_cycle';
    bill.id = bill.lines.data[0].invoice = bill.payments!.data[0].invoice = 'in_next';
    next.items.data[0].current_period_start = bill.lines.data[0].period.start = start;
    next.items.data[0].current_period_end = bill.lines.data[0].period.end = dayjs.utc(base).add(2, 'month').unix();
    const renewal = signed('invoice.paid', { ...bill, ...notice, metadata: { note: 'PRIVATE' } }, false, start - 60);
    vi.setSystemTime(start * 1000 - 1);
    if (reason === 'previous still current' || reason === 'future period') {
      if (reason === 'future period') read.mockResolvedValue(next as never);
      expect(await renewal()).toEqual({ ok: false, retry: true });
      expect(await revision(org)).toBe(before);
      expect(await main.plans.allowance(org, 'postsScheduled')).toMatchObject({ used: 1 });
    }
    const stale = structuredClone(next);
    const allocations = (stale.latest_invoice as Stripe.Invoice).payments!.data;
    if (reason === 'empty allocation') allocations.length = 0;
    if (reason === 'open allocation') allocations[0].status = 'open';
    if (reason === 'old invoice') stale.latest_invoice = invoice;
    read.mockResolvedValue((reason.endsWith('allocation') || reason === 'old invoice' ? stale : paid) as never);
    for (const offset of [-1, 0, 1]) {
      vi.setSystemTime((start - 60 + 86400) * 1000 + offset);
      errorLog.mockClear();
      expect(await renewal()).toEqual(offset < 0 ? { ok: false, retry: true } : OK);
      if (offset < 0) expect(errorLog).not.toHaveBeenCalled();
      else {
        expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(
          `Reconcile renewal Standard Stripe payment for org=${org} subscription=${id}`));
        expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/event=evt_[a-z0-9-]+\. Check Checkout/));
        expect(JSON.stringify(errorLog.mock.calls)).not.toContain('PRIVATE');
      }
      expect(await revision(org)).toBe(before);
      expect((await overview()).billing.canManage).toBe(true);
    }
    read.mockResolvedValue(next as never);
    expect(await renewal()).toEqual(OK);
    expect(await revision(org)).toBeGreaterThan(before);
    const second = await main.plans.claim(org, 'postsScheduled');
    expect(second.period).not.toEqual(ticket.period);
    expect(await renewal()).toEqual(OK);
    const after = await revision(org);
    expect(await first()).toEqual(OK);
    expect(await revision(org)).toBe(after);
    await main.plans.giveBack(org, ticket);
    expect(await main.plans.allowance(org, 'postsScheduled')).toMatchObject({ used: 1 });
    expect((await main.plans.current(org)).row.startedAt).toEqual(new Date(base));
    read.mockResolvedValueOnce({ ...next, status: 'canceled', ended_at: inSeconds(new Date()) } as never);
    expect(await cancel()).toEqual(OK);
    read.mockResolvedValue(paid as never);
    expect(await signed('invoice.paid', { ...notice, billing_reason: 'subscription_cycle' })()).toEqual(OK);
    expect(await status(org)).toBe('ended');
  });

  // OURS (2026-12-17): a paid cycle can arrive ahead of the
  // subscription status or invoice finalisation, even after settlement.
  it.each(['unpaid', 'draft'])('bounds a paid Standard cycle with a stale %s read', async kind => {
    vi.useFakeTimers({ toFake: ['Date'], now: base + 3600_000 });
    const { org, id, buy, bind, payment, paid, read, invoice, notice, overview } = await standardFixture();
    await buy();
    await bind();
    await payment();
    const before = await revision(org);
    const start = invoice.lines.data[0].period.end;
    const next = structuredClone(paid);
    const bill = next.latest_invoice as Stripe.Invoice;
    bill.billing_reason = 'subscription_cycle';
    bill.id = bill.lines.data[0].invoice = bill.payments!.data[0].invoice = 'in_next';
    next.items.data[0].current_period_start = bill.lines.data[0].period.start = start;
    next.items.data[0].current_period_end = bill.lines.data[0].period.end = start + 30 * 86400;
    const send = signed('invoice.paid', { ...bill, ...notice, metadata: { note: 'PRIVATE' } }, false, start);
    const stale = structuredClone(next);
    if (kind === 'unpaid') stale.status = 'unpaid';
    Object.assign(stale.latest_invoice!, { status: kind === 'draft' ? 'draft' : 'open',
      payments: { data: [] }, amount_paid: 0, amount_remaining: bill.amount_due });
    read.mockResolvedValue(stale as never);
    for (const ms of [0, 86399999, 86400000, 86400001]) {
      vi.setSystemTime(start * 1000 + ms);
      errorLog.mockClear();
      expect(await send()).toEqual(ms < 86400000 ? { ok: false, retry: true } : OK);
      expect(errorLog).toHaveBeenCalledTimes(ms < 86400000 ? 0 : 1);
      if (ms >= 86400000) {
        expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(
          `Reconcile renewal Standard Stripe payment for org=${org} subscription=${id} event=evt_`));
        expect(JSON.stringify(errorLog.mock.calls)).not.toContain('PRIVATE');
      }
      expect(await revision(org)).toBe(before);
      // OURS (2026-12-19): an unpaid read ends the grace; a draft is a
      // renewal still on its way, so access waits out the grace first
      const waiting = kind === 'draft' && ms < STANDARD_RENEWAL_GRACE_MS;
      expect(await main.plans.current(org)).toMatchObject({ status: waiting ? 'active' : 'ended', row: {
        plan: paid.metadata.plan, externalId: id, standardPaidThrough: new Date(start * 1000),
        standardNoGraceAt: kind === 'unpaid' ? expect.any(Date) : null,
      } });
      if (waiting) continue;
      expect((await overview()).billing).toMatchObject({ canManage: true, canChange: false });
      await expect(main.plans.claim(org, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
      await expect(main.plans.assertCanAddChannel(org)).rejects.toMatchObject({ status: 403 });
    }
    read.mockResolvedValue(next as never);
    expect(await send()).toEqual(OK);
    await main.plans.claim(org, 'postsScheduled');
    expect(await send()).toEqual(OK);
    expect((await main.plans.allowance(org, 'postsScheduled')).used).toBe(1);
  });

  it.each(['canceled', 'incomplete_expired'])('honours a terminal %s read on a paid Standard cycle', async end => {
    const { org, id, buy, bind, payment, paid, invoice, notice, read } = await standardFixture();
    await buy();
    await bind();
    await payment();
    invoice.billing_reason = 'subscription_cycle';
    const send = signed('invoice.paid', { ...invoice, ...notice });
    read.mockResolvedValue({ ...paid, status: end, ended_at: inSeconds(new Date()) } as never);
    expect(await send()).toEqual(OK);
    expect(await records(id)).toEqual([{ organizationId: org, state: 'ended', terminal: true }]);
    read.mockResolvedValue(paid as never);
    expect(await send()).toEqual(OK);
    expect(await status(org)).toBe('ended');
  });

  // An end before any paid sighting settles the page without making
  // this subscription current. Recovery still needs fresh payment proof.
  const endedBeforePayment = async (replacement: boolean, end: 'unpaid' | 'paused') => {
    const f = await standardFixture();
    const { org, paid, plan, metadata, buy, bind, payment, read, create, complete, cancel } = f;
    await buy();
    await bind();
    let target = paid;
    if (replacement) {
      await payment();
      read.mockResolvedValue({ ...paid, status: 'canceled', ended_at: inSeconds(new Date()) } as never);
      expect(await cancel()).toEqual(OK);
      target = paidSubscription({ id: 'sub_' + randomUUID(), metadata }, plan, 'usd');
      const page = { ...complete, id: 'cs_' + randomUUID(), subscription: target.id };
      create.mockResolvedValue({ ...page, url: 'https://fixture.invalid/return' } as never);
      await buy();
      expect(await signed('checkout.session.completed', page)()).toEqual(OK);
    }
    const ended: Stripe.Subscription = { ...target, status: end, latest_invoice: null };
    read.mockResolvedValueOnce(ended as never);
    expect(await signed('customer.subscription.updated', ended)()).toEqual(OK);
    const where = { organizationId: org, externalId: target.id };
    expect(await main.db.oursBillingSubscription.findFirstOrThrow({ where })).toMatchObject({
      state: 'ended', decided: true, terminal: false, liveRevision: 0,
    });
    expect((await main.plans.current(org)).row.externalId).toBe(replacement ? paid.id : null);
    read.mockResolvedValue(target as never);
    return { ...f, target, where };
  };

  it.each([false, true].flatMap(replacement => (['unpaid', 'paused'] as const).flatMap(end =>
    ['cycle', 'omitted', 'early'].map(reason => ({ replacement, end, reason })))))
  ('activates Standard after $end before payment ($reason, replacement=$replacement)', async c => {
    vi.useFakeTimers({ toFake: ['Date'], now: base + 3600_000 });
    const { org, target, notice, read, paid, payment } = await endedBeforePayment(c.replacement, c.end);
    const bill = target.latest_invoice as Stripe.Invoice;
    const period = bill.lines.data[0].period;
    if (c.reason !== 'early') {
      bill.billing_reason = 'subscription_cycle';
      bill.id = bill.lines.data[0].invoice = bill.payments!.data[0].invoice = 'in_cycle';
      target.items.data[0].current_period_start = period.start = period.end;
      target.items.data[0].current_period_end = period.end = period.start + 30 * 86400;
      vi.setSystemTime(period.start * 1000);
    }
    const send = signed('invoice.paid', { ...bill, ...notice, subscription: target.id,
      billing_reason: c.reason === 'cycle' ? 'subscription_cycle' : undefined });
    const before = await revision(org);
    read.mockResolvedValueOnce({ ...target, latest_invoice: null } as never);
    expect(await send()).toEqual({ ok: false, retry: true });
    expect(await revision(org)).toBe(before);
    errorLog.mockClear();
    expect(await send()).toEqual(OK);
    expect(await main.plans.current(org)).toMatchObject({ status: 'active', row: {
      externalId: target.id, standardPaidFrom: new Date(period.start * 1000), standardPaidThrough: new Date(period.end * 1000),
    } });
    await main.plans.claim(org, 'postsScheduled');
    expect(await send()).toEqual(OK);
    expect(errorLog).not.toHaveBeenCalled();
    if (c.replacement) {
      read.mockResolvedValue(paid as never);
      await payment();
      expect((await main.plans.current(org)).row.externalId).toBe(target.id);
    }
    expect((await main.plans.allowance(org, 'postsScheduled')).used).toBe(1);
  });

  it.each(['open page', 'second owner', 'terminal', 'duplicate page', 'other workspace', 'newer purchase'])
  ('rejects Standard recovery before first payment with %s', async conflict => {
    const { org, target, where, notice, id } = await endedBeforePayment(true, 'unpaid');
    const data = { organizationId: org, paymentProvider: 'stripe' };
    if (conflict === 'open page') await main.db.oursCheckoutReservation.create({ data });
    if (conflict === 'second owner') await main.db.oursBillingSubscription.updateMany({
      where: { ...data, externalId: id }, data: { terminal: false },
    });
    if (conflict === 'terminal') await main.db.oursBillingSubscription.updateMany({ where, data: { terminal: true } });
    if (conflict === 'duplicate page' || conflict === 'other workspace') {
      await main.db.oursCheckoutReservation.create({ data: {
        ...data, organizationId: conflict === 'duplicate page' ? org : newOrg(), sessionDigest: randomUUID(),
        outcome: 'completed', externalId: target.id, settledAt: new Date(),
      } });
    }
    if (conflict === 'newer purchase') await main.db.oursCheckoutReservation.updateMany({
      where: { ...data, externalId: id }, data: { createdAt: new Date(Date.now() + 60000) },
    });
    const before = await revision(org);
    errorLog.mockClear();
    expect(await signed('invoice.paid', { ...notice, subscription: target.id })()).toEqual(OK);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('Reconcile Standard Stripe Checkout link'));
    expect(await revision(org)).toBe(before);
    expect((await main.plans.current(org)).row.externalId).toBe(id);
    expect(await status(org)).toBe('ended');
  });

  it('rejects Standard renewals for an unrelated open page or a superseded nonterminal link', async () => {
    const { org, buy, bind, payment, paid, read, notice, invoice } = await standardFixture();
    await buy();
    const cycle = signed('invoice.paid', { ...notice, id: invoice.id, billing_reason: 'subscription_cycle' });
    read.mockResolvedValueOnce({ ...paid, latest_invoice: null } as never);
    expect(await cycle()).toEqual(OK);
    expect(await bind()).toEqual(OK);
    expect(await payment()).toEqual(OK);
    const replacement = 'sub_' + randomUUID();
    await main.db.oursPlanSubscription.update({ where: { organizationId: org }, data: { externalId: replacement } });
    const before = await revision(org);
    invoice.billing_reason = 'subscription_cycle';
    read.mockResolvedValueOnce({ ...paid, latest_invoice: null } as never);
    expect(await cycle()).toEqual(OK);
    expect(await cycle()).toEqual(OK);
    expect(await revision(org)).toBe(before);
    expect((await main.plans.current(org)).row.externalId).toBe(replacement);
  });

  it('bounds retries by the signed event and rejects unrelated or invalid Standard reads', async () => {
    const { org, id, paid, buy, bind, notice, payment, read, complete } = await standardFixture();
    const stale: Stripe.Subscription = { ...paid, status: 'incomplete', latest_invoice: null };
    read.mockResolvedValue(stale as never);
    expect(await payment()).toEqual(OK); // no page
    await buy();
    await bind();
    const expired = signed('invoice.paid', notice, false, inSeconds(new Date()) - 86401);
    expect(await expired()).toEqual(OK);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('Reconcile pending'));
    const paidPage = signed('checkout.session.completed', { ...complete, payment_status: 'paid' });
    expect(await paidPage()).toEqual({ ok: false, retry: true });
    const other = 'sub_' + randomUUID();
    const unrelated = paidSubscription({ id: other, metadata: paid.metadata, status: 'incomplete' }, SCHEDULER_PLANS[0], 'usd');
    read.mockResolvedValueOnce(unrelated as never);
    expect(await signed('invoice.paid', { ...notice, subscription: other })()).toEqual(OK);
    expect(await signed('invoice.paid', { ...notice, customer: 'cus_wrong' })()).toEqual(OK);
    paid.items.data[0].price.id = 'price_other';
    expect(await payment()).toEqual(OK);
    expect(await revision(org)).toBe(0);
    expect(await records(id)).toEqual([]);
  });

  it.each(['deleted', 'untagged'])('ends linked Standard only on fresh terminal evidence (%s customer)', async reason => {
    const { org, id, customer, owner, paid, buy, bind, payment, cancel, getOwner, read } = await standardFixture();
    await buy();
    await bind();
    await payment();
    expect(await status(org)).toBe('active');
    const before = await revision(org);
    getOwner.mockResolvedValue((reason === 'deleted' ? { id: customer, deleted: true } : { ...owner, metadata: {} }) as never);
    await payment(); // deleted or untagged owners never qualify for a grant
    await cancel(); // fresh subscription still active
    read.mockResolvedValueOnce({ ...paid, status: 'paused' } as never);
    await cancel();
    expect(await revision(org)).toBe(before);
    read.mockResolvedValue({ ...paid, status: 'canceled', ended_at: inSeconds(new Date()) } as never);
    expect(await cancel()).toEqual(OK);
    expect(await status(org)).toBe('ended');
    expect(await cancel()).toEqual(OK);
    expect(await records(id)).toEqual([{ organizationId: org, state: 'ended', terminal: true }]);
  });

  it('requires reconciliation for a mismatched Standard owner even on a fresh cancellation', async () => {
    const { org, id, owner, paid, buy, bind, payment, cancel, getOwner, read } = await standardFixture();
    await buy();
    await bind();
    await payment();
    const before = await revision(org);
    getOwner.mockResolvedValueOnce({ id: 'cus_other', deleted: true } as never)
      .mockResolvedValue({ ...owner, metadata: { organizationId: 'other' } } as never);
    read.mockResolvedValue({ ...paid, status: 'canceled' } as never);
    expect(await cancel()).toEqual(OK);
    expect(await cancel()).toEqual(OK);
    expect(await revision(org)).toBe(before);
    expect(await status(org)).toBe('active');
    expect(errorLog).toHaveBeenCalledTimes(2);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('Reconcile'));
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(id));
  });

  it.each(['missing page', 'other plan owner', 'undecided'])('rejects deleted Standard ownership with %s', async reason => {
    const { org, id, customer, paid, buy, bind, payment, cancel, getOwner, read } = await standardFixture();
    await buy();
    await bind();
    if (reason !== 'undecided') await payment();
    if (reason === 'missing page') {
      await main.db.oursCheckoutReservation.deleteMany({ where: { organizationId: org } });
    } else if (reason === 'other plan owner') {
      await main.db.oursPlanSubscription.create({ data: {
        organizationId: newOrg(), externalId: id, paymentProvider: 'stripe', plan: paid.metadata.plan,
      } });
    }
    const before = await revision(org);
    getOwner.mockResolvedValue({ id: customer, deleted: true } as never);
    read.mockResolvedValue({ ...paid, status: 'canceled' } as never);
    expect(await cancel()).toEqual(OK);
    expect(await revision(org)).toBe(before);
    expect(await status(org)).toBe(reason === 'undecided' ? 'trial' : 'active');
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('Reconcile Standard Stripe Checkout link'));
  });

  it('repurchases Standard from a spent trial on the same day and keeps B usage through stale A replay', async () => {
    const { org, plan, paid, metadata, page, buy, bind, payment, cancel, read, create } = await standardFixture();
    const claim = () => main.plans.claim(org, 'postsScheduled');
    for (let n = 0; n < 15; n++) await claim();
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    await buy();
    await bind();
    await payment();
    const first = await claim();
    read.mockResolvedValue({ ...paid, status: 'canceled', ended_at: inSeconds(new Date()) } as never);
    expect(await cancel()).toEqual(OK);
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    const next = paidSubscription({ id: 'sub_' + randomUUID(), metadata, billing_cycle_anchor: paid.billing_cycle_anchor }, plan, 'usd');
    const secondPage = { ...page, id: 'cs_' + randomUUID() };
    create.mockResolvedValue({ ...secondPage, url: 'https://fixture.invalid/return' } as never);
    await buy();
    expect(create).toHaveBeenCalledTimes(2);
    read.mockResolvedValue(next as never);
    const second = signed('invoice.paid', { object: 'invoice', subscription: next.id, customer: next.customer, livemode: false });
    expect(await second()).toEqual({ ok: false, retry: true });
    expect(await signed('checkout.session.completed', {
      ...secondPage, subscription: next.id, status: 'complete', payment_status: 'unpaid',
    })()).toEqual(OK);
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    expect(await second()).toEqual(OK);
    expect((await claim()).period).not.toEqual(first.period);
    await main.plans.giveBack(org, first);
    read.mockResolvedValueOnce({ ...paid, latest_invoice: null } as never);
    expect(await signed('invoice.paid', {
      object: 'invoice', billing_reason: 'subscription_cycle', subscription: paid.id, customer: paid.customer, livemode: false,
    })()).toEqual(OK);
    read.mockResolvedValue(paid as never);
    expect(await payment()).toEqual(OK);
    expect(await bind()).toEqual(OK);
    read.mockResolvedValueOnce({ ...paid, status: 'canceled', ended_at: inSeconds(new Date()) } as never);
    expect(await cancel()).toEqual(OK);
    expect((await main.plans.current(org)).row.externalId).toBe(next.id);
    expect(await main.plans.allowance(org, 'postsScheduled')).toMatchObject({ used: 1 });
  });

  // OURS (2026-12-16): real reservations, billing decisions and usage,
  // fictional SDK responses and locally signed deliveries throughout.
  it('keeps the scheduler trial through decline, confirms once and blocks replay after cancellation', async ({ onTestFinished }) => {
    vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'true');
    const org = newOrg();
    const id = 'sub_' + randomUUID();
    await main.db.organization.create({ data: { id: org, name: 'Scheduler fixture' }, select: { id: true } });
    onTestFinished(async () => {
      await main.db.organization.deleteMany({ where: { id: org } });
    });
    const page = 'cs_' + randomUUID();
    const plan = SCHEDULER_PLANS[2];
    const metadata = { organizationId: org, plan: plan.key };
    const anchor = Math.floor(Date.now() / 1000) - 3600;
    const paid = paidSubscription({ id, metadata, billing_cycle_anchor: anchor }, plan, 'usd');
    const client = stripeClient();
    vi.spyOn(client.prices, 'list').mockResolvedValue({ data: [monthlyPrice(plan, 'usd')] } as never);
    vi.spyOn(client.customers, 'search').mockResolvedValue({ data: [{ id: paid.customer }] } as never);
    vi.spyOn(client.subscriptions, 'list').mockResolvedValue({ data: [], has_more: false } as never);
    const create = vi.spyOn(client.checkout.sessions, 'create')
      .mockResolvedValue({ id: page, url: 'https://fixture.invalid/checkout' } as never);
    const read = vi.spyOn(client.subscriptions, 'retrieve')
      .mockResolvedValue({ ...paid, status: 'incomplete', latest_invoice: null } as never);
    const completed = signed('checkout.session.completed', {
      object: 'checkout.session', id: page, subscription: id, metadata, status: 'complete',
      client_reference_id: org, mode: 'subscription', payment_status: 'unpaid',
    });
    const invoice = signed('invoice.paid', { object: 'invoice', subscription: id });
    const claim = () => main.plans.claim(org, 'postsScheduled');
    const allowance = () => main.plans.allowance(org, 'postsScheduled');
    const trial = await main.plans.current(org);
    expect(dayjs(trial.row.trialEndsAt).diff(trial.row.startedAt, 'day', true)).toBeCloseTo(14, 2);
    for (let n = 0; n < 15; n++) await claim();
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    const opened = await main.plans.changePlan(org, plan.key, true);
    expect(opened).toMatchObject({ plan: { status: 'trial' }, redirect: 'https://fixture.invalid/checkout' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(await completed()).toEqual(OK);
    expect(await invoice('invalid')).toEqual({ ok: false, retry: false });
    expect(read).not.toHaveBeenCalled();
    expect(await deliver(main.plans, org, id)).toEqual(OK);
    expect(await allowance()).toMatchObject({ used: 15, limit: 15 });
    expect((await main.plans.overview(org, true)).billing).toMatchObject({ canChange: false, canManage: true });
    read.mockResolvedValue(paid as Stripe.Response<Stripe.Subscription>);
    expect(await invoice()).toEqual(OK);
    expect(await status(org)).toBe('active');
    const ticket = await claim();
    expect(await invoice()).toEqual(OK);
    expect(await allowance()).toMatchObject({ used: 1, limit: 1_000_000 });
    expect((await main.plans.current(org)).row.startedAt.getTime()).toBe(anchor * 1000);
    const metric = 'postsScheduled';
    await main.db.oursUsageCounter.update({
      where: { organizationId_period_metric: { organizationId: org, period: ticket.period!, metric } },
      data: { used: plan.limits.postsScheduled - 1 },
    });
    await claim();
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    const next = dayjs.utc(anchor * 1000).add(1, 'month').toDate();
    expect(await main.plans.allowance(org, metric, next)).toMatchObject({ used: 0 });
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'false');
    read.mockResolvedValue({ ...paid, status: 'canceled', ended_at: Math.floor(Date.now() / 1000) } as never);
    expect(await deliver(main.plans, org, id)).toEqual(OK);
    expect(await status(org)).toBe('ended');
    vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'true');
    read.mockResolvedValue(paid as Stripe.Response<Stripe.Subscription>);
    expect(await invoice()).toEqual(OK);
    expect(await status(org)).toBe('ended');
    await expect(claim()).rejects.toMatchObject({ status: 403 });
  });

  // OURS (2026-12-17): the customer list can lag behind both webhooks and
  // other tabs. Use the same billing day to expose counter collisions.
  const returningScheduler = async (finish: (cleanup: () => Promise<void>) => void) => {
    vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'true');
    const org = newOrg();
    await main.db.organization.create({ data: { id: org, name: 'Returning fixture' }, select: { id: true } });
    finish(async () => { await main.db.organization.deleteMany({ where: { id: org } }); });
    const plan = SCHEDULER_PLANS[0];
    const metadata = { organizationId: org, plan: plan.key };
    const first = paidSubscription({ id: 'sub_' + randomUUID(), metadata, billing_cycle_anchor: base / 1000 }, plan, 'usd');
    const next = paidSubscription({ id: 'sub_' + randomUUID(), metadata, billing_cycle_anchor: base / 1000 }, plan, 'usd');
    const client = stripeClient();
    const page = 'cs_' + randomUUID();
    const create = vi.spyOn(client.checkout.sessions, 'create')
      .mockResolvedValue({ id: page, url: 'https://fixture.invalid/return' } as never);
    vi.spyOn(client.prices, 'list').mockResolvedValue({ data: [monthlyPrice(plan, 'usd')] } as never);
    vi.spyOn(client.customers, 'retrieve').mockResolvedValue({
      id: first.customer, livemode: false, metadata: { organizationId: org },
    } as never);
    const list = vi.spyOn(client.subscriptions, 'list').mockResolvedValue({ data: [], has_more: false } as never);
    const current = new Map([[first.id, first], [next.id, next]]);
    vi.spyOn(client.subscriptions, 'retrieve').mockImplementation(async id =>
      current.get(id) as Stripe.Response<Stripe.Subscription>);
    const send = async (sub: Stripe.Subscription, status: Stripe.Subscription.Status) => {
      current.set(sub.id, { ...sub, status });
      expect(await deliver(main.plans, org, sub.id)).toEqual(OK);
    };
    const checkoutEvent = (expired = false) => {
      const payload = JSON.stringify({
        id: 'evt_' + randomUUID(), object: 'event', livemode: false,
        type: expired ? 'checkout.session.expired' : 'checkout.session.completed',
        data: { object: {
          object: 'checkout.session', mode: 'subscription', id: page, metadata, client_reference_id: org,
          ...(expired ? { status: 'expired' } : { status: 'complete', subscription: next.id, payment_status: 'unpaid' }),
        } },
      });
      const header = client.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
      return main.plans.paymentWebhook('stripe', Buffer.from(payload), header);
    };
    const buy = (app = main) => app.plans.changePlan(org, plan.key, true);
    const overview = () => main.plans.overview(org, true);
    const claim = () => main.plans.claim(org, 'postsScheduled');
    const allowance = () => main.plans.allowance(org, 'postsScheduled');
    await send(first, 'active');
    return { org, first, next, send, buy, overview, claim, allowance, create, list, checkoutEvent };
  };

  it('isolates a confirmed four-plan Stripe purchase from the paid-period catalogue', async ({ onTestFinished }) => {
    const { org, first, send, claim, allowance } = await returningScheduler(onTestFinished);
    expect((await main.plans.current(org)).row).toMatchObject({
      standardPeriodRequired: false, standardPaidFrom: null, standardPaidThrough: null,
    });
    await claim();
    vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', undefined);
    expect(await status(org)).toBe('ended');
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', 'test');
    expect(await status(org)).toBe('ended');
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', undefined);
    vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'true');
    expect(await status(org)).toBe('active');
    expect((await allowance()).used).toBe(1);
    await send(first, 'canceled');
    expect(await status(org)).toBe('ended');
  });

  it('requires a permanent scheduler end and rejects a second open page across processes', async ({ onTestFinished }) => {
    const { first, next, send, buy, overview, create, checkoutEvent, list } = await returningScheduler(onTestFinished);
    await send({ ...first, cancel_at_period_end: true }, 'active');
    expect((await overview()).plan.status).toBe('active');
    await expect(buy()).rejects.toMatchObject({ status: 403 });
    for (const state of ['unpaid', 'paused'] as const) {
      await send(first, state);
      expect((await overview()).billing).toMatchObject({ canChange: false, canManage: true });
      await expect(buy()).rejects.toMatchObject({ status: 409 });
    }
    await send(first, 'canceled');
    const available = await overview();
    expect(available.billing.canChange).toBe(true);
    expect(available.plans.map(p => p.key)).toEqual(SCHEDULER_PLANS.map(p => p.key));
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    await expect(buy()).rejects.toMatchObject({ status: 403 });
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    list.mockResolvedValueOnce({ data: [next], has_more: false } as never);
    await expect(buy()).rejects.toMatchObject({ status: 502 });
    expect(create).not.toHaveBeenCalled();
    const results = await Promise.allSettled([buy(), buy(plansOn())]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
    expect(create).toHaveBeenCalledTimes(1);
    expect((await overview()).billing.canChange).toBe(false);
    expect(await checkoutEvent(true)).toEqual(OK);
    expect((await overview()).billing.canChange).toBe(true);
    // A payment arriving after the preflight still wins the row lock.
    list.mockImplementationOnce(() =>
      send(next, 'active').then(() => ({ data: [], has_more: false })) as never);
    await expect(buy()).rejects.toMatchObject({ status: 409 });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('blocks duplicate scheduler purchases through incomplete and recoverable unpaid replacements', async ({ onTestFinished }) => {
    const { first, next, send, buy, overview, create, checkoutEvent, claim } = await returningScheduler(onTestFinished);
    await send(first, 'canceled');
    await buy();
    expect(await checkoutEvent()).toEqual(OK);
    for (const state of ['incomplete', 'unpaid'] as const) {
      await send(next, state);
      expect((await overview()).billing.canChange).toBe(false);
      await expect(buy()).rejects.toMatchObject({ status: 409 });
      await expect(claim()).rejects.toMatchObject({ status: 403 });
    }
    expect(create).toHaveBeenCalledTimes(1);
    await send(next, 'canceled');
    expect((await overview()).billing.canChange).toBe(true);
  });

  it('repurchases a scheduler plan on the same day without sharing counters or reviving old bills', async ({ onTestFinished }) => {
    const { org, first, next, send, buy, overview, create, checkoutEvent, claim, allowance } =
      await returningScheduler(onTestFinished);
    const oldTicket = await claim();
    await send(first, 'canceled');
    expect(await buy()).toMatchObject({ plan: { status: 'ended' }, redirect: 'https://fixture.invalid/return' });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ customer: first.customer, currency: 'usd' }));
    expect(await checkoutEvent()).toEqual(OK);
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    await send(next, 'active');
    expect(await allowance()).toMatchObject({ used: 0, limit: 1_000_000 });
    const ticket = await claim();
    expect(ticket.period).not.toEqual(oldTicket.period);
    await main.plans.giveBack(org, oldTicket);
    await send(first, 'active');
    expect((await main.plans.current(org)).row.externalId).toBe(next.id);
    // An old invoice can also see a stale paid read. Invoices carry no org hint.
    const paid = (sub: Stripe.Subscription) => signed('invoice.paid', {
      object: 'invoice', parent: { type: 'subscription_details', subscription_details: { subscription: sub.id } },
    });
    const oldInvoice = paid(first);
    const newInvoice = paid(next);
    const read = vi.mocked(stripeClient().subscriptions.retrieve);
    for (const [invoice, id] of [[oldInvoice, first.id], [newInvoice, next.id], [newInvoice, next.id]] as const) {
      read.mockClear();
      expect(await invoice()).toEqual(OK);
      expect(read).toHaveBeenCalledWith(id, { expand: ['latest_invoice.payments'] });
      expect((await main.plans.current(org)).row.externalId).toBe(next.id);
      expect(await allowance()).toMatchObject({ used: 1, limit: 1_000_000 });
    }
    await send(first, 'canceled');
    expect((await overview()).plan.status).toBe('active');
    await send(next, 'active');
    expect(await checkoutEvent()).toEqual(OK);
    expect((await main.plans.current(org)).row.externalId).toBe(next.id);
    expect((await overview()).billing).toMatchObject({ canChange: false, canManage: true });
    expect(await allowance()).toMatchObject({ used: 1 });
    const reset = dayjs.utc(base).add(1, 'month').toDate();
    expect(await main.plans.allowance(org, 'postsScheduled', reset)).toMatchObject({ used: 0 });
    await expect(buy()).rejects.toMatchObject({ status: 403 });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('refuses schedule 26 after a £0 Growth upgrade until the £70 proration is paid', async () => {
    const org = newOrg();
    const id = 'sub_' + randomUUID();
    const details = { id, metadata: { organizationId: org } };
    const starter = paidSubscription(details);
    const previous = starter.latest_invoice as Stripe.Invoice;
    const growth = paidSubscription(details, PAID_PLANS[1], 'gbp', previous);
    const client = stripeClient();
    let current = starter;
    vi.spyOn(client.subscriptions, 'retrieve').mockImplementation(async () => current as Stripe.Response<Stripe.Subscription>);
    vi.spyOn(client.invoices, 'retrieve').mockResolvedValue(previous as Stripe.Response<Stripe.Invoice>);
    const update = async (sub: Stripe.Subscription) => {
      current = sub;
      expect(await deliver(main.plans, org, id)).toEqual(OK);
    };
    const claim = () => main.plans.claim(org, 'postsScheduled');
    const allowance = () => main.plans.allowance(org, 'postsScheduled');
    await update(starter);
    for (let n = 0; n < 25; n++) await claim();
    const before = await allowance();
    expect(before).toMatchObject({ used: 25, limit: 25 });
    await expect(claim()).rejects.toMatchObject({ status: 403 });
    const open: Stripe.Invoice = {
      ...(growth.latest_invoice as Stripe.Invoice), status: 'open', amount_paid: 0, amount_remaining: 7000, payments: undefined,
    };
    for (const sub of [
      { ...growth, status: 'past_due' as const, latest_invoice: open },
      { ...growth, latest_invoice: open },
      { ...growth, latest_invoice: previous },
      { ...growth, status: 'trialing' as const },
    ]) {
      await update(sub);
      await expect(claim()).rejects.toMatchObject({ status: 403 });
      expect(await allowance()).toEqual(before);
    }
    // OURS (2026-12-18): an unpaid renewal ends the plan at the start of the
    // unpaid period, whatever Stripe's retries do next. Paying brings it back
    // with the same month's usage.
    await update({ ...starter, status: 'past_due' as const, latest_invoice: {
      ...previous, billing_reason: 'subscription_cycle' as const, status: 'open' as const,
      amount_paid: 0, amount_remaining: 7900, payments: undefined,
    } });
    await expect(claim()).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/Your plan ended on/) });
    expect((await main.plans.current(org)).status).toBe('ended');
    await update(starter);
    expect(await allowance()).toEqual(before);
    await update(growth);
    await update(growth);
    expect(await allowance()).toEqual({ ...before, limit: 50 });
    await claim();
    expect(await allowance()).toEqual({ ...before, limit: 50, used: 26 });
    await update({ ...growth, status: 'canceled', latest_invoice: null });
    await update(growth);
    await expect(claim()).rejects.toMatchObject({ status: 403 });
  });

  it('keeps the plan ended when the first confirmation is saved after the cancellation', async () => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.current(org);
    const other = plansOn();
    const stripe = fakeStripe();
    stripe.set(org, sub);
    const slow = stripe.hold('after');
    const confirmation = deliver(main.plans, org, sub);
    await slow.reached;
    stripe.set(org, sub, { status: 'canceled', ended_at: Math.floor(t(30).getTime() / 1000) });
    expect(await deliver(other.plans, org, sub)).toEqual(OK);
    expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: org }, select: { externalId: true } })).toEqual({
      externalId: null,
    });
    slow.release();
    expect(await confirmation).toEqual(OK);
    expect(stripe.reads).toHaveBeenCalledTimes(3);
    expect(await status(org)).toBe('ended');
    await expect(main.plans.assertActive(org)).rejects.toMatchObject({ status: 403 });
    expect(await records(sub)).toEqual([{ organizationId: org, state: 'ended', terminal: true }]);
  });

  it('keeps the plan ended when an older renewal is saved after the cancellation', async () => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
    const other = plansOn();
    const stripe = fakeStripe();
    stripe.set(org, sub);
    const slow = stripe.hold('after');
    const renewal = deliver(main.plans, org, sub);
    await slow.reached;
    stripe.set(org, sub, { status: 'unpaid' });
    expect(await deliver(other.plans, org, sub)).toEqual(OK);
    expect(await status(org)).toBe('ended');
    slow.release();
    expect(await renewal).toEqual(OK);
    expect(await status(org)).toBe('ended');
  });

  // A starts first but Stripe answers it last, after it was paid
  it('applies a recovery that Stripe reported last, though its read started first, in another process', async () => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
    const other = plansOn();
    const stripe = fakeStripe();
    stripe.set(org, sub, { status: 'unpaid' });
    const late = stripe.hold('before');
    const a = deliver(main.plans, org, sub);
    await late.reached;
    expect(await deliver(other.plans, org, sub)).toEqual(OK);
    expect(await status(org)).toBe('ended');
    stripe.set(org, sub);
    late.release();
    expect(await a).toEqual(OK);
    expect(await status(org)).toBe('active');
  });

  it('refuses a decision read before another process saved one, and syncs the sighting revision', async () => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
    const from = await revision(org);
    const other = plansOn();
    await other.plans.applyBillingUpdate('stripe', ended(org, sub, t(10), false), t(10));
    // read before that end, with a later clock: refused, and keeping the
    // live sighting advances billingRevision in sync with liveRevision so an
    // unpaid read from before the sighting must retry
    expect(await main.plans.applyBillingUpdate('stripe', live(org, sub), t(60), from)).toEqual({ result: 'stale' });
    expect(await status(org)).toBe('ended');
    expect(await revision(org)).toBe(from + 2);
    expect(await main.plans.applyBillingUpdate('stripe', ended(org, sub, t(15), false), t(15), from + 1)).toEqual({
      result: 'stale',
    });
    // read after the sighting: applied
    expect(await main.plans.applyBillingUpdate('stripe', live(org, sub), t(5), from + 2)).toMatchObject({ result: 'started' });
    expect(await status(org)).toBe('active');
  });

  it('makes a decision wait while another for the same organisation holds the plan row', async () => {
    for (const endHolds of [false, true]) {
      const org = newOrg();
      const sub = `sub_${randomUUID()}`;
      await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
      const holding = gate();
      const release = gate();
      pauses.afterLock.push(async () => {
        holding.open();
        await release.opened;
      });
      const renewal = () => main.plans.applyBillingUpdate('stripe', live(org, sub), t(60));
      const end = () => main.plans.applyBillingUpdate('stripe', ended(org, sub, t(120), true), t(120));
      const first = endHolds ? end() : renewal();
      await holding.opened;
      let finished = false;
      const second = (endHolds ? renewal() : end()).then(() => (finished = true));
      await new Promise((r) => setTimeout(r, 300));
      // still waiting on the lock
      expect(finished).toBe(false);
      release.open();
      await Promise.all([first, second]);
      expect(await status(org)).toBe('ended');
    }
  });

  it('rolls back the revision and the record when the final entitlement change fails, and retry succeeds', async () => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
    const before = await revision(org);
    let inTx: { billingRevision: number; state: string; terminal: boolean } | undefined;
    pauses.beforePlanWrite.push(async (tx) => {
      const plan = await tx.oursPlanSubscription.findUniqueOrThrow({
        where: { organizationId: org },
        select: { billingRevision: true },
      });
      const record = await tx.oursBillingSubscription.findFirstOrThrow({
        where: { organizationId: org, externalId: sub },
        select: { state: true, terminal: true },
      });
      inTx = { billingRevision: plan.billingRevision, state: record.state, terminal: record.terminal };
      throw new Error('connection lost');
    });
    await expect(main.plans.applyBillingUpdate('stripe', ended(org, sub, t(10), true), t(10))).rejects.toThrow('connection lost');
    expect(inTx).toEqual({ billingRevision: before + 1, state: 'ended', terminal: true });
    expect(await revision(org)).toBe(before);
    expect(await records(sub)).toEqual([{ organizationId: org, state: 'live', terminal: false }]);
    expect(await status(org)).toBe('active');
    expect(await main.plans.applyBillingUpdate('stripe', ended(org, sub, t(10), true), t(10))).toEqual({ result: 'ended' });
    expect(await revision(org)).toBe(before + 1);
    expect(await records(sub)).toEqual([{ organizationId: org, state: 'ended', terminal: true }]);
    expect(await status(org)).toBe('ended');
  });

  it('ends as Stripe says last after twenty deliveries at once from three processes', async () => {
    for (const cancelLast of [false, true]) {
      const org = newOrg();
      const sub = `sub_${randomUUID()}`;
      await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
      const processes = [main, plansOn(), plansOn()];
      const stripe = fakeStripe();
      // every third change unpaid; the last one active, or cancelled
      const pending = [];
      for (let n = 0; n < 20; n++) {
        const last = n === 19;
        stripe.set(
          org,
          sub,
          last && cancelLast
            ? { status: 'canceled', ended_at: Math.floor(t(20).getTime() / 1000) }
            : n % 3 === 2 && !last
              ? { status: 'unpaid' }
              : {}
        );
        const slow = stripe.hold('after');
        pending.push({ slow, done: deliver(processes[n % 3].plans, org, sub) });
        await slow.reached;
      }
      // the answers all come back at once, in a jumbled order
      for (const n of [7, 2, 15, 0, 11, 19, 4, 9, 13, 1, 17, 6, 3, 18, 10, 5, 14, 8, 16, 12]) {
        pending[n].slow.release();
      }
      const results = await Promise.all(pending.map((p) => p.done));
      // Stripe sends again any it was asked to
      for (const result of results.filter((r) => r.retry)) {
        expect(result).toEqual({ ok: false, retry: true });
        expect(await deliver(main.plans, org, sub)).toEqual(OK);
      }
      expect(stripe.reads.mock.calls.length).toBeLessThanOrEqual(20 * WEBHOOK_READS + results.length);
      expect(await status(org)).toBe(cancelLast ? 'ended' : 'active');
      expect(await records(sub)).toHaveLength(1);
      stripe.reads.mockRestore();
    }
  });

  it('gives a subscription named by two organisations at once to one of them only', async () => {
    const [a, b] = [newOrg(), newOrg()];
    const sub = `sub_${randomUUID()}`;
    await Promise.all([main.plans.current(a), main.plans.current(b)]);
    await Promise.all([
      main.plans.applyBillingUpdate('stripe', live(a, sub), t(0)),
      main.plans.applyBillingUpdate('stripe', live(b, sub), t(0)),
    ]);
    const owners = await records(sub);
    expect(owners).toHaveLength(1);
    const owner = owners[0].organizationId;
    const other = owner === a ? b : a;
    expect(await status(owner)).toBe('active');
    expect(await status(other)).toBe('trial');
    // the other organisation can't end it either
    await main.plans.applyBillingUpdate('stripe', ended(other, sub, t(30), true), t(30));
    expect(await status(owner)).toBe('active');
  });

  it('keeps an end after a restart, and lets an unpaid subscription come back when paid', async () => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
    const beforeEnd = await revision(org);
    await main.plans.applyBillingUpdate('stripe', ended(org, sub, t(10), false), t(10));
    expect(await status(org)).toBe('ended');
    const restarted = plansOn();
    expect(await restarted.plans.applyBillingUpdate('stripe', live(org, sub), t(5), beforeEnd)).toEqual({ result: 'stale' });
    expect(await status(org)).toBe('ended');
    await restarted.plans.applyBillingUpdate('stripe', live(org, sub), t(20), await revision(org));
    expect(await status(org)).toBe('active');
    await restarted.plans.applyBillingUpdate('stripe', ended(org, sub, t(30), true), t(30));
    expect(await plansOn().plans.applyBillingUpdate('stripe', live(org, sub), t(40))).toEqual({ result: 'ended-before' });
    expect(await status(org)).toBe('ended');
  });

  it('never gives an ended plan back to an older subscription read before its replacement', async () => {
    const org = newOrg();
    const [subA, subB] = [`sub_${randomUUID()}`, `sub_${randomUUID()}`];
    await main.plans.applyBillingUpdate('stripe', live(org, subA), t(0));
    const readA = await revision(org);
    const other = plansOn();
    await other.plans.applyBillingUpdate('stripe', live(org, subB, 'growth'), t(10));
    await other.plans.applyBillingUpdate('stripe', ended(org, subB, t(20), true), t(20));
    expect(await main.plans.applyBillingUpdate('stripe', live(org, subA), t(20), readA)).toEqual({ result: 'stale' });
    expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: org }, select: { plan: true, externalId: true } })).toEqual({
      plan: 'trial',
      externalId: subB,
    });
    expect(await status(org)).toBe('ended');
  });

  // A delivery's read of the paid subscription is saved late, after another
  // process saved it unpaid (or paused) at 23:50 UK time; the same delivery
  // reads it again, still ended, and it is cancelled after midnight. The plan
  // keeps the first end. The clock is faked so unpaid reads are dated exactly.
  it('keeps the first end when a live read saved late is read again, then cancelled the next day', async () => {
    const firstEnd = new Date('2030-05-21T22:50:00Z');
    const later = new Date('2030-05-21T23:10:00Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (const why of ['unpaid', 'paused'] as const) {
        const org = newOrg();
        const sub = `sub_${randomUUID()}`;
        vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
        await main.plans.applyBillingUpdate('stripe', live(org, sub), new Date());
        const other = plansOn();
        const stripe = fakeStripe();
        stripe.set(org, sub);
        const slow = stripe.hold('after');
        const late = deliver(main.plans, org, sub);
        await slow.reached;
        vi.setSystemTime(firstEnd);
        stripe.set(org, sub, why === 'unpaid' ? { status: 'unpaid' } : { status: 'paused', trial_end: inSeconds(firstEnd) });
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
        slow.release();
        expect(await late).toEqual(OK);
        expect(await trialEndsAt(org)).toEqual(firstEnd);
        vi.setSystemTime(later);
        stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(later) });
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
        expect(await trialEndsAt(org)).toEqual(firstEnd);
        expect(await status(org)).toBe('ended');
        stripe.reads.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  // Checkout completes during the free trial, and the event names no
  // organisation (or another one), so its first read of the live
  // subscription only says whose it is; the owner cancels while it is out.
  // The free trial ends, whether or not another process saved the
  // cancellation in between, and the organisation the event named gets
  // nothing.
  it('ends a free trial when a checkout is cancelled while a delivery not naming its organisation reads it', async () => {
    for (const naming of ['none', 'another'] as const) {
      for (const savedBetween of [true, false]) {
        const org = newOrg();
        const named = newOrg();
        const sub = `sub_${randomUUID()}`;
        await main.plans.current(org);
        const other = plansOn();
        const stripe = fakeStripe();
        stripe.set(org, sub);
        const slow = stripe.hold('after');
        const confirmation = deliverCheckout(main.plans, sub, naming === 'another' ? named : undefined);
        await slow.reached;
        stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(t(30)) });
        if (savedBetween) {
          expect(await deliver(other.plans, org, sub)).toEqual(OK);
          expect(await status(org)).toBe('trial');
        }
        slow.release();
        expect(await confirmation).toEqual(OK);
        expect(await status(org)).toBe('ended');
        await expect(main.plans.assertActive(org)).rejects.toMatchObject({ status: 403 });
        expect(await trialEndsAt(org)).toEqual(t(30));
        expect(await records(sub)).toEqual([{ organizationId: org, state: 'ended', terminal: true }]);
        expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: named }, select: { id: true } })).toBeNull();
        stripe.reads.mockRestore();
      }
    }
  });

  // A plan that ended with its subscription before billing records were
  // kept (12/12/2026) has no record yet: it keeps that end through repeats,
  // and only a payment starts a new one.
  it('keeps the end of a plan that ended before billing records were kept, until it is paid for again', async () => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.current(org);
    await main.db.oursPlanSubscription.update({
      where: { organizationId: org },
      data: { plan: 'trial', paymentProvider: 'stripe', externalId: sub, trialEndsAt: t(0) },
      select: { id: true },
    });
    const stripe = fakeStripe();
    stripe.set(org, sub, { status: 'unpaid' });
    expect(await deliver(main.plans, org, sub)).toEqual(OK);
    expect(await deliver(plansOn().plans, org, sub)).toEqual(OK);
    expect(await trialEndsAt(org)).toEqual(t(0));
    expect(await status(org)).toBe('ended');
    stripe.set(org, sub);
    expect(await deliver(main.plans, org, sub)).toEqual(OK);
    expect(await status(org)).toBe('active');
    stripe.set(org, sub, { status: 'paused', trial_end: inSeconds(t(40)) });
    expect(await deliver(main.plans, org, sub)).toEqual(OK);
    expect(await trialEndsAt(org)).toEqual(t(40));
    expect(await status(org)).toBe('ended');
  });

  // Checkout completes during the free trial and a delivery reads the new
  // subscription live, but can't apply it (the event names no organisation,
  // or another one, or another process saves an abandoned checkout's end
  // while it reads). The owner cancels, and another process saves the
  // cancellation while each later read is out, so the delivery asks Stripe to
  // send it again, and then only the end can be read. The live read was kept
  // once, so the free trial ends; no plan is given, and the organisation the
  // event named gets nothing.
  it.each(['none', 'another', 'abandoned'] as const)(
    'ends the free trial when a checkout delivery keeps meeting the cancellation in another process (naming: %s)',
    async (naming) => {
      const org = newOrg();
      const named = newOrg();
      const sub = `sub_${randomUUID()}`;
      await main.plans.current(org);
      const before = await trialEndsAt(org);
      const other = plansOn();
      const stripe = fakeStripe();
      stripe.set(org, sub);
      const names = naming === 'none' ? undefined : naming === 'another' ? named : org;
      const first = stripe.hold('after');
      const confirmation = deliverCheckout(main.plans, sub, names);
      await first.reached;
      if (naming === 'abandoned') {
        const abandoned = `sub_${randomUUID()}`;
        stripe.set(org, abandoned, { status: 'incomplete_expired', ended_at: inSeconds(t(0)) });
        expect(await deliver(other.plans, org, abandoned)).toEqual(OK);
        expect(await status(org)).toBe('trial');
      }
      stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(t(30)) });
      let slow = stripe.hold('after');
      first.release();
      for (let read = 1; read < WEBHOOK_READS; read++) {
        await slow.reached;
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
        const out = slow;
        if (read + 1 < WEBHOOK_READS) {
          slow = stripe.hold('after');
        }
        out.release();
      }
      expect(await confirmation).toEqual({ ok: false, retry: true });
      expect(await deliverCheckout(plansOn().plans, sub, names)).toEqual(OK);
      expect(await status(org)).toBe('ended');
      await expect(main.plans.assertActive(org)).rejects.toMatchObject({ status: 403 });
      expect(await trialEndsAt(org)).toEqual(t(30));
      expect(before).not.toEqual(t(30));
      expect(await records(sub)).toEqual([{ organizationId: org, state: 'ended', terminal: true }]);
      expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: named }, select: { id: true } })).toBeNull();
    }
  );

  // The read after the live one fails. What the live one saw is kept before
  // Stripe is read again: a cancellation saved meanwhile ends the free trial
  // at once; otherwise the plan is as it was, the subscription is on record
  // as live, and the delivery Stripe sends again starts the plan.
  it.each([true, false])('keeps a live read it couldn’t place when the next read fails (cancelled meanwhile: %s)', async (cancelled) => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.current(org);
    const before = await main.db.oursPlanSubscription.findUnique({
      where: { organizationId: org },
      select: { plan: true, paymentProvider: true, externalId: true, trialEndsAt: true, billingRevision: true },
    });
    const other = plansOn();
    const stripe = fakeStripe();
    stripe.set(org, sub);
    const slow = stripe.hold('after');
    const confirmation = deliverCheckout(main.plans, sub);
    await slow.reached;
    if (cancelled) {
      stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(t(30)) });
      expect(await deliver(other.plans, org, sub)).toEqual(OK);
      expect(await status(org)).toBe('trial');
    }
    stripe.reads.mockImplementationOnce(() => Promise.reject(new Error('Stripe unavailable')));
    slow.release();
    expect(await confirmation).toEqual({ ok: false, retry: true });
    if (cancelled) {
      expect(await status(org)).toBe('ended');
      expect(await trialEndsAt(org)).toEqual(t(30));
    } else {
      // keeping the new live sighting advances billingRevision in sync with
      // liveRevision, while the plan fields themselves stay untouched (no access granted)
      expect(
        await main.db.oursPlanSubscription.findUnique({
          where: { organizationId: org },
          select: { plan: true, paymentProvider: true, externalId: true, trialEndsAt: true, billingRevision: true },
        })
      ).toEqual({ ...before, billingRevision: before!.billingRevision + 1 });
      expect(await status(org)).toBe('trial');
      expect(await records(sub)).toEqual([{ organizationId: org, state: 'live', terminal: false }]);
    }
    expect(await deliverCheckout(other.plans, sub)).toEqual(OK);
    expect(await status(org)).toBe(cancelled ? 'ended' : 'active');
    expect(await records(sub)).toEqual([
      { organizationId: org, state: cancelled ? 'ended' : 'live', terminal: cancelled },
    ]);
  });

  // One delivery reads the paid subscription, and its answer is saved after
  // another process saved it unpaid (or paused) at 23:50 on 21/05 in London
  // (summer time). Its live sighting advances billingRevision in sync with
  // liveRevision, so its next read and a cancellation after midnight both
  // know they came after the sighting and keep the first day even when they
  // overlap without an extra repeat in between.
  it.each([
    ['unpaid', true, false],
    ['paused', true, false],
    ['unpaid', true, true],
    ['paused', true, true],
    ['unpaid', false, false],
    ['paused', false, false],
    ['unpaid', false, true],
    ['paused', false, true],
  ] as const)(
    'keeps the first day when one live read saved late meets %s before midnight (saved again: %s, cancellation saved between: %s)',
    async (why, repeated, cancelledBetween) => {
      const firstEnd = new Date('2030-05-21T22:50:00Z');
      const again = new Date('2030-05-21T22:55:00Z');
      const cancelledAt = new Date('2030-05-21T23:10:00Z');
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const org = newOrg();
        const sub = `sub_${randomUUID()}`;
        vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
        await main.plans.applyBillingUpdate('stripe', live(org, sub), new Date());
        const other = plansOn();
        const stripe = fakeStripe();
        stripe.set(org, sub);
        const first = stripe.hold('after');
        const late = deliver(main.plans, org, sub);
        await first.reached;
        vi.setSystemTime(firstEnd);
        stripe.set(org, sub, why === 'unpaid' ? { status: 'unpaid' } : { status: 'paused', trial_end: inSeconds(firstEnd) });
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
        vi.setSystemTime(again);
        // let Read #1's stale save run, then pause Read #2 before it saves so
        // an unpaid read already holds its pre-midnight date when the clock moves
        pauses.beforeLock.push(async () => undefined);
        const second = pauseSave();
        first.release();
        try {
          await second.reached;
          const subRow = await main.db.oursBillingSubscription.findFirstOrThrow({
            where: { organizationId: org, externalId: sub },
            select: { liveRevision: true },
          });
          expect(subRow.liveRevision).toBeLessThanOrEqual(await revision(org));
          if (repeated) {
            expect(await deliver(other.plans, org, sub)).toEqual(OK);
          }
          vi.setSystemTime(cancelledAt);
          stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(cancelledAt) });
          if (cancelledBetween) {
            expect(await deliver(other.plans, org, sub)).toEqual(OK);
          }
        } finally {
          second.release();
        }
        expect(await late).toEqual(OK);
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
        const endsOn = why === 'unpaid' ? again : firstEnd;
        expect(await trialEndsAt(org)).toEqual(endsOn);
        expect(formatDay(endsOn, 'Europe/London')).toBe(formatDay(firstEnd, 'Europe/London'));
        expect(formatDay(cancelledAt, 'Europe/London')).not.toBe(formatDay(firstEnd, 'Europe/London'));
        expect(await status(org)).toBe('ended');
        expect(await records(sub)).toEqual([{ organizationId: org, state: 'ended', terminal: true }]);
      } finally {
        vi.useRealTimers();
      }
    }
  );

  // An in-flight unpaid read was read before a live recovery sighting was
  // saved in another process (discovery without organisation metadata, or a
  // fully identified read started before unpaid). Even when the recovery's
  // follow-up read fails (500), syncing billingRevision with the sighting
  // forces the unpaid read to retry and restore access before redelivery.
  it.each([
    ['missing metadata', false],
    ['missing metadata', true],
    ['fully identified', false],
    ['fully identified', true],
  ] as const)(
    'forces an in-flight unpaid read to retry after a live recovery sighting across processes (%s, interrupted: %s)',
    async (mode, interrupted) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const org = newOrg();
        const sub = `sub_${randomUUID()}`;
        const other = plansOn();
        const stripe = fakeStripe();
        vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
        stripe.set(org, sub);
        expect(await deliver(main.plans, org, sub)).toEqual(OK);

        let preRecovery: ReturnType<typeof stripe.hold> | undefined;
        let recovery: Promise<{ ok: boolean; retry: boolean }> | undefined;
        if (mode === 'fully identified') {
          preRecovery = stripe.hold('before');
          recovery = deliver(other.plans, org, sub);
          await preRecovery.reached;
        }

        vi.setSystemTime(new Date('2030-05-21T22:50:00Z'));
        stripe.set(org, sub, { status: 'unpaid' });
        expect(await deliver(main.plans, org, sub)).toEqual(OK);
        expect(await status(org)).toBe('ended');

        vi.setSystemTime(new Date('2030-05-21T22:52:00Z'));
        const holdUnpaid = pauseSave();
        const inFlightUnpaid = deliver(main.plans, org, sub);
        let recoveryResult: { ok: boolean; retry: boolean } | undefined;
        try {
          await holdUnpaid.reached;
          vi.setSystemTime(new Date('2030-05-21T22:55:00Z'));
          stripe.set(org, sub, { status: 'active' });
          if (mode === 'missing metadata') {
            if (interrupted) {
              const ordinary = stripe.reads.getMockImplementation()!;
              stripe.reads
                .mockImplementationOnce(ordinary)
                .mockImplementationOnce(() => Promise.reject(new Error('Stripe unavailable')));
            }
            recoveryResult = await deliverCheckout(other.plans, sub);
          } else {
            if (interrupted) {
              stripe.reads.mockImplementationOnce(() => Promise.reject(new Error('Stripe unavailable')));
            }
            preRecovery!.release();
            recoveryResult = await recovery!;
          }
          expect(recoveryResult).toEqual(interrupted ? { ok: false, retry: true } : OK);
          const subRow = await main.db.oursBillingSubscription.findFirstOrThrow({
            where: { organizationId: org, externalId: sub },
            select: { liveRevision: true },
          });
          expect(subRow.liveRevision).toBeLessThanOrEqual(await revision(org));
          if (interrupted) {
            expect(await status(org)).toBe('ended');
          }
        } finally {
          preRecovery?.release();
          holdUnpaid.release();
        }

        expect(await inFlightUnpaid).toEqual(OK);
        expect(await status(org)).toBe('active');
        await expect(other.plans.assertActive(org)).resolves.toBeUndefined();
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
        expect(await status(org)).toBe('active');
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('does not advance billingRevision on another organisation’s subscription and rolls back a failed sighting', async () => {
    const [orgA, orgB] = [newOrg(), newOrg()];
    const [subOwned, subFresh] = [`sub_${randomUUID()}`, `sub_${randomUUID()}`];
    await main.plans.current(orgA);
    await main.plans.applyBillingUpdate('stripe', live(orgB, subOwned), t(0));

    const stripe = fakeStripe();
    stripe.set(orgA, subOwned);
    const ordinary = stripe.reads.getMockImplementation()!;
    stripe.reads
      .mockImplementationOnce(ordinary)
      .mockImplementationOnce(() => Promise.reject(new Error('Stripe unavailable')));
    expect(await deliverCheckout(main.plans, subOwned)).toEqual({ ok: false, retry: true });
    expect(await revision(orgA)).toBe(0);
    expect(await records(subOwned)).toEqual([{ organizationId: orgB, state: 'live', terminal: false }]);

    // failure when syncing billingRevision rolls back the new sighting record too
    stripe.set(orgA, subFresh);
    pauses.afterLock.push(async () => {
      throw new Error('connection lost');
    });
    expect(await deliverCheckout(main.plans, subFresh)).toEqual({ ok: false, retry: true });
    expect(await revision(orgA)).toBe(0);
    expect(await records(subFresh)).toEqual([]);
  });

  // Short three-second window across London midnight: an old active read
  // started before both the non-terminal end and terminal cancellation keeps
  // the earlier end, while a recovery started after the first end committed
  // still starts a new end on the cancellation date.
  it.each(['unpaid', 'paused'] as const)(
    'keeps the earlier end when an old live read returns after both %s and terminal cancellation',
    async (kind) => {
      const hold = new Date('2030-05-21T22:59:59Z');
      const after = new Date('2030-05-21T23:00:01Z');
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const org = newOrg();
        const sub = `sub_${randomUUID()}`;
        const other = plansOn();
        const stripe = fakeStripe();
        vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
        stripe.set(org, sub);
        expect(await deliver(main.plans, org, sub)).toEqual(OK);

        vi.setSystemTime(new Date('2030-05-21T22:59:58Z'));
        const slow = stripe.hold('after');
        const delayed = deliver(main.plans, org, sub);
        let beforeMessage = '';
        try {
          await slow.reached;
          vi.setSystemTime(hold);
          stripe.set(org, sub, kind === 'unpaid' ? { status: 'unpaid' } : { status: 'paused', trial_end: inSeconds(hold) });
          expect(await deliver(other.plans, org, sub)).toEqual(OK);
          vi.setSystemTime(after);
          stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(after) });
          expect(await deliver(other.plans, org, sub)).toEqual(OK);
          expect(await trialEndsAt(org)).toEqual(hold);
          beforeMessage = await other.plans.assertActive(org).then(
            () => 'active',
            (e: Error) => e.message
          );
        } finally {
          slow.release();
        }

        expect(await delayed).toEqual(OK);
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
        expect(await status(org)).toBe('ended');
        expect(await trialEndsAt(org)).toEqual(hold);
        expect(formatDay(hold, 'Europe/London')).not.toBe(formatDay(after, 'Europe/London'));
        await expect(main.plans.assertActive(org)).rejects.toMatchObject({ status: 403, message: beforeMessage });
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('still starts a new end on cancellation when a late live read started after the first end committed', async () => {
    const hold = new Date('2030-05-21T22:59:59Z');
    const after = new Date('2030-05-21T23:00:01Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const org = newOrg();
      const sub = `sub_${randomUUID()}`;
      const other = plansOn();
      const stripe = fakeStripe();
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      stripe.set(org, sub);
      expect(await deliver(main.plans, org, sub)).toEqual(OK);

      vi.setSystemTime(hold);
      stripe.set(org, sub, { status: 'unpaid' });
      expect(await deliver(other.plans, org, sub)).toEqual(OK);
      expect(await trialEndsAt(org)).toEqual(hold);

      vi.setSystemTime(new Date('2030-05-21T23:00:00Z'));
      stripe.set(org, sub, { status: 'active' });
      const holdRecovery = pauseSave();
      const paid = deliver(main.plans, org, sub);
      try {
        await holdRecovery.reached;
        vi.setSystemTime(after);
        stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(after) });
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
      } finally {
        holdRecovery.release();
      }

      expect(await paid).toEqual(OK);
      expect(await status(org)).toBe('ended');
      expect(await trialEndsAt(org)).toEqual(after);
    } finally {
      vi.useRealTimers();
    }
  });

  // A second renewal refreshed the live subscription so liveRevision matches
  // billingRevision. An unpaid read started after that renewal pauses while a
  // stale recovery read returns active and its mandatory second read fails:
  // advancing billingRevision and liveRevision together forces the unpaid read
  // to retry and keep the paying customer active across processes.
  it.each([false, true])(
    'forces an in-flight unpaid read to retry after a live renewal and a stale recovery read across processes (interrupted: %s)',
    async (interrupted) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const org = newOrg();
        const sub = `sub_${randomUUID()}`;
        const other = plansOn();
        const stripe = fakeStripe();
        vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
        stripe.set(org, sub);
        expect(await deliver(main.plans, org, sub)).toEqual(OK);

        const preRecovery = stripe.hold('before');
        const recovery = deliver(other.plans, org, sub);
        await preRecovery.reached;

        vi.setSystemTime(new Date('2030-05-21T10:00:01Z'));
        stripe.set(org, sub);
        expect(await deliver(main.plans, org, sub)).toEqual(OK);
        expect(await revision(org)).toBe(2);
        const beforeRow = await main.db.oursBillingSubscription.findFirstOrThrow({
          where: { organizationId: org, externalId: sub },
          select: { liveRevision: true, state: true },
        });
        expect(beforeRow).toEqual({ liveRevision: 2, state: 'live' });

        vi.setSystemTime(new Date('2030-05-21T10:00:02Z'));
        stripe.set(org, sub, { status: 'unpaid' });
        const holdUnpaid = pauseSave();
        const inFlightUnpaid = deliver(main.plans, org, sub);
        let recoveryResult: { ok: boolean; retry: boolean } | undefined;
        try {
          await holdUnpaid.reached;
          vi.setSystemTime(new Date('2030-05-21T10:00:03Z'));
          stripe.set(org, sub, { status: 'active' });
          if (interrupted) {
            stripe.reads.mockImplementationOnce(() => Promise.reject(new Error('simulated interruption')));
          }
          preRecovery.release();
          recoveryResult = await recovery;
          expect(recoveryResult).toEqual(interrupted ? { ok: false, retry: true } : OK);
          const afterRev = await revision(org);
          const afterRow = await main.db.oursBillingSubscription.findFirstOrThrow({
            where: { organizationId: org, externalId: sub },
            select: { liveRevision: true, state: true },
          });
          expect(afterRev).toBe(interrupted ? 3 : 4);
          expect(afterRow).toEqual({ liveRevision: interrupted ? 3 : 4, state: 'live' });
        } finally {
          preRecovery.release();
          holdUnpaid.release();
        }

        expect(await inFlightUnpaid).toEqual(OK);
        expect(await status(org)).toBe('active');
        await expect(other.plans.assertActive(org)).resolves.toBeUndefined();
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
        expect(await status(org)).toBe('active');
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('avoids a storm across three concurrent live webhooks and two concurrent recoveries on PostgreSQL', async () => {
    // 3 concurrent live webhooks across 3 pools, with Read #2 released together
    {
      const org = newOrg();
      const sub = `sub_${randomUUID()}`;
      await main.plans.current(org);
      const [two, three] = [plansOn(), plansOn()];
      const stripe = fakeStripe();
      stripe.set(org, sub);
      const [h1, h2, h3] = [stripe.hold('after'), stripe.hold('after'), stripe.hold('after')];
      const a = deliverCheckout(main.plans, sub, org);
      let b2: ReturnType<typeof stripe.hold> | undefined;
      let c2: ReturnType<typeof stripe.hold> | undefined;
      let b: Promise<{ ok: boolean; retry: boolean }> | undefined;
      let c: Promise<{ ok: boolean; retry: boolean }> | undefined;
      try {
        await h1.reached;
        b = deliver(two.plans, org, sub);
        await h2.reached;
        c = deliver(three.plans, org, sub);
        await h3.reached;

        h1.release();
        expect(await a).toEqual(OK);
        expect(await revision(org)).toBe(1);

        b2 = stripe.hold('after');
        c2 = stripe.hold('after');
        h2.release();
        await b2.reached;
        h3.release();
        await c2.reached;
        expect(await revision(org)).toBe(3);
        const subRow = await main.db.oursBillingSubscription.findFirstOrThrow({
          where: { organizationId: org, externalId: sub },
          select: { liveRevision: true },
        });
        expect(subRow.liveRevision).toBe(3);

        b2.release();
        c2.release();
        expect(await Promise.all([b, c])).toEqual([OK, OK]);
        expect(stripe.reads).toHaveBeenCalledTimes(5);
        expect(await status(org)).toBe('active');
      } finally {
        h1.release();
        h2.release();
        h3.release();
        b2?.release();
        c2?.release();
        stripe.reads.mockRestore();
      }
    }

    // 2 concurrent stale live recoveries after unpaid across 3 pools
    {
      const org = newOrg();
      const sub = `sub_${randomUUID()}`;
      await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
      const [two, three] = [plansOn(), plansOn()];
      const stripe = fakeStripe();
      stripe.set(org, sub);
      const hB = stripe.hold('before');
      const hC = stripe.hold('before');
      let b2: ReturnType<typeof stripe.hold> | undefined;
      let c2: ReturnType<typeof stripe.hold> | undefined;
      const b = deliver(two.plans, org, sub);
      let c: Promise<{ ok: boolean; retry: boolean }> | undefined;
      try {
        await hB.reached;
        c = deliver(three.plans, org, sub);
        await hC.reached;

        stripe.set(org, sub, { status: 'unpaid' });
        expect(await deliver(main.plans, org, sub)).toEqual(OK);
        expect(await status(org)).toBe('ended');

        stripe.set(org, sub);
        b2 = stripe.hold('after');
        hB.release();
        await b2.reached;
        c2 = stripe.hold('after');
        hC.release();
        await c2.reached;
        expect(await revision(org)).toBe(3);

        b2.release();
        c2.release();
        expect(await Promise.all([b, c])).toEqual([OK, OK]);
        expect(stripe.reads).toHaveBeenCalledTimes(5);
        expect(await status(org)).toBe('active');
      } finally {
        hB.release();
        hC.release();
        b2?.release();
        c2?.release();
        stripe.reads.mockRestore();
      }
    }
  });

  // Subscription A is briefly paused or unpaid before London midnight while
  // unrelated subscription B expires between A's first read and its save,
  // then A is cancelled after midnight: tentative end evidence kept on A's
  // still-live record preserves 21/05/2030 without revoking access early.
  it.each([
    ['paused', false],
    ['paused', true],
    ['unpaid', false],
    ['unpaid', true],
  ] as const)(
    'keeps the earlier end across London midnight when another subscription expires before a %s read saves (otherFirst: %s)',
    async (why, otherFirst) => {
      const pausedAt = new Date('2030-05-21T22:50:00Z');
      const beforeMidnight = new Date('2030-05-21T22:59:59Z');
      const afterMidnight = new Date('2030-05-21T23:00:01Z');
      const expectedEnd = why === 'paused' ? pausedAt : beforeMidnight;
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const org = newOrg();
        const subA = `sub_${randomUUID()}`;
        const subB = `sub_${randomUUID()}`;
        const other = plansOn();
        const stripe = fakeStripe();
        vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
        stripe.set(org, subA);
        expect(await deliver(main.plans, org, subA)).toEqual(OK);
        const revBefore = await revision(org);

        vi.setSystemTime(beforeMidnight);
        stripe.set(
          org,
          subA,
          why === 'paused' ? { status: 'paused', trial_end: inSeconds(pausedAt) } : { status: 'unpaid' }
        );
        stripe.set(org, subB, { status: 'incomplete_expired', ended_at: inSeconds(beforeMidnight) });

        if (otherFirst) {
          const holdA = pauseSave();
          const subADelivery = deliver(main.plans, org, subA);
          let secondRead: ReturnType<typeof stripe.hold> | undefined;
          try {
            await holdA.reached;
            expect(await deliver(other.plans, org, subB)).toEqual(OK);
            expect(await revision(org)).toBeGreaterThan(revBefore);
            secondRead = stripe.hold('before');
            holdA.release();
            await secondRead.reached;
            expect(await trialEndsAt(org)).toBeNull();
            expect(await status(org)).toBe('active');
            expect(
              await main.db.oursBillingSubscription.findFirstOrThrow({
                where: { organizationId: org, externalId: subA },
                select: { state: true, terminal: true, endedAt: true },
              })
            ).toEqual({ state: 'live', terminal: false, endedAt: expectedEnd });
            vi.setSystemTime(afterMidnight);
            stripe.set(org, subA, { status: 'canceled', ended_at: inSeconds(afterMidnight) });
          } finally {
            holdA.release();
            secondRead?.release();
          }
          expect(await subADelivery).toEqual(OK);
        } else {
          expect(await deliver(main.plans, org, subA)).toEqual(OK);
          expect(await deliver(other.plans, org, subB)).toEqual(OK);
          expect(await revision(org)).toBeGreaterThan(revBefore);
          expect(await trialEndsAt(org)).toEqual(expectedEnd);
          vi.setSystemTime(afterMidnight);
          stripe.set(org, subA, { status: 'canceled', ended_at: inSeconds(afterMidnight) });
        }

        expect(await deliver(other.plans, org, subA)).toEqual(OK);
        expect(await status(org)).toBe('ended');
        await expect(other.plans.assertActive(org)).rejects.toMatchObject({ status: 403 });
        expect(await records(subA)).toEqual([{ organizationId: org, state: 'ended', terminal: true }]);
        expect(await trialEndsAt(org)).toEqual(expectedEnd);
        expect(formatDay(expectedEnd, 'Europe/London')).toBe('21/05/2030');
        expect(formatDay(afterMidnight, 'Europe/London')).toBe('22/05/2030');
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('clears tentative end evidence on real recovery and never lets a stale cancellation harm access on PostgreSQL', async () => {
    const beforeMidnight = new Date('2030-05-21T22:59:59Z');
    const recoveredAt = new Date('2030-05-21T23:00:01Z');
    const laterCancel = new Date('2030-05-22T10:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const org = newOrg();
      const subA = `sub_${randomUUID()}`;
      const subB = `sub_${randomUUID()}`;
      const subC = `sub_${randomUUID()}`;
      const other = plansOn();
      const stripe = fakeStripe();
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      stripe.set(org, subA);
      expect(await deliver(main.plans, org, subA)).toEqual(OK);

      vi.setSystemTime(beforeMidnight);
      stripe.set(org, subA, { status: 'unpaid' });
      stripe.set(org, subB, { status: 'incomplete_expired', ended_at: inSeconds(beforeMidnight) });
      const holdA = pauseSave();
      const subADelivery = deliver(main.plans, org, subA);
      let secondRead: ReturnType<typeof stripe.hold> | undefined;
      try {
        await holdA.reached;
        expect(await deliver(other.plans, org, subB)).toEqual(OK);
        secondRead = stripe.hold('before');
        holdA.release();
        await secondRead.reached;
        expect(await status(org)).toBe('active');
        expect(
          await main.db.oursBillingSubscription.findFirstOrThrow({
            where: { organizationId: org, externalId: subA },
            select: { state: true, terminal: true, endedAt: true },
          })
        ).toEqual({ state: 'live', terminal: false, endedAt: beforeMidnight });

        vi.setSystemTime(recoveredAt);
        stripe.set(org, subA, { status: 'active' });
      } finally {
        holdA.release();
        secondRead?.release();
      }

      expect(await subADelivery).toEqual(OK);
      expect(await status(org)).toBe('active');
      expect(
        await main.db.oursBillingSubscription.findFirstOrThrow({
          where: { organizationId: org, externalId: subA },
          select: { state: true, terminal: true, endedAt: true, endedRevision: true },
        })
      ).toEqual({ state: 'live', terminal: false, endedAt: null, endedRevision: null });

      // stale cancellation never revokes access or marks terminal on its own
      const revBeforeCancel = await revision(org);
      stripe.set(org, subC, { status: 'incomplete_expired', ended_at: inSeconds(recoveredAt) });
      expect(await deliver(other.plans, org, subC)).toEqual(OK);
      expect(await main.plans.applyBillingUpdate('stripe', ended(org, subA, laterCancel, true), laterCancel, revBeforeCancel)).toEqual({
        result: 'stale',
      });
      expect(await status(org)).toBe('active');
      expect(await records(subA)).toEqual([{ organizationId: org, state: 'live', terminal: false }]);

      vi.setSystemTime(laterCancel);
      stripe.set(org, subA, { status: 'canceled', ended_at: inSeconds(laterCancel) });
      expect(await deliver(other.plans, org, subA)).toEqual(OK);
      expect(await status(org)).toBe('ended');
      expect(await trialEndsAt(org)).toEqual(laterCancel);
      expect(formatDay(laterCancel, 'Europe/London')).toBe('22/05/2030');
    } finally {
      vi.useRealTimers();
    }
  });

  // Legacy currently paid plan (exact same provider and subscription, with no
  // ours_billing_subscription row yet): an unpaid read made stale by an
  // unrelated checkout expiring keeps the earlier tentative end date on
  // PostgreSQL without revoking access early, advancing billingRevision, or
  // confirming a waiting checkout (decided stays false). True recovery clears it.
  it.each([false, true])(
    'keeps the earlier end across London midnight for a legacy currently paid plan when an unrelated checkout expires on PostgreSQL (recovery: %s)',
    async (recovery) => {
      const beforeMidnight = new Date('2030-05-21T22:59:59Z');
      const afterMidnight = new Date('2030-05-21T23:00:01Z');
      const laterCancel = new Date('2030-05-22T10:00:00Z');
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const org = newOrg();
        const sub = `sub_${randomUUID()}`;
        const subExpired = `sub_${randomUUID()}`;
        const other = plansOn();
        const stripe = fakeStripe();
        vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
        await main.plans.current(org);
        await main.db.oursPlanSubscription.update({
          where: { organizationId: org },
          data: { plan: 'starter', paymentProvider: 'stripe', externalId: sub, trialEndsAt: null, startedAt: new Date() },
          select: { id: true },
        });
        const page = await main.db.oursCheckoutReservation.create({
          data: {
            organizationId: org,
            paymentProvider: 'stripe',
            sessionDigest: `digest-${randomUUID()}`,
            externalId: sub,
          },
          select: { id: true },
        });
        expect(await records(sub)).toEqual([]);

        vi.setSystemTime(beforeMidnight);
        stripe.set(org, sub, { status: 'unpaid' });
        stripe.set(org, subExpired, { status: 'incomplete_expired', ended_at: inSeconds(beforeMidnight) });

        const holdUnpaid = stripe.hold('after');
        const delivery = deliver(main.plans, org, sub);
        let secondRead: ReturnType<typeof stripe.hold> | undefined;
        try {
          await holdUnpaid.reached;
          expect(await deliver(other.plans, org, subExpired)).toEqual(OK);
          expect(await revision(org)).toBe(1);

          secondRead = stripe.hold('before');
          holdUnpaid.release();
          await secondRead.reached;

          // stale end seeds tentative evidence without revoking access or confirming checkout
          expect(await status(org)).toBe('active');
          await expect(other.plans.assertActive(org)).resolves.toBeUndefined();
          expect(await revision(org)).toBe(1);
          expect(await trialEndsAt(org)).toBeNull();
          expect(
            await main.db.oursBillingSubscription.findFirstOrThrow({
              where: { organizationId: org, externalId: sub },
              select: {
                state: true,
                terminal: true,
                decided: true,
                liveRevision: true,
                endedAt: true,
                endedRevision: true,
                latestEndedAt: true,
              },
            })
          ).toEqual({
            state: 'live',
            terminal: false,
            decided: false,
            liveRevision: 0,
            endedAt: beforeMidnight,
            endedRevision: 1,
            latestEndedAt: null,
          });
          expect(
            await main.db.oursCheckoutReservation.findUniqueOrThrow({
              where: { id: page.id },
              select: { settledAt: true, outcome: true },
            })
          ).toEqual({ settledAt: null, outcome: null });

          vi.setSystemTime(afterMidnight);
          stripe.set(
            org,
            sub,
            recovery ? { status: 'active' } : { status: 'canceled', ended_at: inSeconds(afterMidnight) }
          );
        } finally {
          holdUnpaid.release();
          secondRead?.release();
        }

        expect(await delivery).toEqual(OK);
        if (recovery) {
          expect(await status(org)).toBe('active');
          expect(
            await main.db.oursBillingSubscription.findFirstOrThrow({
              where: { organizationId: org, externalId: sub },
              select: { state: true, terminal: true, decided: true, endedAt: true, endedRevision: true },
            })
          ).toEqual({ state: 'live', terminal: false, decided: true, endedAt: null, endedRevision: null });
          expect(
            await main.db.oursCheckoutReservation.findUniqueOrThrow({
              where: { id: page.id },
              select: { outcome: true },
            })
          ).toEqual({ outcome: 'completed' });

          vi.setSystemTime(laterCancel);
          stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(laterCancel) });
          expect(await deliver(other.plans, org, sub)).toEqual(OK);
          expect(await status(org)).toBe('ended');
          expect(await trialEndsAt(org)).toEqual(laterCancel);
          expect(formatDay(laterCancel, 'Europe/London')).toBe('22/05/2030');
        } else {
          expect(await deliver(other.plans, org, sub)).toEqual(OK);
          expect(await status(org)).toBe('ended');
          await expect(other.plans.assertActive(org)).rejects.toMatchObject({ status: 403 });
          expect(await trialEndsAt(org)).toEqual(beforeMidnight);
          expect(
            await main.db.oursBillingSubscription.findFirstOrThrow({
              where: { organizationId: org, externalId: sub },
              select: { state: true, terminal: true, decided: true, endedAt: true, latestEndedAt: true },
            })
          ).toEqual({
            state: 'ended',
            terminal: true,
            decided: true,
            endedAt: beforeMidnight,
            latestEndedAt: afterMidnight,
          });
          expect(
            await main.db.oursCheckoutReservation.findUniqueOrThrow({
              where: { id: page.id },
              select: { outcome: true },
            })
          ).toEqual({ outcome: 'completed' });
          expect(formatDay(beforeMidnight, 'Europe/London')).toBe('21/05/2030');
          expect(formatDay(afterMidnight, 'Europe/London')).toBe('22/05/2030');
        }
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('never creates a tentative record on a stale end read for non-matching legacy plans or another organisation’s subscription on PostgreSQL', async () => {
    // 1. legacy paid plan on subLegacy: stale end for unrelated subOther creates nothing
    const orgLegacy = newOrg();
    const subLegacy = `sub_${randomUUID()}`;
    const subOther = `sub_${randomUUID()}`;
    await main.plans.current(orgLegacy);
    await main.db.oursPlanSubscription.update({
      where: { organizationId: orgLegacy },
      data: { plan: 'starter', paymentProvider: 'stripe', externalId: subLegacy, trialEndsAt: null, billingRevision: 1 },
      select: { id: true },
    });
    expect(await main.plans.applyBillingUpdate('stripe', ended(orgLegacy, subOther, t(10), false), t(10), 0)).toEqual({
      result: 'stale',
    });
    expect(await records(subOther)).toEqual([]);
    expect(await records(subLegacy)).toEqual([]);
    expect(await revision(orgLegacy)).toBe(1);

    // 2. free trial org: stale end creates nothing
    const orgTrial = newOrg();
    const subTrial = `sub_${randomUUID()}`;
    await main.plans.current(orgTrial);
    await main.db.oursPlanSubscription.update({
      where: { organizationId: orgTrial },
      data: { billingRevision: 1 },
      select: { id: true },
    });
    expect(await main.plans.applyBillingUpdate('stripe', ended(orgTrial, subTrial, t(10), false), t(10), 0)).toEqual({
      result: 'stale',
    });
    expect(await records(subTrial)).toEqual([]);

    // 3. legacy ended plan (plan: 'trial' on stripe): stale end creates no live tentative row
    const orgEnded = newOrg();
    const subEnded = `sub_${randomUUID()}`;
    await main.plans.current(orgEnded);
    await main.db.oursPlanSubscription.update({
      where: { organizationId: orgEnded },
      data: { plan: 'trial', paymentProvider: 'stripe', externalId: subEnded, trialEndsAt: t(0), billingRevision: 1 },
      select: { id: true },
    });
    expect(await main.plans.applyBillingUpdate('stripe', ended(orgEnded, subEnded, t(10), false), t(10), 0)).toEqual({
      result: 'stale',
    });
    expect(await records(subEnded)).toEqual([]);

    // 4. local provider ('test'): stale end creates nothing
    const orgLocal = newOrg();
    const subLocal = `sub_${randomUUID()}`;
    await main.plans.current(orgLocal);
    await main.db.oursPlanSubscription.update({
      where: { organizationId: orgLocal },
      data: { plan: 'starter', paymentProvider: 'test', externalId: subLocal, trialEndsAt: null, billingRevision: 1 },
      select: { id: true },
    });
    expect(await main.plans.applyBillingUpdate('test', ended(orgLocal, subLocal, t(10), false), t(10), 0)).toEqual({
      result: 'stale',
    });
    expect(await main.plans.applyBillingUpdate('stripe', ended(orgLocal, subLocal, t(10), false), t(10), 0)).toEqual({
      result: 'stale',
    });
    expect(await records(subLocal)).toEqual([]);

    // 5. subscription already on record for another organisation: skipDuplicates leaves it untouched
    const [orgOwner, orgOther] = [newOrg(), newOrg()];
    const subShared = `sub_${randomUUID()}`;
    await main.plans.applyBillingUpdate('stripe', live(orgOwner, subShared, 'growth'), t(0));
    await main.plans.current(orgOther);
    await main.db.oursPlanSubscription.update({
      where: { organizationId: orgOther },
      data: { plan: 'starter', paymentProvider: 'stripe', externalId: subShared, trialEndsAt: null, billingRevision: 1 },
      select: { id: true },
    });
    expect(await main.plans.applyBillingUpdate('stripe', ended(orgOther, subShared, t(10), false), t(10), 0)).toEqual({
      result: 'stale',
    });
    expect(await records(subShared)).toEqual([{ organizationId: orgOwner, state: 'live', terminal: false }]);
    expect(await status(orgOwner)).toBe('active');
    expect(await revision(orgOther)).toBe(1);
  });

  // Outdated live snapshot held from before the first unpaid date (stale read
  // or org discovery with no starting revision) preserves tentative end
  // evidence while advancing liveRevision and billingRevision together across
  // processes; only real recovery clears it.
  it.each([
    ['stale-snapshot', false],
    ['stale-snapshot', true],
    ['discovery', false],
    ['discovery', true],
  ] as const)(
    'preserves tentative end across an outdated live sighting and clears it on real recovery on PostgreSQL (mode: %s, recovery: %s)',
    async (mode, recovery) => {
      const preUnpaid = new Date('2030-05-21T22:59:58Z');
      const first = new Date('2030-05-21T22:59:59Z');
      const last = new Date('2030-05-21T23:00:01Z');
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const org = newOrg();
        const sub = `sub_${randomUUID()}`;
        const subExpired = `sub_${randomUUID()}`;
        const [two, three] = [plansOn(), plansOn()];
        const stripe = fakeStripe();
        vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
        stripe.set(org, sub);
        expect(await deliver(main.plans, org, sub)).toEqual(OK);

        vi.setSystemTime(preUnpaid);
        const holdLive = stripe.hold('after');
        const liveDelivery =
          mode === 'stale-snapshot' ? deliver(main.plans, org, sub) : deliverCheckout(main.plans, sub);
        let holdUnpaid: ReturnType<typeof stripe.hold> | undefined;
        let unpaidSecondRead: ReturnType<typeof stripe.hold> | undefined;
        let liveSecondRead: ReturnType<typeof stripe.hold> | undefined;
        let unpaidDelivery: Promise<{ ok: boolean; retry: boolean }> | undefined;
        try {
          await holdLive.reached;

          vi.setSystemTime(first);
          stripe.set(org, sub, { status: 'unpaid' });
          holdUnpaid = stripe.hold('after');
          unpaidDelivery = deliver(two.plans, org, sub);
          await holdUnpaid.reached;

          stripe.set(org, subExpired, { status: 'incomplete_expired', ended_at: inSeconds(first) });
          expect(await deliver(three.plans, org, subExpired)).toEqual(OK);
          expect(await revision(org)).toBe(2);

          unpaidSecondRead = stripe.hold('before');
          holdUnpaid.release();
          await unpaidSecondRead.reached;
          expect(
            await main.db.oursBillingSubscription.findFirstOrThrow({
              where: { organizationId: org, externalId: sub },
              select: { state: true, liveRevision: true, endedAt: true, endedRevision: true },
            })
          ).toEqual({ state: 'live', liveRevision: 1, endedAt: first, endedRevision: 2 });

          liveSecondRead = stripe.hold('before');
          holdLive.release();
          await liveSecondRead.reached;
          expect(await revision(org)).toBe(3);
          expect(
            await main.db.oursBillingSubscription.findFirstOrThrow({
              where: { organizationId: org, externalId: sub },
              select: { state: true, liveRevision: true, endedAt: true, endedRevision: true },
            })
          ).toEqual({ state: 'live', liveRevision: 3, endedAt: first, endedRevision: 2 });
          expect(await status(org)).toBe('active');

          if (recovery) {
            stripe.set(org, sub, { status: 'active' });
            expect(await deliver(three.plans, org, sub)).toEqual(OK);
            expect(
              await main.db.oursBillingSubscription.findFirstOrThrow({
                where: { organizationId: org, externalId: sub },
                select: { state: true, liveRevision: true, endedAt: true, endedRevision: true },
              })
            ).toEqual({ state: 'live', liveRevision: 4, endedAt: null, endedRevision: null });
          }

          vi.setSystemTime(last);
          stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(last) });
          liveSecondRead.release();
          expect(await liveDelivery).toEqual(OK);
          unpaidSecondRead.release();
          expect(await unpaidDelivery).toEqual(OK);
        } finally {
          holdLive.release();
          holdUnpaid?.release();
          liveSecondRead?.release();
          unpaidSecondRead?.release();
        }

        expect(await deliver(three.plans, org, sub)).toEqual(OK);
        expect(await status(org)).toBe('ended');
        const expected = recovery ? last : first;
        expect(await trialEndsAt(org)).toEqual(expected);
        expect(formatDay((await trialEndsAt(org))!, 'Europe/London')).toBe(formatDay(expected, 'Europe/London'));
        expect(formatDay(first, 'Europe/London')).not.toBe(formatDay(last, 'Europe/London'));
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('still forces an in-flight unpaid read to retry after an interrupted live sighting while preserving tentative end on PostgreSQL', async () => {
    const first = new Date('2030-05-21T22:59:59Z');
    const last = new Date('2030-05-21T23:00:01Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const org = newOrg();
      const sub = `sub_${randomUUID()}`;
      const subExpired = `sub_${randomUUID()}`;
      const other = plansOn();
      const stripe = fakeStripe();
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      stripe.set(org, sub);
      expect(await deliver(main.plans, org, sub)).toEqual(OK);

      const preRecovery = stripe.hold('before');
      const recoveryDelivery = deliver(other.plans, org, sub);
      let holdInFlight: ReturnType<typeof pauseSave> | undefined;
      let inFlightUnpaid: Promise<{ ok: boolean; retry: boolean }> | undefined;
      try {
        await preRecovery.reached;

        vi.setSystemTime(first);
        stripe.set(org, subExpired, { status: 'incomplete_expired', ended_at: inSeconds(first) });
        expect(await deliver(main.plans, org, subExpired)).toEqual(OK);
        expect(await main.plans.applyBillingUpdate('stripe', ended(org, sub, first, false), first, 1)).toEqual({
          result: 'stale',
        });

        stripe.set(org, sub, { status: 'unpaid' });
        holdInFlight = pauseSave();
        inFlightUnpaid = deliver(main.plans, org, sub);
        await holdInFlight.reached;

        vi.setSystemTime(last);
        stripe.set(org, sub, { status: 'active' });
        stripe.reads.mockImplementationOnce(() => Promise.reject(new Error('Stripe unavailable')));
        preRecovery.release();
        expect(await recoveryDelivery).toEqual({ ok: false, retry: true });

        expect(await revision(org)).toBe(3);
        expect(
          await main.db.oursBillingSubscription.findFirstOrThrow({
            where: { organizationId: org, externalId: sub },
            select: { state: true, liveRevision: true, endedAt: true, endedRevision: true },
          })
        ).toEqual({ state: 'live', liveRevision: 3, endedAt: first, endedRevision: 2 });
      } finally {
        preRecovery.release();
        holdInFlight?.release();
      }

      expect(await inFlightUnpaid!).toEqual(OK);
      expect(await status(org)).toBe('active');
      await expect(other.plans.assertActive(org)).resolves.toBeUndefined();
      expect(
        await main.db.oursBillingSubscription.findFirstOrThrow({
          where: { organizationId: org, externalId: sub },
          select: { state: true, endedAt: true, endedRevision: true },
        })
      ).toEqual({ state: 'live', endedAt: null, endedRevision: null });
    } finally {
      vi.useRealTimers();
    }
  });

  describe('legacy subscription ownership on PostgreSQL', () => {
    let peer: ReturnType<typeof plansOn>;
    beforeAll(async () => {
      peer = plansOn();
      await peer.db.$connect();
    });

    const seedLegacy = async (
      orgId: string,
      mode: 'paid' | 'ended-before-deploy' | 'closed-before-deploy',
      externalId: string,
      paymentProvider = 'stripe'
    ) => {
      await main.plans.current(orgId);
      await main.db.oursPlanSubscription.update({
        where: { organizationId: orgId },
        data: {
          plan: mode === 'paid' ? 'starter' : 'trial',
          trialEndsAt: mode === 'paid' ? null : t(0),
          paymentProvider,
          externalId,
          startedAt: t(0),
          billingRevision: 0,
          closedAt: mode === 'closed-before-deploy' ? t(0) : null,
        },
        select: { id: true },
      });
    };

    it.each([
      ['paid', 'fresh-paid'],
      ['paid', 'fresh-ended'],
      ['paid', 'discovered'],
      ['paid', 'stale-live'],
      ['paid', 'stale-ended'],
      ['paid', 'wrong-preceding-event'],
      ['paid', 'discovery-cancelled'],
      ['ended-before-deploy', 'fresh-paid'],
      ['ended-before-deploy', 'fresh-ended'],
      ['ended-before-deploy', 'discovered'],
      ['closed-before-deploy', 'fresh-paid'],
      ['closed-before-deploy', 'fresh-ended'],
      ['closed-before-deploy', 'discovered'],
    ] as const)(
      'refuses wrong-business claim on a %s legacy subscription via %s on PostgreSQL',
      async (legacyState, path) => {
        const [orgOwner, orgOther] = [newOrg(), newOrg()];
        const subLegacy = `sub_${randomUUID()}`;
        await seedLegacy(orgOwner, legacyState, subLegacy);
        await peer.plans.current(orgOther);
        const page = await main.db.oursCheckoutReservation.create({
          data: {
            organizationId: orgOther,
            paymentProvider: 'stripe',
            sessionDigest: `digest-${randomUUID()}`,
            externalId: subLegacy,
          },
          select: { id: true },
        });
        const otherBefore = await main.db.oursPlanSubscription.findUniqueOrThrow({
          where: { organizationId: orgOther },
          select: { plan: true, paymentProvider: true, externalId: true, trialEndsAt: true, billingRevision: true },
        });
        const stripe = fakeStripe();

        if (path === 'fresh-paid') {
          expect(await peer.plans.applyBillingUpdate('stripe', live(orgOther, subLegacy, 'growth'), t(10), 0)).toEqual({
            result: 'other-organisation',
          });
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining(`org=${orgOther}: stripe ${subLegacy} belongs to another organisation`)
          );
        } else if (path === 'fresh-ended') {
          expect(await peer.plans.applyBillingUpdate('stripe', ended(orgOther, subLegacy, t(10), true), t(10), 0)).toEqual({
            result: 'other-organisation',
          });
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining(`org=${orgOther}: stripe ${subLegacy} belongs to another organisation`)
          );
        } else if (path === 'discovered') {
          expect(
            await peer.repo.billingRevision(orgOther, {
              paymentProvider: 'stripe',
              update: { state: 'live', orgId: orgOther, externalId: subLegacy, planKey: 'starter' },
              observedAt: t(10),
            })
          ).toBe(0);
        } else if (path === 'stale-live') {
          expect(await peer.plans.applyBillingUpdate('stripe', live(orgOther, subLegacy, 'starter'), t(10), 1)).toEqual({
            result: 'stale',
          });
        } else if (path === 'stale-ended') {
          expect(await peer.plans.applyBillingUpdate('stripe', ended(orgOther, subLegacy, t(10), false), t(10), 1)).toEqual({
            result: 'stale',
          });
        } else if (path === 'wrong-preceding-event') {
          stripe.set(orgOther, subLegacy);
          expect(await deliver(peer.plans, orgOwner, subLegacy)).toEqual(OK);
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining(`org=${orgOther}: stripe ${subLegacy} belongs to another organisation`)
          );
        } else if (path === 'discovery-cancelled') {
          stripe.set(orgOther, subLegacy, { status: 'canceled', ended_at: inSeconds(t(15)) });
          stripe.reads.mockImplementationOnce(async () =>
            paidSubscription({ id: subLegacy, metadata: { organizationId: orgOther, plan: 'starter' } })
          );
          expect(await deliverCheckout(peer.plans, subLegacy)).toEqual(OK);
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining(`org=${orgOther}: stripe ${subLegacy} belongs to another organisation`)
          );
        }

        expect(await records(subLegacy)).toEqual([]);
        expect(
          await main.db.oursPlanSubscription.findUniqueOrThrow({
            where: { organizationId: orgOther },
            select: { plan: true, paymentProvider: true, externalId: true, trialEndsAt: true, billingRevision: true },
          })
        ).toEqual(otherBefore);
        expect(
          await main.db.oursCheckoutReservation.findUniqueOrThrow({
            where: { id: page.id },
            select: { settledAt: true, outcome: true },
          })
        ).toEqual({ settledAt: null, outcome: null });
        expect(JSON.stringify(errorLog.mock.calls)).not.toContain(orgOwner);

        if (legacyState === 'closed-before-deploy') {
          expect(await main.plans.applyBillingUpdate('stripe', live(orgOwner, subLegacy, 'starter'), t(15), 0)).toEqual({
            result: 'closed',
          });
        }
        stripe.set(orgOwner, subLegacy, { status: 'canceled', ended_at: inSeconds(t(20)) });
        expect(await deliver(main.plans, orgOwner, subLegacy)).toEqual(OK);
        expect(await status(orgOwner)).toBe('ended');
        expect(
          await main.db.oursBillingSubscription.findFirstOrThrow({
            where: { organizationId: orgOwner, paymentProvider: 'stripe', externalId: subLegacy },
            select: { state: true, terminal: true, decided: true },
          })
        ).toEqual({ state: 'ended', terminal: true, decided: true });
        expect(await status(orgOther)).toBe('trial');
      }
    );

    it.each(['owner-paying', 'owner-cancelling', 'owner-just-observed', 'owner-replacing'] as const)(
      'keeps legacy ownership with the genuine owner in a concurrent PostgreSQL race (%s)',
      async (action) => {
        const [orgOwner, orgOther] = [newOrg(), newOrg()];
        const subLegacy = `sub_${randomUUID()}`;
        const subReplacement = `sub_${randomUUID()}`;
        await seedLegacy(orgOwner, 'paid', subLegacy);
        await peer.plans.current(orgOther);

        const ownerOp = () => {
          if (action === 'owner-just-observed') {
            return main.repo.billingRevision(orgOwner, {
              paymentProvider: 'stripe',
              update: { state: 'live', orgId: orgOwner, externalId: subLegacy, planKey: 'starter' },
              observedAt: t(10),
            });
          }
          if (action === 'owner-cancelling') {
            return main.plans.applyBillingUpdate('stripe', ended(orgOwner, subLegacy, t(15), true), t(15), 0);
          }
          return main.plans.applyBillingUpdate(
            'stripe',
            live(orgOwner, action === 'owner-replacing' ? subReplacement : subLegacy, 'growth'),
            t(10),
            0
          );
        };

        const [wrongResult] = await Promise.all([
          peer.plans.applyBillingUpdate('stripe', live(orgOther, subLegacy, 'starter'), t(10), 0),
          ownerOp(),
        ]);

        expect(wrongResult).toEqual({ result: 'other-organisation' });
        expect(await revision(orgOther)).toBe(0);
        expect(await status(orgOther)).toBe('trial');
        expect(await records(subLegacy)).toEqual([expect.objectContaining({ organizationId: orgOwner })]);

        await main.plans.applyBillingUpdate('stripe', ended(orgOwner, subLegacy, t(20), true), t(20));
        expect(await records(subLegacy)).toEqual([{ organizationId: orgOwner, state: 'ended', terminal: true }]);
        if (action === 'owner-replacing') {
          expect(
            await main.db.oursPlanSubscription.findUnique({ where: { organizationId: orgOwner }, select: { plan: true, externalId: true } })
          ).toEqual({ plan: 'growth', externalId: subReplacement });
        } else {
          expect(await status(orgOwner)).toBe('ended');
        }
      }
    );

    it('blocks a wrong-business claim both mid-replacement and immediately after replacement commits on PostgreSQL', async () => {
      const [orgOwner, orgOther] = [newOrg(), newOrg()];
      const subLegacy = `sub_${randomUUID()}`;
      const subNew = `sub_${randomUUID()}`;
      await seedLegacy(orgOwner, 'paid', subLegacy);
      await peer.plans.current(orgOther);

      const midpoint = gate();
      const resume = gate();
      pauses.beforePlanWrite.push(async () => {
        midpoint.open();
        await resume.opened;
      });

      const replacing = main.plans.applyBillingUpdate('stripe', live(orgOwner, subNew, 'growth'), t(10), 0);
      let midResult: unknown;
      try {
        await midpoint.opened;
        // main has inserted subLegacy via keepReplaced uncommitted and has not
        // yet moved oursPlanSubscription off subLegacy: peer must see the legacy
        // plan owner without blocking and refuse with other-organisation
        midResult = await peer.plans.applyBillingUpdate('stripe', live(orgOther, subLegacy, 'starter'), t(10), 0);
      } finally {
        resume.open();
      }

      expect(await replacing).toEqual({ result: 'started', other: subLegacy });
      expect(midResult).toEqual({ result: 'other-organisation' });

      // after commit, orgOwner's plan row names subNew while oursBillingSubscription
      // owns subLegacy: peer is still refused via the unique subscription record
      expect(await peer.plans.applyBillingUpdate('stripe', live(orgOther, subLegacy, 'starter'), t(11), 0)).toEqual({
        result: 'other-organisation',
      });
      expect(await revision(orgOther)).toBe(0);
      expect(await status(orgOther)).toBe('trial');
      expect(await records(subLegacy)).toEqual([{ organizationId: orgOwner, state: 'live', terminal: false }]);
      expect(await records(subNew)).toEqual([{ organizationId: orgOwner, state: 'live', terminal: false }]);

      expect(await main.plans.applyBillingUpdate('stripe', ended(orgOwner, subLegacy, t(20), true), t(20))).toEqual({
        result: 'recorded',
      });
      expect(await records(subLegacy)).toEqual([{ organizationId: orgOwner, state: 'ended', terminal: true }]);
      expect(
        await main.db.oursPlanSubscription.findUnique({ where: { organizationId: orgOwner }, select: { plan: true, externalId: true } })
      ).toEqual({ plan: 'growth', externalId: subNew });
    });

    it('fails closed on preexisting duplicate legacy plan rows across every path on PostgreSQL, and recovers once confirmed', async () => {
      const [orgFirst, orgSecond] = [newOrg(), newOrg()];
      const subDup = `sub_${randomUUID()}`;
      const subNew = `sub_${randomUUID()}`;
      await seedLegacy(orgFirst, 'paid', subDup);
      await seedLegacy(orgSecond, 'paid', subDup);
      const page = await main.db.oursCheckoutReservation.create({
        data: {
          organizationId: orgFirst,
          paymentProvider: 'stripe',
          sessionDigest: `digest-${randomUUID()}`,
          externalId: subDup,
        },
        select: { id: true },
      });

      for (const [orgId, otherOrg] of [
        [orgFirst, orgSecond],
        [orgSecond, orgFirst],
      ] as const) {
        errorLog.mockClear();
        expect(await main.plans.applyBillingUpdate('stripe', live(orgId, subDup, 'growth'), t(10), 0)).toEqual({
          result: 'other-organisation',
        });
        expect(await main.plans.applyBillingUpdate('stripe', ended(orgId, subDup, t(11), true), t(11), 0)).toEqual({
          result: 'other-organisation',
        });
        expect(
          await main.repo.billingRevision(orgId, {
            paymentProvider: 'stripe',
            update: { state: 'live', orgId, externalId: subDup, planKey: 'starter' },
            observedAt: t(10),
          })
        ).toBe(0);
        expect(await main.plans.applyBillingUpdate('stripe', live(orgId, subDup, 'starter'), t(10), 1)).toEqual({
          result: 'stale',
        });
        expect(await main.plans.applyBillingUpdate('stripe', ended(orgId, subDup, t(11), false), t(11), 1)).toEqual({
          result: 'stale',
        });
        expect(JSON.stringify(errorLog.mock.calls)).not.toContain(otherOrg);
      }

      expect(await records(subDup)).toEqual([]);
      expect(await revision(orgFirst)).toBe(0);
      expect(await revision(orgSecond)).toBe(0);
      expect(
        await main.db.oursCheckoutReservation.findUniqueOrThrow({
          where: { id: page.id },
          select: { settledAt: true, outcome: true },
        })
      ).toEqual({ settledAt: null, outcome: null });

      // replacement also fails closed with 'held' rather than silently claiming subDup
      expect(await main.plans.applyBillingUpdate('stripe', live(orgFirst, subNew, 'growth'), t(12), 0)).toEqual({
        result: 'held',
        other: subDup,
      });
      expect(await records(subDup)).toEqual([]);
      expect(await records(subNew)).toEqual([{ organizationId: orgFirst, state: 'live', terminal: false }]);

      // once support confirms orgFirst in ours_billing_subscription with decided: true, orgFirst cancels cleanly while orgSecond stays blocked
      await main.db.oursBillingSubscription.create({
        data: {
          organizationId: orgFirst,
          paymentProvider: 'stripe',
          externalId: subDup,
          state: 'live',
          observedAt: t(10),
          decided: true,
        },
        select: { id: true },
      });
      expect(await peer.plans.applyBillingUpdate('stripe', ended(orgSecond, subDup, t(20), true), t(20))).toEqual({
        result: 'other-organisation',
      });
      expect(await main.plans.applyBillingUpdate('stripe', ended(orgFirst, subDup, t(20), true), t(20))).toMatchObject({
        result: 'ended',
      });
      expect(await records(subDup)).toEqual([{ organizationId: orgFirst, state: 'ended', terminal: true }]);
      expect(
        await main.db.oursCheckoutReservation.findUniqueOrThrow({
          where: { id: page.id },
          select: { outcome: true },
        })
      ).toEqual({ outcome: 'completed' });
    });

    it('allows distinct payment providers with the same externalId and legitimate new subscriptions on PostgreSQL', async () => {
      const [orgStripe, orgPaddle, orgFresh] = [newOrg(), newOrg(), newOrg()];
      const sharedId = `sub_${randomUUID()}`;
      const stripeReplacement = `sub_${randomUUID()}`;
      const freshSub = `sub_${randomUUID()}`;
      await seedLegacy(orgStripe, 'paid', sharedId, 'stripe');
      await peer.plans.current(orgPaddle);
      await main.plans.current(orgFresh);

      expect(await peer.plans.applyBillingUpdate('paddle', live(orgPaddle, sharedId, 'growth'), t(10), 0)).toEqual({
        result: 'started',
      });
      expect(await main.plans.applyBillingUpdate('stripe', live(orgStripe, stripeReplacement, 'growth'), t(11), 0)).toEqual({
        result: 'started',
        other: sharedId,
      });
      expect(await main.plans.applyBillingUpdate('stripe', ended(orgStripe, sharedId, t(20), true), t(20))).toEqual({
        result: 'recorded',
      });
      expect(
        await main.db.oursBillingSubscription.findMany({
          where: { externalId: sharedId },
          select: { organizationId: true, paymentProvider: true, state: true, terminal: true, decided: true },
        })
      ).toEqual(
        expect.arrayContaining([
          { organizationId: orgPaddle, paymentProvider: 'paddle', state: 'live', terminal: false, decided: true },
          { organizationId: orgStripe, paymentProvider: 'stripe', state: 'ended', terminal: true, decided: true },
        ])
      );

      // completely new subscription with no legacy owner works normally
      expect(await main.plans.applyBillingUpdate('stripe', live(orgFresh, freshSub, 'starter'), t(12), 0)).toEqual({
        result: 'started',
      });
      expect(await main.plans.applyBillingUpdate('stripe', ended(orgFresh, freshSub, t(20), true), t(20))).toEqual({
        result: 'ended',
      });
      expect(await status(orgFresh)).toBe('ended');
    });

    it.each([
      ['legacy-only', 'live'],
      ['legacy-only', 'ended'],
      ['legacy-only', 'stale-live'],
      ['legacy-only', 'wrong-preceding-event'],
      ['legacy-only', 'discovery-cancelled'],
      ['existing-billing-record', 'live'],
      ['existing-billing-record', 'ended'],
      ['existing-billing-record', 'stale-live'],
      ['replacement-history-only', 'live'],
      ['replacement-history-only', 'ended'],
      ['replacement-history-only', 'stale-live'],
    ] as const)(
      'never starts a free trial or writes history or settlement for a previously unopened business on PostgreSQL (%s via %s)',
      async (ownerShape, path) => {
        const [orgOwner, orgUnopened] = [newOrg(), newOrg()];
        const subOwned = `sub_${randomUUID()}`;
        const subReplacement = `sub_${randomUUID()}`;
        await seedLegacy(orgOwner, 'paid', subOwned);
        if (ownerShape === 'existing-billing-record') {
          expect(await main.plans.applyBillingUpdate('stripe', live(orgOwner, subOwned, 'starter'), t(5), 0)).toEqual({
            result: 'unchanged',
          });
        } else if (ownerShape === 'replacement-history-only') {
          expect(await main.plans.applyBillingUpdate('stripe', live(orgOwner, subReplacement, 'growth'), t(5), 0)).toEqual({
            result: 'started',
            other: subOwned,
          });
        }
        errorLog.mockClear();

        expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: orgUnopened } })).toBeNull();
        const page = await main.db.oursCheckoutReservation.create({
          data: {
            organizationId: orgUnopened,
            paymentProvider: 'stripe',
            sessionDigest: `digest-${randomUUID()}`,
            externalId: subOwned,
          },
          select: { id: true },
        });

        const stripe = fakeStripe();
        if (path === 'live') {
          stripe.set(orgUnopened, subOwned);
          expect(await deliver(peer.plans, orgUnopened, subOwned)).toEqual(OK);
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining(`org=${orgUnopened}: stripe ${subOwned} belongs to another organisation`)
          );
        } else if (path === 'ended') {
          stripe.set(orgUnopened, subOwned, { status: 'canceled', ended_at: inSeconds(t(10)) });
          expect(await deliver(peer.plans, orgUnopened, subOwned)).toEqual(OK);
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining(`org=${orgUnopened}: stripe ${subOwned} belongs to another organisation`)
          );
        } else if (path === 'stale-live') {
          expect(await peer.plans.applyBillingUpdate('stripe', live(orgUnopened, subOwned, 'starter'), t(10), 1)).toEqual({
            result: 'stale',
          });
        } else if (path === 'wrong-preceding-event') {
          stripe.set(orgUnopened, subOwned);
          expect(await deliver(peer.plans, orgOwner, subOwned)).toEqual(OK);
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining(`org=${orgUnopened}: stripe ${subOwned} belongs to another organisation`)
          );
        } else if (path === 'discovery-cancelled') {
          stripe.set(orgUnopened, subOwned, { status: 'canceled', ended_at: inSeconds(t(15)) });
          stripe.reads.mockImplementationOnce(async () =>
            paidSubscription({ id: subOwned, metadata: { organizationId: orgUnopened, plan: 'starter' } })
          );
          expect(await deliverCheckout(peer.plans, subOwned)).toEqual(OK);
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining(`org=${orgUnopened}: stripe ${subOwned} belongs to another organisation`)
          );
        }

        // unopened business still has no plan row, no billing history, and no checkout settlement
        expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: orgUnopened } })).toBeNull();
        expect(
          await main.db.oursBillingSubscription.findFirst({
            where: { organizationId: orgUnopened, paymentProvider: 'stripe', externalId: subOwned },
          })
        ).toBeNull();
        expect(
          await main.db.oursCheckoutReservation.findUniqueOrThrow({
            where: { id: page.id },
            select: { settledAt: true, outcome: true },
          })
        ).toEqual({ settledAt: null, outcome: null });
        expect(JSON.stringify(errorLog.mock.calls)).not.toContain(orgOwner);

        // owner still cancels subOwned cleanly and unopened business stays untouched
        stripe.set(orgOwner, subOwned, { status: 'canceled', ended_at: inSeconds(t(20)) });
        expect(await deliver(main.plans, orgOwner, subOwned)).toEqual(OK);
        expect(
          await main.db.oursBillingSubscription.findFirstOrThrow({
            where: { organizationId: orgOwner, paymentProvider: 'stripe', externalId: subOwned },
            select: { state: true, terminal: true, decided: true },
          })
        ).toEqual({ state: 'ended', terminal: true, decided: true });
        if (ownerShape === 'replacement-history-only') {
          expect(
            await main.db.oursPlanSubscription.findUnique({
              where: { organizationId: orgOwner },
              select: { plan: true, externalId: true },
            })
          ).toEqual({ plan: 'growth', externalId: subReplacement });
        } else {
          expect(await status(orgOwner)).toBe('ended');
        }
        expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: orgUnopened } })).toBeNull();
      }
    );

    it.each(['live-vs-live', 'ended-vs-ended', 'live-vs-ended'] as const)(
      'rolls back the losing unopened business plan row when two unopened businesses race on a first notification on PostgreSQL (%s)',
      async (kind) => {
        const [orgA, orgB] = [newOrg(), newOrg()];
        const subRace = `sub_${randomUUID()}`;
        const updateA = kind === 'ended-vs-ended' ? ended(orgA, subRace, t(10), true) : live(orgA, subRace, 'starter');
        const updateB = kind === 'live-vs-live' ? live(orgB, subRace, 'starter') : ended(orgB, subRace, t(10), true);

        const beforeCall = Date.now();
        const [resA, resB] = await Promise.all([
          main.plans.applyBillingUpdate('stripe', updateA, t(10), 0),
          peer.plans.applyBillingUpdate('stripe', updateB, t(10), 0),
        ]);
        const afterCall = Date.now();

        const owners = await records(subRace);
        expect(owners).toHaveLength(1);
        const winner = owners[0].organizationId;
        const loser = winner === orgA ? orgB : orgA;
        const winningUpdate = winner === orgA ? updateA : updateB;
        expect(winner === orgA ? resB : resA).toEqual({ result: 'other-organisation' });
        expect(winner === orgA ? resA : resB).toEqual({
          result: winningUpdate.state === 'live' ? 'started' : 'recorded',
        });
        // loser's lazily created plan row rolled back on ownership failure
        expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: loser } })).toBeNull();
        const winnerRow = await main.db.oursPlanSubscription.findUniqueOrThrow({
          where: { organizationId: winner },
          select: { plan: true, paymentProvider: true, externalId: true, trialEndsAt: true, billingRevision: true },
        });
        if (winningUpdate.state === 'live') {
          expect(winnerRow).toEqual({
            plan: 'starter',
            paymentProvider: 'stripe',
            externalId: subRace,
            trialEndsAt: null,
            billingRevision: 1,
          });
        } else {
          expect(winnerRow).toMatchObject({
            plan: 'trial',
            paymentProvider: 'none',
            externalId: null,
            billingRevision: 1,
          });
          expect(winnerRow.trialEndsAt!.getTime()).toBeGreaterThanOrEqual(dayjs(beforeCall).add(trialDays(), 'day').valueOf());
          expect(winnerRow.trialEndsAt!.getTime()).toBeLessThanOrEqual(dayjs(afterCall).add(trialDays(), 'day').valueOf());
        }
      }
    );

    it('lets a legitimate new subscription succeed on an unopened business while racing a misdirected notification on PostgreSQL', async () => {
      const [orgOwner, orgTarget] = [newOrg(), newOrg()];
      const subOwned = `sub_${randomUUID()}`;
      const subLegit = `sub_${randomUUID()}`;
      await seedLegacy(orgOwner, 'paid', subOwned);

      const [wrongResult, legitResult] = await Promise.all([
        peer.plans.applyBillingUpdate('stripe', live(orgTarget, subOwned, 'starter'), t(10)),
        main.plans.applyBillingUpdate('stripe', live(orgTarget, subLegit, 'growth'), t(10)),
      ]);

      expect(wrongResult).toEqual({ result: 'other-organisation' });
      expect(legitResult).toEqual({ result: 'started' });
      expect(
        await main.db.oursPlanSubscription.findUnique({
          where: { organizationId: orgTarget },
          select: { plan: true, paymentProvider: true, externalId: true, billingRevision: true },
        })
      ).toEqual({ plan: 'growth', paymentProvider: 'stripe', externalId: subLegit, billingRevision: 1 });
      expect(await records(subOwned)).toEqual([]);
      expect(await records(subLegit)).toEqual([{ organizationId: orgTarget, state: 'live', terminal: false }]);

      expect(await main.plans.applyBillingUpdate('stripe', ended(orgOwner, subOwned, t(20), true), t(20))).toEqual({
        result: 'ended',
      });
      expect(await status(orgOwner)).toBe('ended');
    });

    it('handles legitimate brand-new live, ended and rolled-back notifications for an unopened business on PostgreSQL', async () => {
      // rollback on the final entitlement write drops the lazily created plan row too
      const orgRollback = newOrg();
      const subRollback = `sub_${randomUUID()}`;
      pauses.beforePlanWrite.push(async (tx) => {
        await tx.oursPlanSubscription.findUniqueOrThrow({ where: { organizationId: orgRollback }, select: { id: true } });
        await tx.oursBillingSubscription.findFirstOrThrow({
          where: { organizationId: orgRollback, externalId: subRollback },
          select: { id: true },
        });
        throw new Error('connection lost');
      });
      await expect(main.plans.applyBillingUpdate('stripe', live(orgRollback, subRollback, 'starter'), t(10), 0)).rejects.toThrow(
        'connection lost'
      );
      expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: orgRollback } })).toBeNull();
      expect(await records(subRollback)).toEqual([]);
      expect(await main.plans.applyBillingUpdate('stripe', live(orgRollback, subRollback, 'starter'), t(10), 0)).toEqual({
        result: 'started',
      });
      expect(await status(orgRollback)).toBe('active');

      // legitimate brand-new ended notification on an unopened business records the end with trialDays() timing
      const orgEnded = newOrg();
      const subEnded = `sub_${randomUUID()}`;
      const beforeCall = Date.now();
      expect(await main.plans.applyBillingUpdate('stripe', ended(orgEnded, subEnded, t(10), true), t(10), 0)).toEqual({
        result: 'recorded',
      });
      const afterCall = Date.now();
      const endedRow = await main.db.oursPlanSubscription.findUniqueOrThrow({
        where: { organizationId: orgEnded },
        select: { plan: true, paymentProvider: true, externalId: true, trialEndsAt: true, billingRevision: true },
      });
      expect(endedRow).toMatchObject({ plan: 'trial', paymentProvider: 'none', externalId: null, billingRevision: 1 });
      expect(endedRow.trialEndsAt!.getTime()).toBeGreaterThanOrEqual(dayjs(beforeCall).add(trialDays(), 'day').valueOf());
      expect(endedRow.trialEndsAt!.getTime()).toBeLessThanOrEqual(dayjs(afterCall).add(trialDays(), 'day').valueOf());
      expect(await main.plans.applyBillingUpdate('stripe', live(orgEnded, subEnded, 'starter'), t(15), 1)).toEqual({
        result: 'ended-before',
      });
      expect(await status(orgEnded)).toBe('ended');
    });
  });
});
