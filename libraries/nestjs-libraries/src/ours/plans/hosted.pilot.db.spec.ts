// OURS (2026-12-17): two independent pools, fictional workspaces and no provider.
import { statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanRepository } from './plan.repository';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
function disposable() {
  try {
    const db = new URL(url);
    const socket = db.searchParams.get('host');
    return db.hostname === 'localhost' && db.port === '55737' &&
      db.searchParams.get('schema') === 'hosted_gate_qa' &&
      /^\/private\/tmp\/kn-db\.\w{8}$/.test(socket) && statSync(socket + '/.s.PGSQL.55737').isSocket();
  } catch {
    return false;
  }
}
const audit = { actor: 'fictional-operator', reason: 'local rehearsal' };
const planKey = SCHEDULER_STANDARD.key;
const scope = 'stripe:fixture:acct_fixture_A';
const deadline = () => new Date(Date.now() + 60_000);

describe.skipIf(!disposable())('hosted Standard purchase gate on disposable PostgreSQL', () => {
  function pool() {
    const db = new PrismaClient({ datasources: { db: { url } } });
    const model = { model: db } as never;
    const plans = new PlanRepository(model, model, model, model);
    return { db, plans, gate: plans.hostedPilot() };
  }
  let db: PrismaClient, plans: PlanRepository, gate: ReturnType<PlanRepository['hostedPilot']>;
  let peer: ReturnType<typeof pool>;
  beforeAll(() => {
    ({ db, plans, gate } = pool());
    peer = pool();
  });
  const orgs: string[] = [];
  const users: string[] = [];

  async function workspace() {
    const organizationId = randomUUID();
    const ownerId = randomUUID();
    orgs.push(organizationId);
    users.push(ownerId);
    await db.user.create({ data: {
      id: ownerId, email: ownerId + '@example.test', timezone: 0, activated: true, providerName: 'LOCAL',
    } });
    await db.organization.create({ data: {
      id: organizationId, name: 'Fictional business', users: { create: { userId: ownerId, role: 'SUPERADMIN' } },
    } });
    await plans.startTrial(organizationId, new Date(Date.now() + 86400_000));
    await db.oursUsageCounter.createMany({ data:
      ['publicTrialSignups', 'schedulerTrialSignups'].map(metric => ({
        organizationId, period: 'lifetime', metric, used: 1,
      })),
    });
    return { organizationId, ownerId, environment: 'fixture' as const, account: 'acct_fixture_A', planKey, revision: 1 };
  }
  let target: Awaited<ReturnType<typeof workspace>>;
  const where = () => ({ organizationId: target.organizationId });
  const slot = () => db.oursHostedPilot.findUnique({ where: where() });
  const approve = async () => {
    expect(await gate.enrol(target, audit)).toBe(true);
    expect(await peer.gate.changeApproval(target, 0, deadline(), audit)).toBe(true);
  };

  beforeEach(async () => {
    target = await workspace();
    vi.stubGlobal('fetch', vi.fn(() => { throw Error('unexpected provider call'); }));
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    const requests = fetch;
    vi.unstubAllGlobals();
    const filter = { where: { organizationId: { in: orgs } } };
    await db.oursHostedChange.deleteMany(filter);
    await db.oursBillingSubscription.deleteMany(filter);
    await db.oursCheckoutReservation.deleteMany(filter);
    await db.oursPlanSubscription.deleteMany(filter);
    await db.oursHostedPilot.deleteMany(filter);
    await db.oursUsageCounter.deleteMany(filter);
    await db.subscription.deleteMany(filter);
    await db.userOrganization.deleteMany(filter);
    await db.organization.deleteMany({ where: { id: { in: orgs } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    orgs.length = users.length = 0;
    expect(requests).not.toHaveBeenCalled();
  });
  afterAll(async () => { await Promise.all([db.$disconnect(), peer.db.$disconnect()]); });

  it('arbitrates the sole slot across workspaces and starts with no offer', async () => {
    const other = await workspace();
    const results = await Promise.all([gate.enrol(target, audit), peer.gate.enrol(other, audit)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const winner = results[0] ? target : other;
    const loser = results[0] ? other : target;
    expect(await gate.enrol(winner, audit)).toBe(false);
    expect(await gate.enrol(loser, audit)).toBe(false);
    expect(await gate.reserve({ ...winner, revision: 0 })).toBeNull();
    expect(await gate.changeApproval(loser, 0, deadline(), audit)).toBe(false);
    expect(await db.oursPlanSubscription.findUnique({ where: { organizationId: loser.organizationId } }))
      .toMatchObject({ hostedScope: null });
  });

  it('keeps a reviewer with only the public marker isolated and refuses production', async () => {
    const reviewer = await workspace();
    await db.oursUsageCounter.deleteMany({ where: {
      organizationId: reviewer.organizationId, metric: 'schedulerTrialSignups',
    } });
    expect(await gate.enrol(reviewer, audit)).toBe(false);
    expect(await gate.enrol({ ...target, environment: 'live' as never }, audit)).toBe(false);
    expect(await gate.enrol({ ...target, ownerId: reviewer.ownerId }, audit)).toBe(false);
    await approve();
    for (const request of [reviewer, { ...target, ownerId: reviewer.ownerId }, { ...target, planKey: 'starter' },
      { ...target, account: 'acct_fixture_B' }, { ...target, environment: 'test' as never }]) {
      expect(await gate.canPurchase(request)).toBe(false);
      expect(await gate.reserve(request)).toBeNull();
    }
    expect(await plans.canUseAutumnSandbox(reviewer.organizationId)).toBe(true);
    expect(await plans.canUseAutumnSandbox(target.organizationId)).toBe(false);
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', 'true');
    expect(await gate.reserve(target)).toBeNull();
    vi.unstubAllEnvs();
    vi.stubEnv('NODE_ENV', 'production');
    expect(await gate.reserve(target)).toBeNull();
    expect(await slot()).toMatchObject({ revision: 1, reservationId: null });
  });

  it('blocks the nominated scheduler sandbox before any request for the enrolled owner', async () => {
    await approve();
    vi.stubEnv('FRONTEND_URL', 'http://127.0.0.1:4200');
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', 'test');
    vi.stubEnv('OURS_STRIPE_STANDARD_PRICE_ID', 'price_fixture');
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'rk_test_fictional');
    vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', 'whsec_fictional');
    vi.stubEnv('OURS_SCHEDULER_AUTUMN', 'sandbox');
    vi.stubEnv('OURS_SCHEDULER_AUTUMN_SECRET_KEY', 'am_sk_test_fixture');
    vi.stubEnv('OURS_SCHEDULER_AUTUMN_ORG_ID', target.organizationId);
    await expect(plans.schedulerAccess(target.organizationId)).rejects.toMatchObject({ status: 403 });
    expect(await plans.schedulerCheckoutState(target.organizationId, {
      paymentProvider: 'none', externalId: null,
    })).toBe('blocked');
  });

  it('audits explicit changes and rejects stale revisions even after reopening', async () => {
    expect(await gate.enrol(target, audit)).toBe(true);
    const end = deadline();
    for (const invalid of [new Date(), new Date(NaN), new Date(Date.now() + 16 * 60_000)]) {
      expect(await gate.changeApproval(target, 0, invalid, audit)).toBe(false);
    }
    expect(await gate.changeApproval(target, 0, end, { ...audit, reason: '' })).toBe(false);
    expect(await gate.changeApproval(target, 0, end, audit)).toBe(true);
    expect(await gate.canPurchase(target)).toBe(true);
    expect(await peer.gate.changeApproval(target, 1, null, { ...audit, reason: 'withdrawn' })).toBe(true);
    expect(await gate.reserve(target)).toBeNull();
    expect(await gate.changeApproval(target, 0, end, audit)).toBe(false);
    expect(await gate.changeApproval(target, 2, end, audit)).toBe(true);
    expect(await gate.reserve(target)).toBeNull();
    expect(await gate.canPurchase({ ...target, revision: 3 })).toBe(true);
    expect(await db.oursHostedChange.findMany({ where: where(), orderBy: { revision: 'asc' } })).toMatchObject([
      { revision: 0, action: 'enrol', beforeUntil: null, afterUntil: null },
      { revision: 1, action: 'approve', beforeUntil: null, afterUntil: end, changedAt: expect.any(Date), ...audit },
      { revision: 2, action: 'revoke', beforeUntil: end, afterUntil: null, reason: 'withdrawn', actor: audit.actor },
      { revision: 3, action: 'approve', beforeUntil: null, afterUntil: end },
    ]);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(end);
    expect(await gate.reserve({ ...target, revision: 3 })).toBeNull();
  });

  it('reads the exclusive deadline after waiting for the plan lock', async () => {
    await approve();
    const { approvedUntil } = await slot();
    let waiting: () => void;
    const attempt = new Promise<void>(resolve => { waiting = resolve; });
    const model = { model: peer.db.$extends({
      query: { oursPlanSubscription: {
        updateMany({ args, query }) {
          waiting();
          return query(args);
        },
      } },
    }) } as never;
    const waitingGate = new PlanRepository(model, model, model, model).hostedPilot();
    let purchase: Promise<string | null>;
    vi.useFakeTimers({ toFake: ['Date'] });
    await db.$transaction(async tx => {
      await tx.oursPlanSubscription.update({ where: where(), data: { updatedAt: new Date() } });
      purchase = waitingGate.reserve(target);
      await attempt;
      vi.setSystemTime(approvedUntil);
    });
    expect(await purchase).toBeNull();
    expect(await db.oursCheckoutReservation.count({ where: where() })).toBe(0);
  });

  it('commits one page and consumes approval once across independent pools', async () => {
    await approve();
    const results = await Promise.all([gate.reserve(target), peer.gate.reserve(target)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const reservationId = results.find(Boolean);
    expect(await slot()).toMatchObject({ revision: 2, approvedUntil: null, reservationId });
    expect(await gate.reserve(target)).toBeNull();
    expect(await gate.changeApproval(target, 2, deadline(), audit)).toBe(false);
    expect(await db.oursCheckoutReservation.findMany({ where: where() })).toMatchObject([
      { id: reservationId, hostedScope: scope, sessionDigest: null, settledAt: null },
    ]);
    expect(await db.oursHostedChange.findFirst({ where: { ...where(), revision: 2 } })).toMatchObject({
      action: 'reserve', reservationId, actor: target.ownerId, beforeUntil: expect.any(Date), afterUntil: null,
    });
    expect((await plans.accountClosure(target.ownerId, [target.organizationId])).sole[0].openCheckouts).toBe(1);
  });

  it('serialises revocation against purchase and never reopens an ambiguous reservation', async () => {
    await approve();
    const [revoked, page] = await Promise.all([
      gate.changeApproval(target, 1, null, audit), peer.gate.reserve(target),
    ]);
    expect(revoked).toBe(page === null);
    expect(await gate.reserve(target)).toBeNull();
    expect(await slot()).toMatchObject({ revision: 2, approvedUntil: null, reservationId: page });
    expect(await db.oursCheckoutReservation.count({ where: where() })).toBe(revoked ? 0 : 1);
  });

  it('rolls back the page and consumption if its audit insert fails', async () => {
    await approve();
    await db.oursHostedChange.create({ data: {
      ...where(), hostedScope: scope, revision: 2, action: 'collision', ...audit, changedAt: new Date(),
    } });
    await expect(gate.reserve(target)).rejects.toMatchObject({ code: 'P2002' });
    expect(await slot()).toMatchObject({ revision: 1, approvedUntil: expect.any(Date), reservationId: null });
    expect(await db.oursCheckoutReservation.count({ where: where() })).toBe(0);
  });

  it('rechecks owner, both markers, closure, upstream billing and history after preflight', async () => {
    await approve();
    expect(await gate.canPurchase(target)).toBe(true);
    const blocked = async () => expect(await peer.gate.reserve(target)).toBeNull();
    const filter = { where: where() };
    await db.userOrganization.updateMany({ ...filter, data: { disabled: true } });
    await blocked();
    await db.userOrganization.updateMany({ ...filter, data: { disabled: false } });
    await db.user.update({ where: { id: target.ownerId }, data: { activated: false } });
    await blocked();
    await db.user.update({ where: { id: target.ownerId }, data: { activated: true } });
    for (const metric of ['publicTrialSignups', 'schedulerTrialSignups']) {
      await db.oursUsageCounter.updateMany({ where: { ...where(), metric }, data: { used: 2 } });
      await blocked();
      await db.oursUsageCounter.updateMany({ where: { ...where(), metric }, data: { used: 1 } });
    }
    await plans.holdAccount(target.ownerId, 'attempt', [target.organizationId], deadline(), null, () => {});
    await blocked();
    await plans.releaseAccount('attempt', [target.organizationId]);
    await db.subscription.create({ data: { ...where(), subscriptionTier: 'STANDARD', period: 'MONTHLY', totalChannels: 1 } });
    await blocked();
    await db.subscription.deleteMany(filter);
    await db.oursCheckoutReservation.create({ data: { ...where(), paymentProvider: 'stripe' } });
    await blocked();
    await db.oursCheckoutReservation.deleteMany(filter);
    await db.oursBillingSubscription.create({ data: {
      ...where(), paymentProvider: 'stripe', externalId: randomUUID(), state: 'ended', terminal: true, observedAt: new Date(),
    } });
    await blocked();
    await db.oursBillingSubscription.deleteMany(filter);
    expect(await gate.canPurchase(target)).toBe(true);
    await db.oursPlanSubscription.update({ ...filter, data: { trialEndsAt: deadline() } });
    await blocked();
    expect(await gate.changeApproval(target, 1, null, audit)).toBe(true);
  });

  it('quarantines existing unscoped evidence and forbids changing the scope of issued evidence', async () => {
    await approve();
    const reservationId = await gate.reserve(target);
    const page = { ...target, reservationId, checkoutId: 'cs_fixture_conflict' };
    expect(await gate.bindCheckout(page)).toBe(true);
    const externalId = 'sub_fixture_conflict';
    await db.oursBillingSubscription.create({ data: {
      ...where(), paymentProvider: 'stripe', externalId, state: 'live', observedAt: new Date(),
    } });
    expect(await gate.recordLiveSighting(page, externalId)).toBe(false);
    expect(await db.oursBillingSubscription.findFirst({ where: where() })).toMatchObject({ hostedScope: null });
    expect(await db.oursCheckoutReservation.findFirst({ where: where() })).toMatchObject({ externalId: null });
    await expect(db.oursHostedPilot.update({
      where: where(), data: { hostedScope: 'stripe:fixture:acct_fixture_B' },
    })).rejects.toThrow(/foreign key constraint/i);
    expect(await slot()).toMatchObject({ hostedScope: scope });
  });

  it('binds one immutable fixture chain and refuses unscoped, cross-account and cross-mode replay', async () => {
    await approve();
    const orgId = target.organizationId;
    const reservationId = await gate.reserve(target);
    const checkoutId = 'cs_fixture_one';
    const externalId = 'sub_fixture_one';
    const page = { ...target, checkoutId, reservationId };
    const wrong = [{ ...page, account: 'acct_fixture_B' }, { ...page, environment: 'live' as never },
      { ...page, reservationId: randomUUID() }, { ...page, ownerId: randomUUID() }];
    expect(await plans.openCheckout(orgId, 'stripe')).toBeNull();
    expect(await plans.setPlan(orgId, 'starter', 'test')).toBe(false);
    await expect(plans.bindCheckout(orgId, reservationId, checkoutId)).rejects.toThrow();
    for (const other of wrong) expect(await gate.bindCheckout(other)).toBe(false);
    expect(await gate.recordLiveSighting(page, externalId)).toBe(false);
    expect(await gate.bindCheckout(page)).toBe(true);
    expect(await gate.bindCheckout({ ...page, checkoutId: 'cs_fixture_two' })).toBe(false);
    for (const other of [...wrong, { ...page, checkoutId: 'cs_fixture_two' }]) {
      expect(await gate.recordLiveSighting(other, externalId)).toBe(false);
    }
    const update = { orgId, externalId, state: 'live' as const, planKey: 'starter' };
    expect(await plans.billingRevision(orgId, { update, paymentProvider: 'stripe', observedAt: new Date() })).toBe(0);
    expect(await plans.applyBillingUpdate('stripe', update, new Date())).toEqual({ result: 'scope-mismatch' });
    expect(await plans.settleCheckout('stripe', { orgId, checkoutId, subscription: externalId })).toEqual({ result: 'unknown' });
    expect(await gate.recordLiveSighting(page, externalId)).toBe(true);
    expect(await peer.gate.recordLiveSighting(page, externalId)).toBe(true);
    expect(await gate.recordLiveSighting(page, 'sub_fixture_two')).toBe(false);
    expect(await plans.billingForManagement(orgId, 'stripe')).toBeNull();
    expect(await plans.stripeCheckoutState(orgId, externalId)).toBe('unknown');
    expect(await db.oursBillingSubscription.findMany({ where: where() })).toMatchObject([
      { hostedScope: scope, externalId, decided: false, liveRevision: 1 },
    ]);
    expect(await db.oursPlanSubscription.findUnique({ where: where() })).toMatchObject({
      hostedScope: scope, plan: 'trial', billingRevision: 1, standardPaidThrough: null,
    });
    expect(await db.oursCheckoutReservation.findFirst({ where: where() })).toMatchObject({
      hostedScope: scope, externalId, settledAt: null, sessionDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });
});
