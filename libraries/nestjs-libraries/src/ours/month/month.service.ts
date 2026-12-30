// OURS: hands-off months. Writing one runs in the background, like a week of
// captions: what the business has confirmed, the UK dates, its owner's photos
// and what they have shown us → a month maker (AI or demo) → saved as drafts waiting for
// approval. The posts are caption drafts, so the owner edits, turns down and
// approves them through CaptionService, and nothing is scheduled before that.
// Off unless OURS_MONTH=true.
import { HttpException, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { OursCaptionStatus, OursMonthStatus, Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { NotificationService } from '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { AiCallUsage, AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import {
  CAPTION_PLATFORMS,
  CaptionFact,
  captionTimezone,
  factsFromProfile,
  hasEnoughToWrite,
  LEARNED_FIELD,
  longDate,
  nextWeekStart,
  platformForProvider,
  toneFromProfile,
  weekPlatforms,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  ApprovedAhead,
  CaptionService,
  captionWriterName,
  MIN_LEAD_MS,
  storedFact,
} from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { GraphicService } from '@gitroom/nestjs-libraries/ours/graphics/graphic.service';
import { NO_GRAPHIC } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';
import { SeasonalService } from '@gitroom/nestjs-libraries/ours/seasonal/seasonal.service';
import { brandColour, escapeHtml } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { AutumnRepository } from '@gitroom/nestjs-libraries/ours/plans/autumn/autumn.repository';
import { AutumnCustomers } from '@gitroom/nestjs-libraries/ours/plans/autumn/customers';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { REJECT_REASONS } from '@gitroom/nestjs-libraries/ours/memory/brand.signal';
import { today } from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import { BusinessFactService } from '@gitroom/nestjs-libraries/ours/learning/business.fact.service';
import { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import { PhotoService } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import { PhotoPostsRepository } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.repository';
import { MonthDraft, MonthRepository, StoredMonth } from '@gitroom/nestjs-libraries/ours/month/month.repository';
import {
  cardsOf,
  dateOfDay,
  dayOfDate,
  firstWeekOnly,
  isMonthEnabled,
  Month,
  MONTH_DAYS,
  MONTH_KINDS,
  MONTH_MAX_PLATFORMS,
  MONTH_NEWS,
  MonthClash,
  MonthFact,
  MonthIdea,
  MonthNews,
  MonthPlatform,
  PICTURE_KEY,
  pieceKey,
  readBeforePayment,
  timeOfPost,
  timesFor,
  trialApprovesTo,
  VIDEO_KEY,
} from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { VideoNotReady } from '@gitroom/nestjs-libraries/ours/month/month.media.service';
import { MonthProblem } from '@gitroom/nestjs-libraries/ours/month/month.check';
import { doubtForOwner } from '@gitroom/nestjs-libraries/ours/month/checkers/anthropic.month.checker';
import { MonthMaker, MonthMakerError, MonthMakerOutput, MonthNewsOutput, MonthNewsWriter } from '@gitroom/nestjs-libraries/ours/month/makers/month.maker';
import { AnthropicMonthMaker } from '@gitroom/nestjs-libraries/ours/month/makers/anthropic.month.maker';
import { DemoMonthMaker } from '@gitroom/nestjs-libraries/ours/month/makers/demo.month.maker';

dayjs.extend(utc);
dayjs.extend(timezone);

export const MONTH_FEATURE = 'month';
export const MONTH_CHECK_FEATURE = 'month-check';
// A month takes minutes to write, not seconds.
const STALE_AFTER_MS = 45 * 60 * 1000;
// Each go at a month is paid for, so one that keeps failing stops here.
export const MONTH_ATTEMPTS = 3;
// Goes that failed count for a week, so a new start date on Monday doesn't
// bring three more at once.
const goesCountFrom = () => dayjs().subtract(7, 'day').toDate();
const goesUsed = (months: StoredMonth[]) =>
  months
    .filter((m) => m.status === OursMonthStatus.FAILED && m.startedAt > goesCountFrom())
    .reduce((sum, m) => sum + m.attempts, 0) >= MONTH_ATTEMPTS;
// The next month can be written this long before it starts: early enough to
// look through, late enough to know what is going on by then.
export const MONTH_WRITE_AHEAD_DAYS = 10;
// News takes a minute or two.
const NEWS_STALE_AFTER_MS = 10 * 60 * 1000;
const SWEEP_MS = 5 * 60 * 1000;
// how many sweeps try to schedule a post approved in a trial (an hour), before
// its owner is asked again
const AHEAD_TRIES = 12;
// how long a plan has to have been over before the yeses given ahead of it are
// let go: Autumn can list no plan for a moment
const PLAN_OVER_MS = 24 * 60 * 60 * 1000;
// not over a declined card, which can still be put right
const isOver = ({ status, row }: { status: string; row?: { billedBy?: { status: string } | null } }) =>
  status !== 'active' && status !== 'trial' && row?.billedBy?.status !== 'past_due';
// a check that broke off is tried once more, then the owner is told
const CLOSURE_TRIES = 2;
// how long the owner has to say yes to a post about it before it is due
const NEWS_LEAD_MINUTES = 60;
// what they told us within this many days before a month starts, it knows too
const NEWS_KNOWN_DAYS = 42;
const NEWS_ERROR = 'Something went wrong while we were working on this. Please tell us again.';
const WRITING_ERROR = 'Something went wrong while writing your month. Please try again.';
const NOTHING_SURE = 'We couldn’t write posts we were sure about. Add more detail to your profile and try again.';
const BUSINESS_SWITCHED =
  'You switched to another business in another tab or window, so nothing was started. Reload this page before making any changes.';
// how much of what the owner turned down, and how many earlier months, the
// maker is shown
const REFUSED_SHOWN = 20;
const MONTHS_SHOWN = 3;
// the last times photos were sent for photo posts, which the next month looks at
const PHOTO_POSTS_BACK = 10;

// The reminder that posts wait for a yes: once a month of posts, while the
// first of them is this many hours away, in these hours of the day. Not until
// the month has been left alone for a few hours (the owner may be on the
// screen), nor within a day of being told that the paid plan has started.
const REMIND = { from: 12, until: 48, quiet: 3, apart: 24, opens: 8, closes: 19 };
const isDaytime = () => {
  const hour = dayjs().tz(captionTimezone()).hour();
  return hour >= REMIND.opens && hour < REMIND.closes;
};
// The next month is offered once, a week before the last day of the one going
// out. Not after a few days more: the calendar is then about to say so itself.
const OFFER_NEXT = { fromDay: 20, untilDay: 24 };
const EMAIL_TIMEOUT_MS = 10_000;
// How the new payer's note starts, and what every reminder says about its
// month. They are also how an earlier one is found in the bell.
const PLAN_STARTED = 'Your paid plan has started, so';
const inYourMonth = (monthStart: string) => `in your month from ${dayjs(monthStart).format('DD/MM/YYYY')}`;
const runsUntil = (monthStart: string) =>
  `Your month from ${dayjs(monthStart).format('DD/MM/YYYY')} runs until ${dayjs(dateOfDay(monthStart, MONTH_DAYS - 1)).format('dddd DD/MM/YYYY')}.`;
// this month, as a later one may have been written by then
const monthPage = (id: string) => `${process.env.FRONTEND_URL}/month?month=${id}`;
const openMonth = (id: string) =>
  `<p style="margin:24px 0;"><a href="${escapeHtml(monthPage(id))}" style="display:inline-block;background:${brandColour()};color:#FFFFFF;` +
  'padding:12px 22px;border-radius:10px;font-weight:600;text-decoration:none;">Open your month</a></p>';

// a limit from the settings: 0 stops all spending, and only one that isn't
// set, or isn't a number, is left at what we chose
const limitUsd = (setting: string | undefined, otherwise: number) =>
  setting?.trim() && Number(setting) >= 0 ? Number(setting) : otherwise;
// the most one month may cost us, in US dollars
const monthBudgetUsd = () => limitUsd(process.env.OURS_MONTH_MAX_USD, 3);
// and one piece of news
const NEWS_BUDGET_USD = 1;
// The most one customer's months and news may cost us in four weeks, in US
// dollars. The £29 plan has no AI limit of its own, so this is what stops it:
// nothing starts unless all it may cost still fits. Two good months written
// inside four weeks, with all their news, stay well under it.
const customerBudgetUsd = () => limitUsd(process.env.OURS_MONTH_CUSTOMER_MAX_USD, 8);
const NO_ROOM = 'We’ve written as much for you as we can for now. Please get in touch and we’ll sort it out. You can still write your own posts in the calendar.';
// Whether the free trial comes with a month too, or it waits for the paid plan.
const isMonthInTrial = () => process.env.OURS_MONTH_IN_TRIAL === 'true';
const AFTER_TRIAL = 'You can have your month of posts written once your free trial has become a paid plan. Until then, you can write and schedule your own posts in the calendar.';

export const createMonthMaker = (budgetUsd = monthBudgetUsd()): MonthMaker & MonthNewsWriter =>
  captionWriterName() === 'anthropic'
    ? new AnthropicMonthMaker(undefined, undefined, undefined, budgetUsd)
    : new DemoMonthMaker();

const planOf = (month: StoredMonth) => month.plan as unknown as Month | null;
const newsOf = (month: StoredMonth) => month.news as unknown as MonthNews[];
// what the owner told us on this screen, without the closures from "What we've
// learned": those are facts, which posts get as they stand today
const ownNews = (month: StoredMonth) => newsOf(month).filter((n) => !n.closure);

// The owner's news as a fact, in their own words and with the day they said it,
// and the last day it holds when it has one.
const newsFact = (month: Pick<StoredMonth, 'monthStart'>, { id, text, at, forUs, trueUntil }: MonthNews, tz: string): MonthFact => ({
  id: `news.${month.monthStart}.${id}`,
  field: 'news',
  label: 'Your news',
  value: `Written by the owner on ${longDate(dayjs(at).tz(tz).format('YYYY-MM-DD'))}${forUs ? ', for us alone, so never mentioned in a post' : ''}: ${text}`,
  ...(trueUntil && { trueUntil }),
});

// An idea's posts, each at its own time, waiting for approval.
const draftsOf = (orgId: string, month: Pick<StoredMonth, 'monthStart' | 'timezone'>, idea: MonthIdea, facts: MonthFact[]): MonthDraft[] =>
  idea.posts.map((post) => ({
    platform: post.platform,
    scheduledFor: dayjs
      .tz(`${dateOfDay(month.monthStart, idea.day)} ${timeOfPost(idea, post.platform, orgId)}`, 'YYYY-MM-DD HH:mm', month.timezone)
      .toDate(),
    theme: idea.title,
    text: post.text,
    facts: facts.filter((f) => post.factIds.includes(f.id)).map(storedFact),
    graphicLayout: idea.format === 'text' ? NO_GRAPHIC : null,
    monthIdea: idea.id,
  }));

type ShownPost = Awaited<ReturnType<CaptionService['show']>>['captions'][number];
// a post, the month it is in, and its key among all of them
interface MonthsPost {
  key: string;
  month: StoredMonth;
  post: ShownPost;
}
// a photo of the owner's goes out in place of our picture or video, so what
// those say isn't in any post
const onTheirPhoto = (posts: ShownPost[]) => posts.length > 0 && posts.every((p) => p.status === 'REJECTED' || p.graphic.ownPhoto);
const goesOutAt = (post: ShownPost) => post.calendar?.publishDate || post.scheduledFor;
// as they go out: the owner may have reworded an approved one in the calendar
const wordsOf = (post: ShownPost) => (post.calendar?.edited ? post.calendar.text : post.text);
// waiting for a yes, or approved and still in the calendar
const stillToCome = (post: ShownPost) =>
  post.status !== 'REJECTED' &&
  (!post.calendar || (post.calendar.state === 'QUEUE' && !post.calendar.deleted)) &&
  goesOutAt(post).getTime() > Date.now();

// its photo is in a post: in the calendar, sent or a draft there included, or
// waiting for a yes that can still be given
const isInUse = (post: ShownPost) => (post.calendar ? !post.calendar.deleted : stillToCome(post));

const hasGone = (post: ShownPost) =>
  !!post.calendar && !post.calendar.deleted && ['QUEUE', 'PUBLISHED'].includes(post.calendar.state) && !stillToCome(post);

const isAbout = (clash: MonthClash, told: StoredMonth, month: StoredMonth, post: ShownPost) =>
  (clash.monthStart || told.monthStart) === month.monthStart && clash.key === pieceKey({ id: post.monthIdea! }, post.platform);
// Whether news still makes a post wrong. The owner deals with a waiting one by
// changing or approving it, with one we took off the calendar by putting it
// back, and with one we couldn't take off by changing it there.
const isStillWrong = ({ off, goesOut, words, gone }: MonthClash, { at, checkedAt }: MonthNews, post: ShownPost) => {
  if (gone) return false;
  if (post.status !== 'APPROVED') {
    const known = new Date(checkedAt || at);
    return !(post.editedAt && post.editedAt >= known) && !(post.approvedAhead && new Date(post.approvedAhead) >= known);
  }
  if (post.calendar?.state === 'DRAFT' && !post.calendar.deleted) return off !== undefined;
  return off === false && stillToCome(post) && wordsOf(post) === (words ?? post.text) && (!goesOut || goesOut === goesOutAt(post).toISOString());
};
// or the owner changed it without knowing, so they are asked to look again
const needsLook = (clash: MonthClash, news: MonthNews, post: ShownPost) =>
  (!!clash.kept && stillToCome(post)) || isStillWrong(clash, news, post);
const madeWrong = (months: StoredMonth[], month: StoredMonth, post: ShownPost) =>
  months.flatMap((told) =>
    newsOf(told).flatMap((news) =>
      news.clashes.filter((c) => isAbout(c, told, month, post) && isStillWrong(c, news, post)).map((c) => c.why)
    )
  );

// The first day and time a new post in this month can still go out; null once
// the month is over.
export const earliestSlot = (orgId: string, monthStart: string, tz: string, now: Date = new Date()): Pick<MonthIdea, 'day' | 'time'> | null => {
  const ready = dayjs(now).add(NEWS_LEAD_MINUTES, 'minute');
  for (let day = Math.max(0, dayOfDate(monthStart, ready.tz(tz).format('YYYY-MM-DD'))); day < MONTH_DAYS; day++) {
    const slot = timesFor(orgId).find((t) => dayjs.tz(`${dateOfDay(monthStart, day)} ${t.time}`, 'YYYY-MM-DD HH:mm', tz).isAfter(ready));
    if (slot) return { day, time: slot.key };
  }
  return null;
};

// The months whose posts are still going out, the one going out now first: the
// next one can be written before it ends.
const stillGoing = (orgId: string, months: StoredMonth[]) =>
  months
    .filter((m) => m.status === OursMonthStatus.READY && earliestSlot(orgId, m.monthStart, m.timezone))
    .sort((a, b) => a.monthStart.localeCompare(b.monthStart));

// The Monday the next month starts on: after the one already written, or the
// coming Monday.
export const nextMonthStart = (tz: string, written?: Pick<StoredMonth, 'monthStart'>, now: Date = new Date()) => {
  const monday = nextWeekStart(tz, now);
  const after = written ? dateOfDay(written.monthStart, MONTH_DAYS) : '';
  return after > monday ? after : monday;
};

@Injectable()
export class MonthService implements OnApplicationBootstrap, OnModuleDestroy {
  private _logger = new Logger(MonthService.name);
  private _timer?: NodeJS.Timeout;
  private _sweeping = false;
  // posts approved in a trial that couldn't be scheduled yet, and how often we tried
  private _aheadTries = new Map<string, number>();
  private _telling = false;

  constructor(
    private _monthRepository: MonthRepository,
    private _captionService: CaptionService,
    private _businessProfileService: BusinessProfileService,
    private _aiUsageService: AiUsageService,
    private _integrationService: IntegrationService,
    private _graphicService: GraphicService,
    private _seasonalService: SeasonalService,
    private _planService: PlanService,
    private _brandMemoryService: BrandMemoryService,
    private _photoService: PhotoService,
    private _businessFactService?: BusinessFactService,
    private _notificationService?: NotificationService,
    private _autumnRepository?: AutumnRepository,
    private _emailService?: EmailService,
    private _autumnCustomers?: AutumnCustomers,
    private _photoPostsRepository?: PhotoPostsRepository
  ) {}

  onApplicationBootstrap() {
    if (!isMonthEnabled()) return;
    this._timer = setInterval(() => void this.sweep(), SWEEP_MS);
    this._timer.unref();
  }

  onModuleDestroy() {
    if (this._timer) clearInterval(this._timer);
  }

  // Finishes what a restart cut off, whether or not the owner comes back to
  // look: posts it was taking off the calendar would go out otherwise. Never
  // throws.
  async sweep() {
    if (this._sweeping) return;
    this._sweeping = true;
    try {
      const cutOff = await this._monthRepository.cutOff(new Date(Date.now() - STALE_AFTER_MS), new Date(Date.now() - NEWS_STALE_AFTER_MS));
      for (const { organizationId } of cutOff) {
        // one business's trouble never keeps the others waiting
        await this.months(organizationId).catch((e) => this._logger.error(`Could not finish what a restart cut off for org=${organizationId}: ${e?.message}`));
      }
    } catch (e) {
      this._logger.error(`Could not finish the months a restart cut off: ${(e as Error)?.message}`);
    }
    await this.checkAllClosures();
    await this._captionService.finishCutOff();
    this._sweeping = false;
    // on its own: a slow email never keeps the next sweep from what was cut off
    if (this._telling) return;
    this._telling = true;
    await this.tellNewPayers();
    await this.remindOwners();
    await this.offerNextMonths();
    this._telling = false;
  }

  // In a free trial only a month's first week is scheduled. Once the paid plan
  // has started, the rest the owner said yes to is too. The bell says so, once,
  // and what still waits for a yes, which an email says as well. Never throws.
  private async tellNewPayers() {
    try {
      const months = await this._monthRepository.waitingForPlan(dayjs().subtract(MONTH_DAYS, 'day').format('YYYY-MM-DD'));
      for (const { id, organizationId, planOverSince } of months) await this.tellNewPayer(organizationId, id, planOverSince);
    } catch (e) {
      this._logger.error(`Could not look for months waiting for a paid plan: ${(e as Error)?.message}`);
    }
  }

  private async tellNewPayer(orgId: string, monthId: string, overSince: Date | null) {
    try {
      const plan = await this.planNow(orgId);
      const over = isOver(plan);
      const cancelled = plan.row?.billedBy?.status === 'canceling' || !!plan.row?.billedBy?.refunding;
      if ((over || cancelled) !== !!overSince) await this._monthRepository.setPlanOver(orgId, monthId, over || cancelled ? new Date() : null);
      if (plan.status !== 'active' || firstWeekOnly(plan)) {
        if (!over) return;
        if (!cancelled && (!overSince || Date.now() - overSince.getTime() < PLAN_OVER_MS)) return;
        if (!(await this._monthRepository.approvedAhead(orgId, monthId)).length) return;
        // one wrong or old answer stays in our copy until the daily check, so
        // Autumn is asked again before they are let go
        if (plan.row?.billedBy) await this._autumnCustomers?.sync(orgId);
        if (!isOver(await this._planService.current(orgId))) {
          // counted again from the next time it is over
          await this._monthRepository.setPlanOver(orgId, monthId, null);
          return;
        }
        await this._monthRepository.forgetAhead(orgId, monthId);
        return;
      }
      if (!(await this.scheduleAhead(orgId, monthId))) return;
      const { scheduled, waiting } = await this.atPlanStart(orgId, monthId);
      // they are leaving, but what they approved and paid for still goes out
      if (!scheduled && plan.row?.billedBy?.status === 'canceling') return;
      // The month is marked last, so a stop before the note in the bell loses
      // nothing. After it, the next sweep finds the note and only marks the month.
      const told = () => this._monthRepository.told(orgId, [PLAN_STARTED, monthPage(monthId)]);
      if ((!scheduled && !waiting) || (await told())) {
        await this._monthRepository.setWaitsForPlan(orgId, monthId, false);
        return;
      }
      // looked for again once claimed: another container may just have told them
      if (!(await this._monthRepository.claimReminder(monthId)) || (await told())) return;
      const waits = `${waiting === 1 ? '1 post is' : `${waiting} posts are`} ${scheduled ? 'still ' : ''}waiting for your yes`;
      const facts = `${PLAN_STARTED} ${
        scheduled ? `${scheduled === 1 ? 'the post you’d already approved is' : `the ${scheduled} posts you’d already approved are`} on your calendar.` : 'you can approve the rest of your month.'
      }`;
      await this._notificationService?.inAppNotification(
        orgId,
        scheduled ? 'The rest of your month is on your calendar' : 'The rest of your month is ready',
        `${facts} ${waiting ? waits : 'See your month'}: ${monthPage(monthId)}`
      );
      // nothing for them to do otherwise: the bell is enough
      if (waiting) {
        await this.email(
          orgId,
          monthId,
          scheduled ? waits : 'The rest of your month is ready',
          `<p>${facts} ${waits}. ${scheduled ? `${waiting === 1 ? 'It doesn’t' : 'They don’t'} go out until you approve ${waiting === 1 ? 'it' : 'them'}` : 'Nothing goes out until you approve it'}.</p>`
        );
      }
      await this._monthRepository.setWaitsForPlan(orgId, monthId, false);
    } catch (e) {
      // tried again on a later sweep
      this._logger.error(`Could not say that a month is waiting, org=${orgId}: ${(e as Error)?.message}`);
    }
  }

  // The plan, read from Autumn again when our copy is from before the first
  // payment was due: if that one failed, nothing may go on the calendar. Throws
  // when it can't be read, and the next sweep tries again.
  private async planNow(orgId: string) {
    const plan = await this._planService.current(orgId);
    if (plan.status !== 'active' || firstWeekOnly(plan) || !plan.row?.billedBy) return plan;
    if (!readBeforePayment(await this._autumnRepository?.find(orgId))) return plan;
    await this._autumnCustomers?.sync(orgId);
    return this._planService.current(orgId);
  }

  // Every post they had already said yes to. One we couldn't make or schedule
  // is tried again on the next sweeps, and holds up none of the others. False
  // while any yes is still kept: one of those, or one that another container
  // has on its way to the calendar or has just put back (cut off, it waits with
  // its yes again: finishCutOff).
  private async scheduleAhead(orgId: string, monthId: string) {
    let done = true;
    for (const { id, status } of await this._monthRepository.approvedAhead(orgId, monthId)) {
      if (status === OursCaptionStatus.APPROVED) continue;
      const tries = (this._aheadTries.get(id) || 0) + 1;
      try {
        await this._captionService.scheduleAhead(orgId, id, tries >= AHEAD_TRIES);
        this._aheadTries.delete(id);
      } catch (e) {
        done = false;
        this._aheadTries.set(id, tries);
        this._logger.error(`Could not schedule draft=${id} approved in a trial, org=${orgId}, try ${tries}: ${(e as Error)?.message}`);
      }
    }
    return done && !(await this._monthRepository.approvedAhead(orgId, monthId)).length;
  }

  // Once the paid plan has started: how many of a month's posts went on the
  // calendar because the owner had said yes to them in their trial, and how
  // many still wait for a yes.
  async atPlanStart(orgId: string, monthId: string) {
    const [scheduled, waiting] = await Promise.all([
      this._monthRepository.scheduledAhead(orgId, monthId),
      this._monthRepository.waitingPosts(orgId, monthId, new Date(Date.now() + MIN_LEAD_MS)),
    ]);
    return { scheduled, waiting };
  }

  // Posts that nobody says yes to never go out, so the bell and an email say
  // that they are waiting, before the first one's time. Never throws.
  private async remindOwners() {
    try {
      if (!isDaytime()) return;
      const now = dayjs();
      const months = await this._monthRepository.waitingSoon(now.add(REMIND.from, 'hour').toDate(), now.add(REMIND.until, 'hour').toDate());
      for (const { organizationId, weekId } of months) {
        // a slow email can take the rest past closing time
        if (!isDaytime()) return;
        await this.remindOwner(organizationId, weekId);
      }
    } catch (e) {
      this._logger.error(`Could not look for posts waiting for a yes: ${(e as Error)?.message}`);
    }
  }

  private async remindOwner(orgId: string, monthId: string) {
    try {
      const month = await this._monthRepository.forReminder(orgId, monthId);
      const now = dayjs();
      if (!month || month.newsStartedAt) return;
      if ([month, ...month.posts].some(({ updatedAt }) => now.diff(updatedAt, 'hour', true) < REMIND.quiet)) return;
      const plan = await this._planService.current(orgId);
      if (!['trial', 'active'].includes(plan.status) || plan.row?.billedBy?.status === 'canceling') return;
      const inTrial = firstWeekOnly(plan);
      // they are about to be told that the paid plan has started
      const trialEndsAt = plan.row?.trialEndsAt;
      if (month.waitsForPlan && (!inTrial || (trialEndsAt && now.add(REMIND.apart, 'hour').isAfter(trialEndsAt)))) return;

      const tz = captionTimezone();
      const { channels } = await this._captionService.getChannels(orgId);
      const again = month.posts.some((p) => p.approvedAhead) ? await this.askedAgain(orgId, monthId) : [];
      // only those with somewhere to go
      const waiting = month.posts.filter(
        (p) =>
          p.status === 'PENDING_APPROVAL' &&
          // not one they said yes to in their trial, while that still holds
          (!p.approvedAhead || again.includes(p.id)) &&
          channels.some((channel) => channel.platform === p.platform) &&
          p.scheduledFor.getTime() > now.valueOf() + MIN_LEAD_MS
      );
      // in a trial, the first that goes out in it
      const first = waiting.find((p) => !inTrial || dayjs(p.scheduledFor).tz(tz).format('YYYY-MM-DD') <= trialApprovesTo(month.monthStart));
      const away = first ? dayjs(first.scheduledFor).diff(now, 'hour', true) : 0;
      if (!first || away < REMIND.from || away > REMIND.until || !(await this.ownerOf(orgId))) return;
      const told = async () =>
        (await this._monthRepository.told(orgId, [inYourMonth(month.monthStart)])) ||
        (await this._monthRepository.told(orgId, [PLAN_STARTED], now.subtract(REMIND.apart, 'hour').toDate()));
      if (await told()) return;
      // looked for again once claimed: another container may just have told them
      if (!(await this._monthRepository.claimReminder(monthId)) || (await told())) return;

      const one = waiting.length === 1;
      const count = one ? '1 post' : `${waiting.length} posts`;
      const due = `${one ? 'It' : 'The first'} is due to go out on ${dayjs(first.scheduledFor).tz(tz).format('dddd DD/MM/YYYY [at] HH:mm')}. Nothing goes out until you approve it`;
      const isWaiting = `${one ? 'is' : 'are'} written and waiting for your yes`;
      const subject = `${count} ${isWaiting}`;
      await this._notificationService?.inAppNotification(orgId, subject, `${count} ${inYourMonth(month.monthStart)} ${isWaiting}. ${due}: ${monthPage(monthId)}`);
      await this.email(orgId, monthId, subject, `<p>${one ? 'It’s' : 'They’re'} ${inYourMonth(month.monthStart)}. ${due}.</p>`);
    } catch (e) {
      this._logger.error(`Could not say that posts are waiting for a yes, org=${orgId}: ${(e as Error)?.message}`);
    }
  }

  // Nothing is written until the owner asks for it, so the bell and an email
  // say that the next month can be, while there is a week left. Never throws.
  private async offerNextMonths() {
    try {
      if (!isDaytime()) return;
      const today = dayjs().tz(captionTimezone());
      const started = (day: number) => today.subtract(day, 'day').format('YYYY-MM-DD');
      const months = await this._monthRepository.startedBetween(started(OFFER_NEXT.untilDay), started(OFFER_NEXT.fromDay));
      for (const { id, organizationId, monthStart } of months) {
        // a slow email can take the rest past closing time: they get it tomorrow
        if (!isDaytime()) return;
        await this.offerNextMonth(organizationId, id, monthStart);
      }
    } catch (e) {
      this._logger.error(`Could not look for months that are nearly over: ${(e as Error)?.message}`);
    }
  }

  private async offerNextMonth(orgId: string, monthId: string, monthStart: string) {
    try {
      const facts = runsUntil(monthStart);
      const told = () => this._monthRepository.told(orgId, [facts]);
      if (await told()) return;
      const month = await this._monthRepository.forReminder(orgId, monthId);
      const now = dayjs();
      // one they never said yes to a post of isn't missed
      if (!month || month.newsStartedAt || !month.posts.some((p) => p.status === 'APPROVED')) return;
      if ([month, ...month.posts].some(({ updatedAt }) => now.diff(updatedAt, 'hour', true) < REMIND.quiet)) return;
      // written, or being written, already; one that failed can be tried again
      const months = await this._monthRepository.getMonths(orgId, MONTHS_SHOWN);
      const ready = months.find((m) => m.status === OursMonthStatus.READY);
      if (ready?.id !== monthId || months.some((m) => m.status === OursMonthStatus.WRITING) || goesUsed(months)) return;
      const plan = await this._planService.current(orgId);
      if (plan.status !== 'active' || plan.row?.billedBy?.status === 'canceling') return;
      const { channels } = await this._captionService.getChannels(orgId);
      if (!channels.length || !(await this.ownerOf(orgId)) || !(await this.hasRoomToWrite(orgId, nextMonthStart(captionTimezone(), ready)))) return;
      // another message about their posts comes first, and this one another day
      const earlier = now.subtract(REMIND.apart, 'hour').toDate();
      if ((await this._monthRepository.told(orgId, [inYourMonth(monthStart)], earlier)) || (await this._monthRepository.told(orgId, [PLAN_STARTED], earlier))) return;
      if (!(await this._monthRepository.claimReminder(monthId)) || (await told())) return;

      const subject = 'Your next month of posts can be written now';
      const next = 'We can write the next four weeks when you ask. Nothing goes out until you approve it';
      await this._notificationService?.inAppNotification(orgId, subject, `${facts} ${next}: ${monthPage(monthId)}`);
      await this.email(orgId, monthId, subject, `<p>${facts} ${next}.</p>`);
    } catch (e) {
      this._logger.error(`Could not say that the next month can be written, org=${orgId}: ${(e as Error)?.message}`);
    }
  }

  // Whether startWriting would take it: a profile to write from, and room
  // within the plan's limits and what may be spent on this customer.
  private async hasRoomToWrite(orgId: string, start: string) {
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (profile?.status !== 'READY' || !hasEnoughToWrite((await this.factsFor(orgId, profile.fields as ProfileFields, start)) as CaptionFact[])) return false;
    try {
      await this._planService.assertCanWriteMonth(orgId);
      await this.assertRoomFor(orgId, monthBudgetUsd());
      return true;
    } catch (e) {
      if (e instanceof HttpException) return false;
      throw e;
    }
  }

  // The posts that changed after the owner's yes, as the screen says.
  private async askedAgain(orgId: string, monthId: string) {
    const month = (await this._monthRepository.getMonths(orgId, MONTHS_SHOWN)).find((m) => m.id === monthId);
    return month ? (await this.posts(orgId, month)).captions.filter((c) => c.askAgain).map((c) => c.id) : [];
  }

  // Null for a business that is closed or closing, too.
  private async ownerOf(orgId: string) {
    return (await this._autumnRepository?.closure(orgId)) ? null : this._autumnRepository?.owner(orgId);
  }

  // To the owner alone, after the note in the bell and never tried again, so a
  // failed one is lost and nothing is said twice. It names the business, as an
  // owner can have two. Never throws, and nothing about them is logged.
  private async email(orgId: string, monthId: string, subject: string, html: string) {
    let timer: NodeJS.Timeout | undefined;
    try {
      if (!this._emailService?.hasProvider()) return;
      const owner = await this.ownerOf(orgId);
      if (!owner || !(await this._monthRepository.wantsEmail(orgId, owner.id))) return;
      const accepted = await Promise.race([
        this._emailService.sendEmailSync(owner.email, `${owner.name.replace(/\s+/g, ' ').trim()}: ${subject}`, html + openMonth(monthId), undefined, true),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, EMAIL_TIMEOUT_MS); }),
      ]);
      if (!accepted) throw new Error();
    } catch {
      this._logger.warn(`One email about a month waiting for a yes could not be sent, org=${orgId}. It is not tried again.`);
    } finally {
      clearTimeout(timer);
    }
  }

  // The profile's facts, and the learned ones the owner said yes to that hold
  // for the whole month, or for what is left of it (business learning). One
  // that ends before that comes with its last day, so no later post uses it. One
  // thing has one price: a line of the profile that such a one goes against when
  // the month starts isn't used in any of it.
  private async factsFor(orgId: string, fields: ProfileFields, monthStart: string): Promise<MonthFact[]> {
    const facts = factsFromProfile(fields);
    const from = [monthStart, today()].sort().pop();
    const lastDay = dateOfDay(monthStart, MONTH_DAYS - 1);
    const whole = (await this._businessFactService?.forPosts(orgId, facts, lastDay, from)) ?? facts;
    const now = (await this._businessFactService?.forPosts(orgId, facts, from, from)) ?? facts;
    return [...whole.filter((f) => !facts.includes(f) || now.includes(f)), ...(await this.endingFacts(orgId, whole, now, lastDay))];
  }

  // Never one whose last day is only our estimate: a post would state it.
  private async endingFacts(orgId: string, whole: MonthFact[], now: MonthFact[], lastDay: string): Promise<MonthFact[]> {
    try {
      const ending = ((await this._businessFactService?.overview(orgId))?.confirmed || []).filter((f) => f.untilGiven && f.trueUntil && f.trueUntil < lastDay);
      return now.flatMap((fact) => {
        const until = ending.find((f) => fact.id === `${LEARNED_FIELD}.${f.id.slice(0, 8)}`)?.trueUntil;
        return until && !whole.some((f) => f.id === fact.id) ? [{ ...fact, trueUntil: until }] : [];
      });
    } catch (e) {
      this._logger.error(`Could not read facts that end during the month for org=${orgId}: ${(e as Error)?.message}`);
      return [];
    }
  }

  // The month screen: the latest month (or another whose posts are still going
  // out, when the owner asks for it), which business it belongs to, and when
  // the next one can be written.
  async getMonth(orgId: string, monthId?: string) {
    if (!isMonthEnabled()) {
      return { enabled: false, organizationId: orgId, month: null, others: [], next: null, usesTemplates: false, afterTrial: false };
    }
    const months = await this.months(orgId);
    const ready = months.find((m) => m.status === OursMonthStatus.READY);
    const start = nextMonthStart(captionTimezone(), ready);
    // a next month that couldn't be written doesn't hide the one the owner has
    const failed = months[0]?.status === OursMonthStatus.FAILED ? months[0] : null;
    const going = stillGoing(orgId, months);
    const shown = going.find((m) => m.id === monthId) || (failed && ready) || months[0];
    return {
      enabled: true,
      organizationId: orgId,
      month: shown ? await this.present(orgId, shown, months) : null,
      // the other month, while two overlap
      others: months
        .filter((m) => m !== shown && (going.includes(m) || m.status === OursMonthStatus.WRITING))
        .map(({ id, monthStart, status, newsStartedAt }) => ({
          id,
          monthStart,
          lastDay: dateOfDay(monthStart, MONTH_DAYS - 1),
          writing: status === OursMonthStatus.WRITING,
          // what they told us there may make one of this month's posts wrong
          checking: !!newsStartedAt,
        })),
      next: {
        start,
        from: dayjs(start).subtract(MONTH_WRITE_AHEAD_DAYS, 'day').format('YYYY-MM-DD'),
        canWrite: !goesUsed(months),
        errorMessage: failed && failed !== shown ? failed.errorMessage : null,
        channels: { ...(await this.channels(orgId, ready)), atMost: MONTH_MAX_PLATFORMS },
      },
      usesTemplates: captionWriterName() === 'demo',
      afterTrial: await this.waitsForPaidPlan(orgId),
    };
  }

  // "Write my month", with the business the screen was showing: nothing starts
  // when the signed-in session has moved to another one since.
  async startWriting(orgId: string, shownOrgId: string, picked?: MonthPlatform[]) {
    if (!isMonthEnabled()) {
      throw new HttpException('Not found', 404);
    }
    if (shownOrgId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (!profile || profile.status !== 'READY') {
      throw new HttpException('Set up your business profile first, so we know what to write about.', 400);
    }
    await this._planService.assertCanWriteMonth(orgId);
    const inTrial = firstWeekOnly(await this._planService.current(orgId));
    if (inTrial && !isMonthInTrial()) {
      throw new HttpException(AFTER_TRIAL, 403);
    }

    const tz = captionTimezone();
    const months = await this.months(orgId);
    if (months[0]?.status === OursMonthStatus.WRITING) {
      return this.getMonth(orgId);
    }
    // what they told us may be for us alone, or change the next month too
    if (months.some((m) => m.newsStartedAt)) {
      throw new HttpException('We’re still working on the last thing you told us. Give it a minute, then try again.', 409);
    }
    const ready = months.find((m) => m.status === OursMonthStatus.READY);
    const start = nextMonthStart(tz, ready);
    const from = dayjs(start).subtract(MONTH_WRITE_AHEAD_DAYS, 'day');
    if (from.format('YYYY-MM-DD') > dayjs().tz(tz).format('YYYY-MM-DD')) {
      throw new HttpException(`Your next month can be written from ${from.format('DD/MM/YYYY')}.`, 400);
    }
    const facts = await this.factsFor(orgId, profile.fields as ProfileFields, start);
    if (!hasEnoughToWrite(facts as CaptionFact[])) {
      throw new HttpException('Add your business name and what you do or offer to your profile first.', 400);
    }
    if (goesUsed(months)) {
      throw new HttpException('We’ve tried this month a few times and it isn’t working. Please get in touch and we’ll sort it out.', 400);
    }
    const { connected, chosen } = await this.channels(orgId, ready);
    const platforms = picked ? connected.filter((p) => picked.includes(p)) : chosen;
    if (!platforms.length) {
      throw new HttpException('Pick at least one connected channel for your month.', 400);
    }
    await this.assertRoomFor(orgId, monthBudgetUsd());
    const month = await this._monthRepository.claimMonth(orgId, start, tz, MONTH_ATTEMPTS, goesCountFrom(), inTrial);
    if (!month) {
      return this.getMonth(orgId);
    }
    // background: the request returns now, the screen polls for progress
    this.runWriting(orgId, month, facts, toneFromProfile(profile.fields), platforms, months)
      .then(() => this.checkClosures(orgId))
      .catch((e) => this._logger.error(`Month writing crashed for org=${orgId}: ${e?.message}`));
    return this.getMonth(orgId);
  }

  async runWriting(
    orgId: string,
    month: Pick<StoredMonth, 'id' | 'monthStart' | 'timezone' | 'startedAt'>,
    profileFacts: MonthFact[],
    tone: string,
    platforms: MonthPlatform[],
    earlier: StoredMonth[] = [],
    maker?: MonthMaker
  ) {
    const costs = this.costsFor(orgId);
    try {
      maker ??= createMonthMaker();
      await this._brandMemoryService.learn(orgId);
      const known = [
        ...profileFacts,
        // told once already, so it only counts for what still holds
        ...earlier.flatMap((m) =>
          ownNews(m)
            .filter((n) => n.status === 'READY' && !n.forUs && dayjs(month.monthStart).diff(n.at, 'day') <= NEWS_KNOWN_DAYS)
            .filter((n) => !n.trueUntil || n.trueUntil >= month.monthStart)
            .map((n) => newsFact(m, n, month.timezone))
        ),
      ];
      const facts = [...known, ...(await this.seasonalFacts(orgId, month.monthStart, known))];
      const brief = await this._brandMemoryService.brief(orgId);
      const kit = await this._graphicService.getBrandKit(orgId);
      const photos = await this.photosFor(orgId, earlier);
      let output: MonthMakerOutput;
      try {
        output = await maker.make({
          business: orgId,
          facts,
          tone,
          voice: brief ? brief.split('\n\n') : [],
          refused: await this.refused(orgId),
          edits: await this._brandMemoryService.recentEdits(orgId),
          recentTitles: earlier.flatMap((m) => planOf(m)?.ideas.map((i) => i.title) || []),
          recentPosts: await this.toldBefore(orgId, earlier),
          colour: kit.colour,
          platforms,
          photos,
          from: month.monthStart,
          onCall: costs.onCall,
        });
      } catch (e) {
        if (e instanceof MonthMakerError) await costs.logRest(e);
        throw e;
      }
      await costs.logRest(output);
      const drafts = output.month.ideas.flatMap((idea) => draftsOf(orgId, month, idea, facts));
      this._logger.log(`Month for org=${orgId} (${maker.name}): ${output.month.ideas.length} ideas, ${drafts.length} posts, left out ${output.dropped.length}, doubts ${output.doubts.length}`);
      if (!drafts.length) {
        throw new MonthMakerError(NOTHING_SURE);
      }
      const saved = await this._monthRepository.finishMonth(orgId, month.id, month.startedAt, {
        writer: maker.name,
        plan: output.month as unknown as Prisma.InputJsonValue,
        doubts: output.doubts as unknown as Prisma.InputJsonValue,
        // posts, not problems: one can have several, and a picture that only
        // lost its words is still there
        droppedCount: new Set(output.dropped.flatMap((d) => d.posts ?? d.key).filter((key) => key !== 'month' && !key.endsWith(`:${PICTURE_KEY}`))).size,
        drafts,
      });
      if (!saved) {
        this._logger.warn(`Month ${month.id} for org=${orgId} was no longer being written; results discarded`);
      }
    } catch (e) {
      this._logger.error(`Month writing failed for org=${orgId}: ${(e as Error)?.stack}`);
      await this._monthRepository.failMonth(orgId, month.id, month.startedAt, e instanceof MonthMakerError ? e.ownerMessage : WRITING_ERROR);
    }
  }

  // Something the owner tells us once their month is written: one line, which
  // becomes a post when it makes a good one, and is checked against every post
  // still to come, the next month's too when that is written.
  async addNews(orgId: string, shownOrgId: string, monthId: string, text: string) {
    if (!isMonthEnabled()) {
      throw new HttpException('Not found', 404);
    }
    if (shownOrgId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
    const months = await this.months(orgId);
    const month = months.find((m) => m.id === monthId);
    if (month?.status !== OursMonthStatus.READY) {
      throw new HttpException('Month not found', 404);
    }
    const earliest = earliestSlot(orgId, month.monthStart, month.timezone);
    if (!earliest) {
      throw new HttpException('This month is over. Write your next one, then tell us what’s new.', 400);
    }
    if (months[0].status === OursMonthStatus.WRITING) {
      throw new HttpException('We’re writing your next month. Tell us once it’s ready, so we can check that one too.', 409);
    }
    const going = stillGoing(orgId, months);
    if (going[0] !== month) {
      throw new HttpException('Tell us on the month that’s going out now, and we’ll check this one too.', 400);
    }
    // a closure we couldn't check, sent again, is still that check
    const closure = newsOf(month).find((n) => n.status === 'FAILED' && n.text === text)?.closure;
    if (!closure && ownNews(month).length >= MONTH_NEWS) {
      throw new HttpException('That’s all the news one month can take. You can still write your own posts in the calendar.', 400);
    }
    await this.startNews(orgId, going, earliest, text, closure);
    return this.getMonth(orgId);
  }

  private async startNews(orgId: string, [now, ...later]: StoredMonth[], earliest: Pick<MonthIdea, 'day' | 'time'>, text: string, closure?: string) {
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (!profile || profile.status !== 'READY') {
      throw new HttpException('Set up your business profile first, so we know what to write about.', 400);
    }
    await this._planService.assertCanWriteMonth(orgId);
    await this.assertRoomFor(orgId, NEWS_BUDGET_USD);
    // read before it is started, so nothing is left waiting when this fails
    const facts = await this.factsFor(orgId, profile.fields as ProfileFields, now.monthStart);
    const started = await this._monthRepository.startNews(orgId, now.id, new Date(), text, closure);
    if (!started) {
      throw new HttpException('We’re still working on the last thing you told us. Give it a minute, then try again.', 409);
    }
    // background, as for a month: the screen polls
    this.runNews(orgId, [started, ...later], earliest, facts, toneFromProfile(profile.fields))
      .then(() => this.checkClosures(orgId))
      .catch((e) => this._logger.error(`Month news crashed for org=${orgId}: ${e?.message}`));
  }

  // When the owner says under "What we've learned" that they are closed, the
  // month already written doesn't know. It is told as news, so approved posts
  // that are wrong now come off the calendar. One at a time: called again when
  // a month or a piece of news is finished, or was cut off, and on every sweep.
  async checkClosures(orgId: string, months?: StoredMonth[]) {
    if (!isMonthEnabled()) return;
    try {
      months ??= await this.months(orgId);
      const going = stillGoing(orgId, months);
      const next = (await this.closures(orgId, months)).find((c) => c.state === 'untold');
      if (!next || months[0].status === OursMonthStatus.WRITING || going[0].newsStartedAt) return;
      await this.startNews(orgId, going, earliestSlot(orgId, going[0].monthStart, going[0].timezone)!, next.text, next.key);
    } catch (e) {
      // an ended plan or a limit reached stays so for a while, and the screen
      // says that we couldn't check: not for the log on every sweep
      if (e instanceof HttpException && e.getStatus() < 500) return;
      this._logger.error(`Could not check the month against a closure for org=${orgId}: ${(e as Error)?.message}`);
    }
  }

  // A closure whose check never started (the database was away, or a restart)
  // is told here, without the owner doing anything: until then a post it makes
  // wrong still goes out. Never throws.
  private async checkAllClosures() {
    try {
      for (const { organizationId } of (await this._businessFactService?.withClosures()) || []) await this.checkClosures(organizationId);
    } catch (e) {
      this._logger.error(`Could not look for closures no month was checked against: ${(e as Error)?.message}`);
    }
  }

  // What came of that, for the "What we've learned" screen, which never fails
  // because of it: the posts that need another look, those still going out
  // because we couldn't take them off first, and those left off by a closure
  // that no longer holds.
  async closureCheck(orgId: string): Promise<{ status: 'checking' | 'unchecked' | 'going-out' | 'changed' | 'left-off'; posts: number } | null> {
    if (!isMonthEnabled()) return null;
    try {
      const months = await this.months(orgId);
      const going = stillGoing(orgId, months);
      if (!going.length) return null;
      const closures = await this.closures(orgId, months);
      const busy = months[0].status === OursMonthStatus.WRITING || !!going[0].newsStartedAt;
      if (closures.some((c) => c.state === 'checking' || (c.state === 'untold' && busy))) return { status: 'checking', posts: 0 };
      if (closures.some((c) => c.state !== 'checked')) return { status: 'unchecked', posts: 0 };
      const wrong = (await this.postsIn(orgId, going)).flatMap(({ month, post }) => {
        const because = months.flatMap((told) =>
          newsOf(told).filter((news) => news.closure && news.clashes.some((c) => isAbout(c, told, month, post) && needsLook(c, news, post)))
        );
        return because.length && goesOutAt(post).getTime() > Date.now() ? [{ post, holds: because.some((news) => closures.some((c) => c.told.includes(news))) }] : [];
      });
      const goingOut = wrong.filter(({ post, holds }) => holds && post.status === 'APPROVED' && stillToCome(post));
      const held = wrong.filter(({ holds }) => holds);
      const leftOff = wrong.filter(({ post, holds }) => !holds && post.calendar?.state === 'DRAFT');
      if (goingOut.length) return { status: 'going-out', posts: goingOut.length };
      if (held.length) return { status: 'changed', posts: held.length };
      return leftOff.length ? { status: 'left-off', posts: leftOff.length } : null;
    } catch (e) {
      this._logger.error(`Could not say whether the month fits a closure for org=${orgId}: ${(e as Error)?.message}`);
      return null;
    }
  }

  // The closures told since the month going out now was started, and whether
  // it has been checked against each as it stands now.
  private async closures(orgId: string, months: StoredMonth[]) {
    const [now] = stillGoing(orgId, months);
    const closures = (now && (await this._businessFactService?.closuresSince(orgId, now.startedAt))) || [];
    return closures.map((closure) => {
      const told = months.flatMap(newsOf).filter((n) => n.closure === closure.key && new Date(n.at) >= closure.saidAt);
      const state = told.some((n) => n.status === 'READY')
        ? 'checked'
        : told.some((n) => n.status === 'WRITING')
          ? 'checking'
          : told.length < CLOSURE_TRIES
            ? 'untold'
            : 'failed';
      return { ...closure, told, state };
    });
  }

  // months: the one the owner told us in, then any later one already written.
  async runNews(
    orgId: string,
    months: StoredMonth[],
    earliest: Pick<MonthIdea, 'day' | 'time'>,
    profileFacts: MonthFact[],
    tone: string,
    maker?: MonthNewsWriter
  ) {
    const [month] = months;
    const startedAt = month.newsStartedAt!;
    const told = newsOf(month).slice(-1)[0];
    const newsWith = (changes: Partial<MonthNews>) =>
      [...newsOf(month).slice(0, -1), { ...told, ...changes }] as unknown as Prisma.InputJsonValue;
    const finish = (changes: Partial<MonthNews>) => this._monthRepository.finishNews(orgId, month.id, startedAt, newsWith(changes));
    const costs = this.costsFor(orgId);
    let found: Partial<MonthNews> & Pick<MonthNews, 'clashes'>;
    try {
      maker ??= createMonthMaker(NEWS_BUDGET_USD);
      const plan = planOf(month)!;
      const news = { ...newsFact(month, told, month.timezone), trueFrom: dayjs(told.at).tz(month.timezone).format('YYYY-MM-DD') };
      const known = [...profileFacts, ...ownNews(month).filter((n) => n.id !== told.id && n.status === 'READY').map((n) => newsFact(month, n, month.timezone)), news];
      const facts = [...known, ...(await this.seasonalFacts(orgId, month.monthStart, known))];
      const brief = await this._brandMemoryService.brief(orgId);
      const before = await this.postsIn(orgId, months);
      const coming = this.asTheyStand(months, before);
      let output: MonthNewsOutput;
      try {
        output = await maker.addNews({
          business: orgId,
          id: told.id,
          news,
          month: coming,
          earliest,
          facts,
          tone,
          voice: brief ? brief.split('\n\n') : [],
          refused: await this.refused(orgId),
          edits: await this._brandMemoryService.recentEdits(orgId),
          // what has gone out or been turned down isn't written again
          recentTitles: plan.ideas.filter((i) => !coming.ideas.some((x) => x.id === i.id)).map((i) => i.title),
          photos: await this.photosFor(orgId, months),
          platforms: [...new Set(plan.ideas.flatMap((i) => i.platforms))],
          from: month.monthStart,
          onCall: costs.onCall,
        });
      } catch (e) {
        if (e instanceof MonthMakerError) await costs.logRest(e);
        throw e;
      }
      await costs.logRest({ ...output, extraCostUsd: 0 });
      const { idea, needs, forUs, trueUntil, doubts } = output;
      const wrong = this.wrongNow(output.clashes, before, await this.postsIn(orgId, months));
      found = {
        status: 'READY',
        needs,
        forUs,
        trueUntil,
        checkedAt: new Date().toISOString(),
        clashes: wrong.map(({ clash, month: { monthStart } }) => ({ ...clash, ...(monthStart === month.monthStart ? {} : { monthStart }) })),
      };
      const saved = await this._monthRepository.saveNews(orgId, month.id, startedAt, {
        news: newsWith(found),
        ...(idea && {
          plan: { ...plan, ideas: [...plan.ideas, idea].sort((a, b) => a.day - b.day) } as unknown as Prisma.InputJsonValue,
          doubts: [...((month.doubts || []) as unknown as MonthProblem[]), ...doubts] as unknown as Prisma.InputJsonValue,
        }),
        drafts: idea ? draftsOf(orgId, month, idea, facts) : [],
        wrongIds: wrong.map(({ post }) => post.id),
      });
      if (!saved) {
        this._logger.warn(`News ${told.id} of month ${month.id} for org=${orgId} was no longer being worked on; results discarded`);
        return;
      }
    } catch (e) {
      this._logger.error(`Month news failed for org=${orgId}: ${(e as Error)?.stack}`);
      await finish({ status: 'FAILED', errorMessage: NEWS_ERROR });
      return;
    }
    // Why each post is wrong is saved by now, so if this breaks off half-way
    // the screen says which are still going out.
    const clashes = await this.takeOff(orgId, months, found.clashes, startedAt, (clashes) => newsWith({ ...found, clashes }));
    this._logger.log(`News for org=${orgId}: ${clashes.length} posts it makes wrong, ${clashes.filter((c) => c.off).length} taken off the calendar`);
    await finish({ ...found, clashes });
  }

  // The owner's photos for the maker, those an earlier month or a photo post
  // used last. The photo posts only change the order, so a month is written
  // without them when they can't be read.
  private async photosFor(orgId: string, months: StoredMonth[]) {
    const inMonths = months.flatMap((m) => planOf(m)?.ideas.flatMap(cardsOf).map((c) => c.photoId) || []);
    return this._photoService.forMonth(orgId, [...inMonths, ...(await this.inPhotoPosts(orgId))]);
  }

  private async inPhotoPosts(orgId: string): Promise<string[]> {
    try {
      const inPosts = (await this._photoPostsRepository?.photosInCalendar(orgId, PHOTO_POSTS_BACK)) || [];
      const again = await this._photoService.among(orgId, [...new Map(inPosts.map((p) => [p.sum || p.path, p.path])).values()]);
      return again.flat();
    } catch (e) {
      this._logger.error(`Could not read the photos in photo posts for org=${orgId}: ${(e as Error)?.message}`);
      return [];
    }
  }

  // For photo posts, which take days of their own: when a month's posts that
  // aren't on the calendar yet are due on these channels. One said yes to ahead
  // of the paid plan has its channel already.
  async dueOn(orgId: string, channels: { id: string; identifier: string }[]) {
    if (!isMonthEnabled()) return [];
    const posts = await this._monthRepository.notOnCalendar(orgId, new Date());
    return posts
      .filter(({ platform, integrationId, approvedAhead }) => {
        const chosen = integrationId || (approvedAhead as unknown as ApprovedAhead | null)?.channelId;
        return channels.some(({ id, identifier }) =>
          // the Sandbox takes any platform's post
          chosen ? id === chosen : identifier === SANDBOX_IDENTIFIER || platformForProvider(identifier)?.key === platform
        );
      })
      .map((p) => p.scheduledFor);
  }

  // For photo posts too: what the latest months' posts with each of these
  // photos say, nothing for one that isn't in any.
  async wordsWith(orgId: string, photos: (Buffer | string | null)[]): Promise<string[][]> {
    const none = photos.map((): string[] => []);
    if (!isMonthEnabled()) return none;
    const months = (await this._monthRepository.getMonths(orgId, MONTHS_SHOWN)).filter((m) => m.status === OursMonthStatus.READY);
    const words = new Map<string, string[]>();
    for (const { month, post } of await this.postsIn(orgId, months)) {
      if (!isInUse(post)) continue;
      const idea = planOf(month)?.ideas.find((i) => i.id === post.monthIdea);
      // one of their own that they have deleted since still went out, not the idea's
      const { photo, ownPhoto } = post.graphic;
      const used = photo ? [photo.id] : idea && !ownPhoto ? cardsOf(idea).map((c) => c.photoId) : [];
      for (const id of new Set(used.filter(Boolean))) words.set(id, [...(words.get(id) || []), wordsOf(post)]);
    }
    if (!words.size) return none;
    return (await this._photoService.among(orgId, photos)).map((ids) => ids.flatMap((id) => words.get(id) || []));
  }

  private posts(orgId: string, month: StoredMonth) {
    return this._captionService.show(
      orgId,
      { ...month, weekStart: month.monthStart, preferences: null },
      dateOfDay(month.monthStart, MONTH_DAYS - 1)
    );
  }

  // What last month's approved posts told followers, in one channel's words
  // for each idea, so that the next month doesn't disagree with them.
  private async toldBefore(orgId: string, earlier: StoredMonth[]) {
    const last = earlier.find(planOf);
    if (!last) return [];
    const { captions } = await this.posts(orgId, last);
    const told = captions.filter((post) => post.status === 'APPROVED' && (hasGone(post) || stillToCome(post)));
    // the longest one says the most: a video's title says next to nothing
    const said = told
      .map((post) => ({ idea: post.monthIdea, on: dayjs(goesOutAt(post)).tz(last.timezone).format('YYYY-MM-DD'), text: wordsOf(post) }))
      .sort((a, b) => a.text.length - b.text.length);
    return [...new Map(said.map(({ idea, ...post }) => [idea, post])).values()];
  }

  // Ideas are numbered from i01 in every month, so a later month's posts are
  // named after their month too.
  private async postsIn(orgId: string, months: StoredMonth[]): Promise<MonthsPost[]> {
    const shown = await Promise.all(months.map((month) => this.posts(orgId, month)));
    return shown.flatMap(({ captions }, n) =>
      captions.map((post) => ({ key: `${n ? `${months[n].monthStart}.` : ''}${pieceKey({ id: post.monthIdea! }, post.platform)}`, month: months[n], post }))
    );
  }

  // The posts still to come, worded as they are today and on the days they go
  // out: the owner may have changed or moved them, here or in the calendar.
  // One plan for all the months, counted in days from the first.
  private asTheyStand(months: StoredMonth[], posts: MonthsPost[]): Month {
    const [{ monthStart, timezone }] = months;
    const coming = posts.filter(({ post }) => stillToCome(post));
    const at = (post: ShownPost) => dayjs(goesOutAt(post)).tz(timezone);
    return {
      ...planOf(months[0])!,
      ideas: months.flatMap((month) =>
        planOf(month)!.ideas.flatMap((idea) => {
          const own = coming.filter(({ month: { id }, post }) => id === month.id && post.monthIdea === idea.id);
          if (!own.length) return [];
          return [{
            ...idea,
            ...(onTheirPhoto(own.map(({ post }) => post)) ? { picture: null, scenes: [] } : {}),
            id: own[0].key.slice(0, own[0].key.lastIndexOf(':')),
            day: Math.min(...own.map(({ post }) => dayOfDate(monthStart, at(post).format('YYYY-MM-DD')))),
            posts: idea.posts.flatMap((p) => {
              const post = own.find((o) => o.post.platform === p.platform)?.post;
              return post ? [{ ...p, text: wordsOf(post), goesOut: `${longDate(at(post).format('YYYY-MM-DD'))}, ${at(post).format('HH:mm')}` }] : [];
            }),
          }];
        })
      ),
    };
  }

  // The posts the news makes wrong, as they are now that it has been worked
  // out. One the owner has dropped since is left alone. So is an approved one
  // they have reworded or moved, but they are told: they couldn't know yet.
  private wrongNow(clashes: MonthClash[], before: MonthsPost[], now: MonthsPost[]) {
    return clashes.flatMap(({ key, why }) => {
      const was = before.find((p) => p.key === key);
      const is = now.find((p) => p.key === key);
      if (!was || !is || is.post.status === 'REJECTED') return [];
      const clash: MonthClash = { key: pieceKey({ id: is.post.monthIdea! }, is.post.platform), why };
      if (hasGone(is.post)) return [{ ...is, clash: { ...clash, gone: true } }];
      if (!stillToCome(is.post)) return [];
      if (is.post.status !== 'APPROVED') return [{ ...is, clash }];
      const goesOut = goesOutAt(is.post).toISOString();
      const kept = wordsOf(is.post) !== wordsOf(was.post) || goesOut !== goesOutAt(was.post).toISOString();
      const words = is.post.calendar?.edited ? { words: wordsOf(is.post) } : {};
      return [{ ...is, clash: kept ? { ...clash, kept } : { ...clash, off: false, goesOut, ...words } }];
    });
  }

  // An approved post the news makes wrong comes off the calendar until the
  // owner has looked at it: they may not open this page before it is due. That
  // goes for one approved while we were working it out too, but not for one
  // they have moved or reworded since. Each is noted as it comes off (newsWith): cut off
  // here, we never take off again what they have put back.
  private async takeOff(orgId: string, months: StoredMonth[], clashes: MonthClash[], startedAt: Date, newsWith: (clashes: MonthClash[]) => Prisma.InputJsonValue) {
    if (!clashes.length) return clashes;
    const looked = [...clashes];
    try {
      const now = await this.postsIn(orgId, months);
      for (const [n, clash] of clashes.entries()) {
        const post = now.find((p) => isAbout(clash, months[0], p.month, p.post))?.post;
        if (clash.gone || clash.kept || clash.off || post?.status !== 'APPROVED' || !stillToCome(post)) continue;
        if (clash.goesOut && (clash.goesOut !== goesOutAt(post).toISOString() || wordsOf(post) !== (clash.words ?? post.text))) {
          looked[n] = { ...clash, kept: true };
          continue;
        }
        looked[n] = { ...clash, off: await this._captionService.takeOffCalendar(orgId, post.id) };
        await this._monthRepository.saveNews(orgId, months[0].id, startedAt, { news: newsWith(looked), drafts: [], wrongIds: [] });
      }
    } catch (e) {
      this._logger.error(`Could not take posts off the calendar for org=${orgId}: ${(e as Error)?.stack}`);
    }
    return looked;
  }

  // The finished video of one of the month's posts, made when it is asked for.
  // Null while it is still being made: the screen asks again.
  async getVideo(orgId: string, draftId: string) {
    if (!isMonthEnabled()) {
      throw new HttpException('Not found', 404);
    }
    try {
      const { image, mime } = await this._captionService.getGraphic(orgId, draftId, false);
      if (!mime.startsWith('video/')) {
        throw new HttpException('This post has no video', 404);
      }
      return { image, mime };
    } catch (e) {
      if (e instanceof VideoNotReady) return null;
      throw e;
    }
  }

  // The latest months. One stuck for too long (a restart, for example) counts
  // as failed, so the owner can try again.
  private async months(orgId: string) {
    const months = await this._monthRepository.getMonths(orgId, MONTHS_SHOWN);
    const stuck = months.find((m) => m.status === OursMonthStatus.WRITING && Date.now() - m.startedAt.getTime() > STALE_AFTER_MS);
    const waiting = months.find((m) => m.newsStartedAt && Date.now() - m.newsStartedAt.getTime() > NEWS_STALE_AFTER_MS);
    if (!stuck && !waiting) {
      return months;
    }
    if (stuck) {
      await this._monthRepository.failMonth(orgId, stuck.id, stuck.startedAt, 'Writing your month took too long. Please try again.');
    }
    if (waiting) {
      const news = newsOf(waiting).map((n) => (n.status === 'WRITING' ? { ...n, status: 'FAILED' as const, errorMessage: NEWS_ERROR } : n));
      let read: Prisma.InputJsonValue | undefined = waiting.news as Prisma.InputJsonValue;
      // saved, but cut off before every post it makes wrong was off the calendar
      const last = news[news.length - 1];
      if (last?.clashes.some((c) => c.off === false)) {
        read = undefined;
        const later = months.filter((m) => m.status === OursMonthStatus.READY && m.monthStart > waiting.monthStart);
        last.clashes = await this.takeOff(
          orgId, [waiting, ...later], last.clashes, waiting.newsStartedAt!,
          (clashes) => [...news.slice(0, -1), { ...last, clashes }] as unknown as Prisma.InputJsonValue
        );
      }
      await this._monthRepository.finishNews(orgId, waiting.id, waiting.newsStartedAt!, news as unknown as Prisma.InputJsonValue, read);
    }
    const now = await this._monthRepository.getMonths(orgId, MONTHS_SHOWN);
    void this.checkClosures(orgId, now);
    return now;
  }

  private async waitsForPaidPlan(orgId: string) {
    return !isMonthInTrial() && firstWeekOnly(await this._planService.current(orgId));
  }

  // Before anything is paid for: everything it may cost has to fit in what is
  // left for this customer.
  private async assertRoomFor(orgId: string, costUsd: number) {
    const spent = await this._aiUsageService.spentUsd(orgId, [MONTH_FEATURE, MONTH_CHECK_FEATURE], dayjs().subtract(MONTH_DAYS, 'day').toDate());
    if (spent + costUsd > customerBudgetUsd()) {
      this._logger.warn(`Spending limit for months reached, org=${orgId}: ${spent} USD`);
      throw new HttpException(NO_ROOM, 403);
    }
  }

  // The channels the business has connected that a post can be approved onto,
  // and the ones a month is for unless the owner picks others: all of them, or
  // with more than a month covers, those their last month was for, else the
  // first few. With none connected it is for the first two we would suggest.
  private async channels(orgId: string, last?: StoredMonth): Promise<{ connected: MonthPlatform[]; chosen: MonthPlatform[] }> {
    const channels = await this._integrationService.getIntegrationsList(orgId);
    const providers = channels.filter((c) => !c.disabled && !c.inBetweenSteps).map((c) => platformForProvider(c.providerIdentifier)?.key);
    const connected = CAPTION_PLATFORMS.map((p) => p.key).filter((key) => providers.includes(key));
    if (!connected.length) {
      return { connected, chosen: weekPlatforms(2, []) };
    }
    const before = connected.length > MONTH_MAX_PLATFORMS && last
      ? connected.filter((key) => planOf(last)?.ideas.some((i) => i.platforms.includes(key)))
      : [];
    return { connected, chosen: before.length ? before : connected.slice(0, MONTH_MAX_PLATFORMS) };
  }

  // One entry for each idea, however many channels it went to.
  private async refused(orgId: string) {
    const posts = await this._monthRepository.rejectedPosts(orgId, REFUSED_SHOWN * MONTH_MAX_PLATFORMS);
    return posts
      .filter((p, i) => !p.monthIdea || posts.findIndex((x) => x.weekId === p.weekId && x.monthIdea === p.monthIdea) === i)
      .slice(0, REFUSED_SHOWN)
      .map((p) => ({
        text: p.text,
        why: REJECT_REASONS.find((r) => r.key === p.rejectReason)?.label || 'they didn’t say why',
      }));
  }

  // UK dates never stop a month being written: if they can't be read, it is
  // written from the profile alone.
  private async seasonalFacts(orgId: string, monthStart: string, facts: MonthFact[]) {
    try {
      return await this._seasonalService.factsForMonth(orgId, monthStart, dateOfDay(monthStart, MONTH_DAYS - 1), facts);
    } catch (e) {
      this._logger.error(`Could not read UK dates for org=${orgId}: ${(e as Error)?.message}`);
      return [];
    }
  }

  // Each call is logged as it is billed, so a restart half-way doesn't hide it
  // from the customer's limit; what a maker only tells us at the end, then.
  private costsFor(orgId: string) {
    const logged: { usage: AiCallUsage; feature: string; saved: Promise<unknown> }[] = [];
    const onCall = (usage: AiCallUsage, checking: boolean) => {
      const feature = checking ? MONTH_CHECK_FEATURE : MONTH_FEATURE;
      if (logged.some((l) => l.usage === usage && l.feature === feature)) return;
      logged.push({ usage, feature, saved: this._aiUsageService.logCall(orgId, feature, usage) });
    };
    const logRest = async ({ usages, checkUsages, extraCostUsd }: Pick<MonthMakerOutput, 'usages' | 'checkUsages' | 'extraCostUsd'>) => {
      usages.forEach((usage) => onCall(usage, false));
      checkUsages.forEach((usage) => onCall(usage, true));
      await Promise.all(logged.map((l) => l.saved));
      if (extraCostUsd) {
        await this._aiUsageService.logDataCall(orgId, MONTH_FEATURE, { provider: 'anthropic', endpoint: 'managed-agents-session', costUsd: extraCostUsd });
      }
    };
    return { onCall, logRest };
  }

  // The posts the last thing they told us makes wrong, an idea at a time, in
  // whichever month they are. A closure told on another screen since doesn't
  // hide what came of their own news.
  private async changedBy(orgId: string, told: StoredMonth, months: StoredMonth[]) {
    const last = newsOf(told).slice(-1);
    const recent = last[0]?.closure ? [...ownNews(told).slice(-1), ...last] : last;
    const clashes = recent.flatMap((news) => news.clashes.map((clash) => ({ clash, news })));
    if (!clashes.length) return [];
    const about = months.filter(({ monthStart }) => clashes.some(({ clash }) => (clash.monthStart || told.monthStart) === monthStart));
    const posts = await this.postsIn(orgId, about);
    return about.flatMap((month) =>
      planOf(month)!.ideas.flatMap((idea) => {
        const wrong = posts
          .filter((p) => p.month === month && p.post.monthIdea === idea.id)
          .flatMap(({ post }) =>
            clashes
              .filter(({ clash, news }) => isAbout(clash, told, month, post) && (clash.gone || needsLook(clash, news, post)))
              .map(({ clash }) => ({ clash, post }))
          );
        if (!wrong.length) return [];
        const [{ post }] = wrong;
        return [{
          monthId: month.id,
          id: idea.id,
          title: idea.title,
          date: dayjs(goesOutAt(post)).tz(month.timezone).format('YYYY-MM-DD'),
          why: [...new Set(wrong.map(({ clash }) => clash.why))],
          gone: wrong.some(({ clash }) => clash.gone),
          off: wrong.some((x) => x.post.calendar?.state === 'DRAFT'),
          kept: wrong.some(({ clash }) => clash.kept),
          goingOut: wrong.some((x) => !x.clash.gone && !x.clash.kept && x.post.status === 'APPROVED' && x.post.calendar?.state !== 'DRAFT'),
        }];
      })
    );
  }

  private async present(orgId: string, month: StoredMonth, months: StoredMonth[]) {
    const { captions, status, errorMessage, demo, minLeadMs } = await this.posts(orgId, month);
    const inTrial = firstWeekOnly(await this._planService.current(orgId));
    const plan = planOf(month);
    const doubts = (month.doubts || []) as unknown as MonthProblem[];
    const about = (...keys: string[]) => doubts.filter((d) => keys.includes(d.key)).map((d) => doubtForOwner(d.problem));
    return {
      id: month.id,
      monthStart: month.monthStart,
      lastDay: dateOfDay(month.monthStart, MONTH_DAYS - 1),
      timezone: month.timezone,
      status,
      errorMessage,
      demo,
      droppedCount: month.droppedCount,
      minLeadMs,
      // the last day that is scheduled in a free trial, or null: what they
      // approve after it goes on the calendar once they pay
      approveTo: inTrial ? trialApprovesTo(month.monthStart) : null,
      // what we couldn't use yet, and the one thing each is waiting for
      held: plan?.held || [],
      questions: plan?.questions || [],
      doubts: about('month'),
      // what they have told us since, newest first
      news: newsOf(month)
        .map(({ id, text, at, status, errorMessage, needs, forUs, closure }) => ({ id, text, at, status, errorMessage, needs, forUs: !!forUs, closure: !!closure }))
        // saved, but its posts are still being taken off the calendar
        .map((n, i, { length }) => (i === length - 1 && month.newsStartedAt ? { ...n, status: 'WRITING' as const } : n))
        .reverse(),
      newsChanged: await this.changedBy(orgId, month, months),
      newsFull: ownNews(month).length >= MONTH_NEWS,
      canAddNews: stillGoing(orgId, months)[0] === month && ownNews(month).length < MONTH_NEWS && months[0].status !== OursMonthStatus.WRITING,
      ideas: (plan?.ideas || []).map((idea) => {
        const posts = captions
          .filter((c) => c.monthIdea === idea.id)
          // the owner's own words need no second opinion from us
          .map((c) => ({ ...c, doubts: c.editedAt ? [] : about(pieceKey(idea, c.platform)), madeWrong: madeWrong(months, month, c) }))
          // approved as far as the owner is concerned: it only waits for the plan
          .map((c) => (c.approvedAhead ? { ...c, status: OursCaptionStatus.APPROVED } : c));
        const ownPhoto = onTheirPhoto(posts);
        const texts = [...posts.map((p) => p.text), ...(ownPhoto ? [] : cardsOf(idea)).map((c) => [c.words, ...c.points].join('\n'))];
        return {
          id: idea.id,
          date: dateOfDay(month.monthStart, idea.day),
          kind: MONTH_KINDS.find((k) => k.key === idea.kind)?.label || '',
          title: idea.title,
          format: idea.format,
          // what the owner checks before saying yes to the month: prices,
          // news and dates, advice given in their name, and facts we added
          prices: linesNaming(PRICE, texts),
          dates: idea.shape === 'notice' ? [...new Set([idea.title, ...linesNaming(DATE, [idea.title, ...texts])])] : linesNaming(DATE, texts),
          advice: idea.advice,
          added: idea.added || [],
          // the Checker's, which it wants a yes to before that idea goes out
          doubts: about(idea.id, ...(ownPhoto ? [] : [pieceKey(idea, PICTURE_KEY), pieceKey(idea, VIDEO_KEY)])),
          posts,
        };
      }),
    };
  }
}

const PRICE = /£\s?\d+(?:[.,]\d+)*|\b\d+p\b|\b\d+\s?%|\bhalf[- ]price\b|\b\d+ for \d+\b|\bfor free\b|\bfree (?:delivery|entry|parking|quotes?|with)\b/gi;
const DATE = new RegExp(
  `\\b\\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:${'January February March April May June July August September October November December'
    .split(' ')
    .flatMap((month) => [month, month.slice(0, 3)])
    .join('|')})\\b|\\bthe \\d{1,2}(?:st|nd|rd|th)\\b`,
  'g'
);

// Every line that names a price or a date, from an idea's posts and then its
// picture. Each channel says much the same, so a line that only repeats what
// an earlier text named is left out, unless the same price is for something
// else: "A loaf is £4.50" and "Six rolls, £4.50" are both listed.
const linesNaming = (what: RegExp, texts: string[]) => {
  const named: { x: string; about: string[] }[] = [];
  return texts.flatMap((text) => {
    const lines = text
      .split(/(?<=[.!?])\s+|\n+/)
      .map((line) => ({ line, found: line.match(what) || [], about: line.toLowerCase().match(/\b(?!(?:each|only|just|from)\b)\p{L}{4,}/gu) || [] }))
      .filter(({ found, about }) => found.some((x) => !named.some((n) => n.x === x && sameSubject(n.about, about))));
    lines.forEach(({ found, about }) => found.forEach((x) => named.push({ x, about })));
    return [...new Set(lines.map(({ line }) => line))];
  });
};
// said of any price, so no sign that two lines are about the same thing
const OF_ANY_PRICE = /^(?:with|costs?|pric(?:es?|ed))$/;
const sameSubject = (a: string[], b: string[]) =>
  !a.length || !b.length || a.some((x) => !OF_ANY_PRICE.test(x) && b.some((y) => x.startsWith(y) || y.startsWith(x)));
