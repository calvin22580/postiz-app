// OURS (2026-12-22): the emails of the guided first week. One welcome when
// the free trial starts (a service message: what they signed up for and where
// things are), and up to three reminders for an owner who asked for them.
//
// A sweep every minute, in any container, beside the Autumn one. Each email
// is marked as sent before it goes and is never tried again, so a slow or
// failed send can lose one but never repeat one.
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { OursFirstWeek } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { EmailInterface } from '@gitroom/nestjs-libraries/emails/email.interface';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { brandName } from '@gitroom/nestjs-libraries/ours/brand/brand';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { escapeHtml, oursEmailLayout } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { AutumnRepository } from '@gitroom/nestjs-libraries/ours/plans/autumn/autumn.repository';
import { offerOf } from '@gitroom/nestjs-libraries/ours/plans/autumn/offers';
import { DEFAULT_CURRENCY } from '@gitroom/nestjs-libraries/ours/plans/autumn/subscription';
import { pricingDisplay } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { DAY, firstWeekFrom, REMINDER_DAYS, reminderProvider, REMINDERS_END, welcomeEmailOn } from './first.week.config';
import { FirstWeekRepository } from './first.week.repository';
import { FirstWeekService, stopToken } from './first.week.service';

dayjs.extend(utc);
dayjs.extend(timezone);

const MINUTE = 60_000;
const SEND_TIMEOUT = 10_000;
// Stripe writes to the owner about 7 days before the first charge: reminders
// are finished by then.
const QUIET_BEFORE_TRIAL_END = 8 * DAY;

type Week = NonNullable<Awaited<ReturnType<FirstWeekService['current']>>>;

const link = (path: string, text: string) =>
  `<a href="${escapeHtml(process.env.FRONTEND_URL + path)}">${escapeHtml(text)}</a>`;
const date = (value: Date) => dayjs(value).tz(captionTimezone()).format('DD/MM/YYYY');

// "£29 a month", the amount Plan and usage shows (autumn.plan.tsx).
// OURS (2026-12-24): or what the plan they are trying costs, by the month or year
const planPrice = (currency: string | null, planId?: string | null) => {
  const { minor, interval } = offerOf(planId);
  const { locale, vatRegistered } = pricingDisplay();
  const price = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: (currency || DEFAULT_CURRENCY).toUpperCase(),
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
  return `${price}${vatRegistered ? ' + VAT' : ''} a ${interval}`;
};

// Facts only, no offer and nothing to buy: that is what keeps it a service
// message. It says what the card is charged and when, so nobody thinks the
// trial just stops. Only for a trial that will charge (see welcome() below).
export const welcomeEmail = (trialEndsAt: Date, currency: string | null, planId?: string | null) => ({
  subject: `Your ${brandName()} free trial has started`,
  html:
    `<p>Your free trial has started. It ends on ${date(trialEndsAt)}. We’ll then charge your card ${escapeHtml(planPrice(currency, planId))}, unless you cancel first on ${link('/plan', 'Plan and usage')}. You can change your card there too.</p>` +
    `<p>${link('/first-week', 'Your first week')} lists the steps from connecting a channel to your first post. Nothing is posted until you schedule it.</p>` +
    `<p>${link('/help.html', 'Help')} has short guides and how to reach us.</p>`,
});

const REMINDERS = {
  channel: {
    subject: 'Next step: connect your first channel',
    html: 'You asked us to remind you about your first post. The next step is connecting a channel, which takes a few minutes. The page shows what you need for each one before you start.',
    button: 'Connect a channel',
  },
  reconnect: {
    subject: 'Your channel needs you to sign in again',
    html: 'You asked us to remind you about your first post. Your channel can’t take posts at the moment. Usually signing in to it again puts that right. The page shows where.',
    button: 'Open your first week',
  },
  post: {
    subject: 'Next step: write your first post',
    html: 'You asked us to remind you about your first post. Your channel is connected, so the next step is writing it. There are starter posts to fill in if you’re not sure what to say.',
    button: 'Write your first post',
  },
  failed: {
    subject: 'Your first post needs a look',
    html: 'You asked us to remind you about your first post. The last one you scheduled didn’t go out, or we couldn’t confirm that it did. The page shows what to check before you schedule it again.',
    button: 'See what to check',
  },
};

export const reminderEmail = (step: keyof typeof REMINDERS, row: Pick<OursFirstWeek, 'id' | 'remindersAt'>) => {
  const { subject, html, button } = REMINDERS[step];
  const stop = stopToken(row.id);
  return {
    subject,
    html: `<p>${html}</p><p>${link('/first-week', button)}</p>`,
    footer:
      `You’re getting this because you asked for reminders on ${date(row.remindersAt!)}. There are three at most. ` +
      `${link('/stop-reminders.html?t=' + stop, 'Stop these reminders')}`,
    headers: {
      'List-Unsubscribe': `<${process.env.NEXT_PUBLIC_BACKEND_URL}/ours/stop-reminders?t=${stop}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
};

// How many reminders the owner should have had by now, or null when none may
// go: the wrong time of day, too soon after the last one (or after they said
// yes), or too close to the end of the trial. A day that was missed counts as
// had, so they never arrive in a bunch.
export const remindersDue = (
  row: Pick<OursFirstWeek, 'startedAt' | 'trialEndsAt' | 'remindersSent' | 'remindersAt' | 'lastReminderAt'>, now: Date
) => {
  if (!row.startedAt || !row.trialEndsAt || !row.remindersAt) return null;
  if (+now > +row.trialEndsAt - QUIET_BEFORE_TRIAL_END || +now >= +row.startedAt + REMINDERS_END * DAY) return null;
  const hour = dayjs(now).tz(captionTimezone()).hour();
  if (hour < 9 || hour >= 18) return null;
  if (+now - Math.max(+row.remindersAt, +(row.lastReminderAt ?? 0)) < DAY) return null;
  const due = REMINDER_DAYS.filter((day) => +now >= +row.startedAt! + day * DAY).length;
  return due > row.remindersSent ? due : null;
};

@Injectable()
export class FirstWeekEmails implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly _logger = new Logger('FirstWeekEmails');
  private _timer?: NodeJS.Timeout;
  private _running?: Promise<void>;

  constructor(
    private _repository: FirstWeekRepository,
    private _service: FirstWeekService,
    private _plans: AutumnRepository,
    private _mail: EmailService
  ) {}

  onApplicationBootstrap() {
    if (!firstWeekFrom()) return;
    this._timer = setInterval(() => void this.sweep(), MINUTE);
    this._timer.unref();
  }

  onModuleDestroy() {
    if (this._timer) clearInterval(this._timer);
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
      const from = firstWeekFrom();
      if (!from) return;
      for (const orgId of await this._repository.notEnrolled(new Date(Math.max(+from, Date.now() - 3 * DAY)))) {
        await this._repository.enrol(orgId);
      }
      for (const orgId of await this._repository.due()) {
        // tried again in half an hour if this container stops half-way
        if (await this._repository.claim(orgId, new Date(Date.now() + 30 * MINUTE))) await this.visit(orgId);
      }
    } catch {
      this._logger.warn('First week: the sweep stopped early; it runs again in a minute.');
    }
  }

  async visit(orgId: string, now = new Date()) {
    const week = await this._service.current(orgId, now);
    if (week && !week.row.leftAt && !(await this._plans.closure(orgId))) {
      await this.welcome(orgId, week, now);
      await this.remind(orgId, week, now);
    }
    await this._repository.update(orgId, { checkAt: week ? this.nextCheck(week, now) : null });
  }

  // Quick while the trial could start any minute, so the welcome is prompt.
  // Once a day for a while after they pay, so the report sees who leaves.
  private nextCheck({ row, over }: Week, now: Date) {
    if (row.leftAt && over) return null;
    if (row.paidAt) return +now < +row.paidAt + 60 * DAY ? new Date(+now + DAY) : null;
    if (row.startedAt) return new Date(+now + 30 * MINUTE);
    const age = +now - +row.createdAt;
    return age > 60 * DAY ? null : new Date(+now + (age < 2 * DAY ? 2 : 360) * MINUTE);
  }

  // Not once the trial is cancelled, and a trial from before the move, which
  // never charges, has no first week at all: what it says about the card is
  // true for everyone who gets it.
  private async welcome(orgId: string, { row, trial }: Week, now: Date) {
    if (!welcomeEmailOn() || !this._mail.hasProvider() || row.welcomeSentAt || !trial) return;
    // Switched on later, it doesn't greet people who have been here a while.
    if (!row.startedAt || !row.trialEndsAt || +now - +row.startedAt > 2 * DAY || row.trialEndsAt <= now) return;
    const owner = await this._plans.owner(orgId);
    if (!owner || !(await this._repository.claimWelcome(orgId, now))) return;
    await this.deliver(this._mail.emailService, owner.email, welcomeEmail(row.trialEndsAt, trial.currency, trial.nextPlanId ?? trial.planId));
  }

  private async remind(orgId: string, { row, next }: Week, now: Date) {
    const provider = reminderProvider();
    if (!provider || !row.reminders || row.remindersStoppedAt || row.dismissedAt || row.publishedAt || !next || next === 'wait') return;
    const due = remindersDue(row, now);
    if (due === null) return;
    // The yes belongs to a person: only them, and only while they own this.
    const owner = await this._plans.owner(orgId);
    if (!owner || owner.id !== row.remindersUserId) return;
    if (!(await this._repository.claimReminder(orgId, owner.id, row.remindersAt!, row.remindersSent, due, now))) return;
    await this.deliver(this._mail.selectProvider(provider), owner.email, reminderEmail(next, row));
  }

  // One attempt with a time limit. Nothing about the recipient is logged.
  private async deliver(
    provider: EmailInterface, to: string,
    email: { subject: string; html: string; footer?: string; headers?: Record<string, string> }
  ) {
    const env = process.env;
    const { subject, html, footer, headers } = email;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        provider.sendEmail(
          to,
          subject,
          oursEmailLayout({ subject, html, settingsUrl: `${env.FRONTEND_URL}/settings`, footer }) ??
            html + (footer ? `<p>${footer}</p>` : ''),
          env.EMAIL_FROM_NAME!,
          env.EMAIL_FROM_ADDRESS!,
          undefined,
          headers
        ),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, SEND_TIMEOUT); }),
      ]);
    } catch {
      this._logger.warn('First week: one email could not be sent and is not tried again.');
    } finally {
      clearTimeout(timer);
    }
  }
}
