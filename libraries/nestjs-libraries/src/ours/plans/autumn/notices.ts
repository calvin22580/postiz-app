// OURS (2026-12-22): tells a business when its plan changes by itself or is
// cancelled (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md, "Telling owners").
// A note in the bell each time, and an email to the owner when a trial or
// plan ends or is cancelled (on the plan screen, on Stripe's page or by us
// after a refund or a dispute). Emails about payments and cards come from
// Stripe, never from here.
import { Injectable, Logger } from '@nestjs/common';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { pricingDisplay, trialOnlyMode } from '../plans.config';
import { AutumnRepository, inTrialPeriod, PlanMoment } from './autumn.repository';

const EMAIL_TIMEOUT = 5000;

const planPage = () => `${(process.env.FRONTEND_URL || '').replace(/\/$/, '')}/plan`;

// A date in the configured locale and time zone (DD/MM/YYYY for en-GB), as
// formatDay in plan.service.ts, which can't be imported from here.
const planDate = (date: Date) =>
  new Intl.DateTimeFormat(pricingDisplay().locale, {
    timeZone: captionTimezone(), day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(date);

export type PlanNotice = { subject: string; lines: string[]; action: string; email: boolean };

// What to say when the saved plan moves from one status to another, or null.
// Starting or keeping a plan on the plan screen needs no note.
export function planNotice(before: PlanMoment, plan: PlanMoment): PlanNotice | null {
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
  async changed(organizationId: string, before: PlanMoment, plan: PlanMoment) {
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
            `<p>${notice.action} <a href="${planPage()}">${planPage()}</a></p>`, 'top'),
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
