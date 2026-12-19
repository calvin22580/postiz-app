// OURS: billing decisions applied in the right order (pre-launch, 12/12/2026).
// Payment webhooks can be handled at the same time, in more than one
// process, and their reads of Stripe can come back in any order. These run
// the real PlanService and PlanRepository over an in-memory database, with a
// fake Stripe per test (no request leaves the test): the plan must end up as
// Stripe says last, whichever read started or finished first and whatever
// the clocks say, across restarts, repeats, replacements and organisations,
// while an unpaid or paused subscription can still come back.
// plan.billing.db.spec.ts runs the same rules on a real PostgreSQL.
import { paidSubscription } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import Stripe from 'stripe';
import { Logger } from '@nestjs/common';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { formatDay, planStatus, PlanService, WEBHOOK_READS } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { billingUpdateFor, StripePaymentProvider } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';
import { PAID_PLANS, trialDays } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import type { BillingUpdate } from '@gitroom/nestjs-libraries/ours/plans/plan.payment';

type Row = Record<string, unknown>;
type Query = { where: Row; data?: Row; select?: Row; create?: Row; update?: Row; take?: number };

const same = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : (a ?? null) === (b ?? null);
const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, want]) => {
    if (key === 'OR') {
      return (want as Row[]).some((w) => matches(row, w));
    }
    if (key === 'NOT') {
      return Array.isArray(want) ? want.every((w) => !matches(row, w)) : !matches(row, want as Row);
    }
    if (want && typeof want === 'object' && !(want instanceof Date) && 'not' in want) {
      return !same(row[key], (want as Row).not);
    }
    if (want && typeof want === 'object' && !(want instanceof Date) && 'in' in want) {
      return ((want as Row).in as unknown[]).some((w) => same(row[key], w));
    }
    if (want && typeof want === 'object' && !(want instanceof Date) && 'lte' in want) {
      return row[key] instanceof Date && (row[key] as Date) <= ((want as Row).lte as Date);
    }
    return same(row[key], want);
  });
const pick = (row: Row | undefined, select?: Row) =>
  !row ? null : select ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]])) : { ...row };

// An in-memory database with the parts of Prisma the plan repository uses.
// One transaction runs at a time, as the plan row each billing decision
// locks first makes them for one organisation, and a failed one is rolled
// back. Hooks pause the next transaction before it starts, or once it holds
// the lock; failNext makes a later call to one method fail.
const memoryDb = () => {
  let tables: Record<string, Row[]> = {
    oursPlanSubscription: [], oursBillingSubscription: [], oursCheckoutReservation: [], oursBillingReview: [],
  };
  const unique: Record<string, string[]> = {
    oursPlanSubscription: ['organizationId'],
    oursBillingSubscription: ['paymentProvider', 'externalId'],
    oursCheckoutReservation: ['id'],
    oursBillingReview: ['paymentProvider', 'kind', 'reference'],
  };
  // the schema's defaults
  const defaults: Record<string, () => Row> = {
    oursPlanSubscription: () => ({
      paymentProvider: 'none',
      externalId: null,
      trialEndsAt: null,
      startedAt: new Date(),
      billingRevision: 0,
      closedAt: null,
      closingBy: null,
      closingUntil: null,
    }),
    oursBillingSubscription: () => ({
      terminal: false,
      endedAt: null,
      liveRevision: 0,
      endedRevision: null,
      latestEndedAt: null,
      decided: false,
    }),
    oursCheckoutReservation: () => ({
      sessionDigest: null,
      externalId: null,
      settledAt: null,
      outcome: null,
    }),
    oursBillingReview: () => ({ resolvedAt: null, resolution: null }),
  };
  const failures: { call: string; skip: number }[] = [];
  const fail = (call: string) => {
    if (failures[0]?.call === call && !failures[0].skip--) {
      failures.shift();
      throw new Error(`${call} failed`);
    }
  };
  const write = (row: Row, data: Row = {}) => Object.assign(row, data, { updatedAt: new Date() });
  const insert = (name: string, data: Row) => {
    const row = { id: randomUUID(), ...defaults[name](), createdAt: new Date(), ...data, updatedAt: new Date() };
    tables[name].push(row);
    return row;
  };
  const table = (name: string) => ({
    findUnique: async ({ where, select }: Query) => pick(tables[name].find((r) => matches(r, where)), select),
    findFirst: async ({ where, select }: Query) => pick(tables[name].find((r) => matches(r, where)), select),
    findMany: async ({ where, select }: Query) =>
      tables[name].filter((r) => matches(r, where)).map((r) => pick(r, select)!),
    count: async ({ where, take }: Query) => {
      const n = tables[name].filter((r) => matches(r, where)).length;
      return take === undefined ? n : Math.min(n, take);
    },
    upsert: async ({ where, create, update, select }: Query) => {
      const found = tables[name].find((r) => matches(r, where));
      return pick(found ? write(found, update) : insert(name, create!), select);
    },
    update: async ({ where, data, select }: Query) => {
      fail(`${name}.update`);
      const found = tables[name].find((r) => matches(r, where));
      if (!found) {
        throw Object.assign(new Error('Record to update not found.'), { code: 'P2025' });
      }
      return pick(write(found, data), select);
    },
    updateMany: async ({ where, data }: Query) => {
      fail(`${name}.updateMany`);
      const rows = tables[name].filter((r) => matches(r, where));
      rows.forEach((r) => write(r, data));
      return { count: rows.length };
    },
    createMany: async ({ data, skipDuplicates }: { data: Row[]; skipDuplicates?: boolean }) => {
      fail(`${name}.createMany`);
      let count = 0;
      for (const d of data) {
        if (tables[name].some((r) => unique[name].every((k) => same(r[k], d[k])))) {
          if (!skipDuplicates) {
            throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
          }
          continue;
        }
        insert(name, d);
        count++;
      }
      return { count };
    },
  });
  type BillingTransaction = Record<
    'oursPlanSubscription' | 'oursBillingSubscription' | 'oursCheckoutReservation' | 'oursBillingReview',
    ReturnType<typeof table>
  >;
  const hooks = { beforeLock: [] as (() => Promise<void>)[], whileLocked: [] as (() => Promise<void>)[] };
  let held: Promise<void> = Promise.resolve();
  const db = {
    oursPlanSubscription: table('oursPlanSubscription'),
    oursBillingSubscription: table('oursBillingSubscription'),
    oursCheckoutReservation: table('oursCheckoutReservation'),
    oursBillingReview: table('oursBillingReview'),
    // every business these tests name exists
    organization: { count: async () => 1 },
    // the plan screen's usage and fair-use lookups
    oursUsageCounter: { findMany: async () => [] as Row[] },
    oursAiUsage: { aggregate: async (): Promise<{ _sum: { costUsd: null } }> => ({ _sum: { costUsd: null } }) },
    $transaction: async <T>(run: (tx: BillingTransaction) => Promise<T>): Promise<T> => {
      await hooks.beforeLock.shift()?.();
      const turn = held.then(async () => {
        const before = structuredClone(tables);
        try {
          await hooks.whileLocked.shift()?.();
          return await run(db);
        } catch (e) {
          tables = before;
          throw e;
        }
      });
      held = turn.then(
        () => undefined,
        () => undefined
      );
      return turn;
    },
  };
  return {
    db,
    hooks,
    // skip: let that many calls through first
    failNext: (call: string, skip = 0) => failures.push({ call, skip }),
    plan: (orgId: string) => tables.oursPlanSubscription.find((r) => r.organizationId === orgId),
    billing: (externalId: string) => tables.oursBillingSubscription.filter((r) => r.externalId === externalId),
    // what a person is asked to look at (ours_billing_review)
    reviews: (orgId: string) => tables.oursBillingReview.filter((r) => r.organizationId === orgId),
    seed: (row: Row) => insert('oursPlanSubscription', row),
  };
};
type MemoryDb = ReturnType<typeof memoryDb>;

// A fresh PlanService and PlanRepository over the database: another process,
// or the same one after a restart
const plansOver = (store: MemoryDb) => {
  const model = { model: store.db } as never;
  return new PlanService(
    new PlanRepository(model, model, model, model),
    { getIntegrationsList: async (): Promise<unknown[]> => [] } as never
  );
};

const gate = () => {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
};

const starter = PAID_PLANS[0];
const growth = PAID_PLANS[1];
const at = (time: string, day = '01') => new Date(`2030-02-${day}T${time}.000Z`);
const seconds = (date: Date) => date.getTime() / 1000;

const subscription = paidSubscription;

const live = (orgId: string, externalId = 'sub_1', planKey = starter.key, billingAnchor?: Date): BillingUpdate => ({
  state: 'live',
  orgId,
  externalId,
  planKey,
  ...(billingAnchor ? { billingAnchor } : {}),
});
const ended = (orgId: string, endedAt: Date, terminal: boolean, externalId = 'sub_1'): BillingUpdate => ({
  state: 'ended',
  orgId,
  externalId,
  endedAt,
  terminal,
});

const WEBHOOK_SECRET = 'whsec_order_test';
const stripeOn = () =>
  Object.assign(process.env, {
    OURS_BILLING_MODE: 'stripe',
    OURS_STRIPE_SECRET_KEY: 'sk_test_x',
    OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  });
const stripeOff = () => {
  delete process.env.OURS_BILLING_MODE;
  delete process.env.OURS_STRIPE_SECRET_KEY;
  delete process.env.OURS_STRIPE_WEBHOOK_SECRET;
};
// a signed Stripe event, delivered to our webhook
const deliver = (plans: PlanService, type: string, object: Record<string, unknown>) => {
  const payload = JSON.stringify({ id: `evt_${randomUUID()}`, object: 'event', type, data: { object } });
  const header = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return plans.paymentWebhook('stripe', Buffer.from(payload), header);
};
// what Stripe's events carry: the subscription, or the checkout session
const subEvent = (id = 'sub_1', orgId = 'org-1') => ({ object: 'subscription', id, metadata: { organizationId: orgId } });
const checkoutEvent = (id = 'sub_1', orgId = 'org-1') => ({
  object: 'checkout.session',
  subscription: id,
  metadata: { organizationId: orgId },
});
const OK = { ok: true, retry: false };

// Stripe for one test: each subscription as Stripe has it now, changed by the
// test as it goes. Each read takes the next hold, if any: held 'before',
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
    set: (over: Record<string, unknown> = {}, plan = starter) => {
      const sub = subscription(over, plan);
      now.set(sub.id, sub);
    },
    hold: (when: 'before' | 'after') => {
      const reached = gate();
      const released = gate();
      holds.push({ when, reached: reached.open, released: released.opened });
      return { reached: reached.opened, release: released.open };
    },
  };
};

// pauses the next billing decision just before it takes the plan row, after
// Stripe was read: as if its process was slow to save it
const pauseSave = (store: MemoryDb) => {
  const reached = gate();
  const released = gate();
  store.hooks.beforeLock.push(async () => {
    reached.open();
    await released.opened;
  });
  return { reached: reached.opened, release: released.open };
};

let logs: { warn: ReturnType<typeof vi.spyOn>; error: ReturnType<typeof vi.spyOn> };
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // after every decision below, unless a test moves the clock itself
  vi.setSystemTime(at('11:00:00'));
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  logs = {
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  stripeOff();
});

describe('webhooks whose reads of Stripe overlap', () => {
  beforeEach(stripeOn);

  it('ends the plan when the cancellation finishes before the first confirmation is saved', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    await one.current('org-1');
    const stripe = fakeStripe();
    stripe.set({ billing_cycle_anchor: seconds(at('10:00:00')) });
    // checkout completes: Stripe says active, and the answer is slow to come back
    const slow = stripe.hold('after');
    const confirmation = deliver(one, 'checkout.session.completed', checkoutEvent());
    await slow.reached;
    // the owner cancels at once, and another process handles it
    vi.setSystemTime(at('10:00:30'));
    stripe.set({ status: 'canceled', ended_at: seconds(at('10:00:30')) });
    expect(await deliver(two, 'customer.subscription.deleted', subEvent())).toEqual(OK);
    // the plan was never on it, but the end is kept
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', paymentProvider: 'none', externalId: null });
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ state: 'ended', terminal: true })]);

    slow.release();
    // handled, so Stripe doesn't send it again: what it saw was kept, and
    // Stripe was read again rather than trusted
    expect(await confirmation).toEqual(OK);
    expect(stripe.reads).toHaveBeenCalledTimes(3);
    // as if they had arrived in order: started, then ended at the cancellation
    expect(store.plan('org-1')).toMatchObject({
      plan: 'trial',
      paymentProvider: 'stripe',
      externalId: 'sub_1',
      trialEndsAt: at('10:00:30'),
    });
    expect((await one.current('org-1')).status).toBe('ended');
    await expect(two.assertActive('org-1')).rejects.toMatchObject({
      status: 403,
      message: `Your plan ended on ${formatDay(at('10:00:30'))}. Choose a plan on Plan and usage to keep going.`,
    });
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('keeps the plan ended when an older renewal finishes after the cancellation', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    await one.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, at('10:00:00')));
    expect((await one.current('org-1')).status).toBe('active');
    vi.setSystemTime(at('10:01:00'));
    const stripe = fakeStripe();
    stripe.set({ status: 'past_due' });
    const slow = stripe.hold('after');
    const renewal = deliver(one, 'customer.subscription.updated', subEvent());
    await slow.reached;
    vi.setSystemTime(at('10:02:00'));
    stripe.set({ status: 'canceled', ended_at: seconds(at('10:02:00')) });
    expect(await deliver(two, 'customer.subscription.deleted', subEvent())).toEqual(OK);
    await expect(one.assertActive('org-1')).rejects.toMatchObject({ status: 403 });

    slow.release();
    expect(await renewal).toEqual(OK);
    expect((await two.current('org-1')).status).toBe('ended');
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: at('10:02:00'), externalId: 'sub_1' });
  });

  // The order of the reads decides, not when each started or the clocks of
  // the processes. Here A starts first but Stripe answers it last.
  it('applies a recovery that Stripe reported last, though its read started first', async () => {
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    await one.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, at('09:00:00')));
    const stripe = fakeStripe();
    const anchor = { billing_cycle_anchor: seconds(at('09:00:00')) };
    stripe.set({ ...anchor, status: 'unpaid' });
    vi.setSystemTime(at('11:00:00'));
    const late = stripe.hold('before');
    const a = deliver(one, 'customer.subscription.updated', subEvent());
    await late.reached;
    // B starts after A, in another process, and Stripe answers it at once
    vi.setSystemTime(at('11:00:30'));
    expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
    expect((await one.current('org-1')).status).toBe('ended');
    // the invoice is paid, then Stripe answers A
    stripe.set({ ...anchor, status: 'active' });
    late.release();
    expect(await a).toEqual(OK);
    expect((await two.current('org-1')).status).toBe('active');
    expect(store.plan('org-1')).toMatchObject({
      plan: starter.key,
      externalId: 'sub_1',
      trialEndsAt: null,
      startedAt: at('09:00:00'),
    });
    expect(logs.error).not.toHaveBeenCalled();
  });

  // The other way round: A is answered first and its answer comes back last,
  // and B's process has a clock behind A's.
  it('never applies an answer that comes back after a later one, whatever the clocks say', async () => {
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    await one.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, at('09:00:00')));
    const stripe = fakeStripe();
    stripe.set();
    vi.setSystemTime(at('11:00:00'));
    const slow = stripe.hold('after');
    const a = deliver(one, 'customer.subscription.updated', subEvent());
    await slow.reached;
    stripe.set({ status: 'unpaid' });
    vi.setSystemTime(at('10:59:00'));
    expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
    vi.setSystemTime(at('11:00:30'));
    slow.release();
    expect(await a).toEqual(OK);
    expect((await one.current('org-1')).status).toBe('ended');
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ state: 'ended', terminal: false })]);
  });

  it('ends as Stripe says last, whatever order many deliveries finish in', async () => {
    const histories = [
      [{ status: 'past_due' }, { status: 'unpaid' }, { status: 'active' }, { status: 'unpaid' }, { status: 'active' }],
      [{ status: 'unpaid' }, { status: 'active' }, { status: 'past_due' }, { status: 'canceled', ended_at: seconds(at('10:30:00')) }],
    ];
    const orders = [
      [0, 1, 2, 3, 4],
      [4, 3, 2, 1, 0],
      [2, 0, 4, 1, 3],
      [3, 1, 4, 0, 2],
    ];
    for (const [h, history] of histories.entries()) {
      for (const [o, order] of orders.entries()) {
        const orgId = `org-${h}-${o}`;
        const store = memoryDb();
        const processes = [plansOver(store), plansOver(store)];
        await processes[0].applyBillingUpdate('stripe', live(orgId));
        const stripe = fakeStripe();
        // each change is delivered, and Stripe answers each delivery at once
        // with what is true then, but the answers come back in this order
        const pending = [];
        for (const [n, change] of history.entries()) {
          stripe.set({ ...change, metadata: { organizationId: orgId } });
          const slow = stripe.hold('after');
          pending.push({ slow, done: deliver(processes[n % 2], 'customer.subscription.updated', subEvent('sub_1', orgId)) });
          await slow.reached;
        }
        for (const n of order.filter((n) => n < pending.length)) {
          pending[n].slow.release();
          const result = await pending[n].done;
          if (result.retry) {
            // Stripe sends it again later
            expect(await deliver(processes[0], 'customer.subscription.updated', subEvent('sub_1', orgId))).toEqual(OK);
          } else {
            expect(result).toEqual(OK);
          }
        }
        const last = history[history.length - 1].status;
        expect((await processes[1].current(orgId)).status).toBe(last === 'active' ? 'active' : 'ended');
        expect(store.billing('sub_1')).toHaveLength(1);
        stripe.reads.mockRestore();
      }
    }
  });

  it('asks Stripe to send the event again while billing keeps changing as it reads', async () => {
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    await one.applyBillingUpdate('stripe', live('org-1'));
    const stripe = fakeStripe();
    stripe.set({ status: 'unpaid' });
    const holds = Array.from({ length: WEBHOOK_READS }, () => stripe.hold('after'));
    const a = deliver(one, 'customer.subscription.updated', subEvent());
    for (const slow of holds) {
      await slow.reached;
      // another process saves a decision while each read is out
      await two.applyBillingUpdate('stripe', live('org-1'));
      slow.release();
    }
    // a bounded number of reads, then a retry rather than a guess
    expect(await a).toEqual({ ok: false, retry: true });
    expect(stripe.reads).toHaveBeenCalledTimes(WEBHOOK_READS);
    expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('billing kept changing while it was read'));
    expect((await one.current('org-1')).status).toBe('active');
    // Stripe sends it again: read once and applied
    expect(await deliver(one, 'customer.subscription.updated', subEvent())).toEqual(OK);
    expect(stripe.reads).toHaveBeenCalledTimes(WEBHOOK_READS + 1);
    expect((await one.current('org-1')).status).toBe('ended');
  });

  it('reads again when the event doesn’t name its organisation', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    const stripe = fakeStripe();
    stripe.set({}, growth);
    expect(
      await deliver(plans, 'checkout.session.completed', { object: 'checkout.session', subscription: 'sub_1' })
    ).toEqual(OK);
    // the first read only told us whose it is
    expect(stripe.reads).toHaveBeenCalledTimes(2);
    expect(store.plan('org-1')).toMatchObject({ plan: growth.key, externalId: 'sub_1' });
  });

  // The first read sees the new subscription live but can't be placed among
  // the organisation's decisions (the event names no organisation, or
  // another one), and the owner cancels while it is out: the next read sees
  // the end, which ends the free trial the subscription replaced, as if the
  // confirmation had been saved first. Whether or not another process saved
  // the cancellation in between.
  it('ends a free trial when a checkout is cancelled while a delivery not naming its organisation reads it', async () => {
    for (const named of [undefined, 'org-other']) {
      for (const savedBetween of [true, false]) {
        vi.setSystemTime(at('10:00:00'));
        const store = memoryDb();
        const [one, two] = [plansOver(store), plansOver(store)];
        await one.current('org-1');
        const stripe = fakeStripe();
        stripe.set({ billing_cycle_anchor: seconds(at('10:00:00')) });
        const slow = stripe.hold('after');
        const confirmation = deliver(one, 'checkout.session.completed', {
          object: 'checkout.session',
          subscription: 'sub_1',
          ...(named ? { metadata: { organizationId: named } } : {}),
        });
        await slow.reached;
        vi.setSystemTime(at('10:00:30'));
        stripe.set({ status: 'canceled', ended_at: seconds(at('10:00:30')) });
        if (savedBetween) {
          expect(await deliver(two, 'customer.subscription.deleted', subEvent())).toEqual(OK);
          expect((await two.current('org-1')).status).toBe('trial');
        }
        slow.release();
        expect(await confirmation).toEqual(OK);
        expect(stripe.reads).toHaveBeenCalledTimes(savedBetween ? 3 : 2);
        // never started: only the end it read is applied
        expect(store.plan('org-1')).toMatchObject({
          plan: 'trial',
          paymentProvider: 'stripe',
          externalId: 'sub_1',
          trialEndsAt: at('10:00:30'),
        });
        expect((await one.current('org-1')).status).toBe('ended');
        await expect(two.assertActive('org-1')).rejects.toMatchObject({ status: 403 });
        expect(store.billing('sub_1')).toEqual([
          expect.objectContaining({ organizationId: 'org-1', state: 'ended', terminal: true }),
        ]);
        // nothing for the organisation the event named
        expect(store.plan('org-other')).toBeUndefined();
        expect(logs.error).not.toHaveBeenCalled();
        stripe.reads.mockRestore();
      }
    }
  });

  it('asks for the event again, granting nothing, while the subscription’s organisation changes at every read', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    const stripe = fakeStripe();
    const holds = Array.from({ length: WEBHOOK_READS }, () => stripe.hold('before'));
    const confirmation = deliver(plans, 'checkout.session.completed', { object: 'checkout.session', subscription: 'sub_1' });
    for (const [n, hold] of holds.entries()) {
      await hold.reached;
      stripe.set({ metadata: { organizationId: `org-${n}` } });
      hold.release();
    }
    expect(await confirmation).toEqual({ ok: false, retry: true });
    expect(stripe.reads).toHaveBeenCalledTimes(WEBHOOK_READS);
    // no plan row or billing record for any of them
    for (let n = 0; n < WEBHOOK_READS; n++) {
      expect(store.plan(`org-${n}`)).toBeUndefined();
    }
    expect(store.billing('sub_1')).toEqual([]);
  });

  it('leaves a free trial as it was when an abandoned checkout expires', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.current('org-1');
    const planNow = () => {
      const { plan, paymentProvider, externalId, trialEndsAt, startedAt } = store.plan('org-1')!;
      return { plan, paymentProvider, externalId, trialEndsAt, startedAt };
    };
    const trial = planNow();
    const stripe = fakeStripe();
    // the payment never goes through: first read pending, then expired
    stripe.set({ status: 'incomplete' });
    const checkout = { object: 'checkout.session', subscription: 'sub_1' };
    expect(await deliver(plans, 'checkout.session.completed', checkout)).toEqual(OK);
    vi.setSystemTime(at('10:30:00'));
    stripe.set({ status: 'incomplete_expired', ended_at: seconds(at('10:30:00')) });
    expect(await deliver(plans, 'checkout.session.completed', checkout)).toEqual(OK);
    expect(await deliver(plans, 'customer.subscription.updated', subEvent())).toEqual(OK);
    expect(planNow()).toEqual(trial);
    expect((await plans.current('org-1')).status).toBe('trial');
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ state: 'ended', terminal: true })]);
  });

  it('changes nothing when a step fails, and asks Stripe to send the event again', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.applyBillingUpdate('stripe', live('org-1'));
    const revision = store.plan('org-1')!.billingRevision;
    const stripe = fakeStripe();
    stripe.set({ status: 'canceled', ended_at: seconds(at('10:00:00')) });
    // the plan row is taken and its revision moved, the end is kept, then
    // ending the plan fails
    store.failNext('oursPlanSubscription.update', 2);
    expect(await deliver(plans, 'customer.subscription.deleted', subEvent())).toEqual({ ok: false, retry: true });
    // all rolled back
    expect(store.plan('org-1')!.billingRevision).toBe(revision);
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ state: 'live' })]);
    expect((await plans.current('org-1')).status).toBe('active');
    expect(await deliver(plans, 'customer.subscription.deleted', subEvent())).toEqual(OK);
    expect((await plans.current('org-1')).status).toBe('ended');
    expect(store.plan('org-1')!.billingRevision).toBe((revision as number) + 1);
  });
});

describe('decisions read before another was saved', () => {
  const revision = (store: MemoryDb, orgId = 'org-1') => (store.plan(orgId)?.billingRevision as number) ?? 0;

  it('applies the one saved first and refuses the other, whatever their read times', async () => {
    for (const endFirst of [false, true]) {
      const store = memoryDb();
      const plans = plansOver(store);
      await plans.applyBillingUpdate('stripe', live('org-1'), at('10:00:00'));
      const from = revision(store);
      // read at the same revision and the same moment
      const both = [
        () => plans.applyBillingUpdate('stripe', live('org-1'), at('10:01:00'), from),
        () => plans.applyBillingUpdate('stripe', ended('org-1', at('10:01:00'), false), at('10:01:00'), from),
      ];
      const [first, second] = endFirst ? both.reverse() : both;
      expect(await first()).toMatchObject({ result: endFirst ? 'ended' : 'unchanged' });
      expect(await second()).toEqual({ result: 'stale' });
      expect((await plans.current('org-1')).status).toBe(endFirst ? 'ended' : 'active');
    }
  });

  it('applies a decision that waited for the lock after the one holding it', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.applyBillingUpdate('stripe', live('org-1'), at('10:00:00'));
    const holding = gate();
    const release = gate();
    store.hooks.whileLocked.push(async () => {
      holding.open();
      await release.opened;
    });
    const renewal = plans.applyBillingUpdate('stripe', live('org-1'), at('10:01:00'));
    await holding.opened;
    let finished = false;
    const end = plans.applyBillingUpdate('stripe', ended('org-1', at('10:02:00'), true), at('10:02:00')).then(() => {
      finished = true;
    });
    await new Promise((r) => setImmediate(r));
    expect(finished).toBe(false);
    release.open();
    await Promise.all([renewal, end]);
    expect((await plans.current('org-1')).status).toBe('ended');
  });

  it('refuses an older confirmation after an end, even when the provider gives no terminal flag', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.current('org-1');
    const from = revision(store);
    // the shape of an end decision before terminal existed
    const bare = { state: 'ended', orgId: 'org-1', externalId: 'sub_1', endedAt: at('10:00:30') } as BillingUpdate;
    await plans.applyBillingUpdate('stripe', bare, at('10:00:30'));
    // read before the end was saved, with a later clock
    expect(await plans.applyBillingUpdate('stripe', live('org-1'), at('10:05:00'), from)).toEqual({ result: 'stale' });
    expect((await plans.current('org-1')).status).toBe('ended');
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ state: 'ended', terminal: false })]);
  });

  it('keeps an end after a restart, against repeats and a confirmation read before it', async () => {
    const store = memoryDb();
    await plansOver(store).applyBillingUpdate('stripe', live('org-1'), at('10:00:00'));
    const before = revision(store);
    await plansOver(store).applyBillingUpdate('stripe', ended('org-1', at('10:02:00'), true), at('10:02:00'));
    // a new process: nothing remembered but the database
    const restarted = plansOver(store);
    expect(await restarted.applyBillingUpdate('stripe', live('org-1'), at('10:01:00'), before)).toEqual({ result: 'stale' });
    // a cancelled subscription never comes back, even read after the end
    expect(await restarted.applyBillingUpdate('stripe', live('org-1'), at('10:05:00'))).toEqual({ result: 'ended-before' });
    // the same end again, read later, doesn't move the date
    await restarted.applyBillingUpdate('stripe', ended('org-1', at('10:06:00'), true), at('10:06:00'));
    await restarted.applyBillingUpdate('stripe', ended('org-1', at('10:07:00'), false), at('10:07:00'));
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: at('10:02:00'), externalId: 'sub_1' });
    expect(store.billing('sub_1')).toEqual([
      expect.objectContaining({ state: 'ended', terminal: true, endedAt: at('10:02:00') }),
    ]);
    expect((await restarted.current('org-1')).status).toBe('ended');
  });
});

describe('subscriptions that can come back, and replacements', () => {
  const revision = (store: MemoryDb) => store.plan('org-1')!.billingRevision as number;

  it('lets an unpaid or paused subscription come back, and an older decision undo neither', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, at('09:00:00')), at('10:00:00'));
    const beforeUnpaid = revision(store);
    // unpaid: the plan stops
    await plans.applyBillingUpdate('stripe', ended('org-1', at('10:10:00'), false), at('10:10:00'));
    expect((await plans.current('org-1')).status).toBe('ended');
    // a confirmation read before it changes nothing
    await plans.applyBillingUpdate('stripe', live('org-1'), at('10:05:00'), beforeUnpaid);
    expect((await plans.current('org-1')).status).toBe('ended');
    const beforePaid = revision(store);
    // the invoice is paid: the plan comes back, on its billing date
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, at('09:00:00')), at('10:20:00'));
    expect((await plans.current('org-1')).status).toBe('active');
    expect(store.plan('org-1')).toMatchObject({ plan: starter.key, trialEndsAt: null, startedAt: at('09:00:00') });
    // the unpaid decision delivered again, read before the payment
    await plans.applyBillingUpdate('stripe', ended('org-1', at('10:15:00'), false), at('10:15:00'), beforePaid);
    expect((await plans.current('org-1')).status).toBe('active');
    // paused, then resumed
    await plans.applyBillingUpdate('stripe', ended('org-1', at('10:30:00'), false), at('10:30:00'));
    expect((await plans.current('org-1')).status).toBe('ended');
    await plans.applyBillingUpdate('stripe', live('org-1'), at('10:40:00'));
    expect((await plans.current('org-1')).status).toBe('active');
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ state: 'live', terminal: false, endedAt: null })]);
    // a plan coming back on its own subscription is no second payment
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('moves the plan on a newer price change, but not on an older one', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, at('09:00:00')), at('10:00:00'));
    const before = revision(store);
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', growth.key), at('10:02:00'));
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key), at('10:01:00'), before);
    expect(store.plan('org-1')).toMatchObject({ plan: growth.key, startedAt: at('09:00:00') });
  });

  it('keeps a replacement subscription when the old one ends or an old confirmation arrives late', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_old'), at('10:00:00'));
    const beforeNew = revision(store);
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_new', growth.key), at('10:02:00'));
    expect(logs.error).toHaveBeenCalledWith(expect.stringContaining('check for a double payment'));
    // a confirmation of the old one, read before the new one was confirmed
    expect(await plans.applyBillingUpdate('stripe', live('org-1', 'sub_old'), at('10:01:00'), beforeNew)).toEqual({
      result: 'stale',
    });
    expect(store.plan('org-1')).toMatchObject({ plan: growth.key, externalId: 'sub_new' });
    // the old one is cancelled, then a confirmation read before that arrives
    const beforeEnd = revision(store);
    await plans.applyBillingUpdate('stripe', ended('org-1', at('10:03:00'), true, 'sub_old'), at('10:03:00'));
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_old'), at('10:02:30'), beforeEnd);
    expect(store.plan('org-1')).toMatchObject({ plan: growth.key, externalId: 'sub_new', trialEndsAt: null });
    expect((await plans.current('org-1')).status).toBe('active');
  });

  // Confirm A, move to B, B ends, then A's first confirmation, read before B,
  // is saved: the plan stays ended, whether the late read is saved before or
  // after B's end and whatever its clock says.
  it('never gives an ended plan back to an older subscription read before its replacement', async () => {
    for (const savedAfterEnd of [true, false]) {
      for (const sameClock of [false, true]) {
        const store = memoryDb();
        const plans = plansOver(store);
        await plans.applyBillingUpdate('stripe', live('org-1', 'sub_A'), at('10:00:00'));
        // A's first confirmation is read here, and saved late
        const readA = revision(store);
        await plans.applyBillingUpdate('stripe', live('org-1', 'sub_B', growth.key), at('10:01:00'));
        const lateA = () =>
          plans.applyBillingUpdate('stripe', live('org-1', 'sub_A'), sameClock ? at('10:02:00') : at('10:00:30'), readA);
        let result: unknown;
        if (!savedAfterEnd) {
          result = await lateA();
          expect(store.plan('org-1')).toMatchObject({ plan: growth.key, externalId: 'sub_B' });
        }
        await plans.applyBillingUpdate('stripe', ended('org-1', at('10:02:00'), true, 'sub_B'), at('10:02:00'));
        if (savedAfterEnd) {
          result = await lateA();
        }
        expect(store.plan('org-1')).toMatchObject({ plan: 'trial', externalId: 'sub_B', trialEndsAt: at('10:02:00') });
        expect((await plans.current('org-1')).status).toBe('ended');
        expect(result).toEqual({ result: 'stale' });
      }
    }
  });

  it('gives the plan to the older subscription only when Stripe says it is live after the replacement ended', async () => {
    stripeOn();
    for (const stillPaying of [false, true]) {
      vi.setSystemTime(at('10:00:00'));
      const store = memoryDb();
      const [one, two] = [plansOver(store), plansOver(store)];
      const stripe = fakeStripe();
      stripe.set({ id: 'sub_A' });
      expect(await deliver(one, 'checkout.session.completed', checkoutEvent('sub_A'))).toEqual(OK);
      // a delivery about A reads it, live, and the answer is slow to come back
      const slow = stripe.hold('after');
      const lateA = deliver(two, 'customer.subscription.updated', subEvent('sub_A'));
      await slow.reached;
      if (!stillPaying) {
        // the owner cancels A and moves to B
        vi.setSystemTime(at('10:01:00'));
        stripe.set({ id: 'sub_A', status: 'canceled', ended_at: seconds(at('10:01:00')) });
        expect(await deliver(one, 'customer.subscription.deleted', subEvent('sub_A'))).toEqual(OK);
      }
      vi.setSystemTime(at('10:02:00'));
      stripe.set({ id: 'sub_B' }, growth);
      expect(await deliver(one, 'checkout.session.completed', checkoutEvent('sub_B'))).toEqual(OK);
      // only when A was never cancelled is this a second payment
      expect(logs.error).toHaveBeenCalledTimes(stillPaying ? 1 : 0);
      // B is cancelled
      vi.setSystemTime(at('10:03:00'));
      stripe.set({ id: 'sub_B', status: 'canceled', ended_at: seconds(at('10:03:00')) }, growth);
      expect(await deliver(one, 'customer.subscription.deleted', subEvent('sub_B'))).toEqual(OK);
      expect((await one.current('org-1')).status).toBe('ended');

      // A's late answer: read again, and only a live A gives the plan back
      slow.release();
      expect(await lateA).toEqual(OK);
      if (stillPaying) {
        expect(store.plan('org-1')).toMatchObject({ plan: starter.key, externalId: 'sub_A', trialEndsAt: null });
      } else {
        expect(store.plan('org-1')).toMatchObject({ plan: 'trial', externalId: 'sub_B', trialEndsAt: at('10:03:00') });
      }
      // an ended plan moving to a live subscription is no second payment
      expect(logs.error).toHaveBeenCalledTimes(stillPaying ? 1 : 0);
      logs.error.mockClear();
      stripe.reads.mockRestore();
    }
  });

  it('keeps each subscription with its own organisation', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.current('org-2');
    await Promise.all([
      plans.applyBillingUpdate('stripe', live('org-1', 'sub_a'), at('10:00:00')),
      plans.applyBillingUpdate('stripe', live('org-2', 'sub_b'), at('10:00:00')),
    ]);
    // the same subscription named for another organisation changes nothing
    await plans.applyBillingUpdate('stripe', ended('org-2', at('10:01:00'), true, 'sub_a'), at('10:01:00'));
    await plans.applyBillingUpdate('stripe', live('org-2', 'sub_a', growth.key), at('10:02:00'));
    expect(logs.error).toHaveBeenCalledWith(expect.stringContaining('sub_a belongs to another organisation'));
    expect(store.plan('org-1')).toMatchObject({ plan: starter.key, externalId: 'sub_a' });
    expect(store.plan('org-2')).toMatchObject({ plan: starter.key, externalId: 'sub_b' });
    // its own end only ends its own plan
    await plans.applyBillingUpdate('stripe', ended('org-1', at('10:03:00'), true, 'sub_a'), at('10:03:00'));
    expect((await plans.current('org-1')).status).toBe('ended');
    expect((await plans.current('org-2')).status).toBe('active');
    expect(store.billing('sub_a')).toEqual([expect.objectContaining({ organizationId: 'org-1', state: 'ended' })]);
  });
});

// Stripe dates a cancellation (ended_at); it keeps no date for becoming
// unpaid, so that end is dated when a delivery first read it. An end starts
// at the earliest date read after the subscription was last seen live.
describe('the date a plan ended', () => {
  beforeEach(stripeOn);
  // 23:50 on 01/02, and 00:10 on 02/02: different days in the message
  const unpaidAt = at('23:50:00');
  const cancelledAt = at('00:10:00', '02');

  const paying = async () => {
    vi.setSystemTime(at('09:00:00'));
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    await one.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, at('09:00:00')));
    return { store, one, two, stripe: fakeStripe() };
  };
  const cancel = async (plans: PlanService, stripe: ReturnType<typeof fakeStripe>) => {
    vi.setSystemTime(cancelledAt);
    stripe.set({ status: 'canceled', ended_at: seconds(cancelledAt) });
    expect(await deliver(plans, 'customer.subscription.deleted', subEvent())).toEqual(OK);
  };
  const endedOn = async (plans: PlanService) =>
    (await plans.assertActive('org-1').catch((e: Error) => e.message)) as string;

  it('is the same for unpaid then cancelled across midnight, whichever is saved first', async () => {
    // in order
    const inOrder = await paying();
    vi.setSystemTime(unpaidAt);
    inOrder.stripe.set({ status: 'unpaid' });
    expect(await deliver(inOrder.one, 'customer.subscription.updated', subEvent())).toEqual(OK);
    await cancel(inOrder.two, inOrder.stripe);

    // the unpaid read is saved only after the cancellation
    const late = await paying();
    vi.setSystemTime(unpaidAt);
    late.stripe.set({ status: 'unpaid' });
    const slow = pauseSave(late.store);
    const unpaid = deliver(late.one, 'customer.subscription.updated', subEvent());
    await slow.reached;
    await cancel(late.two, late.stripe);
    slow.release();
    expect(await unpaid).toEqual(OK);

    for (const { store, one } of [inOrder, late]) {
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: unpaidAt });
      expect(await endedOn(one)).toBe(
        `Your plan ended on ${formatDay(unpaidAt)}. Choose a plan on Plan and usage to keep going.`
      );
    }
    for (const { store } of [inOrder, late]) {
      expect(store.billing('sub_1')).toEqual([
        expect.objectContaining({ state: 'ended', terminal: true, endedAt: unpaidAt, latestEndedAt: cancelledAt }),
      ]);
    }
    expect(formatDay(unpaidAt, 'Europe/London')).not.toBe(formatDay(cancelledAt, 'Europe/London'));
  });

  it('is the cancellation when no delivery read it unpaid', async () => {
    // the unpaid delivery is first read after the cancellation: it never saw
    // the subscription unpaid, and Stripe keeps no date for it
    const { store, one, two, stripe } = await paying();
    await cancel(two, stripe);
    expect(await deliver(one, 'customer.subscription.updated', subEvent())).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({ trialEndsAt: cancelledAt });
  });

  it('never moves an end earlier for an unpaid read from before the plan came back', async () => {
    // unpaid at 23:50, paid at 00:05, cancelled at 00:10; the unpaid read is
    // saved last
    const { store, one, two, stripe } = await paying();
    vi.setSystemTime(unpaidAt);
    stripe.set({ status: 'unpaid' });
    const slow = pauseSave(store);
    const unpaid = deliver(one, 'customer.subscription.updated', subEvent());
    await slow.reached;
    vi.setSystemTime(at('00:05:00', '02'));
    stripe.set({ status: 'active' });
    expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
    await cancel(two, stripe);
    slow.release();
    expect(await unpaid).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: cancelledAt });
    expect(await endedOn(one)).toBe(
      `Your plan ended on ${formatDay(cancelledAt)}. Choose a plan on Plan and usage to keep going.`
    );
  });

  it('starts the end again when a read saved late shows the plan came back in between', async () => {
    // unpaid is saved at 23:50; a delivery reads it paid at 00:05 but saves
    // late, after the cancellation at 00:10
    const { store, one, two, stripe } = await paying();
    vi.setSystemTime(unpaidAt);
    stripe.set({ status: 'unpaid' });
    expect(await deliver(one, 'customer.subscription.updated', subEvent())).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({ trialEndsAt: unpaidAt });
    vi.setSystemTime(at('00:05:00', '02'));
    stripe.set({ status: 'active' });
    const slow = pauseSave(store);
    const paid = deliver(one, 'customer.subscription.updated', subEvent());
    await slow.reached;
    await cancel(two, stripe);
    slow.release();
    expect(await paid).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: cancelledAt });
    expect((await one.current('org-1')).status).toBe('ended');
  });

  // A delivery reads it paid for, and its answer is saved late, after the
  // unpaid (or paused) decision at 23:50: it isn't applied, and the same
  // delivery reads it again, still ended. The cancellation after midnight
  // joins that end.
  it('keeps the first end when a live read saved late is read again, then cancelled the next day', async () => {
    for (const why of ['unpaid', 'paused'] as const) {
      const { store, one, two, stripe } = await paying();
      stripe.set();
      const slow = stripe.hold('after');
      const late = deliver(one, 'customer.subscription.updated', subEvent());
      await slow.reached;
      vi.setSystemTime(unpaidAt);
      stripe.set(why === 'unpaid' ? { status: 'unpaid' } : { status: 'paused', trial_end: seconds(unpaidAt) });
      expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: unpaidAt });
      slow.release();
      expect(await late).toEqual(OK);
      expect(stripe.reads).toHaveBeenCalledTimes(3);
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: unpaidAt });
      await cancel(two, stripe);
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: unpaidAt });
      expect(await endedOn(one)).toBe(
        `Your plan ended on ${formatDay(unpaidAt)}. Choose a plan on Plan and usage to keep going.`
      );
      expect(store.billing('sub_1')).toEqual([
        expect.objectContaining({ state: 'ended', terminal: true, endedAt: unpaidAt, latestEndedAt: cancelledAt }),
      ]);
      stripe.reads.mockRestore();
    }
  });

  // The same, with the live read from one delivery and the read after it
  // from another: which came first can't be known, so recording the live
  // sighting advances billingRevision in sync with liveRevision. A read
  // started before the sighting must retry; a read started after it dates
  // the end, which the cancellation then joins.
  it('keeps the end a later decision dated, though a live read saved late can’t be placed before it', async () => {
    const store = memoryDb();
    const plans = plansOver(store);
    const revision = () => store.plan('org-1')!.billingRevision as number;
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, at('09:00:00')), at('09:00:00'));
    const first = revision();
    await plans.applyBillingUpdate('stripe', ended('org-1', unpaidAt, false), unpaidAt, first);
    const second = revision();
    // read live before the unpaid decision was saved, saved after it
    expect(await plans.applyBillingUpdate('stripe', live('org-1'), at('23:45:00'), first)).toEqual({ result: 'stale' });
    expect(revision()).toBe(second + 1);
    const stillUnpaid = at('23:52:00');
    // a read started before the live sighting can't slip through
    expect(await plans.applyBillingUpdate('stripe', ended('org-1', stillUnpaid, false), stillUnpaid, second)).toEqual({
      result: 'stale',
    });
    // read after the live sighting, seeing it still unpaid, dates the end
    expect(await plans.applyBillingUpdate('stripe', ended('org-1', stillUnpaid, false), stillUnpaid, revision())).toMatchObject({
      result: 'recorded',
    });
    await plans.applyBillingUpdate('stripe', ended('org-1', cancelledAt, true), cancelledAt, revision());
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: stillUnpaid });
    expect(formatDay(stillUnpaid, 'Europe/London')).toBe(formatDay(unpaidAt, 'Europe/London'));
  });

  // Short three-second window across London midnight: one old active read
  // started before both the non-terminal end and the terminal cancellation
  // returns after both. Without causal evidence of a recovery in between
  // (from <= endedRevision), it does not reset the end date to the
  // cancellation.
  it.each(['unpaid', 'paused'] as const)(
    'keeps the earlier end when an old live read started before both %s and cancellation returns last',
    async (kind) => {
      const hold = new Date('2030-05-21T22:59:59Z');
      const after = new Date('2030-05-21T23:00:01Z');
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      const store = memoryDb();
      const [one, two] = [plansOver(store), plansOver(store)];
      await one.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, new Date()));
      const stripe = fakeStripe();
      stripe.set();
      vi.setSystemTime(new Date('2030-05-21T22:59:58Z'));
      const slow = stripe.hold('after');
      const delayed = deliver(one, 'customer.subscription.updated', subEvent());
      await slow.reached;
      vi.setSystemTime(hold);
      stripe.set(kind === 'unpaid' ? { status: 'unpaid' } : { status: 'paused', trial_end: seconds(hold) });
      expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
      vi.setSystemTime(after);
      stripe.set({ status: 'canceled', ended_at: seconds(after) });
      expect(await deliver(two, 'customer.subscription.deleted', subEvent())).toEqual(OK);
      const beforeMessage = await endedOn(two);
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: hold });

      slow.release();
      expect(await delayed).toEqual(OK);
      expect(await deliver(two, 'customer.subscription.deleted', subEvent())).toEqual(OK);
      expect((await two.current('org-1')).status).toBe('ended');
      expect(await endedOn(two)).toBe(beforeMessage);
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: hold });
      expect(formatDay(hold, 'Europe/London')).not.toBe(formatDay(after, 'Europe/London'));
      expect(store.billing('sub_1')).toEqual([
        expect.objectContaining({ state: 'ended', terminal: true, endedAt: hold, latestEndedAt: after }),
      ]);
    }
  );

  it('keeps the earlier end even if the old live read arrives between cancellation and a delayed unpaid read', async () => {
    const hold = new Date('2030-05-21T22:59:59Z');
    const after = new Date('2030-05-21T23:00:01Z');
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, new Date('2030-05-21T10:00:00Z')));
    const from = store.plan('org-1')!.billingRevision as number;
    // cancellation commits first
    await plans.applyBillingUpdate('stripe', ended('org-1', after, true), after, from);
    const revAfterCancel = store.plan('org-1')!.billingRevision as number;
    // old active read started before both arrives before the unpaid read
    expect(await plans.applyBillingUpdate('stripe', live('org-1'), new Date('2030-05-21T22:59:58Z'), from)).toEqual({
      result: 'stale',
    });
    expect(store.plan('org-1')!.billingRevision).toBe(revAfterCancel);
    // delayed unpaid read from the same revision still moves the end back to hold
    expect(await plans.applyBillingUpdate('stripe', ended('org-1', hold, false), hold, from)).toEqual({
      result: 'stale',
    });
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: hold });
    expect(store.billing('sub_1')).toEqual([
      expect.objectContaining({ state: 'ended', terminal: true, endedAt: hold, latestEndedAt: after }),
    ]);
  });

  it('dates a new end after the plan really came back', async () => {
    const { store, one, two, stripe } = await paying();
    stripe.set();
    const slow = stripe.hold('after');
    const late = deliver(one, 'customer.subscription.updated', subEvent());
    await slow.reached;
    vi.setSystemTime(unpaidAt);
    stripe.set({ status: 'unpaid' });
    expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
    slow.release();
    expect(await late).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({ trialEndsAt: unpaidAt });
    // paid the next morning
    vi.setSystemTime(at('09:00:00', '02'));
    stripe.set();
    expect(await deliver(one, 'customer.subscription.updated', subEvent())).toEqual(OK);
    expect((await two.current('org-1')).status).toBe('active');
    // unpaid again two days later, then cancelled: a new end, on its own date
    const againAt = at('10:00:00', '04');
    vi.setSystemTime(againAt);
    stripe.set({ status: 'unpaid' });
    expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
    vi.setSystemTime(at('11:00:00', '04'));
    stripe.set({ status: 'canceled', ended_at: seconds(at('11:00:00', '04')) });
    expect(await deliver(one, 'customer.subscription.deleted', subEvent())).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: againAt });
    expect(await endedOn(one)).toBe(
      `Your plan ended on ${formatDay(againAt)}. Choose a plan on Plan and usage to keep going.`
    );
  });
});

// A paid-up read that can't be applied (the event names no organisation, or
// another one, or a decision is saved while it is out) is kept once, on its
// subscription's record for the organisation the subscription names. It never
// gives a plan, but an end of that subscription then ends the free trial it
// replaced, whatever happens to the rest of the delivery, and the same read is
// never counted twice when an end is dated.
describe('a paid-up read that couldn’t be applied', () => {
  beforeEach(stripeOn);
  const checkout = (named?: string) => ({
    object: 'checkout.session',
    subscription: 'sub_1',
    ...(named ? { metadata: { organizationId: named } } : {}),
  });
  const failing = () => Promise.reject(new Error('Stripe unavailable'));
  const planNow = (store: MemoryDb) => {
    const { plan, paymentProvider, externalId, trialEndsAt, startedAt, billingRevision } = store.plan('org-1')!;
    return { plan, paymentProvider, externalId, trialEndsAt, startedAt, billingRevision };
  };

  // Checkout completes during the free trial and the delivery reads the new
  // subscription live, but can't apply it. The owner cancels, and another
  // process saves the cancellation while each later read is out, so the
  // delivery asks Stripe to send it again; then only the end can be read.
  it.each([
    ['names no organisation', undefined, false],
    ['names another organisation', 'org-other', false],
    ['names its organisation while an abandoned checkout’s end is saved', 'org-1', true],
  ])('ends the free trial when a checkout delivery that %s keeps meeting the cancellation', async (_, named, abandoned) => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    await one.current('org-1');
    const stripe = fakeStripe();
    stripe.set({ billing_cycle_anchor: seconds(at('10:00:00')) });
    const first = stripe.hold('after');
    const confirmation = deliver(one, 'checkout.session.completed', checkout(named));
    await first.reached;
    if (abandoned) {
      stripe.set({ id: 'sub_2', status: 'incomplete_expired', ended_at: seconds(at('10:00:00')) });
      expect(await deliver(two, 'customer.subscription.updated', subEvent('sub_2'))).toEqual(OK);
      // a checkout never paid for leaves the free trial alone
      expect((await two.current('org-1')).status).toBe('trial');
    }
    vi.setSystemTime(at('10:08:00'));
    stripe.set({ status: 'canceled', ended_at: seconds(at('10:08:00')) });
    let slow = stripe.hold('after');
    first.release();
    for (let read = 1; read < WEBHOOK_READS; read++) {
      await slow.reached;
      expect(await deliver(two, 'customer.subscription.deleted', subEvent())).toEqual(OK);
      const out = slow;
      if (read + 1 < WEBHOOK_READS) {
        slow = stripe.hold('after');
      }
      out.release();
    }
    expect(await confirmation).toEqual({ ok: false, retry: true });
    // Stripe sends it again, and now only the end can be read
    expect(await deliver(two, 'checkout.session.completed', checkout(named))).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({
      plan: 'trial',
      paymentProvider: 'stripe',
      externalId: 'sub_1',
      trialEndsAt: at('10:08:00'),
    });
    expect((await one.current('org-1')).status).toBe('ended');
    await expect(two.assertActive('org-1')).rejects.toMatchObject({ status: 403 });
    expect(store.billing('sub_1')).toEqual([
      expect.objectContaining({ organizationId: 'org-1', state: 'ended', terminal: true }),
    ]);
    expect(store.plan('org-other')).toBeUndefined();
    expect(logs.error).not.toHaveBeenCalled();
  });

  // The read after the live one fails: what the live one saw was kept before
  // Stripe was read again
  it('ends the free trial when the read after a live one it couldn’t place fails', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    await one.current('org-1');
    const stripe = fakeStripe();
    stripe.set();
    const slow = stripe.hold('after');
    const confirmation = deliver(one, 'checkout.session.completed', checkout());
    await slow.reached;
    vi.setSystemTime(at('10:08:00'));
    stripe.set({ status: 'canceled', ended_at: seconds(at('10:08:00')) });
    expect(await deliver(two, 'customer.subscription.deleted', subEvent())).toEqual(OK);
    expect((await two.current('org-1')).status).toBe('trial');
    stripe.reads.mockImplementationOnce(failing);
    slow.release();
    expect(await confirmation).toEqual({ ok: false, retry: true });
    expect((await two.current('org-1')).status).toBe('ended');
    expect(await deliver(two, 'checkout.session.completed', checkout())).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({
      plan: 'trial',
      paymentProvider: 'stripe',
      externalId: 'sub_1',
      trialEndsAt: at('10:08:00'),
    });
    expect(store.billing('sub_1')).toEqual([
      expect.objectContaining({ organizationId: 'org-1', state: 'ended', terminal: true }),
    ]);
  });

  it('gives no plan for a read it kept, keeps nothing pending or unknown, and applies a later confirmation', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.current('org-1');
    const trial = planNow(store);
    const stripe = fakeStripe();
    // pending, then a price we don't know: neither is kept or advances billingRevision
    stripe.set({ status: 'incomplete' });
    expect(await deliver(plans, 'checkout.session.completed', checkout())).toEqual(OK);
    stripe.set({ items: { data: [{ id: 'si_1', price: { lookup_key: 'not_ours' } }] } });
    expect(await deliver(plans, 'checkout.session.completed', checkout())).toEqual(OK);
    expect(store.billing('sub_1')).toEqual([]);
    expect(planNow(store)).toEqual(trial);
    // paid up, and the next read fails: kept as seen live, so account
    // closure waits for it; billingRevision advances in sync with
    // liveRevision, while the plan itself stays on the free trial
    stripe.set();
    stripe.reads.mockImplementationOnce(stripe.reads.getMockImplementation()!).mockImplementationOnce(failing);
    expect(await deliver(plans, 'checkout.session.completed', checkout())).toEqual({ ok: false, retry: true });
    expect(planNow(store)).toEqual({ ...trial, billingRevision: (trial.billingRevision as number) + 1 });
    expect((await plans.current('org-1')).status).toBe('trial');
    expect(store.billing('sub_1')).toEqual([
      expect.objectContaining({ organizationId: 'org-1', state: 'live', terminal: false, liveRevision: 1 }),
    ]);
    // Stripe sends it again: the confirmation is applied as usual
    expect(await deliver(plans, 'checkout.session.completed', checkout())).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({ plan: starter.key, paymentProvider: 'stripe', externalId: 'sub_1', trialEndsAt: null });
    expect(store.billing('sub_1')).toHaveLength(1);
  });

  it('keeps nothing for a business whose subscription is on record for another', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const plans = plansOver(store);
    await plans.current('org-1');
    await plans.applyBillingUpdate('stripe', live('org-2'), at('09:00:00'));
    const revisionBefore = store.plan('org-1')!.billingRevision;
    const stripe = fakeStripe();
    stripe.set();
    stripe.reads.mockImplementationOnce(stripe.reads.getMockImplementation()!).mockImplementationOnce(failing);
    expect(await deliver(plans, 'checkout.session.completed', checkout())).toEqual({ ok: false, retry: true });
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ organizationId: 'org-2', state: 'live' })]);
    // blocked insert for another organisation's subscription never advances billingRevision
    expect(store.plan('org-1')!.billingRevision).toBe(revisionBefore);
    // its end, named for the business, leaves the free trial and revision alone
    stripe.set({ status: 'canceled', ended_at: seconds(at('10:00:00')) });
    expect(await deliver(plans, 'customer.subscription.deleted', subEvent())).toEqual(OK);
    expect(store.plan('org-1')).toMatchObject({
      plan: 'trial',
      paymentProvider: 'none',
      externalId: null,
      billingRevision: revisionBefore,
    });
    expect((await plans.current('org-1')).status).toBe('trial');
    expect(logs.error).toHaveBeenCalledWith(expect.stringContaining('sub_1 belongs to another organisation'));
  });

  // One delivery reads the paid subscription, and its answer is saved after
  // another process saved it unpaid (or paused) at 23:50 on 21/05 in London
  // (summer time). Its live sighting advances billingRevision in sync with
  // liveRevision, so its next read (and a cancellation after midnight) both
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
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      const store = memoryDb();
      const [one, two] = [plansOver(store), plansOver(store)];
      await one.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key, new Date()));
      const stripe = fakeStripe();
      stripe.set();
      const first = stripe.hold('after');
      const late = deliver(one, 'customer.subscription.updated', subEvent());
      await first.reached;
      vi.setSystemTime(firstEnd);
      stripe.set(why === 'unpaid' ? { status: 'unpaid' } : { status: 'paused', trial_end: seconds(firstEnd) });
      expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
      vi.setSystemTime(again);
      // let Read #1's stale save run, then pause Read #2 just before it saves
      // so an unpaid read already holds its pre-midnight date when the clock moves
      store.hooks.beforeLock.push(async () => undefined);
      const second = pauseSave(store);
      first.release();
      await second.reached;
      expect(store.billing('sub_1')[0].liveRevision as number).toBeLessThanOrEqual(
        store.plan('org-1')!.billingRevision as number
      );
      if (repeated) {
        expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
      }
      vi.setSystemTime(cancelledAt);
      stripe.set({ status: 'canceled', ended_at: seconds(cancelledAt) });
      if (cancelledBetween) {
        expect(await deliver(two, 'customer.subscription.deleted', subEvent())).toEqual(OK);
      }
      second.release();
      expect(await late).toEqual(OK);
      expect(await deliver(two, 'customer.subscription.deleted', subEvent())).toEqual(OK);
      // an unpaid read dates its end when it is read; a paused one when its
      // trial ran out
      const endsOn = why === 'unpaid' ? again : firstEnd;
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', externalId: 'sub_1', trialEndsAt: endsOn });
      expect(formatDay(endsOn, 'Europe/London')).toBe(formatDay(firstEnd, 'Europe/London'));
      expect(formatDay(cancelledAt, 'Europe/London')).not.toBe(formatDay(firstEnd, 'Europe/London'));
      await expect(one.assertActive('org-1')).rejects.toMatchObject({
        status: 403,
        message: `Your plan ended on ${formatDay(firstEnd)}. Choose a plan on Plan and usage to keep going.`,
      });
      expect(store.billing('sub_1')).toEqual([
        expect.objectContaining({ state: 'ended', terminal: true, endedAt: endsOn, latestEndedAt: cancelledAt }),
      ]);
    }
  );

  // An in-flight unpaid read was read before a live recovery sighting was
  // saved (either a discovery delivery without organisation metadata, or a
  // fully identified delivery started at an earlier revision). Even when the
  // recovery's follow-up read is interrupted (500), advancing billingRevision
  // with the sighting forces the earlier unpaid read to retry and restore
  // access immediately without waiting for Stripe to redeliver.
  it.each([
    ['missing metadata', false],
    ['missing metadata', true],
    ['fully identified', false],
    ['fully identified', true],
  ] as const)(
    'forces an in-flight unpaid read to retry after a live recovery sighting (%s, interrupted: %s)',
    async (mode, interrupted) => {
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      const store = memoryDb();
      const [one, two] = [plansOver(store), plansOver(store)];
      const stripe = fakeStripe();
      stripe.set({ billing_cycle_anchor: seconds(new Date()) });
      expect(await deliver(one, 'checkout.session.completed', checkout('org-1'))).toEqual(OK);

      let preRecovery: ReturnType<typeof stripe.hold> | undefined;
      let recovery: Promise<{ ok: boolean; retry: boolean }> | undefined;
      if (mode === 'fully identified') {
        preRecovery = stripe.hold('before');
        recovery = deliver(two, 'customer.subscription.updated', subEvent());
        await preRecovery.reached;
      }

      vi.setSystemTime(new Date('2030-05-21T22:50:00Z'));
      stripe.set({ status: 'unpaid' });
      expect(await deliver(one, 'customer.subscription.updated', subEvent())).toEqual(OK);
      expect((await one.current('org-1')).status).toBe('ended');

      vi.setSystemTime(new Date('2030-05-21T22:52:00Z'));
      const holdUnpaid = pauseSave(store);
      const inFlightUnpaid = deliver(one, 'customer.subscription.updated', subEvent());
      await holdUnpaid.reached;

      vi.setSystemTime(new Date('2030-05-21T22:55:00Z'));
      stripe.set({ status: 'active' });
      let recoveryResult: { ok: boolean; retry: boolean };
      if (mode === 'missing metadata') {
        if (interrupted) {
          const ordinary = stripe.reads.getMockImplementation()!;
          stripe.reads.mockImplementationOnce(ordinary).mockImplementationOnce(failing);
        }
        recoveryResult = await deliver(two, 'checkout.session.completed', checkout());
      } else {
        if (interrupted) {
          stripe.reads.mockImplementationOnce(failing);
        }
        preRecovery!.release();
        recoveryResult = await recovery!;
      }

      expect(recoveryResult).toEqual(interrupted ? { ok: false, retry: true } : OK);
      const revAfterSighting = store.plan('org-1')!.billingRevision as number;
      const subAfterSighting = store.billing('sub_1')[0];
      expect(subAfterSighting.liveRevision as number).toBeLessThanOrEqual(revAfterSighting);
      if (interrupted) {
        // sighting never grants access by itself
        expect((await two.current('org-1')).status).toBe('ended');
      }

      holdUnpaid.release();
      expect(await inFlightUnpaid).toEqual(OK);
      expect((await two.current('org-1')).status).toBe('active');
      await expect(two.assertActive('org-1')).resolves.toBeUndefined();
      expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
      expect((await two.current('org-1')).status).toBe('active');
    }
  );

  // Known active path: subscription is already recorded live, an unpaid read
  // is paused in flight, the owner pays and an interrupted discovery sighting
  // records the live read. Advancing billingRevision forces the paused unpaid
  // read to retry instead of locking out the paying owner.
  it('forces an in-flight unpaid read to retry after an interrupted live discovery on a known active subscription', async () => {
    vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    const stripe = fakeStripe();
    stripe.set({ billing_cycle_anchor: seconds(new Date()) });
    expect(await deliver(one, 'checkout.session.completed', checkout('org-1'))).toEqual(OK);
    const revBefore = store.plan('org-1')!.billingRevision as number;

    vi.setSystemTime(new Date('2030-05-21T22:50:00Z'));
    stripe.set({ status: 'unpaid' });
    const holdUnpaid = pauseSave(store);
    const inFlightUnpaid = deliver(one, 'customer.subscription.updated', subEvent());
    await holdUnpaid.reached;

    vi.setSystemTime(new Date('2030-05-21T22:55:00Z'));
    stripe.set({ status: 'active' });
    const ordinary = stripe.reads.getMockImplementation()!;
    stripe.reads.mockImplementationOnce(ordinary).mockImplementationOnce(failing);
    expect(await deliver(two, 'checkout.session.completed', checkout())).toEqual({ ok: false, retry: true });
    expect(store.plan('org-1')!.billingRevision).toBe(revBefore + 1);
    expect(store.billing('sub_1')[0].liveRevision).toBe(revBefore + 1);

    holdUnpaid.release();
    expect(await inFlightUnpaid).toEqual(OK);
    expect((await two.current('org-1')).status).toBe('active');
    await expect(two.assertActive('org-1')).resolves.toBeUndefined();
  });

  it('does not advance billingRevision for an unsupported price or when a sighting transaction rolls back', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const model = { model: store.db } as never;
    const repo = new PlanRepository(model, model, model, model);
    const plans = new PlanService(repo, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
    await plans.current('org-1');

    // unsupported price passed directly to billingRevision leaves everything untouched
    const rev = await repo.billingRevision('org-1', {
      paymentProvider: 'stripe',
      update: { state: 'live', orgId: 'org-1', externalId: 'sub_1', planKey: 'stripe price not_ours' },
      observedAt: at('10:00:00'),
    });
    expect(rev).toBe(0);
    expect(store.plan('org-1')!.billingRevision).toBe(0);
    expect(store.billing('sub_1')).toEqual([]);

    // failure when syncing billingRevision inside billingRevision rolls back the inserted record
    const stripe = fakeStripe();
    stripe.set();
    store.failNext('oursPlanSubscription.update', 0);
    expect(await deliver(plans, 'checkout.session.completed', checkout())).toEqual({ ok: false, retry: true });
    expect(store.plan('org-1')!.billingRevision).toBe(0);
    expect(store.billing('sub_1')).toEqual([]);

    // failure when syncing billingRevision inside stale applyBillingUpdate rolls back the sighting
    await plans.applyBillingUpdate('stripe', live('org-1'), at('10:01:00'));
    const from = store.plan('org-1')!.billingRevision as number;
    await plans.applyBillingUpdate('stripe', ended('org-1', at('10:02:00'), false), at('10:02:00'), from);
    const beforeRollback = {
      billingRevision: store.plan('org-1')!.billingRevision,
      sub: { ...store.billing('sub_1')[0] },
    };
    store.failNext('oursPlanSubscription.update', 1);
    await expect(plans.applyBillingUpdate('stripe', live('org-1'), at('10:03:00'), from)).rejects.toThrow(
      'oursPlanSubscription.update failed'
    );
    expect(store.plan('org-1')!.billingRevision).toBe(beforeRollback.billingRevision);
    expect(store.billing('sub_1')[0]).toMatchObject({
      liveRevision: beforeRollback.sub.liveRevision,
      endedRevision: beforeRollback.sub.endedRevision,
    });
  });

  it('avoids a storm of concurrent stale live reads invalidating each other into 500s', async () => {
    vi.setSystemTime(at('10:00:00'));
    // 3 concurrent checkout/live deliveries on an already-live subscription
    {
      const store = memoryDb();
      const [one, two, three] = [plansOver(store), plansOver(store), plansOver(store)];
      await one.current('org-1');
      const stripe = fakeStripe();
      stripe.set();
      const [h1, h2, h3] = [stripe.hold('after'), stripe.hold('after'), stripe.hold('after')];
      const a = deliver(one, 'checkout.session.completed', checkout('org-1'));
      await h1.reached;
      const b = deliver(two, 'customer.subscription.created', subEvent());
      await h2.reached;
      const c = deliver(three, 'customer.subscription.updated', subEvent());
      await h3.reached;

      h1.release();
      expect(await a).toEqual(OK);
      expect(store.plan('org-1')!.billingRevision).toBe(1);

      const b2 = stripe.hold('after');
      const c2 = stripe.hold('after');
      h2.release();
      await b2.reached;
      h3.release();
      await c2.reached;
      // both stale live sightings advanced billingRevision in sync with liveRevision
      expect(store.plan('org-1')!.billingRevision).toBe(3);
      expect(store.billing('sub_1')[0].liveRevision).toBe(3);

      // releasing both retries together still coalesces cleanly with no 500s
      b2.release();
      c2.release();
      expect(await Promise.all([b, c])).toEqual([OK, OK]);
      expect(stripe.reads).toHaveBeenCalledTimes(5);
      expect((await one.current('org-1')).status).toBe('active');
      stripe.reads.mockRestore();
    }

    // 2 concurrent stale live recoveries after unpaid do not livelock each other
    {
      const store = memoryDb();
      const [one, two, three] = [plansOver(store), plansOver(store), plansOver(store)];
      await one.applyBillingUpdate('stripe', live('org-1'), at('09:00:00'));
      const stripe = fakeStripe();
      stripe.set();
      const hB = stripe.hold('before');
      const b = deliver(two, 'customer.subscription.updated', subEvent());
      await hB.reached;
      const hC = stripe.hold('before');
      const c = deliver(three, 'customer.subscription.updated', subEvent());
      await hC.reached;

      stripe.set({ status: 'unpaid' });
      expect(await deliver(one, 'customer.subscription.updated', subEvent())).toEqual(OK);
      expect((await one.current('org-1')).status).toBe('ended');

      stripe.set({ status: 'active' });
      const b2 = stripe.hold('after');
      hB.release();
      await b2.reached;
      const c2 = stripe.hold('after');
      hC.release();
      await c2.reached;
      // first stale sighting bumped 2 -> 3; second saw the sighting already at 3
      expect(store.plan('org-1')!.billingRevision).toBe(3);

      b2.release();
      expect(await b).toEqual(OK);
      expect((await one.current('org-1')).status).toBe('active');
      c2.release();
      expect(await c).toEqual(OK);
      expect((await one.current('org-1')).status).toBe('active');
      expect(stripe.reads).toHaveBeenCalledTimes(5);
      stripe.reads.mockRestore();
    }
  });

  // A second live renewal refreshed the same subscription so liveRevision
  // matches billingRevision. An unpaid read starts after that renewal and
  // pauses, then the owner pays and an earlier in-flight live read returns
  // active before its mandatory second read fails. Recording the live
  // sighting must still advance billingRevision and liveRevision together so
  // the paused unpaid read retries instead of revoking access.
  it.each([false, true])(
    'forces an in-flight unpaid read to retry after a live renewal and a stale recovery read (interrupted: %s)',
    async (interrupted) => {
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      const store = memoryDb();
      const [one, two] = [plansOver(store), plansOver(store)];
      const stripe = fakeStripe();
      stripe.set({ billing_cycle_anchor: seconds(new Date()) });
      expect(await deliver(one, 'checkout.session.completed', checkout('org-1'))).toEqual(OK);

      const preRecovery = stripe.hold('before');
      const recovery = deliver(two, 'customer.subscription.updated', subEvent());
      await preRecovery.reached;

      // second live renewal leaves this subscription live at the current revision
      vi.setSystemTime(new Date('2030-05-21T10:00:01Z'));
      stripe.set();
      expect(await deliver(one, 'customer.subscription.updated', subEvent())).toEqual(OK);
      expect(store.plan('org-1')!.billingRevision).toBe(2);
      expect(store.billing('sub_1')[0]).toMatchObject({ state: 'live', liveRevision: 2 });

      vi.setSystemTime(new Date('2030-05-21T10:00:02Z'));
      stripe.set({ status: 'unpaid' });
      const holdUnpaid = pauseSave(store);
      const inFlightUnpaid = deliver(one, 'customer.subscription.updated', subEvent());
      let recoveryResult: { ok: boolean; retry: boolean } | undefined;
      try {
        await holdUnpaid.reached;
        vi.setSystemTime(new Date('2030-05-21T10:00:03Z'));
        stripe.set({ status: 'active' });
        if (interrupted) {
          stripe.reads.mockImplementationOnce(failing);
        }
        preRecovery.release();
        recoveryResult = await recovery;
        expect(recoveryResult).toEqual(interrupted ? { ok: false, retry: true } : OK);
        expect(store.plan('org-1')!.billingRevision).toBe(interrupted ? 3 : 4);
        expect(store.billing('sub_1')[0]).toMatchObject({
          state: 'live',
          liveRevision: interrupted ? 3 : 4,
        });
      } finally {
        preRecovery.release();
        holdUnpaid.release();
      }

      expect(await inFlightUnpaid).toEqual(OK);
      expect((await two.current('org-1')).status).toBe('active');
      await expect(two.assertActive('org-1')).resolves.toBeUndefined();
      expect(await deliver(two, 'customer.subscription.updated', subEvent())).toEqual(OK);
      expect((await two.current('org-1')).status).toBe('active');
    }
  );

  it('never coalesces a retried live read across a plan change, replacement, end, tentative end, or unconfirmed business', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const model = { model: store.db } as never;
    const repo = new PlanRepository(model, model, model, model);
    const plans = new PlanService(repo, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);

    // unconfirmed business without a plan row gets no plan row or billing record
    expect(
      await repo.billingRevision('org-unconfirmed', {
        paymentProvider: 'stripe',
        update: { state: 'live', orgId: 'org-unconfirmed', externalId: 'sub_unconfirmed', planKey: starter.key },
        observedAt: at('10:00:00'),
      })
    ).toBe(0);
    expect(store.plan('org-unconfirmed')).toBeUndefined();
    expect(store.billing('sub_unconfirmed')).toEqual([]);

    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key), at('10:00:00'));
    const rev1 = store.plan('org-1')!.billingRevision as number;

    // plan upgrade to growth: retried starter read must stay stale and never downgrade
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', growth.key), at('10:01:00'));
    expect(await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key), at('10:01:30'), rev1, true)).toEqual({
      result: 'stale',
    });
    expect(store.plan('org-1')).toMatchObject({ plan: growth.key, externalId: 'sub_1' });

    // tentative end on live record: retried live read must not coalesce past
    // it, and an outdated live read (from <= endedRevision) must preserve the
    // tentative end while advancing revisions until a fresh live read proves
    // recovery
    const beforeOther = store.plan('org-1')!.billingRevision as number;
    await plans.applyBillingUpdate('stripe', ended('org-1', at('10:02:00'), true, 'sub_other'), at('10:02:00'));
    expect(await plans.applyBillingUpdate('stripe', ended('org-1', at('10:02:00'), false, 'sub_1'), at('10:02:00'), beforeOther)).toEqual({
      result: 'stale',
    });
    expect(store.billing('sub_1')[0]).toMatchObject({ state: 'live', endedAt: at('10:02:00'), endedRevision: beforeOther + 1 });
    expect(await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', growth.key), at('10:02:30'), beforeOther, true)).toEqual({
      result: 'stale',
    });
    expect(store.plan('org-1')!.billingRevision).toBe(beforeOther + 2);
    expect(store.billing('sub_1')[0]).toMatchObject({
      state: 'live',
      liveRevision: beforeOther + 2,
      endedAt: at('10:02:00'),
      endedRevision: beforeOther + 1,
    });
    // a fresh consistent live read after the tentative evidence clears it
    expect(
      await plans.applyBillingUpdate(
        'stripe',
        live('org-1', 'sub_1', growth.key),
        at('10:02:30'),
        store.plan('org-1')!.billingRevision as number
      )
    ).toEqual({ result: 'unchanged' });
    expect(store.billing('sub_1')[0]).toMatchObject({ state: 'live', endedAt: null, endedRevision: null });

    // ended plan: retried live read must never grant stale access
    const beforeEnd = store.plan('org-1')!.billingRevision as number;
    await plans.applyBillingUpdate('stripe', ended('org-1', at('10:03:00'), false, 'sub_1'), at('10:03:00'));
    expect(await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', growth.key), at('10:03:30'), beforeEnd, true)).toEqual({
      result: 'stale',
    });
    // The clock is frozen at 10:00. Check access after the 10:03 end
    // and the late 10:03:30 reply, using the same clock as the decisions.
    const afterRetry = await plans.current('org-1', at('10:03:30'));
    expect(afterRetry.row.trialEndsAt).toEqual(at('10:03:00'));
    expect(afterRetry.status).toBe('ended');

    // replacement subscription: retried old subscription read stays stale
    await plans.applyBillingUpdate('stripe', live('org-1', 'sub_2', growth.key), at('10:04:00'));
    expect(await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', growth.key), at('10:04:30'), beforeEnd, true)).toEqual({
      result: 'stale',
    });
    expect(store.plan('org-1')).toMatchObject({ plan: growth.key, externalId: 'sub_2' });
  });

  // With account closure (12/12/2026): only a repeat of a decision already
  // applied coalesces, never a paid-up read that was only kept, so a retry
  // can't settle a completed payment page; and a business closure has taken
  // never coalesces. billingRevision moves once per decision.
  it('coalesces a retried live read only into a decision already applied, and never for a closed business', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const model = { model: store.db } as never;
    const repo = new PlanRepository(model, model, model, model);
    const plans = new PlanService(repo, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
    const page = () =>
      store.db.oursCheckoutReservation.findFirst({ where: { id: 'page-1' }, select: { settledAt: true, outcome: true } });

    // a plan from before billing records were kept, a payment page that
    // completed with its subscription, and a paid-up read of it kept but
    // never applied
    await plans.current('org-1');
    expect(await repo.setPlan('org-1', starter.key, 'stripe', 'sub_1')).toBe(true);
    await store.db.oursCheckoutReservation.createMany({
      data: [{ id: 'page-1', organizationId: 'org-1', paymentProvider: 'stripe', sessionDigest: 'digest-1', externalId: 'sub_1' }],
    });
    expect(
      await repo.billingRevision('org-1', {
        paymentProvider: 'stripe',
        update: { state: 'live', orgId: 'org-1', externalId: 'sub_1', planKey: starter.key },
        observedAt: at('10:00:00'),
      })
    ).toBe(1);
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ state: 'live', liveRevision: 1, decided: false })]);

    // a retried read from before it doesn't coalesce into that sighting
    expect(await plans.applyBillingUpdate('stripe', live('org-1'), at('10:00:01'), 0, true)).toEqual({ result: 'stale' });
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ liveRevision: 2, decided: false })]);
    expect(await page()).toEqual({ settledAt: null, outcome: null });

    // a read at the current revision is the decision, and settles the page
    expect(await plans.applyBillingUpdate('stripe', live('org-1'), at('10:00:02'), 2)).toEqual({
      result: 'unchanged',
      pages: ['page-1'],
    });
    expect(store.plan('org-1')!.billingRevision).toBe(3);
    expect(await page()).toMatchObject({ outcome: 'completed' });

    // a retried read now repeats that decision, moving billingRevision once
    expect(await plans.applyBillingUpdate('stripe', live('org-1'), at('10:00:03'), 0, true)).toEqual({ result: 'unchanged' });
    expect(store.plan('org-1')!.billingRevision).toBe(4);
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ liveRevision: 4, decided: true })]);

    // once account closure has taken the business, the same retry stays
    // stale, and a read at the current revision is refused as closed
    store.plan('org-1')!.closedAt = at('10:00:04');
    expect(await plans.applyBillingUpdate('stripe', live('org-1'), at('10:00:05'), 0, true)).toEqual({ result: 'stale' });
    const now = store.plan('org-1')!.billingRevision as number;
    expect(await plans.applyBillingUpdate('stripe', live('org-1'), at('10:00:06'), now)).toEqual({ result: 'closed' });
    expect(store.plan('org-1')!.billingRevision).toBe(now + 1);
  });

  // Subscription A is paused or unpaid before London midnight, then cancelled
  // after midnight. When unrelated subscription B expires between A's first
  // read and its save, A's earlier end date is kept as tentative evidence on
  // the still-live record (never revoking access on a stale read alone) so
  // the following cancellation still ends on 21/05/2030.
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
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      const store = memoryDb();
      const [one, two] = [plansOver(store), plansOver(store)];
      const stripe = fakeStripe();
      stripe.set({ id: 'sub_A', billing_cycle_anchor: seconds(new Date()) });
      expect(await deliver(one, 'checkout.session.completed', checkoutEvent('sub_A'))).toEqual(OK);
      const revBefore = store.plan('org-1')!.billingRevision as number;

      vi.setSystemTime(beforeMidnight);
      stripe.set(
        why === 'paused'
          ? { id: 'sub_A', status: 'paused', trial_end: seconds(pausedAt) }
          : { id: 'sub_A', status: 'unpaid' }
      );
      stripe.set({ id: 'sub_B', status: 'incomplete_expired', ended_at: seconds(beforeMidnight) });

      if (otherFirst) {
        const holdA = pauseSave(store);
        const subADelivery = deliver(one, 'customer.subscription.updated', subEvent('sub_A'));
        let secondRead: ReturnType<typeof stripe.hold> | undefined;
        try {
          await holdA.reached;
          expect(await deliver(two, 'customer.subscription.updated', subEvent('sub_B'))).toEqual(OK);
          expect(store.plan('org-1')!.billingRevision).toBeGreaterThan(revBefore);
          secondRead = stripe.hold('before');
          holdA.release();
          await secondRead.reached;
          // stale end keeps tentative date without revoking access or marking ended
          expect(store.plan('org-1')).toMatchObject({ plan: starter.key, externalId: 'sub_A', trialEndsAt: null });
          expect((await two.current('org-1')).status).toBe('active');
          expect(store.billing('sub_A')).toEqual([
            expect.objectContaining({ state: 'live', terminal: false, endedAt: expectedEnd }),
          ]);
          vi.setSystemTime(afterMidnight);
          stripe.set({ id: 'sub_A', status: 'canceled', ended_at: seconds(afterMidnight) });
        } finally {
          holdA.release();
          secondRead?.release();
        }
        expect(await subADelivery).toEqual(OK);
      } else {
        expect(await deliver(one, 'customer.subscription.updated', subEvent('sub_A'))).toEqual(OK);
        expect(await deliver(two, 'customer.subscription.updated', subEvent('sub_B'))).toEqual(OK);
        expect(store.plan('org-1')!.billingRevision).toBeGreaterThan(revBefore);
        expect(store.plan('org-1')!.trialEndsAt).toEqual(expectedEnd);
        vi.setSystemTime(afterMidnight);
        stripe.set({ id: 'sub_A', status: 'canceled', ended_at: seconds(afterMidnight) });
      }

      expect(await deliver(two, 'customer.subscription.deleted', subEvent('sub_A'))).toEqual(OK);
      expect((await two.current('org-1')).status).toBe('ended');
      await expect(two.assertActive('org-1')).rejects.toMatchObject({ status: 403 });
      expect(store.billing('sub_A')).toEqual([
        expect.objectContaining({ state: 'ended', terminal: true, endedAt: expectedEnd, latestEndedAt: afterMidnight }),
      ]);
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', externalId: 'sub_A', trialEndsAt: expectedEnd });
      expect(formatDay(expectedEnd, 'Europe/London')).toBe('21/05/2030');
      expect(formatDay(afterMidnight, 'Europe/London')).toBe('22/05/2030');
    }
  );

  it('clears tentative end evidence on real recovery and never lets a stale cancellation harm access', async () => {
    const beforeMidnight = new Date('2030-05-21T22:59:59Z');
    const recoveredAt = new Date('2030-05-21T23:00:01Z');
    const laterCancel = new Date('2030-05-22T10:00:00Z');
    vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
    const store = memoryDb();
    const [one, two] = [plansOver(store), plansOver(store)];
    const stripe = fakeStripe();
    stripe.set({ id: 'sub_A', billing_cycle_anchor: seconds(new Date()) });
    expect(await deliver(one, 'checkout.session.completed', checkoutEvent('sub_A'))).toEqual(OK);

    // briefly unpaid before midnight while unrelated sub_B expires first, then recovered
    vi.setSystemTime(beforeMidnight);
    stripe.set({ id: 'sub_A', status: 'unpaid' });
    stripe.set({ id: 'sub_B', status: 'incomplete_expired', ended_at: seconds(beforeMidnight) });
    const holdA = pauseSave(store);
    const subADelivery = deliver(one, 'customer.subscription.updated', subEvent('sub_A'));
    let secondRead: ReturnType<typeof stripe.hold> | undefined;
    try {
      await holdA.reached;
      expect(await deliver(two, 'customer.subscription.updated', subEvent('sub_B'))).toEqual(OK);
      secondRead = stripe.hold('before');
      holdA.release();
      await secondRead.reached;
      expect(store.billing('sub_A')).toEqual([
        expect.objectContaining({ state: 'live', terminal: false, endedAt: beforeMidnight }),
      ]);
      expect((await two.current('org-1')).status).toBe('active');
      await expect(two.assertActive('org-1')).resolves.toBeUndefined();

      vi.setSystemTime(recoveredAt);
      stripe.set({ id: 'sub_A', status: 'active' });
    } finally {
      holdA.release();
      secondRead?.release();
    }
    expect(await subADelivery).toEqual(OK);
    expect((await two.current('org-1')).status).toBe('active');
    expect(store.billing('sub_A')).toEqual([
      expect.objectContaining({ state: 'live', terminal: false, endedAt: null, endedRevision: null }),
    ]);

    // a stale cancellation read does not revoke access or mark terminal on its own,
    // and when the subscription later cancels it uses the new cancellation date
    const revBeforeCancel = store.plan('org-1')!.billingRevision as number;
    stripe.set({ id: 'sub_C', status: 'incomplete_expired', ended_at: seconds(recoveredAt) });
    expect(await deliver(two, 'customer.subscription.updated', subEvent('sub_C'))).toEqual(OK);
    expect(
      await one.applyBillingUpdate('stripe', ended('org-1', laterCancel, true, 'sub_A'), laterCancel, revBeforeCancel)
    ).toEqual({ result: 'stale' });
    expect((await two.current('org-1')).status).toBe('active');
    expect(store.billing('sub_A')).toEqual([
      expect.objectContaining({ state: 'live', terminal: false, endedAt: laterCancel }),
    ]);

    vi.setSystemTime(laterCancel);
    stripe.set({ id: 'sub_A', status: 'canceled', ended_at: seconds(laterCancel) });
    expect(await deliver(two, 'customer.subscription.deleted', subEvent('sub_A'))).toEqual(OK);
    expect((await two.current('org-1')).status).toBe('ended');
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', externalId: 'sub_A', trialEndsAt: laterCancel });
    expect(formatDay(laterCancel, 'Europe/London')).toBe('22/05/2030');

    // stale cancellation on a still-live older replaced subscription never harms the replacement or loops
    const pro = PAID_PLANS[2];
    stripe.set({ id: 'sub_new' }, growth);
    expect(await deliver(one, 'checkout.session.completed', checkoutEvent('sub_new'))).toEqual(OK);
    stripe.set({ id: 'sub_newer' }, pro);
    expect(await deliver(one, 'checkout.session.completed', checkoutEvent('sub_newer'))).toEqual(OK);
    const revOnNewer = store.plan('org-1')!.billingRevision as number;
    stripe.set({ id: 'sub_D', status: 'incomplete_expired', ended_at: seconds(laterCancel) });
    expect(await deliver(two, 'customer.subscription.updated', subEvent('sub_D'))).toEqual(OK);
    expect(
      await one.applyBillingUpdate('stripe', ended('org-1', laterCancel, true, 'sub_new'), laterCancel, revOnNewer)
    ).toEqual({ result: 'stale' });
    expect((await two.current('org-1')).status).toBe('active');
    expect(store.plan('org-1')).toMatchObject({ plan: pro.key, externalId: 'sub_newer', trialEndsAt: null });
    stripe.set({ id: 'sub_new', status: 'canceled', ended_at: seconds(laterCancel) }, growth);
    expect(await deliver(one, 'customer.subscription.deleted', subEvent('sub_new'))).toEqual(OK);
    expect((await two.current('org-1')).status).toBe('active');
    expect(store.plan('org-1')).toMatchObject({ plan: pro.key, externalId: 'sub_newer', trialEndsAt: null });
    expect(store.billing('sub_new')).toEqual([expect.objectContaining({ state: 'ended', terminal: true })]);
  });

  // Legacy currently paid plan (exact same provider and subscription, with no
  // ours_billing_subscription row yet): an unpaid read made stale by an
  // unrelated checkout expiring keeps the earlier tentative end date without
  // revoking access early, advancing billingRevision, or confirming a waiting
  // checkout (decided stays false). A real recovery clears it.
  it.each([false, true])(
    'keeps the earlier end across London midnight for a legacy currently paid plan when an unrelated checkout expires (recovery: %s)',
    async (recovery) => {
      const beforeMidnight = new Date('2030-05-21T22:59:59Z');
      const afterMidnight = new Date('2030-05-21T23:00:01Z');
      const laterCancel = new Date('2030-05-22T10:00:00Z');
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      const store = memoryDb();
      const [one, two] = [plansOver(store), plansOver(store)];
      store.seed({
        organizationId: 'org-1',
        plan: starter.key,
        trialEndsAt: null,
        paymentProvider: 'stripe',
        externalId: 'sub_legacy',
        startedAt: new Date(),
      });
      await store.db.oursCheckoutReservation.createMany({
        data: [
          {
            id: 'page-legacy',
            organizationId: 'org-1',
            paymentProvider: 'stripe',
            sessionDigest: 'digest-legacy',
            externalId: 'sub_legacy',
          },
        ],
      });
      const page = () =>
        store.db.oursCheckoutReservation.findFirst({
          where: { id: 'page-legacy' },
          select: { settledAt: true, outcome: true },
        });
      expect(store.billing('sub_legacy')).toEqual([]);

      const stripe = fakeStripe();
      vi.setSystemTime(beforeMidnight);
      stripe.set({ id: 'sub_legacy', status: 'unpaid' });
      stripe.set({ id: 'sub_expired', status: 'incomplete_expired', ended_at: seconds(beforeMidnight) });

      const holdUnpaid = stripe.hold('after');
      const delivery = deliver(one, 'customer.subscription.updated', subEvent('sub_legacy'));
      let secondRead: ReturnType<typeof stripe.hold> | undefined;
      try {
        await holdUnpaid.reached;
        expect(await deliver(two, 'customer.subscription.updated', subEvent('sub_expired'))).toEqual(OK);
        expect(store.plan('org-1')!.billingRevision).toBe(1);

        secondRead = stripe.hold('before');
        holdUnpaid.release();
        await secondRead.reached;

        // stale end seeds tentative evidence without revoking access or confirming the checkout
        expect(store.plan('org-1')).toMatchObject({
          plan: starter.key,
          paymentProvider: 'stripe',
          externalId: 'sub_legacy',
          trialEndsAt: null,
          billingRevision: 1,
        });
        expect((await two.current('org-1')).status).toBe('active');
        await expect(two.assertActive('org-1')).resolves.toBeUndefined();
        expect(store.billing('sub_legacy')).toEqual([
          expect.objectContaining({
            organizationId: 'org-1',
            state: 'live',
            terminal: false,
            decided: false,
            liveRevision: 0,
            endedAt: beforeMidnight,
            endedRevision: 1,
            latestEndedAt: null,
          }),
        ]);
        expect(await page()).toEqual({ settledAt: null, outcome: null });

        vi.setSystemTime(afterMidnight);
        stripe.set(
          recovery
            ? { id: 'sub_legacy', status: 'active' }
            : { id: 'sub_legacy', status: 'canceled', ended_at: seconds(afterMidnight) }
        );
      } finally {
        holdUnpaid.release();
        secondRead?.release();
      }

      expect(await delivery).toEqual(OK);
      if (recovery) {
        expect((await two.current('org-1')).status).toBe('active');
        expect(store.billing('sub_legacy')).toEqual([
          expect.objectContaining({ state: 'live', terminal: false, decided: true, endedAt: null, endedRevision: null }),
        ]);
        expect(await page()).toMatchObject({ outcome: 'completed' });

        vi.setSystemTime(laterCancel);
        stripe.set({ id: 'sub_legacy', status: 'canceled', ended_at: seconds(laterCancel) });
        expect(await deliver(two, 'customer.subscription.deleted', subEvent('sub_legacy'))).toEqual(OK);
        expect((await two.current('org-1')).status).toBe('ended');
        expect(store.plan('org-1')).toMatchObject({ plan: 'trial', externalId: 'sub_legacy', trialEndsAt: laterCancel });
        expect(formatDay(laterCancel, 'Europe/London')).toBe('22/05/2030');
      } else {
        expect(await deliver(two, 'customer.subscription.deleted', subEvent('sub_legacy'))).toEqual(OK);
        expect((await two.current('org-1')).status).toBe('ended');
        await expect(two.assertActive('org-1')).rejects.toMatchObject({ status: 403 });
        expect(store.plan('org-1')).toMatchObject({ plan: 'trial', externalId: 'sub_legacy', trialEndsAt: beforeMidnight });
        expect(store.billing('sub_legacy')).toEqual([
          expect.objectContaining({
            state: 'ended',
            terminal: true,
            decided: true,
            endedAt: beforeMidnight,
            latestEndedAt: afterMidnight,
          }),
        ]);
        expect(await page()).toMatchObject({ outcome: 'completed' });
        expect(formatDay(beforeMidnight, 'Europe/London')).toBe('21/05/2030');
        expect(formatDay(afterMidnight, 'Europe/London')).toBe('22/05/2030');
      }
    }
  );

  it('never creates a tentative record on a stale end read for non-matching legacy plans, local providers, or another organisation’s subscription', async () => {
    const first = new Date('2030-05-21T22:59:59Z');
    vi.setSystemTime(first);
    const store = memoryDb();
    const plans = plansOver(store);

    // 1. legacy paid plan on sub_legacy: stale end for unrelated sub_other creates nothing
    store.seed({
      organizationId: 'org-legacy',
      plan: starter.key,
      trialEndsAt: null,
      paymentProvider: 'stripe',
      externalId: 'sub_legacy',
      startedAt: at('09:00:00'),
      billingRevision: 1,
    });
    expect(await plans.applyBillingUpdate('stripe', ended('org-legacy', first, false, 'sub_other'), first, 0)).toEqual({
      result: 'stale',
    });
    expect(store.billing('sub_other')).toEqual([]);
    expect(store.billing('sub_legacy')).toEqual([]);
    expect(store.plan('org-legacy')).toMatchObject({ plan: starter.key, externalId: 'sub_legacy', billingRevision: 1 });

    // 2. free trial org: stale end creates nothing
    store.seed({
      organizationId: 'org-trial',
      plan: 'trial',
      trialEndsAt: new Date('2030-06-01T00:00:00Z'),
      paymentProvider: 'none',
      externalId: null,
      startedAt: at('09:00:00'),
      billingRevision: 1,
    });
    expect(await plans.applyBillingUpdate('stripe', ended('org-trial', first, false, 'sub_trial'), first, 0)).toEqual({
      result: 'stale',
    });
    expect(store.billing('sub_trial')).toEqual([]);

    // 3. legacy ended plan (plan: 'trial' on stripe): stale end creates no live tentative row
    store.seed({
      organizationId: 'org-ended',
      plan: 'trial',
      trialEndsAt: new Date('2030-05-20T10:00:00Z'),
      paymentProvider: 'stripe',
      externalId: 'sub_ended',
      startedAt: at('09:00:00'),
      billingRevision: 1,
    });
    expect(await plans.applyBillingUpdate('stripe', ended('org-ended', first, false, 'sub_ended'), first, 0)).toEqual({
      result: 'stale',
    });
    expect(store.billing('sub_ended')).toEqual([]);

    // 4. local provider (test / manual): stale end creates nothing
    for (const provider of ['test', 'manual'] as const) {
      store.seed({
        organizationId: `org-${provider}`,
        plan: starter.key,
        trialEndsAt: null,
        paymentProvider: provider,
        externalId: `sub_${provider}`,
        startedAt: at('09:00:00'),
        billingRevision: 1,
      });
      expect(await plans.applyBillingUpdate(provider, ended(`org-${provider}`, first, false, `sub_${provider}`), first, 0)).toEqual({
        result: 'stale',
      });
      expect(await plans.applyBillingUpdate('stripe', ended(`org-${provider}`, first, false, `sub_${provider}`), first, 0)).toEqual({
        result: 'stale',
      });
      expect(store.billing(`sub_${provider}`)).toEqual([]);
    }

    // 5. subscription already on record for another organisation: skipDuplicates leaves it untouched
    await plans.applyBillingUpdate('stripe', live('org-owner', 'sub_shared', growth.key), at('09:00:00'));
    const ownerBefore = { ...store.billing('sub_shared')[0] };
    store.seed({
      organizationId: 'org-other',
      plan: starter.key,
      trialEndsAt: null,
      paymentProvider: 'stripe',
      externalId: 'sub_shared',
      startedAt: at('09:00:00'),
      billingRevision: 1,
    });
    expect(await plans.applyBillingUpdate('stripe', ended('org-other', first, false, 'sub_shared'), first, 0)).toEqual({
      result: 'stale',
    });
    expect(store.billing('sub_shared')).toEqual([ownerBefore]);
    expect(store.plan('org-owner')).toMatchObject({ plan: growth.key, externalId: 'sub_shared' });
    expect(store.plan('org-other')).toMatchObject({ plan: starter.key, externalId: 'sub_shared', billingRevision: 1 });
  });

  // Outdated live snapshot held from before the first unpaid date (both a
  // stale read started before the tentative end and an org-discovery read with
  // no starting revision) must preserve the tentative end date while advancing
  // liveRevision and billingRevision together. Only a real recovery clears it.
  it.each([
    ['stale-snapshot', false],
    ['stale-snapshot', true],
    ['discovery', false],
    ['discovery', true],
  ] as const)(
    'preserves tentative end across an outdated live sighting and clears it on real recovery (mode: %s, recovery: %s)',
    async (mode, recovery) => {
      const preUnpaid = new Date('2030-05-21T22:59:58Z');
      const first = new Date('2030-05-21T22:59:59Z');
      const last = new Date('2030-05-21T23:00:01Z');
      vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));
      const store = memoryDb();
      const [one, two, three] = [plansOver(store), plansOver(store), plansOver(store)];
      const stripe = fakeStripe();
      stripe.set({ id: 'sub_1', billing_cycle_anchor: seconds(new Date()) });
      expect(await deliver(one, 'checkout.session.completed', checkoutEvent('sub_1'))).toEqual(OK);

      // hold an outdated live snapshot from before the first unpaid date
      vi.setSystemTime(preUnpaid);
      const holdLive = stripe.hold('after');
      const liveDelivery =
        mode === 'stale-snapshot'
          ? deliver(one, 'customer.subscription.updated', subEvent('sub_1'))
          : deliver(one, 'checkout.session.completed', checkout());
      let holdUnpaid: ReturnType<typeof stripe.hold> | undefined;
      let unpaidSecondRead: ReturnType<typeof stripe.hold> | undefined;
      let liveSecondRead: ReturnType<typeof stripe.hold> | undefined;
      let unpaidDelivery: Promise<{ ok: boolean; retry: boolean }> | undefined;
      try {
        await holdLive.reached;

        vi.setSystemTime(first);
        stripe.set({ id: 'sub_1', status: 'unpaid' });
        holdUnpaid = stripe.hold('after');
        unpaidDelivery = deliver(two, 'customer.subscription.updated', subEvent('sub_1'));
        await holdUnpaid.reached;

        // unrelated checkout expiry makes the unpaid read stale
        stripe.set({ id: 'sub_expired', status: 'incomplete_expired', ended_at: seconds(first) });
        expect(await deliver(three, 'customer.subscription.updated', subEvent('sub_expired'))).toEqual(OK);
        expect(store.plan('org-1')!.billingRevision).toBe(2);

        // unpaid Read #1 saves stale, leaving tentative evidence at endedRevision = 2
        unpaidSecondRead = stripe.hold('before');
        holdUnpaid.release();
        await unpaidSecondRead.reached;
        expect(store.billing('sub_1')).toEqual([
          expect.objectContaining({ state: 'live', liveRevision: 1, endedAt: first, endedRevision: 2 }),
        ]);

        // outdated live Read #1 saves stale (or discovery sighting) before provider rechecks:
        // must advance liveRevision & billingRevision together while preserving tentative end
        liveSecondRead = stripe.hold('before');
        holdLive.release();
        await liveSecondRead.reached;
        expect(store.plan('org-1')!.billingRevision).toBe(3);
        expect(store.billing('sub_1')).toEqual([
          expect.objectContaining({ state: 'live', liveRevision: 3, endedAt: first, endedRevision: 2 }),
        ]);
        expect((await three.current('org-1')).status).toBe('active');

        if (recovery) {
          // fresh consistent live read after the evidence proves real recovery and clears it
          stripe.set({ id: 'sub_1', status: 'active' });
          expect(await deliver(three, 'customer.subscription.updated', subEvent('sub_1'))).toEqual(OK);
          expect(store.billing('sub_1')).toEqual([
            expect.objectContaining({ state: 'live', liveRevision: 4, endedAt: null, endedRevision: null }),
          ]);
        }

        vi.setSystemTime(last);
        stripe.set({ id: 'sub_1', status: 'canceled', ended_at: seconds(last) });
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

      expect(await deliver(three, 'customer.subscription.deleted', subEvent('sub_1'))).toEqual(OK);
      expect((await three.current('org-1')).status).toBe('ended');
      const expected = recovery ? last : first;
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', externalId: 'sub_1', trialEndsAt: expected });
      expect(formatDay(store.plan('org-1')!.trialEndsAt as Date, 'Europe/London')).toBe(
        formatDay(expected, 'Europe/London')
      );
      expect(formatDay(first, 'Europe/London')).not.toBe(formatDay(last, 'Europe/London'));
    }
  );

  it('still protects an interrupted renewal while preserving tentative end, and clears tentative end on a stale read started after evidence', async () => {
    const first = new Date('2030-05-21T22:59:59Z');
    const last = new Date('2030-05-21T23:00:01Z');
    vi.setSystemTime(new Date('2030-05-21T10:00:00Z'));

    // Part 1: interrupted live sighting with tentative end still forces an
    // earlier in-flight unpaid read to retry and keep the paying owner active
    {
      const store = memoryDb();
      const [one, two] = [plansOver(store), plansOver(store)];
      const stripe = fakeStripe();
      stripe.set({ id: 'sub_1', billing_cycle_anchor: seconds(new Date()) });
      expect(await deliver(one, 'checkout.session.completed', checkoutEvent('sub_1'))).toEqual(OK);

      const preRecovery = stripe.hold('before');
      const recoveryDelivery = deliver(two, 'customer.subscription.updated', subEvent('sub_1'));
      let holdInFlight: ReturnType<typeof pauseSave> | undefined;
      let inFlightUnpaid: Promise<{ ok: boolean; retry: boolean }> | undefined;
      try {
        await preRecovery.reached;

        vi.setSystemTime(first);
        stripe.set({ id: 'sub_expired', status: 'incomplete_expired', ended_at: seconds(first) });
        expect(await deliver(one, 'customer.subscription.updated', subEvent('sub_expired'))).toEqual(OK);
        expect(await one.applyBillingUpdate('stripe', ended('org-1', first, false, 'sub_1'), first, 1)).toEqual({
          result: 'stale',
        });
        expect(store.billing('sub_1')).toEqual([
          expect.objectContaining({ state: 'live', liveRevision: 1, endedAt: first, endedRevision: 2 }),
        ]);

        stripe.set({ id: 'sub_1', status: 'unpaid' });
        holdInFlight = pauseSave(store);
        inFlightUnpaid = deliver(one, 'customer.subscription.updated', subEvent('sub_1'));
        await holdInFlight.reached;

        // owner pays; recovery read started at rev 1 completes then its Read #2 fails
        vi.setSystemTime(last);
        stripe.set({ id: 'sub_1', status: 'active' });
        stripe.reads.mockImplementationOnce(failing);
        preRecovery.release();
        expect(await recoveryDelivery).toEqual({ ok: false, retry: true });

        // revisions moved together (2 -> 3) while tentative end stayed preserved
        expect(store.plan('org-1')!.billingRevision).toBe(3);
        expect(store.billing('sub_1')).toEqual([
          expect.objectContaining({ state: 'live', liveRevision: 3, endedAt: first, endedRevision: 2 }),
        ]);
      } finally {
        preRecovery.release();
        holdInFlight?.release();
      }

      // the in-flight unpaid read from rev 2 must now retry, see active, and clear tentative end
      expect(await inFlightUnpaid!).toEqual(OK);
      expect((await two.current('org-1')).status).toBe('active');
      await expect(two.assertActive('org-1')).resolves.toBeUndefined();
      expect(store.billing('sub_1')).toEqual([
        expect.objectContaining({ state: 'live', endedAt: null, endedRevision: null }),
      ]);
      stripe.reads.mockRestore();
    }

    // Part 2: stale live read started strictly after tentative evidence
    // committed (from > endedRevision) proves real recovery and clears it
    {
      const store = memoryDb();
      const plans = plansOver(store);
      await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key), at('10:00:00'));
      await plans.applyBillingUpdate('stripe', ended('org-1', first, true, 'sub_exp_1'), first);
      expect(await plans.applyBillingUpdate('stripe', ended('org-1', first, false, 'sub_1'), first, 1)).toEqual({
        result: 'stale',
      });
      // tentative end committed at endedRevision = 2; an unrelated expiry moves billingRevision to 3
      await plans.applyBillingUpdate('stripe', ended('org-1', first, true, 'sub_exp_2'), first);
      const revAfterEvidence = store.plan('org-1')!.billingRevision as number;
      expect(revAfterEvidence).toBe(3);
      // another unrelated expiry moves billingRevision to 4 while a recovery read started at 3
      await plans.applyBillingUpdate('stripe', ended('org-1', last, true, 'sub_exp_3'), last);
      expect(await plans.applyBillingUpdate('stripe', live('org-1', 'sub_1', starter.key), last, revAfterEvidence)).toEqual({
        result: 'stale',
      });
      expect(store.plan('org-1')!.billingRevision).toBe(5);
      expect(store.billing('sub_1')).toEqual([
        expect.objectContaining({ state: 'live', liveRevision: 5, endedAt: null, endedRevision: null }),
      ]);
      // subsequent cancellation uses the new date
      await plans.applyBillingUpdate('stripe', ended('org-1', last, true, 'sub_1'), last, 5);
      expect(store.plan('org-1')).toMatchObject({ plan: 'trial', externalId: 'sub_1', trialEndsAt: last });
    }
  });
});

// moved from plan.stripe.spec.ts: what a Stripe subscription does to the plan row
describe('applying a billing update', () => {
  const paying = (key = 'starter', externalId = 'sub_1') => ({
    organizationId: 'org-1',
    plan: key,
    trialEndsAt: null as Date | null,
    paymentProvider: 'stripe',
    externalId,
    startedAt: new Date('2026-11-02'),
  });
  const setup = (row: Row) => {
    const store = memoryDb();
    store.seed(row);
    return { store, service: plansOver(store) };
  };
  const apply = (service: PlanService, sub: Stripe.Subscription) => service.applyBillingUpdate('stripe', billingUpdateFor(sub));

  beforeEach(() => {
    vi.useRealTimers();
  });

  it('moves the plan when the subscription’s price changes, keeping the billing date', async () => {
    const { service, store } = setup(paying('starter'));
    await apply(service, subscription({}, growth));
    expect(store.plan('org-1')).toMatchObject({ plan: 'growth', externalId: 'sub_1', startedAt: new Date('2026-11-02') });
  });

  it('starts a new billing month for a new subscription, on the day Stripe bills', async () => {
    const { service, store } = setup(paying('starter', 'sub_old'));
    // the event arrives a day late: the allowance still starts on the billing date
    const anchor = new Date('2026-11-19T15:00:00Z');
    await apply(service, subscription({ billing_cycle_anchor: anchor.getTime() / 1000 }, growth));
    expect(store.plan('org-1')).toMatchObject({ plan: 'growth', externalId: 'sub_1', startedAt: anchor });
    // the one it replaced stays on record, as not over, until Stripe says it is
    expect(store.billing('sub_old')).toEqual([expect.objectContaining({ organizationId: 'org-1', state: 'live', terminal: false })]);
  });

  it('leaves a renewal alone, so the fair-use month isn’t restarted', async () => {
    const { service, store } = setup(paying('growth'));
    await apply(service, subscription({}, growth));
    await apply(service, subscription({ status: 'past_due' }, growth));
    expect(store.plan('org-1')).toMatchObject({ plan: 'growth', startedAt: new Date('2026-11-02') });
  });

  it('ignores subscriptions without an organisation, pending ones, and prices we don’t know', async () => {
    const { service, store } = setup(paying('growth'));
    await apply(service, subscription({ metadata: {} }));
    await apply(service, subscription({ items: { data: [{ id: 'si_1', price: { lookup_key: 'x' } }] } }));
    await apply(service, subscription({ status: 'incomplete' }));
    expect(store.plan('org-1')).toMatchObject(paying('growth'));
    expect(store.billing('sub_1')).toEqual([]);
  });

  it('ends the plan on the day Stripe ended it, and says so in plain words', async () => {
    const { service, store } = setup(paying('growth'));
    const endedAt = new Date(Math.floor((Date.now() - 2 * 24 * 3600 * 1000) / 1000) * 1000);
    await apply(service, subscription({ status: 'canceled', ended_at: endedAt.getTime() / 1000 }));
    const row = () => store.plan('org-1') as never;
    expect(row()).toMatchObject({ plan: 'trial', trialEndsAt: endedAt, paymentProvider: 'stripe' });
    expect(planStatus(row())).toBe('ended');
    // the same event again doesn't move the date
    await apply(service, subscription({ status: 'canceled', ended_at: endedAt.getTime() / 1000 + 3600 }));
    expect(row()).toMatchObject({ trialEndsAt: endedAt });
    await expect(service.claim('org-1', 'postsScheduled')).rejects.toThrow(
      `Your plan ended on ${formatDay(endedAt)}. Choose a plan on Plan and usage to keep going.`
    );
    stripeOn();
    const view = await service.overview('org-1', true);
    stripeOff();
    expect(view.plan).toMatchObject({ status: 'ended', name: 'No plan' });
    expect(view.billing).toMatchObject({ mode: 'stripe', canChange: true, canManage: true, testPayments: true });
  });

  // Rows from before billing records were kept (12/12/2026): the plan ended
  // with the subscription, and nothing about it is on record yet
  const endedBefore = () => new Date(Math.floor((Date.now() - 3 * 24 * 3600 * 1000) / 1000) * 1000);

  it('keeps the end of a plan that ended before billing records were kept, through repeats', async () => {
    const before = endedBefore();
    for (const status of ['unpaid', 'paused', 'canceled']) {
      const { service, store } = setup({ ...paying('growth'), plan: 'trial', trialEndsAt: before });
      const end = subscription({
        status,
        ended_at: status === 'canceled' ? seconds(new Date(before.getTime() + 24 * 3600 * 1000)) : null,
      });
      // the first notification since, then the same one again
      await apply(service, end);
      await apply(service, end);
      expect(store.plan('org-1')).toMatchObject({
        plan: 'trial',
        paymentProvider: 'stripe',
        externalId: 'sub_1',
        trialEndsAt: before,
      });
      expect(planStatus(store.plan('org-1') as never)).toBe('ended');
      expect(store.billing('sub_1')).toEqual([expect.objectContaining({ state: 'ended', endedAt: before })]);
    }
  });

  it('dates a new end once a plan that ended before billing records were kept is paid for again', async () => {
    const { service, store } = setup({ ...paying('growth'), plan: 'trial', trialEndsAt: endedBefore() });
    await apply(service, subscription({ status: 'unpaid' }, growth));
    await apply(service, subscription({}, growth));
    expect(store.plan('org-1')).toMatchObject({ plan: 'growth', externalId: 'sub_1', trialEndsAt: null });
    const endedAt = new Date(Math.floor((Date.now() - 60_000) / 1000) * 1000);
    await apply(service, subscription({ status: 'canceled', ended_at: seconds(endedAt) }, growth));
    expect(store.plan('org-1')).toMatchObject({ plan: 'trial', trialEndsAt: endedAt });
  });

  it('doesn’t let a late event about an older subscription end a newer one', async () => {
    const { service, store } = setup(paying('growth', 'sub_new'));
    await apply(service, subscription({ id: 'sub_old', status: 'canceled' }));
    expect(store.plan('org-1')).toMatchObject(paying('growth', 'sub_new'));
    expect((await service.current('org-1')).status).toBe('active');
    expect(store.billing('sub_old')).toEqual([expect.objectContaining({ state: 'ended', terminal: true })]);
  });

  // A plan row from before billing records were kept names a subscription
  // nothing is on record about. It can still renew, or be unpaid or paused,
  // so account closure must wait for it after the plan moves off it.
  it.each([
    ['paid for', false],
    ['ended on', true],
  ])('keeps a subscription the plan was %s on record when a new one replaces it, until Stripe says it is over', async (_, endedOnIt) => {
    const trialEndsAt = endedOnIt ? endedBefore() : null;
    const { service, store } = setup({ ...paying('growth', 'sub_old'), ...(trialEndsAt ? { plan: 'trial', trialEndsAt } : {}) });
    await apply(service, subscription({}, growth));
    expect(store.plan('org-1')).toMatchObject({ plan: 'growth', externalId: 'sub_1', trialEndsAt: null });
    const kept = {
      organizationId: 'org-1',
      paymentProvider: 'stripe',
      state: endedOnIt ? 'ended' : 'live',
      terminal: false,
      endedAt: trialEndsAt,
    };
    expect(store.billing('sub_old')).toEqual([expect.objectContaining(kept)]);
    // a repeat or renewal of the new one leaves it as it is
    await apply(service, subscription({}, growth));
    expect(store.billing('sub_old')).toEqual([expect.objectContaining(kept)]);
    // Stripe says it is over for good; the plan stays on the new one
    await apply(service, subscription({ id: 'sub_old', status: 'canceled', ended_at: Math.floor(Date.now() / 1000) - 60 }));
    expect(store.billing('sub_old')).toEqual([expect.objectContaining({ organizationId: 'org-1', state: 'ended', terminal: true })]);
    expect(store.plan('org-1')).toMatchObject({ plan: 'growth', externalId: 'sub_1', trialEndsAt: null });
  });

  it('leaves the record of a subscription the plan moves off as it was, and keeps none for a plan with no provider subscription', async () => {
    const { service, store } = setup(paying('growth', 'sub_old'));
    const when = endedBefore();
    const confirmed = {
      organizationId: 'org-1',
      paymentProvider: 'stripe',
      externalId: 'sub_old',
      state: 'ended',
      terminal: true,
      endedAt: when,
      observedAt: when,
    };
    await store.db.oursBillingSubscription.createMany({ data: [confirmed] });
    await apply(service, subscription({}, growth));
    expect(store.plan('org-1')).toMatchObject({ externalId: 'sub_1' });
    expect(store.billing('sub_old')).toEqual([expect.objectContaining(confirmed)]);
    // manual and simulated plans aren't a provider's subscription
    for (const provider of ['manual', 'test']) {
      const local = setup({ ...paying('growth', `${provider}_1`), paymentProvider: provider });
      await apply(local.service, subscription({}, growth));
      expect(local.store.plan('org-1')).toMatchObject({ paymentProvider: 'stripe', externalId: 'sub_1' });
      expect(local.store.billing(`${provider}_1`)).toEqual([]);
    }
  });

  it('keeps the plan on its subscription when that is on record for another organisation, and says so', async () => {
    const { service, store } = setup(paying('growth', 'sub_old'));
    const theirs = {
      organizationId: 'org-2',
      paymentProvider: 'stripe',
      externalId: 'sub_old',
      state: 'live',
      terminal: false,
      observedAt: new Date(),
    };
    await store.db.oursBillingSubscription.createMany({ data: [theirs] });
    expect(await apply(service, subscription({}, growth))).toEqual({ result: 'held', other: 'sub_old' });
    expect(store.plan('org-1')).toMatchObject(paying('growth', 'sub_old'));
    expect(store.billing('sub_old')).toEqual([expect.objectContaining(theirs)]);
    // the new one is on record for this organisation, so account closure waits for it
    expect(store.billing('sub_1')).toEqual([expect.objectContaining({ organizationId: 'org-1', state: 'live' })]);
    expect(logs.error).toHaveBeenCalledWith(
      expect.stringContaining('org=org-1: the plan is on stripe sub_old, on record for another organisation')
    );
  });

  it('keeps an unpaid trial on the free-trial wording', () => {
    const endedAt = new Date('2026-11-01');
    expect(planStatus({ plan: 'trial', trialEndsAt: endedAt, paymentProvider: 'none' }, new Date())).toBe('trial-ended');
  });
});

// Legacy subscriptions stored only on an existing OursPlanSubscription row
// (active, ended or closed before ours_billing_subscription existed): a
// misdirected delivery naming another organisation must never claim the
// first billing record, grant access, advance billingRevision, settle a
// pending payment page, leak the owner's id, or prevent the legacy owner's
// own updates or cancellation.
describe('legacy subscription ownership before billing history exists', () => {
  beforeEach(stripeOn);

  const repoOver = (store: MemoryDb) => {
    const model = { model: store.db } as never;
    const repo = new PlanRepository(model, model, model, model);
    const plans = new PlanService(repo, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
    return { repo, plans };
  };

  const seedLegacy = (
    store: MemoryDb,
    orgId: string,
    mode: 'paid' | 'ended-before-deploy' | 'closed-before-deploy',
    externalId = 'sub_legacy',
    paymentProvider = 'stripe'
  ) =>
    store.seed({
      organizationId: orgId,
      plan: mode === 'paid' ? starter.key : 'trial',
      trialEndsAt: mode === 'paid' ? null : at('09:30:00'),
      paymentProvider,
      externalId,
      startedAt: at('09:00:00'),
      billingRevision: 0,
      closedAt: mode === 'closed-before-deploy' ? at('09:30:00') : null,
    });

  it.each([
    ['paid', 'fresh-paid'],
    ['paid', 'fresh-ended'],
    ['paid', 'discovery'],
    ['paid', 'stale-live'],
    ['paid', 'stale-ended'],
    ['paid', 'wrong-preceding-event'],
    ['paid', 'discovery-cancelled'],
    ['ended-before-deploy', 'fresh-paid'],
    ['ended-before-deploy', 'fresh-ended'],
    ['ended-before-deploy', 'discovery'],
    ['closed-before-deploy', 'fresh-paid'],
    ['closed-before-deploy', 'fresh-ended'],
    ['closed-before-deploy', 'discovery'],
  ] as const)(
    'refuses a wrong-business claim on a %s legacy subscription via %s without granting access, advancing revision, settling a page or blocking the owner',
    async (legacyState, path) => {
      vi.setSystemTime(at('10:00:00'));
      const store = memoryDb();
      const { repo, plans } = repoOver(store);
      seedLegacy(store, 'org-owner', legacyState, 'sub_legacy');
      await plans.current('org-other');
      await store.db.oursCheckoutReservation.createMany({
        data: [
          {
            organizationId: 'org-other',
            paymentProvider: 'stripe',
            sessionDigest: 'digest-other-pending',
            externalId: 'sub_legacy',
          },
        ],
      });
      const otherBefore = { ...store.plan('org-other')! };
      const stripe = fakeStripe();

      if (path === 'fresh-paid') {
        expect(await plans.applyBillingUpdate('stripe', live('org-other', 'sub_legacy', growth.key), at('10:00:00'), 0)).toEqual({
          result: 'other-organisation',
        });
        expect(logs.error).toHaveBeenCalledWith(
          expect.stringContaining('org=org-other: stripe sub_legacy belongs to another organisation')
        );
      } else if (path === 'fresh-ended') {
        expect(
          await plans.applyBillingUpdate('stripe', ended('org-other', at('10:01:00'), true, 'sub_legacy'), at('10:01:00'), 0)
        ).toEqual({ result: 'other-organisation' });
        expect(logs.error).toHaveBeenCalledWith(
          expect.stringContaining('org=org-other: stripe sub_legacy belongs to another organisation')
        );
      } else if (path === 'discovery') {
        expect(
          await repo.billingRevision('org-other', {
            paymentProvider: 'stripe',
            update: { state: 'live', orgId: 'org-other', externalId: 'sub_legacy', planKey: starter.key },
            observedAt: at('10:00:00'),
          })
        ).toBe(0);
      } else if (path === 'stale-live') {
        expect(await plans.applyBillingUpdate('stripe', live('org-other', 'sub_legacy', starter.key), at('10:00:00'), 1)).toEqual({
          result: 'stale',
        });
      } else if (path === 'stale-ended') {
        expect(
          await plans.applyBillingUpdate('stripe', ended('org-other', at('10:01:00'), false, 'sub_legacy'), at('10:01:00'), 1)
        ).toEqual({ result: 'stale' });
      } else if (path === 'wrong-preceding-event') {
        stripe.set({ id: 'sub_legacy', metadata: { organizationId: 'org-other', plan: starter.key } });
        expect(await deliver(plans, 'customer.subscription.updated', subEvent('sub_legacy', 'org-owner'))).toEqual(OK);
        expect(logs.error).toHaveBeenCalledWith(
          expect.stringContaining('org=org-other: stripe sub_legacy belongs to another organisation')
        );
        // OURS (2026-12-18): paid and refused, so a person is asked to look, once
        expect(await deliver(plans, 'customer.subscription.updated', subEvent('sub_legacy', 'org-owner'))).toEqual(OK);
        expect(store.reviews('org-other')).toEqual([expect.objectContaining({
          paymentProvider: 'stripe', externalId: 'sub_legacy', kind: 'unapplied', reference: 'sub_legacy',
          reason: 'other-organisation', resolvedAt: null,
        })]);
      } else if (path === 'discovery-cancelled') {
        stripe.set({
          id: 'sub_legacy',
          status: 'canceled',
          ended_at: seconds(at('10:02:00')),
          metadata: { organizationId: 'org-other', plan: starter.key },
        });
        stripe.reads.mockImplementationOnce(async () =>
          subscription({ id: 'sub_legacy', status: 'active', metadata: { organizationId: 'org-other', plan: starter.key } })
        );
        expect(
          await deliver(plans, 'checkout.session.completed', { object: 'checkout.session', subscription: 'sub_legacy' })
        ).toEqual(OK);
        expect(logs.error).toHaveBeenCalledWith(
          expect.stringContaining('org=org-other: stripe sub_legacy belongs to another organisation')
        );
      }

      // wrong business gained nothing and no other organisation's id was logged
      expect(store.billing('sub_legacy')).toEqual([]);
      expect(store.plan('org-other')).toMatchObject({
        plan: otherBefore.plan,
        paymentProvider: otherBefore.paymentProvider,
        externalId: otherBefore.externalId,
        trialEndsAt: otherBefore.trialEndsAt,
        billingRevision: 0,
      });
      expect(await store.db.oursCheckoutReservation.findMany({ where: { organizationId: 'org-other' } })).toEqual([
        expect.objectContaining({ externalId: 'sub_legacy', settledAt: null, outcome: null }),
      ]);
      expect(JSON.stringify([logs.warn.mock.calls, logs.error.mock.calls])).not.toContain('org-owner');

      // the legacy owner can still cancel (or handle a live notification on a closed plan)
      vi.setSystemTime(at('10:05:00'));
      if (legacyState === 'closed-before-deploy') {
        expect(await plans.applyBillingUpdate('stripe', live('org-owner', 'sub_legacy', starter.key), at('10:04:00'), 0)).toEqual({
          result: 'closed',
        });
        expect(store.plan('org-owner')).toMatchObject({ plan: 'trial', externalId: 'sub_legacy' });
        expect(store.billing('sub_legacy')).toEqual([
          expect.objectContaining({ organizationId: 'org-owner', state: 'live', decided: true }),
        ]);
      }
      stripe.set({
        id: 'sub_legacy',
        status: 'canceled',
        ended_at: seconds(at('10:05:00')),
        metadata: { organizationId: 'org-owner', plan: starter.key },
      });
      expect(await deliver(plans, 'customer.subscription.deleted', subEvent('sub_legacy', 'org-owner'))).toEqual(OK);
      expect((await plans.current('org-owner')).status).toBe('ended');
      expect(store.billing('sub_legacy')).toEqual([
        expect.objectContaining({ organizationId: 'org-owner', state: 'ended', terminal: true, decided: true }),
      ]);
      expect((await plans.current('org-other')).status).toBe('trial');
    }
  );

  it.each(['owner-paying', 'owner-cancelling', 'owner-just-observed', 'owner-replacing'] as const)(
    'keeps legacy ownership with the genuine owner when racing a wrong-business claim (%s)',
    async (action) => {
      for (const wrongFirst of [true, false]) {
        vi.setSystemTime(at('10:00:00'));
        const store = memoryDb();
        const [a, b] = [repoOver(store), repoOver(store)];
        seedLegacy(store, 'org-owner', 'paid', 'sub_legacy');
        await b.plans.current('org-other');

        const wrongClaim = () =>
          b.plans.applyBillingUpdate('stripe', live('org-other', 'sub_legacy', starter.key), at('10:00:00'), 0);
        const ownerOp = () => {
          if (action === 'owner-just-observed') {
            return a.repo.billingRevision('org-owner', {
              paymentProvider: 'stripe',
              update: { state: 'live', orgId: 'org-owner', externalId: 'sub_legacy', planKey: starter.key },
              observedAt: at('10:00:00'),
            });
          }
          if (action === 'owner-cancelling') {
            return a.plans.applyBillingUpdate('stripe', ended('org-owner', at('10:02:00'), true, 'sub_legacy'), at('10:02:00'), 0);
          }
          const subId = action === 'owner-replacing' ? 'sub_replacement' : 'sub_legacy';
          return a.plans.applyBillingUpdate('stripe', live('org-owner', subId, growth.key), at('10:00:00'), 0);
        };

        let wrongResult: unknown;
        if (wrongFirst) {
          [wrongResult] = await Promise.all([wrongClaim(), ownerOp()]);
        } else {
          [, wrongResult] = await Promise.all([ownerOp(), wrongClaim()]);
        }

        expect(wrongResult).toEqual({ result: 'other-organisation' });
        expect(store.plan('org-other')).toMatchObject({ plan: 'trial', paymentProvider: 'none', externalId: null, billingRevision: 0 });
        expect(store.billing('sub_legacy')).toEqual([expect.objectContaining({ organizationId: 'org-owner' })]);

        // owner cancels the legacy subscription cleanly
        vi.setSystemTime(at('10:05:00'));
        await a.plans.applyBillingUpdate('stripe', ended('org-owner', at('10:05:00'), true, 'sub_legacy'), at('10:05:00'));
        expect(store.billing('sub_legacy')).toEqual([
          expect.objectContaining({ organizationId: 'org-owner', state: 'ended', terminal: true, decided: true }),
        ]);
        if (action === 'owner-replacing') {
          expect(store.plan('org-owner')).toMatchObject({ plan: growth.key, externalId: 'sub_replacement' });
        } else {
          expect((await a.plans.current('org-owner')).status).toBe('ended');
        }
      }
    }
  );

  it('fails closed on preexisting duplicate legacy plan rows across every path, and works once confirmed', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const { repo, plans } = repoOver(store);
    seedLegacy(store, 'org-first', 'paid', 'sub_dup');
    seedLegacy(store, 'org-second', 'paid', 'sub_dup');
    await store.db.oursCheckoutReservation.createMany({
      data: [
        { organizationId: 'org-first', paymentProvider: 'stripe', sessionDigest: 'digest-first', externalId: 'sub_dup' },
      ],
    });

    for (const orgId of ['org-first', 'org-second'] as const) {
      const peer = orgId === 'org-first' ? 'org-second' : 'org-first';
      logs.error.mockClear();
      expect(await plans.applyBillingUpdate('stripe', live(orgId, 'sub_dup', growth.key), at('10:00:00'), 0)).toEqual({
        result: 'other-organisation',
      });
      expect(await plans.applyBillingUpdate('stripe', ended(orgId, at('10:01:00'), true, 'sub_dup'), at('10:01:00'), 0)).toEqual({
        result: 'other-organisation',
      });
      expect(
        await repo.billingRevision(orgId, {
          paymentProvider: 'stripe',
          update: { state: 'live', orgId, externalId: 'sub_dup', planKey: starter.key },
          observedAt: at('10:00:00'),
        })
      ).toBe(0);
      expect(await plans.applyBillingUpdate('stripe', live(orgId, 'sub_dup', starter.key), at('10:00:00'), 1)).toEqual({
        result: 'stale',
      });
      // stale tentative legacy end must also fail closed when another legacy row shares the key
      expect(await plans.applyBillingUpdate('stripe', ended(orgId, at('10:01:00'), false, 'sub_dup'), at('10:01:00'), 1)).toEqual({
        result: 'stale',
      });
      expect(JSON.stringify(logs.error.mock.calls)).not.toContain(peer);
    }
    expect(store.billing('sub_dup')).toEqual([]);
    expect(store.plan('org-first')!.billingRevision).toBe(0);
    expect(store.plan('org-second')!.billingRevision).toBe(0);
    expect(await store.db.oursCheckoutReservation.findMany({ where: { organizationId: 'org-first' } })).toEqual([
      expect.objectContaining({ externalId: 'sub_dup', settledAt: null, outcome: null }),
    ]);

    // replacement path also fails closed with 'held' rather than silently claiming sub_dup
    expect(await plans.applyBillingUpdate('stripe', live('org-first', 'sub_new', growth.key), at('10:02:00'), 0)).toEqual({
      result: 'held',
      other: 'sub_dup',
    });
    expect(store.plan('org-first')).toMatchObject({ plan: starter.key, externalId: 'sub_dup' });
    expect(store.billing('sub_dup')).toEqual([]);
    expect(store.billing('sub_new')).toEqual([expect.objectContaining({ organizationId: 'org-first', state: 'live', decided: true })]);

    // once support confirms org-first in ours_billing_subscription with decided: true, org-first can cancel while org-second stays blocked
    await store.db.oursBillingSubscription.createMany({
      data: [{ organizationId: 'org-first', paymentProvider: 'stripe', externalId: 'sub_dup', state: 'live', observedAt: at('10:00:00'), decided: true }],
    });
    vi.setSystemTime(at('10:03:00'));
    expect(await plans.applyBillingUpdate('stripe', ended('org-second', at('10:03:00'), true, 'sub_dup'), at('10:03:00'))).toEqual({
      result: 'other-organisation',
    });
    expect(await plans.applyBillingUpdate('stripe', ended('org-first', at('10:03:00'), true, 'sub_dup'), at('10:03:00'))).toMatchObject({
      result: 'ended',
    });
    expect(store.billing('sub_dup')).toEqual([
      expect.objectContaining({ organizationId: 'org-first', state: 'ended', terminal: true, decided: true }),
    ]);
    expect(await store.db.oursCheckoutReservation.findMany({ where: { organizationId: 'org-first' } })).toEqual([
      expect.objectContaining({ externalId: 'sub_dup', outcome: 'completed', settledAt: at('10:03:00') }),
    ]);
  });

  it('allows distinct payment providers with the same externalId and legitimate new subscriptions', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const { plans } = repoOver(store);
    seedLegacy(store, 'org-stripe', 'paid', 'sub_shared_id', 'stripe');
    await plans.current('org-other-provider');
    await plans.current('org-fresh');

    // same externalId under a different paymentProvider does not collide with Stripe's legacy owner
    expect(await plans.applyBillingUpdate('paddle', live('org-other-provider', 'sub_shared_id', growth.key), at('10:00:00'), 0)).toEqual({
      result: 'started',
    });
    expect(store.plan('org-other-provider')).toMatchObject({
      plan: growth.key,
      paymentProvider: 'paddle',
      externalId: 'sub_shared_id',
    });

    // Stripe's legacy owner can still replace and cancel its own subscription without colliding with paddle
    expect(await plans.applyBillingUpdate('stripe', live('org-stripe', 'sub_stripe_2', growth.key), at('10:01:00'), 0)).toEqual({
      result: 'started',
      other: 'sub_shared_id',
    });
    expect(await plans.applyBillingUpdate('stripe', ended('org-stripe', at('10:02:00'), true, 'sub_shared_id'), at('10:02:00'))).toEqual({
      result: 'recorded',
    });
    expect(store.billing('sub_shared_id')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ organizationId: 'org-other-provider', paymentProvider: 'paddle', state: 'live', decided: true }),
        expect.objectContaining({ organizationId: 'org-stripe', paymentProvider: 'stripe', state: 'ended', terminal: true, decided: true }),
      ])
    );

    // a completely new subscription with no legacy owner starts and cancels normally
    vi.setSystemTime(at('10:03:00'));
    expect(await plans.applyBillingUpdate('stripe', live('org-fresh', 'sub_brand_new', starter.key), at('10:03:00'), 0)).toEqual({
      result: 'started',
    });
    vi.setSystemTime(at('10:04:00'));
    expect(await plans.applyBillingUpdate('stripe', ended('org-fresh', at('10:04:00'), true, 'sub_brand_new'), at('10:04:00'))).toEqual({
      result: 'ended',
    });
    expect((await plans.current('org-fresh')).status).toBe('ended');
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
    'never starts a free trial or writes history or checkout settlement for a previously unopened business (%s via %s)',
    async (ownerShape, path) => {
      vi.setSystemTime(at('10:00:00', '01'));
      const store = memoryDb();
      const { repo, plans } = repoOver(store);
      seedLegacy(store, 'org-owner', 'paid', 'sub_owned');
      if (ownerShape === 'existing-billing-record') {
        expect(
          await plans.applyBillingUpdate('stripe', live('org-owner', 'sub_owned', starter.key), at('10:00:00', '01'), 0)
        ).toEqual({ result: 'unchanged' });
      } else if (ownerShape === 'replacement-history-only') {
        expect(
          await plans.applyBillingUpdate('stripe', live('org-owner', 'sub_replacement', growth.key), at('10:00:00', '01'), 0)
        ).toEqual({ result: 'started', other: 'sub_owned' });
        expect(store.plan('org-owner')).toMatchObject({ plan: growth.key, externalId: 'sub_replacement' });
        expect(store.billing('sub_owned')).toEqual([
          expect.objectContaining({ organizationId: 'org-owner', state: 'live', decided: false }),
        ]);
      }
      logs.warn.mockClear();
      logs.error.mockClear();

      // previously unopened business: no plan row exists before the misdirected event
      expect(await repo.getPlan('org-unopened')).toBeNull();
      await store.db.oursCheckoutReservation.createMany({
        data: [
          {
            organizationId: 'org-unopened',
            paymentProvider: 'stripe',
            sessionDigest: 'digest-unopened-pending',
            externalId: 'sub_owned',
          },
        ],
      });

      const stripe = fakeStripe();
      if (path === 'live') {
        stripe.set({ id: 'sub_owned', status: 'active', metadata: { organizationId: 'org-unopened', plan: starter.key } });
        expect(await deliver(plans, 'customer.subscription.updated', subEvent('sub_owned', 'org-unopened'))).toEqual(OK);
        expect(logs.error).toHaveBeenCalledWith(
          expect.stringContaining('org=org-unopened: stripe sub_owned belongs to another organisation')
        );
        // OURS (2026-12-18): kept for a person, and nothing else written
        expect(store.reviews('org-unopened')).toEqual([expect.objectContaining({
          externalId: 'sub_owned', kind: 'unapplied', reason: 'other-organisation',
        })]);
      } else if (path === 'ended') {
        stripe.set({
          id: 'sub_owned',
          status: 'canceled',
          ended_at: seconds(at('10:01:00', '01')),
          metadata: { organizationId: 'org-unopened', plan: starter.key },
        });
        expect(await deliver(plans, 'customer.subscription.deleted', subEvent('sub_owned', 'org-unopened'))).toEqual(OK);
        expect(logs.error).toHaveBeenCalledWith(
          expect.stringContaining('org=org-unopened: stripe sub_owned belongs to another organisation')
        );
      } else if (path === 'stale-live') {
        expect(
          await plans.applyBillingUpdate('stripe', live('org-unopened', 'sub_owned', starter.key), at('10:01:00', '01'), 1)
        ).toEqual({ result: 'stale' });
      } else if (path === 'wrong-preceding-event') {
        stripe.set({ id: 'sub_owned', status: 'active', metadata: { organizationId: 'org-unopened', plan: starter.key } });
        expect(await deliver(plans, 'customer.subscription.updated', subEvent('sub_owned', 'org-owner'))).toEqual(OK);
        expect(logs.error).toHaveBeenCalledWith(
          expect.stringContaining('org=org-unopened: stripe sub_owned belongs to another organisation')
        );
      } else if (path === 'discovery-cancelled') {
        stripe.set({
          id: 'sub_owned',
          status: 'canceled',
          ended_at: seconds(at('10:02:00', '01')),
          metadata: { organizationId: 'org-unopened', plan: starter.key },
        });
        stripe.reads.mockImplementationOnce(async () =>
          subscription({ id: 'sub_owned', status: 'active', metadata: { organizationId: 'org-unopened', plan: starter.key } })
        );
        expect(
          await deliver(plans, 'checkout.session.completed', { object: 'checkout.session', subscription: 'sub_owned' })
        ).toEqual(OK);
        expect(logs.error).toHaveBeenCalledWith(
          expect.stringContaining('org=org-unopened: stripe sub_owned belongs to another organisation')
        );
      }

      // unopened business has no trial/plan row, no history row, and no checkout settlement
      expect(store.plan('org-unopened')).toBeUndefined();
      expect(await repo.getPlan('org-unopened')).toBeNull();
      expect(store.billing('sub_owned').filter((r) => r.organizationId === 'org-unopened')).toEqual([]);
      expect(await store.db.oursCheckoutReservation.findMany({ where: { organizationId: 'org-unopened' } })).toEqual([
        expect.objectContaining({ externalId: 'sub_owned', settledAt: null, outcome: null }),
      ]);
      expect(JSON.stringify([logs.warn.mock.calls, logs.error.mock.calls])).not.toContain('org-owner');

      // owner still cancels sub_owned cleanly
      vi.setSystemTime(at('10:05:00', '01'));
      stripe.set({
        id: 'sub_owned',
        status: 'canceled',
        ended_at: seconds(at('10:05:00', '01')),
        metadata: { organizationId: 'org-owner', plan: starter.key },
      });
      expect(await deliver(plans, 'customer.subscription.deleted', subEvent('sub_owned', 'org-owner'))).toEqual(OK);
      expect(store.billing('sub_owned')).toEqual([
        expect.objectContaining({ organizationId: 'org-owner', state: 'ended', terminal: true, decided: true }),
      ]);
      if (ownerShape === 'replacement-history-only') {
        expect(store.plan('org-owner')).toMatchObject({ plan: growth.key, externalId: 'sub_replacement' });
      } else {
        expect((await plans.current('org-owner')).status).toBe('ended');
      }

      // when the unopened owner finally signs in later, its full trial starts then
      const firstSignIn = at('09:00:00', '10');
      vi.setSystemTime(firstSignIn);
      const opened = await plans.current('org-unopened', firstSignIn);
      expect(opened.status).toBe('trial');
      expect(opened.row.trialEndsAt).toEqual(dayjs(firstSignIn).add(trialDays(), 'day').toDate());
    }
  );

  it.each(['live-vs-live', 'ended-vs-ended', 'live-vs-ended'] as const)(
    'does not let two competing unopened businesses both start a trial on a first notification (%s)',
    async (kind) => {
      vi.setSystemTime(at('10:00:00'));
      const store = memoryDb();
      const [a, b] = [repoOver(store), repoOver(store)];
      const updateA =
        kind === 'ended-vs-ended'
          ? ended('org-a', at('10:00:00'), true, 'sub_race')
          : live('org-a', 'sub_race', starter.key);
      const updateB =
        kind === 'live-vs-live'
          ? live('org-b', 'sub_race', starter.key)
          : ended('org-b', at('10:00:00'), true, 'sub_race');

      const [resA, resB] = await Promise.all([
        a.plans.applyBillingUpdate('stripe', updateA, at('10:00:00'), 0),
        b.plans.applyBillingUpdate('stripe', updateB, at('10:00:00'), 0),
      ]);

      const history = store.billing('sub_race');
      expect(history).toHaveLength(1);
      const winner = history[0].organizationId as 'org-a' | 'org-b';
      const loser = winner === 'org-a' ? 'org-b' : 'org-a';
      const winningUpdate = winner === 'org-a' ? updateA : updateB;
      expect(winner === 'org-a' ? resB : resA).toEqual({ result: 'other-organisation' });
      expect(winner === 'org-a' ? resA : resB).toEqual({
        result: winningUpdate.state === 'live' ? 'started' : 'recorded',
      });
      // losing organisation never started a trial or got a plan row
      expect(store.plan(loser)).toBeUndefined();
      expect(await a.repo.getPlan(loser)).toBeNull();
      // winning organisation got the expected row, with trialDays() timing if an ended notification won
      const winnerPlan = store.plan(winner)!;
      if (winningUpdate.state === 'live') {
        expect(winnerPlan).toMatchObject({
          plan: starter.key,
          paymentProvider: 'stripe',
          externalId: 'sub_race',
          trialEndsAt: null,
          billingRevision: 1,
        });
      } else {
        expect(winnerPlan).toMatchObject({
          plan: 'trial',
          paymentProvider: 'none',
          externalId: null,
          trialEndsAt: dayjs(at('10:00:00')).add(trialDays(), 'day').toDate(),
          billingRevision: 1,
        });
      }
    }
  );

  it('handles legitimate brand-new live and ended notifications for a claimant without a plan row, and leaves unknown prices untouched', async () => {
    vi.setSystemTime(at('10:00:00'));
    const store = memoryDb();
    const { repo, plans } = repoOver(store);
    const stripe = fakeStripe();

    // unknown price for an unopened business creates no plan row or history
    stripe.set({
      id: 'sub_unknown',
      metadata: { organizationId: 'org-unknown-price' },
      items: { data: [{ id: 'si_1', price: { lookup_key: 'not_ours' } }] },
    });
    expect(await deliver(plans, 'customer.subscription.updated', subEvent('sub_unknown', 'org-unknown-price'))).toEqual(OK);
    expect(await repo.getPlan('org-unknown-price')).toBeNull();
    expect(store.billing('sub_unknown')).toEqual([]);

    // legitimate brand-new live subscription for an unopened business starts and cancels cleanly
    stripe.set({ id: 'sub_new_live', metadata: { organizationId: 'org-new-live', plan: starter.key } });
    expect(await deliver(plans, 'customer.subscription.updated', subEvent('sub_new_live', 'org-new-live'))).toEqual(OK);
    expect(store.plan('org-new-live')).toMatchObject({
      plan: starter.key,
      paymentProvider: 'stripe',
      externalId: 'sub_new_live',
      trialEndsAt: null,
      billingRevision: 1,
    });
    vi.setSystemTime(at('10:05:00'));
    stripe.set({
      id: 'sub_new_live',
      status: 'canceled',
      ended_at: seconds(at('10:05:00')),
      metadata: { organizationId: 'org-new-live', plan: starter.key },
    });
    expect(await deliver(plans, 'customer.subscription.deleted', subEvent('sub_new_live', 'org-new-live'))).toEqual(OK);
    expect((await plans.current('org-new-live')).status).toBe('ended');

    // legitimate brand-new ended notification for an unopened business records the end with trialDays() timing
    vi.setSystemTime(at('10:10:00'));
    expect(
      await plans.applyBillingUpdate('stripe', ended('org-new-ended', at('10:10:00'), true, 'sub_new_ended'), at('10:10:00'), 0)
    ).toEqual({ result: 'recorded' });
    expect(store.plan('org-new-ended')).toMatchObject({
      plan: 'trial',
      paymentProvider: 'none',
      externalId: null,
      trialEndsAt: dayjs(at('10:10:00')).add(trialDays(), 'day').toDate(),
      billingRevision: 1,
    });
    // delayed live confirmation after that recorded end cannot grant a paid plan and ends the trial
    vi.setSystemTime(at('10:11:00'));
    expect(await plans.applyBillingUpdate('stripe', live('org-new-ended', 'sub_new_ended', starter.key), at('10:11:00'), 1)).toEqual({
      result: 'ended-before',
    });
    expect((await plans.current('org-new-ended')).status).toBe('ended');
  });
});
