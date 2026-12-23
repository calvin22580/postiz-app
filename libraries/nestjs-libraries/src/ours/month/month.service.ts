// OURS: hands-off months. Writing one runs in the background, like a week of
// captions: what the business has confirmed, the UK dates, its owner's photos
// and what they have shown us → a month maker (AI or demo) → saved as drafts waiting for
// approval. The posts are caption drafts, so the owner edits, turns down and
// approves them through CaptionService, and nothing is scheduled before that.
// Off unless OURS_MONTH=true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OursMonthStatus, Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import {
  CAPTION_PLATFORMS,
  captionTimezone,
  factsFromProfile,
  hasEnoughToWrite,
  longDate,
  nextWeekStart,
  platformForProvider,
  toneFromProfile,
  weekPlatforms,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  CaptionService,
  captionWriterName,
  storedFact,
} from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { GraphicService } from '@gitroom/nestjs-libraries/ours/graphics/graphic.service';
import { NO_GRAPHIC } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { SeasonalService } from '@gitroom/nestjs-libraries/ours/seasonal/seasonal.service';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { REJECT_REASONS } from '@gitroom/nestjs-libraries/ours/memory/brand.signal';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import { PhotoService } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import { MonthDraft, MonthRepository, StoredMonth } from '@gitroom/nestjs-libraries/ours/month/month.repository';
import {
  cardsOf,
  dateOfDay,
  isMonthEnabled,
  Month,
  MONTH_DAYS,
  MONTH_KINDS,
  MONTH_MAX_PLATFORMS,
  MONTH_NEWS,
  MONTH_TIMES,
  MonthClash,
  MonthFact,
  MonthIdea,
  MonthNews,
  MonthPlatform,
  PICTURE_KEY,
  pieceKey,
  timeOfPost,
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
const goesUsed = (months: StoredMonth[]) =>
  months
    .filter((m) => m.status === OursMonthStatus.FAILED && dayjs().diff(m.startedAt, 'day') < 7)
    .reduce((sum, m) => sum + m.attempts, 0) >= MONTH_ATTEMPTS;
// The next month can be written this long before it starts: early enough to
// look through, late enough to know what is going on by then.
export const MONTH_WRITE_AHEAD_DAYS = 10;
// News takes a minute or two.
const NEWS_STALE_AFTER_MS = 10 * 60 * 1000;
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

// the most one month may cost us, in US dollars
const monthBudgetUsd = () => Number(process.env.OURS_MONTH_MAX_USD) || 2;
// and one piece of news
const NEWS_BUDGET_USD = 1;

export const createMonthMaker = (budgetUsd = monthBudgetUsd()): MonthMaker & MonthNewsWriter =>
  captionWriterName() === 'anthropic'
    ? new AnthropicMonthMaker(undefined, undefined, undefined, budgetUsd)
    : new DemoMonthMaker();

const planOf = (month: StoredMonth) => month.plan as unknown as Month | null;
const newsOf = (month: StoredMonth) => month.news as unknown as MonthNews[];

// The owner's news as a fact, in their own words and with the day they said it.
const newsFact = (month: Pick<StoredMonth, 'monthStart'>, { id, text, at }: MonthNews, tz: string): MonthFact => ({
  id: `news.${month.monthStart}.${id}`,
  field: 'news',
  label: 'Your news',
  value: `Written by the owner on ${longDate(dayjs(at).tz(tz).format('YYYY-MM-DD'))}: ${text}`,
});

// An idea's posts, each at its own time, waiting for approval.
const draftsOf = (month: Pick<StoredMonth, 'monthStart' | 'timezone'>, idea: MonthIdea, facts: MonthFact[]): MonthDraft[] =>
  idea.posts.map((post) => ({
    platform: post.platform,
    scheduledFor: dayjs
      .tz(`${dateOfDay(month.monthStart, idea.day)} ${timeOfPost(idea, post.platform)}`, 'YYYY-MM-DD HH:mm', month.timezone)
      .toDate(),
    theme: idea.title,
    text: post.text,
    facts: facts.filter((f) => post.factIds.includes(f.id)).map(storedFact),
    graphicLayout: idea.format === 'text' ? NO_GRAPHIC : null,
    monthIdea: idea.id,
  }));

type ShownPost = Awaited<ReturnType<CaptionService['show']>>['captions'][number];
const goesOutAt = (post: ShownPost) => post.calendar?.publishDate || post.scheduledFor;
// waiting for a yes, or approved and still in the calendar
const stillToCome = (post: ShownPost) =>
  post.status !== 'REJECTED' &&
  (!post.calendar || (post.calendar.state === 'QUEUE' && !post.calendar.deleted)) &&
  goesOutAt(post).getTime() > Date.now();

// Why the owner's news makes a post wrong, until they have dealt with it: a
// waiting one by changing or approving it, one we took off the calendar by
// putting it back, and one we couldn't take off by changing it there.
const madeWrong = (month: StoredMonth, post: ShownPost) =>
  newsOf(month).flatMap(({ at, clashes }) =>
    clashes
      .filter((c) => c.key === pieceKey({ id: post.monthIdea! }, post.platform))
      .filter(({ off }) => {
        if (post.status !== 'APPROVED') return !post.editedAt || post.editedAt < new Date(at);
        if (off) return post.calendar?.state === 'DRAFT' && !post.calendar.deleted;
        return off === false && stillToCome(post) && !post.calendar?.edited;
      })
      .map((c) => c.why)
  );

// The first day and time a new post in this month can still go out; null once
// the month is over.
export const earliestSlot = (monthStart: string, tz: string, now: Date = new Date()): Pick<MonthIdea, 'day' | 'time'> | null => {
  const ready = dayjs(now).add(NEWS_LEAD_MINUTES, 'minute');
  for (let day = Math.max(0, ready.tz(tz).startOf('day').diff(dayjs.tz(monthStart, tz), 'day')); day < MONTH_DAYS; day++) {
    const slot = MONTH_TIMES.find((t) => dayjs.tz(`${dateOfDay(monthStart, day)} ${t.time}`, 'YYYY-MM-DD HH:mm', tz).isAfter(ready));
    if (slot) return { day, time: slot.key };
  }
  return null;
};

// The Monday the next month starts on: after the one already written, or the
// coming Monday.
export const nextMonthStart = (tz: string, written?: Pick<StoredMonth, 'monthStart'>, now: Date = new Date()) => {
  const monday = nextWeekStart(tz, now);
  const after = written ? dateOfDay(written.monthStart, MONTH_DAYS) : '';
  return after > monday ? after : monday;
};

@Injectable()
export class MonthService {
  private _logger = new Logger(MonthService.name);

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
    private _photoService: PhotoService
  ) {}

  // The month screen: the latest month, which business it belongs to, and
  // when the next one can be written.
  async getMonth(orgId: string) {
    if (!isMonthEnabled()) {
      return { enabled: false, organizationId: orgId, month: null, next: null, usesTemplates: false };
    }
    const months = await this.months(orgId);
    const ready = months.find((m) => m.status === OursMonthStatus.READY);
    const start = nextMonthStart(captionTimezone(), ready);
    // a next month that couldn't be written doesn't hide the one the owner has
    const failed = months[0]?.status === OursMonthStatus.FAILED ? months[0] : null;
    const shown = (failed && ready) || months[0];
    return {
      enabled: true,
      organizationId: orgId,
      month: shown ? await this.present(orgId, shown) : null,
      next: {
        start,
        from: dayjs(start).subtract(MONTH_WRITE_AHEAD_DAYS, 'day').format('YYYY-MM-DD'),
        canWrite: !goesUsed(months),
        errorMessage: failed && failed !== shown ? failed.errorMessage : null,
        channels: { ...(await this.channels(orgId, ready)), atMost: MONTH_MAX_PLATFORMS },
      },
      usesTemplates: captionWriterName() === 'demo',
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
    const facts = factsFromProfile(profile.fields);
    if (!hasEnoughToWrite(facts)) {
      throw new HttpException('Add your business name and what you do or offer to your profile first.', 400);
    }
    await this._planService.assertCanWriteMonth(orgId);

    const tz = captionTimezone();
    const months = await this.months(orgId);
    if (months[0]?.status === OursMonthStatus.WRITING) {
      return this.getMonth(orgId);
    }
    const ready = months.find((m) => m.status === OursMonthStatus.READY);
    const start = nextMonthStart(tz, ready);
    const from = dayjs(start).subtract(MONTH_WRITE_AHEAD_DAYS, 'day');
    if (from.format('YYYY-MM-DD') > dayjs().tz(tz).format('YYYY-MM-DD')) {
      throw new HttpException(`Your next month can be written from ${from.format('DD/MM/YYYY')}.`, 400);
    }
    if (goesUsed(months)) {
      throw new HttpException('We’ve tried this month a few times and it isn’t working. Please get in touch and we’ll sort it out.', 400);
    }
    const { connected, chosen } = await this.channels(orgId, ready);
    const platforms = picked ? connected.filter((p) => picked.includes(p)) : chosen;
    if (!platforms.length) {
      throw new HttpException('Pick at least one connected channel for your month.', 400);
    }
    const month = await this._monthRepository.claimMonth(orgId, start, tz, MONTH_ATTEMPTS);
    if (!month) {
      return this.getMonth(orgId);
    }
    // background: the request returns now, the screen polls for progress
    this.runWriting(orgId, month, facts, toneFromProfile(profile.fields), platforms, months).catch((e) =>
      this._logger.error(`Month writing crashed for org=${orgId}: ${e?.message}`)
    );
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
    try {
      maker ??= createMonthMaker();
      await this._brandMemoryService.learn(orgId);
      const facts = [
        ...profileFacts,
        ...(await this.seasonalFacts(orgId, month.monthStart)),
        // told once already, so it only counts for what still holds
        ...earlier.flatMap((m) =>
          newsOf(m)
            .filter((n) => dayjs(month.monthStart).diff(n.at, 'day') <= NEWS_KNOWN_DAYS)
            .map((n) => newsFact(m, n, month.timezone))
        ),
      ];
      const brief = await this._brandMemoryService.brief(orgId);
      const kit = await this._graphicService.getBrandKit(orgId);
      const photos = await this._photoService.forMonth(orgId, earlier.flatMap((m) => planOf(m)?.ideas.flatMap(cardsOf).map((c) => c.photoId) || []));
      let output: MonthMakerOutput;
      try {
        output = await maker.make({
          facts,
          tone,
          voice: brief ? brief.split('\n\n') : [],
          refused: await this.refused(orgId),
          recentTitles: earlier.flatMap((m) => planOf(m)?.ideas.map((i) => i.title) || []),
          colour: kit.colour,
          platforms,
          photos,
          from: month.monthStart,
        });
      } catch (e) {
        if (e instanceof MonthMakerError) await this.logCosts(orgId, e);
        throw e;
      }
      await this.logCosts(orgId, output);
      const drafts = output.month.ideas.flatMap((idea) => draftsOf(month, idea, facts));
      this._logger.log(`Month for org=${orgId} (${maker.name}): ${output.month.ideas.length} ideas, ${drafts.length} posts, left out ${output.dropped.length}, doubts ${output.doubts.length}`);
      if (!drafts.length) {
        throw new MonthMakerError(NOTHING_SURE);
      }
      const saved = await this._monthRepository.finishMonth(orgId, month.id, month.startedAt, {
        writer: maker.name,
        plan: output.month as unknown as Prisma.InputJsonValue,
        doubts: output.doubts as unknown as Prisma.InputJsonValue,
        droppedCount: output.dropped.length,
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
  // still to come.
  async addNews(orgId: string, shownOrgId: string, monthId: string, text: string) {
    if (!isMonthEnabled()) {
      throw new HttpException('Not found', 404);
    }
    if (shownOrgId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
    const month = await this._monthRepository.getMonth(orgId, monthId);
    if (month?.status !== OursMonthStatus.READY) {
      throw new HttpException('Month not found', 404);
    }
    const earliest = earliestSlot(month.monthStart, month.timezone);
    if (!earliest) {
      throw new HttpException('This month is over. Write your next one, then tell us what’s new.', 400);
    }
    if (newsOf(month).length >= MONTH_NEWS) {
      throw new HttpException('That’s all the news one month can take. You can still write your own posts in the calendar.', 400);
    }
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (!profile || profile.status !== 'READY') {
      throw new HttpException('Set up your business profile first, so we know what to write about.', 400);
    }
    await this._planService.assertCanWriteMonth(orgId);
    const started = await this._monthRepository.startNews(orgId, monthId, new Date(), text);
    if (!started) {
      throw new HttpException('We’re still working on the last thing you told us. Give it a minute, then try again.', 409);
    }
    // background, as for a month: the screen polls
    this.runNews(orgId, started, earliest, factsFromProfile(profile.fields), toneFromProfile(profile.fields)).catch((e) =>
      this._logger.error(`Month news crashed for org=${orgId}: ${e?.message}`)
    );
    return this.getMonth(orgId);
  }

  async runNews(
    orgId: string,
    month: StoredMonth,
    earliest: Pick<MonthIdea, 'day' | 'time'>,
    profileFacts: MonthFact[],
    tone: string,
    maker?: MonthNewsWriter
  ) {
    const startedAt = month.newsStartedAt!;
    const told = newsOf(month).slice(-1)[0];
    const finish = (changes: Partial<MonthNews>, more: Omit<Parameters<MonthRepository['finishNews']>[3], 'news'> = {}) =>
      this._monthRepository.finishNews(orgId, month.id, startedAt, {
        ...more,
        news: [...newsOf(month).slice(0, -1), { ...told, ...changes }] as unknown as Prisma.InputJsonValue,
      });
    try {
      maker ??= createMonthMaker(NEWS_BUDGET_USD);
      const plan = planOf(month)!;
      const news = { ...newsFact(month, told, month.timezone), trueFrom: dayjs(told.at).tz(month.timezone).format('YYYY-MM-DD') };
      const facts = [
        ...profileFacts,
        ...(await this.seasonalFacts(orgId, month.monthStart)),
        ...newsOf(month).slice(0, -1).map((n) => newsFact(month, n, month.timezone)),
        news,
      ];
      const brief = await this._brandMemoryService.brief(orgId);
      const now = await this.asItStands(orgId, month);
      let output: MonthNewsOutput;
      try {
        output = await maker.addNews({
          id: told.id,
          news,
          month: now,
          earliest,
          facts,
          tone,
          voice: brief ? brief.split('\n\n') : [],
          refused: await this.refused(orgId),
          // what has gone out or been turned down isn't written again
          recentTitles: plan.ideas.filter((i) => !now.ideas.some((x) => x.id === i.id)).map((i) => i.title),
          photos: await this._photoService.forMonth(orgId, now.ideas.flatMap(cardsOf).map((c) => c.photoId)),
          platforms: [...new Set(plan.ideas.flatMap((i) => i.platforms))],
          from: month.monthStart,
        });
      } catch (e) {
        if (e instanceof MonthMakerError) await this.logCosts(orgId, e);
        throw e;
      }
      await this.logCosts(orgId, { ...output, extraCostUsd: 0 });
      const { idea, needs, doubts } = output;
      const clashes = await this.takeOff(orgId, month, output.clashes);
      this._logger.log(`News for org=${orgId}: ${idea ? 'a post' : 'no post'}, ${clashes.length} it makes wrong, ${clashes.filter((c) => c.off).length} taken off the calendar`);
      const saved = await finish(
        { status: 'READY', needs, clashes },
        idea
          ? {
              plan: { ...plan, ideas: [...plan.ideas, idea].sort((a, b) => a.day - b.day) } as unknown as Prisma.InputJsonValue,
              doubts: [...((month.doubts || []) as unknown as MonthProblem[]), ...doubts] as unknown as Prisma.InputJsonValue,
              drafts: draftsOf(month, idea, facts),
            }
          : {}
      );
      if (!saved) {
        this._logger.warn(`News ${told.id} of month ${month.id} for org=${orgId} was no longer being worked on; results discarded`);
      }
    } catch (e) {
      this._logger.error(`Month news failed for org=${orgId}: ${(e as Error)?.stack}`);
      await finish({ status: 'FAILED', errorMessage: e instanceof MonthMakerError ? e.ownerMessage : NEWS_ERROR });
    }
  }

  private posts(orgId: string, month: StoredMonth) {
    return this._captionService.show(orgId, { ...month, weekStart: month.monthStart, preferences: null });
  }

  // The posts still to come, worded as they are today and on the days they go
  // out: the owner may have changed or moved them, here or in the calendar.
  private async asItStands(orgId: string, month: StoredMonth): Promise<Month> {
    const plan = planOf(month)!;
    const coming = (await this.posts(orgId, month)).captions.filter(stillToCome);
    return {
      ...plan,
      ideas: plan.ideas.flatMap((idea) => {
        const posts = coming.filter((c) => c.monthIdea === idea.id);
        if (!posts.length) return [];
        const day = dayjs(goesOutAt(posts[0])).tz(month.timezone).startOf('day').diff(dayjs.tz(month.monthStart, month.timezone), 'day');
        return [{
          ...idea,
          day,
          posts: idea.posts.flatMap((p) => {
            const post = posts.find((c) => c.platform === p.platform);
            return post ? [{ ...p, text: post.calendar?.edited ? post.calendar.text : post.text }] : [];
          }),
        }];
      }),
    };
  }

  // An approved post the news makes wrong comes off the calendar until the
  // owner has looked at it. One still waiting for a yes only says why.
  private async takeOff(orgId: string, month: StoredMonth, clashes: MonthClash[]) {
    if (!clashes.length) return [];
    // read again: the owner may have approved, changed or moved some meanwhile
    const coming = (await this.posts(orgId, month)).captions.filter(stillToCome);
    const looked: MonthClash[] = [];
    for (const clash of clashes) {
      const post = coming.find((c) => clash.key === pieceKey({ id: c.monthIdea! }, c.platform));
      if (!post) continue;
      looked.push({
        ...clash,
        ...(post.status === 'APPROVED' ? { off: await this._captionService.takeOffCalendar(orgId, post.id) } : {}),
      });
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
      const news = newsOf(waiting).map((n) => (n.status === 'WRITING' ? { ...n, status: 'FAILED', errorMessage: NEWS_ERROR } : n));
      await this._monthRepository.finishNews(orgId, waiting.id, waiting.newsStartedAt!, { news: news as unknown as Prisma.InputJsonValue });
    }
    return this._monthRepository.getMonths(orgId, MONTHS_SHOWN);
  }

  // The channels the business has connected that a post can be approved onto,
  // and the ones a month is for unless the owner picks others: all of them, or
  // with more than a month covers, those their last month was for, else the
  // first few. With none connected it is for the first two we would suggest.
  private async channels(orgId: string, last?: StoredMonth): Promise<{ connected: MonthPlatform[]; chosen: MonthPlatform[] }> {
    const channels = await this._integrationService.getIntegrationsList(orgId);
    const providers = channels.filter((c) => !c.disabled).map((c) => platformForProvider(c.providerIdentifier)?.key);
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
  private async seasonalFacts(orgId: string, monthStart: string) {
    try {
      return await this._seasonalService.factsForMonth(orgId, monthStart, dateOfDay(monthStart, MONTH_DAYS - 1));
    } catch (e) {
      this._logger.error(`Could not read UK dates for org=${orgId}: ${(e as Error)?.message}`);
      return [];
    }
  }

  private async logCosts(orgId: string, { usages, checkUsages, extraCostUsd }: Pick<MonthMakerOutput, 'usages' | 'checkUsages' | 'extraCostUsd'>) {
    for (const usage of usages) await this._aiUsageService.logCall(orgId, MONTH_FEATURE, usage);
    for (const usage of checkUsages) await this._aiUsageService.logCall(orgId, MONTH_CHECK_FEATURE, usage);
    if (extraCostUsd) {
      await this._aiUsageService.logDataCall(orgId, MONTH_FEATURE, { provider: 'anthropic', endpoint: 'managed-agents-session', costUsd: extraCostUsd });
    }
  }

  private async present(orgId: string, month: StoredMonth) {
    const { captions, status, errorMessage, demo, minLeadMs } = await this.posts(orgId, month);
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
      // what we couldn't use yet, and the one thing each is waiting for
      held: plan?.held || [],
      questions: plan?.questions || [],
      doubts: about('month'),
      // what they have told us since, newest first
      news: [...newsOf(month)].reverse().map(({ id, text, at, status, errorMessage, needs }) => ({ id, text, at, status, errorMessage, needs })),
      canAddNews: status === 'READY' && newsOf(month).length < MONTH_NEWS && !!earliestSlot(month.monthStart, month.timezone),
      ideas: (plan?.ideas || []).map((idea) => {
        const posts = captions
          .filter((c) => c.monthIdea === idea.id)
          // the owner's own words need no second opinion from us
          .map((c) => ({ ...c, doubts: c.editedAt ? [] : about(pieceKey(idea, c.platform)), madeWrong: madeWrong(month, c) }));
        const texts = [...posts.map((p) => p.text), ...cardsOf(idea).map((c) => [c.words, ...c.points].join('\n'))];
        return {
          id: idea.id,
          date: dateOfDay(month.monthStart, idea.day),
          kind: MONTH_KINDS.find((k) => k.key === idea.kind)?.label || '',
          title: idea.title,
          format: idea.format,
          // what the owner checks before saying yes to the month: prices,
          // news and dates, and advice given in their name
          prices: linesNaming(PRICE, texts),
          dates: idea.shape === 'notice' ? [idea.title] : linesNaming(DATE, texts),
          advice: idea.advice,
          // the Checker's, which it wants a yes to before that idea goes out
          doubts: about(idea.id, pieceKey(idea, PICTURE_KEY), pieceKey(idea, VIDEO_KEY)),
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
// an earlier text named is left out.
const linesNaming = (what: RegExp, texts: string[]) => {
  const named = new Set<string>();
  return texts.flatMap((text) => {
    const lines = text
      .split(/(?<=[.!?])\s+|\n+/)
      .map((line) => ({ line, found: line.match(what) || [] }))
      .filter(({ found }) => found.some((x) => !named.has(x)));
    lines.forEach(({ found }) => found.forEach((x) => named.add(x)));
    return [...new Set(lines.map(({ line }) => line))];
  });
};
