// OURS: count the one public signup for this workspace. Like the service-wide
// cap, this has a lifetime period outside every plan allowance. The presence
// of the row is durable even after signup closes or the plan changes.
// OURS (2026-12-23): an owner invitation records the same row.
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { autumnMode } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { SIGNUP_SOURCE_PERIOD, type SignupSource } from '@gitroom/helpers/ours/signup.source';

const signup = (organizationId: string) => ({
  organizationId, period: 'lifetime', metric: 'publicTrialSignups',
});

// The new workspace, as upstream's nested create returns it.
type Workspace = { id: string };

@Injectable()
export class TrialChannelRepository {
  constructor(
    private usage: PrismaRepository<'oursUsageCounter'>,
    private transaction: PrismaTransaction
  ) {}

  // Never commit an owner without the restriction, even on a timeout.
  createWorkspace<T extends Workspace>(
    create: (tx: Prisma.TransactionClient) => Promise<T>,
    recheck?: () => void,
    // OURS (2026-12-19): a hosted sign-up while Standard is recognised
    // starts the Standard trial, so the owner can later buy Standard.
    standardPilot = false,
    // OURS (2026-12-22): which page or advert the owner came from.
    source?: SignupSource,
    // OURS (2026-12-23): an invited owner still has to verify their address,
    // and Autumn never gets an unverified one. That workspace gets its row
    // the first time its plan is read (AutumnRepository.importLegacy).
    autumnCustomer = autumnMode()
  ) {
    return this.transaction.model.$transaction(async tx => {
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
      // a reviewer's plan. The scheduler marker fences Facebook Page posts.
      if (standardPilot) {
        await tx.oursUsageCounter.create({
          data: { ...signup(workspace.id), metric: 'schedulerTrialSignups', used: 1 },
          select: { id: true },
        });
      }
      // OURS (2026-12-22): its own period, so no allowance or trial check
      // reads it. Deleted with the business (erasure.repository.ts).
      if (source) {
        await tx.oursUsageCounter.create({
          data: { organizationId: workspace.id, period: SIGNUP_SOURCE_PERIOD, metric: source, used: 1 },
          select: { id: true },
        });
      }
      // OURS (2026-12-20): with Autumn billing, the workspace's Autumn
      // customer and free trial follow from this row (plans/autumn/customers.ts).
      if (autumnCustomer) {
        await tx.oursAutumnCustomer.create({ data: { organizationId: workspace.id }, select: { id: true } });
      }
      recheck?.();
      return workspace;
    });
  }

  async fromPublicSignup(orgId: string) {
    const row = await this.usage.model.oursUsageCounter.findUnique({
      where: { organizationId_period_metric: signup(orgId) },
      select: { id: true },
    });
    return row !== null;
  }
}
