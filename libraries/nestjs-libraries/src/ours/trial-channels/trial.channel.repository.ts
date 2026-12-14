// OURS: count the one public signup for this workspace. Like the service-wide
// cap, this has a lifetime period outside every plan allowance. The presence
// of the row is durable even after signup closes or the plan changes.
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

  // Never commit an owner without the restriction, even on a timeout.
  createWorkspace<T extends { id: string }>(create: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.transaction.model.$transaction(async tx => {
      const workspace = await create(tx);
      await tx.oursUsageCounter.create({
        data: { ...signup(workspace.id), used: 1 },
        select: { id: true },
      });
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
