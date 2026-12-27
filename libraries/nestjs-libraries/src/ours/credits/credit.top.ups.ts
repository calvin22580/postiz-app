// OURS (2026-12-27): credits a business buys (OURS_CREDIT_SALES,
// ours/docs/credits.md). Autumn takes the payment and Stripe keeps it; from
// then on the credits live in our own tables. A payment is found on the plan
// screen as soon as the admin is back from it, or by the sweep when they never
// come back. A refund or a dispute takes its share of the credits with it.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { CREDIT_PACKS, CreditPack, creditSalesOpen, creditUses, findPack, HIGHEST_CAP_MINOR, LOOK_FOR_PAYMENT_MS, MONTHLY_CAP_MINOR } from '@gitroom/nestjs-libraries/ours/credits/credit.config';
import { CreditRepository } from '@gitroom/nestjs-libraries/ours/credits/credit.repository';
import { CreditService } from '@gitroom/nestjs-libraries/ours/credits/credit.service';
import { priceOf } from '@gitroom/nestjs-libraries/ours/plans/autumn/agreement';
import { AutumnRepository } from '@gitroom/nestjs-libraries/ours/plans/autumn/autumn.repository';
import { autumn, AUTUMN_PROVIDER, AutumnBillingCustomer } from '@gitroom/nestjs-libraries/ours/plans/autumn/client';
import { AutumnNotices } from '@gitroom/nestjs-libraries/ours/plans/autumn/notices';
import type { BillingReviewNote } from '@gitroom/nestjs-libraries/ours/plans/plan.payment';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';

dayjs.extend(utc);
dayjs.extend(timezone);

const MINUTE = 60_000;
// Autumn's clock and ours can differ a little
const CLOCKS = 5 * MINUTE;

type Invoice = AutumnBillingCustomer['invoices'][number];
export const packOf = (invoice: Invoice) => invoice.plan_ids.map(findPack).find(Boolean);
export const isTopUp = (invoice: Invoice) => !!packOf(invoice);

export const SWITCHED = 'You’ve switched to another business. Refresh this page and try again.';
const lastLook = (buyingAt: Date) => new Date(+buyingAt + LOOK_FOR_PAYMENT_MS);

const monthStart = (now: Date) => dayjs(now).tz(captionTimezone()).startOf('month').toDate();

@Injectable()
export class CreditTopUps {
  private _logger = new Logger(CreditTopUps.name);

  constructor(
    private _creditRepository: CreditRepository,
    private _creditService: CreditService,
    private _billing: AutumnRepository,
    private _plans: PlanService,
    private _notices: AutumnNotices
  ) {}

  // What Plan and usage shows about credits.
  async overview(orgId: string, canManage: boolean) {
    const confirming = canManage && (await this.confirming(orgId));
    const [balance, spending] = await Promise.all([this._creditService.balance(orgId), canManage ? this.spending(orgId) : null]);
    return {
      organizationId: orgId,
      ...balance,
      canManage,
      // false: none can be bought just now. Whether this business may buy them
      // depends on its plan (AutumnSubscription.buyCredits).
      salesOpen: creditSalesOpen(),
      packs: CREDIT_PACKS,
      uses: creditUses(),
      // admins only: what they cost this month, and the most they can
      spending: spending && { ...spending, highestCap: HIGHEST_CAP_MINOR },
      // an admin went to pay and the payment hasn't been found yet, or never will be
      confirming,
    };
  }

  // Looks for a payment that may have just been made. Never holds up the
  // balance: the sweep looks too.
  private async confirming(orgId: string, now: Date = new Date()) {
    const waiting = async () => {
      const account = await this._creditRepository.account(orgId);
      return !!account?.checkAt && !!account.buyingAt && account.checkAt < lastLook(account.buyingAt) && now < lastLook(account.buyingAt);
    };
    if (!(await waiting())) return false;
    try {
      await this.record(orgId, (await autumn.billingCustomer(orgId)).invoices);
    } catch {
      this._logger.warn(`Credits: org=${orgId} could not be checked for a payment; it will be tried again.`);
    }
    return waiting();
  }

  async setCap(orgId: string, canManage: boolean, cap: number, shownFor: string) {
    if (!canManage) throw new HttpException('Only an admin of your team can change the limit.', 403);
    if (shownFor !== orgId) throw new HttpException(SWITCHED, 409);
    await this._creditRepository.setCap(orgId, cap);
    return this.overview(orgId, canManage);
  }

  // The most top-ups can cost this month, and what they have, in minor units.
  async spending(orgId: string, now: Date = new Date()) {
    const [account, spent] = await Promise.all([
      this._creditRepository.account(orgId),
      this._creditRepository.spentMinor(orgId, monthStart(now)),
    ]);
    return { cap: account?.monthlyCapMinor ?? MONTHLY_CAP_MINOR, spent };
  }

  // Refuses a top-up in plain words, before anything is charged.
  async assertCanBuy(orgId: string, pack: CreditPack, currency: string, now: Date = new Date()) {
    if ((await this._creditRepository.bought(orgId, now)) < 0) {
      throw new HttpException('A payment for credits you’ve used was refunded or disputed. Please get in touch before you buy more.', 409);
    }
    const { cap, spent } = await this.spending(orgId, now);
    if (spent + pack.minor > cap) {
      throw new HttpException(
        `That would go over your limit of ${priceOf(cap, currency)} a month for credits. You can change the limit on Plan and usage.`, 409
      );
    }
  }

  // An admin is about to pay. Looked for again until it's found.
  buying(orgId: string, now: Date = new Date()) {
    return this._creditRepository.startBuying(orgId, now, new Date(+now + 2 * MINUTE));
  }

  // Adds the credits of every top-up that has been paid for, once each, and
  // takes off what has been refunded since.
  async record(orgId: string, invoices: Invoice[]) {
    const paid = invoices.filter((i) => isTopUp(i) && i.status === 'paid');
    if (!paid.length) return;
    const known = new Map((await this._creditRepository.purchases(orgId, paid.map((i) => i.stripe_id))).map((p) => [p.invoiceId, p]));
    for (const invoice of paid) {
      const refundedMinor = Math.round((invoice.refunded_amount ?? 0) * 100);
      const before = known.get(invoice.stripe_id);
      if (before) {
        if (refundedMinor > before.refundedMinor) await this._creditRepository.setRefunded(orgId, invoice.stripe_id, refundedMinor);
        continue;
      }
      const { credits } = packOf(invoice)!;
      const minor = Math.round(invoice.total * 100);
      const paidAt = new Date(invoice.created_at);
      const currency = invoice.currency.toLowerCase();
      if (await this._creditRepository.addPurchase(orgId, { credits, minor, currency, invoiceId: invoice.stripe_id, refundedMinor, paidAt })) {
        await this.found(orgId, paidAt);
        await this._notices.creditsBought(orgId, { credits, minor, currency, paidAt });
      }
    }
  }

  // The payment they went to make, not an older one: nothing more to look for
  // but another page they left open, once, when it has closed.
  private async found(orgId: string, paidAt: Date) {
    const { buyingAt } = (await this._creditRepository.account(orgId)) ?? {};
    if (buyingAt && +buyingAt <= +paidAt + CLOCKS) await this._creditRepository.lookNext(orgId, buyingAt, lastLook(buyingAt));
  }

  // Part of the billing sweep (autumn/customers.ts): payments nobody came back
  // to the plan screen for, and what is left when a business has closed. Never
  // throws.
  async sweep() {
    try {
      for (const { organizationId: orgId, buyingAt, checkAt } of await this._creditRepository.dueChecks(new Date())) {
        const now = new Date();
        const age = buyingAt ? +now - +buyingAt : Infinity;
        // less often as time goes by, and one last time when the page has closed
        const more = age < LOOK_FOR_PAYMENT_MS;
        const next = more
          ? new Date(Math.min(+now + Math.max(2 * MINUTE, age / 4), +lastLook(buyingAt!)))
          : new Date(+now + 60 * MINUTE);
        if (!(await this._creditRepository.claimCheck(orgId, checkAt!, next))) continue;
        try {
          // an outage at the end puts the last look off, for up to a day
          if (age < 2 * LOOK_FOR_PAYMENT_MS) await this.record(orgId, (await autumn.billingCustomer(orgId)).invoices);
          if ((await this._billing.closure(orgId)) === 'closed') await this.closed(orgId, now);
          if (!more) await this._creditRepository.claimCheck(orgId, next, null);
        } catch {
          this._logger.warn(`Credits: org=${orgId} could not be checked; it will be tried again.`);
          // as the daily check: an outage doesn't hold up the sweep
          return;
        }
      }
    } catch {
      this._logger.warn('Credits: the check for payments stopped early; it carries on in a minute.');
    }
  }

  // Credits a closed business never used are refunded, by a person: one entry
  // for each payment, emailed once (ours/docs/credits.md, "Refunds").
  private async closed(orgId: string, now: Date) {
    // what a job still running took counts as unused: this is only asked once
    const settled = new Date(+now + LOOK_FOR_PAYMENT_MS);
    for (const { invoiceId, minor, currency } of await this._creditRepository.unused(orgId, settled)) {
      await this._plans.noteReview(AUTUMN_PROVIDER, {
        orgId, externalId: orgId, kind: 'credits-unused', reference: `unused_${invoiceId}`, reason: 'business-closed',
        invoiceId, amount: minor, currency, advice: 'credits-unused',
      });
    }
  }

  // Money for a top-up went back, or a bank is taking it back
  // (autumn/reversals.ts). True when that settles it: a refund of credits says
  // nothing about the plan. A dispute does, so it carries on from here.
  // 'retry': it couldn't be taken off yet. Never throws.
  async reversed({ orgId, invoiceId, kind, amount }: BillingReviewNote): Promise<boolean | 'retry'> {
    if (!invoiceId) return false;
    try {
      let [purchase] = await this._creditRepository.purchases(orgId, [invoiceId]);
      if (!purchase && (await this._creditRepository.account(orgId))?.buyingAt) {
        // refunded before we had seen it paid
        await this.record(orgId, (await autumn.billingCustomer(orgId)).invoices);
        [purchase] = await this._creditRepository.purchases(orgId, [invoiceId]);
      }
      if (!purchase) return false;
      if (kind === 'refund' || kind === 'partial-refund') {
        await this._creditRepository.setRefunded(orgId, invoiceId, amount ?? purchase.minor);
        this._logger.log(`Credits: ${kind} of ${invoiceId} for org=${orgId}`);
        return true;
      }
      if (kind === 'dispute') await this._creditRepository.setDisputed(orgId, invoiceId, amount ?? purchase.minor);
      if (kind === 'dispute-won') await this._creditRepository.setDisputed(orgId, invoiceId, 0);
    } catch (e) {
      this._logger.error(`Credits: ${kind} of ${invoiceId} for org=${orgId} could not be taken off: ${(e as Error)?.message}`);
      return 'retry';
    }
    return false;
  }
}
