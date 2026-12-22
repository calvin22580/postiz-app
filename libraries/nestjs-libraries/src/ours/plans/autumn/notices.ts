// OURS (2026-12-22): tells a business when its plan changes by itself
// (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md, "Telling owners").
// A note in the bell each time, and an email to the owner when a trial or
// plan ends. Emails about payments and cards come from Stripe, never from here.
import { Injectable, Logger } from '@nestjs/common';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { AutumnRepository, PlanBefore } from './autumn.repository';
import type { AutumnPlanState } from './customers';

const EMAIL_TIMEOUT = 5000;
const DAY = 24 * 60 * 60 * 1000;

const planPage = () => `${(process.env.FRONTEND_URL || '').replace(/\/$/, '')}/plan`;

export type PlanNotice = { subject: string; lines: string[]; action: string; email: boolean };

// What to say when the saved plan moves from one status to another, or null.
// Things the owner did on the plan screen themselves need no note.
export function planNotice(before: PlanBefore, plan: Pick<AutumnPlanState, 'status'>): PlanNotice | null {
  if (plan.status === 'none' && before.status !== 'none') {
    // a plan that went on past its trial has a later period end (weeks later)
    const trial = !!before.trialEndsAt && (!before.periodEnd || +before.periodEnd < +before.trialEndsAt + DAY);
    const subject = trial ? 'Your free trial has ended' : 'Your Standard plan has ended';
    return {
      subject,
      lines: [
        `${subject}.`,
        'New scheduling and channel connections are paused. We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
      ],
      action: 'To carry on, choose Standard on Plan and usage:',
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
  if (plan.status === 'active' && before.status === 'trialing') {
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

  constructor(private repository: AutumnRepository, private notifications: NotificationService) {}

  // Never throws: the plan is already saved, and a webhook or the plan screen
  // may be waiting. Nothing is sent about a business that is closing or closed.
  async changed(organizationId: string, before: PlanBefore, plan: Pick<AutumnPlanState, 'status'>) {
    const notice = planNotice(before, plan);
    if (!notice) return;
    try {
      if (await this.repository.closure(organizationId)) return;
      await this.notifications.inAppNotification(
        organizationId, notice.subject, [...notice.lines, notice.action, planPage()].join(' '));
    } catch {
      this.logger.warn('Autumn notices: one could not be added to the bell.');
    }
    if (notice.email) await this.email(organizationId, notice);
  }

  private async email(organizationId: string, notice: PlanNotice) {
    let timer: NodeJS.Timeout | undefined;
    try {
      if (await this.repository.closure(organizationId)) return;
      const owner = await this.repository.owner(organizationId);
      if (!owner) return;
      await Promise.race([
        this.notifications.sendEmail(owner.email, notice.subject,
          notice.lines.map((line) => `<p>${line}</p>`).join('') +
            `<p>${notice.action} <a href="${planPage()}">${planPage()}</a></p>`),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, EMAIL_TIMEOUT); }),
      ]);
    } catch {
      this.logger.warn('Autumn notices: one email could not be queued.');
    } finally {
      clearTimeout(timer);
    }
  }
}
