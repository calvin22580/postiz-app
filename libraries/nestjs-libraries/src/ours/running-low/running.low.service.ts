// OURS (2026-12-28): tells a business that its last scheduled post is about to
// go out, and twice more while nothing is scheduled (ours/docs/running-low.md):
// a note in the bell, and an email to the owner. Also counts its posts so far for Plan and usage.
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
import { savedEnding } from '../plans/autumn/access';
import { AutumnRepository } from '../plans/autumn/autumn.repository';
import { PlanService } from '../plans/plan.service';
import { autumnMode } from '../plans/plans.config';
import { platformName } from '../publishing/send.outcome';
import { addPostsPage, AGAIN_AFTER, DAY, HOURS, LAST_POST, LAST_POST_LIMIT, LOOK_BACK_DAYS, runningLowOn, STILL_EMPTY } from './running.low.config';
import { countMore, countPosts, RunningLowRepository, stillRepeats, TOLD } from './running.low.repository';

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

const button = () =>
  `<p style="margin:24px 0;"><a href="${escapeHtml(addPostsPage())}" style="display:inline-block;background:${brandColour()};color:#FFFFFF;` +
  'padding:12px 22px;border-radius:10px;font-weight:600;text-decoration:none;">Add more posts</a></p>';

// What comes after the last one: nothing, only what waits on a channel that
// doesn't work, or posts that repeat.
const AFTER = {
  nothing: 'Nothing is scheduled after that.',
  stuck: 'Nothing after that is on a channel that works.',
  repeats: 'After that, only your repeating posts go out.',
};

// Facts about their own posts only, no offer and nothing to buy: that is what
// keeps it a service message.
export const lastPostNotice = (at: Date, channels: Channel[], sent: number, after: keyof typeof AFTER = 'nothing') => {
  const when = dayjs(at).tz(captionTimezone());
  const date = when.format('DD/MM/YYYY');
  const names = [...new Set(channels.map((c) => `${platformName(c.providerIdentifier)} (${c.customName || c.name})`))];
  const on = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  const subject = `${after === 'repeats' ? TOLD.lastNew : TOLD.last}${date}`;
  return {
    subject,
    bell: `${subject} at ${when.format('HH:mm')} on ${on}. ${AFTER[after]} Add more posts: ${addPostsPage()}`,
    html:
      `<p>It goes out on ${when.format('dddd')} ${date} at ${when.format('HH:mm')} on ${escapeHtml(on)}. ${AFTER[after]}</p>` +
      (sent ? `<p>${sent === 1 ? '1 post has' : `${sent} posts have`} gone out in the last ${LOOK_BACK_DAYS} days.</p>` : '') +
      button(),
  };
};

export const stillEmptyNotice = (lastOut: Date) => {
  const facts = `Your last post went out on ${dayjs(lastOut).tz(captionTimezone()).format('DD/MM/YYYY')}. Nothing has been scheduled since.`;
  return { subject: TOLD.empty, bell: `${TOLD.empty}. ${facts} Add more posts: ${addPostsPage()}`, html: `<p>${facts}</p>${button()}` };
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
      sent: known ? countPosts(out) : 0, repeats, channels: new Set(out.map((post) => post.integrationId)).size, scheduled: countMore(out, scheduled),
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
      for (const look of ['dueSoon', 'goneQuiet'] as const) {
        for (let after = '', more = true; more; ) {
          const orgIds = await this._repository[look](now, after, BATCH);
          for (const orgId of orgIds) await this.visit(orgId);
          after = orgIds[orgIds.length - 1];
          more = orgIds.length === BATCH;
        }
      }
    } catch {
      this._logger.warn('Running low: the sweep stopped early; it runs again in half an hour.');
    }
  }

  // Never throws: one business that can't be read doesn't stop the next.
  async visit(orgId: string, now = new Date()) {
    try {
      if (!sendingTime(now) || (await this.told(orgId, now))) return;
      const notice = (await this.lastPost(orgId, now)) || (await this.stillEmpty(orgId, now));
      // looked for again once claimed: another container may just have told them
      if (!notice || !(await this._repository.claim(orgId)) || (await this.told(orgId, now))) return;
      await this._notifications.inAppNotification(orgId, notice.subject, notice.bell);
      await this.email(orgId, notice);
    } catch {
      this._logger.warn(`Running low: ${orgId} could not be told; it is looked at again in half an hour.`);
    }
  }

  // About their last post, when now is the time to say so.
  private async lastPost(orgId: string, now: Date) {
    const last = await this._repository.last(orgId);
    if (!last || +last.at < +now + LAST_POST.from || +last.at > +now + LAST_POST.until) return null;
    if (await this._repository.justAdded(orgId, now)) return null;
    if ((await this._repository.toldOfLast(orgId, new Date(+now - LAST_POST_LIMIT.within))) >= LAST_POST_LIMIT.times) return null;
    const since = new Date(+now - LOOK_BACK_DAYS * DAY);
    const [repeating, repeats, out] = await Promise.all([
      this._repository.repeating(orgId, now), this._repository.repeats(orgId), this._repository.goneOut(orgId, since),
    ]);
    // someone who leaves it to their repeating posts, with one other now and
    // then, isn't running out
    if (repeating && !out.length) return null;
    if (!out.length && !repeats.some(wentOut) && !(await this._repository.goneOut(orgId)).length) return null;
    if (!(await this.canPost(orgId, now, last.at)) || (await this._plans.closure(orgId))) return null;
    const known = !repeats.some((row) => row.publishedAt && row.publishedAt >= since);
    const after = repeating ? 'repeats' : (await this._repository.anyLater(orgId, last.at, now)) ? 'stuck' : 'nothing';
    return lastPostNotice(last.at, last.channels, known ? countPosts(out) : 0, after);
  }

  // Nothing went out for a week, or three, and nothing will.
  private async stillEmpty(orgId: string, now: Date) {
    const at = await this._repository.lastOut(orgId);
    const quiet = at ? +now - +at : 0;
    if (!at || !STILL_EMPTY.after.some((after) => quiet >= after && quiet <= after + STILL_EMPTY.latest)) return null;
    if (await this._repository.scheduledSince(orgId, at, now)) return null;
    // on any channel: the calendar shows those too
    if (await this._repository.repeating(orgId, now, {})) return null;
    if (!(await this._repository.hasChannel(orgId))) return null;
    if (!(await this.canPost(orgId, now)) || (await this._plans.closure(orgId)) || (await this.cancelled(orgId))) return null;
    return stillEmptyNotice(at);
  }

  private told(orgId: string, now: Date) {
    return this._repository.told(orgId, new Date(+now - AGAIN_AFTER));
  }

  // The calendar's own check (calendar.plan.guard.ts), now and when the last
  // post goes out: a cancelled plan may have ended by then. Only Autumn's copy
  // can be asked about later; other billing would say a renewal has lapsed.
  private async canPost(orgId: string, now: Date, last = now) {
    try {
      await this._plan.assertActive(orgId, now);
      if (autumnMode() && last !== now) await this._plan.assertActive(orgId, last);
      return true;
    } catch {
      return false;
    }
  }

  // Paid up until a day to come, and leaving then.
  private async cancelled(orgId: string) {
    const plan = autumnMode() && (await this._plans.find(orgId));
    return !!plan && savedEnding(plan);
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
