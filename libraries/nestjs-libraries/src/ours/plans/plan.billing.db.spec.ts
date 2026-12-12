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
// only writes ours_plan_subscription and ours_billing_subscription rows for
// organisation ids it makes up, and removes them afterwards.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { formatDay, PlanService, WEBHOOK_READS } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { StripePaymentProvider } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';
import { stripeLookupKey } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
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
  // pause the next decision before it takes the plan row, or just after
  const pauses = { beforeLock: [] as Pause[], afterLock: [] as Pause[] };

  const holdAfterLock = (tx: Prisma.TransactionClient, pause: Pause) => {
    let waiting: Pause | undefined = pause;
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
          // generous waits: the test holds transactions open on purpose
          return db.$transaction((tx) => run(pause ? holdAfterLock(tx, pause) : tx), { maxWait: 30_000, timeout: 30_000 });
        },
      },
    } as never;
    const plans = new PlanService(
      new PlanRepository(model, model, model, transaction),
      { getIntegrationsList: async (): Promise<unknown[]> => [] } as never
    );
    return { db, plans };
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
        now.set(id, {
          id,
          object: 'subscription',
          status: 'active',
          customer: 'cus_1',
          metadata: { organizationId: orgId, plan: 'starter' },
          items: { data: [{ id: 'si_1', price: { lookup_key: stripeLookupKey('starter') } }] },
          ...over,
        } as unknown as Stripe.Subscription),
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
  beforeAll(async () => {
    main = plansOn();
    await main.db.$connect();
  });
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    Object.assign(process.env, {
      OURS_BILLING_MODE: 'stripe',
      OURS_STRIPE_SECRET_KEY: 'sk_test_x',
      OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.OURS_BILLING_MODE;
    delete process.env.OURS_STRIPE_SECRET_KEY;
    delete process.env.OURS_STRIPE_WEBHOOK_SECRET;
  });
  afterAll(async () => {
    if (main) {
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

  it('refuses a decision read before another process saved one, and changes nothing', async () => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
    const from = await revision(org);
    const other = plansOn();
    await other.plans.applyBillingUpdate('stripe', ended(org, sub, t(10), false), t(10));
    // read before that end, with a later clock
    expect(await main.plans.applyBillingUpdate('stripe', live(org, sub), t(60), from)).toEqual({ result: 'stale' });
    expect(await status(org)).toBe('ended');
    expect(await revision(org)).toBe(from + 1);
    // read after it: applied
    expect(await main.plans.applyBillingUpdate('stripe', live(org, sub), t(5), from + 1)).toMatchObject({ result: 'started' });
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

  it('rolls back the revision and the record when a decision fails part way', async () => {
    const org = newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
    const before = await revision(org);
    pauses.afterLock.push(async () => {
      throw new Error('connection lost');
    });
    await expect(main.plans.applyBillingUpdate('stripe', ended(org, sub, t(10), true), t(10))).rejects.toThrow('connection lost');
    expect(await revision(org)).toBe(before);
    expect(await records(sub)).toEqual([{ organizationId: org, state: 'live', terminal: false }]);
    expect(await status(org)).toBe('active');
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
      expect(
        await main.db.oursPlanSubscription.findUnique({
          where: { organizationId: org },
          select: { plan: true, paymentProvider: true, externalId: true, trialEndsAt: true, billingRevision: true },
        })
      ).toEqual(before);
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
  // (summer time). While the delivery's next read is out, the same end is
  // saved again, and maybe the cancellation at 00:10 on 22/05; then it reads
  // the cancellation. That one live read is counted once, so the plan keeps
  // the first day. The last case is the same without the repeat.
  it.each([
    ['unpaid', true, false],
    ['paused', true, false],
    ['unpaid', true, true],
    ['paused', true, true],
    ['paused', false, false],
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
        const second = stripe.hold('after');
        first.release();
        await second.reached;
        if (repeated) {
          expect(await deliver(other.plans, org, sub)).toEqual(OK);
        }
        vi.setSystemTime(cancelledAt);
        stripe.set(org, sub, { status: 'canceled', ended_at: inSeconds(cancelledAt) });
        if (cancelledBetween) {
          expect(await deliver(other.plans, org, sub)).toEqual(OK);
        }
        second.release();
        expect(await late).toEqual(OK);
        expect(await deliver(other.plans, org, sub)).toEqual(OK);
        const endsOn = why === 'unpaid' && repeated ? again : firstEnd;
        expect(await trialEndsAt(org)).toEqual(endsOn);
        expect(formatDay(endsOn)).toBe(formatDay(firstEnd));
        expect(formatDay(cancelledAt)).not.toBe(formatDay(firstEnd));
        expect(await status(org)).toBe('ended');
        expect(await records(sub)).toEqual([{ organizationId: org, state: 'ended', terminal: true }]);
      } finally {
        vi.useRealTimers();
      }
    }
  );
});
