// OURS (2026-12-22): tells a business when its plan changes by itself or is
// cancelled (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md, "Telling owners").
// A note in the bell each time, and an email to the owner when a trial or
// plan starts (with everything agreed to), ends, is kept or is cancelled (on the plan screen, on Stripe's page or by us
// after a refund or a dispute). The reminder before a payment comes from here
// too (remind); other emails about payments and cards come from Stripe.
import { Injectable, Logger } from '@nestjs/common';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { trialOnlyMode } from '../plans.config';
import { appPage, planDate, paymentReminder, planAgreement, planPage, PlanSection, refundAnswer, refundNotice, REMINDER_DAYS, standardPrice } from './agreement';
import { EU_VAT } from './countries';
import { AutumnRepository, firstPaid, inTrialPeriod, isNewPlan, PlanMoment, REMINDER_LEAD, reminderPayment, withTrialEnd } from './autumn.repository';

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

// What to say when the saved plan moves from one status to another, or null.
export function planNotice(before: PlanMoment, plan: PlanNow, now = new Date()): PlanNotice | null {
  if (isNewPlan(before, plan)) {
    // the contract in writing, as soon as there is one (agreement.ts)
    // a payment has been tried, so the trial is over whatever its dates say
    const trial = plan.status !== 'past_due' && inTrialPeriod(plan);
    const { key, full } = planAgreement({
      starts: plan.startedAt ?? now, firstPayment: plan.trialEndsAt, currency: (plan.currency || 'gbp').toUpperCase(), emailed: true,
    });
    const end = plan.periodEnd ?? plan.trialEndsAt;
    return {
      subject: trial ? 'Your Standard free trial has started' : 'Your Standard plan has started',
      lines: [
        trial && !plan.ending
          ? `Your free trial of Standard has started. Your first payment is on ${planDate(plan.trialEndsAt!)} unless you cancel before then.`
          : `Your ${trial ? 'free trial of Standard' : 'Standard plan'} has started.`,
        // changed again before we first read it
        ...(plan.status === 'past_due' ? ['Your payment for it didn’t go through, so new scheduling and channel connections are paused.'] : []),
        ...(plan.ending ? [`It has also been cancelled, so it ends ${end ? `on ${planDate(end)}` : 'at the end of this period'} and won’t renew.`] : []),
        // where to start: the only email the owner gets then (ours/docs/go-live.md, D6)
        ...(plan.status !== 'past_due' ? [`Connect your channels and schedule posts here: ${appPage('/launches')}`] : []),
      ],
      action: 'See or cancel your plan on Plan and usage:',
      email: true,
      sections: [{ heading: 'What you’ve agreed to', lines: key }, ...full],
    };
  }
  // told when they asked (refunded): the plan was over then
  if (before.refundAskedAt) return null;
  if (plan.status === 'none' && before.status !== 'none') {
    const subject = inTrialPeriod(before) ? 'Your free trial has ended' : 'Your Standard plan has ended';
    return {
      subject,
      lines: [
        `${subject}.`,
        'New scheduling and channel connections are paused. We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
      ],
      action: trialOnlyMode() ? 'See your plan on Plan and usage:' : 'To carry on, choose Standard on Plan and usage:',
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
      subject: 'Your Standard plan has been cancelled',
      lines: [
        `Your Standard plan has been cancelled. ${trial ? 'Your free trial' : 'It'} ends ${when} and ${
          unpaid ? 'won’t renew.' : `you won’t be charged${trial ? '' : ' again'}.`}`,
        unpaid
          ? 'Your last payment didn’t go through. It’s for the current month, so we may still try to take it.'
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
    const price = standardPrice((plan.currency || 'gbp').toUpperCase());
    const unpaid = plan.status === 'past_due';
    // an unpaid plan can still show the period it failed in: no date then
    const until = plan.periodEnd ?? plan.trialEndsAt;
    const next = until && until > now ? until : null;
    const trial = !unpaid && inTrialPeriod(plan);
    return {
      subject: 'Your Standard plan is no longer cancelled',
      lines: [
        'You’ve kept your Standard plan, so it’s no longer cancelled.',
        ...(unpaid ? ['Your last payment didn’t go through, so new scheduling and channel connections stay paused until it’s paid.'] : []),
        trial
          ? `Your free trial ends on ${planDate(plan.trialEndsAt!)}. ${price} is taken that day, and then every month until you cancel.`
          : next
            ? `${unpaid ? 'Your next payment of ' : ''}${price} is taken on ${planDate(next)}, and then every month until you cancel.`
            : `${price} is taken every month until you cancel.`,
      ],
      action: 'See or cancel your plan on Plan and usage:',
      email: true,
    };
  }
  if (plan.status === 'past_due' && before.status !== 'past_due') {
    return {
      subject: 'Your payment didn’t go through',
      lines: ['Your last payment for Standard didn’t go through, so new scheduling and channel connections are paused.'],
      action: 'Check your card on Plan and usage:',
      email: false,
    };
  }
  return null;
}

// OURS (2026-12-23): the notice of the 14 days that start with the first
// payment after a free trial, or null. As well as anything planNotice says,
// because the law wants it whatever else changed: also for a plan cancelled by
// then. Once Stripe has moved it on to the first paid month, not at the
// trial's end, or later when that payment first failed.
export function paidNotice(before: PlanMoment, plan: PlanNow, now = new Date()): PlanNotice | null {
  if (!plan.trialEndsAt || (!isNewPlan(before, plan) && (before.paidFrom || before.refundAskedAt))) return null;
  const paidFrom = firstPaid(plan, now, before);
  return paidFrom && {
    subject: 'Your Standard plan has started',
    lines: ['Your free trial has ended and the first month of your Standard plan has started.'],
    action: 'Your payments are on Plan and usage:',
    email: true,
    mail: refundNotice({ paidFrom, currency: (plan.currency || 'gbp').toUpperCase() }),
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
  async changed(organizationId: string, before: PlanMoment, read: PlanNow, readAt = new Date()) {
    // as it was saved (autumn.repository.ts)
    const plan = withTrialEnd(read, { planStartedAt: before.startedAt, trialEndsAt: before.trialEndsAt }, readAt);
    await this.tell(organizationId, () => planNotice(before, plan, readAt));
    await this.tell(organizationId, () => paidNotice(before, plan, readAt));
    if (isNewPlan(before, plan)) await this.abroad(organizationId, plan);
  }

  // OURS (2026-12-23): the answer to an owner who cancelled for a full refund.
  // Never throws: the request is already recorded, and support has been told.
  async refundAsked(organizationId: string, askedAt: Date, currency: string) {
    await this.tell(organizationId, () => ({ ...refundAnswer({ askedAt, currency }), email: true }));
  }

  private async tell(organizationId: string, words: () => PlanNotice | null) {
    let notice: PlanNotice | null = null;
    try {
      notice = words();
      if (!notice) return;
      if (await this.repository.closure(organizationId)) return;
      await this.notifications.inAppNotification(
        organizationId, notice.subject, [...notice.lines, notice.action, planPage()].join(' '));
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
    if (!payment || left <= 0 || left > REMINDER_LEAD || (await this.repository.closure(organizationId))) return;
    const owner = await this.repository.owner(organizationId);
    if (!owner) return;
    const notice = paymentReminder({
      payment, first: inTrialPeriod(row), currency: (row.currency || 'gbp').toUpperCase(),
      monthlyFrom: row.trialEndsAt ?? row.planStartedAt ?? payment,
    });
    await this.deliver(owner.email, notice.subject, emailBody(notice));
    // after, not before: one that goes twice is better than one that never goes
    await this.repository.markReminded(organizationId, payment, row.reminderFrom);
    if (left < REMINDER_DAYS.last * 24 * 60 * 60_000) {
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
      const first = planDate(plan.trialEndsAt ?? plan.startedAt ?? new Date());
      this.logger.warn(`Autumn notices: ${organizationId} started Standard from ${country}; first payment ${first}.`);
      const to = (process.env.OURS_BILLING_REVIEW_EMAIL || '').trim();
      if (!to) return;
      await this.send(to, `New customer outside the UK: ${country}`,
        `<p>Organisation ${organizationId} has started Standard from ${country}. First payment: ${first}.</p><p>${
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
