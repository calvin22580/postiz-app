// OURS: plans and monthly usage (Milestone 7). Our own features ask this
// service for one unit of an allowance before doing the work, and give it
// back when the work didn't happen. Upstream's billing (Stripe, pricing.ts,
// PermissionsService) is separate and stays off while STRIPE_PUBLISHABLE_KEY
// is unset.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  AI_METRICS,
  billingMode,
  trialOnlyMode,
  findPlan,
  METRICS,
  MeteredKey,
  PAID_PLANS,
  PlanDefinition,
  pricingDisplay,
  shownMetrics,
  TRIAL_PLAN_KEY,
  trialDays,
} from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { BillingUpdate, paymentProviderFor } from '@gitroom/nestjs-libraries/ours/plans/plan.payment';

dayjs.extend(utc);
dayjs.extend(timezone);

// HTTP status for "your plan doesn't allow this". Not 402: upstream's screens
// answer 402 by sending the owner to upstream's own billing page.
export const PLAN_LIMIT_STATUS = 403;

export const TRIAL_ONLY_CHECKOUT_MESSAGE = 'Upgrading or changing plan isn’t available right now.';

// "ended": a paid plan was cancelled or stopped being paid for
export type PlanStatus = 'trial' | 'trial-ended' | 'ended' | 'active';


// what claim() took, so the same unit can be given back
export interface UsageTicket {
  metric: MeteredKey;
  period: string;
}

// The allowance month runs from the day the paid plan started, a month at a
// time, so it resets on the customer's billing date, as upstream does for its
// own monthly limits (SubscriptionService.currentPeriodStart). Months are
// counted from the start each time, in UTC as Stripe does: a plan started on
// the 31st resets on the last day of a shorter month and on the 31st again
// after it. The key is the period's first day, so each period has its own
// counters.
export const usagePeriod = (startedAt: Date, now: Date = new Date(), tz = captionTimezone()) => {
  const anchor = dayjs.utc(startedAt);
  const at = (months: number) => anchor.add(months, 'month');
  let months = Math.max(0, dayjs.utc(now).diff(anchor, 'month') || 0);
  // diff can be one out around the end of a month
  if (months > 0 && at(months).isAfter(now)) months--;
  if (!at(months + 1).isAfter(now)) months++;
  const start = at(months);
  const end = at(months + 1);
  return {
    key: start.tz(tz).format('YYYY-MM-DD'),
    start: start.toDate(),
    end: end.toDate(),
    startDate: start.tz(tz).format('YYYY-MM-DD'),
    resetsOn: end.tz(tz).format('YYYY-MM-DD'),
  };
};

// The trial's allowance covers the whole trial and never resets; paid plans
// reset each month on their billing date.
export const allowancePeriod = (
  row: { plan: string; startedAt: Date; trialEndsAt: Date | null },
  now: Date = new Date()
) => {
  if (row.plan === TRIAL_PLAN_KEY) {
    return {
      key: TRIAL_PLAN_KEY,
      start: row.startedAt,
      end: row.trialEndsAt || now,
      startDate: dayjs(row.startedAt).tz(captionTimezone()).format('YYYY-MM-DD'),
      resetsOn: null as string | null,
      spendFrom: row.startedAt,
    };
  }
  const month = usagePeriod(row.startedAt, now);
  // AI spent during the trial doesn't count against the first paid month
  const spendFrom = row.startedAt > month.start ? row.startedAt : month.start;
  return { ...month, spendFrom };
};

// Moving between paid plans on the same subscription keeps the billing date
// (Stripe keeps it when the price changes), so the allowance month carries on
// from the same day. A first paid plan, or a new subscription, starts afresh.
export const keepsBillingDate = (
  row: { plan: string; paymentProvider?: string; externalId?: string | null } | null,
  providerName: string,
  externalId?: string | null
) =>
  !!row &&
  row.plan !== TRIAL_PLAN_KEY &&
  row.paymentProvider === providerName &&
  (row.externalId || null) === (externalId || null);

// A calendar date for a message, in the configured locale (DD/MM/YYYY for
// en-GB).
export const formatDay = (date: Date, tz = captionTimezone()) =>
  new Intl.DateTimeFormat(pricingDisplay().locale, {
    timeZone: tz,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);

export const planStatus = (
  row: { plan: string; trialEndsAt: Date | null; paymentProvider?: string },
  now: Date = new Date()
): PlanStatus => {
  if (row.plan !== TRIAL_PLAN_KEY) {
    return 'active';
  }
  if (!row.trialEndsAt || row.trialEndsAt.getTime() > now.getTime()) {
    return 'trial';
  }
  // a row that has had a paid plan is back on "trial" only because it ended
  return row.paymentProvider && row.paymentProvider !== 'none' ? 'ended' : 'trial-ended';
};

// The next plan up that allows more of something, for the "move to …" hint.
export const biggerPlan = (current: PlanDefinition, key: MeteredKey | 'channels' | 'trackedSearches') =>
  PAID_PLANS.find((p) => p.limits[key] > current.limits[key]);

const metricLabel = (key: MeteredKey) => METRICS.find((m) => m.key === key)!.label;

// "all 5 weeks of posts written", or "the 1 email to your list"
const usedAll = (limit: number, key: MeteredKey) =>
  limit === 1 ? `the 1 ${metricLabel(key).replace(/(\w+)s\b/, '$1')}` : `all ${limit} ${metricLabel(key)}`;

// "your Starter plan", or "your free trial"
const planPhrase = (plan: PlanDefinition) =>
  plan.key === TRIAL_PLAN_KEY ? 'your free trial' : `your ${plan.name} plan`;

export const limitMessage = (
  plan: PlanDefinition,
  key: MeteredKey,
  resetsOn: Date,
  trialOnly = trialOnlyMode()
) => {
  if (plan.key === TRIAL_PLAN_KEY) {
    return trialOnly
      ? `You’ve used ${usedAll(plan.limits[key], key)} included in your free trial.`
      : `You’ve used ${usedAll(plan.limits[key], key)} included in your free trial. Choose a plan on Plan and usage to keep going.`;
  }
  const next = trialOnly ? undefined : biggerPlan(plan, key);
  return [
    `You’ve used ${usedAll(plan.limits[key], key)} included in ${planPhrase(plan)} this month.`,
    `It resets on ${formatDay(resetsOn)}.`,
    next ? `${next.name} includes ${next.limits[key]} a month: see Plan and usage.` : '',
  ]
    .filter(Boolean)
    .join(' ');
};

export const fairUseMessage = (
  plan: PlanDefinition,
  resetsOn: Date,
  trialOnly = trialOnlyMode()
) =>
  plan.key === TRIAL_PLAN_KEY
    ? trialOnly
      ? 'You’ve reached the fair-use limit for AI writing in your free trial.'
      : 'You’ve reached the fair-use limit for AI writing in your free trial. Choose a plan on Plan and usage to keep going.'
    : trialOnly
      ? `You’ve reached this month’s fair-use limit for AI writing. It resets on ${formatDay(resetsOn)}.`
      : `You’ve reached this month’s fair-use limit for AI writing. It resets on ${formatDay(resetsOn)}. If you need more before then, please get in touch.`;

export const channelLimitMessage = (
  plan: PlanDefinition,
  used: number,
  trialOnly = trialOnlyMode()
) => {
  const next = trialOnly ? undefined : biggerPlan(plan, 'channels');
  const ask = next
    ? `Remove one to connect another, or move to ${next.name} (${next.limits.channels} channels) on Plan and usage.`
    : 'Remove one to connect another.';
  const intro = planPhrase(plan);
  return `${intro[0].toUpperCase()}${intro.slice(1)} includes ${plan.limits.channels} connected channels, and you’re using ${used}. ${ask}`;
};

// Too many pages picked at once, though the plan still has room for some
export const pagesLimitMessage = (
  plan: PlanDefinition,
  used: number,
  trialOnly = trialOnlyMode()
) => {
  const left = Math.max(0, plan.limits.channels - used);
  const next = trialOnly ? undefined : biggerPlan(plan, 'channels');
  const ask = next
    ? `Pick ${left === 1 ? 'one page' : `up to ${left} pages`}, or move to ${next.name} (${next.limits.channels} channels) on Plan and usage.`
    : `Pick ${left === 1 ? 'one page' : `up to ${left} pages`}.`;
  const intro = planPhrase(plan);
  return `${intro[0].toUpperCase()}${intro.slice(1)} includes ${plan.limits.channels} connected channels, and you’re using ${used}. ${ask}`;
};

export const trackedSearchLimitMessage = (
  plan: PlanDefinition,
  trialOnly = trialOnlyMode()
) => {
  const next = trialOnly ? undefined : biggerPlan(plan, 'trackedSearches');
  const ask = next
    ? `Remove one to add another, or move to ${next.name} (${next.limits.trackedSearches} searches) on Plan and usage.`
    : 'Remove one to add another.';
  const intro = planPhrase(plan);
  return `${intro[0].toUpperCase()}${intro.slice(1)} watches up to ${plan.limits.trackedSearches} searches. ${ask}`;
};

@Injectable()
export class PlanService {
  private _logger = new Logger(PlanService.name);

  constructor(
    private _planRepository: PlanRepository,
    private _integrationService: IntegrationService
  ) {}

  // The organisation's plan. The first time we see an organisation, its free
  // trial starts.
  async current(orgId: string, now: Date = new Date()) {
    const row =
      (await this._planRepository.getPlan(orgId)) ||
      (await this._planRepository.startTrial(
        orgId,
        dayjs(now).add(trialDays(), 'day').toDate()
      ));
    let plan = findPlan(row.plan);
    if (!plan) {
      // a plan key was renamed in plans.config.ts: never lock the owner out
      this._logger.warn(`Unknown plan "${row.plan}" for org=${orgId}, using ${PAID_PLANS[0].key}`);
      plan = PAID_PLANS[0];
    }
    return { row, plan, status: planStatus(row, now) };
  }

  // Takes one unit of a monthly allowance, or explains in plain words why
  // not. Call it right before the work; give the ticket back if the work
  // didn't happen.
  async claim(orgId: string, metric: MeteredKey, now: Date = new Date()): Promise<UsageTicket> {
    const { row, plan, status } = await this.current(orgId, now);
    this.assertUsable(row, status);
    const period = allowancePeriod(row, now);
    if (AI_METRICS.includes(metric)) {
      const spent = await this._planRepository.aiSpendUsd(orgId, period.spendFrom, now);
      if (spent >= plan.limits.aiSpendUsd) {
        this._logger.warn(`Fair-use AI limit reached for org=${orgId}: ${spent} USD`);
        throw new HttpException(fairUseMessage(plan, period.end), PLAN_LIMIT_STATUS);
      }
    }
    if (!(await this._planRepository.claim(orgId, period.key, metric, plan.limits[metric]))) {
      throw new HttpException(limitMessage(plan, metric, period.end), PLAN_LIMIT_STATUS);
    }
    return { metric, period: period.key };
  }

  // How much of a monthly allowance is used, for a screen that shows it
  // beside the work (the Email screen's "1 of 2 emails this month").
  async allowance(orgId: string, metric: MeteredKey, now: Date = new Date()) {
    const { row, plan } = await this.current(orgId, now);
    const period = allowancePeriod(row, now);
    const used = await this._planRepository.getUsage(orgId, period.key);
    return { used: used[metric] || 0, limit: plan.limits[metric], resetsOn: period.resetsOn };
  }

  // Never throws: the caller is usually already handling a failure.
  async giveBack(orgId: string, ticket: UsageTicket | null | undefined) {
    if (!ticket) {
      return;
    }
    try {
      await this._planRepository.giveBack(orgId, ticket.period, ticket.metric);
    } catch (e) {
      this._logger.error(
        `Could not give back ${ticket.metric} for org=${orgId}: ${(e as Error).message}`
      );
    }
  }

  // Connecting another channel: checked when the owner starts connecting one.
  // Reconnecting a channel the organisation already has doesn't add one.
  // refreshId is its internal id (the app) or its id (the public API).
  // newChannels: how many channels this request adds (a page picker can add
  // several pages of one login at once, see ChannelLimitGuard)
  async assertCanAddChannel(orgId: string, refreshId?: string, newChannels = 1) {
    if (
      refreshId &&
      ((await this._integrationService.getIntegrationByInternalId(orgId, refreshId)) ||
        (await this._integrationService.getIntegrationById(orgId, refreshId)))
    ) {
      return;
    }
    const { row, plan, status } = await this.current(orgId);
    // planLimit: 'channels' tells the app's connect buttons to show the
    // message instead of following a connection link (ours/plans/channel.limit.ts)
    const stop = (message: string) =>
      new HttpException({ statusCode: PLAN_LIMIT_STATUS, message, planLimit: 'channels' }, PLAN_LIMIT_STATUS);
    try {
      this.assertUsable(row, status);
    } catch (e) {
      throw stop((e as HttpException).message);
    }
    const used = await this.channelsUsed(orgId);
    if (used + newChannels > plan.limits.channels) {
      throw stop(
        newChannels > 1 && used < plan.limits.channels
          ? pagesLimitMessage(plan, used)
          : channelLimitMessage(plan, used)
      );
    }
  }

  // The plan or trial is still running (the assistant connector checks this
  // before saving posts). Nothing is counted.
  async assertActive(orgId: string, now: Date = new Date()) {
    const { row, status } = await this.current(orgId, now);
    this.assertUsable(row, status);
  }

  // How many searches the plan watches ("How people find you", D1). Only
  // reads, so a lapsed plan still sees its list.
  async trackedSearchLimit(orgId: string) {
    const { plan } = await this.current(orgId);
    return { limit: plan.limits.trackedSearches, plan: plan.name, message: trackedSearchLimitMessage(plan) };
  }

  // Before watching more searches: the plan must be usable.
  async assertCanTrackSearches(orgId: string) {
    const { row, plan, status } = await this.current(orgId);
    this.assertUsable(row, status);
    return { limit: plan.limits.trackedSearches, plan: plan.name, message: trackedSearchLimitMessage(plan) };
  }

  // Before a paid search-data call: the plan must be usable and this month's
  // fair-use spend (AI and data calls together) not reached.
  async assertCanSpendOnSearchData(orgId: string, now: Date = new Date()) {
    const { row, plan, status } = await this.current(orgId, now);
    this.assertUsable(row, status);
    const period = allowancePeriod(row, now);
    const spent = await this._planRepository.aiSpendUsd(orgId, period.spendFrom, now);
    if (spent >= plan.limits.aiSpendUsd) {
      this._logger.warn(`Fair-use limit reached for search data, org=${orgId}: ${spent} USD`);
      throw new HttpException(fairUseMessage(plan, period.end), PLAN_LIMIT_STATUS);
    }
  }

  async overview(orgId: string, canManage: boolean) {
    const now = new Date();
    const { row, plan, status } = await this.current(orgId, now);
    const period = allowancePeriod(row, now);
    const [used, channels, spent] = await Promise.all([
      this._planRepository.getUsage(orgId, period.key),
      this.channelsUsed(orgId),
      this._planRepository.aiSpendUsd(orgId, period.spendFrom, now),
    ]);
    const mode = billingMode();
    const provider = paymentProviderFor(mode);
    const trialOnly = trialOnlyMode();
    const metrics = shownMetrics();
    let summary = plan.summary;
    if (status === 'ended') {
      summary = trialOnly
        ? 'Your plan has ended.'
        : 'Your plan has ended. Choose one below to keep going.';
    } else if (trialOnly && plan.key === TRIAL_PLAN_KEY) {
      summary = status === 'trial-ended'
        ? 'You can still review your saved posts.'
        : 'Your drafts use the details in your business profile. The number of drafts can vary.';
    }
    return {
      plan: {
        key: plan.key,
        name: status === 'ended' ? 'No plan' : plan.name,
        summary,
        monthlyPence: plan.monthlyPence,
        status,
        trialEndsAt: row.trialEndsAt ? dayjs(row.trialEndsAt).tz(captionTimezone()).format('YYYY-MM-DD') : null,
      },
      period: { start: period.startDate, resetsOn: period.resetsOn },
      usage: metrics.map((m) => ({
        key: m.key,
        title: m.title,
        used: used[m.key] || 0,
        limit: plan.limits[m.key],
      })),
      channels: { used: channels, limit: plan.limits.channels },
      fairUseReached: spent >= plan.limits.aiSpendUsd,
      plans: (trialOnly ? [] : PAID_PLANS).map((p) => ({
        key: p.key,
        name: p.name,
        summary: p.summary,
        monthlyPence: p.monthlyPence,
        limits: {
          ...Object.fromEntries(metrics.map((m) => [m.key, p.limits[m.key]])),
          channels: p.limits.channels,
        },
      })),
      metrics: metrics.map((m) => ({ key: m.key, title: m.title })),
      pricing: pricingDisplay(),
      billing: {
        mode,
        trialOnly,
        // only admins change the plan, and only where the app can do it
        canChange: !trialOnly && mode !== 'off' && canManage,
        // card details, invoices and cancelling, on the provider's own page
        canManage:
          canManage && !!provider?.manageUrl && row.paymentProvider === provider.name && !!row.externalId,
        // the provider's test mode: no real money moves, and the screen says so
        testPayments: !trialOnly && !!provider?.isTest?.(),
      },
    };
  }

  async changePlan(orgId: string, key: string, canManage: boolean, email?: string) {
    if (trialOnlyMode()) {
      throw new HttpException(TRIAL_ONLY_CHECKOUT_MESSAGE, PLAN_LIMIT_STATUS);
    }
    const plan = PAID_PLANS.find((p) => p.key === key);
    if (!plan) {
      throw new HttpException('That plan doesn’t exist.', 400);
    }
    if (!canManage) {
      throw new HttpException('Only an admin of your team can change the plan.', PLAN_LIMIT_STATUS);
    }
    const provider = paymentProviderFor(billingMode());
    if (!provider) {
      throw new HttpException(
        'Changing plan isn’t available in the app yet. Please get in touch and we’ll do it for you.',
        400
      );
    }
    const { row } = await this.current(orgId);
    const result = await provider.changePlan(orgId, plan, row, email);
    if (result.status === 'changed') {
      await this._planRepository.setPlan(
        orgId,
        plan.key,
        provider.name,
        undefined,
        keepsBillingDate(row, provider.name, row.externalId) ? undefined : new Date()
      );
    }
    return { ...(await this.overview(orgId, canManage)), ...(result.status === 'redirect' ? { redirect: result.url } : {}) };
  }

  // A page where an admin manages card details, invoices and cancelling.
  async manageBilling(orgId: string, canManage: boolean) {
    if (!canManage) {
      throw new HttpException('Only an admin of your team can manage billing.', PLAN_LIMIT_STATUS);
    }
    const provider = paymentProviderFor(billingMode());
    const { row } = await this.current(orgId);
    const url = provider?.manageUrl ? await provider.manageUrl(orgId, row) : null;
    if (!url) {
      throw new HttpException('There’s no billing to manage yet.', 400);
    }
    return { url };
  }

  // A payment provider's webhook (Stripe's for now). Never throws: a payment
  // webhook that throws can leave billing half-applied. Returns whether it
  // was handled; retry asks the provider to send it again later.
  async paymentWebhook(
    providerName: string,
    rawBody: Buffer | undefined,
    signature: string | undefined
  ): Promise<{ ok: boolean; retry: boolean }> {
    const provider = paymentProviderFor(billingMode());
    if (!provider?.readWebhook || provider.name !== providerName) {
      this._logger.warn(`A ${providerName} webhook arrived, but ${providerName} billing isn't switched on`);
      return { ok: false, retry: false };
    }
    try {
      const update = await provider.readWebhook(rawBody, signature);
      if (!update) {
        return { ok: false, retry: false };
      }
      await this.applyBillingUpdate(provider.name, update);
      return { ok: true, retry: false };
    } catch (e) {
      this._logger.error(`${providerName} webhook failed: ${(e as Error).message}`);
      return { ok: false, retry: true };
    }
  }

  // Brings our plan row in line with what the payment provider says. Only
  // called from paymentWebhook, which catches a failure and asks for a retry.
  async applyBillingUpdate(providerName: string, update: BillingUpdate) {
    if (update.state === 'ignore') {
      return;
    }
    const { orgId, externalId } = update;
    if (update.state === 'ended') {
      if (await this._planRepository.endPlan(orgId, externalId, update.endedAt)) {
        this._logger.log(`org=${orgId} plan ended (${providerName} ${externalId})`);
      }
      return;
    }
    const plan = PAID_PLANS.find((p) => p.key === update.planKey);
    if (!plan) {
      // paid for but not ours to map: needs a person, so it's an error
      this._logger.error(`org=${orgId}: ${providerName} ${externalId} has a plan we don't know (${update.planKey})`);
      return;
    }
    const row = await this._planRepository.getPlan(orgId);
    if (row?.paymentProvider === providerName && row.externalId === externalId && row.plan === plan.key) {
      // nothing changed (a renewal, or the same event twice): keep
      // startedAt, which the fair-use month counts from
      return;
    }
    if (row?.paymentProvider === providerName && row.externalId && row.externalId !== externalId) {
      // two paid subscriptions for one organisation: someone may be paying
      // twice, so a person needs to look
      this._logger.error(`org=${orgId} had ${providerName} ${row.externalId}, now ${externalId}: check for a double payment`);
    }
    await this._planRepository.setPlan(
      orgId,
      plan.key,
      providerName,
      externalId,
      keepsBillingDate(row, providerName, externalId) ? undefined : update.billingAnchor || new Date()
    );
    this._logger.log(`org=${orgId} is on ${plan.key} (${providerName} ${externalId})`);
  }

  private assertUsable(row: { trialEndsAt: Date | null }, status: PlanStatus) {
    const trialOnly = trialOnlyMode();
    if (status === 'ended') {
      throw new HttpException(
        trialOnly
          ? `Your plan ended on ${formatDay(row.trialEndsAt!)}. New paid plans aren’t available right now, so new work is paused.`
          : `Your plan ended on ${formatDay(row.trialEndsAt!)}. Choose a plan on Plan and usage to keep going.`,
        PLAN_LIMIT_STATUS
      );
    }
    if (status === 'trial-ended') {
      throw new HttpException(
        trialOnly
          ? `Your free trial ended on ${formatDay(row.trialEndsAt!)}. Paid plans aren’t available yet, so new work is paused.`
          : `Your free trial ended on ${formatDay(row.trialEndsAt!)}. Choose a plan on Plan and usage to keep going.`,
        PLAN_LIMIT_STATUS
      );
    }
  }

  private async channelsUsed(orgId: string) {
    // disabled channels count too: one can be enabled again without
    // connecting anything
    return (await this._integrationService.getIntegrationsList(orgId)).length;
  }
}
