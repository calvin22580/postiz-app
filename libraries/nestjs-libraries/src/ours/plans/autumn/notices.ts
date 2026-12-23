// OURS (2026-12-22): tells a business when its plan changes by itself or is
// cancelled (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md, "Telling owners").
// A note in the bell each time, and an email to the owner when a trial or
// plan starts (with everything agreed to), ends or is cancelled (on the plan screen, on Stripe's page or by us
// after a refund or a dispute). Emails about payments and cards come from
// Stripe, never from here.
import { Injectable, Logger } from '@nestjs/common';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { trialOnlyMode } from '../plans.config';
import { planDate, planAgreement, planPage, PlanSection } from './agreement';
import { AutumnRepository, inTrialPeriod, PlanMoment } from './autumn.repository';
import { STANDARD_TRIAL_DAYS } from './client';

const EMAIL_TIMEOUT = 5000;

// sections: what follows in the email only
export type PlanNotice = { subject: string; lines: string[]; action: string; email: boolean; sections?: PlanSection[] };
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
  // once Stripe has moved it on to the first paid month, not at the trial's end
  if (plan.status === 'active' && !inTrialPeriod(plan) && ['trialing', 'active'].includes(before.status) && inTrialPeriod(before)) {
    return {
      subject: 'Your Standard plan has started',
      lines: ['Your free trial has ended and your Standard plan has started.'],
      action: 'Your payments are on Plan and usage:',
      email: false,
    };
  }
  return null;
}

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
  }

  private async email(organizationId: string, notice: PlanNotice) {
    let timer: NodeJS.Timeout | undefined;
    try {
      if (await this.repository.closure(organizationId)) return;
      const owner = await this.repository.owner(organizationId);
      if (!owner) return;
      const queued = await Promise.race([
        this.emails.sendEmail(owner.email, notice.subject,
          notice.lines.map((line) => `<p>${line}</p>`).join('') +
            `<p>${notice.action} <a href="${planPage()}">${planPage()}</a></p>` +
            (notice.sections ?? []).map(({ heading, lines }) =>
              `<h2 style="font-size:17px;margin:24px 0 8px;">${heading}</h2>` +
                lines.map((line) => `<p style="margin:0 0 8px;">${line}</p>`).join('')).join(''), 'top'),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, EMAIL_TIMEOUT); }),
      ]);
      // the sender isn't connected
      if (!queued) this.logger.warn('Autumn notices: one email could not be queued.');
    } catch {
      this.logger.warn('Autumn notices: one email could not be queued.');
    } finally {
      clearTimeout(timer);
    }
  }
}
