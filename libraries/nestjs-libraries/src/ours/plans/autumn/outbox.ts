// OURS (2026-12-20): sends recorded usage to Autumn (OURS_BILLING_MODE=autumn,
// ours/docs/autumn-billing.md). Usage is written to OursUsageOutbox in the same
// transaction as the work it counts, so a container swap or an Autumn outage
// never loses a count, and the idempotency key means a retry never doubles one.
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { autumn } from './client';
import { AutumnRepository } from './autumn.repository';

@Injectable()
export class AutumnOutbox {
  private readonly logger = new Logger('AutumnOutbox');

  constructor(private repository: AutumnRepository) {}

  // Call inside the transaction that does the work. The key must be unique
  // to that piece of work (for example the post's id).
  record(tx: Prisma.TransactionClient, organizationId: string, featureId: string, value: number, idempotencyKey: string) {
    return this.repository.recordUsage(tx, { organizationId, featureId, value, idempotencyKey });
  }

  // Never throws. Called by the Autumn sweep every minute.
  async flush(now = new Date()) {
    let failed = 0;
    for (const row of await this.repository.dueUsage(now)) {
      if (!(await this.repository.claimUsage(row.id, now))) continue;
      try {
        await autumn.track({
          customerId: row.organizationId, featureId: row.featureId,
          value: row.value, idempotencyKey: row.idempotencyKey,
        });
        await this.repository.usageSent(row.id, new Date());
      } catch {
        failed++;
        await this.repository.retryUsage(row.id, row.attempts + 1, now).catch(() => undefined);
      }
    }
    const stuck = await this.repository.stuckUsage(now);
    if (failed || stuck) {
      this.logger.warn(`Autumn usage: ${failed} to retry, ${stuck} older than a day need a person (ours/docs/autumn-billing.md).`);
    }
  }
}
