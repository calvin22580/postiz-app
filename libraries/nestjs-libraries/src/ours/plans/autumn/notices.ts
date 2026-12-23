// OURS (2026-12-22): tells a business when its plan changes by itself or is
// cancelled (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md, "Telling owners").
// A note in the bell each time, and an email to the owner when a trial or
// plan starts (with everything agreed to), ends or is cancelled (on the plan screen, on Stripe's page or by us
// after a refund or a dispute). The reminder before a payment comes from here
// too (remind); other emails about payments and cards come from Stripe.
import { Injectable, Logger } from '@nestjs/common';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { trialOnlyMode } from '../plans.config';
import { planDate, paymentReminder, planAgreement, planPage, PlanSection, refundAnswer, refundNotice, REMINDER_DAYS } from './agreement';
import { EEA, HOME } from './countries';
import { AutumnRepository, firstPaid, inTrialPeriod, PlanMoment, reminderPayment } from './autumn.repository';
import { STANDARD_TRIAL_DAYS } from './client';

const EMAIL_TIMEOUT = 5000;

// sections: what follows in the email only
// mail: the email says this instead of what the bell says
export type PlanNotice = {
  subject: string; lines: string[]; action: string; email: boolean; sections?: PlanSection[];
  mail?: { subject: string; lines: string[]; action: string };
};
type PlanNow = PlanMoment & { currency?: string | null };

// What to say when the saved plan moves from one status to another, or null.
// Keeping a plan on the plan screen needs no note.
export function planNotice(before: PlanMoment, plan: PlanNow, now = new Date()): PlanNotice | null {
  if (before.status === 'none' && (plan.status === 'trialing' || plan.status === 'active')) {
    // the contract in writing, as soon as there is one (agreement.ts)
    const firstPayment = inTrialPeriod(plan) ? plan.trialEndsAt : null;
    const { key, full } = planAgreement({
      starts: firstPayment ? new Date(+firstPayment - STANDARD_TRIAL_DAYS * 24 * 60 * 60_000) : now,
      firstPayment, currency: (plan.currency || 'gbp').toUpperCase(),
    });
    return {
      subject: firstPayment ? 'Your Standard free trial has started' : 'Your Standard plan has started',
      lines: [firstPayment
        ? `Your free trial of Standard has started. Your first payment is on ${planDate(firstPayment)} unless you cancel before then.`
        : 'Your Standard plan has started.'],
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
  if (plan.status === 'past_due' && before.status !== 'past_due') {
    return {
      subject: 'Your payment didn’t go through',
      lines: ['Your last payment for Standard didn’t go through, so new scheduling and channel connections are paused.'],
      action: 'Check your card on Plan and usage:',
      email: false,
    };
  }
  // its first payment: once Stripe has moved it on to the first paid month, not
  // at the trial's end, or later when that payment first failed
  const paidFrom = plan.status === 'active' && !before.paidFrom ? firstPaid(plan, now) : null;
  if (paidFrom) {
    return {
      subject: 'Your Standard plan has started',
      lines: ['Your free trial has ended and your Standard plan has started.'],
      action: 'Your payments are on Plan and usage:',
      email: true,
      mail: refundNotice({ paidFrom, currency: (plan.currency || 'gbp').toUpperCase() }),
    };
  }
  return null;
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
  async changed(organizationId: string, before: PlanMoment, plan: PlanNow) {
    let notice: PlanNotice | null = null;
    try {
      notice = planNotice(before, plan);
      if (!notice) return;
      if (await this.repository.closure(organizationId)) return;
      await this.notifications.inAppNotification(
        organizationId, notice.subject, [...notice.lines, notice.action, planPage()].join(' '));
    } catch {
      this.logger.warn('Autumn notices: one could not be added to the bell.');
    }
    if (notice?.email) await this.email(organizationId, notice);
    // only a plan that starts has sections
    if (notice?.sections) await this.abroad(organizationId, plan);
  }

  // OURS (2026-12-23): the answer to an owner who cancelled for a full refund.
  // Never throws: the request is already recorded, and support has been told.
  async refundAsked(organizationId: string, askedAt: Date, currency: string) {
    const notice = { ...refundAnswer({ askedAt, currency }), email: true };
    try {
      await this.notifications.inAppNotification(
        organizationId, notice.subject, [...notice.lines, notice.action, planPage()].join(' '));
    } catch {
      this.logger.warn('Autumn notices: one could not be added to the bell.');
    }
    await this.email(organizationId, notice);
  }

  // OURS (2026-12-23): the email before a payment, from the plan just saved.
  // False when it isn't sent (nothing is due, the business is closing, or it
  // has no owner). Throws when it couldn't be queued; it is then due again.
  async remind(organizationId: string) {
    const row = await this.repository.find(organizationId);
    const payment = row && reminderPayment(row, row);
    const left = payment ? +payment - Date.now() : 0;
    if (!row || !payment || left <= 0 || (await this.repository.closure(organizationId))) return false;
    const owner = await this.repository.owner(organizationId);
    if (!owner) return false;
    const notice = paymentReminder({ payment, first: inTrialPeriod(row), currency: (row.currency || 'gbp').toUpperCase() });
    if (!(await this.repository.markReminded(organizationId, row.reminderFrom, payment))) return true;
    try {
      await this.send(owner.email, notice.subject, emailBody(notice));
    } catch (e) {
      await this.repository.markReminded(organizationId, payment, row.reminderFrom);
      throw e;
    }
    if (left < REMINDER_DAYS.last * 24 * 60 * 60_000) {
      this.logger.warn(`Autumn notices: the payment reminder for ${organizationId} went out later than promised.`);
    }
    return true;
  }

  // OURS (2026-12-23): tells us when a customer outside the UK starts, while
  // there's still time to sort out their country's tax before a trial's first
  // payment (ours/docs/autumn-billing.md, "Customers abroad").
  private async abroad(organizationId: string, plan: PlanNow) {
    try {
      const country = (await this.repository.find(organizationId))?.country;
      if (!country || HOME.includes(country)) return;
      const first = inTrialPeriod(plan) && plan.trialEndsAt ? planDate(plan.trialEndsAt) : 'today';
      this.logger.warn(`Autumn notices: ${organizationId} started Standard from ${country}; first payment ${first}.`);
      const to = (process.env.OURS_BILLING_REVIEW_EMAIL || '').trim();
      if (!to) return;
      await this.send(to, `New customer outside the UK: ${country}`,
        `<p>Organisation ${organizationId} has started Standard from ${country}. First payment: ${first}.</p><p>${
          EEA.includes(country)
            ? 'Unless they’re a business with a valid EU VAT number, EU VAT is due from the first payment.'
            : 'Check whether that country taxes online services from the first sale.'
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
      this.logger.warn('Autumn notices: one email could not be queued.');
    }
  }

  // Throws when it can't be queued in time.
  private async send(to: string, subject: string, html: string) {
    let timer: NodeJS.Timeout | undefined;
    try {
      const queued = await Promise.race([
        this.emails.sendEmail(to, subject, html, 'top'),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, EMAIL_TIMEOUT); }),
      ]);
      if (!queued) throw new Error('The sender isn’t connected');
    } finally {
      clearTimeout(timer);
    }
  }
}
