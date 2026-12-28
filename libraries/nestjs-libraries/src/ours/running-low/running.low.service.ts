// OURS (2026-12-28): tells a business that its last scheduled post is about to
// go out (ours/docs/running-low.md): a note in the bell, and an email to the
// owner. Also counts its posts so far for Plan and usage.
//
// A sweep every half an hour, in any container, beside the first week's. The
// note goes in the bell before the email goes, and is what stops a second one:
// a failed or half-done send can lose the email but never repeat it.
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { captionTimezone } from '../captions/caption.plan';
import { brandColour, escapeHtml } from '../email/email.layout';
import { AutumnRepository } from '../plans/autumn/autumn.repository';
import { PlanService } from '../plans/plan.service';
import { autumnMode } from '../plans/plans.config';
import { platformName } from '../publishing/send.outcome';
import { addPostsPage, AGAIN_AFTER, DAY, HOURS, LAST_POST, LOOK_BACK_DAYS, runningLowOn } from './running.low.config';
import { countPosts, RunningLowRepository, stillRepeats, TOLD } from './running.low.repository';

dayjs.extend(utc);
dayjs.extend(timezone);

const SWEEP = 30 * 60_000;
const SEND_TIMEOUT = 10_000;
const BATCH = 50;

type Channel = NonNullable<Awaited<ReturnType<RunningLowRepository['last']>>>['channels'][number];

// How often a repeating post went out isn't known, so it is never in a count.
const wentOut = (row: Awaited<ReturnType<RunningLowRepository['repeats']>>[number]) => !!(row.publishedAt || row.releaseId);

export const sendingTime = (now: Date) => {
  const hour = dayjs(now).tz(captionTimezone()).hour();
  return hour >= HOURS.from && hour < HOURS.until;
};

// Facts about their own posts only, no offer and nothing to buy: that is what
// keeps it a service message.
export const lastPostNotice = (at: Date, channels: Channel[], sent: number, later = false) => {
  const when = dayjs(at).tz(captionTimezone());
  const date = when.format('DD/MM/YYYY');
  const names = [...new Set(channels.map((c) => `${platformName(c.providerIdentifier)} (${c.customName || c.name})`))];
  const on = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  const last = later ? 'Nothing after that is on a channel that works.' : 'Nothing is scheduled after that.';
  return {
    subject: `${TOLD}${date}`,
    bell: `${TOLD}${date} at ${when.format('HH:mm')} on ${on}. ${last} Add more posts: ${addPostsPage()}`,
    html:
      `<p>It goes out on ${when.format('dddd')} ${date} at ${when.format('HH:mm')} on ${escapeHtml(on)}. ${last}</p>` +
      (sent ? `<p>${sent === 1 ? '1 post has' : `${sent} posts have`} gone out in the last ${LOOK_BACK_DAYS} days.</p>` : '') +
      `<p style="margin:24px 0;"><a href="${escapeHtml(addPostsPage())}" style="display:inline-block;background:${brandColour()};color:#FFFFFF;` +
      'padding:12px 22px;border-radius:10px;font-weight:600;text-decoration:none;">Add more posts</a></p>',
  };
};

@Injectable()
export class RunningLowService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly _logger = new Logger('RunningLow');
  private _timer?: NodeJS.Timeout;
  private _running?: Promise<void>;

  constructor(
    private _repository: RunningLowRepository,
    private _plan: PlanService,
    private _plans: AutumnRepository,
    private _notifications: NotificationService,
    private _mail: EmailService
  ) {}

  // For Plan and usage, whatever the setting says. `repeats`: say that they
  // aren't counted. One that went out and no longer repeats would make the
  // total too low without a word about it, so then there is no total.
  async soFar(orgId: string, now = new Date()) {
    const [out, scheduled, repeating] = await Promise.all([
      this._repository.goneOut(orgId), this._repository.scheduled(orgId, now), this._repository.repeats(orgId),
    ]);
    const repeats = repeating.some((row) => stillRepeats(row, now));
    const known = repeats || !repeating.some(wentOut);
    return {
      organizationId: orgId,
      sent: known ? countPosts(out) : 0, repeats, channels: new Set(out.map((post) => post.integrationId)).size, scheduled: countPosts(scheduled),
    };
  }

  onApplicationBootstrap() {
    if (!runningLowOn()) return;
    this._timer = setInterval(() => void this.sweep(), SWEEP);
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
      const now = new Date();
      if (!runningLowOn() || !sendingTime(now)) return;
      for (let after = '', more = true; more; ) {
        const orgIds = await this._repository.dueSoon(now, after, BATCH);
        for (const orgId of orgIds) await this.visit(orgId);
        after = orgIds[orgIds.length - 1];
        more = orgIds.length === BATCH;
      }
    } catch {
      this._logger.warn('Running low: the sweep stopped early; it runs again in half an hour.');
    }
  }

  // Never throws: one business that can't be read doesn't stop the next.
  async visit(orgId: string, now = new Date()) {
    try {
      const last = await this.due(orgId, now);
      // looked for again once claimed: another container may just have told them
      if (!last || !(await this._repository.claim(orgId)) || (await this.told(orgId, now))) return;
      const since = new Date(+now - LOOK_BACK_DAYS * DAY);
      const sent = countPosts(await this._repository.goneOut(orgId, since));
      const known = !(await this._repository.repeats(orgId)).some((row) => row.publishedAt && row.publishedAt >= since);
      const later = await this._repository.anyLater(orgId, last.at, now);
      const notice = lastPostNotice(last.at, last.channels, known ? sent : 0, later);
      await this._notifications.inAppNotification(orgId, notice.subject, notice.bell);
      await this.email(orgId, notice);
    } catch {
      this._logger.warn(`Running low: ${orgId} could not be told; it is looked at again in half an hour.`);
    }
  }

  // Their last post, when now is the time to say so.
  private async due(orgId: string, now: Date) {
    if (!sendingTime(now) || (await this.told(orgId, now))) return null;
    const last = await this._repository.last(orgId);
    if (!last || +last.at < +now + LAST_POST.from || +last.at > +now + LAST_POST.until) return null;
    if (await this._repository.looksAfterItself(orgId, now)) return null;
    if (!(await this._repository.goneOut(orgId)).length && !(await this._repository.repeats(orgId)).some(wentOut)) return null;
    if (!(await this.canPost(orgId, now, last.at)) || (await this._plans.closure(orgId))) return null;
    return last;
  }

  private told(orgId: string, now: Date) {
    return this._repository.told(orgId, new Date(+now - AGAIN_AFTER));
  }

  // The calendar's own check (calendar.plan.guard.ts), now and when the last
  // post goes out: a cancelled plan may have ended by then. Only Autumn's copy
  // can be asked about later; other billing would say a renewal has lapsed.
  private async canPost(orgId: string, now: Date, last: Date) {
    try {
      await this._plan.assertActive(orgId, now);
      if (autumnMode()) await this._plan.assertActive(orgId, last);
      return true;
    } catch {
      return false;
    }
  }

  // To the owner alone, once. Nothing about them is logged.
  private async email(orgId: string, { subject, html }: { subject: string; html: string }) {
    let timer: NodeJS.Timeout | undefined;
    try {
      if (!this._mail.hasProvider()) return;
      const owner = await this._plans.owner(orgId);
      if (!owner || !(await this._repository.wantsEmail(orgId, owner.id))) return;
      // in our frame (oursEmailLayout), whose last line links to the setting that stops these
      const accepted = await Promise.race([
        this._mail.sendEmailSync(owner.email, subject, html, undefined, true),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, SEND_TIMEOUT); }),
      ]);
      if (!accepted) throw new Error();
    } catch {
      this._logger.warn('Running low: one email could not be sent and is not tried again.');
    } finally {
      clearTimeout(timer);
    }
  }
}
