// OURS (2026-12-17): independent single-connection pools on disposable PostgreSQL.
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { PrismaClient, type Prisma } from '@prisma/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HostedPilot } from './hosted.pilot';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL?.replace('&connection_limit=4&', '&connection_limit=1&');
const prefix = 'postgresql://localqa@localhost:55737/postgres?schema=hosted_gate_qa&connection_limit=1&host=';
function disposable() {
  if (!url?.startsWith(prefix)) return false;
  const dir = url.slice(prefix.length);
  return /^\/private\/tmp\/kn-db\.\w{8}$/.test(dir) &&
    statSync(dir + '/.s.PGSQL.55737', { throwIfNoEntry: false })?.isSocket();
}
const note = { actor: 'fixture', reason: 'offline race' };
const digest = (): never => { throw Error('no checkout binding'); };
const marker = 'schedulerTrialSignups';

describe.skipIf(!disposable())('hosted reservation interleavings', () => {
  let a: PrismaClient, b: PrismaClient, gate: HostedPilot, peer: HostedPilot;
  let aPid: number, bPid: number;
  let organizationId: string, ownerId: string, end: Date;
  const where = () => ({ organizationId });
  const request = () => ({
    organizationId, ownerId, account: 'acct_fixture_A', environment: 'fixture' as const,
    planKey: SCHEDULER_STANDARD.key, revision: 1,
  });
  const pid = async (db: PrismaClient) =>
    (await db.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0].pid;

  beforeAll(async () => {
    a = new PrismaClient({ datasources: { db: { url } } });
    b = new PrismaClient({ datasources: { db: { url } } });
    [aPid, bPid] = await Promise.all([pid(a), pid(b)]);
    expect(aPid).not.toBe(bPid);
    gate = new HostedPilot(a, digest);
    peer = new HostedPilot(b, digest);
  });
  afterAll(async () => { await Promise.all([a.$disconnect(), b.$disconnect()]); });
  beforeEach(async () => {
    organizationId = randomUUID();
    ownerId = randomUUID();
    await a.user.create({ data: {
      id: ownerId, email: ownerId+'@example.test', timezone: 0, activated: true, providerName: 'LOCAL',
    } });
    await a.organization.create({ data: {
      id: organizationId, name: 'Offline', users: { create: { userId: ownerId, role: 'SUPERADMIN' } },
    } });
    await a.oursPlanSubscription.create({ data: {
      organizationId, plan: 'trial', trialEndsAt: new Date(Date.now()+86400_000),
    } });
    await a.oursUsageCounter.createMany({ data: ['publicTrialSignups', marker].map(metric =>
      ({ organizationId, period: 'lifetime', metric, used: 1 })) });
    expect(await gate.enrol(request(), note)).toBe(true);
  });
  afterEach(async () => {
    const filter = { where: where() };
    await a.oursHostedChange.deleteMany(filter);
    await a.oursCheckoutReservation.deleteMany(filter);
    await a.oursPlanSubscription.deleteMany(filter);
    await a.oursHostedPilot.deleteMany(filter);
    await a.oursUsageCounter.deleteMany(filter);
    await a.subscription.deleteMany(filter);
    await a.userOrganization.deleteMany(filter);
    await a.organization.delete({ where: { id: organizationId } });
    await a.user.delete({ where: { id: ownerId } });
  });

  async function approve(ms = 60_000) {
    end = new Date(Date.now() + ms);
    expect(await peer.changeApproval(request(), 0, end, note)).toBe(true);
    expect(await gate.canPurchase(request())).toBe(true);
  }

  // Always verify the observed outcome against durable state on B before
  // testing the expected safety property. No payment, binding or entitlement.
  async function check(id: string | null, shouldReserve: boolean) {
    const filter = { where: where() };
    const pilot = await b.oursHostedPilot.findUniqueOrThrow(filter);
    const pages = await b.oursCheckoutReservation.findMany(filter);
    const changes = await b.oursHostedChange.findMany({ where: { organizationId, action: 'reserve' } });
    const plan = await b.oursPlanSubscription.findUniqueOrThrow(filter);
    console.log(JSON.stringify({ returnedId: !!id, revision: pilot.revision, consumed: pilot.approvedUntil === null,
      pages: pages.length, audits: changes.length, plan: plan.plan,
      auditMsFromDeadline: changes.length ? +changes[0].changedAt - +end : null }));
    expect(plan).toMatchObject({ plan: 'trial', paymentProvider: 'none', billingRevision: 0 });
    expect(await b.oursBillingSubscription.count(filter)).toBe(0);
    expect(pilot).toMatchObject({ revision: id ? 2 : 1, approvedUntil: id ? null : end, reservationId: id });
    expect(pages).toMatchObject(id ? [{
      id, hostedScope: pilot.hostedScope, sessionDigest: null, externalId: null, settledAt: null, outcome: null,
    }] : []);
    expect(changes).toMatchObject(id ? [{
      revision: 2, reservationId: id, actor: ownerId, beforeUntil: end, afterUntil: null,
    }] : []);
    if (id) expect(+changes[0].changedAt).toBeLessThan(+end);
    expect(!!id, 'reservation committed').toBe(shouldReserve);
  }

  async function invalidate() {
    await approve();
    expect((await b.oursUsageCounter.updateMany({
      where: { organizationId, metric: marker }, data: { used: 2 },
    })).count).toBe(1);
    await snapshot(false, 2);
  }
  async function snapshot(disabled: boolean, used: number) {
    const [state] = await b.$queryRaw<{ disabled: boolean; used: number }[]>`
      SELECT u.disabled, m.used FROM "UserOrganization" u JOIN ours_usage_counter m USING ("organizationId")
      WHERE u."organizationId" = ${organizationId} AND u."userId" = ${ownerId}
        AND m.period = 'lifetime' AND m.metric = ${marker}`;
    expect(state).toEqual({ disabled, used });
    const eligible = await peer.canPurchase(request());
    console.log(JSON.stringify({ ...state, eligible }));
    expect(eligible).toBe(false);
  }
  async function flip() {
    await b.$transaction(async tx => {
      expect((await tx.userOrganization.updateMany({
        where: { organizationId, userId: ownerId, disabled: false }, data: { disabled: true },
      })).count).toBe(1);
      expect((await tx.oursUsageCounter.updateMany({
        where: { organizationId, metric: marker, used: 2 }, data: { used: 1 },
      })).count).toBe(1);
    });
    await snapshot(true, 1);
  }
  it('refuses enabled owner with invalid marker', async () => {
    await invalidate();
    await check(await gate.reserve(request()), false);
  });
  it('refuses disabled owner with repaired marker', async () => {
    await invalidate();
    await flip();
    await check(await gate.reserve(request()), false);
  });
  it('refuses the atomic swap between owner and marker reads', async () => {
    await invalidate();
    const trace: string[] = [];
    const tapped = a.$extends({ query: {
      userOrganization: {
        async findMany({ args, query }) {
          const owners = await query(args);
          if (!trace.length) {
            expect(owners).toMatchObject([{ userId: ownerId, disabled: false }]);
            trace.push('A read enabled owner');
            await flip(); // A cannot proceed until B has committed and checked both facts.
            trace.push('B committed disable + repair');
          }
          return owners;
        },
      },
      oursUsageCounter: {
        async count({ args, query }) {
          const n = await query(args);
          trace.push('valid markers seen by A = ' + n);
          return n;
        },
      },
    } });
    const id = await new HostedPilot(tapped as unknown as PrismaClient, digest).reserve(request());
    console.log(trace.join(' -> '));
    expect(trace.slice(0, 2)).toEqual(['A read enabled owner', 'B committed disable + repair']);
    // The locked owner recheck now stops the spend before counting the repaired markers.
    expect(trace).toHaveLength(2);
    await check(id, false);
  });

  it('refuses a valid snapshot if membership changed before the evidence lock', async () => {
    await approve();
    let changed = false;
    const tapped = a.$extends({ query: { userOrganization: {
      async findMany({ args, query }) {
        const owners = await query(args);
        await b.userOrganization.updateMany({ where: where(), data: { disabled: true } });
        changed = true;
        return owners;
      },
    } } });
    const id = await new HostedPilot(tapped as unknown as PrismaClient, digest).reserve(request());
    expect(changed).toBe(true);
    await check(id, false);
  });

  it('keeps a single snapshot across owner and marker reads in preflight', async () => {
    await invalidate();
    let validMarkers: unknown;
    const tapped = a.$extends({ query: {
      organization: {
        async findUnique({ args, query }) {
          const org = await query(args);
          expect(org).toMatchObject({ users: [{ userId: ownerId, disabled: false }] });
          await flip();
          return org;
        },
      },
      oursUsageCounter: {
        async count({ args, query }) {
          const n = await query(args);
          validMarkers = n;
          return n;
        },
      },
    } });
    expect(await new HostedPilot(tapped as unknown as PrismaClient, digest).canPurchase(request())).toBe(false);
    expect(validMarkers).toBe(1);
  });

  it.each(['promote', 'insert'])('refuses a second owner before the lock (%s)', async mode => {
    await approve();
    const userId = randomUUID();
    await b.user.create({ data: {
      id: userId, email: userId+'@example.test', timezone: 0, activated: true, providerName: 'LOCAL',
    } });
    const membership = { organizationId, userId };
    try {
      if (mode === 'promote') await b.userOrganization.create({ data: membership });
      const tapped = a.$extends({ query: { userOrganization: {
        async findMany({ args, query }) {
          const owners = await query(args);
          expect(owners).toHaveLength(1);
          if (mode === 'promote') {
            await b.userOrganization.updateMany({ where: membership, data: { role: 'SUPERADMIN' } });
          } else {
            await b.userOrganization.create({ data: { ...membership, role: 'SUPERADMIN' } });
          }
          return owners;
        },
      } } });
      await check(await new HostedPilot(tapped as unknown as PrismaClient, digest).reserve(request()), false);
      expect(await b.userOrganization.count({ where: { organizationId, role: 'SUPERADMIN' } })).toBe(2);
    } finally {
      await b.userOrganization.deleteMany({ where: membership });
      await b.user.delete({ where: { id: userId } });
    }
  });

  const legacy = () => ({
    organizationId, subscriptionTier: 'STANDARD', totalChannels: 3, period: 'MONTHLY',
  } as const);
  const attempt = (service: HostedPilot, stage: string) => stage === 'approve'
    ? service.changeApproval(request(), 0, new Date(Date.now() + 60_000), note)
    : service.reserve(request());

  async function waitForBlock(db: Prisma.TransactionClient, waiter: number, blocker: number) {
    const limit = Date.now() + 2500;
    do {
      const [state] = await db.$queryRaw<{ waiting: boolean }[]>`
        SELECT ${blocker}::int = ANY(pg_blocking_pids(${waiter}::int)) AS waiting`;
      if (state.waiting) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    } while (Date.now() < limit);
    throw Error(`Expected PostgreSQL backend ${waiter} to wait for ${blocker}`);
  }

  describe.each(['approve', 'reserve'])('%s with upstream subscription', stage => {
    beforeEach(async () => {
      if (stage === 'reserve') await approve();
    });

    async function evidence() {
      const filter = { where: where() };
      return {
        pilot: await b.oursHostedPilot.findUniqueOrThrow(filter),
        changes: await b.oursHostedChange.findMany({ ...filter, orderBy: { revision: 'asc' } }),
        pages: await b.oursCheckoutReservation.findMany(filter),
      };
    }

    it('refuses an insert committed after the candidate read without changing any evidence', async () => {
      const before = await evidence();
      const tapped = a.$extends({ query: { userOrganization: {
        async findMany({ args, query }) {
          const owners = await query(args);
          expect(owners).toMatchObject([{ userId: ownerId, disabled: false }]);
          await b.subscription.create({ data: legacy() });
          if (stage === 'reserve') expect(await peer.canPurchase(request())).toBe(false);
          return owners;
        },
      } } });
      const result = await attempt(new HostedPilot(tapped as unknown as PrismaClient, digest), stage);
      expect(await b.subscription.count({ where: where() })).toBe(1);
      expect(await evidence()).toEqual(before);
      expect(result).toBe(stage === 'approve' ? false : null);
    });

    it('sees the insert when the organisation lock waits for its commit', async () => {
      const before = await evidence();
      let pending: ReturnType<typeof attempt> | undefined;
      try {
        await b.$transaction(async tx => {
          await tx.subscription.create({ data: legacy() });
          pending = attempt(gate, stage);
          await waitForBlock(tx, aPid, bPid);
        });
      } catch (error) {
        await pending?.catch(() => {});
        throw error;
      }
      expect(await pending).toBe(stage === 'approve' ? false : null);
      expect(await evidence()).toEqual(before);
    });

    it('holds back a later insert through the final audit', async () => {
      const observer = new PrismaClient({ datasources: { db: { url } } });
      let insert: Promise<unknown> | undefined;
      try {
        const tapped = a.$extends({ query: { oursHostedChange: {
          async create({ args, query }) {
            const audit = await query(args);
            insert = b.subscription.create({ data: legacy() }).then(row => row.id);
            await waitForBlock(observer, bPid, aPid);
            return audit;
          },
        } } });
        const result = await attempt(new HostedPilot(tapped as unknown as PrismaClient, digest), stage);
        expect(await insert).toBeTruthy();
        expect(await peer.canPurchase(request())).toBe(false);
        if (stage === 'reserve') {
          expect(typeof result).toBe('string');
          await check(result as string, true);
        } else {
          expect(result).toBe(true);
          expect(await evidence()).toMatchObject({
            pilot: { revision: 1, approvedUntil: expect.any(Date), reservationId: null },
            changes: [{ action: 'enrol' }, { action: 'approve', revision: 1 }], pages: [],
          });
        }
      } finally {
        await insert?.catch(() => {});
        await observer.$disconnect();
      }
    });
  });

  // B holds SHARE, which admits readers but conflicts with the RowExclusiveLock
  // required for A's UPDATE or INSERT. No trigger, simulated clock or third client.
  async function blocked(tx: Prisma.TransactionClient, table: string) {
    const [row] = await tx.$queryRaw<{ waiting: boolean; now: Date }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pg_locks l WHERE l.pid = ${aPid} AND l.locktype = 'relation'
          AND l.relation = to_regclass(${table}) AND l.mode = 'RowExclusiveLock'
          AND NOT l.granted AND pg_backend_pid() = ANY(pg_blocking_pids(l.pid))
      ) AS waiting, clock_timestamp() AS now`;
    return row;
  }
  async function withWait(onAudit: boolean, expire: boolean) {
    await approve(expire ? 1500 : 60_000);
    const table = onAudit ? 'ours_hosted_change' : 'ours_plan_subscription';
    let purchase: Promise<string | null> | undefined;
    try {
      await b.$transaction(async tx => {
        if (onAudit) await tx.$executeRaw`LOCK TABLE ours_hosted_change IN SHARE MODE`;
        else await tx.$executeRaw`LOCK TABLE ours_plan_subscription IN SHARE MODE`;
        purchase = gate.reserve(request());
        const limit = Date.now() + 2500;
        let first = await blocked(tx, table);
        while (!first.waiting && Date.now() < limit) {
          await new Promise(resolve => setTimeout(resolve, 10));
          first = await blocked(tx, table);
        }
        expect(first.waiting, 'A blocked by B on '+table).toBe(true);
        expect(+first.now).toBeLessThan(+end);
        const [active] = await tx.$queryRaw<{ query: string }[]>`
          SELECT query FROM pg_stat_activity WHERE pid = ${aPid} AND wait_event_type = 'Lock'`;
        expect(active.query).toContain(table);
        expect(active.query).toMatch(onAudit ? /^INSERT INTO / : /^UPDATE /);
        console.log('blocked statement', active.query.split(' ').slice(0, onAudit ? 3 : 2).join(' '));
        expect(await tx.oursHostedPilot.findUnique({ where: where() })).toMatchObject({
          revision: 1, approvedUntil: end, reservationId: null,
        });
        expect(await tx.oursCheckoutReservation.count({ where: where() })).toBe(0);
        if (expire) {
          // Only cross the real deadline after PostgreSQL confirms the exact wait.
          await tx.$queryRaw`SELECT 1::int FROM pg_sleep_until(${new Date(+end+50)}::timestamptz)`;
        }
        const last = await blocked(tx, table);
        expect(last.waiting).toBe(true);
        expect(+last.now >= +end).toBe(expire);
        console.log(JSON.stringify({ table, blocker: bPid, waiter: aPid,
          blockedMsFromDeadline: [+first.now - +end, +last.now - +end] }));
      });
    } catch (error) {
      await purchase?.catch(() => {});
      throw error;
    }
    return await purchase!;
  }
  it('reserves when the audit lock clears before expiry', async () => {
    await check(await withWait(true, false), true);
  });
  it('refuses expiry during the plan lock wait', async () => {
    await check(await withWait(false, true), false);
  });
  it('refuses expiry during the audit insert wait', async () => {
    await check(await withWait(true, true), false);
  });
});
