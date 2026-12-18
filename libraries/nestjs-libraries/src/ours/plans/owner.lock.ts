import type { Prisma } from '@prisma/client';
import { originalTrial } from './hosted.pilot';
import { OWNER_SCOPE } from './owner.access';
import { SCHEDULER_STANDARD } from './scheduler.plans';

type Target = { organizationId: string; ownerId: string; reservationId: string };
type Tx = Prisma.TransactionClient;

// Serialise with closure. Never trust a reservation from signed metadata alone.
export async function lock(tx: Tx, t: Target) {
  const where = { organizationId: t.organizationId, hostedScope: OWNER_SCOPE };
  // Replays and rejected deliveries must leave even the update timestamp alone.
  const [locked] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM ours_plan_subscription
    WHERE "organizationId" = ${t.organizationId} AND "hostedScope" = ${OWNER_SCOPE} FOR UPDATE`;
  if (!locked) throw Error('Missing owner plan');
  const row = await tx.oursPlanSubscription.findUniqueOrThrow({
    where: { ...where, id: locked.id, closedAt: null, closingBy: null, closingUntil: null },
  });
  const pilot = await tx.oursHostedPilot.findUniqueOrThrow({ where: {
    ...where, ...t, slot: 'STANDARD', planId: row.id, approvedUntil: null,
  } });
  await tx.oursHostedChange.findFirstOrThrow({ where: {
    ...where, action: 'reserve', actor: t.ownerId, revision: pilot.revision, reservationId: t.reservationId, reason: SCHEDULER_STANDARD.key,
  } });
  const link = { ...where, paymentProvider: 'stripe' };
  const bound = await tx.oursCheckoutReservation.findUniqueOrThrow({ where: { ...link, id: t.reservationId } });
  // A recovered paid session can already name its subscription. Only the
  // matching signed completion may allocate it. Never release or expire it.
  const unsettled = !bound.outcome && !bound.settledAt &&
    +row.startedAt === +pilot.trialStartedAt && +row.trialEndsAt === +pilot.trialEndsAt &&
    await originalTrial(tx, row, t.ownerId, true, t.reservationId);
  return { where, link, row, bound, pilot, unsettled, fresh: unsettled && bound.externalId === null };
}
