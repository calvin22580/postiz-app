// OURS: AI credits. Every query is scoped by organizationId, except the daily
// limit's: it adds up what the paid AI tools cost across every business, and
// returns one number, and the purchases still to look for, which returns ids.
//
// OURS (2026-12-27): the balance is worked out from the rows each time, never
// kept as a number of its own: what the purchases are worth less what has been
// taken out of them. Every take writes to the business's ours_credit_account
// row first, so one waits for the other, or is refused and tried again.
import { Injectable } from '@nestjs/common';
import { OursCreditHoldStatus, Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const ATTEMPTS = 5;

export interface HoldRequest {
  tool: string;
  credits: number;
  period: string;
  estimateUsd: number;
  expiresAt: Date;
}

export interface HoldLimits {
  // credits the plan includes for this period. They go first, then bought ones.
  pot: number;
  // US dollars across every business since dayStart
  dailyUsd: number;
  dayStart: Date;
  features: string[];
}

export type HoldRefusal = 'running' | 'pot' | 'daily' | 'busy';

export interface Charge {
  // what the credits are for, and which piece of work (a post's id)
  tool: string;
  reference: string;
  // what that work costs altogether, not what to add
  credits: number;
}

export interface Purchase {
  credits: number;
  minor: number;
  currency: string;
  invoiceId: string;
  refundedMinor: number;
  paidAt: Date;
}

// What a purchase is still worth: money that went back, or that a bank is
// taking back, takes its share of the credits with it.
export const worth = ({ credits, minor, refundedMinor, disputedMinor }: Pick<Purchase, 'credits' | 'minor' | 'refundedMinor'> & { disputedMinor: number }) =>
  minor > 0 ? Math.max(0, credits - Math.ceil((credits * (refundedMinor + disputedMinor)) / minor)) : credits;

const counting = (now: Date) => ({
  OR: [
    { status: OursCreditHoldStatus.CONFIRMED },
    { status: OursCreditHoldStatus.HELD, expiresAt: { gt: now } },
  ],
});

@Injectable()
export class CreditRepository {
  constructor(
    private _hold: PrismaRepository<'oursCreditHold' | 'oursCreditPurchase' | 'oursCreditAccount'>,
    private _aiUsage: PrismaRepository<'oursAiUsage'>,
    private _transaction: PrismaTransaction
  ) {}

  // Included credits used in the period: confirmed, and held by jobs still
  // running.
  async used(orgId: string, period: string, now: Date, tx?: Prisma.TransactionClient) {
    const { _sum } = await (tx || this._hold.model).oursCreditHold.aggregate({
      where: { organizationId: orgId, period, ...counting(now) },
      _sum: { credits: true, bought: true },
    });
    return (_sum.credits || 0) - (_sum.bought || 0);
  }

  // OURS (2026-12-27): bought credits left. Below zero when money for credits
  // already spent has gone back.
  async bought(orgId: string, now: Date, tx?: Prisma.TransactionClient) {
    const db = tx || this._hold.model;
    const purchases = await db.oursCreditPurchase.findMany({
      where: { organizationId: orgId },
      select: { credits: true, minor: true, refundedMinor: true, disputedMinor: true },
    });
    const { _sum } = await db.oursCreditHold.aggregate({
      where: { organizationId: orgId, bought: { gt: 0 }, ...counting(now) },
      _sum: { bought: true },
    });
    return purchases.reduce((sum, purchase) => sum + worth(purchase), 0) - (_sum.bought || 0);
  }

  // What is left of each purchase, and what that part cost, for a refund. The
  // oldest are spent first.
  async unused(orgId: string, now: Date) {
    const purchases = await this._hold.model.oursCreditPurchase.findMany({
      where: { organizationId: orgId },
      orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
      select: { invoiceId: true, credits: true, minor: true, currency: true, refundedMinor: true, disputedMinor: true },
    });
    let spent = purchases.reduce((sum, purchase) => sum + worth(purchase), 0) - (await this.bought(orgId, now));
    return purchases.map((purchase) => {
      const used = Math.min(spent, worth(purchase));
      spent -= used;
      const credits = worth(purchase) - used;
      return { invoiceId: purchase.invoiceId, currency: purchase.currency, credits, minor: Math.floor((credits * purchase.minor) / purchase.credits) };
    }).filter(({ credits }) => credits > 0);
  }

  // Before anything is counted: another take for the same business waits here,
  // or fails with P2034 where the transaction reads from a snapshot.
  private async lock(tx: Prisma.TransactionClient, orgId: string) {
    await tx.oursCreditAccount.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, takes: 1 },
      update: { takes: { increment: 1 } },
      select: { id: true },
    });
  }

  // What the paid AI tools have cost since dayStart, across every business:
  // the calls logged so far, and the expected cost of every job that hasn't
  // said how it went (a lost one may still have been charged).
  async spentUsd(limits: Pick<HoldLimits, 'dayStart' | 'features'>, tx?: Prisma.TransactionClient) {
    const [logged, held] = await Promise.all([
      (tx || this._aiUsage.model).oursAiUsage.aggregate({
        where: { feature: { in: limits.features }, createdAt: { gte: limits.dayStart } },
        _sum: { costUsd: true },
      }),
      (tx || this._hold.model).oursCreditHold.aggregate({
        where: { status: OursCreditHoldStatus.HELD, createdAt: { gte: limits.dayStart } },
        _sum: { estimateUsd: true },
      }),
    ]);
    return Number(logged._sum.costUsd || 0) + Number(held._sum.estimateUsd || 0);
  }

  // Checks both limits and holds the credits in one step, so two requests at
  // the same moment can't both take the last of either. A business runs one
  // job at a time of each tool that takes credits.
  async hold(orgId: string, request: HoldRequest, limits: HoldLimits, now: Date): Promise<{ id: string } | { refused: HoldRefusal }> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this._transaction.model.$transaction(
          async (tx) => {
            let bought = 0;
            if (request.credits) {
              await this.lock(tx, orgId);
              const running = await tx.oursCreditHold.count({
                where: { organizationId: orgId, tool: request.tool, status: OursCreditHoldStatus.HELD, expiresAt: { gt: now } },
              });
              if (running) return { refused: 'running' as const };
              const included = Math.max(0, limits.pot - (await this.used(orgId, request.period, now, tx)));
              bought = Math.max(0, request.credits - included);
              if (bought && (await this.bought(orgId, now, tx)) < bought) {
                return { refused: 'pot' as const };
              }
            }
            // a demo job costs nothing, so no limit stops it
            if (request.estimateUsd > 0 && (await this.spentUsd(limits, tx)) + request.estimateUsd > limits.dailyUsd) {
              return { refused: 'daily' as const };
            }
            return tx.oursCreditHold.create({ data: { organizationId: orgId, ...request, bought }, select: { id: true } });
          },
          { isolationLevel: 'Serializable' }
        );
      } catch (error) {
        if ((error as Prisma.PrismaClientKnownRequestError)?.code !== 'P2034') throw error;
        if (attempt === ATTEMPTS) return { refused: 'busy' };
        await new Promise((r) => setTimeout(r, Math.random() * 40 * attempt));
      }
    }
  }

  // OURS (2026-12-27): sets what a piece of scheduled work has paid in bought
  // credits, in the transaction that saves it: only the difference moves, and
  // nothing when it has paid that already. False when there aren't enough left.
  async charge(tx: Prisma.TransactionClient, orgId: string, { tool, reference, credits }: Charge, now: Date) {
    await this.lock(tx, orgId);
    const paid = await tx.oursCreditHold.findFirst({
      where: { organizationId: orgId, tool, reference, status: OursCreditHoldStatus.CONFIRMED },
      select: { id: true, bought: true },
    });
    const more = credits - (paid?.bought || 0);
    if (!more) return true;
    if (more > 0 && (await this.bought(orgId, now, tx)) < more) return false;
    if (paid) {
      await tx.oursCreditHold.updateMany({
        where: { organizationId: orgId, id: paid.id },
        data: credits ? { credits, bought: credits } : { status: OursCreditHoldStatus.RELEASED, settledAt: now },
      });
      return true;
    }
    await tx.oursCreditHold.create({
      data: {
        organizationId: orgId, tool, reference, credits, bought: credits, period: 'bought', estimateUsd: 0,
        status: OursCreditHoldStatus.CONFIRMED, expiresAt: now, settledAt: now,
      },
      select: { id: true },
    });
    return true;
  }

  // Everything a piece of scheduled work paid, once. A save that is changing
  // what it paid finishes first.
  giveBack(orgId: string, tool: string, reference: string) {
    return this._transaction.model.$transaction(async (tx) => {
      await this.lock(tx, orgId);
      return tx.oursCreditHold.updateMany({
        where: { organizationId: orgId, tool, reference, status: OursCreditHoldStatus.CONFIRMED },
        data: { status: OursCreditHoldStatus.RELEASED, settledAt: new Date() },
      });
    });
  }

  // what each of these has paid; one that paid nothing isn't in the answer
  taken(orgId: string, tool: string, references: string[]) {
    return this._hold.model.oursCreditHold.findMany({
      where: { organizationId: orgId, tool, reference: { in: references }, status: OursCreditHoldStatus.CONFIRMED },
      select: { reference: true, credits: true },
    });
  }

  account(orgId: string) {
    return this._hold.model.oursCreditAccount.findUnique({
      where: { organizationId: orgId },
      select: { monthlyCapMinor: true, buyingAt: true, checkAt: true },
    });
  }

  async setCap(orgId: string, monthlyCapMinor: number) {
    await this._hold.model.oursCreditAccount.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, monthlyCapMinor },
      update: { monthlyCapMinor },
      select: { id: true },
    });
  }

  purchases(orgId: string, invoiceIds: string[]) {
    return this._hold.model.oursCreditPurchase.findMany({
      where: { organizationId: orgId, invoiceId: { in: invoiceIds } },
      select: { invoiceId: true, minor: true, refundedMinor: true, disputedMinor: true },
    });
  }

  // paid for top-ups since then, less what went back, in minor units
  async spentMinor(orgId: string, since: Date) {
    const { _sum } = await this._hold.model.oursCreditPurchase.aggregate({
      where: { organizationId: orgId, paidAt: { gte: since } },
      _sum: { minor: true, refundedMinor: true },
    });
    return (_sum.minor || 0) - (_sum.refundedMinor || 0);
  }

  // True the first time only: an invoice is one purchase, whoever reads it.
  async addPurchase(orgId: string, purchase: Purchase) {
    const { count } = await this._hold.model.oursCreditPurchase.createMany({
      data: { organizationId: orgId, ...purchase },
      skipDuplicates: true,
    });
    return count === 1;
  }

  // Refunds only ever add up, so an older answer never lowers one.
  async setRefunded(orgId: string, invoiceId: string, refundedMinor: number) {
    await this._hold.model.oursCreditPurchase.updateMany({
      where: { organizationId: orgId, invoiceId, refundedMinor: { lt: refundedMinor } },
      data: { refundedMinor },
    });
  }

  async setDisputed(orgId: string, invoiceId: string, disputedMinor: number) {
    await this._hold.model.oursCreditPurchase.updateMany({
      where: { organizationId: orgId, invoiceId },
      data: { disputedMinor },
    });
  }

  // An admin has gone to pay: look for the payment from checkAt on.
  async startBuying(orgId: string, buyingAt: Date, checkAt: Date) {
    await this._hold.model.oursCreditAccount.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, buyingAt, checkAt },
      update: { buyingAt, checkAt },
      select: { id: true },
    });
  }

  // unless they have gone to buy again since
  async lookNext(orgId: string, buyingAt: Date, checkAt: Date) {
    await this._hold.model.oursCreditAccount.updateMany({ where: { organizationId: orgId, buyingAt }, data: { checkAt } });
  }

  dueChecks(now: Date, take = 5) {
    return this._hold.model.oursCreditAccount.findMany({
      where: { checkAt: { lte: now } },
      orderBy: { checkAt: 'asc' },
      take,
      select: { organizationId: true, buyingAt: true, checkAt: true },
    });
  }

  // One container looks at a time: the others find the time has moved on.
  async claimCheck(orgId: string, checkAt: Date, next: Date | null) {
    const { count } = await this._hold.model.oursCreditAccount.updateMany({
      where: { organizationId: orgId, checkAt },
      data: { checkAt: next },
    });
    return count === 1;
  }

  // holds that ran out without anyone saying how the job went
  expired(orgId: string, now: Date) {
    return this._hold.model.oursCreditHold.findMany({
      where: { organizationId: orgId, status: OursCreditHoldStatus.HELD, expiresAt: { lte: now } },
      select: { id: true },
    });
  }

  // Settles a hold once: the hold as it was, or null when it was settled
  // before (or never existed). One confirmed after it ran out stopped counting
  // for a while, so it only takes the bought credits that are still there.
  settle(orgId: string, id: string, status: 'CONFIRMED' | 'RELEASED', now: Date = new Date()) {
    return this._transaction.model.$transaction(async (tx) => {
      const hold = await tx.oursCreditHold.findFirst({
        where: { organizationId: orgId, id },
        select: { tool: true, estimateUsd: true, bought: true, expiresAt: true },
      });
      let gone = 0;
      if (hold?.bought && status === 'CONFIRMED' && hold.expiresAt <= now) {
        await this.lock(tx, orgId);
        gone = Math.max(0, hold.bought - Math.max(0, await this.bought(orgId, now, tx)));
      }
      const { count } = await tx.oursCreditHold.updateMany({
        where: { organizationId: orgId, id, status: OursCreditHoldStatus.HELD },
        data: { status, settledAt: now, ...(gone && { credits: { decrement: gone }, bought: { decrement: gone } }) },
      });
      return hold && count === 1 ? { tool: hold.tool, estimateUsd: Number(hold.estimateUsd) } : null;
    });
  }
}
