// OURS: count the one public signup for this workspace. Like the service-wide
// cap, this has a lifetime period outside every plan allowance. The presence
// of the row is durable even after signup closes or the plan changes.
import { AdmissionWorkspace, HostedAdmission, Opening } from '../trial-signup/hosted.admission';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const signup = (organizationId: string) => ({
  organizationId, period: 'lifetime', metric: 'publicTrialSignups',
});

@Injectable()
export class TrialChannelRepository {
  constructor(
    private usage: PrismaRepository<'oursUsageCounter'>,
    private transaction: PrismaTransaction
  ) {}

  hostedAdmission() {
    return new HostedAdmission(this.transaction.model);
  }

  // Never commit an owner without the restriction, even on a timeout.
  createWorkspace<T extends AdmissionWorkspace>(
    create: (tx: Prisma.TransactionClient) => Promise<T>,
    opening?: Opening,
    recheck?: () => void,
    // OURS (2026-12-19): a hosted sign-up while Standard is recognised
    // starts the Standard trial, so the owner can later buy Standard.
    standardPilot = false
  ) {
    const gate = opening && this.hostedAdmission();
    const result = this.transaction.model.$transaction(async tx => {
      if (opening) await gate.lockForCreation(tx, opening);
      recheck?.();
      const workspace = await create(tx);
      // OURS (2026-12-17): share the organisation lock with Calendar and
      // supervised authority decisions, even before any signup row exists.
      // Keep this write before both inserts for any future existing workspace.
      await tx.organization.update({
        where: { id: workspace.id, deletedAt: null }, data: { deletedAt: null }, select: { id: true },
      });
      await tx.oursUsageCounter.create({
        data: { ...signup(workspace.id), used: 1 },
        select: { id: true },
      });
      // OURS (2026-12-17): an existing channel marker alone never changes
      // a reviewer's plan. Roll back all three writes if admission expires.
      if (opening || standardPilot) {
        await tx.oursUsageCounter.create({
          data: { ...signup(workspace.id), metric: 'schedulerTrialSignups', used: 1 },
          select: { id: true },
        });
      }
      if (opening) await gate.consume(tx, opening, workspace);
      recheck?.();
      return workspace;
    }, opening ? { isolationLevel: 'RepeatableRead' } : undefined);
    return opening ? result.catch(error => gate.afterRollback(opening, error)) : result;
  }

  async fromPublicSignup(orgId: string) {
    const row = await this.usage.model.oursUsageCounter.findUnique({
      where: { organizationId_period_metric: signup(orgId) },
      select: { id: true },
    });
    return row !== null;
  }
}
