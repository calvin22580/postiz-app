// OURS (2026-12-17): isolate scheduler sandbox checks from payment activation.
import { guardedWrite } from './autumn/scheduler';
import { selected } from './autumn/scheduler.api';
// OURS (2026-12-17): a request can spend time in OAuth, validation or
// another transaction after preflight. Recheck before committing the write.
import { HttpException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { Post } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { needsStandardPeriod, paymentNeeded, standardAccess, type StandardReservation } from './standard.period';
import { SCHEDULER_STANDARD } from './scheduler.plans';
// OURS (2026-12-21): the same check for a workspace billed by Autumn (step 7)
import { autumnMode } from './plans.config';
import { asOneStep } from '../publishing/post.send'; // OURS (2026-12-22): the check and the change together
import { autumnPlan, autumnStopped } from './autumn/access';
import { assertSignedOff } from '../sign-off/sign.off'; // OURS (2026-12-27): nothing the owner still has to approve

type Tx = Prisma.TransactionClient;
type Store = Pick<PrismaClient, 'oursPlanSubscription' | '$transaction'>;
// OURS (2026-12-21): upstream's repositories hand over their whole Prisma
// client, typed with only the models their own OURS patch names. Reading our
// Autumn copy through it saves widening those upstream lines again.
const autumnCopies = (client: Tx | Store) => (client as Tx).oursAutumnCustomer;
const select = {
  hostedScope: true, plan: true, paymentProvider: true, externalId: true, closedAt: true,
  standardPeriodRequired: true, standardPaidFrom: true, standardPaidThrough: true, standardNoGraceAt: true,
} as const;

export async function lockStandard(tx: Tx, organizationId: string) {
  // Same lock as billing. Read time *after* waiting for any prior holder.
  return tx.oursPlanSubscription.update({
    where: { organizationId }, data: { updatedAt: new Date() }, select,
  });
}

// OURS (2026-12-17): check the same immutable reservation at claim and
// save. A replacement can overlap the old dates, even down to the second.
export function requirePayment(row: Awaited<ReturnType<typeof lockStandard>>, reserved?: StandardReservation) {
  if (row.closedAt || !standardAccess(row, new Date())) throw new HttpException(paymentNeeded, 403);
  if (reserved && (
    row.externalId !== reserved.externalId ||
    row.standardPaidFrom.getTime() !== reserved.standardPaidFrom.getTime() ||
    row.standardPaidThrough.getTime() !== reserved.standardPaidThrough.getTime()
  )) throw new HttpException(paymentNeeded, 403);
}

// Keep other catalogues on their original write path. A calendar save
// already owns a Repeatable Read transaction. Direct writes need their own.
async function guarded<T>(
  db: Store, tx: Tx | undefined, organizationId: string, write: (client?: Tx) => Promise<T>,
  exempt: (client: Tx) => Promise<boolean>, channels = false
) {
  if (selected(organizationId)) return guardedWrite(db, tx, organizationId, write, exempt, channels);
  if (autumnMode() && await autumnCopies(tx ?? db).findUnique({ where: { organizationId }, select: { id: true } })) {
    return guardedAutumn(db, tx, organizationId, write, exempt, channels);
  }
  const plan = await (tx ?? db).oursPlanSubscription.findUnique({ where: { organizationId }, select });
  // OURS (2026-12-22): never against a send in progress (post.send.ts)
  if (!plan || !needsStandardPeriod(plan)) return tx || channels ? write(tx) : asOneStep(db, write);
  const run = async (client: Tx) => {
    const row = await lockStandard(client, organizationId);
    const free = await exempt(client);
    if (!free) requirePayment(row);
    const result = await write(client);
    // Page selection can consume a pending login in place, even at the cap.
    if (channels && !free &&
        await client.integration.count({ where: { organizationId, deletedAt: null } }) > SCHEDULER_STANDARD.limits.channels) {
      throw new HttpException({ statusCode: 403, message: 'Standard allows five channel connections.', planLimit: 'channels' }, 403);
    }
    if (!free) requirePayment(row);
    return result;
  };
  if (tx) return run(tx);
  return channels ? db.$transaction(run) : db.$transaction(run, { isolationLevel: 'RepeatableRead' });
}

// OURS (2026-12-21): billed by Autumn, checked against the local copy of its
// plan as the write commits, never against Autumn itself. A channel
// connection locks the row, so two of one workspace wait for each other. A
// schedule only reads it: a lock there could fail a post's Repeatable Read
// save whenever Autumn's copy is refreshed at the same moment.
async function guardedAutumn<T>(
  db: Store, tx: Tx | undefined, organizationId: string, write: (client?: Tx) => Promise<T>,
  exempt: (client: Tx) => Promise<boolean>, channels: boolean
) {
  const run = async (client: Tx) => {
    const copy = channels
      ? await client.oursAutumnCustomer.update({ where: { organizationId }, data: { updatedAt: new Date() } })
      : await client.oursAutumnCustomer.findUniqueOrThrow({ where: { organizationId } });
    const { row, plan, status } = autumnPlan(copy, new Date());
    const free = await exempt(client);
    if (!free && status === 'ended') {
      const message = autumnStopped(row.billedBy);
      // planLimit: 'channels' lets the app's connect buttons show the message
      throw new HttpException(channels ? { statusCode: 403, message, planLimit: 'channels' } : message, 403);
    }
    const result = await write(client);
    if (channels && !free &&
        await client.integration.count({ where: { organizationId, deletedAt: null } }) > plan.limits.channels) {
      throw new HttpException({
        statusCode: 403, message: `Your plan allows ${plan.limits.channels} channel connections.`, planLimit: 'channels',
      }, 403);
    }
    return result;
  };
  if (tx) return run(tx);
  return channels ? db.$transaction(run) : db.$transaction(run, { isolationLevel: 'RepeatableRead' });
}

type Schedule = { state: string; body: Post; inter?: number } | { id: string };
export function standardSchedule<T>(
  db: Store, tx: Tx | undefined, organizationId: string, edit: Schedule, write: (client?: Tx) => Promise<T>
) {
  // OURS (2026-12-27): a save has its own check (prepareCalendarWrite)
  const checked = 'id' in edit ? async (client?: Tx) => {
    await assertSignedOff((client ?? db) as Tx, organizationId, edit.id);
    return write(client);
  } : write;
  return guarded(db, tx, organizationId, checked, async client => {
    // Match CalendarPlanGuard: a queued root can move dates. An edit
    // cannot promote a reply, add a part, change channel or start a repeat.
    if ('id' in edit) {
      return !!await client.post.findFirst({
        where: { organizationId, id: edit.id, deletedAt: null, state: 'QUEUE', parentPostId: null },
        select: { id: true },
      });
    }
    const { state, body, inter } = edit;
    if (state !== 'schedule' && state !== 'update') return false;
    const ids = body.value.map(part => part.id);
    if (!ids.length || ids.some(id => !id) || new Set(ids).size !== ids.length) return false;
    const rows = await client.post.findMany({
      where: { organizationId, id: { in: ids }, integrationId: body.integration.id, deletedAt: null },
      select: { id: true, state: true, parentPostId: true, group: true, intervalInDays: true },
    });
    const root = rows.find(post => post.id === ids[0]);
    return rows.length === ids.length && !!root && !root.parentPostId &&
      (!inter || root.intervalInDays === inter) &&
      rows.every(post => (state === 'update' || post.state === 'QUEUE') &&
        (post === root || (post.group === root.group && !!post.parentPostId)));
  });
}

export function standardConnection<T>(
  db: Store, organizationId: string, existing: Prisma.IntegrationWhereInput | null,
  write: (client?: Tx) => Promise<T>
) {
  return guarded(db, undefined, organizationId, write, async client => {
    // Trust the actual destination, never a caller-supplied refresh flag.
    // Pin a refresh so a concurrent deletion cannot turn it into an add.
    if (existing) {
      const row = await client.integration.findFirst({
        where: { ...existing, organizationId, deletedAt: null }, select: { id: true, updatedAt: true },
      });
      if (row && (await client.integration.updateMany({
        where: { ...existing, organizationId, id: row.id, deletedAt: null, updatedAt: row.updatedAt },
        data: { updatedAt: row.updatedAt },
      })).count === 1) return true;
    }
    return false;
  }, true);
}
