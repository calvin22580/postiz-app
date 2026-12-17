// OURS (2026-12-17): local-only Standard rehearsal. No provider or HTTP entry point.
import type { OursHostedPilot, OursPlanSubscription, Prisma, PrismaClient } from '@prisma/client';
import { SCHEDULER_STANDARD } from './scheduler.plans';

type Tx = Prisma.TransactionClient;
type Target = {
  organizationId: string;
  ownerId: string;
  environment: 'fixture';
  account: string;
};
type Audit = { actor: string; reason: string };
type Purchase = Target & { revision: number; planKey: string };
type Page = Target & { reservationId: string; checkoutId: string };

const valid = (value: string) => typeof value === 'string' && !!value.trim() && value === value.trim();
const audited = (note: Audit) => valid(note.actor) && valid(note.reason);
const maxApproval = 15 * 60_000;
class RefuseEnrolment extends Error {}

// Only fictional accounts can be represented here. No flag selects a live mode.
function scope(target: Target) {
  if (process.env.NODE_ENV !== 'test' || process.env.OURS_HOSTED_TRIAL_GUARD !== undefined ||
      !valid(target.organizationId) || !valid(target.ownerId) || target.environment !== 'fixture' ||
      !valid(target.account) || !/^acct_fixture_[a-zA-Z0-9]+$/.test(target.account)) return null;
  return 'stripe:fixture:' + target.account;
}

async function originalTrial(tx: Tx, plan: OursPlanSubscription, ownerId: string) {
  const { organizationId } = plan;
  if (plan.plan !== 'trial' || plan.paymentProvider !== 'none' || plan.externalId !== null ||
      plan.billingRevision !== 0 || plan.standardPeriodRequired !== null || plan.standardPaidFrom ||
      plan.standardPaidThrough || plan.closedAt || plan.closingBy !== null || plan.closingUntil ||
      !plan.trialEndsAt || plan.startedAt > new Date() || plan.trialEndsAt <= plan.startedAt ||
      +plan.trialEndsAt - +plan.startedAt > 14 * 86400_000 + 3600_000) return false;

  const owners = await tx.userOrganization.findMany({
    where: { organizationId, role: 'SUPERADMIN' },
    select: {
      userId: true, disabled: true, user: { select: { activated: true, deletedAt: true } },
      organization: { select: { deletedAt: true, paymentId: true, subscription: { select: { id: true } } } },
    },
  });
  const owner = owners[0];
  if (owners.length !== 1 || owner.userId !== ownerId || owner.disabled || !owner.user.activated ||
      owner.user.deletedAt || owner.organization.deletedAt || owner.organization.paymentId !== null ||
      owner.organization.subscription) return false;
  const where = { organizationId };
  return await tx.oursUsageCounter.count({ where: {
    ...where, period: 'lifetime', used: 1, metric: { in: ['publicTrialSignups', 'schedulerTrialSignups'] },
  } }) === 2 && !await tx.oursBillingSubscription.count({ where }) &&
    !await tx.oursCheckoutReservation.count({ where });
}

async function eligible(tx: Tx, plan: OursPlanSubscription, pilot: OursHostedPilot) {
  return pilot.reservationId === null &&
    +pilot.trialStartedAt === +plan.startedAt && +pilot.trialEndsAt === +plan.trialEndsAt &&
    await originalTrial(tx, plan, pilot.ownerId) && pilot.trialEndsAt > new Date();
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
}

// This scope has no payment adapter or purchase target, even in the billing
// fixture. A later commercial gate must verify closure and supervised delivery.
export const ADMISSION_SCOPE = 'signup:fixture:standard';

export async function enrolAdmission(tx: Tx, organizationId: string, ownerId: string) {
  if (process.env.NODE_ENV !== 'test' || process.env.OURS_HOSTED_TRIAL_GUARD !== 'true' ||
      process.env.OURS_ADMISSION_FIXTURE !== 'private') throw new RefuseEnrolment();
  await enrolTrial(tx, organizationId, ownerId, ADMISSION_SCOPE,
    { actor: ownerId, reason: 'Verified private signup' });
}

async function enrolTrial(tx: Tx, organizationId: string, ownerId: string, hostedScope: string, note: Audit) {
  const where: Prisma.OursPlanSubscriptionWhereUniqueInput = { organizationId, hostedScope: null };
  if (!(await tx.oursPlanSubscription.updateMany({ where, data: { updatedAt: new Date() } })).count) throw new RefuseEnrolment();
  const plan = await tx.oursPlanSubscription.findUnique({ where });
  // Roll back the lock write too for a reviewer or a losing workspace.
  if (!plan || !await originalTrial(tx, plan, ownerId) || plan.trialEndsAt <= new Date()) {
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
    if (!hostedScope || !audited(note)) return false;
    const { organizationId, ownerId } = target;
    return this.db.$transaction(async tx => {
      await enrolTrial(tx, organizationId, ownerId, hostedScope, note);
      return true;
    }).catch(error => {
      if (error instanceof RefuseEnrolment) return false;
      throw error;
    });
  }

  // All writes take the same plan lock as closure, billing and legacy checkout
  // before reading the slot. Even a stale tab must name the approved revision.
  private async withPilot<T extends boolean | string>(
    target: Target, write: boolean,
    run: (tx: Tx, plan: OursPlanSubscription, pilot: OursHostedPilot) => Promise<T>
  ) {
    const hostedScope = scope(target);
    if (!hostedScope) return false;
    const { organizationId, ownerId } = target;
    const where = { organizationId, hostedScope };
    return this.db.$transaction(async tx => {
      if (write && !(await tx.oursPlanSubscription.updateMany({ where, data: { updatedAt: new Date() } })).count) {
        return false;
      }
      const plan = await tx.oursPlanSubscription.findUnique({ where });
      const pilot = await tx.oursHostedPilot.findUnique({ where: { ...where, ownerId } });
      if (!plan || !pilot || pilot.planId !== plan.id) return false;
      return run(tx, plan, pilot);
    }, { isolationLevel: write ? 'ReadCommitted' : 'RepeatableRead' });
  }

  // null explicitly revokes. A hold or lost membership must never prevent revocation.
  changeApproval(target: Target, revision: number, until: Date | null, note: Audit) {
    return this.withPilot(target, true, async (tx, plan, pilot) => {
      if (!audited(note) || pilot.revision !== revision || pilot.reservationId) return false;
      if (until === null) {
        if (!pilot.approvedUntil) return false;
      } else if (!(until instanceof Date) || !await eligible(tx, plan, pilot)) return false;
      const now = new Date();
      if (until !== null && (!(until > now) || +until - +now > maxApproval || until > pilot.trialEndsAt ||
          (pilot.approvedUntil && pilot.approvedUntil > now))) return false;
      await change(tx, pilot, note, { action: until ? 'approve' : 'revoke', afterUntil: until }, now);
      return true;
    });
  }

  private purchase(request: Purchase, reserve: boolean) {
    return this.withPilot(request, reserve, async (tx, plan, pilot) => {
      if (request.planKey !== SCHEDULER_STANDARD.key || pilot.revision !== request.revision ||
          !pilot.approvedUntil || !await eligible(tx, plan, pilot)) return false;
      const now = new Date();
      if (pilot.approvedUntil <= now) return false;
      if (!reserve) return true;
      const page = await tx.oursCheckoutReservation.create({
        data: { organizationId: pilot.organizationId, hostedScope: pilot.hostedScope, paymentProvider: 'stripe' },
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
    return this.withPilot(page, true, async (tx, plan, pilot) => {
      if (!valid(page.reservationId) || pilot.reservationId !== page.reservationId ||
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
    return this.withPilot(page, true, async (tx, plan, pilot) => {
      if (!valid(page.reservationId) || pilot.reservationId !== page.reservationId ||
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
