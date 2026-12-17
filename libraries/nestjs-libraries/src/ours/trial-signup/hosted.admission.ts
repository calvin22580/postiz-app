// OURS: one local private opening. No HTTP operator endpoint or managed mode.
import { createHash } from 'node:crypto';
import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
// OURS (2026-12-17): pin the optional test installation at opening.
import { consumed, openingScope, OWNER_SCOPE } from '../plans/owner.fixture';
import { enrolAdmission } from '../plans/hosted.pilot';

type Tx = Prisma.TransactionClient;
type Note = { actor: string; reason: string };
export type Envelope = { emailDigest: string; deadline: Date; codeCap: number };
export type Opening = Envelope & { openingId: string };
export type Stage = 'unused' | 'reserved' | 'sending' | 'sent' | 'creating';
export type AdmissionWorkspace = {
  id: string;
  users: { user: { id: string; email: string; activated: boolean; providerName: string } }[];
};
const slot = 'STANDARD' as const;
const open: Prisma.OursHostedAdmissionWhereUniqueInput = { slot, outcome: null, closedAt: null };
const service = { organizationId: 'ours:service:trial-signup', period: 'lifetime' } as const;
export const TRIAL_CAP_COUNTER = { ...service, metric: 'trialWorkspaces' } as const;
export const TRIAL_CODE_COUNTER = { ...service, metric: 'trialCodeAttempts' } as const;

function fixture() {
  if (process.env.NODE_ENV !== 'test' || process.env.OURS_ADMISSION_FIXTURE !== 'private' ||
      process.env.OURS_HOSTED_TRIAL_GUARD !== 'true' ||
      process.env.FRONTEND_URL !== 'https://app.example.invalid') throw new ServiceUnavailableException();
}

function live(envelope: Envelope) {
  fixture();
  const env = process.env;
  if (env.OURS_PUBLIC_TRIAL_CAP !== '2' || env.OURS_TRIAL_PILOT_APPROVED !== 'true' ||
      env.OURS_PUBLIC_TRIALS !== 'true' || env.DISABLE_REGISTRATION !== 'true' || env.OURS_TRIAL_ONLY !== 'true' ||
      env.OURS_TRIAL_TEST_EMAIL_SHA256 !== envelope.emailDigest || env.OURS_TRIAL_CODE_CAP !== String(envelope.codeCap) ||
      Date.parse(env.OURS_TRIAL_TEST_UNTIL ?? '') !== +envelope.deadline ||
      env.OURS_OWNER_INVITE === 'true' || env.OURS_STRIPE_ALLOW_LIVE === 'true' ||
      env.OURS_SCHEDULER_TEST_ONLY === 'true' || !(Date.now() < +envelope.deadline)) throw new ForbiddenException();
}

function audit(tx: Tx, openingId: string, action: string, note: Note, changedAt = new Date()) {
  if (!note.actor?.trim() || !note.reason?.trim()) throw new ForbiddenException();
  return tx.oursAdmissionEvent.create({ data: {
    openingId, action, actor: note.actor, reason: note.reason, changedAt,
  } });
}

const system = (reason: string) => ({ actor: 'trial-signup', reason });

// Both exact service counters must still match after waiting, including the
// one not being spent. Lock them in the same order on every transition.
async function budgets(tx: Tx, codeCap: number, stage: Stage, spend = false) {
  const code = stage === 'unused' ? codeCap - 1 : codeCap;
  const workspace = stage === 'creating' ? 2 : 1;
  for (const [key, used, increment] of [
    [TRIAL_CAP_COUNTER, workspace, spend && stage === 'sent'],
    [TRIAL_CODE_COUNTER, code, spend && stage === 'unused'],
  ] as const) {
    if (used === 0) {
      await tx.oursUsageCounter.upsert({
        where: { organizationId_period_metric: key }, create: { ...key, used }, update: {},
      });
    }
    const { count } = await tx.oursUsageCounter.updateMany({
      where: { ...key, used }, data: { used: { increment: increment ? 1 : 0 } },
    });
    if (count !== 1) throw new ForbiddenException();
  }
}

async function lock(tx: Tx, expected: Opening, stage: Stage) {
  live(expected);
  const { openingId, codeCap, deadline, emailDigest } = expected;
  if (!openingId) throw new ForbiddenException();
  const { count } = await tx.oursHostedAdmission.updateMany({
    where: { ...open, hostedScope: openingScope(), openingId, codeCap, deadline, emailDigest,
      mailState: stage === 'creating' ? 'sent' : stage,
      workspaceReservedAt: stage === 'creating' ? { not: null } : null },
    data: { outcome: null },
  });
  if (count !== 1) throw new ForbiddenException();
  live(expected);
}

export class HostedAdmission {
  constructor(private db: Pick<PrismaClient, '$transaction'>) {}

  // Fixture operator only. No upsert, replacement, reset or deadline extension.
  open(envelope: Envelope, note: Note) {
    fixture();
    const { emailDigest, deadline, codeCap } = envelope;
    if (!/^[a-f0-9]{64}$/.test(emailDigest) || !Number.isSafeInteger(codeCap) ||
        codeCap < 1 || codeCap > 2147483647) throw new ForbiddenException();
    return this.db.$transaction(async tx => {
      live(envelope);
      const openedAt = new Date(Date.now());
      const { openingId } = await tx.oursHostedAdmission.create({
        data: { slot, emailDigest, deadline, codeCap, openedAt, hostedScope: openingScope() },
      });
      await budgets(tx, codeCap, 'unused');
      if (await tx.oursHostedPilot.count()) throw new ForbiddenException();
      await audit(tx, openingId, 'open', note, openedAt);
      live(envelope);
      if (+deadline - Date.now() < 45 * 60_000 || +deadline - +openedAt > 60 * 60_000) {
        throw new ForbiddenException();
      }
      return openingId;
    });
  }

  // A missing operator note is an expiry sweep, never an early close.
  close(openingId: string, note?: Note) {
    fixture();
    if (!openingId) throw new ForbiddenException();
    return this.db.$transaction(async tx => {
      const where = { ...open, openingId };
      const changed = await tx.oursHostedAdmission.updateMany({ where, data: { outcome: null } });
      if (!changed.count) return false;
      const row = await tx.oursHostedAdmission.findUniqueOrThrow({ where });
      const closedAt = new Date(Date.now());
      const expired = row.deadline <= closedAt;
      if (!expired && !note) return false;
      const outcome = expired ? 'expired' : 'revoked';
      await tx.oursHostedAdmission.update({ where, data: { outcome, closedAt } });
      await audit(tx, openingId, outcome, note ?? system('Deadline reached'), closedAt);
      return true;
    });
  }

  async current(envelope: Envelope, stage?: Stage, expectedId?: string): Promise<Opening> {
    fixture();
    const { row, counters } = await this.db.$transaction(async tx => ({
      row: await tx.oursHostedAdmission.findUnique({
        where: { ...open, hostedScope: openingScope(), emailDigest: envelope.emailDigest, deadline: envelope.deadline,
          codeCap: envelope.codeCap, openingId: expectedId },
      }),
      counters: await tx.oursUsageCounter.findMany({ where: service }),
    }), { isolationLevel: 'RepeatableRead' });
    if (!row) throw new ForbiddenException();
    if (Date.now() >= +row.deadline) {
      await this.close(row.openingId);
      throw new ForbiddenException();
    }
    live(envelope);
    if (stage && (row.mailState !== (stage === 'creating' ? 'sent' : stage) ||
        !!row.workspaceReservedAt !== (stage === 'creating'))) throw new ForbiddenException();
    if (!stage && (row.workspaceReservedAt || !['unused', 'sent'].includes(row.mailState))) {
      throw new ForbiddenException();
    }
    const used = (metric: string) => counters.find(c => c.metric === metric)?.used ?? 0;
    if (used(TRIAL_CAP_COUNTER.metric) !== (row.workspaceReservedAt ? 2 : 1) ||
        used(TRIAL_CODE_COUNTER.metric) !== row.codeCap - (row.mailState === 'unused' ? 1 : 0)) {
      throw new ForbiddenException();
    }
    return { ...envelope, openingId: row.openingId };
  }

  // Each spend commits separately. The dispatch authorisation also commits
  // before mail. Closing never waits for a provider and never refunds a spend.
  transition(expected: Opening, stage: 'unused' | 'reserved' | 'sent', recheck: () => void) {
    return this.db.$transaction(async tx => {
      await lock(tx, expected, stage);
      await budgets(tx, expected.codeCap, stage, stage !== 'reserved');
      const action = { unused: 'reserveMail', reserved: 'sending', sent: 'reserveWorkspace' }[stage];
      const where = { slot, openingId: expected.openingId };
      await tx.oursHostedAdmission.update({
        where, data: stage === 'sent' ? { workspaceReservedAt: new Date() }
          : { mailState: stage === 'unused' ? 'reserved' : 'sending' },
      });
      await audit(tx, expected.openingId, action, system(action));
      live(expected);
      recheck();
    }).catch(error => this.afterRollback(expected, error));
  }

  // Expiry observed inside a failed write needs a fresh transaction. A
  // subsequent read or explicit sweep can retry a failed expiry audit.
  async afterRollback(expected: Opening, error: unknown): Promise<never> {
    if (Date.now() >= +expected.deadline) await this.close(expected.openingId);
    throw error;
  }

  // A crash, timeout or lost acknowledgment leaves explicit unresolved
  // evidence. Record late outcomes even after revocation. Never resend.
  finishMail(openingId: string, result: 'sent' | 'uncertain' | 'skipped') {
    fixture();
    return this.db.$transaction(async tx => {
      await tx.oursHostedAdmission.update({
        where: { slot, openingId, mailState: result === 'skipped' ? { in: ['reserved', 'sending'] } : 'sending' },
        data: { mailState: result },
      });
      await audit(tx, openingId, result, system('Verification mail'));
    });
  }

  // A fictional operator may attest a drained, unresolved dispatch only
  // after closure. This cannot admit an owner or authorise another attempt.
  reconcileMail(openingId: string, prior: 'reserved' | 'sending' | 'uncertain', note: Note) {
    fixture();
    if (!openingId || !['reserved', 'sending', 'uncertain'].includes(prior)) throw new ForbiddenException();
    return this.db.$transaction(async tx => {
      const { count } = await tx.oursHostedAdmission.updateMany({
        where: { slot, openingId, closedAt: { not: null }, mailState: prior },
        data: { mailState: 'reconciled' },
      });
      if (!count) return false;
      await audit(tx, openingId, 'reconciled', note);
      return true;
    });
  }

  // A sent email is not an operator review of the closed opening. Keep
  // reconcileMail exclusively for unresolved dispatches on failed openings.
  reviewClosure(openingId: string, organizationId: string, ownerId: string, note: Note) {
    if (openingScope() !== OWNER_SCOPE || !openingId || !organizationId || !ownerId) return false;
    return this.db.$transaction(async tx => {
      const row = await consumed(tx, { organizationId, ownerId });
      if (!row || row.openingId !== openingId || note.actor === ownerId ||
          row.events.some(e => e.action === 'closureReviewed') ||
          !['open', 'reserveMail', 'sending', 'sent', 'reserveWorkspace', 'consumed'].every(
            action => row.events.some(e => e.action === action && e.changedAt <= row.closedAt))) return false;
      await budgets(tx, row.codeCap, 'creating');
      await audit(tx, openingId, 'closureReviewed', note);
      return true;
    });
  }

  async lockForCreation(tx: Tx, expected: Opening) {
    await lock(tx, expected, 'creating');
    await budgets(tx, expected.codeCap, 'creating');
    live(expected);
  }

  async consume(tx: Tx, expected: Opening, workspace: AdmissionWorkspace) {
    const user = workspace.users[0]?.user;
    if (workspace.users.length !== 1 || !user?.activated || user.providerName !== 'LOCAL' ||
        createHash('sha256').update(user.email).digest('hex') !== expected.emailDigest) {
      throw new ForbiddenException();
    }
    const organizationId = workspace.id;
    const ownerId = user.id;
    const startedAt = new Date();
    const trialEndsAt = new Date(startedAt);
    trialEndsAt.setDate(trialEndsAt.getDate() + 14);
    await tx.oursPlanSubscription.create({ data: { organizationId, plan: 'trial', startedAt, trialEndsAt } });
    const hostedScope = await enrolAdmission(tx, organizationId, ownerId);
    const closedAt = new Date();
    // Match the exact scope used for enrolment, even if configuration
    // changes during the transaction. Old private openings have null here.
    const selected = hostedScope === OWNER_SCOPE ? OWNER_SCOPE : null;
    if (selected !== openingScope()) throw new ForbiddenException();
    await tx.oursHostedAdmission.update({
      where: { ...open, openingId: expected.openingId, hostedScope: selected },
      data: { outcome: 'consumed', closedAt, organizationId, ownerId, hostedScope },
    });
    await audit(tx, expected.openingId, 'consumed', { actor: ownerId, reason: 'Verified owner created' }, closedAt);
    live(expected);
  }
}
