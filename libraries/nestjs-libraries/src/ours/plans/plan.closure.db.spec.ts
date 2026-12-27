// OURS: account closure and payment pages on a real PostgreSQL (pre-launch,
// 12/12/2026). Closure, a payment page and a billing decision for one
// organisation all take its plan row first; this checks that real row locks
// keep them in step, through the real PlanService, PlanRepository and
// account closure check (ours/erasure/account.deletion.ts). Closure reads
// who owns each business only once it holds the plan rows, so two owners
// closing their accounts at once can't each leave it to the other; a
// subscription the plan moves off stays on record until it is over; the
// check before upstream's cancellation holds the businesses that go, for one
// closure attempt at a time (two tabs of one account included), which lets
// go of only its own hold; and a completed page settles with the decision
// about its own subscription.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine (localhost) with this schema pushed and the Prisma client
// generated from it. Never point it at a shared or production database. It
// writes made-up users (example.test addresses), organisations and their
// memberships, and ours_plan_subscription, ours_billing_subscription and
// ours_checkout_reservation rows for those organisations and other ids it
// makes up, and removes them all afterwards. Checkout Session ids are made
// up, in Stripe's shape.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { Prisma, PrismaClient, Role } from '@prisma/client';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import {
  checkedDeletionOrgs,
  DeletionHold,
  holdDeletionOrgs,
  recheckDeletionOrgs,
  releaseDeletionOrgs,
} from '@gitroom/nestjs-libraries/ours/erasure/account.deletion';
import { StripePaymentProvider } from './plan.stripe';
import type { BillingUpdate } from '@gitroom/nestjs-libraries/ours/plans/plan.payment';

// made-up Checkout Session ids shaped like Stripe's test ones, and what we keep of one
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const sessionId = () =>
  `cs_test_a1${[...createHash('sha512').update(randomUUID()).digest()]
    .slice(0, 56)
    .map((b) => ALPHABET[b % ALPHABET.length])
    .join('')}`;
const digest = (id: string) => createHash('sha256').update(id).digest('hex');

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
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!onThisMachine(url))('account closure and payment pages on PostgreSQL', () => {
  const clients: PrismaClient[] = [];
  const orgs: string[] = [];
  const people: string[] = [];
  // the account being closed, an owner of every organisation made here
  let OWNER: string;
  // pause the next transaction just after it takes its first plan row
  const afterLock: Pause[] = [];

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

  // a fresh PlanService and PlanRepository on its own connection pool, as
  // after a restart
  const appOn = () => {
    const db = new PrismaClient({ datasources: { db: { url } } });
    clients.push(db);
    const model = { model: db } as never;
    const transaction = {
      model: {
        $transaction: async (run: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
          const pause = afterLock.shift();
          // generous waits: the tests hold transactions open on purpose
          return db.$transaction((tx) => run(pause ? holdAfterLock(tx, pause) : tx), { maxWait: 30_000, timeout: 30_000 });
        },
      },
    } as never;
    const repo = new PlanRepository(model, model, model, transaction);
    const plans = new PlanService(repo, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
    // the last step of account closure for userId, an owner of these
    // organisations. checked: the ones the check before upstream's
    // cancellation let go (UsersController); hold: that attempt's hold
    const closeAs = (userId: string, ids: string[], checked: string[], hold?: DeletionHold) =>
      checkedDeletionOrgs(userId, repo, async () => ids.map((id) => ({ id })), { checked, hold });
    // OWNER's, after a check that let all of them go
    const close = (...ids: string[]) => closeAs(OWNER, ids, ids);
    return { db, repo, plans, close, closeAs };
  };

  // a made-up account
  const person = async (over: Partial<Prisma.UserUncheckedCreateInput> = {}) => {
    const id = randomUUID();
    people.push(id);
    await main.db.user.create({
      data: { id, email: `closure-${id}@example.test`, providerName: 'LOCAL', timezone: 0, ...over },
      select: { id: true },
    });
    return id;
  };
  // a made-up organisation OWNER owns, with these other owners
  const newOrg = async (...owners: string[]) => {
    const id = randomUUID();
    orgs.push(id);
    await main.db.organization.create({
      data: {
        id,
        name: 'Closure test (fictional)',
        users: { create: [OWNER, ...owners].map((userId) => ({ userId, role: Role.SUPERADMIN })) },
      },
      select: { id: true },
    });
    return id;
  };
  const membership = (organizationId: string, userId: string, data: Prisma.UserOrganizationUncheckedUpdateInput) =>
    main.db.userOrganization.update({ where: { userId_organizationId: { userId, organizationId } }, data, select: { id: true } });
  const owners = async (organizationId: string) =>
    (
      await main.db.userOrganization.findMany({
        where: { organizationId, role: Role.SUPERADMIN },
        select: { userId: true },
      })
    ).map(({ userId }) => userId);
  const records = (organizationId: string) =>
    main.db.oursBillingSubscription.findMany({
      where: { organizationId },
      select: { externalId: true, state: true, terminal: true },
      orderBy: { createdAt: 'asc' },
    });
  const t = (s: number) => new Date(Date.now() - 3600_000 + s * 1000);
  const live = (orgId: string, externalId: string): BillingUpdate => ({ state: 'live', orgId, externalId, planKey: 'starter' });
  const cancelled = (orgId: string, externalId: string, at: Date): BillingUpdate => ({
    state: 'ended',
    orgId,
    externalId,
    endedAt: at,
    terminal: true,
  });
  const blockedBy = (reason: string) => ({ response: expect.objectContaining({ deletionBlocked: reason }) });

  let main: ReturnType<typeof appOn>;
  beforeAll(async () => {
    main = appOn();
    await main.db.$connect();
    OWNER = await person();
  });
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterAll(async () => {
    if (main) {
      await main.db.oursBillingSubscription.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.oursCheckoutReservation.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.oursPlanSubscription.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.userOrganization.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.oursFileRemoval.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.integration.deleteMany({ where: { organizationId: { in: orgs } } });
      await main.db.organization.deleteMany({ where: { id: { in: orgs } } });
      await main.db.user.deleteMany({ where: { id: { in: people } } });
    }
    await Promise.all(clients.map((c) => c.$disconnect()));
    vi.restoreAllMocks();
  });

  // the plan row, and how many of its payment pages still hold closure
  const row = async (orgId: string) => ({
    ...(await main.db.oursPlanSubscription.findUnique({
      where: { organizationId: orgId },
      select: { plan: true, closedAt: true },
    })),
    openCheckouts: await main.db.oursCheckoutReservation.count({ where: { organizationId: orgId, settledAt: null } }),
  });
  // a payment page opened for the organisation and tied to a new made-up id
  const openPage = async (app: ReturnType<typeof appOn>, orgId: string) => {
    const reservation = await app.repo.openCheckout(orgId, 'stripe');
    expect(reservation).toEqual(expect.any(String));
    const id = sessionId();
    await app.repo.bindCheckout(orgId, reservation!, id);
    return id;
  };

  it('keeps management and the closure hold for an unverified first payment during rollback', async () => {
    const org = await newOrg();
    const subscription = 'sub_' + randomUUID();
    const before = await main.plans.current(org);
    const checkoutId = await openPage(main, org);
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_test_fictional');
    vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', 'whsec_fictional');
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    const manage = vi.spyOn(StripePaymentProvider.prototype, 'manageUrl').mockResolvedValue('https://billing.example.test/');
    try {
      const app = appOn();
      expect((await app.plans.overview(org, true)).billing.canManage).toBe(false);
      await expect(app.plans.manageBilling(org, true)).rejects.toMatchObject({ status: 400 });
      expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId, subscription }))
        .toMatchObject({ result: 'waiting' });
      expect((await app.plans.overview(org, false)).billing.canManage).toBe(false);
      await expect(app.plans.manageBilling(org, false)).rejects.toMatchObject({ status: 403 });
      expect(manage).not.toHaveBeenCalled();
      const view = await app.plans.overview(org, true);
      expect(view.billing).toMatchObject({ canManage: true, canChange: false, trialOnly: true });
      expect(view.plans).toEqual([]);
      expect(await app.plans.manageBilling(org, true)).toEqual({ url: 'https://billing.example.test/' });
      expect(manage).toHaveBeenCalledWith(org, { paymentProvider: 'stripe', externalId: subscription });
      expect(await app.plans.current(org)).toEqual(before);
      expect(await records(org)).toEqual([]);
      await expect(app.close(org)).rejects.toMatchObject(blockedBy('pending'));
      expect(await row(org)).toMatchObject({ openCheckouts: 1, closedAt: null });
      await app.plans.applyBillingUpdate('stripe', cancelled(org, subscription, t(0)));
      expect((await app.plans.overview(org, true)).billing.canManage).toBe(false);
      expect(await row(org)).toMatchObject({ openCheckouts: 0, plan: 'trial' });
    } finally {
      manage.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('rejects unrelated, abandoned and conflicting subscriptions for billing management', async () => {
    const org = await newOrg();
    const other = await newOrg();
    await main.plans.current(org);
    const subscription = 'sub_' + randomUUID();
    const checkoutId = await openPage(main, org);
    const link = () => main.repo.billingForManagement(org, 'stripe');
    await main.repo.settleCheckout('stripe', { orgId: other, checkoutId, subscription });
    await main.repo.settleCheckout('other', { orgId: org, checkoutId, subscription });
    expect(await link()).toBeNull();
    await main.repo.settleCheckout('stripe', { orgId: org, checkoutId });
    await main.repo.settleCheckout('stripe', { orgId: org, checkoutId, subscription });
    expect(await link()).toBeNull();
    const bound = await openPage(main, org);
    await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: bound, subscription });
    expect(await main.repo.billingForManagement(org, 'other')).toBeNull();
    expect(await link()).toEqual({ paymentProvider: 'stripe', externalId: subscription });
    await main.plans.applyBillingUpdate('stripe', live(other, subscription));
    expect(await link()).toBe('conflict');
    await main.plans.applyBillingUpdate('stripe', cancelled(other, subscription, t(0)));
    expect(await link()).toBe('conflict');
  });

  it('makes a payment page wait while closure holds the plan row, then refuses it', async () => {
    const org = await newOrg();
    await main.plans.current(org);
    const holding = gate();
    const release = gate();
    afterLock.push(async () => {
      holding.open();
      await release.opened;
    });
    const closure = main.close(org);
    await holding.opened;
    let finished = false;
    const page = appOn().repo.openCheckout(org, 'stripe').finally(() => (finished = true));
    await settle();
    // still waiting on the lock
    expect(finished).toBe(false);
    release.open();
    await closure;
    expect(await page).toBeNull();
    expect(await row(org)).toMatchObject({ openCheckouts: 0, closedAt: expect.any(Date) });
  });

  it('refuses closure once a payment page is recorded, and closes nothing', async () => {
    const org = await newOrg();
    await main.plans.current(org);
    await openPage(main, org);
    await expect(appOn().close(org)).rejects.toMatchObject(blockedBy('pending'));
    expect(await row(org)).toMatchObject({ openCheckouts: 1, closedAt: null });
  });

  it('agrees with the first payment page of a business closure finds no plan row for', async () => {
    for (const closureFirst of [true, false]) {
      const org = await newOrg();
      const page = async () => {
        await main.plans.current(org);
        return main.repo.openCheckout(org, 'stripe');
      };
      if (closureFirst) {
        const holding = gate();
        const release = gate();
        afterLock.push(async () => {
          holding.open();
          await release.opened;
        });
        const closure = main.close(org);
        await holding.opened;
        const opened = page();
        await settle();
        release.open();
        await closure;
        expect(await opened).toBeNull();
        expect(await row(org)).toMatchObject({ openCheckouts: 0, closedAt: expect.any(Date) });
      } else {
        expect(await page()).toEqual(expect.any(String));
        await expect(main.close(org)).rejects.toMatchObject(blockedBy('pending'));
        expect(await row(org)).toMatchObject({ openCheckouts: 1, closedAt: null });
      }
    }
  });

  it('never both closes a business and opens a page for it, with twenty pages at once', async () => {
    for (let round = 0; round < 3; round++) {
      const org = await newOrg();
      if (round > 0) {
        await main.plans.current(org);
      }
      const apps = Array.from({ length: 4 }, appOn);
      const pages = Array.from({ length: 20 }, (_, i) => async () => {
        await apps[i % 4].plans.current(org);
        return apps[i % 4].repo.openCheckout(org, 'stripe');
      });
      const closure = apps[round % 4].close(org).then(
        () => 'closed',
        (e) => e?.response?.deletionBlocked
      );
      const opened = await Promise.all(pages.map((p, i) => (i === 10 * round ? closure.then(p) : p())));
      const counted = opened.filter(Boolean).length;
      const state = await row(org);
      if ((await closure) === 'closed') {
        // every page was refused, so none can start a subscription
        expect(state).toMatchObject({ openCheckouts: 0, closedAt: expect.any(Date) });
        expect(counted).toBe(0);
      } else {
        expect(await closure).toBe('pending');
        expect(state).toMatchObject({ openCheckouts: counted, closedAt: null });
        expect(counted).toBeGreaterThan(0);
      }
    }
  });

  it('agrees with a billing decision holding the row: the subscription blocks closure', async () => {
    const org = await newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.current(org);
    const page = await openPage(main, org);
    const holding = gate();
    const release = gate();
    afterLock.push(async () => {
      holding.open();
      await release.opened;
    });
    const confirmation = main.plans.applyBillingUpdate('stripe', live(org, sub), t(0));
    await holding.opened;
    let finished = false;
    const closure = appOn()
      .close(org)
      .finally(() => (finished = true));
    closure.catch(() => undefined);
    await settle();
    expect(finished).toBe(false);
    release.open();
    await confirmation;
    // the subscription now blocks closure; the page waits for its own event
    await expect(closure).rejects.toMatchObject(blockedBy('subscription'));
    expect(await row(org)).toMatchObject({ plan: 'starter', openCheckouts: 1, closedAt: null });
    expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: page, subscription: sub })).toMatchObject({
      result: 'settled',
    });
    expect(await row(org)).toMatchObject({ openCheckouts: 0 });

    // cancelled for good, after a restart: closure goes through
    const restarted = appOn();
    await restarted.plans.applyBillingUpdate('stripe', cancelled(org, sub, t(10)), t(10));
    // a late copy of the confirmation changes nothing
    await restarted.plans.applyBillingUpdate('stripe', live(org, sub), t(5));
    await restarted.close(org);
    expect(await row(org)).toMatchObject({ plan: 'trial', openCheckouts: 0, closedAt: expect.any(Date) });
  });

  it('settles a page once, and only that page, however many copies of its event finish at once', async () => {
    const org = await newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.current(org);
    const paid = await openPage(main, org);
    await openPage(main, org);
    const deliveries = Array.from({ length: 10 }, async (_, i) => {
      const app = appOn();
      await app.plans.applyBillingUpdate('stripe', live(org, sub), t(i));
      return app.repo.settleCheckout('stripe', { orgId: org, checkoutId: paid, subscription: sub });
    });
    const done = await Promise.allSettled(deliveries);
    expect(done.filter((d) => d.status === 'rejected')).toEqual([]);
    const results = done.map((d) => (d as PromiseFulfilledResult<{ result: string }>).value.result);
    expect(results.filter((r) => r === 'settled')).toHaveLength(1);
    expect(results.filter((r) => r === 'already')).toHaveLength(9);
    // the other page could still be paid
    expect(await row(org)).toMatchObject({ plan: 'starter', openCheckouts: 1 });
    await expect(main.close(org)).rejects.toMatchObject(blockedBy('subscription'));
  });

  it('keeps a new page open when an older subscription is first heard of, or a page it doesn’t know completes', async () => {
    const org = await newOrg();
    const old = `sub_${randomUUID()}`;
    await main.plans.current(org);
    const page = await openPage(main, org);
    const unpaid = await openPage(main, org);
    // only a digest of each page's id is kept
    const kept = await main.db.oursCheckoutReservation.findMany({ where: { organizationId: org }, orderBy: { createdAt: 'asc' } });
    expect(kept).toEqual([
      expect.objectContaining({ sessionDigest: digest(page), externalId: null, settledAt: null }),
      expect.objectContaining({ sessionDigest: digest(unpaid), externalId: null, settledAt: null }),
    ]);
    expect(JSON.stringify(kept)).not.toContain(page);
    // the first decision ever about an older subscription, cancelled long ago
    await appOn().plans.applyBillingUpdate('stripe', cancelled(org, old, t(-100)), t(1));
    // pages we have no record of, and this page said to be another business's
    expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: sessionId(), subscription: old })).toEqual({
      result: 'unknown',
    });
    expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: sessionId() })).toEqual({ result: 'unknown' });
    expect(await main.repo.settleCheckout('stripe', { orgId: randomUUID(), checkoutId: page })).toEqual({ result: 'unknown' });
    expect(await main.repo.settleCheckout('other', { orgId: org, checkoutId: page })).toEqual({ result: 'unknown' });
    expect(await row(org)).toMatchObject({ openCheckouts: 2 });
    // completed with a subscription nothing is decided about for the business
    // yet: tied to it, and waiting
    const tied = `sub_${randomUUID()}`;
    expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: page, subscription: tied })).toMatchObject({
      result: 'waiting',
    });
    // tied once: said to have completed with another (the old one, decided),
    // or to have expired, it is left open
    expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: page, subscription: old })).toMatchObject({
      result: 'unconfirmed',
    });
    expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: page })).toMatchObject({ result: 'unconfirmed' });
    expect(
      await main.db.oursCheckoutReservation.findFirst({
        where: { organizationId: org, sessionDigest: digest(page) },
        select: { externalId: true, settledAt: true },
      })
    ).toEqual({ externalId: tied, settledAt: null });
    expect(await row(org)).toMatchObject({ openCheckouts: 2 });
    await expect(appOn().close(org)).rejects.toMatchObject(blockedBy('pending'));
    // the other page's own expiry settles it, once
    expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: unpaid })).toMatchObject({ result: 'settled' });
    expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: unpaid })).toMatchObject({ result: 'already' });
    // the decision about the tied subscription settles that page, after a restart
    expect(await appOn().plans.applyBillingUpdate('stripe', cancelled(org, tied, t(2)), t(2))).toMatchObject({
      pages: [expect.any(String)],
    });
    expect(await main.repo.settleCheckout('stripe', { orgId: org, checkoutId: page, subscription: tied })).toMatchObject({
      result: 'already',
    });
    await appOn().close(org);
    expect(await row(org)).toMatchObject({ openCheckouts: 0, closedAt: expect.any(Date) });
  });

  it.each(['completion first', 'decision first', 'together'] as const)(
    'settles a completed page once with the decision about its subscription, %s, and no other page',
    async (order) => {
      const org = await newOrg();
      const sub = `sub_${randomUUID()}`;
      await main.plans.current(org);
      const page = await openPage(main, org);
      await openPage(main, org);
      // a paid-up read kept, but never applied: no decision
      await main.repo.billingRevision(org, {
        paymentProvider: 'stripe',
        update: { state: 'live', orgId: org, externalId: sub, planKey: 'starter' },
        observedAt: t(0),
      });
      const complete = () => appOn().repo.settleCheckout('stripe', { orgId: org, checkoutId: page, subscription: sub });
      const decide = () => appOn().plans.applyBillingUpdate('stripe', live(org, sub), t(1));
      if (order === 'completion first') {
        expect(await complete()).toMatchObject({ result: 'waiting' });
        expect(await decide()).toMatchObject({ result: 'started', pages: [expect.any(String)] });
      } else if (order === 'decision first') {
        expect(await decide()).not.toHaveProperty('pages');
        expect(await complete()).toMatchObject({ result: 'settled' });
      } else {
        const [completed, decided] = await Promise.all([complete(), decide()]);
        // whichever was saved second settled it
        expect([completed.result, decided?.pages?.length ?? 0]).toEqual(
          completed.result === 'settled' ? ['settled', 0] : ['waiting', 1]
        );
      }
      expect(await complete()).toMatchObject({ result: 'already' });
      expect(
        await main.db.oursCheckoutReservation.findFirst({
          where: { organizationId: org, sessionDigest: digest(page) },
          select: { externalId: true, outcome: true, settledAt: true },
        })
      ).toEqual({ externalId: sub, outcome: 'completed', settledAt: expect.any(Date) });
      // the other page could still be paid
      expect(await row(org)).toMatchObject({ plan: 'starter', openCheckouts: 1 });
    }
  );

  it('makes a payment page wait while the check before upstream’s cancellation takes the row, and refuses pages and plans until let go', async () => {
    const org = await newOrg();
    await main.plans.current(org);
    const attempt = randomUUID();
    // a check that refuses changes nothing
    await expect(
      main.repo.holdAccount(OWNER, attempt, [org], new Date(), new Date(Date.now() + 60_000), () => {
        throw new Error('refused');
      })
    ).rejects.toThrow('refused');
    expect(await main.db.oursPlanSubscription.findUnique({ where: { organizationId: org }, select: { closingBy: true } })).toEqual({
      closingBy: null,
    });
    const holding = gate();
    const release = gate();
    afterLock.push(async () => {
      holding.open();
      await release.opened;
    });
    const hold = main.repo.holdAccount(OWNER, attempt, [org], new Date(), new Date(Date.now() + 60_000), () => undefined);
    await holding.opened;
    let finished = false;
    const page = appOn().repo.openCheckout(org, 'stripe').finally(() => (finished = true));
    await settle();
    // still waiting on the lock
    expect(finished).toBe(false);
    release.open();
    expect((await hold).sole.map(({ organizationId }) => organizationId)).toEqual([org]);
    expect(await page).toBeNull();
    // nor is a plan set by hand (test mode)
    expect(await appOn().repo.setPlan(org, 'starter', 'test')).toBe(false);
    expect(await row(org)).toMatchObject({ plan: 'trial', openCheckouts: 0, closedAt: null });
    // another attempt's letting go leaves it, this attempt's lets go: pages open again
    await main.repo.releaseAccount(randomUUID(), [org]);
    expect(await appOn().repo.openCheckout(org, 'stripe')).toBeNull();
    await main.repo.releaseAccount(attempt, [org]);
    expect(await appOn().repo.openCheckout(org, 'stripe')).toEqual(expect.any(String));
    // and a hold that lapsed holds nothing
    await main.db.oursPlanSubscription.update({
      where: { organizationId: org },
      data: { closingBy: attempt, closingUntil: new Date(Date.now() - 1000) },
      select: { id: true },
    });
    expect(await appOn().repo.openCheckout(org, 'stripe')).toEqual(expect.any(String));
  });

  // who holds the organisation for account closure, and until when
  const holdOf = (orgId: string) =>
    main.db.oursPlanSubscription.findUnique({
      where: { organizationId: orgId },
      select: { closingBy: true, closingUntil: true },
    });

  it('lets only one of two tabs of the same account hold a business, however their checks interleave', async () => {
    const org = await newOrg();
    await main.plans.current(org);
    const owned = async () => [{ id: org }];
    const holding = gate();
    const release = gate();
    afterLock.push(async () => {
      holding.open();
      await release.opened;
    });
    const first = holdDeletionOrgs(OWNER, main.repo, owned, [org]);
    await holding.opened;
    let finished = false;
    const second = holdDeletionOrgs(OWNER, appOn().repo, owned, [org]).finally(() => (finished = true));
    second.catch(() => undefined);
    await settle();
    // waiting on the plan row
    expect(finished).toBe(false);
    release.open();
    const held = await first;
    await expect(second).rejects.toMatchObject(blockedBy('unverified'));
    expect(await holdOf(org)).toEqual({ closingBy: held.attempt, closingUntil: expect.any(Date) });
    await releaseDeletionOrgs(main.repo, held);
    expect(await holdOf(org)).toEqual({ closingBy: null, closingUntil: null });
  });

  it('keeps a hold whose cancellation call may be running, and lets a second tab of the same account neither hold nor let go of it', async () => {
    const org = await newOrg();
    await main.plans.current(org);
    const owned = async () => [{ id: org }];
    const first = await holdDeletionOrgs(OWNER, main.repo, owned, [org]);
    // right before upstream's call: still this attempt's, and now it doesn't lapse
    await recheckDeletionOrgs(OWNER, main.repo, owned, first);
    expect(await holdOf(org)).toEqual({ closingBy: first.attempt, closingUntil: null });
    // a second tab of the same account, on another connection pool
    const tab = appOn();
    await expect(checkedDeletionOrgs(OWNER, tab.repo, owned)).rejects.toMatchObject(blockedBy('unverified'));
    await expect(holdDeletionOrgs(OWNER, tab.repo, owned, [org])).rejects.toMatchObject(blockedBy('unverified'));
    // its failed cancellation lets go of its own hold only
    await releaseDeletionOrgs(tab.repo, { attempt: randomUUID(), orgIds: [org] });
    // nor can it close the business on a hold that isn't its own
    await expect(tab.closeAs(OWNER, [org], [org], { attempt: randomUUID(), orgIds: [org] })).rejects.toMatchObject(
      blockedBy('unverified')
    );
    await expect(tab.close(org)).rejects.toMatchObject(blockedBy('unverified'));
    expect(await holdOf(org)).toEqual({ closingBy: first.attempt, closingUntil: null });
    expect(await tab.repo.openCheckout(org, 'stripe')).toBeNull();
    expect(await tab.repo.setPlan(org, 'starter', 'test')).toBe(false);
    // the attempt that holds it checks again before a further call, and closes with its own hold
    await recheckDeletionOrgs(OWNER, appOn().repo, owned, first);
    expect(await appOn().closeAs(OWNER, [org], [org], first)).toEqual([{ id: org }]);
    expect(await holdOf(org)).toEqual({ closingBy: null, closingUntil: null });
    expect(await row(org)).toMatchObject({ closedAt: expect.any(Date), openCheckouts: 0 });
  });

  it('stops an attempt whose hold lapsed before its first call, leaving the attempt that took over', async () => {
    const [org, alone] = [await newOrg(), await newOrg()];
    await Promise.all([main.plans.current(org), main.plans.current(alone)]);
    const lapse = (orgId: string) =>
      main.db.oursPlanSubscription.update({
        where: { organizationId: orgId },
        data: { closingUntil: new Date(Date.now() - 1000) },
        select: { id: true },
      });
    const owned = async () => [{ id: org }];
    const stale = await holdDeletionOrgs(OWNER, main.repo, owned, [org]);
    await lapse(org);
    // a second tab takes over the lapsed hold
    const tab = appOn();
    const current = await holdDeletionOrgs(OWNER, tab.repo, owned, [org]);
    // the stalled attempt can neither start a call nor close, and lets go of nothing
    await expect(recheckDeletionOrgs(OWNER, main.repo, owned, stale)).rejects.toMatchObject(blockedBy('unverified'));
    await expect(main.closeAs(OWNER, [org], [org], stale)).rejects.toMatchObject(blockedBy('unverified'));
    expect(await holdOf(org)).toEqual({ closingBy: current.attempt, closingUntil: expect.any(Date) });
    expect(await row(org)).toMatchObject({ closedAt: null });
    await recheckDeletionOrgs(OWNER, tab.repo, owned, current);
    expect(await tab.closeAs(OWNER, [org], [org], current)).toEqual([{ id: org }]);
    expect(await holdOf(org)).toEqual({ closingBy: null, closingUntil: null });
    // with nobody taking over, a lapsed attempt is refused and lets go of its own hold
    const alsoOwned = async () => [{ id: alone }];
    const lapsed = await holdDeletionOrgs(OWNER, main.repo, alsoOwned, [alone]);
    await lapse(alone);
    await expect(recheckDeletionOrgs(OWNER, main.repo, alsoOwned, lapsed)).rejects.toMatchObject(blockedBy('unverified'));
    expect(await holdOf(alone)).toEqual({ closingBy: null, closingUntil: null });
    expect(await row(alone)).toMatchObject({ closedAt: null });
    expect(await main.repo.openCheckout(alone, 'stripe')).toEqual(expect.any(String));
  });

  it('ties each record to one page id, once, for its own business', async () => {
    const org = await newOrg();
    await main.plans.current(org);
    const taken = await openPage(main, org);
    const second = (await main.repo.openCheckout(org, 'stripe'))!;
    await expect(main.repo.bindCheckout(org, second, taken)).rejects.toThrow();
    await expect(main.repo.bindCheckout(randomUUID(), second, sessionId())).rejects.toThrow();
    await main.repo.bindCheckout(org, second, sessionId());
    await expect(main.repo.bindCheckout(org, second, sessionId())).rejects.toThrow();
    expect(await main.db.oursCheckoutReservation.count({ where: { organizationId: org, sessionDigest: null } })).toBe(0);
  });

  it('gives a closed business no plan from a confirmation that waited on the closure', async () => {
    const org = await newOrg();
    const sub = `sub_${randomUUID()}`;
    await main.plans.current(org);
    const holding = gate();
    const release = gate();
    afterLock.push(async () => {
      holding.open();
      await release.opened;
    });
    const closure = main.close(org);
    await holding.opened;
    const confirmation = appOn().plans.applyBillingUpdate('stripe', live(org, sub), t(0));
    await settle();
    release.open();
    await closure;
    await confirmation;
    expect(await row(org)).toMatchObject({ plan: 'trial', closedAt: expect.any(Date) });
    // kept on record for a person to cancel and refund
    expect(
      await main.db.oursBillingSubscription.findMany({ where: { organizationId: org }, select: { externalId: true, state: true } })
    ).toEqual([{ externalId: sub, state: 'live' }]);
  });

  it('closes several businesses together or none of them, and leaves a shared one only with them', async () => {
    const other = await person();
    const [a, b, shared] = [await newOrg(), await newOrg(), await newOrg(other)];
    await Promise.all([a, b, shared].map((id) => main.plans.current(id)));
    await openPage(main, b);
    await expect(main.closeAs(OWNER, [a, b, shared], [a, b])).rejects.toMatchObject(blockedBy('pending'));
    expect(await row(a)).toMatchObject({ closedAt: null });
    expect(await owners(shared)).toEqual(expect.arrayContaining([OWNER, other]));
    expect(await main.repo.openCheckout(a, 'stripe')).toEqual(expect.any(String));
  });

  // upstream clears the pictures' links next, so this is the last chance
  it('lists the stored channel pictures of the businesses that close, and of no other', async () => {
    const site = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'http://localhost:4200';
    const other = await person();
    const [a, b, shared] = [await newOrg(), await newOrg(), await newOrg(other)];
    const picture = (org: string, name = org) => `http://localhost:4200/uploads/${name}.png`;
    const channel = (organizationId: string, link: string | null) =>
      main.db.integration.create({
        data: { internalId: randomUUID(), organizationId, name: 'Page', providerIdentifier: 'sandbox', type: 'social', token: 'x', picture: link },
      });
    for (const org of [a, b, shared]) await channel(org, picture(org));
    // two channels of one login, one without a picture, one on the platform's own
    // site, and an address too long to list, which must not stop the closure
    const long = picture(a, Array.from({ length: 100 }, () => randomUUID()).join(''));
    for (const link of [picture(a), null, `https://platform.example.test/uploads/${a}-theirs.png`, long]) await channel(a, link);
    const listed = async () =>
      (await main.db.oursFileRemoval.findMany({ where: { organizationId: { in: [a, b, shared] } } })).map((file) => file.path).sort();
    try {
      await Promise.all([a, b, shared].map((id) => main.plans.current(id)));
      const page = await openPage(main, b);
      await expect(main.closeAs(OWNER, [a, b, shared], [a, b])).rejects.toMatchObject(blockedBy('pending'));
      expect(await listed()).toEqual([]);
      await main.db.oursCheckoutReservation.updateMany({ where: { organizationId: b, sessionDigest: digest(page) }, data: { settledAt: new Date() } });
      await main.closeAs(OWNER, [a, b, shared], [a, b]);
      expect(await listed()).toEqual([picture(a), picture(b)].sort());
    } finally {
      process.env.FRONTEND_URL = site;
      if (site === undefined) delete process.env.FRONTEND_URL;
    }
  });

  it('never lets two owners closing their accounts at once each leave the business to the other', async () => {
    const other = await person();
    const org = await newOrg(other);
    await main.plans.current(org);
    const holding = gate();
    const release = gate();
    afterLock.push(async () => {
      holding.open();
      await release.opened;
    });
    // each found the other owner first, so upstream cancelled nothing for it
    const first = main.closeAs(OWNER, [org], []);
    await holding.opened;
    let finished = false;
    const second = appOn()
      .closeAs(other, [org], [])
      .finally(() => (finished = true));
    second.catch(() => undefined);
    await settle();
    // waiting on the plan row, before reading who owns it
    expect(finished).toBe(false);
    release.open();
    expect(await first).toEqual([]);
    // the other is now its last owner: asked to try again
    await expect(second).rejects.toMatchObject(blockedBy('unverified'));
    expect(await owners(org)).toEqual([other]);
    expect(await row(org)).toMatchObject({ closedAt: null });
    expect(await appOn().closeAs(other, [org], [org])).toEqual([{ id: org }]);
    expect(await row(org)).toMatchObject({ closedAt: expect.any(Date) });
  });

  it('counts only another owner who can still look after the business, and still checks the owner’s own disabled membership', async () => {
    const [disabled, inactive, deleted, usable, member] = [
      await person(),
      await person({ activated: false }),
      await person({ deletedAt: new Date() }),
      await person(),
      await person(),
    ];
    const going = [await newOrg(disabled), await newOrg(inactive), await newOrg(deleted), await newOrg(), await newOrg()];
    const [withDisabled, , , ownDisabled, withMember] = going;
    const shared = await newOrg(usable);
    await membership(withDisabled, disabled, { disabled: true });
    await membership(ownDisabled, OWNER, { disabled: true });
    await main.db.userOrganization.create({
      data: { organizationId: withMember, userId: member, role: Role.USER },
      select: { id: true },
    });
    const all = [...going, shared];
    await Promise.all(all.map((id) => main.plans.current(id)));
    // a subscription on any of them stops the lot
    const sub = `sub_${randomUUID()}`;
    await main.plans.applyBillingUpdate('stripe', live(ownDisabled, sub), t(0));
    await expect(main.closeAs(OWNER, all, going)).rejects.toMatchObject(blockedBy('subscription'));
    expect(await owners(shared)).toEqual(expect.arrayContaining([OWNER, usable]));
    await main.plans.applyBillingUpdate('stripe', cancelled(ownDisabled, sub, t(10)), t(10));
    expect((await main.closeAs(OWNER, all, going)).map(({ id }) => id).sort()).toEqual([...going].sort());
    for (const id of going) {
      expect(await row(id)).toMatchObject({ closedAt: expect.any(Date) });
    }
    // OWNER left the shared one, which carries on
    expect(await owners(shared)).toEqual([usable]);
    expect(await row(shared)).toMatchObject({ closedAt: null });
  });

  it('refuses when ownership changed since upstream’s cancellation, closing nothing, then goes on a retry', async () => {
    const other = await person();
    const org = await newOrg(other);
    const demoted = await newOrg();
    await Promise.all([main.plans.current(org), main.plans.current(demoted)]);
    // the other owner leaves after the first check let OWNER leave too
    await main.db.userOrganization.deleteMany({ where: { organizationId: org, userId: other } });
    await expect(main.closeAs(OWNER, [org], [])).rejects.toMatchObject(blockedBy('unverified'));
    // OWNER is no longer an owner of this one
    await membership(demoted, OWNER, { role: Role.ADMIN });
    await expect(main.closeAs(OWNER, [demoted], [demoted])).rejects.toMatchObject(blockedBy('unverified'));
    expect(await owners(org)).toEqual([OWNER]);
    expect(await row(org)).toMatchObject({ closedAt: null });
    expect(await row(demoted)).toMatchObject({ closedAt: null });
    // checked from the start again
    expect(await main.closeAs(OWNER, [org], [org])).toEqual([{ id: org }]);
    // and again after the removal that followed it failed
    expect(await appOn().closeAs(OWNER, [org], [org])).toEqual([{ id: org }]);
    expect(await row(org)).toMatchObject({ closedAt: expect.any(Date) });
  });

  it.each([
    ['a paid plan', 'growth', 'live'],
    ['a plan that ended on it', 'trial', 'ended'],
  ])('keeps a subscription from before records were kept on record when the plan leaves it (%s)', async (_, plan, state) => {
    const org = await newOrg();
    const [legacy, sub] = [`sub_${randomUUID()}`, `sub_${randomUUID()}`];
    await main.plans.current(org);
    await main.db.oursPlanSubscription.update({
      where: { organizationId: org },
      data: { plan, paymentProvider: 'stripe', externalId: legacy, trialEndsAt: plan === 'trial' ? t(-50) : null },
      select: { id: true },
    });
    expect(await appOn().plans.applyBillingUpdate('stripe', live(org, sub), t(0))).toMatchObject({ result: 'started' });
    expect(await records(org)).toEqual(
      expect.arrayContaining([
        { externalId: legacy, state, terminal: false },
        { externalId: sub, state: 'live', terminal: false },
      ])
    );
    // the new one is over; the old one may still renew
    await main.plans.applyBillingUpdate('stripe', cancelled(org, sub, t(10)), t(10));
    await expect(main.close(org)).rejects.toMatchObject(blockedBy('subscription'));
    // the provider says the old one is over for good
    await appOn().plans.applyBillingUpdate('stripe', cancelled(org, legacy, t(20)), t(20));
    expect(await records(org)).toContainEqual({ externalId: legacy, state: 'ended', terminal: true });
    expect(await main.close(org)).toEqual([{ id: org }]);
  });

  it('keeps the plan on a subscription on record for another business, and flags it', async () => {
    const org = await newOrg();
    const elsewhere = randomUUID();
    orgs.push(elsewhere);
    const [legacy, sub] = [`sub_${randomUUID()}`, `sub_${randomUUID()}`];
    await main.plans.current(org);
    await main.db.oursPlanSubscription.update({
      where: { organizationId: org },
      data: { plan: 'growth', paymentProvider: 'stripe', externalId: legacy },
      select: { id: true },
    });
    await main.db.oursBillingSubscription.create({
      data: { organizationId: elsewhere, paymentProvider: 'stripe', externalId: legacy, state: 'ended', terminal: true, observedAt: t(0) },
      select: { id: true },
    });
    expect(await main.plans.applyBillingUpdate('stripe', live(org, sub), t(1))).toEqual({ result: 'held', other: legacy });
    expect(
      await main.db.oursPlanSubscription.findUnique({ where: { organizationId: org }, select: { plan: true, externalId: true } })
    ).toEqual({ plan: 'growth', externalId: legacy });
    expect(await records(elsewhere)).toEqual([{ externalId: legacy, state: 'ended', terminal: true }]);
    expect(await records(org)).toEqual([{ externalId: sub, state: 'live', terminal: false }]);
    await expect(main.close(org)).rejects.toMatchObject(blockedBy('subscription'));
  });
});
