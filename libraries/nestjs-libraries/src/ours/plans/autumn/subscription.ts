// OURS (2026-12-20): the plan screen with Autumn (OURS_BILLING_MODE=autumn,
// ours/docs/autumn-billing.md): the workspace's plan, its saved card and
// invoices, and what an admin can do about them. Stripe's own pages take the
// card details; nothing here charges or refunds by itself.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { isPhotoPostsEnabled } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';
import { teamInvitesOn } from '@gitroom/nestjs-libraries/ours/team/team.invites';
import { pricingDisplay, trialOnlyMode } from '../plans.config';
import { autumn, AUTUMN_PROVIDER, AutumnBillingCustomer, AutumnCustomer, autumnKey, AutumnUnavailable, isBillingPage, STANDARD_TRIAL_DAYS } from './client';
import { closedCountries, COUNTRIES } from './countries';
import { agreedDates, daysAfter, moveAgreement, PlanAgreement, planAgreement, planDate, REFUND_DAYS, refundEnds } from './agreement';
import { biggerPlansOnSale, findOffer, isMoveUp, isOurPlan, Offer, offerOf, offersOnSale, STANDARD_OFFER, startsYear, TRIAL_POSTS_PER_CHANNEL } from './offers';
import { autumnPlan, carriedTrialOver, owesRefund, savedEnding, settledPlan } from './access';
import { AutumnCustomers, AutumnPlanState, planState, trialFingerprint, unpaidStart, yearStart } from './customers';
import { features } from './validation';
import { AutumnRepository, inTrialPeriod, samePlan, withTrialEnd } from './autumn.repository';
import { AutumnNotices } from './notices';
import { PlanService } from '../plan.service';
import { AdResultsService } from '../../ad-results/ad.results.service';

dayjs.extend(utc);
dayjs.extend(timezone);

// Autumn's default currency for this organisation, used until the customer has one.
export const DEFAULT_CURRENCY = 'gbp';

export type AutumnPlanStatus = AutumnPlanState['status'] | 'setting-up' | 'unavailable';

export type AutumnPlanView = {
  organizationId: string;
  mode: 'autumn';
  canManage: boolean;
  // a test key: Stripe's test mode, no real money
  testPayments: boolean;
  status: AutumnPlanStatus;
  // cancelled, so it ends with its period (also when a payment has failed)
  ending: boolean;
  // false: the sales-off switch (OURS_TRIAL_ONLY) is on, so no checkout or card
  salesOpen: boolean;
  // false: Autumn couldn't be reached, so this is the last saved copy
  current: boolean;
  // calendar dates (YYYY-MM-DD) in the app's time zone
  trialEndsAt: string | null;
  periodEnd: string | null;
  trialUsed: boolean;
  // another workspace with this sign-up address had the one free trial
  trialElsewhere: boolean;
  // days of free trial this workspace can start now, or null. It takes a card
  // and Standard is charged when it ends, unless cancelled first
  trialOffer: number | null;
  // false for a trial from before the move, which ends without charging
  trialCharges: boolean;
  // OURS (2026-12-27): posts scheduled in the running trial, and how many it
  // can have; null when there's no trial or it has no limit
  trialPosts: { used: number; limit: number } | null;
  // what must be read before starting (agreement.ts), when this person can start
  agreement: PlanAgreement | null;
  // the country they chose before, or where they seem to be; only a suggestion
  country: string | null;
  // where Standard can't be started (countries.ts)
  closedCountries: string[];
  // the last day to cancel for a full refund, while there is one
  refundUntil: string | null;
  // OURS (2026-12-24): what would be refunded, in minor units, when it's known
  refundMinor: number | null;
  // they did, and it's paid back by this day
  refundBy: string | null;
  // OURS (2026-12-28): cancelled, and over already: for a refund, or with
  // nothing to give back because the payment never went through
  over: boolean;
  // that payment hasn't gone through, so cancelling ends the plan now and nothing is charged
  endsNow: boolean;
  // of the plan they have, or of Standard: what one payment is
  price: { minor: number; currency: string };
  // OURS (2026-12-24): the plan they have (offers.ts), or null
  planId: string | null;
  planName: string | null;
  interval: 'month' | 'year';
  // the plan they've asked to move to, and the day they do
  next: { id: string; name: string; interval: 'month' | 'year'; minor: number; channels: number; on: string | null } | null;
  // what they can start or move to (and the one they have), or empty while
  // Standard is the only one on sale. agreement: what must be read before
  // starting it, as above
  // teamMembers: the plan has them and they can be invited (ours/team)
  offers: { id: string; name: string; interval: 'month' | 'year'; minor: number; channels: number; teamMembers: boolean; agreement: PlanAgreement | null }[];
  pricing: { locale: string; vatRegistered: boolean; vatRate: number };
  channels: number | null;
  // OURS (2026-12-28): photos can be turned into posts (ours/photo-posts)
  photoPosts: boolean;
  // admins only. The payment method Autumn would charge: its key, sent back
  // with "start" so nothing is charged if it changed, and for a card its
  // brand and last four digits, nothing else.
  paysWith: string | null;
  card: { brand: string; last4: string } | null;
  // refund: money given back on a paid one, in full or in part (its status stays "paid")
  invoices: {
    id: string; date: string; minor: number; currency: string; status: string; url: string | null;
    refund: { minor: number; full: boolean } | null;
  }[];
};

type RefundDays = Pick<AutumnPlanView, 'refundUntil' | 'refundMinor' | 'refundBy' | 'over'>;

// OURS (2026-12-24): what moving to another plan means, before they confirm.
export type AutumnMove = {
  plan: string;
  // taken today, for a bigger plan, or the most that is, for one that starts a
  // year; null for a move that waits for "on"
  today: number | null;
  currency: string;
  // the day a move that waits happens, or of the next payment
  on: string | null;
  lines: string[];
};

const appUrl = (path: string) => `${(process.env.FRONTEND_URL || '').replace(/\/$/, '')}${path}`;
const day = (date: Date | null) => (date ? dayjs(date).tz(captionTimezone()).format('YYYY-MM-DD') : null);
const refused = (message: string) => new HttpException(message, 409);
const REFUND_ASKED = 'You’ve already cancelled for a full refund.';
const CHANGED_PLAN = 'Your plan has changed. Refresh this page to see it.';
const ENDED = 'Your plan has already ended. Refresh this page to see it.';
const REFUNDED = 'There’s already a refund or a payment dispute on your plan. Please get in touch and we’ll sort it out.';

// OURS (2026-12-25): what has been given back on a paid invoice. Null for
// nothing, or when Autumn doesn't say.
const refundOf = (i: AutumnBillingCustomer['invoices'][number]) => {
  const minor = Math.round((i.refunded_amount ?? 0) * 100);
  if (i.status !== 'paid' || minor <= 0) return null;
  return { minor, full: minor >= Math.round((i.amount_paid || i.total) * 100) };
};

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40) || 'other';

// The payment method Autumn charges: the default one, or the only one.
const savedMethod = (customer: AutumnBillingCustomer) => {
  const methods = customer.payment_methods;
  const method = methods.find((m) => m.is_default) ?? (methods.length === 1 ? methods[0] : undefined);
  if (!method) return null;
  return {
    key: method.card
      ? `card:${slug(method.card.brand)}:${method.card.last4}`
      : `type:${slug(method.type)}`,
    card: method.card ? { brand: method.card.brand, last4: method.card.last4 } : null,
  };
};
// What a full refund covers: what they've paid since this plan started, not
// on one they had before. OURS (2026-12-24): or since this year of it began. A
// move to a bigger plan is a second payment, and goes back too; the next
// month's isn't. Oldest first. refunded: those already given back, left out.
// settled: that was all of them.
// Someone who changed from paying by the month paid for the year less a credit
// for the rest of that month, so as much of what they paid by the month goes back
// as well: all of it while the 14 days after their first payment last.
// minor: how much of each to refund.
type Invoice = AutumnBillingCustomer['invoices'][number];
const refundable = (
  invoices: Invoice[],
  row: { planId: string | null; planStartedAt: Date | null; periodEnd: Date | null; paidFrom: Date | null },
  refunded: (string | null)[]
) => {
  const { interval } = offerOf(row.planId);
  const minorOf = (i: Invoice) => Math.round(i.total * 100);
  const boughtIn = (i: Invoice) => i.plan_ids.map(findOffer).find((o) => o?.interval === interval);
  const since = +(row.planStartedAt ?? row.paidFrom ?? 0) - 5 * 60_000;
  const all = invoices
    .filter((i) => i.plan_ids.some(isOurPlan) && i.status === 'paid' && i.total > 0 && i.created_at >= since)
    .sort((a, b) => a.created_at - b.created_at);
  const yearFrom = interval === 'year' && row.periodEnd ? yearStart(row.periodEnd, all) : null;
  const paid = yearFrom ? all.filter((i) => i.created_at >= yearFrom && boughtIn(i)) : all;
  const covered = paid.filter((i) => +dayjs.utc(paid[0].created_at).add(1, interval).subtract(1, 'hour') > i.created_at);
  const payments = covered.map((i) => ({ ...i, minor: minorOf(i) }));
  const monthly = yearFrom && covered.length ? all.filter((i) => !boughtIn(i) && i.created_at < covered[0].created_at &&
    // a month paid for on the last day of a shorter one runs to the 31st
    +dayjs.utc(i.created_at).add(31, 'day').add(1, 'hour') > covered[0].created_at) : [];
  let credit = monthly.length ? boughtIn(covered[0])!.minor - minorOf(covered[0]) : 0;
  if (credit > 0 && refundEnds(new Date(all[0].created_at)) >= new Date()) credit = Infinity;
  for (const i of monthly.reverse()) {
    const minor = Math.min(credit, minorOf(i));
    if (minor > 0) payments.unshift({ ...i, minor });
    credit -= minor;
  }
  const left = payments.filter((i) => !refunded.includes(i.stripe_id));
  return { payments: left, settled: payments.length > 0 && !left.length };
};
const sumOf = (payments: { minor: number }[]) => payments.reduce((sum, { minor }) => sum + minor, 0);
// what it was when Autumn can't say: a plan they have moved up to since paying
// wasn't paid for in full, and one they moved to in the 14 days after their first
// payment wasn't all they paid, so then it isn't known. Nor is a year's with VAT,
// which our price leaves out.
const paidMinor = (
  row: { planId: string | null; paidPlanId: string | null; paidFrom: Date | null; movedAt: Date | null; planStartedAt: Date | null; trialEndsAt: Date | null }
) => {
  const first = row.trialEndsAt ?? row.planStartedAt;
  const moved = !!first && !!row.movedAt && row.movedAt > first && refundEnds(first) >= new Date();
  const { interval, minor } = offerOf(row.planId);
  if (interval === 'year' && pricingDisplay().vatRegistered) return null;
  return !moved && (row.paidPlanId ?? row.planId) === row.planId ? minor : null;
};
const CHANGED = 'Your payment details have changed. Check them below and try again.';
const SEVERAL_METHODS = 'You have more than one saved payment method and none is the default. Please get in touch and we’ll sort it out.';
const UNSURE = 'We didn’t get a clear answer from billing. Refresh this page in a minute and check your plan before you try again.';
// as Stripe counts it: whole days of 24 hours
const trialEnds = (from: Date) => new Date(+from + STANDARD_TRIAL_DAYS * 24 * 60 * 60_000);
const DATES_CHANGED = 'The dates have changed since you opened this page. Check them below and try again.';
const NOT_ON_SALE = 'That plan isn’t on sale at the moment.';
const PRICE_CHANGED = 'What you’d pay has changed since you opened this page. Check it below and try again.';
// The credit for the rest of a month goes down by the minute, so the most a year
// can cost is shown: what it is once this much more of the month has gone.
const PRICE_HOLDS = 60 * 60_000;
const SHORTEST_MONTH = 28 * 24 * 60 * 60_000;
const OFFER_CHANGED = 'What you can start has changed. Check the details below and try again.';

@Injectable()
export class AutumnSubscription {
  private readonly logger = new Logger('AutumnSubscription');
  // one change at a time per workspace in this process; Autumn refuses a
  // second plan for the same customer anyway
  private readonly busy = new Set<string>();

  constructor(
    private repository: AutumnRepository, private customers: AutumnCustomers,
    private plans: PlanService, private notices: AutumnNotices,
    private adResults: AdResultsService
  ) {}

  // Never throws for Autumn being away: shows the saved copy instead.
  async overview(organizationId: string, canManage: boolean, visitorCountry?: string): Promise<AutumnPlanView> {
    // OURS (2026-12-21): a workspace from before the move is brought in here
    // too (step 8), with its free trial carried over
    let row = (await this.repository.find(organizationId)) ?? (await this.repository.importLegacy(organizationId));
    // Just signed up: set it up now rather than at the next sweep.
    if (row?.state === 'pending' && (await this.customers.create(organizationId))) {
      row = await this.repository.find(organizationId);
    }
    if (!row || row.state !== 'ready') return this.view(organizationId, canManage, row?.state === 'pending' ? 'setting-up' : 'unavailable');
    try {
      const view = await this.fresh(organizationId, canManage);
      if (!view.country && visitorCountry && COUNTRIES.includes(visitorCountry)) view.country = visitorCountry;
      return view;
    } catch (e) {
      if (!(e instanceof AutumnUnavailable)) throw e;
      return this.saved(organizationId, canManage);
    }
  }

  // OURS (2026-12-28): whether they have still to start their first plan, from
  // our own copy. One without a copy (made before the move) or with a trial
  // carried over isn't counted. Nor is someone in another business too: a new
  // device may not have opened the one they mean to pay for.
  async neverStarted(organizationId: string, userId: string) {
    const row = await this.repository.find(organizationId);
    return !!row && row.state !== 'closed' && !row.planId && !row.planStartedAt && !row.carriedTrialEndsAt &&
      !(await this.repository.inOtherBusiness(userId, organizationId));
  }

  // No plan: Stripe's page, which starts the free trial with a card (charged
  // when the trial ends) or, once the trial is used, takes the payment.
  // paysWith: the payment method the owner was shown (AutumnPlanView), so a
  // card saved elsewhere since is never charged without them seeing it.
  // trial: whether the owner was shown the free trial or paying today, so
  // nobody shown one ever gets the other.
  // country: where they say they are. Kept, because tax depends on it.
  // dates: the ones they were shown (agreement.ts), so a page left open
  // overnight never starts a plan on other dates.
  // OURS (2026-12-24): planId: which plan; Standard by the month if not said.
  async start(
    organizationId: string, canManage: boolean, paysWith: string | null = null, trial = false, country: string | null = null, dates: string | null = null,
    planId: string = STANDARD_OFFER.id
  ) {
    return this.change(organizationId, canManage, async (customer, plan, stillListed) => {
      if (trialOnlyMode()) throw refused('Upgrading or changing plan isn’t available right now.');
      const offer = offersOnSale().find((o) => o.id === planId);
      if (!offer) throw refused(NOT_ON_SALE);
      if (!country || !COUNTRIES.includes(country)) throw refused('Choose your country, then try again.');
      if (closedCountries().includes(country)) throw refused(`We can’t offer ${offer.plan.name} in your country at the moment.`);
      if (stillListed) {
        // the screen already says there's no plan, but Autumn still lists the
        // old trial: nothing is bought on top of it
        await this.notClosing(organizationId);
        throw refused('Your free trial has just ended. Please wait a few minutes, then try again.');
      }
      return this.fenced(organizationId, async () => {
        const method = savedMethod(customer);
        if (plan.status === 'none') {
          const now = new Date();
          const ends = trial ? trialEnds(now) : null;
          if (dates !== agreedDates(now, ends, TRIAL_POSTS_PER_CHANNEL)) {
            // the same days, but not the limit on posts a trial has now
            throw refused(dates === agreedDates(now, ends) ? OFFER_CHANGED : DATES_CHANGED);
          }
          if ((method?.key ?? null) !== paysWith) throw refused(CHANGED);
          // several saved and none the default: the screen named none, and
          // Autumn might charge one of them
          if (!method && customer.payment_methods.length) throw refused(SEVERAL_METHODS);
          // OURS (2026-12-24): after a bigger plan has ended
          const { channels } = offer.plan.limits;
          const used = await this.plans.channelsUsed(organizationId);
          if (used > channels) {
            throw refused(`${offer.plan.name} includes ${channels} connected channels and you have ${used}. Remove ${used - channels} first${biggerPlansOnSale() ? ', or choose a bigger plan' : ''}.`);
          }
          const fingerprint = await this.offeredTrial(organizationId, customer);
          if (!!fingerprint !== trial || (fingerprint && !(await this.repository.claimTrial(organizationId, fingerprint)))) {
            throw refused(OFFER_CHANGED);
          }
          await this.repository.saveCountry(organizationId, country);
          if (trial) await this.repository.saveTrialPosts(organizationId, TRIAL_POSTS_PER_CHANNEL);
          // OURS (2026-12-24): our copy still has the plan that ended. Left there,
          // this one would be taken for a move from it, with its 14 days gone, or
          // as given up with it. So it has to be saved as ended, not only read as that.
          if ((await this.repository.find(organizationId))?.planId && ((await this.fresh(organizationId, canManage)).status !== 'none' ||
            (await this.repository.find(organizationId))?.status !== 'none')) {
            throw refused(OFFER_CHANGED);
          }
          await this.dropUnpaid(customer);
          const reply = await (trial ? autumn.startTrial : autumn.checkout)(
            organizationId, offer.id, appUrl('/plan?checkout=success')).catch((e) => {
            // Autumn may have charged a saved card before its answer was lost
            throw e instanceof AutumnUnavailable ? refused(UNSURE) : e;
          });
          if (!reply.payment_url && reply.required_action?.code === 'payment_processing') {
            throw refused('Your payment is being processed. Your plan updates here once it’s confirmed, so please don’t pay again.');
          }
          if (!reply.payment_url && reply.required_action) {
            throw refused('Your card couldn’t be charged. Update it on your billing page, then try again.');
          }
          // OURS (2026-12-28): never throws
          if (reply.payment_url) await this.adResults.cardPageOpened(organizationId);
          return reply.payment_url ?? undefined;
        }
        if (plan.status === 'trialing') throw refused('Your free trial is already running.');
        if (plan.status === 'canceling') throw refused('Your plan is set to end. Keep it instead.');
        if (plan.status === 'past_due') throw refused('Your last payment didn’t go through. Update your card on your billing page.');
        throw refused(`You already have ${offerOf(plan.planId).plan.name}.`);
      });
    });
  }

  // Ends the plan when its period (or the trial) ends, also when the last
  // payment failed. OURS (2026-12-28): or now, when that payment is one a full
  // refund would cover (customers.ts, endUnpaid).
  // endsNow: whether they were told so.
  async cancel(organizationId: string, canManage: boolean, endsNow = false) {
    return this.change(organizationId, canManage, async (customer, plan, _stillListed, row) => {
      if (plan.status === 'none') throw refused('There’s no plan to cancel.');
      if (row && samePlan(plan, row) && unpaidStart(plan, row, customer.invoices)) {
        if (!(await this.customers.endUnpaid(organizationId, plan, new Date(), row, customer))) throw await this.notEnded(organizationId);
        return undefined;
      }
      if (endsNow) throw refused(CHANGED_PLAN);
      if (plan.ending) throw refused('Your plan is already set to end.');
      await autumn.stop(organizationId, plan).catch(async (e) => {
        // the move they had booked may be gone although the plan isn't stopped
        if (!(await this.movedBack(organizationId, plan))) throw e;
        throw refused(`We’ve taken back your move to ${offerOf(plan.nextPlanId).plan.name}, but couldn’t cancel your plan just now. Please try again in a minute.`);
      });
      return undefined;
    });
  }

  // OURS (2026-12-23): cancels within 14 days of the first payment, or of one
  // for a year, for a full refund. The request counts from the moment it's made, so it is recorded
  // even when Autumn can't be reached: new work stops, the renewal is stopped
  // if it can be, and a person refunds the payment and ends the plan in Stripe
  // (ours/docs/autumn-billing.md, "A full refund in the first 14 days").
  // Nothing here moves money.
  async refund(organizationId: string, canManage: boolean): Promise<AutumnPlanView> {
    if (!canManage) throw new HttpException('Only an admin of your team can change the plan.', 403);
    if (this.busy.has(organizationId)) throw refused('We’re already changing your plan. Please wait a moment.');
    this.busy.add(organizationId);
    try {
      const row = await this.repository.find(organizationId);
      const askedAt = new Date();
      if (row?.state === 'ready' && row.status !== 'none' && row.refundAskedAt) throw refused(owesRefund(row) ? REFUND_ASKED : ENDED);
      if (row?.state !== 'ready' || row.status === 'none' || !row.paidFrom || refundEnds(row.paidFrom) < askedAt) {
        throw refused(`A full refund is only for the 14 days after ${offerOf(row?.planId).interval === 'year' ? 'you pay for a year' : 'your first payment'}.`);
      }
      const { paidFrom } = row;
      if (await this.repository.reversalHold(organizationId, row.planStartedAt)) {
        throw refused(REFUNDED);
      }
      let customer: AutumnBillingCustomer | undefined;
      let plan: AutumnPlanState | undefined;
      try {
        customer = await autumn.billingCustomer(organizationId);
        plan = withTrialEnd(planState(customer, +askedAt), row, askedAt);
      } catch {
        // it still counts: the next read stops the renewal (customers.ts)
      }
      if (plan?.status === 'none') throw refused(ENDED);
      // another plan than the one we saved, whose payment is another one too
      if (customer && plan && !samePlan(plan, row)) {
        await this.fresh(organizationId, canManage, { customer, readAt: askedAt });
        throw refused(CHANGED_PLAN);
      }
      // OURS (2026-12-28): it was read as paid before it failed
      if (customer && plan && unpaidStart(plan, row, customer.invoices)) {
        if (!(await this.customers.endUnpaid(organizationId, plan, askedAt, row, customer))) throw await this.notEnded(organizationId);
        return await this.latest(organizationId, canManage);
      }
      const offer = offerOf(plan?.planId ?? row.planId);
      const { payments, settled } = refundable(
        customer?.invoices ?? [], { ...row, planId: offer.id }, await this.repository.refundedInvoices(organizationId));
      if (settled) throw refused(REFUNDED);
      const currency = (payments[0]?.currency || row.currency || DEFAULT_CURRENCY).toUpperCase();
      const amount = payments.length ? sumOf(payments) : paidMinor(row);
      // Support first, once for each payment to refund (a move up is a second
      // one, and so is the month before a change to paying by the year): if the rest fails, a person still refunds it and the owner can ask again.
      for (const payment of payments.length ? payments : [undefined]) {
        await this.plans.noteReview(AUTUMN_PROVIDER, {
          orgId: organizationId, externalId: organizationId, kind: 'refund-asked',
          reference: `asked_${organizationId}_${+paidFrom}${payment ? `_${payment.stripe_id}` : ''}`, reason: 'within-14-days', invoiceId: payment?.stripe_id,
          amount: payment?.minor ?? amount ?? undefined, currency: currency.toLowerCase(), advice: 'refund-in-full',
        });
      }
      // one that is still unpaid may be paid at any moment, and then goes back too (customers.ts, settle)
      if (customer) await this.customers.noteUnpaid(organizationId, { startedAt: row.planStartedAt }, customer.invoices);
      if (!(await this.repository.askRefund(organizationId, paidFrom, askedAt))) throw refused(REFUND_ASKED);
      if (plan && !plan.ending) {
        await autumn.stop(organizationId, plan).catch(() => undefined);
      }
      await this.notices.refundAsked(organizationId, askedAt, currency, offer, amount);
      // a later payment that hasn't gone through is voided as it is read (customers.ts, keep)
      return await this.latest(organizationId, canManage);
    } finally {
      this.busy.delete(organizationId);
    }
  }

  // OURS (2026-12-28): why a plan whose payment hadn't gone through wasn't ended
  // now: it was already, or that payment has just gone through.
  private async notEnded(organizationId: string) {
    const row = await this.repository.find(organizationId);
    return refused(!row?.refundAskedAt ? CHANGED_PLAN : owesRefund(row) ? REFUND_ASKED : ENDED);
  }

  // OURS (2026-12-24): what moving to another plan would cost, and when.
  // Changes nothing. A bigger plan paid at the same interval starts today, for
  // the difference in price until the period ends. So does paying by the year,
  // for the year less the rest of the month paid for. Any other move waits until
  // the period ends and costs nothing today. None during a free trial: Autumn ends the trial and bills the old plan as
  // soon as a move is booked (24/12/2026).
  async quoteMove(organizationId: string, canManage: boolean, planId: string): Promise<AutumnMove> {
    if (!canManage) throw new HttpException('Only an admin of your team can change the plan.', 403);
    const row = await this.repository.find(organizationId);
    if (row?.state !== 'ready') throw refused('Billing is still being set up. Please try again in a minute.');
    const readAt = new Date();
    const customer = await autumn.billingCustomer(organizationId);
    return (await this.quote(organizationId, settledPlan(row, withTrialEnd(planState(customer, +readAt), row, readAt), readAt), planId)).quote;
  }

  // shown: what they were shown (quoteMove). Nothing is taken when it would now
  // cost more, or happen on another day.
  async move(
    organizationId: string, canManage: boolean, planId: string, paysWith: string | null, shown: { today: number | null; on: string | null }
  ) {
    return this.change(organizationId, canManage, (customer, plan) =>
      this.fenced(organizationId, async () => {
        // what can't be done is refused here, before an invoice is voided: it
        // could be for a renewal that failed
        let { quote, when, taken } = await this.quote(organizationId, plan, planId);
        const method = savedMethod(customer);
        if (quote.today !== null && (method?.key ?? null) !== paysWith) throw refused(CHANGED);
        // as when starting: Autumn might charge one the screen didn't name
        if (quote.today !== null && !method && customer.payment_methods.length) throw refused(SEVERAL_METHODS);
        // Autumn works out another price while a declined try's invoice is
        // still open (24/12/2026), so what counts is the one after it's void
        if (await this.dropUnpaid(customer)) ({ quote, when, taken } = await this.quote(organizationId, plan, planId));
        if ((quote.today === null) !== (shown.today === null) || quote.on !== shown.on || taken > (shown.today ?? 0)) {
          throw refused(PRICE_CHANGED);
        }
        const reply = await autumn.move(
          organizationId, planId, when, appUrl('/plan?checkout=success')).catch((e) => {
          throw e instanceof AutumnUnavailable ? refused(UNSURE) : e;
        });
        if (!reply.payment_url && reply.required_action?.code === 'payment_processing') {
          throw refused('Your payment is being processed. Your plan updates here once it’s confirmed, so please don’t pay again.');
        }
        if (!reply.payment_url && reply.required_action) {
          throw refused('Your card couldn’t be charged, so your plan hasn’t changed. Update it on your billing page, then try again.');
        }
        return reply.payment_url ?? undefined;
      }));
  }

  // Takes back a move that hasn't happened yet.
  async stay(organizationId: string, canManage: boolean) {
    return this.change(organizationId, canManage, async (_customer, plan) => {
      if (!plan.nextPlanId || !plan.planId) throw refused('You haven’t asked to move to another plan.');
      return this.fenced(organizationId, async () => {
        try {
          await autumn.cancel(organizationId, plan.planId!, 'uncancel');
        } catch (e) {
          // taken back all the same when only the answer was lost
          if (await this.movedBack(organizationId, plan)) return undefined;
          throw e;
        }
        await this.notices.stayed(organizationId, plan, plan.periodEnd ?? plan.trialEndsAt);
        return undefined;
      });
    });
  }

  // OURS (2026-12-24): after a change that failed: whether the move they had
  // booked is gone and their plan carries on. Then they're told, because the
  // last email said they would move. Never throws.
  private async movedBack(organizationId: string, before: AutumnPlanState) {
    if (!before.nextPlanId) return false;
    const plan = await autumn.billingCustomer(organizationId).then((customer) => planState(customer, Date.now())).catch(() => null);
    if (!plan || plan.planId !== before.planId || plan.nextPlanId || plan.ending || !['active', 'trialing'].includes(plan.status)) return false;
    await this.notices.stayed(organizationId, before, before.periodEnd ?? before.trialEndsAt);
    return true;
  }

  // OURS (2026-12-24): a try whose card was declined leaves an invoice that can
  // still be paid on Stripe's page, until Autumn voids it about ten minutes later.
  // It goes before the next try, or they could pay for both. One that can't be
  // voided may have been paid just now, so nothing more is taken.
  // Returns whether there was one.
  private async dropUnpaid({ invoices }: AutumnBillingCustomer) {
    const open = invoices.filter((i) => i.status === 'open' && i.plan_ids.some(isOurPlan) && +dayjs(i.created_at).add(1, 'day') > Date.now());
    for (const { id } of open) {
      if (!id) throw refused(UNSURE);
      await autumn.voidInvoice(id).catch(() => {
        throw refused(UNSURE);
      });
    }
    return open.length > 0;
  }

  // taken: what Autumn would take right now, in minor units
  private async quote(organizationId: string, plan: AutumnPlanState, planId: string) {
    const to = offersOnSale().find((o) => o.id === planId);
    if (trialOnlyMode() || !to) throw refused(NOT_ON_SALE);
    if (plan.status === 'none' || !plan.planId) throw refused('You don’t have a plan to change. Refresh this page to see what you can start.');
    const from = offerOf(plan.planId);
    if (inTrialPeriod(plan)) {
      throw refused(plan.trialEndsAt! > new Date()
        ? `You can change plan once your free trial ends on ${planDate(plan.trialEndsAt!)}.`
        : 'Your free trial has just ended. Please wait a few minutes, then try again.');
    }
    if (from === to) throw refused(`You already have ${to.plan.name}, paid by the ${to.interval}.`);
    if (plan.ending) throw refused('Your plan is set to end. Keep it first, then change it.');
    if (plan.status === 'past_due') throw refused('Your last payment didn’t go through. Update your card on your billing page.');
    const booked = offerOf(plan.nextPlanId);
    if (plan.nextPlanId) throw refused(`You’ve already asked to move to ${booked.plan.name}, paid by the ${booked.interval}. Take that back first.`);
    const row = await this.repository.find(organizationId);
    const asked = samePlan(plan, row);
    if (asked?.refundAskedAt) throw refused(owesRefund(asked) ? REFUND_ASKED : ENDED);
    if (await this.repository.reversalHold(organizationId, plan.startedAt ?? row?.planStartedAt, true)) {
      throw refused('After a refund or a payment dispute your plan can’t be changed this way. Please get in touch and we’ll sort it out.');
    }
    const { channels } = to.plan.limits;
    const used = channels < from.plan.limits.channels ? await this.plans.channelsUsed(organizationId) : 0;
    if (used > channels) {
      throw refused(`${to.plan.name} includes ${channels} connected channels and you have ${used}. Remove ${used - channels} first, then change your plan.`);
    }
    const when = startsYear(from, to) ? 'year' as const : isMoveUp(from, to) ? 'now' as const : 'later' as const;
    const { total, currency: quotedIn, next_cycle: next } = await autumn.quoteMove(organizationId, to.id, when);
    const taken = Math.round(total * 100);
    const currency = quotedIn.toUpperCase();
    const renews = next ? new Date(next.starts_at) : null;
    // never take money for a move that waits, or give some back for a bigger
    // plan. A year is a whole one at its full price, less a month at the most.
    const right = when === 'later' ? taken === 0
      : when === 'now' ? taken >= 0 && taken <= to.minor
      : taken >= to.minor - from.minor && taken <= to.minor && Math.round((next?.total ?? 0) * 100) === to.minor &&
        !!renews && Math.abs(+renews - +dayjs.utc().add(1, 'year')) < PRICE_HOLDS;
    if (!right) {
      this.logger.error(`Moving ${organizationId} from ${from.id} to ${to.id} was priced at ${taken}, so it wasn’t offered.`);
      throw refused('We couldn’t work out what this change costs. Please get in touch and we’ll sort it out.');
    }
    const on = when === 'year' ? renews : plan.periodEnd ?? plan.trialEndsAt;
    const today = when === 'later' ? null
      : when === 'now' ? taken : Math.min(to.minor, taken + Math.ceil((from.minor * PRICE_HOLDS) / SHORTEST_MONTH));
    const quote: AutumnMove = { plan: to.id, today, currency, on: day(on), lines: moveAgreement({ from, to, today, on, currency }) };
    return { quote, when, taken };
  }

  // Takes a cancellation back before it happens.
  async resume(organizationId: string, canManage: boolean) {
    return this.change(organizationId, canManage, async (_customer, plan) => {
      if (!plan.ending) throw refused('Your plan isn’t set to end.');
      return this.fenced(organizationId, async () => {
        const row = await this.repository.find(organizationId);
        if (row?.refundAskedAt && samePlan(plan, row)) throw refused(owesRefund(row) ? REFUND_ASKED : ENDED);
        // set to end after a refund or a dispute (autumn/reversals.ts), also a
        // dispute on an earlier plan's payment, which ends this one too. Not a
        // refund they asked for on an earlier plan: they have bought this one since
        if (await this.repository.reversalHold(organizationId, plan.startedAt ?? row?.planStartedAt, true)) {
          throw refused('After a refund or a payment dispute your plan can’t be kept this way. Please get in touch and we’ll sort it out.');
        }
        await autumn.cancel(organizationId, plan.planId ?? STANDARD_OFFER.id, 'uncancel');
        return undefined;
      });
    });
  }

  // The key of the free trial this workspace may start, or null: one trial
  // per sign-up address, by Autumn's record and by ours (customers.ts).
  private async offeredTrial(organizationId: string, customer: AutumnCustomer) {
    if (customer.trials_used.some((t) => isOurPlan(t.plan_id))) return null;
    const owner = await this.repository.owner(organizationId);
    if (!owner) return null;
    const fingerprint = trialFingerprint(owner.email);
    return (await this.repository.trialOpen(organizationId, fingerprint)) ? fingerprint : null;
  }

  // OURS (2026-12-21): while an account closure holds the business, or once
  // it has closed, no plan is started or kept (step 8)
  private async notClosing(organizationId: string) {
    if (await this.repository.closure(organizationId)) {
      throw refused('This business is being closed with its owner’s account, so its plan can’t change.');
    }
  }

  // Starting or keeping a plan, fenced against account closure: the fence
  // is written first (closure reads it under the same row lock and waits,
  // ours/erasure/account.deletion.ts), then the closure is checked, so
  // either this sees the closure or the closure sees this. Let go of when
  // the work is done; it lapses by itself if the process stops.
  private async fenced(organizationId: string, work: () => Promise<string | undefined>) {
    // first without the fence, so a closure under way isn't held up by it
    await this.notClosing(organizationId);
    const until = await this.repository.fenceChange(organizationId);
    if (!until) throw refused('We’re already changing your plan. Please wait a moment.');
    try {
      await this.notClosing(organizationId);
      return await work();
    } finally {
      await this.repository.clearChange(organizationId, until).catch(() => undefined);
    }
  }

  // Stripe's billing page: cards, invoices and cancelling.
  async portal(organizationId: string, canManage: boolean) {
    if (!canManage) throw new HttpException('Only an admin of your team can manage billing.', 403);
    const row = await this.repository.find(organizationId);
    if (row?.state !== 'ready') throw refused('Billing is still being set up. Please try again in a minute.');
    // its "renew plan" would start the payments again
    if (row.refundAskedAt && row.status !== 'none') throw refused(owesRefund(row) ? REFUND_ASKED : ENDED);
    // cards and "keep my plan" are on Stripe's page too
    await this.notClosing(organizationId);
    return { url: await autumn.portal(organizationId, appUrl('/plan?billing=updated')) };
  }

  private async change(
    organizationId: string,
    canManage: boolean,
    // row: as it was before Autumn was read, so a payment saved since then is noticed
    work: (
      customer: AutumnBillingCustomer, plan: AutumnPlanState, stillListed: boolean, row: Awaited<ReturnType<AutumnRepository['find']>>
    ) => Promise<string | undefined>
  ): Promise<AutumnPlanView & { redirect?: string }> {
    if (!canManage) throw new HttpException('Only an admin of your team can change the plan.', 403);
    if (this.busy.has(organizationId)) throw refused('We’re already changing your plan. Please wait a moment.');
    this.busy.add(organizationId);
    try {
      const row = await this.repository.find(organizationId);
      if (row?.state !== 'ready') throw refused('Billing is still being set up. Please try again in a minute.');
      const readAt = new Date();
      const customer = await autumn.billingCustomer(organizationId);
      const plan = withTrialEnd(planState(customer, +readAt), row, readAt);
      const redirect = await work(customer, settledPlan(row, plan, readAt), carriedTrialOver(row, plan, readAt), row);
      // Off to Stripe: nothing has changed yet, so no second read.
      if (redirect) return { ...(await this.fresh(organizationId, canManage, { customer, readAt })), redirect };
      return await this.latest(organizationId, canManage);
    } finally {
      this.busy.delete(organizationId);
    }
  }

  // After a change that went through: only reading it back can fail.
  private async latest(organizationId: string, canManage: boolean) {
    try {
      return await this.fresh(organizationId, canManage);
    } catch (e) {
      if (!(e instanceof AutumnUnavailable)) throw e;
      return this.saved(organizationId, canManage);
    }
  }

  // Reads Autumn (unless just read) and saves the plan to the local copy.
  // Cards and invoices are only read for admins.
  private async fresh(
    organizationId: string, canManage: boolean, read?: { customer: AutumnBillingCustomer; readAt: Date }
  ): Promise<AutumnPlanView> {
    const readAt = read?.readAt ?? new Date();
    let customer: AutumnCustomer | AutumnBillingCustomer =
      read?.customer ?? (canManage ? await autumn.billingCustomer(organizationId) : await autumn.getCustomer(organizationId));
    const row = await this.repository.find(organizationId);
    const plan = await this.customers.keep(organizationId, settledPlan(row, withTrialEnd(planState(customer, +readAt), row, readAt), readAt), readAt, row);
    const view = this.view(organizationId, canManage, plan.status, plan);
    // this workspace's own trial: the list has others with the same sign-up address
    view.trialUsed = customer.trials_used.some(
      (t) => isOurPlan(t.plan_id) && (t.customer_id ?? organizationId) === organizationId);
    view.trialElsewhere = customer.trials_used.some(
      (t) => isOurPlan(t.plan_id) && !!t.customer_id && t.customer_id !== organizationId);
    if (plan.status === 'none' && (await this.offeredTrial(organizationId, customer))) view.trialOffer = STANDARD_TRIAL_DAYS;
    view.trialCharges = !row?.carriedTrialEndsAt;
    // read again: keep() has just saved a first payment
    Object.assign(view, await this.refundDays(organizationId, canManage));
    view.trialPosts = await this.trialPosts(organizationId);
    // what was just voided isn't due any more
    if (canManage && view.over && plan.status === 'past_due') customer = await autumn.billingCustomer(organizationId).catch(() => customer);
    view.country = canManage ? row?.country ?? null : null;
    if (plan.status === 'none' && canManage && view.salesOpen) {
      const agreement = (offer?: Offer) => planAgreement({
        starts: readAt, currency: view.price.currency, offer,
        firstPayment: view.trialOffer === null ? null : trialEnds(readAt), trialPosts: TRIAL_POSTS_PER_CHANNEL,
      });
      view.agreement = agreement();
      view.offers = view.offers.map((o) => ({ ...o, agreement: agreement(offerOf(o.id)) }));
    }
    if (canManage && 'payment_methods' in customer) {
      const method = savedMethod(customer);
      view.paysWith = method?.key ?? null;
      view.card = method?.card ?? null;
      view.endsNow = !view.over && unpaidStart(plan, row, customer.invoices);
      if (view.endsNow) Object.assign(view, { refundUntil: null, refundMinor: null });
      const now = view.refundUntil && (await this.repository.find(organizationId));
      if (now) {
        const { payments, settled } = refundable(customer.invoices, now, await this.repository.refundedInvoices(organizationId));
        if (settled) Object.assign(view, { refundUntil: null, refundMinor: null });
        else if (payments.length) view.refundMinor = sumOf(payments);
      }
      view.invoices = customer.invoices
        .filter((i) => i.plan_ids.some(isOurPlan) && i.status !== 'draft')
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, 24)
        .map((i) => ({
          id: i.stripe_id,
          date: day(new Date(i.created_at))!,
          minor: Math.round(i.total * 100),
          currency: i.currency.toUpperCase(),
          status: i.status,
          url: isBillingPage(i.hosted_invoice_url) ? i.hosted_invoice_url : null,
          refund: refundOf(i),
        }));
    }
    return view;
  }

  // The last saved copy, marked out of date: Autumn couldn't be reached.
  private async saved(organizationId: string, canManage: boolean): Promise<AutumnPlanView> {
    const row = await this.repository.find(organizationId);
    if (!row || row.state !== 'ready') return this.view(organizationId, canManage, row?.state === 'pending' ? 'setting-up' : 'unavailable');
    const plan = settledPlan(row, {
      planId: row.planId, status: row.status as AutumnPlanState['status'],
      ending: savedEnding(row), startedAt: row.planStartedAt, trialEndsAt: row.trialEndsAt,
      periodEnd: row.periodEnd, currency: row.currency,
      // with no plan, only kept to know it by (stillBooked)
      ...(row.status === 'none' ? { nextPlanId: null, nextStartsAt: null } : { nextPlanId: row.nextPlanId, nextStartsAt: row.nextStartsAt }),
      balances: (row.balances ?? {}) as AutumnPlanState['balances'],
    }, new Date());
    return {
      ...this.view(organizationId, canManage, plan.status, plan), current: false,
      trialUsed: !!row.trialFingerprint, trialCharges: !row.carriedTrialEndsAt, country: canManage ? row.country : null,
      ...(await this.refundDays(organizationId, canManage)), trialPosts: await this.trialPosts(organizationId),
    };
  }

  // How much of the running trial's limit on posts is used, from the saved row,
  // or null (access.ts).
  private async trialPosts(organizationId: string): Promise<AutumnPlanView['trialPosts']> {
    const row = await this.repository.find(organizationId);
    const trial = row && autumnPlan(row, new Date()).row.billedBy.trialPosts;
    return trial
      ? { used: await this.repository.usedSince(organizationId, features.postsScheduled, trial.since), limit: trial.limit }
      : null;
  }

  // The two dates about a full refund, and how much it is, from the saved row. Not offered on a
  // payment that has been refunded or disputed already.
  private async refundDays(organizationId: string, canManage: boolean): Promise<RefundDays> {
    const row = await this.repository.find(organizationId);
    const none: RefundDays = { refundUntil: null, refundMinor: null, refundBy: null, over: false };
    if (!row || row.status === 'none') return none;
    if (row.refundAskedAt) return { ...none, over: true, refundBy: owesRefund(row) ? day(daysAfter(row.refundAskedAt, REFUND_DAYS)) : null };
    // whether it covers an unpaid one takes the invoices, which only an admin's page reads
    if (!row.paidFrom || (!canManage && row.status === 'past_due')) return none;
    const until = refundEnds(row.paidFrom);
    const offered = until >= new Date() && !(await this.repository.reversalHold(organizationId, row.planStartedAt));
    return { ...none, refundUntil: offered ? day(until) : null, refundMinor: offered ? paidMinor(row) : null };
  }

  private view(
    organizationId: string, canManage: boolean, status: AutumnPlanStatus, plan?: AutumnPlanState
  ): AutumnPlanView {
    const { locale, vatRegistered, vatRate } = pricingDisplay();
    const offer = offerOf(plan?.planId);
    const next = plan?.nextPlanId ? offerOf(plan.nextPlanId) : null;
    const onSale = offersOnSale();
    let testPayments = false;
    try {
      testPayments = autumnKey().env === 'sandbox';
    } catch {
      // no usable key: nothing can be paid either way
    }
    return {
      organizationId,
      mode: 'autumn',
      canManage,
      testPayments,
      status,
      ending: plan?.ending ?? false,
      salesOpen: !trialOnlyMode(),
      current: true,
      // a trial that is over is no longer news, even if Autumn still lists it
      trialEndsAt: day(plan?.trialEndsAt && (status === 'trialing' || +plan.trialEndsAt > Date.now()) ? plan.trialEndsAt : null),
      // OURS (2026-12-24): an unpaid plan can still list the period it failed
      // in, which is neither when it ends nor when the next payment is
      periodEnd: day(plan?.periodEnd && (status !== 'past_due' || +plan.periodEnd > Date.now()) ? plan.periodEnd : null),
      trialUsed: false,
      trialElsewhere: false,
      trialOffer: null,
      trialCharges: true,
      trialPosts: null,
      agreement: null,
      country: null,
      closedCountries: closedCountries(),
      refundUntil: null,
      refundMinor: null,
      refundBy: null,
      over: false,
      endsNow: false,
      price: { minor: offer.minor, currency: (plan?.currency || DEFAULT_CURRENCY).toUpperCase() },
      planId: plan?.planId ?? null,
      planName: plan?.planId ? offer.plan.name : null,
      interval: offer.interval,
      next: next && {
        id: next.id, name: next.plan.name, interval: next.interval, minor: next.minor, channels: next.plan.limits.channels,
        on: day(plan!.nextStartsAt ?? plan!.periodEnd),
      },
      offers: onSale.length < 2 || trialOnlyMode() ? [] : onSale.map((o) => ({
        id: o.id, name: o.plan.name, interval: o.interval, minor: o.minor, channels: o.plan.limits.channels,
        teamMembers: !!o.plan.teamMembers && teamInvitesOn(), agreement: null,
      })),
      pricing: { locale, vatRegistered, vatRate },
      // with no plan yet, what Standard comes with
      channels: plan?.balances.channels?.granted ?? (status === 'none' ? offer.plan.limits.channels : null),
      photoPosts: isPhotoPostsEnabled(),
      paysWith: null,
      card: null,
      invoices: [],
    };
  }
}
