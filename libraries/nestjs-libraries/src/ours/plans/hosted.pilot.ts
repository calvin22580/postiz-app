// OURS: local-only Standard approval and reservation. No provider I/O.
import type { OursHostedPilot, OursPlanSubscription, Prisma, PrismaClient } from '@prisma/client';
import { openingScope, ownerAccess, OWNER_SCOPE, OWNER_ACCOUNT, ownerSession, readyForSale } from './owner.access';
import { SCHEDULER_STANDARD } from './scheduler.plans';

type Tx = Prisma.TransactionClient;
type Target = {
  organizationId: string;
  ownerId: string;
  environment: 'fixture' | 'owner-fixture';
  account: string;
};
type Audit = { actor: string; reason: string };
type Purchase = Target & { revision: number; planKey: string; auth?: string };
type CheckoutState =
  | { state: 'approved'; approvalRevision: number; expiresAt: string; monthlyCents: number }
  | { state: 'recover'; approvalRevision: number }
  | { state: 'pending' | 'expired' | 'unavailable' };
type Page = Target & { reservationId: string; checkoutId: string };

const valid = (value: string) => typeof value === 'string' && !!value.trim() && value === value.trim();
const audited = (note: Audit) => valid(note.actor) && valid(note.reason);
const maxApproval = 15 * 60_000;
class RefuseEnrolment extends Error {}
class ApprovalExpired extends Error {}

// Prisma reports a snapshot conflict on a model write as P2034 and on
// SELECT FOR SHARE as a PostgreSQL code inside P2010. Do not replay a spend.
function contention(error: { code?: string; meta?: { code?: string } }) {
  return error?.code === 'P2034' || (error?.code === 'P2010' &&
    (error.meta?.code === '40001' || error.meta?.code === '40P01'));
}

// Only fictional accounts can be represented here. No flag selects a live mode.
function scope(target: Target) {
  if (target.environment === 'owner-fixture') {
    const access = ownerAccess();
    if (!access || (access.stripe && (access.stripe.organizationId !== target.organizationId ||
        access.stripe.ownerId !== target.ownerId))) return null;
    return valid(target.organizationId) && valid(target.ownerId) && target.account === OWNER_ACCOUNT ? OWNER_SCOPE : null;
  }
  if (process.env.NODE_ENV !== 'test' || process.env.OURS_HOSTED_TRIAL_GUARD !== undefined ||
      !valid(target.organizationId) || !valid(target.ownerId) || target.environment !== 'fixture' ||
      !valid(target.account) || !/^acct_fixture_[a-zA-Z0-9]+$/.test(target.account)) return null;
  return 'stripe:fixture:' + target.account;
}

export async function originalTrial(tx: Tx, plan: OursPlanSubscription, ownerId: string, write: boolean, reserved?: string) {
  const { organizationId } = plan;
  if (plan.plan !== 'trial' || plan.paymentProvider !== 'none' || plan.externalId !== null ||
      plan.billingRevision !== 0 || plan.standardPeriodRequired !== null || plan.standardPaidFrom ||
      plan.standardPaidThrough || plan.closedAt || plan.closingBy !== null || plan.closingUntil ||
      !plan.trialEndsAt || plan.startedAt > new Date() || plan.trialEndsAt <= plan.startedAt ||
      +plan.trialEndsAt - +plan.startedAt > 14 * 86400_000 + 3600_000) return false;

  // OURS (2026-12-17): reject an invalid candidate before taking wider locks.
  // Only the fresh read below can authorise a write.
  if (write) {
    const candidates = await tx.userOrganization.findMany({
      where: { organizationId, role: 'SUPERADMIN' },
      select: { id: true, userId: true, disabled: true }, take: 2,
    });
    const candidate = candidates[0];
    if (candidates.length !== 1 || candidate.userId !== ownerId || candidate.disabled ||
        !await lockEvidence(tx, organizationId, ownerId, candidate.id)) return false;
  }
  const org = await tx.organization.findUnique({
    where: { id: organizationId },
    select: {
      deletedAt: true, paymentId: true, subscription: { select: { id: true } },
      users: {
        where: { role: 'SUPERADMIN' }, take: 2,
        select: { userId: true, disabled: true, user: { select: { activated: true, deletedAt: true } } },
      },
    },
  });
  if (!org || org.deletedAt || org.paymentId !== null || org.subscription || org.users.length !== 1) return false;
  const owner = org.users[0];
  if (owner.userId !== ownerId || owner.disabled || !owner.user.activated || owner.user.deletedAt) return false;
  const where = { organizationId };
  return await tx.oursUsageCounter.count({ where: {
    ...where, period: 'lifetime', used: 1, metric: { in: ['publicTrialSignups', 'schedulerTrialSignups'] },
  } }) === 2 && !await tx.oursBillingSubscription.count({ where }) &&
    !await tx.oursCheckoutReservation.count({ where: { ...where, ...(reserved && { id: { not: reserved } }) } });
}

// The plan lock serialises our billing, checkout and closure writers. Upstream
// membership and Subscription inserts take a foreign-key lock on Organization.
// Take its conflicting lock in a separate statement so Read Committed sees
// inserts that won the wait. Lock every membership (including possible role
// promotions), the candidate user and both unique markers through the audit.
async function lockEvidence(tx: Tx, organizationId: string, ownerId: string, membershipId: string) {
  const org = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Organization" WHERE id = ${organizationId} FOR UPDATE`;
  if (!org.length) return false;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT u.id FROM "UserOrganization" u
    JOIN "User" a ON a.id = ${ownerId}
    JOIN ours_usage_counter m ON m."organizationId" = u."organizationId"
    WHERE u."organizationId" = ${organizationId}
      AND m.period = 'lifetime' AND m.metric IN ('publicTrialSignups', 'schedulerTrialSignups')
    ORDER BY u.id, m.metric FOR SHARE OF u, a, m`;
  return rows.filter(row => row.id === membershipId).length === 2;
}

async function eligible(tx: Tx, plan: OursPlanSubscription, pilot: OursHostedPilot, write: boolean) {
  if (pilot.reservationId !== null || +pilot.trialStartedAt !== +plan.startedAt ||
      +pilot.trialEndsAt !== +plan.trialEndsAt || !await originalTrial(tx, plan, pilot.ownerId, write)) return false;
  const evidence = pilot.hostedScope === OWNER_SCOPE ? await readyForSale(tx, pilot) : {};
  return pilot.trialEndsAt > new Date() && evidence;
}

type Change = { action: 'approve' | 'revoke' | 'reserve'; afterUntil: Date | null; reservationId?: string };
async function change(tx: Tx, pilot: OursHostedPilot, note: Audit, next: Change, changedAt: Date) {
  const { organizationId, hostedScope, approvedUntil: beforeUntil } = pilot;
  const { action, afterUntil, reservationId } = next;
  const revision = pilot.revision + 1;
  await tx.oursHostedPilot.update({
    where: { organizationId, hostedScope, revision: pilot.revision },
    data: { revision, approvedUntil: afterUntil, reservationId },
  });
  await tx.oursHostedChange.create({ data: {
    organizationId, hostedScope, revision, action, changedAt, beforeUntil, afterUntil, reservationId,
    actor: note.actor, reason: note.reason,
  } });
  // The page, pilot and audit writes can all wait. Throw after the last one
  // to roll back all three. Revocation remains available even after expiry.
  const deadline = action === 'reserve' ? beforeUntil : afterUntil;
  if (action !== 'revoke' && (!deadline || deadline <= new Date())) throw new ApprovalExpired();
}

// This scope has no payment adapter or purchase target, even in the billing
// fixture. A later commercial gate must verify closure and supervised delivery.
export const ADMISSION_SCOPE = 'signup:fixture:standard';

export async function enrolAdmission(tx: Tx, organizationId: string, ownerId: string) {
  if (process.env.NODE_ENV !== 'test' || process.env.OURS_HOSTED_TRIAL_GUARD !== 'true' ||
      process.env.OURS_ADMISSION_FIXTURE !== 'private') throw new RefuseEnrolment();
  const hostedScope = openingScope() ?? ADMISSION_SCOPE;
  await enrolTrial(tx, organizationId, ownerId, hostedScope,
    { actor: ownerId, reason: 'Verified private signup' });
  return hostedScope;
}

async function enrolTrial(tx: Tx, organizationId: string, ownerId: string, hostedScope: string, note: Audit) {
  const where: Prisma.OursPlanSubscriptionWhereUniqueInput = { organizationId, hostedScope: null };
  if (!(await tx.oursPlanSubscription.updateMany({ where, data: { updatedAt: new Date() } })).count) throw new RefuseEnrolment();
  const plan = await tx.oursPlanSubscription.findUnique({ where });
  // Roll back the lock write too for a reviewer or a losing workspace.
  if (!plan || !await originalTrial(tx, plan, ownerId, true) || plan.trialEndsAt <= new Date()) {
    throw new RefuseEnrolment();
  }
  // The enum primary key arbitrates different organisations racing for the only slot.
  const { count } = await tx.oursHostedPilot.createMany({
    data: [{ organizationId, ownerId, hostedScope, planId: plan.id,
      trialStartedAt: plan.startedAt, trialEndsAt: plan.trialEndsAt }],
    skipDuplicates: true,
  });
  if (!count) throw new RefuseEnrolment();
  await tx.oursPlanSubscription.update({ where, data: { hostedScope } });
  await tx.oursHostedChange.create({ data: {
    organizationId, hostedScope, revision: 0, action: 'enrol', changedAt: new Date(),
    actor: note.actor, reason: note.reason,
  } });
}

export class HostedPilot {
  constructor(private db: Pick<PrismaClient, '$transaction'>, private digest: (id: string) => string) {}

  async enrol(target: Target, note: Audit) {
    const hostedScope = scope(target);
    if (!hostedScope || hostedScope === OWNER_SCOPE || !audited(note)) return false;
    const { organizationId, ownerId } = target;
    return this.db.$transaction(async tx => {
      await enrolTrial(tx, organizationId, ownerId, hostedScope, note);
      return true;
    }, { isolationLevel: 'ReadCommitted' }).catch(error => {
      if (error instanceof RefuseEnrolment || contention(error)) return false;
      throw error;
    });
  }

  // All writes take the same plan lock as closure, billing and legacy checkout
  // before reading the slot. Even a stale tab must name the approved revision.
  // Preflight is a read-only snapshot. Grants recheck under evidence locks.
  private async withPilot<T extends boolean | string | CheckoutState>(
    target: Target, mode: 'read' | 'grant' | 'update',
    run: (tx: Tx, plan: OursPlanSubscription, pilot: OursHostedPilot) => Promise<T>
  ) {
    const hostedScope = scope(target);
    if (!hostedScope) return false;
    const { organizationId, ownerId } = target;
    const where = { organizationId, hostedScope };
    return this.db.$transaction(async tx => {
      if (mode !== 'read' && !(await tx.oursPlanSubscription.updateMany({ where, data: { updatedAt: new Date() } })).count) {
        return false;
      }
      const plan = await tx.oursPlanSubscription.findUnique({ where });
      const pilot = await tx.oursHostedPilot.findUnique({ where: { ...where, ownerId } });
      if (!plan || !pilot || pilot.planId !== plan.id) return false;
      return run(tx, plan, pilot);
    }, { isolationLevel: mode === 'read' ? 'RepeatableRead' : 'ReadCommitted' }).catch(error => {
      if (error instanceof ApprovalExpired || (mode === 'grant' && contention(error))) return false as const;
      throw error;
    });
  }

  // null explicitly revokes. A hold or lost membership must never prevent revocation.
  changeApproval(target: Target, revision: number, until: Date | null, note: Audit) {
    return this.withPilot(target, until === null ? 'update' : 'grant', async (tx, plan, pilot) => {
      if (!audited(note) || pilot.revision !== revision || pilot.reservationId) return false;
      if (until === null) {
        if (!pilot.approvedUntil) return false;
      } else if ((pilot.hostedScope === OWNER_SCOPE && note.actor === pilot.ownerId) ||
          !(until instanceof Date) || !await eligible(tx, plan, pilot, true)) return false;
      const now = new Date();
      if (until !== null && (!(until > now) || +until - +now > maxApproval || until > pilot.trialEndsAt ||
          (pilot.approvedUntil && pilot.approvedUntil > now))) return false;
      await change(tx, pilot, note, { action: until ? 'approve' : 'revoke', afterUntil: until }, now);
      return true;
    });
  }

  // Read the same approval and eligibility evidence as reserve, without
  // spending it or contacting Stripe. Only the original revision can recover.
  async ownerCheckout(organizationId: string, ownerId: string, auth: string) {
    const access = ownerAccess(), stripe = access?.stripe;
    if (!stripe || access.db !== this.db || stripe.organizationId !== organizationId ||
        stripe.ownerId !== ownerId || !auth) return false;
    const target = { organizationId, ownerId, environment: 'owner-fixture' as const, account: OWNER_ACCOUNT };
    return this.withPilot<CheckoutState | false>(target, 'read', async (tx, plan, pilot) => {
      if (!await ownerSession(tx, pilot, auth) || plan.closedAt || plan.closingBy || plan.closingUntil ||
          plan.plan !== 'trial' || plan.paymentProvider !== 'none' || pilot.revision < 1) return false;
      const { revision, approvedUntil, reservationId, hostedScope } = pilot;
      if (!reservationId) {
        if (!approvedUntil || !await eligible(tx, plan, pilot, false) || approvedUntil <= new Date()) return false;
        return { state: 'approved', approvalRevision: revision, expiresAt: approvedUntil.toISOString(),
          monthlyCents: SCHEDULER_STANDARD.monthlyPence };
      }
      if (approvedUntil || revision < 2) return false;
      const bound = await tx.oursCheckoutReservation.findUnique({
        where: { id: reservationId, organizationId, hostedScope, paymentProvider: 'stripe',
          sandboxAccount: stripe.account, sandboxPrice: stripe.priceId, reversals: { none: {} } },
      });
      if (!bound?.sandboxCustomer || await tx.oursOwnerPayment.count({ where: { reservationId } })) {
        return { state: 'unavailable' };
      }
      if (bound.outcome === 'expired' && bound.settledAt && !bound.externalId) return { state: 'expired' };
      if (bound.outcome || bound.settledAt) return false;
      if (bound.externalId) return { state: 'pending' };
      const grant = await readyForSale(tx, pilot);
      if (!grant || grant.ownerGrantId !== bound.ownerGrantId ||
          !await originalTrial(tx, plan, ownerId, false, reservationId)) return { state: 'unavailable' };
      return { state: 'recover', approvalRevision: revision - 1 };
    });
  }

  private purchase(request: Purchase, reserve: boolean) {
    return this.withPilot(request, reserve ? 'grant' : 'read', async (tx, plan, pilot) => {
      if (request.planKey !== SCHEDULER_STANDARD.key || pilot.revision !== request.revision ||
          !pilot.approvedUntil) return false;
      const approval = await eligible(tx, plan, pilot, reserve);
      if (!approval || (pilot.hostedScope === OWNER_SCOPE && !await ownerSession(tx, pilot, request.auth))) return false;
      const now = new Date();
      if (pilot.approvedUntil <= now) return false;
      if (!reserve) return true;
      const stripe = ownerAccess()?.stripe;
      const page = await tx.oursCheckoutReservation.create({
        data: { organizationId: pilot.organizationId, hostedScope: pilot.hostedScope, paymentProvider: 'stripe', ...approval,
          ...(stripe && { sandboxAccount: stripe.account, sandboxPrice: stripe.priceId }) },
        select: { id: true },
      });
      await change(tx, pilot, { actor: pilot.ownerId, reason: request.planKey },
        { action: 'reserve', afterUntil: null, reservationId: page.id }, now);
      return page.id;
    });
  }

  async canPurchase(request: Purchase) {
    return await this.purchase(request, false) === true;
  }

  async reserve(request: Purchase) {
    const result = await this.purchase(request, true);
    return typeof result === 'string' ? result : null;
  }

  // A consumed approval cannot be reopened, even if creating the page was ambiguous.
  bindCheckout(page: Page) {
    return this.withPilot(page, 'update', async (tx, plan, pilot) => {
      if (pilot.hostedScope === OWNER_SCOPE || !valid(page.reservationId) || pilot.reservationId !== page.reservationId ||
          !valid(page.checkoutId) || !/^cs_fixture_[a-zA-Z0-9]+$/.test(page.checkoutId)) return false;
      const { organizationId, hostedScope } = plan;
      return (await tx.oursCheckoutReservation.updateMany({
        where: { organizationId, hostedScope, id: page.reservationId, paymentProvider: 'stripe',
          sessionDigest: null, externalId: null, settledAt: null, outcome: null },
        data: { sessionDigest: this.digest(page.checkoutId) },
      })).count === 1;
    });
  }

  // Combined fictional completion and live observation. Preserve the existing
  // undecided sighting semantics. Only a later verified decision may settle or grant.
  recordLiveSighting(page: Page, externalId: string) {
    return this.withPilot(page, 'update', async (tx, plan, pilot) => {
      if (pilot.hostedScope === OWNER_SCOPE || !valid(page.reservationId) || pilot.reservationId !== page.reservationId ||
          !valid(page.checkoutId) || !valid(externalId) || !/^sub_fixture_[a-zA-Z0-9]+$/.test(externalId)) return false;
      const { organizationId, hostedScope } = plan;
      const link = { organizationId, hostedScope, paymentProvider: 'stripe' };
      const where: Prisma.OursCheckoutReservationWhereUniqueInput = {
        ...link, id: page.reservationId, sessionDigest: this.digest(page.checkoutId), settledAt: null, outcome: null,
      };
      const row = await tx.oursCheckoutReservation.findUnique({ where });
      if (!row || (row.externalId !== null && row.externalId !== externalId)) return false;
      const other = { paymentProvider: 'stripe', externalId, NOT: { organizationId } };
      if (await tx.oursPlanSubscription.count({ where: other }) ||
          await tx.oursCheckoutReservation.count({ where: other })) return false;
      if (row.externalId) return !!await tx.oursBillingSubscription.count({ where: {
        ...link, externalId, decided: false, state: 'live', terminal: false, liveRevision: plan.billingRevision,
      } });
      if (plan.billingRevision !== 0 || await tx.oursBillingSubscription.count({ where: { organizationId } })) return false;
      const { count } = await tx.oursBillingSubscription.createMany({
        data: [{ ...link, externalId, state: 'live', liveRevision: 1, observedAt: new Date() }],
        skipDuplicates: true,
      });
      if (!count) return false;
      await tx.oursCheckoutReservation.update({ where, data: { externalId } });
      await tx.oursPlanSubscription.update({ where: { organizationId, hostedScope }, data: { billingRevision: 1 } });
      return true;
    });
  }
}
