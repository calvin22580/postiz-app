// OURS (2026-12-28): which of our adverts led to an account, a free trial or a
// payment, told to the place the advert ran (ours/docs/visitors.md). Only for
// someone who came from one of those adverts and said yes to it: everyone else
// has no click reference here, so there is nothing to record or send.
//
// Nothing here may throw: sign-up, the plan screen and Autumn's webhooks call it.
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { firstPaid, inTrialPeriod, isNewPlan, PlanMoment, withTrialEnd } from '@gitroom/nestjs-libraries/ours/plans/autumn/autumn.repository';
import { offerOf } from '@gitroom/nestjs-libraries/ours/plans/autumn/offers';
import { AdResultsRepository, NewResult } from './ad.results.repository';
import { adResultsOn } from './ad.results.config';
import { tellOpenAi, type AdResult } from './openai.ads';

const MINUTE = 60_000;
// A plan reads as paid up to an hour before Stripe takes the money, and only
// then can the card be refused (firstPaidLate). So a payment waits a while.
const PAYMENT_SETTLES = 3 * 60 * MINUTE;

@Injectable()
export class AdResultsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly _logger = new Logger('AdResults');
  private _timer?: NodeJS.Timeout;
  private _running?: Promise<void>;

  constructor(private _repository: AdResultsRepository) {}

  // Always, so what an earlier setting left is still removed after 30 days.
  onApplicationBootstrap() {
    this._timer = setInterval(() => void this.sweep(), MINUTE);
    this._timer.unref();
  }

  onModuleDestroy() {
    if (this._timer) clearInterval(this._timer);
  }

  async signedUp(orgId: string, clickId?: string) {
    if (!clickId || !adResultsOn()) return;
    try {
      await this._repository.remember(orgId, clickId);
    } catch {
      this._logger.warn('Ad results: a click reference could not be saved.');
      return;
    }
    await this.record(orgId, { type: 'registration_completed', happenedAt: new Date() });
  }

  async cardPageOpened(orgId: string) {
    await this.record(orgId, { type: 'checkout_started', happenedAt: new Date() });
  }

  // Called with the plan as it was and as Autumn now has it, like notices.ts.
  async planChanged(
    orgId: string, before: PlanMoment, read: PlanMoment & { currency?: string | null }, readAt = new Date()
  ) {
    if (!adResultsOn()) return;
    const plan = withTrialEnd(read, { ...before, planStartedAt: before.startedAt }, readAt);
    const planId = plan.planId ?? null;
    const fresh = isNewPlan(before, plan);
    if (fresh && plan.status !== 'past_due' && inTrialPeriod(plan)) {
      await this.record(orgId, { type: 'trial_started', happenedAt: plan.startedAt ?? readAt, planId });
    }
    // as in notices.ts: a plan they have asked their money back for
    if ((fresh || !before.refundAskedAt) && firstPaid(plan, readAt, before)) {
      await this.record(orgId, {
        type: 'subscription_created', happenedAt: readAt, planId,
        amount: offerOf(planId).minor, currency: plan.currency || 'gbp', sendAt: new Date(+readAt + PAYMENT_SETTLES),
        planSince: plan.startedAt,
      });
    }
  }

  // The owner changed their mind: nothing more is sent, and our copy goes,
  // for every business they own.
  // This one may throw: the app tries again the next time they open it.
  async forget(orgIds: string[]) {
    for (const orgId of orgIds) await this._repository.forget(orgId);
  }

  private async record(orgId: string, result: NewResult) {
    if (!adResultsOn()) return;
    try {
      await this._repository.record(orgId, result);
    } catch {
      this._logger.warn(`Ad results: ${result.type} could not be saved.`);
    }
  }

  // Never throws. One sweep at a time in this process.
  sweep(): Promise<void> {
    if (!this._running) {
      this._running = this.run().finally(() => (this._running = undefined));
    }
    return this._running;
  }

  private async run() {
    try {
      await this._repository.forgetOld();
      if (!adResultsOn()) return;
      for (const row of await this._repository.due()) {
        const { id, organizationId: orgId, attempts } = row;
        const lease = await this._repository.claim(id);
        if (!lease) continue;
        // The first payment failed after all: it is recorded again once paid.
        const stands = row.type !== 'subscription_created' || (await this._repository.paying(orgId, row.happenedAt));
        // read last, so a no given up to here is kept to
        const clickId = stands && (await this._repository.clickId(orgId));
        if (!clickId) {
          await this._repository.drop(orgId, id);
          continue;
        }
        if (await tellOpenAi({ ...row, type: row.type as AdResult['type'], clickId })) await this._repository.sent(orgId, id);
        else await this._repository.retry(orgId, id, lease, attempts + 1);
      }
    } catch {
      this._logger.warn('Ad results: the sweep stopped early; it runs again in a minute.');
    }
  }
}
