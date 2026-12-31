// OURS (2026-12-17): isolate scheduler sandbox checks from payment activation.
import { sandboxKey, selected } from './autumn/scheduler.api';
import { standardCounter, type SchedulerHold } from './autumn/scheduler';
// OURS (2026-12-16): Use one checkout, trial and allowance path for isolated monthly tests.
// OURS: plans and monthly usage (Milestone 7). Our own features ask this
// service for one unit of an allowance before doing the work, and give it
// back when the work didn't happen. Upstream's billing (Stripe, pricing.ts,
// PermissionsService) is separate and stays off while STRIPE_PUBLISHABLE_KEY
// is unset.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { BillingResult, PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  AI_METRICS,
  autumnMode,
  autumnSandboxMode,
  BillingChoice,
  billingCurrencies,
  billingMode,
  chooseBillingCurrency,
  checkoutPlans,
  KNOWN_PAID_PLANS,
  schedulerMode,
  schedulerTestMode,
  standardMode,
  TRIAL_PLAN,
  trialOnlyMode,
  findPlan,
  keepsBillingDate,
  METRICS,
  MeteredKey,
  PAID_PLANS,
  PlanDefinition,
  planRecognised,
  PRICE_CHANGED,
  pricingDisplay,
  shownMetrics,
  TRIAL_PLAN_KEY,
  trialDays,
} from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { needsStandardPeriod, paidNow, paymentNeeded, standardAccess, type StandardReservation, type StandardRow } from './standard.period';
import { SCHEDULER_CURRENCY, SCHEDULER_STANDARD, schedulerPlan, schedulerTrial } from './scheduler.plans';
import {
  BillingReversal, BillingReviewNote, BillingUpdate, CheckoutOutcome, CurrentBilling, paymentProviderFor, PlanPaymentProvider,
  StopRenewal,
} from '@gitroom/nestjs-libraries/ours/plans/plan.payment';
import { autumnSandbox, type AutumnHold, type AutumnSnapshot } from './autumn';
// OURS (2026-12-21): the local copy of each workspace's Autumn plan (step 7)
import { AutumnRepository } from './autumn/autumn.repository';
import { biggerPlansOnSale, offersOnSale } from './autumn/offers';
import { type AutumnAccess, autumnPlan, autumnStopped, paymentFailed } from './autumn/access';
import { features, hasFeature } from './autumn/validation';

dayjs.extend(utc);
dayjs.extend(timezone);

// How many times one webhook delivery reads the payment provider before
// asking it to send the event again, while other decisions for the
// organisation keep being saved as it reads
export const WEBHOOK_READS = 3;

// OURS (2026-12-18): how long a payment webhook waits for the operator's
// billing review email to be queued before it carries on without it.
const REVIEW_EMAIL_TIMEOUT = 10_000;
// OURS (2026-12-21): fixed wording for BillingReviewNote.advice
const REVIEW_ADVICE: Record<NonNullable<BillingReviewNote['advice']>, string> = {
  'end-access-today': 'The bank marked this dispute as fraud. End this workspace’s access today ' +
    '(ours/docs/autumn-billing.md, “Ending access by hand”).',
  'head-off-dispute': 'This is an inquiry, not yet a dispute. Replying to the customer’s bank with evidence, ' +
    'or refunding the payment in full, can stop it becoming one.',
  'refund-in-full': 'This customer cancelled within 14 days of their first payment, or of paying for a year. Refund the amount below in Stripe, ' +
    'even if it is only part of that invoice (with no amount below, see the guide; an email like this comes for each payment to refund: a move to a bigger plan is one of its own, and so is the month before a change to paying by the year), and end their plan there, today if you can and always within 14 days (ours/docs/autumn-billing.md, “A full refund in the first 14 days”).',
  'refund-late': 'This customer cancelled for a full refund a week ago, and we have no record of it being sent. The law gives us 14 days ' +
    'from when they asked, so do it today: refund the amount below in Stripe, with anything else they were emailed about, and end their plan there (ours/docs/autumn-billing.md, ' +
    '“A full refund in the first 14 days”).',
  'cancelled-unpaid': 'This customer cancelled a plan whose payment hadn’t gone through, so they owe nothing. First check the entry is still open: if it is closed, the payment went through and there is nothing to do. In Stripe, check the invoice below is void ' +
    '(void it if it is still open), then end their plan there today if you can: Immediately, No refund. Until then they can’t choose a plan again. ' +
    'If the invoice says paid, refund it in full first (ours/docs/autumn-billing.md, “Cancelling a payment that didn’t go through”).',
  'two-plans': 'This customer has two plans, and both carry on until a person ends one. Until then they could pay twice, and ' +
    'Plan and usage can’t show their plan. Follow the steps in ours/docs/autumn-billing.md, “Two plans on one customer”, before you ' +
    'end or refund anything.',
  'closed-account': 'This customer deleted their account, and a plan was paid for afterwards. It renews until a person ends it, ' +
    'and they can’t sign in to cancel. Today: if a move to another plan is booked, take it back in Autumn’s dashboard first. Then, in Stripe, end the plan (Immediately, No refund), ' +
    'then refund in full what was paid after the account was deleted, or void an invoice that is still unpaid (ours/docs/autumn-billing.md, “A plan on a deleted account”).',
};

// OURS (2026-12-17): log identifiers only, never free-form provider metadata.
const logId = (id?: string) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,255}$/.test(id) ? id : 'unknown';

// HTTP status for "your plan doesn't allow this". Not 402: upstream's screens
// answer 402 by sending the owner to upstream's own billing page.
export const PLAN_LIMIT_STATUS = 403;

export const TRIAL_ONLY_CHECKOUT_MESSAGE = 'Upgrading or changing plan isn’t available right now.';

// OURS (2026-12-19): Standard can't be priced now. The same words as a
// payment page Stripe couldn't open (plan.stripe.ts CHECKOUT_FAILED).
const CHECKOUT_UNAVAILABLE = 'We couldn’t open the payment page. Please try again, or get in touch and we’ll sort it out.';

// "ended": a paid plan was cancelled or stopped being paid for
export type PlanStatus = 'trial' | 'trial-ended' | 'ended' | 'active';

type CurrentPlan = {
  row: NonNullable<Awaited<ReturnType<PlanRepository['getPlan']>>> & { autumn?: AutumnSnapshot; billedBy?: AutumnAccess };
  plan: PlanDefinition;
  status: PlanStatus;
  verifiedPilot?: boolean;
};

// No local period for a provider hold. Symbols stay out of JSON and the
// ticket never leaves the worker. Only a local period may go on a week.
const reservation = Symbol('Autumn reservation');
export interface UsageTicket {
  metric: MeteredKey;
  period: string | null;
  // OURS (2026-12-17): local only, never include the subscription in receipts.
  standardReservation?: StandardReservation;
  schedulerHold?: SchedulerHold;
  // OURS (2026-12-21): billed by Autumn, the work's save calls this in its
  // own transaction to record the usage for Autumn (the usage outbox)
  track?: (tx: Prisma.TransactionClient, postId?: string) => Promise<void>;
  [reservation]?: {
    orgId: string;
    hold: AutumnHold;
    sandbox: NonNullable<ReturnType<typeof autumnSandbox>>;
    attempt?: string;
  };
}

// A mixed configuration cannot fall through to live or old-catalogue
// checkout. Do not gate management or receipt delivery on this check.
function checkoutConfigured(orgId: string) {
  if (!selected(orgId)) return true;
  try {
    sandboxKey(orgId);
    return true;
  } catch {
    return false;
  }
}

const sandboxUnavailable = () => new HttpException('The test plan is unavailable. Please try again later.', 503);

// Never return or log provider errors, including configuration details.
async function autumnCall<T>(work: () => T | Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HttpException && error.getStatus() === PLAN_LIMIT_STATUS) {
      throw new HttpException('This test plan doesn’t allow that action. Check Plan and usage.', PLAN_LIMIT_STATUS);
    }
    throw sandboxUnavailable();
  }
}

function sandboxPlan(snapshot: AutumnSnapshot, now: Date): CurrentPlan {
  if (!snapshot?.limits || !snapshot.usage || !snapshot.credits) throw sandboxUnavailable();
  const { planKey, status, startedAt, trialEndsAt, limits } = snapshot;
  const plan = findPlan(planKey);
  if (
    !plan ||
    (planKey === TRIAL_PLAN_KEY ? !['trial', 'trial-ended', 'unstarted'].includes(status) : status !== 'active') ||
    (status === 'trial' && !trialEndsAt) ||
    (Object.keys(plan.limits) as (keyof typeof limits)[]).some((key) => !Number.isFinite(limits[key]) || limits[key] < 0)
  ) throw sandboxUnavailable();
  return {
    row: {
      plan: planKey, hostedScope: null, startedAt, trialEndsAt, paymentProvider: 'none', externalId: null, autumn: snapshot,
      standardPeriodRequired: null, standardPaidFrom: null, standardPaidThrough: null, standardNoGraceAt: null,
    },
    plan: { ...plan, limits },
    status: status === 'unstarted' || (status === 'trial' && !(trialEndsAt > now)) ? 'trial-ended' : status,
  };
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
  row: StandardRow & { startedAt: Date; trialEndsAt: Date | null; autumn?: AutumnSnapshot },
  now: Date = new Date()
) => {
  if (row.autumn) {
    const { periodStart, periodEnd, status } = row.autumn;
    const day = (at: Date) => dayjs(at).tz(captionTimezone()).format('YYYY-MM-DD');
    return {
      key: null, start: periodStart, end: periodEnd || row.trialEndsAt || now,
      startDate: day(periodStart), resetsOn: status === 'active' && periodEnd ? day(periodEnd) : null,
      spendFrom: periodStart,
    };
  }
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
  // OURS (2026-12-17): keep showing the last confirmed allowance in a
  // payment gap. A delayed payment belongs to the invoiced start date.
  if (needsStandardPeriod(row)) {
    const start = row.standardPaidFrom ?? row.startedAt;
    const end = row.standardPaidThrough ?? start;
    const day = (at: Date) => dayjs(at).tz(captionTimezone()).format('YYYY-MM-DD');
    return {
      key: standardCounter(start, row.externalId ?? ''),
      start, end, startDate: day(start), resetsOn: paidNow(row, now) ? day(end) : null, spendFrom: start,
    };
  }
  const month = usagePeriod(row.startedAt, now);
  // AI spent during the trial doesn't count against the first paid month
  const spendFrom = row.startedAt > month.start ? row.startedAt : month.start;
  // OURS (2026-12-17): a new test subscription can start on the same
  // day. Keep its counters and late ticket releases separate, even after
  // disabling the test catalogue. Display dates stay unchanged.
  const key = schedulerPlan(row.plan) && row.paymentProvider === 'stripe' && row.externalId
    ? month.key + ':' + createHash('sha256').update(row.externalId).digest('hex')
    : month.key;
  return { ...month, key, spendFrom };
};

// in plans.config.ts so the plan repository can use it too
export { keepsBillingDate };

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
  row: StandardRow & { trialEndsAt: Date | null },
  now: Date = new Date()
): PlanStatus => {
  // OURS (2026-12-18): a renewal payment on its way keeps access for a few
  // hours past the paid-through instant (standard.period.ts).
  if (needsStandardPeriod(row)) return standardAccess(row, now) ? 'active' : 'ended';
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
  // OURS (2026-12-24): with Autumn, what its plan screen lets them move to
  (autumnMode() ? (biggerPlansOnSale() && schedulerPlan(current.key) ? offersOnSale().map((offer) => offer.plan) : []) : offersFor(current)).find((p) => p.limits[key] > current.limits[key]);

// OURS (2026-12-17): distinguish the resolved scheduler trial from the
// ordinary trial without changing its persisted plan key or counters.
const schedulingTrial = schedulerTrial(TRIAL_PLAN);

// Do not convert an existing subscriber between the test and legacy families.
// Scheduler Stripe tests allow a fresh purchase only after a permanent end.
const offersFor = (plan: PlanDefinition, verifiedPilot = false) => {
  // OURS (2026-12-21): with Autumn, plans are only sold on its own screen
  if (autumnMode()) return [];
  if (plan === schedulingTrial && !schedulerMode()) return [];
  if (standardMode() && (plan !== schedulingTrial || !verifiedPilot)) return [];
  if (plan.key !== TRIAL_PLAN_KEY && !!schedulerPlan(plan.key) !== schedulerMode()) return [];
  if (schedulerPlan(plan.key) && billingMode() === 'stripe') return [];
  return checkoutPlans();
};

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

// OURS (2026-12-27): the limit on posts in a free trial with Autumn. paidFrom:
// when the paid plan starts, or null for a trial that has been cancelled.
export const trialPostsMessage = ({ limit, paidFrom }: { limit: number; paidFrom: Date | null }) =>
  `You’ve used all ${limit.toLocaleString(pricingDisplay().locale)} scheduled posts in your free trial.` +
  (paidFrom ? ` You can schedule more from ${formatDay(paidFrom)}, when your paid plan starts.` : '');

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

// OURS (2026-12-24): billedBy: with Autumn (autumn/access.ts), nobody can move in
// the free trial or once the plan is set to end, and one already booked waits for its day
export const channelLimitMessage = (
  plan: PlanDefinition,
  used: number,
  trialOnly = trialOnlyMode(),
  billedBy?: AutumnAccess
) => {
  const next = trialOnly || billedBy?.status === 'canceling' ? undefined : biggerPlan(plan, 'channels');
  const up = billedBy?.movingUp;
  const ask = up
    ? `Remove one to connect another, or wait until you move to ${up.name} (${up.channels} channels)${up.on ? ` on ${formatDay(up.on)}` : ''}.`
    : next && billedBy?.status === 'trialing'
    ? `Remove one to connect another. ${next.name} includes ${next.limits.channels}: you can move to it on Plan and usage once your free trial ends.`
    : next
    ? `Remove one to connect another, or move to ${next.name} (${next.limits.channels} channels) on Plan and usage.`
    : 'Remove one to connect another.';
  const intro = planPhrase(plan);
  return `${intro[0].toUpperCase()}${intro.slice(1)} includes ${plan.limits.channels} connected channels, and you’re using ${used}. ${ask}`;
};

// OURS (2026-12-24): room on the plan they have, but not on the smaller one
// they have asked to move to (autumn/access.ts). pages: too many picked at once,
// though the smaller one has room for some
const movingMessage = ({ name, channels, on }: NonNullable<AutumnAccess['movingTo']>, used: number, pages: boolean) =>
  `You’re moving to ${name}${on ? ` on ${formatDay(on)}` : ''}, which includes ${channels} connected channels, and you’re using ${used}. ` +
  `${!pages ? 'Remove one to connect another' : channels - used === 1 ? 'Pick one page' : `Pick up to ${channels - used} pages`}, or keep your current plan on Plan and usage.`;

// Too many pages picked at once, though the plan still has room for some
export const pagesLimitMessage = (
  plan: PlanDefinition,
  used: number,
  trialOnly = trialOnlyMode(),
  billedBy?: AutumnAccess
) => {
  const left = Math.max(0, plan.limits.channels - used);
  // a move that has to wait doesn't help now
  const next = trialOnly || billedBy?.movingUp || ['trialing', 'canceling'].includes(billedBy?.status ?? '') ? undefined : biggerPlan(plan, 'channels');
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
  private changingSandbox = false;
  private sandboxClaims = 0;
  private readonly attempts = new Map<string, UsageTicket>();

  constructor(
    private _planRepository: PlanRepository,
    private _integrationService: IntegrationService,
    // OURS (2026-12-18): tells the operator about a new billing review entry
    private _emailService?: EmailService,
    // OURS (2026-12-21): the local copy of Autumn's plans (OURS_BILLING_MODE=autumn)
    private _autumn?: AutumnRepository
  ) {}

  private async sandboxFor(orgId: string) {
    if (selected(orgId) || !orgId || orgId !== process.env.OURS_AUTUMN_ORG_ID || trialOnlyMode()) {
      throw new HttpException('This workspace cannot use the test plan.', PLAN_LIMIT_STATUS);
    }
    const sandbox = await autumnCall(() => autumnSandbox(orgId));
    if (!sandbox) throw sandboxUnavailable();
    if (!(await autumnCall(() => this._planRepository.canUseAutumnSandbox(orgId)))) {
      throw new HttpException('This workspace cannot use the test plan.', PLAN_LIMIT_STATUS);
    }
    return sandbox;
  }

  // Only the normal plan starts a trial on first read.
  async current(orgId: string, now: Date = new Date()): Promise<CurrentPlan> {
    if (selected(orgId) && autumnSandboxMode()) throw sandboxUnavailable();
    if (autumnSandboxMode()) {
      const sandbox = await this.sandboxFor(orgId);
      return sandboxPlan(await autumnCall(() => sandbox.read()), now);
    }
    // OURS (2026-12-21): billed by Autumn once the workspace has its row in
    // the local copy; until then (made before the move) the plan below.
    const copy = autumnMode() && this._autumn
      ? (await this._autumn.find(orgId)) ?? (selected(orgId) ? null : await this._autumn.importLegacy(orgId))
      : null;
    if (copy) return autumnPlan(copy, now) as CurrentPlan;
    const existing = await this._planRepository.getPlan(orgId);
    const key = existing?.plan ?? TRIAL_PLAN_KEY;
    const { pilot, verifiedPilot, ...first } = await this.planFor(orgId, key);
    const row = existing || await this._planRepository.startTrial(
      orgId,
      dayjs(now).add(pilot ? 14 : trialDays(), 'day').toDate()
    );
    // a plan can be bought between the two reads
    const { plan } = row.plan === key ? first : await this.planFor(orgId, row.plan);
    return { row, plan, status: planStatus(row, now), verifiedPilot };
  }

  private async planFor(orgId: string, key: string) {
    // OURS (2026-12-17): the scheduler marker alone restricts the trial.
    // Only the exact pair qualifies for new Standard sales.
    const lifetime = key === TRIAL_PLAN_KEY
      ? await this._planRepository.getUsage(orgId, 'lifetime') : null;
    const pilot = lifetime && 'schedulerTrialSignups' in lifetime;
    const verifiedPilot = lifetime?.schedulerTrialSignups === 1 && lifetime.publicTrialSignups === 1;
    let plan = schedulerPlan(key) ?? findPlan(key);
    if (plan === TRIAL_PLAN && (pilot || schedulerTestMode())) plan = schedulingTrial;
    if (!plan) {
      // a plan key was renamed in plans.config.ts: never lock the owner out
      this._logger.warn(`Unknown plan "${key}" for org=${orgId}, using ${PAID_PLANS[0].key}`);
      plan = PAID_PLANS[0];
    }
    return { plan, pilot, verifiedPilot };
  }

  // OURS (2026-12-23): whether the plan covers the weekly posts we write and
  // reading the owner's website, so the menu and our screens only offer what
  // the owner can use. Every page asks, so this only reads: unlike current(),
  // it never starts a trial or brings a workspace over to Autumn.
  async features(orgId: string) {
    // the scheduler's test workspace only schedules, as in claimUnit()
    if (selected(orgId)) return { weeklyPosts: false, websiteReads: false };
    if (autumnSandboxMode()) return { weeklyPosts: true, websiteReads: true };
    // in Autumn, or brought over at the next plan check: our scheduler
    // plans are the only ones there
    const copy = autumnMode() && this._autumn ? await this._autumn.find(orgId) : null;
    const inAutumn = !!copy || (autumnMode() && !!this._autumn && (await this._autumn.importable(orgId)));
    const plan = inAutumn
      ? SCHEDULER_STANDARD
      : (await this.planFor(orgId, (await this._planRepository.getPlan(orgId))?.plan ?? TRIAL_PLAN_KEY)).plan;
    return {
      weeklyPosts: plan.limits.captionWeeks > 0, websiteReads: plan.limits.profileBuilds > 0,
      // OURS (2026-12-27): only sent while it is true, for the calendar's notice
      ...(copy && paymentFailed(autumnPlan(copy, new Date()).row.billedBy) && { paymentFailed: true }),
    };
  }

  // Takes one unit of a monthly allowance, or explains in plain words why
  // not. Call it right before the work; give the ticket back if the work
  // didn't happen.
  // held: units already claimed for the same request and not saved yet.
  async claim(orgId: string, metric: MeteredKey, now: Date = new Date(), held = 0): Promise<UsageTicket> {
    if (!autumnSandboxMode()) return this.claimUnit(orgId, metric, now, held);
    if (this.changingSandbox) throw new HttpException('A test plan change is in progress. Try again shortly.', 409);
    // One local server owns the nominated workspace. Keep its plan fixed
    // from the first read until the last confirm or release has returned.
    this.sandboxClaims++;
    try {
      const ticket = await this.claimUnit(orgId, metric, now);
      if (!ticket[reservation]) throw sandboxUnavailable();
      return ticket;
    } catch (error) {
      this.sandboxClaims--;
      throw error;
    }
  }

  // Scheduling a failed post again. It used its place when it was first
  // scheduled, so only check that the plan still allows new posts. The
  // scheduler test records every write in its own ledger, so it claims.
  async retry(orgId: string, now: Date = new Date()): Promise<UsageTicket | undefined> {
    if (selected(orgId)) return this.claim(orgId, 'postsScheduled', now);
    await this.assertActive(orgId, now);
    return undefined;
  }

  private async claimUnit(orgId: string, metric: MeteredKey, now: Date, held = 0): Promise<UsageTicket> {
    const { row, plan, status } = await this.current(orgId, now);
    this.assertUsable(row, status);
    if (row.billedBy) return this.claimAutumn(orgId, row.billedBy, plan, metric, now, held);
    const period = allowancePeriod(row, now);
    if (selected(orgId)) {
      if (metric !== 'postsScheduled' || row.autumn) throw new HttpException('Scheduling only.', PLAN_LIMIT_STATUS);
      const schedulerHold = await this._planRepository.reserveScheduler(orgId, period.key);
      return { metric, period: null, schedulerHold };
    }
    if (AI_METRICS.includes(metric)) {
      if (plan.limits[metric] === 0) {
        throw new HttpException('This plan covers scheduling your own posts only.', PLAN_LIMIT_STATUS);
      }
      const spent = await this._planRepository.aiSpendUsd(orgId, period.spendFrom, now);
      if (spent >= plan.limits.aiSpendUsd) {
        this._logger.warn(`Fair-use AI limit reached for org=${orgId}: ${spent} USD`);
        throw new HttpException(fairUseMessage(plan, period.end), PLAN_LIMIT_STATUS);
      }
    }
    if (row.autumn) {
      if ((row.autumn.usage[metric] || 0) >= plan.limits[metric]) {
        throw new HttpException(limitMessage(plan, metric, period.end), PLAN_LIMIT_STATUS);
      }
      // Recheck eligibility after reading the provider and the cost log.
      const sandbox = await this.sandboxFor(orgId);
      const hold = await autumnCall(() => sandbox.reserve(metric));
      if (!hold) throw sandboxUnavailable();
      return { metric, period: null, [reservation]: { orgId, sandbox, hold } };
    }
    const standard = needsStandardPeriod(row) ? {
      externalId: row.externalId, standardPaidFrom: row.standardPaidFrom, standardPaidThrough: row.standardPaidThrough,
    } : undefined;
    const claimed = standard
      ? await this._planRepository.claimStandard(orgId, period.key, metric, plan.limits[metric], standard)
      : await this._planRepository.claim(orgId, period.key, metric, plan.limits[metric]);
    if (!claimed) {
      throw new HttpException(limitMessage(plan, metric, period.end), PLAN_LIMIT_STATUS);
    }
    return { metric, period: period.key, ...(standard && { standardReservation: standard }) };
  }

  // OURS (2026-12-21): one unit for a workspace billed by Autumn, checked
  // against the local copy, never against Autumn itself. The work's save
  // records the use (ticket.track) in its own transaction, and the outbox
  // sends it to Autumn. Nothing is held, so there is nothing to give back.
  private async claimAutumn(
    orgId: string, access: AutumnAccess, plan: PlanDefinition, metric: MeteredKey, now: Date, held: number
  ): Promise<UsageTicket> {
    if (plan.limits[metric] === 0) {
      throw new HttpException(
        AI_METRICS.includes(metric) ? 'This plan covers scheduling your own posts only.' : limitMessage(plan, metric, now),
        PLAN_LIMIT_STATUS
      );
    }
    // photo touch-ups have no Autumn feature yet: never allowed, never untracked
    if (!hasFeature(metric)) throw new HttpException('This isn’t available on your plan yet.', PLAN_LIMIT_STATUS);
    const feature = features[metric];
    const balance = access.balances[feature];
    // Uses not yet sent to Autumn aren't counted here: Standard's 1,000,000
    // posts a month is a ceiling, not an allowance anyone is meant to reach.
    if (balance && balance.remaining <= 0) {
      throw new HttpException(
        limitMessage(plan, metric, balance.resetsAt ? new Date(balance.resetsAt) : now), PLAN_LIMIT_STATUS
      );
    }
    const autumn = this._autumn!;
    // OURS (2026-12-27): a trial's own limit is one people can reach, so it
    // counts every use recorded for Autumn, sent or not. Looked at again as
    // each post saves, so several requests at once can't each use the last place.
    const trial = metric === 'postsScheduled' ? access.trialPosts : undefined;
    const assertTrialRoom = async (waiting: number, tx?: Prisma.TransactionClient) => {
      if (trial && (await autumn.usedSince(orgId, feature, trial.since, tx)) + waiting >= trial.limit) {
        throw new HttpException(trialPostsMessage(trial), PLAN_LIMIT_STATUS);
      }
    };
    await assertTrialRoom(held);
    return {
      metric,
      period: null,
      track: async (tx, postId) => {
        await assertTrialRoom(0, tx);
        await autumn.recordUsage(tx, {
          organizationId: orgId, featureId: feature, value: 1, idempotencyKey: `${feature}:${randomUUID()}`, postId,
        });
      },
    };
  }

  // How much of a monthly allowance is used, for a screen that shows it
  // beside the work (the Email screen's "1 of 2 emails this month").
  async allowance(orgId: string, metric: MeteredKey, now: Date = new Date()) {
    const { row, plan } = await this.current(orgId, now);
    if (row.billedBy) {
      if (!hasFeature(metric)) return { used: 0, limit: 0, resetsOn: null };
      // a free trial's own limit on posts is the one people reach
      const trial = metric === 'postsScheduled' ? row.billedBy.trialPosts : undefined;
      if (trial) {
        return {
          used: await this._autumn!.usedSince(orgId, features[metric], trial.since),
          limit: trial.limit,
          resetsOn: trial.paidFrom ? dayjs(trial.paidFrom).tz(captionTimezone()).format('YYYY-MM-DD') : null,
        };
      }
      const balance = row.billedBy.balances[features[metric]];
      return {
        used: balance ? Math.max(0, balance.granted - balance.remaining) : 0,
        limit: plan.limits[metric],
        resetsOn: balance?.resetsAt ? dayjs(balance.resetsAt).tz(captionTimezone()).format('YYYY-MM-DD') : null,
      };
    }
    const period = allowancePeriod(row, now);
    const used = row.autumn ? row.autumn.usage : await this._planRepository.getUsage(orgId, period.key);
    return { used: used[metric] || 0, limit: plan.limits[metric], resetsOn: period.resetsOn };
  }

  // A poll that wins a stale attempt can release a stalled worker's hold.
  // On restart there is no in-memory ticket, so provider expiry takes over.
  trackAttempt(orgId: string, ticket: UsageTicket, attempt: string) {
    const pending = ticket[reservation];
    if (!pending || pending.orgId !== orgId) return;
    pending.attempt = JSON.stringify([orgId, ticket.metric, attempt]);
    this.attempts.set(pending.attempt, ticket);
  }

  async releaseStale(orgId: string, metric: MeteredKey, attempt: string) {
    const ticket = this.attempts.get(JSON.stringify([orgId, metric, attempt]));
    if (!ticket) return false;
    await this.giveBack(orgId, ticket);
    return true;
  }

  private async settle(orgId: string, ticket: UsageTicket, action: 'confirm' | 'release') {
    const pending = ticket[reservation];
    if (!pending || pending.orgId !== orgId) return;
    // Consume before awaiting. Neither a late worker nor a failed confirm
    // can release a saved result. Never log the hold or provider response.
    delete ticket[reservation];
    if (pending.attempt && this.attempts.get(pending.attempt) === ticket) this.attempts.delete(pending.attempt);
    try {
      await pending.sandbox.settle(pending.hold, action);
    } catch {
      this._logger.error(`Could not ${action} Autumn test hold for ${ticket.metric}, org=${orgId}`);
    } finally {
      this.sandboxClaims--;
    }
  }

  async confirm(orgId: string, ticket?: UsageTicket) {
    if (ticket?.period === null) await this.settle(orgId, ticket, 'confirm');
  }

  // Never throws: the caller is usually already handling a failure.
  async giveBack(orgId: string, ticket: UsageTicket | null | undefined) {
    if (!ticket) {
      return;
    }
    try {
      if (ticket.schedulerHold) {
        await this._planRepository.releaseScheduler(orgId, ticket.schedulerHold);
        return;
      }
      if (ticket.period === null) return this.settle(orgId, ticket, 'release');
      await this._planRepository.giveBack(orgId, ticket.period, ticket.metric);
    } catch (e) {
      this._logger.error(
        `Could not give back ${ticket.metric} for org=${orgId}: ${(e as Error).message}`
      );
    }
  }

  // OURS (2026-12-27): "Undo all" took these posts off the calendar, so in a free
  // trial with a limit on posts they no longer count. Call it once they are
  // removed, with each channel's own post id. Only posts removed well before
  // their time and never sent or tried, each once. Returns how many. Never
  // throws: the undo is done. Only reads the plan, unlike current().
  async giveBackUndone(orgId: string, postIds: string[], now: Date = new Date()): Promise<number> {
    if (!postIds.length || !autumnMode() || !this._autumn) return 0;
    try {
      const copy = await this._autumn.find(orgId);
      const trial = copy && autumnPlan(copy, now).row.billedBy.trialPosts;
      return trial
        ? await this._autumn.giveBackUndone(orgId, features.postsScheduled, postIds, { since: trial.since, endsAt: copy.trialEndsAt! }, now)
        : 0;
    } catch (e) {
      this._logger.error(`Could not give back undone posts for org=${orgId}: ${(e as Error).message}`);
      return 0;
    }
  }

  // Connecting another channel: checked when the owner starts connecting one.
  // Reconnecting a channel the organisation already has doesn't add one.
  // refreshId is its internal id (the app) or its id (the public API).
  // pages: how many pages of one login a page picker adds at once (see
  // ChannelLimitGuard). The login is a channel already and the first page takes
  // its place, so it isn't counted as used.
  async assertCanAddChannel(orgId: string, refreshId?: string, pages = 0) {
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
    const stop = (message: string, statusCode = PLAN_LIMIT_STATUS) =>
      new HttpException({ statusCode, message, planLimit: 'channels' }, statusCode);
    try {
      this.assertUsable(row, status);
      if (selected(orgId)) await this._planRepository.schedulerAccess(orgId);
    } catch (e) {
      if (!(e instanceof HttpException) || ![PLAN_LIMIT_STATUS, 503].includes(e.getStatus())) throw e;
      throw stop(e.message, e.getStatus());
    }
    const counted = (await this.channelsUsed(orgId)) - (pages ? 1 : 0);
    if (counted + (pages || 1) > plan.limits.channels) {
      const used = Math.max(counted, 0);
      const { billedBy } = row as { billedBy?: AutumnAccess };
      const movingTo = billedBy?.movingTo;
      const someFit = !!pages && used < plan.limits.channels;
      throw stop(
        movingTo ? movingMessage(movingTo, used, someFit)
        : someFit
          ? pagesLimitMessage(plan, used, undefined, billedBy)
          : channelLimitMessage(plan, used, undefined, billedBy)
      );
    }
  }

  // The plan or trial is still running (the assistant connector checks this
  // before saving posts). Nothing is counted.
  async assertActive(orgId: string, now: Date = new Date()) {
    const { row, status } = await this.current(orgId, now);
    this.assertUsable(row, status);
    if (selected(orgId)) await this._planRepository.schedulerAccess(orgId);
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
    if (selected(orgId) || plan.limits.aiSpendUsd === 0) {
      throw new HttpException('Search data isn’t included in this plan.', PLAN_LIMIT_STATUS);
    }
    const period = allowancePeriod(row, now);
    const spent = await this._planRepository.aiSpendUsd(orgId, period.spendFrom, now);
    if (spent >= plan.limits.aiSpendUsd) {
      this._logger.warn(`Fair-use limit reached for search data, org=${orgId}: ${spent} USD`);
      throw new HttpException(fairUseMessage(plan, period.end), PLAN_LIMIT_STATUS);
    }
  }

  // OURS (2026-12-19): country: the visitor's, which can pick the currency
  // Standard is offered in (standardOffer)
  async overview(orgId: string, canManage: boolean, country?: string) {
    const now = new Date();
    const current = await this.current(orgId, now);
    return this.presentOverview(orgId, canManage, current, now, country);
  }

  private async presentOverview(
    orgId: string, canManage: boolean, { row, plan, status, verifiedPilot }: CurrentPlan, now: Date, country?: string
  ) {
    const { autumn } = row;
    const period = allowancePeriod(row, now);
    const [used, channels, spent] = await Promise.all([
      autumn ? autumn.usage : this._planRepository.getUsage(orgId, period.key),
      this.channelsUsed(orgId),
      this._planRepository.aiSpendUsd(orgId, period.spendFrom, now),
    ]);
    const mode = billingMode();
    const provider = autumn ? null : paymentProviderFor(mode);
    let offers = checkoutConfigured(orgId) ? offersFor(plan, verifiedPilot && canManage) : [];
    const trialOnly = !autumn && trialOnlyMode();
    const scheduler = !autumn && (!!schedulerPlan(plan.key) || plan === schedulingTrial);
    // OURS (2026-12-19): Standard in the organisation's currency. Not offered
    // when it can't be priced; its current price isn't shown then either.
    const isStandard = (p: PlanDefinition) => p.key === SCHEDULER_STANDARD.key;
    const standard = scheduler && standardMode() && (isStandard(plan) || offers.some(isStandard))
      ? await this.standardOffer(orgId, provider, country) : undefined;
    if (standard === null) offers = offers.filter((p) => !isStandard(p));
    const pending = canManage && provider?.manageUrl && row.paymentProvider === 'none'
      ? await this._planRepository.billingForManagement(orgId, provider.name)
      : null;
    const checkout = scheduler && mode === 'stripe' && offers.length > 0 && !trialOnly && canManage
      ? await this._planRepository.schedulerCheckoutState(orgId, row) : null;
    const schedulerBlocked = checkout === 'pending' || checkout === 'blocked';
    // OURS (2026-12-18): an unpaid page is still open, so the owner can go
    // back to it (changePlan resumes it and never opens a second one).
    const resumePlan = checkout === 'pending' && provider?.openCheckouts && offers.length === 1 &&
      await this._planRepository.checkoutResumable(orgId, provider.name) ? offers[0].key : undefined;
    const metrics = shownMetrics().filter((m) => !scheduler || m.key === 'postsScheduled');
    let summary = plan.summary;
    const paymentGap = status === 'ended' && plan.key !== TRIAL_PLAN_KEY && needsStandardPeriod(row);
    if (paymentGap) {
      summary = 'Payment for the current period hasn’t been confirmed. New scheduling and channel connections are paused. We’ll still try to publish scheduled posts, including repeats, unless you cancel them.';
    } else if (checkout === 'pending') {
      summary = 'Check your existing payment or subscription before starting another plan.';
    } else if (status === 'ended') {
      summary = trialOnly || schedulerBlocked || !offers.length
        ? 'Your plan has ended.'
        : 'Your plan has ended. Choose one below to keep going.';
    } else if (trialOnly && !scheduler && plan.key === TRIAL_PLAN_KEY) {
      summary = status === 'trial-ended'
        ? 'You can still review your saved posts.'
        : 'Your drafts use the details in your business profile. The number of drafts can vary.';
    }
    return {
      organizationId: orgId,
      ...(autumn ? {
        autumn: {
          unstarted: autumn.status === 'unstarted',
          credits: { used: autumn.credits.used, limit: autumn.credits.limit },
        },
      } : {}),
      plan: {
        key: plan.key,
        name: status === 'ended' && !paymentGap ? 'No plan' : plan.name,
        summary,
        monthlyPence: standard !== undefined && isStandard(plan) ? standard?.monthlyPence ?? null : plan.monthlyPence,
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
      fairUseReached: !scheduler && spent >= plan.limits.aiSpendUsd,
      plans: (trialOnly || schedulerBlocked ? [] : offers).map((p) => ({
        key: p.key,
        name: p.name,
        summary: p.summary,
        monthlyPence: standard && isStandard(p) ? standard.monthlyPence : p.monthlyPence,
        limits: {
          ...Object.fromEntries(metrics.map((m) => [m.key, p.limits[m.key]])),
          channels: p.limits.channels,
        },
      })),
      metrics: metrics.map((m) => ({ key: m.key, title: m.title })),
      pricing: scheduler
        ? { ...pricingDisplay(), currency: (standard?.currency ?? SCHEDULER_CURRENCY).toUpperCase() } : pricingDisplay(),
      ...(scheduler && { scheduler: true }),
      billing: autumn ? {
        mode: 'autumn-sandbox' as const, canManage: false, canChange: canManage, testPayments: true, trialOnly: false,
      } : {
        mode,
        trialOnly,
        ...(scheduler && { checkoutPending: checkout === 'pending' }),
        ...(resumePlan && { resumePlan }),
        // only admins change the plan, and only where the app can do it
        canChange: !trialOnly && offers.length > 0 && mode !== 'off' && canManage && !pending && !schedulerBlocked,
        // card details, invoices and cancelling, on the provider's own page
        canManage:
          canManage && !!provider?.manageUrl && (
            (row.paymentProvider === provider.name && !!row.externalId) || (!!pending && pending !== 'conflict')
          ),
        // the provider's test mode: no real money moves, and the screen says so
        testPayments: !!provider?.isTest?.() && (
          (!trialOnly && offers.length > 0) || (scheduler && (!!row.externalId || !!pending))
        ),
      },
    };
  }

  async startAutumnTrial(orgId: string, canManage: boolean) {
    if (!autumnSandboxMode()) throw new HttpException('Not found', 404);
    if (!canManage) throw new HttpException('Only an admin of your team can start the test trial.', PLAN_LIMIT_STATUS);
    return this.changeSandbox(orgId);
  }

  // The sandbox has one nominated workspace. Serialise its attachments in
  // this process and use the provider's refreshed snapshot for the reply.
  private async changeSandbox(orgId: string, paidKey?: string) {
    if (this.changingSandbox) throw new HttpException('A test plan change is already in progress.', 409);
    if (this.sandboxClaims) throw new HttpException('Wait for current work to finish before changing test plan.', 409);
    this.changingSandbox = true;
    try {
      const sandbox = await this.sandboxFor(orgId);
      const before = await autumnCall(() => sandbox.read());
      sandboxPlan(before, new Date());
      if (paidKey && before.status === 'unstarted') {
        throw new HttpException('Start the test trial before choosing a plan.', 409);
      }
      if (!paidKey && before.status !== 'unstarted') {
        throw new HttpException('This workspace has already started its test trial.', 409);
      }
      const eligible = await this.sandboxFor(orgId);
      const after = await autumnCall(() => paidKey ? eligible.simulatePaid(paidKey) : eligible.startTrial());
      const now = new Date();
      const updated = sandboxPlan(after, now);
      if (paidKey ? updated.plan.key !== paidKey : updated.status !== 'trial') throw sandboxUnavailable();
      return this.presentOverview(orgId, true, updated, now);
    } finally {
      this.changingSandbox = false;
    }
  }

  async changePlan(
    orgId: string,
    key: string,
    canManage: boolean,
    email?: string,
    // OURS (2026-12-19): the visitor's country, and the price they were shown
    shown?: { country?: string; currency?: string; monthlyPence?: number }
  ): Promise<Awaited<ReturnType<PlanService['overview']>> & { redirect?: string }> {
    if (trialOnlyMode() || !checkoutConfigured(orgId)) {
      throw new HttpException(TRIAL_ONLY_CHECKOUT_MESSAGE, PLAN_LIMIT_STATUS);
    }
    const plan = checkoutPlans().find((p) => p.key === key);
    if (!plan) {
      throw new HttpException('That plan doesn’t exist.', 400);
    }
    if (!canManage) {
      throw new HttpException('Only an admin of your team can change the plan.', PLAN_LIMIT_STATUS);
    }
    if (autumnSandboxMode()) return this.changeSandbox(orgId, plan.key);
    const provider = paymentProviderFor(billingMode());
    if (!provider) {
      throw new HttpException(
        'Changing plan isn’t available in the app yet. Please get in touch and we’ll do it for you.',
        400
      );
    }
    const { row, plan: current, verifiedPilot } = await this.current(orgId);
    if (!offersFor(current, verifiedPilot).includes(plan) ||
        (schedulerMode() && row.paymentProvider !== 'none' && row.paymentProvider !== provider.name)) {
      throw new HttpException(TRIAL_ONLY_CHECKOUT_MESSAGE, PLAN_LIMIT_STATUS);
    }
    // A completed first payment page can still be awaiting a decision.
    // Never let a lagging customer search turn that into a second purchase.
    if (provider.manageUrl && (row.paymentProvider === 'none' || row.externalId)) {
      const link = await this._planRepository.billingForManagement(orgId, provider.name);
      if (link === 'conflict' || (row.externalId && link?.externalId !== row.externalId)) {
        throw new HttpException('We couldn’t confirm your subscription. Please get in touch.', 409);
      }
      if (link && !row.externalId) {
        const redirect = await provider.manageUrl(orgId, link);
        if (!redirect) throw new HttpException('We couldn’t confirm your subscription. Please get in touch.', 409);
        return { ...(await this.overview(orgId, canManage, shown?.country)), redirect };
      }
    }
    const schedulerCheckout = schedulerPlan(plan.key) && provider.name === 'stripe';
    const unavailable = 'We can’t start another payment yet. Check your billing or get in touch.';
    if (schedulerCheckout) {
      let state = await this._planRepository.schedulerCheckoutState(orgId, row);
      // OURS (2026-12-18): one payment page per organisation. A second
      // request goes back to the page already open instead of opening another.
      if (state === 'pending' && provider.openCheckouts) {
        const redirect = await this.resumeCheckout(provider, orgId, plan, row);
        if (redirect) return { ...(await this.overview(orgId, canManage, shown?.country)), redirect };
        state = await this._planRepository.schedulerCheckoutState(orgId, row);
      }
      if (state !== 'ready') throw new HttpException(unavailable, 409);
    }
    // OURS (2026-12-19): with more currencies configured, Standard opens a
    // page only at the currency and amount the owner was shown, and the
    // organisation keeps that currency from its first checkout on. Without
    // them nothing here runs and checkout is as before.
    let charge: BillingChoice | undefined;
    if (schedulerCheckout && standardMode() && plan.key === SCHEDULER_STANDARD.key && billingCurrencies().length) {
      const price = await this.standardOffer(orgId, provider, shown?.country);
      if (!price) throw new HttpException(CHECKOUT_UNAVAILABLE, 502);
      if ((shown?.currency !== undefined && shown.currency.toLowerCase() !== price.currency) ||
          (shown?.monthlyPence !== undefined && shown.monthlyPence !== price.monthlyPence) ||
          await this._planRepository.keepBillingCurrency(orgId, price.currency) !== price.currency) {
        throw new HttpException(PRICE_CHANGED, 409);
      }
      charge = price;
    }
    // a payment page that can start a subscription is recorded before it
    // opens, so account closure waits for what comes of it; none opens once
    // closure has taken the organisation. The record is tied to the page's
    // own id as soon as it exists, so only that page's outcome settles it.
    const openCheckout = async () => {
      const reservation = schedulerCheckout
        ? await this._planRepository.openCheckout(orgId, provider.name, row)
        : await this._planRepository.openCheckout(orgId, provider.name);
      if (!reservation && schedulerCheckout) throw new HttpException(unavailable, 409);
      if (!reservation) {
        throw new HttpException(
          'This business is being closed, so a plan can’t be started. If you want to keep it, please get in touch.',
          409
        );
      }
      return Object.assign(
        (checkoutId: string) => this._planRepository.bindCheckout(orgId, reservation, checkoutId),
        { reference: reservation, release: () => this._planRepository.releaseCheckout(orgId, reservation) }
      );
    };
    const result = await provider.changePlan(orgId, plan, row, email, openCheckout, charge);
    // OURS (2026-12-19): the customer is already billed in another currency.
    // Keep that one, so the owner is shown it, and open nothing this time.
    if (result.status === 'currency') {
      if (!(await this.standardOffer(orgId, provider, shown?.country, result.currency))) {
        throw new HttpException(CHECKOUT_UNAVAILABLE, 502);
      }
      await this._planRepository.setBillingCurrency(orgId, result.currency);
      throw new HttpException(PRICE_CHANGED, 409);
    }
    if (
      result.status === 'changed' &&
      !(await this._planRepository.setPlan(
        orgId,
        plan.key,
        provider.name,
        undefined,
        keepsBillingDate(row, provider.name, row.externalId) ? undefined : new Date()
      ))
    ) {
      // account closure took or holds the business: no plan for it
      throw new HttpException(
        'This business is being closed, so a plan can’t be started. If you want to keep it, please get in touch.',
        409
      );
    }
    return { ...(await this.overview(orgId, canManage, shown?.country)), ...(result.status === 'redirect' ? { redirect: result.url } : {}) };
  }

  // OURS (2026-12-19): the currency and monthly amount Standard is offered
  // to the organisation in, and charged at (plans.config.ts
  // chooseBillingCurrency). bound: the currency its customer is already
  // billed in. Without OURS_STANDARD_CURRENCIES it is the plan's own price,
  // as before, and nothing is read. null: it can't be priced now.
  private async standardOffer(orgId: string, provider: PlanPaymentProvider | null, country?: string, bound?: string) {
    if (!billingCurrencies().length) {
      return chooseBillingCurrency(
        { currency: SCHEDULER_CURRENCY, amounts: { [SCHEDULER_CURRENCY]: SCHEDULER_STANDARD.monthlyPence! } }, { bound }
      );
    }
    const prices = await provider?.prices?.(SCHEDULER_STANDARD);
    if (!prices) return null;
    const choice = chooseBillingCurrency(prices, { ...(await this._planRepository.billingCurrency(orgId)), bound }, country);
    if (!choice) {
      this._logger.error(`org=${orgId} is billed in ${logId(bound)}, which Standard has no usable price in`);
    } else if (choice.fallback) {
      this._logger.warn(`Standard has no usable ${logId(choice.fallback)} price; org=${orgId} is offered ${choice.currency}`);
    }
    return choice;
  }

  // OURS (2026-12-18): the payment page already open for the organisation,
  // from the provider's own fresh list. A page the provider says ran out
  // settles its record now (its signed event may be late or switched off),
  // and a record that never became a page is given up after an hour, so
  // neither blocks the next purchase. Returns the open page's link, if any.
  private async resumeCheckout(provider: PlanPaymentProvider, orgId: string, plan: PlanDefinition, row: CurrentBilling) {
    const found = await provider.openCheckouts!(orgId, plan, row, (checkoutId, reference) =>
      this._planRepository.ownsCheckout(orgId, provider.name, checkoutId, reference));
    for (const checkoutId of found.expired) {
      await this.settleCheckout(provider.name, { orgId, checkoutId });
    }
    if (found.complete && !found.url) {
      const abandoned = await this._planRepository.abandonUnopenedCheckouts(orgId, provider.name, found.seen);
      if (abandoned) this._logger.warn(`org=${orgId}: ${abandoned} payment page record(s) never became a page, given up`);
    }
    return found.url;
  }

  // OURS (2026-12-18): keeps what a person must look at. A new entry is
  // announced once: in the log, at error level, and by email to the operator
  // when OURS_BILLING_REVIEW_EMAIL names one. Identifiers only.
  // OURS (2026-12-21): Autumn's refunds and disputes (autumn/reversals.ts):
  // announced when new, and again when a dispute moves on (to lost, say).
  // Returns how much more it is than we knew of, in minor units (OURS, 2026-12-28).
  async noteAutumnReversal(providerName: string, note: BillingReviewNote, eventId?: string) {
    const { added, moved, more } = await this._planRepository.recordAutumnReversal(providerName, note, eventId);
    if (added || moved) await this.announceReview(providerName, note);
    return more;
  }

  async resolveReview(providerName: string, orgId: string, kind: string, reference: string, reason: string, resolution: string) {
    await this._planRepository.resolveBillingReview(providerName, orgId, kind, reference, reason, resolution);
  }

  // OURS (2026-12-21): also for Autumn's refunds and disputes (autumn/reversals.ts).
  async noteReview(providerName: string, note: BillingReviewNote, eventId?: string) {
    const added = await this._planRepository.noteBillingReview(providerName, note, eventId);
    if (added) await this.announceReview(providerName, note);
  }

  // OURS (2026-12-23): a second email about a refund asked for and not sent.
  // Each one adds its own entry, so it is emailed once.
  async remindLateRefunds(providerName: string, askedBefore: Date) {
    for (const { organizationId, externalId, reference, reason, invoiceId, amount, currency } of
      await this._planRepository.lateRefunds(providerName, askedBefore)) {
      await this.noteReview(providerName, {
        orgId: organizationId, externalId, kind: 'refund-late', reference, reason,
        invoiceId: invoiceId ?? undefined, amount: amount ?? undefined, currency: currency ?? undefined, advice: 'refund-late',
      });
    }
  }

  // OURS (2026-12-27): see closeRefunded in plan.repository.ts
  async closeRefunded(providerName: string) {
    const closed = await this._planRepository.closeRefunded(providerName);
    if (closed) this._logger.log(`${closed} ${providerName} billing review entries closed: refunded, and the plan has ended.`);
  }

  // Never throws: it runs inside payment webhooks, after the entry is saved.
  // The email goes through upstream's queued sender (EmailService.sendEmail),
  // like other notifications. A sender that doesn't answer in time, or isn't
  // there, is logged and never holds up the webhook; the entry stays either way.
  private async announceReview(providerName: string, note: BillingReviewNote) {
    const about = `org=${logId(note.orgId)} ${providerName} ${logId(note.externalId)}: ` +
      `${note.kind} ${logId(note.reference)} (${logId(note.reason)})`;
    this._logger.error(`Billing review needed for ${about}. See ours_billing_review.`);
    const to = (process.env.OURS_BILLING_REVIEW_EMAIL || '').trim();
    if (!to || !this._emailService) return;
    let timer: NodeJS.Timeout | undefined;
    try {
      const rows = [
        ['What', `${note.kind} (${logId(note.reason)})`],
        ['Organisation', logId(note.orgId)],
        ['Subscription', `${providerName} ${logId(note.externalId)}`],
        ['Reference', logId(note.reference)],
        ...(note.invoiceId ? [['Invoice', logId(note.invoiceId)]] : []),
        ...(Number.isSafeInteger(note.amount) && note.currency
          ? [['Amount', `${(note.amount! / 100).toFixed(2)} ${logId(note.currency).toUpperCase()}`]] : []),
      ];
      const queued = await Promise.race([
        this._emailService.sendEmail(
          to,
          `Billing review needed: ${note.kind}`,
          (note.kind === 'two-plans' || note.kind === 'closed-account' ? '<p>A customer’s billing needs a person to look at it.</p>'
            : '<p>A payment needs a person to look at it. Nothing more happens to it by itself.</p>') +
            // OURS (2026-12-21): advice for Autumn's disputes (autumn/reversals.ts)
            (note.advice ? `<p><strong>${REVIEW_ADVICE[note.advice]}</strong></p>` : '') +
            `<table>${rows.map(([name, value]) => `<tr><td>${name}</td><td>${value}</td></tr>`).join('')}</table>` +
            '<p>The entry is in ours_billing_review. What each kind means and how to close it is in ' +
            'ours/docs/stripe-rollout.md, under “Billing review entries”.</p>',
          'top'
        ),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, REVIEW_EMAIL_TIMEOUT); }),
      ]);
      if (!queued) this._logger.error(`Billing review email was not queued for ${about}`);
    } catch {
      this._logger.error(`Billing review email could not be sent for ${about}`);
    } finally {
      clearTimeout(timer);
    }
  }

  // OURS (2026-12-18): a refund or dispute for a Standard payment. After a
  // full refund or a lost dispute of the period the subscription is in, it
  // is cancelled at the provider so the customer isn't charged again; its own
  // signed end then moves the plan off it, so they can buy afresh. Money that
  // went back for an earlier period leaves the subscription alone, and a
  // person is asked to look, as when the cancellation fails.
  private async applyReversal(provider: PlanPaymentProvider, reversal: BillingReversal, eventId?: string) {
    const { result, added } = await this._planRepository.recordReversal(provider.name, reversal, eventId);
    const what = `${reversal.kind} ${logId(reversal.reference)} for org=${logId(reversal.orgId)} ${provider.name} ${logId(reversal.externalId)}`;
    if (added) await this.announceReview(provider.name, reversal);
    switch (result) {
      case 'ended':
      case 'ended-already':
        this._logger.error(`${what}: paid access for that period is over.`);
        break;
      case 'released':
        this._logger.error(`${what}: the dispute was won, so its paid period can be restored by the next verified payment event.`);
        break;
      case 'refused':
        this._logger.error(`${what}: not this organisation’s subscription on record, nothing changed. Check it by hand.`);
        await this.noteReview(provider.name, {
          orgId: reversal.orgId, externalId: reversal.externalId, kind: 'unapplied', reference: reversal.reference,
          reason: 'reversal-not-on-record', invoiceId: reversal.invoiceId, amount: reversal.amount, currency: reversal.currency,
        }, eventId);
        return;
      default:
        this._logger.error(`${what}: kept for review, access unchanged. See ours_billing_review.`);
    }
    const back = reversal.kind === 'refund' || (reversal.kind === 'dispute' && reversal.reason === 'lost');
    if (!back) return;
    // the provider must show the subscription is still in the interval that
    // money paid for. OURS (2026-12-19): checked even when the plan here is on
    // it, because Stripe may have charged the next month before its payment
    // reached us; cancelling then would keep that month's money.
    const onIt = result === 'ended' || result === 'ended-already';
    const stopped: StopRenewal = !onIt && !reversal.period ? 'moved-on'
      : (await provider.stopRenewal?.(reversal.orgId, reversal.externalId, reversal.period?.paidFrom)) ?? 'failed';
    if (stopped === 'stopped') {
      this._logger.error(`${what}: the subscription was cancelled so it can’t renew.`);
      return;
    }
    await this.noteReview(provider.name, {
      orgId: reversal.orgId, externalId: reversal.externalId, kind: 'renewal-not-stopped', reference: reversal.reference,
      reason: stopped === 'moved-on' ? 'earlier-period' : 'cancel-failed', invoiceId: reversal.invoiceId,
      amount: reversal.amount, currency: reversal.currency,
    }, eventId);
  }

  // A page where an admin manages card details, invoices and cancelling.
  async manageBilling(orgId: string, canManage: boolean) {
    if (!canManage) {
      throw new HttpException('Only an admin of your team can manage billing.', PLAN_LIMIT_STATUS);
    }
    if (autumnSandboxMode()) throw new HttpException('There’s no billing to manage in test mode.', 400);
    const provider = paymentProviderFor(billingMode());
    const link = provider?.manageUrl ? await this._planRepository.billingForManagement(orgId, provider.name) : null;
    // OURS (2026-12-15): a conflicting record can still represent a subscription.
    if (link === 'conflict') {
      throw new HttpException('We couldn’t confirm your subscription. Please get in touch.', 409);
    }
    const url = link ? await provider?.manageUrl?.(orgId, link) : null;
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
    if (autumnSandboxMode()) return { ok: false, retry: false };
    const provider = paymentProviderFor(billingMode());
    if (!provider?.openWebhook || provider.name !== providerName) {
      this._logger.warn(`A ${providerName} webhook arrived, but ${providerName} billing isn't switched on`);
      return { ok: false, retry: false };
    }
    try {
      const webhook = provider.openWebhook(rawBody, signature);
      if (!webhook) {
        return { ok: false, retry: false };
      }
      // the payment page the event says is over, first: an expired one
      // settles, and a completed one is tied to its subscription, so it
      // settles with the decision about it whichever is saved first
      await this.settleCheckout(provider.name, webhook.checkout);
      let orgId = webhook.orgId;
      // a paid-up read of this delivery made without knowing where its
      // organisation's billing stood: kept when the next read notes it, so
      // an end of that subscription ends a free trial it replaced. A price
      // we don't know is never applied, so it isn't kept.
      let sighting: Parameters<PlanRepository['billingRevision']>[1];
      // after a stale decision for this organisation, a fresh re-read seeing
      // the same already-live plan can coalesce with concurrent live sightings
      // instead of invalidating other live deliveries into retries
      let retried = false;
      for (let read = 0; read < WEBHOOK_READS; read++) {
        // where the organisation's billing stands before the provider is
        // read: the decision is only applied if nothing was saved since, so
        // decisions are applied in the order the provider was read, whichever
        // process handles them (PlanRepository.applyBillingUpdate)
        const readFrom = orgId ? await this._planRepository.billingRevision(orgId, sighting) : undefined;
        sighting = undefined;
        const observedAt = new Date();
        const update = await webhook.read();
        // OURS (2026-12-18): refunds and disputes have their own record and
        // never go through the subscription decisions below.
        if (update.state === 'reversal') {
          await this.applyReversal(provider, update, webhook.eventId);
          return { ok: true, retry: false };
        }
        // OURS (2026-12-18): the renewal wasn't paid: no more waiting for it
        if ('renewalUnpaid' in update && update.renewalUnpaid) {
          const { orgId: unpaidOrg, externalId: unpaidId, from } = update.renewalUnpaid;
          await this._planRepository.noteRenewalUnpaid(provider.name, unpaidOrg, unpaidId, from);
        }
        // OURS (2026-12-18): Stripe says paid and we couldn't confirm it:
        // kept before anything else, so no path below can drop it. A read
        // that may still change (Stripe hasn't listed the payment yet, or
        // still shows last month's invoice) waits until redelivery has run
        // out or the read is final (both below).
        const review = 'review' in update ? update.review : undefined;
        const awaited = update.state === 'unverified';
        if (review && !awaited) await this.noteReview(provider.name, review, webhook.eventId);
        if (update.state === 'ignore') {
          // nothing for the plan (an expired payment page, or a subscription
          // whose first payment hasn't gone through yet)
          return { ok: true, retry: false };
        }
        // OURS (2026-12-17): a paid trigger can beat the signed page
        // link or the first verified read. Neither race is a live sighting.
        if (standardMode() || update.state === 'unverified') {
          const { orgId, externalId } = update;
          const link = await this._planRepository.stripeCheckoutState(
            orgId, externalId, update.state === 'ended' ? (update.requireExisting ? 'deletion' : undefined) : webhook.invoice
          );
          const renewal = link === 'linked' && update.state === 'unverified' && !!webhook.invoice;
          if (renewal || link === 'pending' || (link === 'bound' && update.state === 'unverified')) {
            if (webhook.retryUntil && Date.now() < webhook.retryUntil) return { ok: false, retry: true };
            // OURS (2026-12-18): redelivery has run out, so the log line
            // below is no longer the only trace of a possible payment.
            const invoiceId = update.state === 'unverified' ? update.invoiceId
              : update.state === 'live' ? update.invoiceId : undefined;
            if (review || webhook.eventId || invoiceId) {
              await this.noteReview(provider.name, review ?? {
                orgId, externalId, kind: 'payment-unconfirmed', reference: invoiceId ?? webhook.eventId!,
                reason: renewal ? 'renewal-unconfirmed' : 'purchase-unconfirmed', invoiceId,
              }, webhook.eventId);
            }
            this._logger.error(
              `Reconcile ${renewal ? 'renewal' : 'pending'} Standard Stripe payment for org=${logId(orgId)} ` +
              `subscription=${logId(externalId)} event=${logId(webhook.eventId)}. Check Checkout, invoice allocation and period before redelivery.`
            );
            return { ok: true, retry: false };
          }
          // no redelivery is asked for from here on, so it is kept now
          if (review && awaited) await this.noteReview(provider.name, review, webhook.eventId);
          if (link === 'conflict' || link === 'unknown') {
            this._logger.error(`Reconcile Standard Stripe Checkout link for org=${logId(orgId)} subscription=${logId(externalId)}`);
            // OURS (2026-12-18): paid, and not applied because our record of
            // its payment page doesn't fit
            if (update.state === 'live') {
              await this.noteReview(provider.name, {
                orgId, externalId, kind: 'unapplied', reference: update.invoiceId ?? webhook.eventId ?? externalId,
                reason: `checkout-link-${link}`, invoiceId: update.invoiceId,
              }, webhook.eventId);
            }
            return { ok: true, retry: false };
          }
          if (update.state === 'unverified') return { ok: true, retry: false };
        }
        if (readFrom === undefined || update.orgId !== orgId) {
          // read without knowing its organisation's billing: read again
          if (update.state === 'live' && KNOWN_PAID_PLANS.some((p) => p.key === update.planKey)) {
            sighting = { paymentProvider: provider.name, update, observedAt };
          }
          orgId = update.orgId;
          retried = false;
          continue;
        }
        const done = await this.applyBillingUpdate(provider.name, update, observedAt, readFrom, retried);
        // OURS (2026-12-18): paid at the provider and refused here: someone
        // may be paying for nothing, so it is kept for a person
        const refusal = update.state !== 'live' ? undefined
          : !done ? 'plan-not-applied'
          : ['held', 'other-organisation', 'closed', 'scope-mismatch'].includes(done.result) ? done.result : undefined;
        if (update.state === 'live' && refusal) {
          await this.noteReview(provider.name, {
            orgId: update.orgId, externalId: update.externalId, kind: 'unapplied',
            reference: update.invoiceId ?? webhook.eventId ?? update.externalId, reason: refusal, invoiceId: update.invoiceId,
          }, webhook.eventId);
        }
        // OURS (2026-12-18): the payment an earlier read couldn't confirm
        // has now been applied, so its review entry is closed.
        if (update.state === 'live' && update.standardPeriod && update.invoiceId &&
            (done?.result === 'started' || done?.result === 'unchanged')) {
          await this._planRepository.settleBillingReview(
            update.orgId, provider.name, update.externalId, update.invoiceId, update.standardPeriod
          );
        }
        if (done?.result !== 'stale') {
          return { ok: true, retry: false };
        }
        retried = true;
      }
      if (sighting) {
        // the last read had nothing after it to keep it
        await this._planRepository.billingRevision(sighting.update.orgId, sighting);
      }
      this._logger.warn(`${providerName} webhook for org=${orgId}: billing kept changing while it was read, asking for it again`);
      return { ok: false, retry: true };
    } catch {
      // Provider errors may include request identifiers or payloads.
      this._logger.error(`${providerName} webhook failed, requesting redelivery`);
      return { ok: false, retry: true };
    }
  }

  // Brings our plan row in line with what the payment provider says.
  // Called from paymentWebhook, which catches a failure and asks for a retry.
  // observedAt: when the provider was read. readFrom: the organisation's
  // billing revision noted before it was read; when another decision was
  // saved since, nothing is applied and the result is 'stale' (read again).
  // Without it, the caller vouches that it read the provider after every
  // decision saved so far (see PlanRepository). A missing plan row is created
  // inside PlanRepository.applyBillingUpdate's transaction and rolled back on
  // ownership failure (or a stale read before any row existed), so a
  // misdirected delivery never starts a free trial for an unopened business.
  // null: nothing to apply.
  async applyBillingUpdate(
    providerName: string,
    update: BillingUpdate,
    observedAt: Date = new Date(),
    readFrom?: number,
    coalesceLive = false
  ): Promise<BillingResult | null> {
    if (autumnSandboxMode() || update.state === 'ignore') {
      return null;
    }
    const { orgId, externalId } = update;
    const planKey = update.state === 'live' ? update.planKey : null;
    if (update.state === 'live' && standardMode() && schedulerPlan(update.planKey) && !update.standardPeriod) return null;
    // OURS (2026-12-18): recognised, not on sale: an existing subscriber's
    // payments are applied while sales are closed.
    if (planKey !== null && schedulerPlan(planKey) && (!planRecognised(planKey) ||
        billingMode() !== 'stripe' || providerName !== 'stripe')) return null;
    if (planKey !== null && !KNOWN_PAID_PLANS.some((p) => p.key === planKey)) {
      // paid for but not ours to map: needs a person, so it's an error
      this._logger.error(`org=${orgId}: ${providerName} ${externalId} has a plan we don't know (${planKey})`);
      return null;
    }
    const done = coalesceLive
      ? await this._planRepository.applyBillingUpdate(providerName, update, observedAt, readFrom, true)
      : await this._planRepository.applyBillingUpdate(providerName, update, observedAt, readFrom);
    const what = `${update.state} decision for ${providerName} ${externalId}`;
    switch (done.result) {
      // OURS (2026-12-17): this adapter has no hosted provider evidence.
      case 'scope-mismatch':
        this._logger.error(`org=${orgId} rejected an unscoped billing decision`);
        break;
      case 'reversed':
        this._logger.warn(`org=${orgId}: the period ${providerName} ${externalId} was paid for has been refunded or is disputed, so it gives no access`);
        break;
      case 'closed':
        // account closure took the business first: someone may be paying for a
        // business that's gone, so a person needs to cancel and refund
        this._logger.error(`org=${orgId} was closed, but ${providerName} ${externalId} is live: cancel it and check for a refund`);
        break;
      case 'started':
        if (done.other) {
          // two paid subscriptions for one organisation: someone may be
          // paying twice, so a person needs to look
          this._logger.error(`org=${orgId} had ${providerName} ${done.other}, now ${externalId}: check for a double payment`);
        }
        this._logger.log(`org=${orgId} is on ${planKey} (${providerName} ${externalId})`);
        break;
      case 'ended':
        this._logger.log(`org=${orgId} plan ended (${providerName} ${externalId})`);
        break;
      case 'stale':
        this._logger.log(`org=${orgId}: billing changed while the ${what} was read, so it wasn't applied`);
        break;
      case 'ended-before':
        this._logger.warn(`org=${orgId} ignored an older ${what} (${done.result})`);
        break;
      case 'other-organisation':
        // a subscription moved between organisations: a person needs to look
        this._logger.error(`org=${orgId}: ${providerName} ${externalId} belongs to another organisation, ${what} ignored`);
        break;
      case 'held':
        // the plan's subscription is on record for another organisation, so
        // moving off it would lose track of it: a person needs to look
        this._logger.error(
          `org=${orgId}: the plan is on ${providerName} ${done.other}, on record for another organisation, so ${what} wasn't applied`
        );
        break;
    }
    if (done.pages?.length) {
      this._logger.log(`org=${orgId} payment page ${done.pages.join(', ')} completed with ${providerName} ${externalId}, now decided`);
    }
    return done;
  }

  // A payment page the provider says completed or expired: only the record
  // tied to that page settles, so account closure stops waiting for it (see
  // PlanRepository.settleCheckout). Only called from paymentWebhook, before
  // the provider is read. An expired page started nothing, so it settles. A
  // completed one is tied to the subscription it started and settles once a
  // decision about that subscription has been applied for the organisation
  // it was opened for: now, or when that decision is. Logs our record's id,
  // never the provider's id for the page.
  private async settleCheckout(providerName: string, checkout?: CheckoutOutcome) {
    if (!checkout) {
      return;
    }
    const { orgId, subscription } = checkout;
    const outcome = subscription ? `completed with ${providerName} ${subscription}` : 'expired';
    const done = await this._planRepository.settleCheckout(providerName, checkout);
    switch (done.result) {
      case 'settled':
        this._logger.log(`org=${orgId} payment page ${done.page} ${outcome}`);
        return;
      case 'already':
        return;
      case 'unknown':
        this._logger.warn(`org=${orgId}: a ${providerName} payment page ${outcome}, but none recorded for it has that id`);
        return;
      case 'waiting':
        // the decision about its subscription settles it
        this._logger.log(`org=${orgId} payment page ${done.page} ${outcome}, waiting for a decision about it`);
        return;
      case 'unconfirmed':
        // its record keeps account closure waiting until a person checks
        this._logger.warn(`org=${orgId} payment page ${done.page} ${outcome}, but its record says otherwise: left open`);
        return;
    }
  }

  private assertUsable(row: { trialEndsAt: Date | null; autumn?: AutumnSnapshot; billedBy?: AutumnAccess }, status: PlanStatus) {
    if (row.billedBy) {
      if (status === 'ended') throw new HttpException(autumnStopped(row.billedBy), PLAN_LIMIT_STATUS);
      return;
    }
    const trialOnly = trialOnlyMode();
    if (status === 'ended') {
      if (!row.trialEndsAt) throw new HttpException(paymentNeeded, PLAN_LIMIT_STATUS);
      throw new HttpException(
        trialOnly
          ? `Your plan ended on ${formatDay(row.trialEndsAt!)}. New paid plans aren’t available right now, so new work is paused.`
          : `Your plan ended on ${formatDay(row.trialEndsAt!)}. Choose a plan on Plan and usage to keep going.`,
        PLAN_LIMIT_STATUS
      );
    }
    if (status === 'trial-ended') {
      if (!row.trialEndsAt) {
        if (row.autumn?.status === 'trial-ended') {
          throw new HttpException('No active test trial. Choose a test plan on Plan and usage.', PLAN_LIMIT_STATUS);
        }
        throw new HttpException('Start the test trial on Plan and usage before doing new work.', PLAN_LIMIT_STATUS);
      }
      throw new HttpException(
        trialOnly
          ? `Your free trial ended on ${formatDay(row.trialEndsAt!)}. Paid plans aren’t available yet, so new work is paused.`
          : `Your free trial ended on ${formatDay(row.trialEndsAt!)}. Choose a plan on Plan and usage to keep going.`,
        PLAN_LIMIT_STATUS
      );
    }
  }

  async channelsUsed(orgId: string) {
    // disabled channels count too: one can be enabled again without
    // connecting anything
    return (await this._integrationService.getIntegrationsList(orgId)).length;
  }
}
