// OURS (2026-12-17): scheduler sandbox. Stripe receipts never wait for an
// Autumn request. PostgreSQL owns committed usage and pending reservations.
import { HttpException, Logger } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import { captionTimezone } from '../../captions/caption.plan';
import { OWNER_SCOPE, OWNER_PRICE, ownerAccess } from '../owner.access';
import { paidNow } from '../standard.period';
import { SCHEDULER_STANDARD } from '../scheduler.plans';
import { check, mirror, sandboxKey, selected, standard, trial, type Intents, type Window } from './scheduler.api';

type Store = Pick<PrismaClient, '$transaction'>;
type Tx = Prisma.TransactionClient;
export class SchedulerUnavailable extends HttpException {
  constructor() {
    super('Scheduler access could not be verified. Please try again later.', 503);
  }
}
const deny = () => new HttpException('Check your current scheduling allowance in Plan and usage.', 403);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const standardCounter = (from: Date, externalId: string, scope?: string | null) =>
  dayjs(from).tz(captionTimezone()).format('YYYY-MM-DD') + ':' + digest(scope === OWNER_SCOPE ? scope + '/' + externalId : externalId);
export type SchedulerHold = { customer: string; metric: string };
const ttl = 15 * 60_000;
const pending = 'pending:';

async function local(tx: Tx, organizationId: string): Promise<Window> {
  const where = { organizationId };
  const row = await tx.oursPlanSubscription.findUnique({ where });
  const now = new Date();
  // OURS (2026-12-17): never send a hosted customer to the scheduler sandbox.
  const offline = row?.hostedScope === OWNER_SCOPE;
  if (!row || (offline ? !ownerAccess() || row.closingUntil : row.hostedScope != null) || row.closedAt || row.closingBy ||
      !await tx.organization.count({ where: { id: organizationId, deletedAt: null, paymentId: null, subscription: null } }) ||
      await tx.oursUsageCounter.count({ where: {
        ...where, period: 'lifetime', used: 1, metric: { in: ['schedulerTrialSignups', 'publicTrialSignups'] },
      } }) !== 2) throw deny();
  const free = row.plan === 'trial';
  if (offline) {
    const pilot = await tx.oursHostedPilot.findUnique({
      where: { ...where, hostedScope: OWNER_SCOPE, planId: row.id },
      include: { receipt: true, admission: true },
    });
    if (pilot?.admission?.outcome !== 'consumed' || !pilot.admission.closedAt ||
        +pilot.trialStartedAt !== +row.startedAt) throw deny();
    const receipt = pilot.receipt;
    const stripe = ownerAccess()?.stripe;
    if (stripe && (stripe.organizationId !== organizationId || stripe.ownerId !== pilot.ownerId)) throw deny();
    // Direct Checkout only supports the original allocation. A missing or
    // held ledger row must not leave scheduling available on dates alone.
    if (stripe && !free && (!receipt || row.billingRevision !== 1 || !await tx.oursOwnerPayment.count({ where: {
      ...where, hostedScope: OWNER_SCOPE, ownerId: stripe.ownerId, reservationId: receipt.reservationId,
      externalId: receipt.externalId, customerId: receipt.customerId, paymentId: receipt.paymentId,
      invoiceId: receipt.invoiceId, allocationEventId: receipt.eventId, revision: 1,
      paidFrom: receipt.paidFrom, paidThrough: receipt.paidThrough, review: null, disputeId: null,
      refundRequestedAt: null, refundUnconfirmed: false, refundId: null,
    } }))) throw deny();
    if (free) {
      if (receipt || row.billingRevision !== 0 || +pilot.trialEndsAt !== +row.trialEndsAt) throw deny();
    } else if (!receipt || receipt.priceId !== (stripe?.priceId ?? OWNER_PRICE) ||
        (stripe ? !receipt.eventDigest : !!receipt.eventDigest) || receipt.reservationId !== pilot.reservationId ||
        receipt.externalId !== row.externalId || row.billingRevision < 1 ||
        (row.billingRevision === 1
          ? +receipt.paidFrom !== +row.standardPaidFrom || +receipt.paidThrough !== +row.standardPaidThrough
          : !await tx.oursOwnerPayment.count({ where: {
              ...where, hostedScope: OWNER_SCOPE, reservationId: receipt.reservationId, ownerId: receipt.ownerId,
              externalId: receipt.externalId, customerId: receipt.customerId, revision: row.billingRevision,
              paidFrom: row.standardPaidFrom, paidThrough: row.standardPaidThrough, review: null, refundId: null,
            } })) ||
        !await tx.oursCheckoutReservation.count({ where: { ...where, hostedScope: OWNER_SCOPE, id: receipt.reservationId,
          sessionDigest: receipt.sessionDigest, externalId: receipt.externalId, paymentProvider: 'stripe',
          sandboxAccount: stripe?.account ?? null, sandboxPrice: stripe?.priceId ?? null,
          sandboxCustomer: stripe ? receipt.customerId : null,
          outcome: 'completed', settledAt: { not: null } } })) throw deny();
  }
  if (free) {
    if (row.paymentProvider !== 'none' || row.externalId || row.standardPeriodRequired !== null ||
        row.standardPaidFrom || row.standardPaidThrough || !row.trialEndsAt ||
        row.startedAt > now || row.trialEndsAt <= now || +row.trialEndsAt - +row.startedAt > 14 * 86400_000 + 3600_000) throw deny();
  } else {
    const link = { ...where, hostedScope: row.hostedScope, paymentProvider: 'stripe', externalId: row.externalId };
    if (!paidNow(row, now) || row.standardPeriodRequired !== true || row.trialEndsAt ||
        !await tx.oursBillingSubscription.count({ where: { ...link, ...(offline && { liveRevision: row.billingRevision }), state: 'live', decided: true, terminal: false } }) ||
        await tx.oursCheckoutReservation.count({ where: {
          ...link, outcome: 'completed', sessionDigest: { not: null }, settledAt: { not: null },
        } }) !== 1) throw deny();
  }
  const plan = free ? trial : standard;
  const from = +(free ? row.startedAt : row.standardPaidFrom);
  const through = +(free ? row.trialEndsAt : row.standardPaidThrough);
  const period = free ? 'trial' : standardCounter(row.standardPaidFrom, row.externalId, row.hostedScope);
  const customer = 'ks_' + digest(JSON.stringify([offline ? OWNER_SCOPE : 'scheduler-v1', organizationId, plan, row.externalId, from, through]));
  const limits = free ? { posts: 15, channels: 3 }
    : { posts: SCHEDULER_STANDARD.limits.postsScheduled, channels: SCHEDULER_STANDARD.limits.channels };
  const counter = await tx.oursUsageCounter.findUnique({
    where: { organizationId_period_metric: { organizationId, period, metric: 'postsScheduled' } },
  });
  const posts = counter?.used ?? 0;
  const channels = await tx.integration.count({ where: { ...where, deletedAt: null } });
  if (posts < 0 || posts > limits.posts || channels > limits.channels) throw deny();
  return { ...(offline && { offline: true }), customer, plan, from, through, period, limits, used: { posts, channels } };
}

// Only synchronisers take this lock. No provider I/O while holding the
// plan, posts, integrations or checkout rows. Both acknowledgements commit
// together after readback. A restart reconstructs the target from the DB.
export async function reconcile(db: Store, organizationId: string) {
  try {
    if (!ownerAccess()) sandboxKey(organizationId);
    const result = await db.$transaction(async tx => {
      const key = { organizationId, period: 'ks_scheduler_sync', metric: 'lock' };
      await tx.oursUsageCounter.upsert({
        where: { organizationId_period_metric: key }, create: key, update: { used: 0 },
      });
      const w = await local(tx, organizationId);
      const where = { organizationId, period: w.customer };
      const rows = await tx.oursUsageCounter.findMany({
        where: { ...where, metric: { in: ['posts', 'channels'] } },
      });
      check(rows.length === 0 || rows.length === 2);
      const previous = rows.length ? {
        posts: rows.find(r => r.metric === 'posts').used, channels: rows.find(r => r.metric === 'channels').used,
      } : null;
      check(!previous || previous.posts <= w.used.posts);
      const journal = { ...where, metric: { startsWith: 'intent:' } };
      const outstanding = await tx.oursUsageCounter.findMany({ where: journal });
      const intents: Intents = {};
      for (const m of ['posts', 'channels'] as const) {
        const from = outstanding.find(r => r.metric === 'intent:from:' + m)?.used;
        const to = outstanding.find(r => r.metric === 'intent:to:' + m)?.used;
        if (from === undefined && to === undefined) continue;
        check(from !== undefined && to !== undefined && from !== to &&
          from >= 0 && to >= 0 && from <= w.limits[m] && to <= w.limits[m]);
        if (m === 'posts') check(from < to && to <= w.used.posts);
        intents[m] = { from, to };
      }
      check(outstanding.length === 2 * Object.keys(intents).length);
      const stillCurrent = async () => {
        const fresh = await local(tx, organizationId);
        check(fresh.customer === w.customer && fresh.used.posts === w.used.posts && fresh.used.channels === w.used.channels);
      };
      await mirror(organizationId, w, previous, intents, stillCurrent, async (m, from) => {
        // A separate commit under the outer synchroniser lock survives a
        // lost reply or process exit. Keep both possible outcomes even if
        // a corrective write itself fails before reaching the provider.
        await db.$transaction(async log => {
          for (const [side, used] of [['from', from], ['to', w.used[m]]] as const) {
            const id = { ...where, metric: 'intent:' + side + ':' + m };
            await log.oursUsageCounter.upsert({
              where: { organizationId_period_metric: id }, create: { ...id, used }, update: { used },
            });
          }
        });
      });
      // Retire exceptions atomically with both verified acknowledgements.
      await tx.oursUsageCounter.deleteMany({ where: journal });
      for (const metric of ['posts', 'channels'] as const) {
        const id = { ...where, metric };
        const used = w.used[metric];
        await tx.oursUsageCounter.upsert({
          where: { organizationId_period_metric: id }, create: { ...id, used }, update: { used },
        });
      }
      // Preserve this acknowledgement even if a concurrent save changed
      // the next target while the provider was processing this write.
      const latest = await local(tx, organizationId);
      return latest.customer === w.customer && latest.used.posts === w.used.posts &&
        latest.used.channels === w.used.channels ? w : null;
    }, { timeout: 30_000, maxWait: 5000 });
    check(result);
    return result;
  } catch (error) {
    if (error instanceof HttpException && error.getStatus() === 403) throw error;
    throw new SchedulerUnavailable();
  }
}

export async function afterCommit(db: Store, orgId: string) {
  try {
    await reconcile(db, orgId);
  } catch {
    // Never let a provider failure make the owner retry an already saved post.
    Logger.warn('Scheduler usage needs reconciliation.', 'SchedulerSandbox');
  }
}

async function lock(tx: Tx, organizationId: string, window: Window) {
  if (window.offline) {
    if (!ownerAccess()) throw new SchedulerUnavailable();
  } else {
    if (!selected(organizationId)) throw deny();
    try { sandboxKey(organizationId); } catch { throw new SchedulerUnavailable(); }
  }
  await tx.oursPlanSubscription.update({ where: { organizationId }, data: { updatedAt: new Date() } });
  const current = await local(tx, organizationId);
  if (window.customer !== current.customer || window.period !== current.period) throw deny();
  return current;
}

async function remaining(tx: Tx, organizationId: string, w: Window) {
  const where = { organizationId, period: w.customer, metric: { startsWith: pending } };
  await tx.oursUsageCounter.deleteMany({ where: { ...where, createdAt: { lte: new Date(Date.now() - ttl) } } });
  return w.limits.posts - w.used.posts - await tx.oursUsageCounter.count({ where });
}

export async function reserve(db: Store, organizationId: string, period: string): Promise<SchedulerHold> {
  const w = await reconcile(db, organizationId);
  if (w.period !== period) throw deny();
  const metric = pending + randomUUID();
  return db.$transaction(async tx => {
    const current = await lock(tx, organizationId, w);
    if (await remaining(tx, organizationId, current) <= 0) throw deny();
    await tx.oursUsageCounter.create({ data: { organizationId, period: w.customer, metric, used: 1 } });
    return { customer: w.customer, metric };
  });
}

export async function release(db: Store, organizationId: string, hold: SchedulerHold) {
  if (!hold.metric.startsWith(pending)) return;
  await db.$transaction(tx => tx.oursUsageCounter.deleteMany({
    where: { organizationId, period: hold.customer, metric: hold.metric },
  }));
}

// The calendar transaction owns the debit. Its nested repository write
// must never debit again. No token is accepted from the request body.
const saving = new WeakMap<Tx, string>();
export async function save<T>(
  tx: Tx, orgId: string, w: Window, hold: SchedulerHold | undefined, write: (client: Tx) => Promise<T>
) {
  const current = await lock(tx, orgId, w);
  if (hold) {
    if (hold.customer !== current.customer || !hold.metric.startsWith(pending) ||
        (await tx.oursUsageCounter.deleteMany({ where: {
          organizationId: orgId, period: hold.customer, metric: hold.metric,
          createdAt: { gt: new Date(Date.now() - ttl) },
        } })).count !== 1) throw deny();
  }
  if (await remaining(tx, orgId, current) <= 0) throw deny();
  const key = { organizationId: orgId, period: current.period, metric: 'postsScheduled' };
  await tx.oursUsageCounter.upsert({
    where: { organizationId_period_metric: key }, create: { ...key, used: 1 }, update: { used: { increment: 1 } },
  });
  saving.set(tx, orgId);
  try {
    const result = await write(tx);
    if (Date.now() >= current.through) throw deny();
    return result;
  } finally {
    saving.delete(tx);
  }
}

export async function guardedWrite<T>(
  db: Store, tx: Tx | undefined, orgId: string, write: (client: Tx) => Promise<T>,
  exempt: (client: Tx) => Promise<boolean>, channels: boolean
) {
  if (tx) {
    if (saving.get(tx) === orgId || await exempt(tx)) return write(tx);
    throw deny();
  }
  // A known refresh or queued edit can still proceed during an outage.
  const proof = await reconcile(db, orgId).catch((error: unknown) =>
    error instanceof HttpException ? error : new SchedulerUnavailable());
  const result = await db.$transaction(async client => {
    if (await exempt(client)) return write(client);
    if (proof instanceof HttpException) throw proof;
    if (!channels) return save(client, orgId, proof, undefined, write);
    const current = await lock(client, orgId, proof);
    const value = await write(client);
    const count = await client.integration.count({ where: { organizationId: orgId, deletedAt: null } });
    if (Date.now() >= current.through || count > current.limits.channels) throw deny();
    return value;
  }, channels ? {} : { isolationLevel: 'RepeatableRead' });
  if (!(proof instanceof HttpException)) await afterCommit(db, orgId);
  return result;
}
