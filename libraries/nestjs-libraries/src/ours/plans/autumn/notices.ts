// OURS (2026-12-22): tells a business when its plan changes by itself or is
// cancelled (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md, "Telling owners").
// A note in the bell each time, and an email to the owner when a trial or
// plan starts (with everything agreed to), ends, is kept or is cancelled (on the plan screen, on Stripe's page or by us
// after a refund or a dispute), when a payment fails and when money has gone back. The
// reminder before a payment comes from here too (remind); other emails about
// payments and cards come from Stripe.
import { Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { isPhotoPostsEnabled } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';
import { trialOnlyMode } from '../plans.config';
import { appPage, endedAnswer, losesTeam, MOVED_UP_REFUND, planDate, paymentReminder, planAgreement, planIncludes, planPage, PlanSection, priceOf, refundAnswer, refundNotice, failedNotice, refundedNotice } from './agreement';
import { EU_VAT } from './countries';
import { biggerPlansOnSale, isMoveUp, offerOf, Offer, startsYear } from './offers';
import { AutumnRepository, earlyReminder, firstPaid, firstPaidLate, inTrialPeriod, isNewPlan, movedPlan, paidSince, PlanMoment, reminderDays, reminderLead, reminderPayment, withTrialEnd } from './autumn.repository';

dayjs.extend(utc);

const EMAIL_TIMEOUT = 5000;
// The sweep waits for it. One still being sent when this runs out can go twice.
const DELIVERY_TIMEOUT = 10_000;

// sections: what follows in the email only
// mail: the email says this instead of what the bell says
export type PlanNotice = {
  subject: string; lines: string[]; action: string; email: boolean; sections?: PlanSection[];
  mail?: { subject: string; lines: string[]; action: string };
};
type PlanNow = PlanMoment & { currency?: string | null };
// OURS (2026-12-28): the payment that didn't go through, in minor units, and whether
// cancelling ends the plan with nothing to pay (customers.ts, unpaidStart). settled: it
// has gone through since, or they have cancelled, so there's nothing to tell. null: not known.
export type FailedPayment = { minor: number | null; currency?: string; endsNow: boolean; settled?: boolean } | null;

const pricedAt = (offer: Offer, plan: PlanNow) => priceOf(offer.minor, (plan.currency || 'gbp').toUpperCase());

// Not when something else is told instead (planNotice).
const failedNow = (before: PlanMoment, plan: PlanNow) => plan.status === 'past_due' && before.status !== 'past_due' &&
  !isNewPlan(before, plan) && !before.refundAskedAt && !!before.ending === !!plan.ending;

// What to say when the saved plan moves from one status to another, or null.
export function planNotice(before: PlanMoment, plan: PlanNow, now = new Date(), failed: FailedPayment = null): PlanNotice | null {
  // OURS (2026-12-24): the plan it is about: the last one, once it has ended
  const offer = offerOf(plan.planId ?? before.planId);
  const { name } = offer.plan;
  if (isNewPlan(before, plan)) {
    // the contract in writing, as soon as there is one (agreement.ts)
    // a payment has been tried, so the trial is over whatever its dates say
    const trial = plan.status !== 'past_due' && inTrialPeriod(plan);
    const { key, full } = planAgreement({
      starts: plan.startedAt ?? now, firstPayment: plan.trialEndsAt, currency: (plan.currency || 'gbp').toUpperCase(), emailed: true, offer,
    });
    const end = plan.periodEnd ?? plan.trialEndsAt;
    return {
      subject: trial ? `Your ${name} free trial has started` : `Your ${name} plan has started`,
      lines: [
        trial && !plan.ending
          ? `Your free trial of ${name} has started. Your first payment is on ${planDate(plan.trialEndsAt!)} unless you cancel before then.`
          : `Your ${trial ? `free trial of ${name}` : `${name} plan`} has started.`,
        // changed again before we first read it
        ...(plan.status === 'past_due' ? ['Your payment for it didn’t go through, so new scheduling and channel connections are paused.'] : []),
        ...(plan.ending ? [`It has also been cancelled, so it ends ${end ? `on ${planDate(end)}` : 'at the end of this period'} and won’t renew.`] : []),
        // where to start: the only email the owner gets then (ours/docs/go-live.md, D6)
        ...(plan.status !== 'past_due' ? [`${isPhotoPostsEnabled()
          ? 'Connect your channels, then turn photos of your work into posts, or write your own, and schedule them here'
          : 'Connect your channels and schedule posts here'}: ${appPage('/launches')}`] : []),
      ],
      action: 'See or cancel your plan on Plan and usage:',
      email: true,
      sections: [{ heading: 'What you’ve agreed to', lines: key }, ...full],
    };
  }
  // told when they asked (refunded): the plan was over then
  if (before.refundAskedAt) return null;
  if (plan.status === 'none' && before.status !== 'none') {
    const subject = inTrialPeriod(before) ? 'Your free trial has ended' : `Your ${name} plan has ended`;
    return {
      subject,
      lines: [
        `${subject}.`,
        'New scheduling and channel connections are paused. We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
      ],
      action: trialOnlyMode() ? 'See your plan on Plan and usage:' : `To carry on, choose ${biggerPlansOnSale() ? 'a plan' : 'Standard'} on Plan and usage:`,
      email: true,
    };
  }
  if (plan.ending && !before.ending) {
    const unpaid = plan.status === 'past_due';
    // a payment has been tried, so the trial is over whatever its dates say
    const trial = !unpaid && inTrialPeriod(plan);
    const end = plan.periodEnd ?? plan.trialEndsAt;
    const when = end ? `on ${planDate(end)}` : 'at the end of this period';
    return {
      subject: `Your ${name} plan has been cancelled`,
      lines: [
        `Your ${name} plan has been cancelled. ${trial ? 'Your free trial' : 'It'} ends ${when} and ${
          unpaid ? 'won’t renew.' : `you won’t be charged${trial ? '' : ' again'}.`}`,
        unpaid
          ? `Your last payment didn’t go through. It’s for the current ${offer.interval}, so we may still try to take it.`
          : 'After that, new scheduling and channel connections pause. We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
      ],
      action: 'See your plan on Plan and usage:',
      email: true,
    };
  }
  // OURS (2026-12-24): kept after it was cancelled, on the plan screen or on
  // Stripe's page. The last email said nothing more would be charged. Not for
  // a trial from before the move, which never is.
  if (before.ending && !plan.ending && !(before.carriedTrialEndsAt && inTrialPeriod(plan))) {
    const price = pricedAt(offer, plan);
    const unpaid = plan.status === 'past_due';
    // an unpaid plan can still show the period it failed in: no date then
    const until = plan.periodEnd ?? plan.trialEndsAt;
    const next = until && until > now ? until : null;
    const trial = !unpaid && inTrialPeriod(plan);
    return {
      subject: `Your ${name} plan is no longer cancelled`,
      lines: [
        `You’ve kept your ${name} plan, so it’s no longer cancelled.`,
        ...(unpaid ? ['Your last payment didn’t go through, so new scheduling and channel connections stay paused until it’s paid.'] : []),
        trial
          ? `Your free trial ends on ${planDate(plan.trialEndsAt!)}. ${price} is taken that day, and then every ${offer.interval} until you cancel.`
          : next
            ? `${unpaid ? 'Your next payment of ' : ''}${price} is taken on ${planDate(next)}, and then every ${offer.interval} until you cancel.`
            : `${price} is taken every ${offer.interval} until you cancel.`,
      ],
      action: 'See or cancel your plan on Plan and usage:',
      email: true,
    };
  }
  if (failedNow(before, plan)) {
    if (failed?.settled) return null;
    // the email is about carrying on or cancelling: not for one already cancelled
    const email = !plan.ending;
    return {
      subject: 'Your payment didn’t go through',
      lines: [`Your last payment for ${name} didn’t go through, so new scheduling and channel connections are paused.`],
      action: 'Check your card on Plan and usage:',
      email,
      ...(email && { mail: failedNotice({
        minor: failed?.minor ?? null, currency: (failed?.currency || plan.currency || 'gbp').toUpperCase(), offer, endsNow: failed && failed.endsNow,
      }) }),
    };
  }
  return moveNotice(before, plan, offer, now);
}

// OURS (2026-12-24): moving between our plans: done, or booked for later. When
// it is booked late, that email takes the place of a reminder (planDays), so it
// says all that one would.
function moveNotice(before: PlanMoment, plan: PlanNow, offer: Offer, now: Date): PlanNotice | null {
  if (plan.status === 'none' || plan.ending) return null;
  const { name, limits } = offer.plan;
  const on = plan.nextStartsAt ?? plan.periodEnd ?? plan.trialEndsAt;
  const charged = (to: Offer, date: Date | null) =>
    `${pricedAt(to, plan)} is taken ${date ? `on ${planDate(date)}, and then ` : ''}every ${to.interval} until you cancel.`;
  if (plan.nextPlanId && plan.nextPlanId !== before.nextPlanId) {
    const to = offerOf(plan.nextPlanId);
    const smaller = to.plan.limits.channels < limits.channels;
    const payment = plan.periodEnd;
    const late = payment && +payment - (earlyReminder(plan, before, payment, now) ?? reminderLead(plan)) <= +now;
    const reminder = late && paymentReminder({
      payment, first: false, currency: (plan.currency || 'gbp').toUpperCase(), monthlyFrom: plan.trialEndsAt ?? plan.startedAt ?? payment, now,
      offer: to, was: offer, paid: offerOf(before.paidPlanId ?? plan.planId),
    });
    return {
      subject: `${to.plan === offer.plan ? `You’re changing to paying for ${name} by the ${to.interval}` : `You’re moving to ${to.plan.name}`}${on ? ` on ${planDate(on)}` : ''}`,
      lines: [
        `You keep ${name}, paid by the ${offer.interval}, until then, and nothing has been taken today. After that you’re on ${to.plan.name}, paid by the ${to.interval}.`,
        // without its first line, which says what this email is about
        ...(reminder ? reminder.lines.slice(1) : [charged(to, on)]),
        `${to.plan.name} ${planIncludes(to.plan)}${
          smaller ? ` Until you move, you can’t connect more than ${to.plan.limits.channels}.` : ''}`,
        ...losesTeam(offer.plan, to.plan),
      ],
      action: 'You can take this back, or cancel your plan, on Plan and usage:',
      email: true,
    };
  }
  if (movedPlan(before, plan)) {
    // null: Autumn listed no plan just before it, so its name isn't known any more
    const from = before.planId ? offerOf(before.planId) : null;
    const same = from?.plan === offer.plan;
    // not a move back that a person made for them (autumn-billing.md)
    const today = !!from && before.nextPlanId !== plan.planId;
    return {
      subject: same ? `You now pay for ${name} by the ${offer.interval}` : `You’re now on ${name}`,
      lines: [
        `${same ? `You’ve changed from paying for ${name} by the ${from!.interval} to paying by the ${offer.interval}` : `You’ve moved ${from ? `from ${from.plan.name} ` : ''}to ${name}, paid by the ${offer.interval}`}. It ${planIncludes(offer.plan)}`,
        ...(today && isMoveUp(from!, offer) ? [`You paid the difference for the rest of the ${offer.interval} today. ${MOVED_UP_REFUND}`] : []),
        // its 14 days are in an email of their own (paidNotice)
        ...(today && startsYear(from!, offer) ? ['You paid for the year today, less the rest of the month you’d already paid for.'] : []),
        charged(offer, plan.periodEnd),
      ],
      action: 'See or cancel your plan on Plan and usage:',
      email: true,
    };
  }
  return null;
}

// OURS (2026-12-24): a move taken back on the plan screen. Said when they do it,
// not when the plan is read: cancelling takes a move back too, on its way.
export function stayNotice(plan: { planId: string | null; nextPlanId: string | null; currency?: string | null }, on: Date | null): PlanNotice {
  const offer = offerOf(plan.planId);
  const to = offerOf(plan.nextPlanId);
  const { name } = offer.plan;
  const same = to.plan === offer.plan;
  return {
    subject: same ? `Your ${name} plan stays paid by the ${offer.interval}` : `You’re staying on ${name}`,
    lines: [
      same ? `You’ve taken back your change, so ${name} stays paid by the ${offer.interval}.` : `You’ve taken back your move to ${to.plan.name}, so you stay on ${name}.`,
      `${priceOf(offer.minor, (plan.currency || 'gbp').toUpperCase())} is taken ${on ? `on ${planDate(on)}, and then ` : ''}every ${offer.interval} until you cancel.`,
    ],
    action: 'See or cancel your plan on Plan and usage:',
    email: true,
  };
}

// OURS (2026-12-23): the notice of the 14 days that start with the first
// payment after a free trial, or null. As well as anything planNotice says,
// because the law wants it whatever else changed: also for a plan cancelled by
// then. Once Stripe has moved it on to the first paid month, not at the
// trial's end, or later when that payment first failed.
// OURS (2026-12-24): each payment for a year starts 14 days of its own.
// OURS (2026-12-26): told again, with the right days, when that first payment
// failed after we had told them (firstPaidLate). Not when it was paid the same
// day: the days are the ones they were told.
export function paidNotice(before: PlanMoment, plan: PlanNow, now = new Date()): PlanNotice | null {
  const fresh = isNewPlan(before, plan);
  if (!fresh && before.refundAskedAt) return null;
  const later = !fresh && !!before.paidFrom;
  if (!later && !plan.trialEndsAt) return null;
  const paidFrom = later ? paidSince(plan, now, before) : firstPaid(plan, now, before);
  if (!paidFrom || (later && +paidFrom === +before.paidFrom!)) return null;
  if (later && before.status === 'past_due' && before.planId === plan.planId && planDate(paidFrom) === planDate(before.paidFrom!)) return null;
  const offer = offerOf(plan.planId);
  const { name } = offer.plan;
  // a move that was booked for the day this year began
  const began = plan.periodEnd && offer.interval === 'year' ? dayjs.utc(plan.periodEnd).subtract(1, 'year').toDate() : paidFrom;
  const moved = plan.movedAt && plan.periodEnd && +plan.movedAt > +dayjs.utc(plan.periodEnd).subtract(1, 'year').subtract(1, 'day');
  const after = !later || firstPaidLate(plan, now, before) ? 'trial' : moved || movedPlan(before, plan) ? 'move' : 'year';
  return {
    subject: after === 'year' ? `Your ${name} plan has renewed` : `Your ${name} plan has started`,
    lines: [
      after === 'year' ? `Your ${name} plan has renewed for another year.`
        : after === 'move' ? `Your first year of ${name} has started.`
        : `Your free trial has ended and the first ${offer.interval} of your ${name} plan has started.`,
    ],
    action: 'Your payments are on Plan and usage:',
    email: true,
    mail: refundNotice({ paidFrom, currency: (plan.currency || 'gbp').toUpperCase(), offer, after, began }),
  };
}

const emailBody = (notice: Pick<PlanNotice, 'lines' | 'action' | 'sections'>) =>
  notice.lines.map((line) => `<p>${line}</p>`).join('') +
  `<p>${notice.action} <a href="${planPage()}">${planPage()}</a></p>` +
  (notice.sections ?? []).map(({ heading, lines }) =>
    `<h2 style="font-size:17px;margin:24px 0 8px;">${heading}</h2>` +
      lines.map((line) => `<p style="margin:0 0 8px;">${line}</p>`).join('')).join('');

@Injectable()
export class AutumnNotices {
  private readonly logger = new Logger('AutumnNotices');

  constructor(
    private repository: AutumnRepository, private notifications: NotificationService, private emails: EmailService
  ) {}

  // Never throws: the plan is already saved, and a webhook or the plan screen
  // may be waiting. Nothing is sent about a business that is closing or closed.
  // readAt: when Autumn was read, so the days told are the days saved.
  // failed: read only when a payment has just failed.
  async changed(
    organizationId: string, before: PlanMoment, read: PlanNow, readAt = new Date(), failed: () => Promise<FailedPayment> = async () => null
  ) {
    // as it was saved (autumn.repository.ts)
    const plan = withTrialEnd(read, { ...before, planStartedAt: before.startedAt }, readAt);
    const about = failedNow(before, plan) && !plan.ending ? await failed().catch(() => null) : null;
    await this.tell(organizationId, () => planNotice(before, plan, readAt, about));
    await this.tell(organizationId, () => paidNotice(before, plan, readAt));
    if (isNewPlan(before, plan)) await this.abroad(organizationId, plan);
  }

  // OURS (2026-12-23): the answer to an owner who cancelled for a full refund.
  // Never throws: the request is already recorded, and support has been told.
  async refundAsked(organizationId: string, askedAt: Date, currency: string, offer?: Offer, paid?: number | null) {
    await this.tell(organizationId, () => ({ ...refundAnswer({ askedAt, currency, offer, paid }), email: true }));
  }

  // OURS (2026-12-28): or whose payment never went through, so nothing goes back.
  async endedUnpaid(organizationId: string, askedAt: Date, offer: Offer) {
    await this.tell(organizationId, () => ({ ...endedAnswer({ askedAt, offer }), email: true }));
  }

  // OURS (2026-12-28): once the money has gone back (reversals.ts). Never throws, as above.
  async refunded(organizationId: string, refund: { minor: number; of: number; currency: string }) {
    await this.tell(organizationId, () => ({ ...refundedNotice(refund), email: true }));
  }

  // OURS (2026-12-24): never throws, as above: the move is already taken back.
  async stayed(organizationId: string, plan: Parameters<typeof stayNotice>[0], on: Date | null) {
    await this.tell(organizationId, () => stayNotice(plan, on));
  }

  private async tell(organizationId: string, words: () => PlanNotice | null) {
    let notice: PlanNotice | null = null;
    try {
      notice = words();
      if (!notice) return;
      if (await this.repository.closure(organizationId)) return;
      await this.notifications.inAppNotification(
        organizationId, notice.subject, [...notice.lines, notice.action, planPage()].join(' '),
        // the kind of news it is on a phone: not a post that went out (it only
        // goes to the bell here, the email is our own)
        false, false, 'info');
    } catch {
      this.logger.warn('Autumn notices: one could not be added to the bell.');
    }
    if (notice?.email) await this.email(organizationId, notice);
  }

  // OURS (2026-12-23): the email before a payment, from the plan just saved.
  // Only for the worker that claimed it, which tries again later when it can't
  // go yet: the business is closing, has no owner, or the email wasn't
  // accepted (then this throws).
  async remind(organizationId: string) {
    const row = await this.repository.find(organizationId);
    const payment = row && reminderPayment(row, row);
    const left = payment ? +payment - Date.now() : 0;
    // OURS (2026-12-24): the earlier of the two before a payment for a year
    const early = payment && earlyReminder(row, row, payment, new Date());
    if (!payment || left <= 0 || left > (early ?? reminderLead(row)) || (await this.repository.closure(organizationId))) return;
    const owner = await this.repository.owner(organizationId);
    if (!owner) return;
    const notice = paymentReminder({
      payment, first: inTrialPeriod(row), currency: (row.currency || 'gbp').toUpperCase(),
      monthlyFrom: row.trialEndsAt ?? row.planStartedAt ?? payment,
      offer: offerOf(row.nextPlanId ?? row.planId), ...(row.nextPlanId && { was: offerOf(row.planId) }),
      paid: offerOf(row.paidPlanId ?? row.planId),
    });
    await this.deliver(owner.email, notice.subject, emailBody(notice));
    // after, not before: one that goes twice is better than one that never goes
    if (early) await this.repository.markEarlyReminded(organizationId, payment, row.reminderFrom, reminderLead(row));
    else await this.repository.markReminded(organizationId, payment, row.reminderFrom);
    const promised = reminderDays(row)[early ? 'early' : 'last'];
    if (left < promised.last * 24 * 60 * 60_000) {
      this.logger.warn(`Autumn notices: the payment reminder for ${organizationId} went out later than promised.`);
    }
  }

  // OURS (2026-12-23): tells us when a customer outside the UK starts, while
  // there's still time to sort out their country's tax before a trial's first
  // payment (ours/docs/autumn-billing.md, "Customers abroad").
  private async abroad(organizationId: string, plan: PlanNow) {
    try {
      if (await this.repository.closure(organizationId)) return;
      const country = (await this.repository.find(organizationId))?.country;
      if (!country || country === 'GB') return;
      const { name } = offerOf(plan.planId).plan;
      const first = planDate(plan.trialEndsAt ?? plan.startedAt ?? new Date());
      this.logger.warn(`Autumn notices: ${organizationId} started ${name} from ${country}; first payment ${first}.`);
      const to = (process.env.OURS_BILLING_REVIEW_EMAIL || '').trim();
      if (!to) return;
      await this.send(to, `New customer outside the UK: ${country}`,
        `<p>Organisation ${organizationId} has started ${name} from ${country}. First payment: ${first}.</p><p>${
          EU_VAT.includes(country)
            ? 'Unless they’re a business with a valid EU VAT number, EU VAT is due from the first payment.'
            : 'Check when that country starts taxing online services sold from abroad.'
        } What to do is in ours/docs/autumn-billing.md, under “Customers abroad”.</p>`);
    } catch {
      this.logger.warn('Autumn notices: one about a customer abroad could not be sent.');
    }
  }

  private async email(organizationId: string, notice: PlanNotice) {
    try {
      if (await this.repository.closure(organizationId)) return;
      const owner = await this.repository.owner(organizationId);
      if (!owner) return;
      await this.send(owner.email, notice.mail?.subject ?? notice.subject, emailBody(notice.mail ?? notice));
    } catch {
      this.logger.warn(`Autumn notices: one email could not be queued (${organizationId}: ${notice.subject}).`);
    }
  }

  // Throws when it can't be queued in time. What happens to it after that isn't known here.
  private async send(to: string, subject: string, html: string) {
    if (!(await this.inTime(this.emails.sendEmail(to, subject, html, 'top'), EMAIL_TIMEOUT))) {
      throw new Error('The sender isn’t connected');
    }
  }

  // Sent from here, not queued: throws unless the email provider has accepted
  // it, for one that has to be tried again until it has.
  private async deliver(to: string, subject: string, html: string) {
    if (!this.emails.hasProvider() || !(await this.inTime(this.emails.sendEmailSync(to, subject, html, undefined, true), DELIVERY_TIMEOUT))) {
      throw new Error('The email wasn’t accepted');
    }
  }

  private async inTime<T>(sending: Promise<T>, limit: number) {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([sending, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('It took too long')), limit); })]);
    } finally {
      clearTimeout(timer);
    }
  }
}
