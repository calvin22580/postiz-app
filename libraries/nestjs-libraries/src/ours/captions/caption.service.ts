// OURS (2026-12-17): consume the scheduler hold in the same transaction as the post.
// OURS: a week of captions from the business profile. Writing runs in the
// background: profile facts → writer (AI or demo) → keep only captions whose
// details are all in the profile → save as drafts waiting for approval.
// Nothing is scheduled until the owner approves a caption, and in this
// milestone a caption can only be scheduled on a Sandbox channel.
import { assertCaptionScope, captionBudgetOn, CaptionWeekBudget } from './caption.week.budget';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import {
  CreationMethod,
  OursCaptionStatus,
  OursCaptionWeekStatus,
  Prisma,
} from '@prisma/client';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { CreatePostDto } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';
import { countLength } from '@gitroom/helpers/utils/count.length';
import { timer } from '@gitroom/helpers/utils/timer';
import { channelSuffixes, labelText } from '@gitroom/helpers/ours/channel.label';
import { approvalChannelDisabledMessage } from '@gitroom/nestjs-libraries/ours/publishing/channel.availability';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  CaptionRepository,
  StoredCaptionDraft,
  StoredCaptionWeek,
} from '@gitroom/nestjs-libraries/ours/captions/caption.repository';
import {
  CAPTION_PLATFORMS,
  CaptionFact,
  CaptionPlatform,
  captionTimezone,
  factsFromProfile,
  hasEnoughToWrite,
  isLearnedFact,
  isRealChannelPostsEnabled,
  isSeasonalFact,
  longDate,
  nextWeekStart,
  platformForProvider,
  POSTING_DAYS,
  scheduledFor,
  toneFromProfile,
  weekPlatforms,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  groundCaptions,
  unsupportedDetails,
  withoutCitedDates,
} from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import {
  CaptionWriter,
  CaptionWriterError,
  CaptionWriterWithUsageError,
  RawCaptionPlan,
} from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { AnthropicCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/anthropic.caption.writer';
import { DemoCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/demo.caption.writer';
import {
  applyChecks,
  CaptionChecker,
  CaptionCheckerError,
  captionsToCheck,
} from '@gitroom/nestjs-libraries/ours/captions/checkers/caption.checker';
import { AnthropicCaptionChecker } from '@gitroom/nestjs-libraries/ours/captions/checkers/anthropic.caption.checker';
import { DemoCaptionChecker } from '@gitroom/nestjs-libraries/ours/captions/checkers/demo.caption.checker';
import {
  isSandboxEnabled,
  SANDBOX_IDENTIFIER,
} from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';
import { GraphicService } from '@gitroom/nestjs-libraries/ours/graphics/graphic.service';
import {
  GRAPHIC_SIZES,
  graphicContent,
  GraphicLayout,
  isGraphicLayout,
  layoutForDay,
  NO_GRAPHIC,
} from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { SeasonalService } from '@gitroom/nestjs-libraries/ours/seasonal/seasonal.service';
import { BusinessFactService } from '@gitroom/nestjs-libraries/ours/learning/business.fact.service';
import { PLAN_LIMIT_STATUS, PlanService, UsageTicket } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { ChargedPostsService } from '@gitroom/nestjs-libraries/ours/plans/charged.posts.service';
import { CalendarRepository, savedRootId } from '@gitroom/nestjs-libraries/ours/plans/calendar.repository';
import { CalendarPost, PerformanceService } from '@gitroom/nestjs-libraries/ours/performance/performance.service';
import { WriterPreferences } from '@gitroom/nestjs-libraries/ours/performance/performance.insights';
import { BrandSignalService } from '@gitroom/nestjs-libraries/ours/memory/brand.signal.service';
import { RejectReason } from '@gitroom/nestjs-libraries/ours/memory/brand.signal';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import { PhotoService } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import { isPhotoEditingEnabled, MADE_WITH_AI_SETTING } from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { MonthMediaService, TryAgain } from '@gitroom/nestjs-libraries/ours/month/month.media.service';
import { firstWeekOnly } from '@gitroom/nestjs-libraries/ours/month/month.plan';

dayjs.extend(utc);
dayjs.extend(timezone);

export const CAPTIONS_FEATURE = 'captions';
export const CAPTION_REWRITE_FEATURE = 'caption-rewrite';
// Content engine E2: the Checker's calls, for a week and for a rewrite
export const CAPTION_CHECK_FEATURE = 'caption-check';
// Each AI rewrite is a billed call, so a caption can be rewritten a few times
// only; after that the owner can still edit it themselves.
export const MAX_REWRITES = 5;
const STALE_AFTER_MS = 10 * 60 * 1000;
const weekAttempt = (week: Pick<StoredCaptionWeek, 'id' | 'startedAt'>) =>
  `${week.id}:${week.startedAt.getTime()}`;
const WRITING_ERROR = 'Something went wrong while writing your captions. Please try again.';
const BUSINESS_SWITCHED =
  'You switched to another business in another tab or window, so nothing was started. Reload this page before making any changes.';
// Leave the scheduler a little time to pick a post up.
export const MIN_LEAD_MS = 5 * 60 * 1000;
// The most seconds an approval takes from claiming a post to having it in the
// calendar (its picture is already drawn, a month's video already made).
const BEING_APPROVED_S = 20;
// An approval takes seconds. One that has had no calendar post for this long
// was cut off by a restart.
const CUT_OFF_AFTER_MS = 10 * 60 * 1000;
// Approved before this, a post can be on the calendar without its draft saying
// so. Since the January 2027 release the two are saved together, so a draft
// without one has none, and a post the owner made for the same minute is never
// taken for it. Later than that release on purpose: sooner could post twice.
const SAVED_APART_UNTIL = new Date('2027-02-01T00:00:00Z');
// QA R11-003: what a post's graphic is drawn from when it is approved: when
// the business profile and the brand kit last changed (null: there is none).
// A month's posts also use the owner's photos: which versions, by idea.
export interface GraphicSource {
  profile: Date | string | null;
  brandKit: Date | string | null;
  photos?: Map<string, string>;
}
const stamp = (at: Date | string | null) => (at ? new Date(at).getTime() : '-');
const photosOfIdea = (d: { monthIdea?: string | null }, drawnFrom: GraphicSource | null) =>
  (d.monthIdea && drawnFrom?.photos?.get(d.monthIdea)) || null;
// QA R11-003: a post's version, as the screen shows it and an approval sends
// it back. Any change to the post (an edit, a rewrite, its layout) makes a
// new one. For a post with a graphic, so does a change to the profile or
// brand kit it is drawn from: the approved post never carries a picture that
// differs from the one shown.
export const captionVersion = (d: { updatedAt: Date; monthIdea?: string | null }, drawnFrom?: GraphicSource | null) =>
  drawnFrom
    ? [d.updatedAt.toISOString(), stamp(drawnFrom.profile), stamp(drawnFrom.brandKit), photosOfIdea(d, drawnFrom)].filter(Boolean).join('~')
    : d.updatedAt.toISOString();
// QA R13-001: whether a version the screen showed is still the post's own
// (its updatedAt). Saving an edit replaces only the words, so a change to the
// profile or brand kit a graphic is drawn from doesn't refuse it.
const sameText = (version: string | undefined, d: { updatedAt: Date }) =>
  !!version && version.split('~')[0] === d.updatedAt.toISOString();
// A post as the owner saw it, from an "Approve all"
export interface SeenCaption {
  id: string;
  version: string;
  // photo touch-ups: the version of the post's photo the owner saw (none: no photo)
  photoVersion?: number | null;
}
// What the owner said yes to before their paid plan started: where the post
// goes, and the post as they saw it. Kept with the post (approvedAhead).
export interface ApprovedAhead {
  channelId: string;
  choice: string | null;
  version: string;
  photoVersion: number | null;
  // when they said it (an ISO time)
  at: string;
}
// what tells apart channels of the same name, as the calendar works it out
const namedChannel = (i: { id: string; name: string; customName?: string | null; providerIdentifier: string; profile?: string | null }) => ({
  id: i.id,
  name: i.customName || i.name,
  identifier: i.providerIdentifier,
  display: i.profile,
});
// Sandbox channels, and with real posts switched on, channels of a platform we write for
const schedulable = (identifier: string, sandboxEnabled: boolean, realEnabled: boolean) =>
  (sandboxEnabled && identifier === SANDBOX_IDENTIFIER) || (realEnabled && !!platformForProvider(identifier));

const CHANGED_SINCE_SEEN =
  'A post changed after you opened this page, so nothing was approved. Check the latest version before approving it.';
// QA R13-001: an edit over words changed elsewhere since the editor opened
const CHANGED_WHILE_EDITING =
  'This post was changed somewhere else after you started editing it, so your changes haven’t been saved. Check the latest version first.';
// photo touch-ups: another picture was chosen for the post meanwhile
const PICTURE_CHANGED =
  'This post’s picture was changed somewhere else a moment ago, so your choice wasn’t saved. Check the latest version first.';
// approved in another tab, or changed, between the check and the write
const JUST_CHANGED = 'This post was approved or changed a moment ago. Please check it and try again.';
// changedSinceSeen tells the screen to reload the posts and say why (and
// "Approve all" to stop)
const changedSinceSeen = (message = CHANGED_SINCE_SEEN) =>
  new HttpException({ statusCode: 409, message, changedSinceSeen: true }, 409);

export const captionWriterName = (): CaptionWriter['name'] =>
  process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'demo';

export const createCaptionWriter = (): CaptionWriter =>
  captionWriterName() === 'anthropic'
    ? new AnthropicCaptionWriter()
    : new DemoCaptionWriter();

// Content engine E2: the Checker runs only when switched on, and stays off
// until the test set shows it helps (ours/docs/content-engine.md).
export const createCaptionChecker = (): CaptionChecker | null =>
  process.env.OURS_CAPTION_CHECKER !== 'true'
    ? null
    : captionWriterName() === 'anthropic'
    ? new AnthropicCaptionChecker()
    : new DemoCaptionChecker();

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The post editor stores HTML paragraphs; captions are plain text.
export const captionToHtml = (text: string) =>
  text
    .split('\n')
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('');

// The approved wording against the calendar post's own (QA R12-004): the
// owner can edit an approved post in the calendar, and the weekly screen
// must not go on showing the old words as the ones that go out. Spacing and
// paragraph markup don't count as an edit.
const sameWords = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
export const calendarWording = (approved: string, post: CalendarPost) => ({
  ...post,
  edited: !sameWords(approved, post.text),
});

// What a draft keeps of each fact it used: a UK date keeps its source, so the
// screen can link to it.
export const storedFact = (f: Omit<CaptionFact, 'field'> & { field: string }) => ({
  id: f.id,
  field: f.field,
  value: f.value,
  ...(f.label ? { label: f.label } : {}),
  ...(f.date ? { date: f.date } : {}),
  ...(f.source ? { source: f.source } : {}),
});

// Content engine E1: which post a signal is about.
const signalTarget = (d: Pick<StoredCaptionDraft, 'id' | 'weekId' | 'platform' | 'theme'>) => ({
  draftId: d.id,
  weekId: d.weekId,
  platform: d.platform,
  theme: d.theme,
});

// The posting days of a week as dates, for the writer (YYYY-MM-DD).
// "Monday 23 November 2026, 18:30": a caption's posting day and its
// platform's time, for the Checker
const postingTime = (day: string, platform: string) => {
  const time = CAPTION_PLATFORMS.find((p) => p.key === platform)?.time;
  return time ? `${day}, ${time}` : day;
};

const postingDates = (weekStart: string) =>
  POSTING_DAYS.map((_, i) => dayjs(weekStart).add(i, 'day').format('YYYY-MM-DD'));

// photo touch-ups: the photo a post was to carry is no longer there
const PHOTO_GONE = 'The photo chosen for this post was deleted, so it has its graphic again. Check it and approve it again.';
// the photo was touched up, or another version chosen, after the owner saw it
const PHOTO_CHANGED = 'The photo on this post changed. Check it and approve it again.';

@Injectable()
export class CaptionService {
  private _logger = new Logger(CaptionService.name);

  constructor(
    private _captionRepository: CaptionRepository,
    private _businessProfileService: BusinessProfileService,
    private _aiUsageService: AiUsageService,
    private _integrationService: IntegrationService,
    private _postsService: PostsService,
    private _graphicService: GraphicService,
    private _seasonalService: SeasonalService,
    private _planService: PlanService,
    private _performanceService: PerformanceService,
    private _brandSignalService: BrandSignalService,
    private _brandMemoryService: BrandMemoryService,
    private _photoService: PhotoService,
    private _calendar?: CalendarRepository,
    private _businessFactService?: BusinessFactService,
    private _monthMedia?: MonthMediaService,
    private _charged?: ChargedPostsService
  ) {}

  async getWeek(orgId: string) {
    const nextWeek = nextWeekStart(captionTimezone());
    let week = await this._captionRepository.latestWeek(orgId);
    if (!week) {
      return { week: null, nextWeekStart: nextWeek };
    }
    if (
      week.status === OursCaptionWeekStatus.WRITING &&
      Date.now() - week.startedAt.getTime() > STALE_AFTER_MS
    ) {
      const errorMessage = 'Writing your captions took too long. Please try again.';
      const { count } = await this._captionRepository.failWeek(
        orgId, week.id, errorMessage, week.startedAt
      );
      const released = count === 1 && await this._planService.releaseStale?.(orgId, 'captionWeeks', weekAttempt(week));
      if (count === 1 && !released) {
        week = { ...week, status: OursCaptionWeekStatus.FAILED, errorMessage };
      } else {
        // A retry can also start while Autumn is releasing the old hold.
        week = await this._captionRepository.latestWeek(orgId);
        if (!week) {
          return { week: null, nextWeekStart: nextWeek };
        }
      }
    }
    return { week: await this.show(orgId, week), nextWeekStart: nextWeek };
  }

  // A week and its posts, as the screen shows them. A hands-off month's posts
  // are drafts too, so its screen gets them from here, with the same versions.
  // lastDay: the last day it was written for, when it isn't a week.
  async show(orgId: string, week: StoredCaptionWeek, lastDay = postingDates(week.weekStart).pop()!) {
    let drafts =
      week.status === OursCaptionWeekStatus.READY
        ? await this._captionRepository.getDrafts(orgId, week.id)
        : [];
    // never shown as scheduled when a restart kept it off the calendar
    if (drafts.some((d) => d.status === OursCaptionStatus.APPROVED && d.postId === null && d.approvedAt && Date.now() - d.approvedAt.getTime() > CUT_OFF_AFTER_MS)) {
      await this.finishCutOff(orgId);
      drafts = await this._captionRepository.getDrafts(orgId, week.id);
    }
    // graphics fall back to a layout the profile can fill, so show that one
    const profile = drafts.length
      ? (await this._businessProfileService.getProfile(orgId)).profile
      : null;
    // QA R11-003: part of the version of each post with a graphic
    const drawnFrom = drafts.length ? await this.drawnFrom(orgId, drafts[0], profile) : null;
    // approved posts as they are in the calendar now (moved, sent, deleted)
    const calendar = await this._performanceService.calendarPosts(
      orgId,
      drafts.flatMap((d) => (d.postId ? [d.postId] : []))
    );
    return this.present(week, drafts, profile, calendar, drawnFrom, await this.photosOf(orgId, drafts), await this.factsToCheck(orgId, week, lastDay, drafts, profile?.fields as ProfileFields | undefined));
  }

  // The weekly screen: the week, and which business it belongs to, so the
  // screen can tell another business's week (after a switch in another tab
  // or window) from its own.
  // OURS (2026-12-15): a snapshot for the next write, independent of the
  // writer stored on any previous week. No writer is created for this read.
  async getWeekForScreen(orgId: string) {
    return {
      ...(await this.getWeek(orgId)),
      organizationId: orgId,
      nextWeekUsesTemplates: captionWriterName() === 'demo',
    };
  }

  // The weekly screen's "Write next week's posts", with the business the
  // screen was showing. Before anything else (the profile read, a week from
  // the plan's allowance, a week claimed): refused when the signed-in
  // session is on another business. businessSwitched tells the screen to ask
  // for a reload rather than offer a retry.
  async startWritingFromScreen(orgId: string, shownOrgId: string) {
    if (!shownOrgId || shownOrgId !== orgId) {
      throw new HttpException(
        { statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true },
        409
      );
    }
    return {
      ...(await this.startWriting(orgId)),
      organizationId: orgId,
      nextWeekUsesTemplates: captionWriterName() === 'demo',
    };
  }

  async startWriting(orgId: string) {
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (!profile || profile.status !== 'READY') {
      throw new HttpException(
        'Set up your business profile first, so we know what to write about.',
        400
      );
    }
    const tz = captionTimezone();
    const weekStart = nextWeekStart(tz);
    const days = postingDates(weekStart);
    const facts = await this.factsFor(orgId, profile.fields, days[days.length - 1], days[0]);
    // the demo writer only uses the profile
    if (!hasEnoughToWrite(captionWriterName() === 'demo' ? facts.filter((f) => !isLearnedFact(f)) : facts)) {
      throw new HttpException(
        'Add your business name and what you do or offer to your profile first.',
        400
      );
    }

    // OURS (2026-12-14): refuse an out-of-scope week before taking a plan unit.
    if (captionBudgetOn()) {
      try {
        assertCaptionScope(orgId, weekStart);
      } catch {
        throw new HttpException('Writing is unavailable for this week.', 400);
      }
    }
    const current = (await this.getWeek(orgId)).week;
    if (current?.status === OursCaptionWeekStatus.WRITING) {
      return this.getWeek(orgId);
    }
    if (
      current?.status === OursCaptionWeekStatus.READY &&
      current.weekStart === weekStart
    ) {
      throw new HttpException('Next week’s captions are already written.', 400);
    }

    // Milestone 7: one week from the plan's monthly allowance
    const ticket = await this._planService.claim(orgId, 'captionWeeks');
    let week: StoredCaptionWeek | null = null;
    try {
      week = await this._captionRepository.claimWeek(orgId, weekStart, tz, ticket.period);
    } finally {
      // Only a failed claim or a lost race leaves the ticket with us.
      // Once WRITING, the attempt owns it even if preparation fails.
      if (!week) {
        await this._planService.giveBack(orgId, ticket);
      }
    }
    if (!week) {
      return this.getWeek(orgId);
    }
    try {
      if (ticket.period === null) this._planService.trackAttempt(orgId, ticket, weekAttempt(week));
      const platforms = await this.platformsForWeek(orgId);
      // Milestone 6: UK dates that fit this week, if the owner wants them
      const seasonal = await this.seasonalFacts(orgId, weekStart);
      // Milestone 8: kinds of post that clearly did better or worse before
      const preferences = await this._performanceService.writerPreferences(orgId);
      // background: the request returns now, the screen polls for progress
      this.runWriting(orgId, week, [...facts, ...seasonal], toneFromProfile(profile.fields), undefined, preferences, platforms, undefined, ticket).catch(
        (e) =>
          this._logger.error(`Caption writing crashed for org=${orgId}: ${e?.message}`)
      );
    } catch (e) {
      if (ticket.period === null) await this._planService.giveBack(orgId, ticket);
      await this._captionRepository.failWeek(orgId, week.id, WRITING_ERROR, week.startedAt);
      throw e;
    }
    return this.getWeek(orgId);
  }

  async runWriting(
    orgId: string,
    week: Pick<StoredCaptionWeek, 'id' | 'weekStart' | 'timezone' | 'startedAt'>,
    facts: CaptionFact[],
    tone: string,
    writer?: CaptionWriter,
    preferences?: WriterPreferences | null,
    // the platforms the plan includes; all of them when not given
    platforms?: CaptionPlatform[],
    checker?: CaptionChecker | null,
    ticket?: UsageTicket
  ) {
    const guarded = captionBudgetOn();
    try {
      writer ??= createCaptionWriter();
      if (checker === undefined) checker = createCaptionChecker();
      // Keep an Autumn reservation demo-only even if the worker configuration
      // changes after the claim. Brand learning also selects its own provider.
      if (ticket?.period === null && (
        guarded || captionWriterName() !== 'demo' || writer.name !== 'demo' ||
        (checker && checker.name !== 'demo')
      )) {
        throw new CaptionWriterError('The test week requires demo writing.');
      }
      // OURS (2026-12-14): a guarded week permits only these two calls.
      // Reading the existing brief is local. Learning could make a third call.
      let budget: CaptionWeekBudget | undefined;
      if (guarded) {
        if (!(writer instanceof AnthropicCaptionWriter) || !(checker instanceof AnthropicCaptionChecker)) {
          throw new CaptionWriterError('The approved caption services are unavailable.');
        }
        budget = new CaptionWeekBudget(this._aiUsageService, orgId, week, writer.model, checker.model);
      } else {
        await this._brandMemoryService.learn(orgId);
      }
      const brief = await this._brandMemoryService.brief(orgId);
      let output;
      try {
        output = await writer.write({
          ...(budget ? { budget } : {}),
          facts,
          tone,
          days: [...POSTING_DAYS],
          dates: postingDates(week.weekStart),
          ...(preferences ? { preferences } : {}),
          ...(platforms ? { platforms } : {}),
          ...(brief ? { brief } : {}),
        });
      } catch (e) {
        if (e instanceof CaptionWriterWithUsageError) {
          await this.logUsages(orgId, e.usages);
        }
        throw e;
      }
      await this.logUsages(orgId, output.usages);
      const dates = postingDates(week.weekStart);
      const raw = await this.check(
        orgId, output.raw, facts, checker,
        (day, platform) => dates[day] ? postingTime(longDate(dates[day]), platform) : undefined,
        budget
      );

      const { captions, dropped, reasons } = groundCaptions(
        raw,
        facts,
        POSTING_DAYS.length,
        platforms
      );
      this._logger.log(
        `Captions for org=${orgId}: kept ${captions.length}, dropped ${dropped}${reasons.length ? ` (${reasons.join('; ')})` : ''}`
      );
      if (!captions.length) {
        throw new CaptionWriterError(
          'We couldn’t write captions we were sure about. Add more detail to your profile and try again.'
        );
      }

      const saved = await this._captionRepository.finishWeek(orgId, week.id, {
        writer: writer.name,
        droppedCount: dropped,
        ...(preferences ? { preferences: preferences as unknown as Prisma.InputJsonValue } : {}),
        drafts: captions.map((c) => ({
          platform: c.platform,
          scheduledFor: scheduledFor(week.weekStart, c.day, c.platform, week.timezone),
          theme: c.theme,
          text: c.text,
          facts: c.facts.map(storedFact),
        })),
      }, week.startedAt);
      if (saved) {
        if (ticket?.period === null) await this._planService.confirm(orgId, ticket);
        return;
      }
      if (ticket?.period === null) await this._planService.giveBack(orgId, ticket);
      this._logger.warn(`Caption week ${week.id} for org=${orgId} was no longer being written; results discarded`);
    } catch (e) {
      if (ticket?.period === null) await this._planService.giveBack(orgId, ticket);
      const known = e instanceof CaptionWriterError;
      if (guarded) {
        this._logger.error('Guarded caption week stopped. Reconcile any unresolved usage before further work.');
      } else if (!known) {
        this._logger.error(`Caption writing failed for org=${orgId}: ${(e as Error)?.stack}`);
      }
      await this._captionRepository.failWeek(
        orgId,
        week.id,
        guarded
          ? 'Writing stopped. Please contact support before trying again.'
          : known ? (e as Error).message : WRITING_ERROR,
        week.startedAt
      );
    }
  }

  // Milestone 7: a week is written only for as many platforms as the plan
  // includes, preferring the ones the business has connected.
  async platformsForWeek(orgId: string) {
    const [{ plan }, channels] = await Promise.all([
      this._planService.current(orgId),
      this._integrationService.getIntegrationsList(orgId),
    ]);
    return weekPlatforms(
      plan.limits.platforms,
      channels.filter((c) => !c.disabled).map((c) => c.providerIdentifier)
    );
  }

  // Channels a caption may be scheduled on: Sandbox channels, and with
  // OURS_REAL_CHANNEL_POSTS on, the business's own channels on the platforms
  // we write for. platform is null for a Sandbox channel, which takes a post
  // for any platform.
  async getChannels(orgId: string) {
    const sandboxEnabled = isSandboxEnabled();
    const realEnabled = isRealChannelPostsEnabled();
    if (!sandboxEnabled && !realEnabled) {
      return { sandboxEnabled, realEnabled, channels: [] };
    }
    const list = await this._integrationService.getIntegrationsList(orgId);
    // what tells apart channels of the same name, worked out over all the
    // organisation's channels as the calendar does, so each channel keeps the
    // label it has on every other screen, even beside a channel left out here
    // (disabled, or real while real posts are off) (QA R08-003)
    const suffixes = channelSuffixes(list.map(namedChannel));
    return {
      sandboxEnabled,
      realEnabled,
      channels: list
        .filter((i) => schedulable(i.providerIdentifier, sandboxEnabled, realEnabled))
        .filter((i) => !i.disabled && !i.inBetweenSteps && !i.refreshNeeded)
        .map((i) => ({
          id: i.id,
          // the name the owner sees in the calendar: a rename wins
          name: i.customName || i.name,
          // what tells it apart from a channel of the same name on the same
          // platform (its account handle, or a number), or null
          suffix: suffixes.get(i.id) || null,
          picture: i.picture,
          identifier: i.providerIdentifier,
          platform: platformForProvider(i.providerIdentifier)?.key || null,
          // what the owner picks before approving, from the channel's own list
          choose: platformForProvider(i.providerIdentifier)?.choose || null,
        })),
    };
  }

  // A channel the owner could schedule on but has disabled, named as on every
  // other screen (the same suffix for a channel of the same name), or null.
  private async disabledChannelLabel(orgId: string, id: string, sandboxEnabled: boolean, realEnabled: boolean) {
    const list = await this._integrationService.getIntegrationsList(orgId);
    const channel = list.find((i) => i.id === id && i.disabled && schedulable(i.providerIdentifier, sandboxEnabled, realEnabled));
    if (!channel) return null;
    return labelText(channel.customName || channel.name, channelSuffixes(list.map(namedChannel)).get(id));
  }

  // In a free trial only the first week of a month is scheduled. A yes to any
  // of the rest is kept until the paid plan has started.
  private async isForPaidPlan(orgId: string, draft: { weekId: string; scheduledFor: Date }) {
    if (!firstWeekOnly(await this._planService.current(orgId))) return false;
    const to = await this._monthMedia?.trialApprovesTo(orgId, draft.weekId);
    return !!to && dayjs(draft.scheduledFor).tz(captionTimezone()).format('YYYY-MM-DD') > to;
  }

  // choice: what the owner picked from the channel's own list, for platforms
  // that need one (a Discord channel, a Pinterest board)
  // version: the post's version the owner saw (QA R11-003). batch: in an
  // "Approve all", the posts still to be approved after this one, as the
  // owner saw them. If any of them has changed, nothing is approved.
  // photoVersion: the photo version the owner saw (photo touch-ups); a post
  // is never scheduled with a version they didn't see
  async approve(
    orgId: string,
    draftId: string,
    integrationId: string,
    choice: string | undefined,
    version: string,
    batch?: SeenCaption[] | null,
    photoVersion?: number
  ) {
    const others = (batch ?? []).filter((seen) => seen.id !== draftId);
    const draft = await this._captionRepository.getDraft(orgId, draftId);
    if (!draft) {
      // gone since the owner saw it: an "Approve all" stops here
      if (others.length) throw changedSinceSeen();
      throw new HttpException('Caption not found', 404);
    }
    // The version first, so a tab showing an older one (even of a post since
    // approved or rejected elsewhere) reloads, and "Approve all" stops.
    const drawnFrom = await this.drawnFrom(orgId, draft);
    if (!version || version !== this.versionOf(draft, drawnFrom)) {
      throw changedSinceSeen();
    }
    if (draft.status === OursCaptionStatus.REJECTED) {
      throw new HttpException('This post was rejected. Bring it back first.', 400);
    }
    // being approved at this moment, in another tab: the screen reloads
    if (draft.status === OursCaptionStatus.APPROVED && draft.postId === null) {
      throw changedSinceSeen();
    }
    if (draft.status !== OursCaptionStatus.PENDING_APPROVAL) {
      throw new HttpException('This caption is already approved.', 400);
    }
    if (others.length) {
      const now = new Map(
        (await this._captionRepository.getVersions(orgId, others.map((seen) => seen.id))).map((d) => [d.id, d])
      );
      // photo touch-ups: a touch-up changes the photo, not the post, so each
      // photo is checked against the version the owner saw too
      const photos = await this.photosOf(orgId, [...now.values()]);
      if (
        others.some((seen) => {
          const current = now.get(seen.id);
          return (
            !current ||
            current.status !== OursCaptionStatus.PENDING_APPROVAL ||
            this.versionOf(current, drawnFrom) !== seen.version ||
            (seen.photoVersion ?? null) !== ((current.photoId && photos.get(current.photoId)?.version) ?? null)
          );
        })
      ) {
        throw changedSinceSeen();
      }
    }
    if (draft.scheduledFor.getTime() < Date.now() + MIN_LEAD_MS) {
      throw new HttpException('The planned time for this caption has passed.', 400);
    }
    const { sandboxEnabled, realEnabled, channels } = await this.getChannels(orgId);
    const channel = channels.find((c) => c.id === integrationId);
    // chosen before it was disabled (in Calendar, perhaps in another tab):
    // say so, and how to turn it back on (QA R13-002)
    const disabled = channel ? null : await this.disabledChannelLabel(orgId, integrationId, sandboxEnabled, realEnabled);
    if (disabled) throw new HttpException(approvalChannelDisabledMessage(disabled), 400);
    if (!channel) {
      throw new HttpException(
        realEnabled
          ? 'Choose one of your channels for this post.'
          : 'Choose a Sandbox channel. Scheduling to real social media accounts is not switched on yet.',
        400
      );
    }
    const platform = CAPTION_PLATFORMS.find((p) => p.key === draft.platform);
    // a real channel takes only posts written for its own platform
    if (channel.platform && channel.platform !== platform?.key) {
      throw new HttpException(
        `This post was written for ${platform?.label || 'another platform'}. Choose one of your ${platform?.label || 'matching'} channels for it.`,
        400
      );
    }
    const settings: Record<string, unknown> = { __type: channel.identifier };
    if (channel.platform && platform) {
      Object.assign(settings, platform.postSettings);
      if (platform.choose) {
        const picked = (choice || '').trim();
        if (!picked) {
          throw new HttpException(`Choose a ${platform.choose.label} for this post first.`, 400);
        }
        settings[platform.choose.setting] = picked;
      }
      // the owner's own photo counts as a picture too (photo touch-ups)
      if (platform.needsPicture && !this.graphicLayoutFor(draft) && !(draft.photoId && isPhotoEditingEnabled())) {
        throw new HttpException(
          `${platform.label} posts need a picture. Choose a ${isPhotoEditingEnabled() ? 'graphic or photo' : 'graphic'} for this post first.`,
          400
        );
      }
    }
    // photo touch-ups: the photo as the owner saw it, before anything is
    // claimed (it is read again, and checked again, when it is attached)
    await this.checkPhotoSeen(orgId, draft, photoVersion ?? null);
    await this._charged?.check(orgId, [{ integrationId: channel.id, date: draft.scheduledFor, texts: [draft.text] }]);
    // A month's video takes a while, so it is made (and kept for the post)
    // before anything is claimed: a restart meanwhile leaves the post waiting,
    // not approved and never sent.
    if (draft.monthIdea) {
      try {
        await this.draftImage(orgId, draft, photoVersion ?? null);
      } catch (e) {
        if (e instanceof HttpException) throw e;
        this._logger.error(`Media for org=${orgId} draft=${draftId} failed: ${(e as Error)?.message}`);
        throw new TryAgain('We couldn’t make this post’s picture or video. Please try again.');
      }
    }
    // read now, not before the video was made: the plan can start meanwhile
    if (draft.monthIdea && (await this.isForPaidPlan(orgId, draft))) {
      const yes: ApprovedAhead = {
        channelId: channel.id,
        choice: (choice || '').trim() || null,
        version,
        photoVersion: photoVersion ?? null,
        at: new Date().toISOString(),
      };
      if (!(await this._captionRepository.setApprovedAhead(orgId, draftId, { ...yes }, draft.updatedAt))) {
        throw changedSinceSeen(JUST_CHANGED);
      }
      return this.getWeek(orgId);
    }
    // Milestone 7: one scheduled post from the plan's monthly allowance
    const ticket = await this._planService.claim(orgId, 'postsScheduled');

    let postId: string | undefined;
    let graphicPath: string | null = null;
    let mediaId: string | null = null;
    let madeWithAi = false;
    // the picture attached is the owner's photo (photo touch-ups)
    let photoAttached = false;
    // why the channel's own rules refused the post, to tell the owner
    let refused = '';
    // QA R11-003: the profile or brand kit changed while this was approved
    let changed = false;
    // the post counts as approved from here on, so a failure puts it back
    let claimed = false;
    // its draft already says which calendar post it became
    let linked = false;
    try {
      // everything slow comes before the claim, so a restart meanwhile leaves
      // the post waiting
      // the graphic is drawn now, from the profile and brand kit as they are
      // (or the owner's photo is read, in the version they chose), and saved
      // to the media library so the post carries its own copy
      const image = [] as { id: string; path: string }[];
      // null: the owner saw no photo, so a photo chosen since is refused
      const picture = await this.draftImage(orgId, draft, photoVersion ?? null);
      // Only from the profile and brand kit checked above: a change since
      // would put a picture on the post that the owner never saw. With no
      // picture drawn, they are read again now, after the drawing. A post
      // with the owner's photo draws nothing from them.
      const used =
        picture?.drawnFrom ??
        (!picture && this.graphicLayoutFor(draft) && !this.usesPhoto(draft) ? await this.drawnFrom(orgId, draft) : null);
      if (used && this.versionOf(draft, used) !== this.versionOf(draft, drawnFrom)) {
        changed = true;
        throw new Error('the profile or brand kit changed after the version was checked');
      }
      if (picture) {
        const media = await this._graphicService.saveToMediaLibrary(orgId, picture.image, picture.mime);
        image.push(media);
        graphicPath = media.path;
        mediaId = media.id;
        madeWithAi = picture.madeWithAi;
        photoAttached = picture.photo;
      }
      const body = await this._postsService.mapTypeToPost(
        {
          type: 'schedule',
          shortLink: false,
          date: dayjs.utc(draft.scheduledFor).format('YYYY-MM-DDTHH:mm:ss'),
          tags: [],
          posts: [
            {
              integration: { id: channel.id },
              group: makeId(10),
              // a touched-up photo asks for the platform's "made with AI"
              // label where it has one
              settings: { ...settings, ...(madeWithAi ? { [MADE_WITH_AI_SETTING]: true } : {}) },
              value: [
                { id: makeId(10), content: captionToHtml(draft.text), delay: 0, image },
              ],
            },
          ],
        } as unknown as CreatePostDto,
        orgId
      );
      const [validation] = await this._postsService.validatePosts(orgId, body.posts);
      if (!validation?.valid || validation.errors !== true || validation.tooLong || validation.emptyContent) {
        refused =
          validation?.settingsError ||
          (typeof validation?.errors === 'string' ? validation.errors : '') ||
          (validation?.tooLong ? 'it is too long for this channel' : '');
        throw new Error(`post validation failed: ${refused || validation?.errors}`);
      }
      // the version checked above, in the write itself: a change since fails it
      claimed = await this._captionRepository.claimForApproval(orgId, draftId, channel.id, draft.text, draft.updatedAt);
      if (!claimed) {
        // the screen reloads the post, and "Approve all" stops
        throw changedSinceSeen(JUST_CHANGED);
      }
      // OURS (2026-12-17): roll back if rendering outlives the paid period.
      const [created] = this._calendar
        ? await this._postsService.createPost(orgId, body, CreationMethod.WEB, false, async (_, write) => {
            // A later workflow error must not reopen approval of a saved post.
            const result = await this._calendar.save(
              orgId, undefined, async (tx) => {
                const saved = await write(tx);
                const id = savedRootId(saved);
                // The draft says which post it became in the same step, so
                // without one it has none, whatever stopped or was lost since.
                if (id) {
                  const { count } = await this._captionRepository.setPostId(orgId, draftId, id, graphicPath, madeWithAi, photoAttached, tx, draft.updatedAt);
                  if (!count) throw new Error('the approval was cut off, and its post is waiting again');
                  linked = true;
                }
                return saved;
              }, undefined, undefined, ticket.standardReservation, ticket.schedulerHold, ticket.track
            );
            postId = savedRootId(result);
            return result;
          })
        : await this._postsService.createPost(orgId, body, CreationMethod.WEB);
      postId ||= created?.postId;
      if (!postId) {
        throw new Error('no post was created');
      }
    } catch (e) {
      this._logger.error(
        `Scheduling approved caption failed for org=${orgId} draft=${draftId}: ${(e as Error)?.message}`
      );
      if (!postId) {
        // Release the hold even if cleanup fails.
        if (ticket.period === null) await this._planService.giveBack(orgId, ticket);
        // back as it was, at the version the owner saw, so a retry works. Not
        // when the post was saved and only the answer was lost: then it is on
        // the calendar, and upstream's hourly search for posts that nothing is
        // sending sends it.
        if (claimed && !(await this._captionRepository.releaseApproval(orgId, draftId, draft.updatedAt)).count) {
          postId = (await this._captionRepository.getDraft(orgId, draftId))?.postId ?? undefined;
          linked = !!postId;
        }
      }
      if (!postId) {
        // No post carries the graphic.
        if (mediaId) {
          await this._graphicService.removeFromMediaLibrary(orgId, mediaId);
        }
        if (ticket.period !== null) await this._planService.giveBack(orgId, ticket);
        // the screen reloads the post with its new graphic, and "Approve all" stops
        if (changed) throw changedSinceSeen();
        // a deleted or changed photo is something the owner can fix: say so
        if (e instanceof HttpException && [PHOTO_GONE, PHOTO_CHANGED, JUST_CHANGED].includes(e.message)) {
          // deleted while this was approved: the post goes back to its graphic
          if (e.message === PHOTO_GONE && draft.photoId) await this.letGoOfPhoto(orgId, draftId, draft.photoId);
          throw e;
        }
        if (refused) throw new HttpException(`${labelText(channel.name, channel.suffix)} can’t take this post: ${refused}`, 400);
        throw new TryAgain('We couldn’t schedule this caption. Please try again.');
      }
    }
    if (ticket.period === null) await this._planService.confirm(orgId, ticket);
    // the post exists now: never put the caption back to waiting, or a retry
    // would schedule it twice
    try {
      if (!linked) await this._captionRepository.setPostId(orgId, draftId, postId, graphicPath, madeWithAi, photoAttached);
    } catch (e) {
      this._logger.error(
        `Could not link post=${postId} to caption draft=${draftId} for org=${orgId}: ${(e as Error)?.message}`
      );
    }
    // Content engine E1: approved as written, or after the owner's own changes
    await this._brandSignalService.record(orgId, {
      kind: 'approved',
      ...signalTarget(draft),
      after: draft.text,
      edited: !!draft.editedAt,
    });
    return this.getWeek(orgId);
  }

  // Schedules a post the owner said yes to before their paid plan started,
  // through approve(), so only as they saw it. False when it can't be (it has
  // changed since, its channel is gone, its time has passed): the yes is let go
  // of, and the post waits for them again. Our own trouble is thrown and keeps
  // the yes for another try, unless this is the last.
  async scheduleAhead(orgId: string, draftId: string, lastTry = false) {
    const draft = await this._captionRepository.getDraft(orgId, draftId);
    const yes = draft?.approvedAhead as unknown as ApprovedAhead | null;
    if (!yes || draft?.status !== OursCaptionStatus.PENDING_APPROVAL) {
      return false;
    }
    try {
      await this.approve(orgId, draftId, yes.channelId, yes.choice ?? undefined, yes.version, null, yes.photoVersion ?? undefined);
      return true;
    } catch (e) {
      // another container had it a moment ago and may have put it back since,
      // just as the owner saw it
      const raced = async () => {
        if (![CHANGED_SINCE_SEEN, JUST_CHANGED].includes((e as Error).message)) return false;
        const now = await this._captionRepository.getDraft(orgId, draftId);
        return !!now && this.versionOf(now, await this.drawnFrom(orgId, now)) === yes.version;
      };
      // nor is it the post's fault when the plan reads as over halfway: the
      // sweep decides what becomes of the yeses then (month.service.ts)
      const ours = !(e instanceof HttpException) || e instanceof TryAgain || e.getStatus() >= 500 || e.getStatus() === PLAN_LIMIT_STATUS || (await raced());
      if (ours && !lastTry) throw e;
      this._logger.warn(`Could not schedule draft=${draftId} approved ahead for org=${orgId}: ${(e as Error)?.message}`);
      await this._captionRepository.setApprovedAhead(orgId, draftId, null, draft.updatedAt);
      return false;
    }
  }

  // The owner takes back a yes given ahead of their paid plan.
  async takeBackYes(orgId: string, draftId: string) {
    const draft = await this.waitingDraft(orgId, draftId);
    if (!(await this._captionRepository.setApprovedAhead(orgId, draftId, null, draft.updatedAt))) {
      throw new HttpException('This post changed a moment ago. Please check it and try again.', 409);
    }
    return this.getWeek(orgId);
  }

  // Takes an approved post off the calendar and back into its drafts, as the
  // owner can there: something they told us made it wrong (month.service.ts).
  // False when it can't be: it has gone out, is going out now, or its channel
  // is one only the calendar may change.
  async takeOffCalendar(orgId: string, draftId: string) {
    let draft = await this._captionRepository.getDraft(orgId, draftId);
    // being approved at this moment: its post is on its way to the calendar
    for (let i = 0; i < BEING_APPROVED_S && draft?.status === OursCaptionStatus.APPROVED && !draft.postId; i++) {
      await timer(1000);
      draft = await this._captionRepository.getDraft(orgId, draftId);
    }
    if (draft?.status !== OursCaptionStatus.APPROVED || !draft.postId) {
      return false;
    }
    const post = (await this._performanceService.calendarPosts(orgId, [draft.postId])).get(draft.postId);
    if (post?.state !== 'QUEUE' || post.deleted || post.publishDate.getTime() <= Date.now()) {
      return false;
    }
    try {
      await this._postsService.changePostStatus(orgId, draft.postId, 'draft');
      return true;
    } catch (e) {
      this._logger.error(`Could not take post=${draft.postId} off the calendar for org=${orgId}: ${(e as Error)?.message}`);
      return false;
    }
  }

  // Approvals that a restart cut off: the post counts as approved, and nothing
  // is on the calendar. It goes back to waiting as it was, unless its calendar
  // post was saved after all (approvals from before a draft was saved with it).
  // For one business, or all of them. Never throws.
  async finishCutOff(orgId?: string) {
    try {
      for (const draft of await this._captionRepository.cutOffApprovals(new Date(Date.now() - CUT_OFF_AFTER_MS), orgId)) {
        // one post's trouble never keeps the others waiting
        await this.finishApproval(draft).catch((e) => this._logger.error(`Could not finish the approval of draft=${draft.id} for org=${draft.organizationId}: ${e?.message}`));
      }
    } catch (e) {
      this._logger.error(`Could not look for approvals a restart cut off: ${(e as Error)?.message}`);
    }
  }

  private async finishApproval(draft: Awaited<ReturnType<CaptionRepository['cutOffApprovals']>>[number]) {
    const { organizationId, id } = draft;
    const postId = draft.approvedAt! < SAVED_APART_UNTIL
      ? await this._performanceService.savedFor(organizationId, draft, captionToHtml(draft.text))
      : null;
    this._logger.warn(`The approval of draft=${id} for org=${organizationId} was cut off: ${postId ? `it is post=${postId}` : 'it waits again'}`);
    if (postId) await this._captionRepository.setPostId(organizationId, id, postId, null, false, true);
    else await this._captionRepository.releaseApproval(organizationId, id, draft.updatedAt);
  }

  // Milestone 5: the owner rewrites a caption in their own words. It is their
  // claim about their own business, so it is not dropped like AI text, but
  // the screen points out details the profile doesn't have (see present()).
  // version: the post's version when the editor opened (QA R13-001). If it
  // was changed since (in another tab), nothing is saved, so the owner's
  // edit never silently replaces a newer correction.
  async editText(orgId: string, draftId: string, text: string, version: string) {
    const draft = await this.waitingDraft(orgId, draftId);
    if (!sameText(version, draft)) {
      throw changedSinceSeen(CHANGED_WHILE_EDITING);
    }
    const clean = text.replace(/\r\n/g, '\n').trim();
    const maxLength =
      CAPTION_PLATFORMS.find((p) => p.key === draft.platform)?.maxLength || 0;
    if (!clean) {
      throw new HttpException('Write something for this post, or reject it.', 400);
    }
    // counted the platform's way (on X an emoji counts as two)
    if (countLength(draft.platform, clean) > maxLength) {
      throw new HttpException(
        `This post is too long. Keep it under ${maxLength} characters.`,
        400
      );
    }
    // the version checked above, in the write itself: a change since fails it
    if (!(await this._captionRepository.editText(orgId, draftId, clean, draft.updatedAt))) {
      const now = await this._captionRepository.getDraft(orgId, draftId);
      if (now?.status === OursCaptionStatus.PENDING_APPROVAL) {
        throw changedSinceSeen(CHANGED_WHILE_EDITING);
      }
      throw new HttpException('This post can only be changed while it is waiting for your approval.', 400);
    }
    // Content engine E1: keep what the text was, so the change can be learnt
    // from (the draft itself only keeps the latest text)
    if (clean !== draft.text) {
      await this._brandSignalService.record(orgId, {
        kind: 'edited',
        ...signalTarget(draft),
        before: draft.text,
        after: clean,
        edited: !!draft.editedAt,
      });
    }
    return this.getWeek(orgId);
  }

  // A rejected caption is never scheduled. It stays on the screen, so the
  // owner can bring it back.
  async reject(orgId: string, draftId: string) {
    const draft = await this.waitingDraft(orgId, draftId);
    if (!(await this._captionRepository.reject(orgId, draftId))) {
      throw new HttpException('This post can only be rejected while it is waiting for your approval.', 400);
    }
    if (await this.firstOfIdea(orgId, draft, (d) => d.status === OursCaptionStatus.REJECTED)) {
      await this._brandSignalService.record(orgId, {
        kind: 'rejected',
        ...signalTarget(draft),
        before: draft.text,
        edited: !!draft.editedAt,
      });
    }
    return this.getWeek(orgId);
  }

  // One tap turns a month's idea down, says why or brings it back, on every channel it goes
  // to. It is kept as a signal once, so it can't count as more evidence.
  private async firstOfIdea(
    orgId: string,
    draft: StoredCaptionDraft,
    said: (other: { status: OursCaptionStatus; rejectReason: string | null }) => boolean
  ) {
    return !draft.monthIdea || !(await this._captionRepository.sameIdea(orgId, draft)).some(said);
  }

  // Content engine E1: the owner's optional one-tap reason, given after
  // rejecting. Choosing again replaces the reason on the post; each new
  // choice is kept as a signal. The same answer again (a retry or a double
  // tap) is fine, but is kept only once, so it can't count as more evidence.
  async setRejectReason(orgId: string, draftId: string, reason: RejectReason) {
    const draft = await this._captionRepository.getDraft(orgId, draftId);
    if (!draft) {
      throw new HttpException('Caption not found', 404);
    }
    const saved = await this._captionRepository.setRejectReason(orgId, draftId, reason);
    if (!saved) {
      throw new HttpException('You can only say why for a post you rejected.', 400);
    }
    if (saved === 'changed' && (await this.firstOfIdea(orgId, draft, (d) => d.rejectReason === reason))) {
      await this._brandSignalService.record(orgId, {
        kind: 'reject-reason',
        ...signalTarget(draft),
        reason,
      });
    }
    return this.getWeek(orgId);
  }

  async restore(orgId: string, draftId: string) {
    const draft = await this._captionRepository.getDraft(orgId, draftId);
    if (!draft) {
      throw new HttpException('Caption not found', 404);
    }
    if (!(await this._captionRepository.restore(orgId, draftId))) {
      throw new HttpException('Only a rejected post can be brought back.', 400);
    }
    // said by the last one back, so bringing back one of several counts too
    if (await this.firstOfIdea(orgId, draft, (d) => d.status === OursCaptionStatus.REJECTED)) {
      await this._brandSignalService.record(orgId, {
        kind: 'restored',
        ...signalTarget(draft),
      });
    }
    return this.getWeek(orgId);
  }

  // A new version of one caption, from the profile as it is now. The new text
  // goes through the same checks as the week; if it fails them the current
  // version is kept. Every call is logged against the organisation.
  async rewrite(
    orgId: string,
    draftId: string,
    note?: string,
    writer: CaptionWriter = createCaptionWriter(),
    checker: CaptionChecker | null = createCaptionChecker()
  ) {
    if (captionBudgetOn()) throw new HttpException('Rewrites are unavailable for this week.', 400);
    const draft = await this.waitingDraft(orgId, draftId);
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (!profile || profile.status !== 'READY') {
      throw new HttpException('Your business profile is being updated. Try again when it is ready.', 400);
    }
    const fields = profile.fields as ProfileFields;
    const week = await this._captionRepository.getWeek(orgId, draft.weekId);
    const local = dayjs(draft.scheduledFor).tz(week?.timezone || captionTimezone());
    const facts = [
      ...(await this.factsFor(orgId, fields, local.format('YYYY-MM-DD'), local.format('YYYY-MM-DD'))),
      ...(week ? await this.seasonalFacts(orgId, week.weekStart) : []),
    ];
    // Milestone 7: one rewrite from the plan's monthly allowance, on top of
    // the per-post cap
    const ticket = await this._planService.claim(orgId, 'rewrites');
    // Local plans count billed attempts. A sandbox hold pays only for a
    // saved version, including when the writer or the approval race fails.
    let saved = false;
    try {
      if (!(await this._captionRepository.claimRewrite(orgId, draftId, MAX_REWRITES, draft.updatedAt))) {
        if (ticket.period !== null) await this._planService.giveBack(orgId, ticket);
        if (draft.rewriteCount < MAX_REWRITES) {
          // approved, rejected or changed since it was read
          throw new HttpException('This post changed a moment ago. Please check it and try again.', 409);
        }
        throw new HttpException(
          `This post has already been rewritten ${MAX_REWRITES} times. You can still edit it yourself.`,
          400
        );
      }

      // Content engine E4: the brand brief as it stands (no learning while the owner waits)
      const brief = await this._brandMemoryService.brief(orgId);
      let output;
      try {
        // OURS (2026-12-15): match the original wording, since service IDs
        // are positions in the profile and can change when it is reordered.
        const savedServices = writer.name === 'demo' && Array.isArray(draft.facts)
          ? (draft.facts as { field: string; value: string }[]).filter(
              (fact) => fact?.field === 'services' && typeof fact.value === 'string'
            )
          : [];
        output = await writer.rewrite({
          facts,
          ...(savedServices.length === 1 ? { savedService: savedServices[0].value } : {}),
          tone: toneFromProfile(fields),
          day: local.format('dddd'),
          date: local.format('YYYY-MM-DD'),
          platform: draft.platform as CaptionPlatform,
          theme: draft.theme,
          current: draft.text,
          note,
          attempt: draft.rewriteCount,
          ...(brief ? { brief } : {}),
        });
      } catch (e) {
        if (e instanceof CaptionWriterWithUsageError) {
          await this.logUsages(orgId, e.usages, CAPTION_REWRITE_FEATURE);
        } else {
          // nothing was billed (busy service, network, demo has no other
          // version), so the owner keeps this rewrite
          await this._captionRepository.giveBackRewrite(orgId, draftId, draft.updatedAt).catch(() => undefined);
          if (ticket.period !== null) await this._planService.giveBack(orgId, ticket);
        }
        if (e instanceof CaptionWriterError) {
          throw new HttpException(e.message, 400);
        }
        this._logger.error(`Caption rewrite failed for org=${orgId} draft=${draftId}: ${(e as Error)?.stack}`);
        throw new HttpException('Something went wrong while writing a new version. Please try again.', 400);
      }
      await this.logUsages(orgId, output.usages, CAPTION_REWRITE_FEATURE);
      const raw = await this.check(orgId, output.raw, facts, checker, () =>
        postingTime(local.format('dddd D MMMM YYYY'), draft.platform)
      );

      const { captions, reasons } = groundCaptions(raw, facts, 1);
      const fresh = captions.find((c) => c.platform === draft.platform);
      // Content engine E1: the owner asked for a change, whether or not a new
      // version was kept (after is empty when it wasn't)
      const signal = (after: string | null) =>
        this._brandSignalService.record(orgId, {
          kind: 'rewrite',
          ...signalTarget(draft),
          before: draft.text,
          after,
          note: note?.trim() || null,
          edited: !!draft.editedAt,
        });
      if (!fresh || fresh.text === draft.text) {
        await signal(null);
        this._logger.log(
          `Caption rewrite for org=${orgId} draft=${draftId} not kept${reasons.length ? ` (${reasons.join('; ')})` : ''}`
        );
        throw new HttpException(
          'We couldn’t write a new version we were sure about, so we kept the current one. Try again, or edit it yourself.',
          400
        );
      }
      saved = await this._captionRepository.saveRewrite(orgId, draftId, {
        text: fresh.text,
        facts: fresh.facts.map(storedFact),
        previous:
          draft.previousText
            ? { text: draft.previousText, facts: (draft.previousFacts ?? []) as Prisma.InputJsonValue, editedAt: draft.previousEditedAt }
            : { text: draft.text, facts: draft.facts as Prisma.InputJsonValue, editedAt: draft.editedAt },
      });
      if (saved && ticket.period === null) await this._planService.confirm(orgId, ticket);
      await signal(saved ? fresh.text : null);
      if (!saved) {
        throw new HttpException('This post was approved or rejected while we were writing, so it was left as it is.', 409);
      }
    } finally {
      if (!saved && ticket.period === null) await this._planService.giveBack(orgId, ticket);
    }
    return this.getWeek(orgId);
  }

  // After AI rewrites, the owner can go back to the version before them
  // (found in the persona test: a rewrite replaced a post the owner preferred)
  async keepPrevious(orgId: string, draftId: string) {
    const draft = await this.waitingDraft(orgId, draftId);
    if (!draft.previousText) {
      throw new HttpException('There’s no earlier version of this post to go back to.', 400);
    }
    const kept = await this._captionRepository.keepPrevious(orgId, draftId, {
      text: draft.previousText,
      facts: (draft.previousFacts ?? []) as Prisma.InputJsonValue,
      editedAt: draft.previousEditedAt,
    });
    if (!kept) {
      throw new HttpException('This post can only be changed while it is waiting for your approval.', 400);
    }
    await this._brandSignalService.record(orgId, {
      kind: 'kept-previous',
      ...signalTarget(draft),
      before: draft.text,
      after: draft.previousText,
      edited: !!draft.previousEditedAt,
    });
    return this.getWeek(orgId);
  }

  private async waitingDraft(orgId: string, draftId: string) {
    const draft = await this._captionRepository.getDraft(orgId, draftId);
    if (!draft) {
      throw new HttpException('Caption not found', 404);
    }
    if (draft.status === OursCaptionStatus.APPROVED) {
      throw new HttpException('This post is already approved and scheduled.', 400);
    }
    if (draft.status === OursCaptionStatus.REJECTED) {
      throw new HttpException('Bring this post back first.', 400);
    }
    if (draft.scheduledFor.getTime() < Date.now() + MIN_LEAD_MS) {
      throw new HttpException('The planned time for this post has passed.', 400);
    }
    return draft;
  }

  // The layout a caption's graphic uses: the owner's choice, or one a day,
  // rotating through the layouts. Null means no graphic.
  graphicLayoutFor(draft: Pick<StoredCaptionDraft, 'graphicLayout' | 'scheduledFor'>): GraphicLayout | null {
    const weekday = dayjs(draft.scheduledFor).tz(captionTimezone()).day();
    return layoutForDay(draft.graphicLayout, (weekday + 6) % 7);
  }

  // QA R11-003: what graphics are drawn from now, for this post and the rest
  // of its week or month. getWeek passes the profile it has already read.
  private async drawnFrom(
    orgId: string,
    { weekId, monthIdea }: Pick<StoredCaptionDraft, 'weekId' | 'monthIdea'>,
    profile?: { updatedAt: Date | string } | null
  ): Promise<GraphicSource> {
    const current =
      profile === undefined ? (await this._businessProfileService.getProfile(orgId)).profile : profile;
    return {
      profile: current?.updatedAt ?? null,
      brandKit: await this._graphicService.brandKitUpdatedAt(orgId),
      ...(monthIdea ? { photos: await this._monthMedia?.photoStamps(orgId, weekId) } : {}),
    };
  }

  // QA R11-003: a post's version. Only a post with a graphic depends on the
  // profile and brand kit.
  private versionOf(
    d: Pick<StoredCaptionDraft, 'updatedAt' | 'graphicLayout' | 'scheduledFor' | 'photoId' | 'monthIdea'>,
    drawnFrom: GraphicSource | null
  ) {
    return captionVersion(d, this.graphicLayoutFor(d) && !this.usesPhoto(d) ? drawnFrom : null);
  }

  // photo touch-ups: the post carries the owner's photo instead of a graphic
  private usesPhoto(d: Pick<StoredCaptionDraft, 'photoId'>) {
    return !!d.photoId && isPhotoEditingEnabled();
  }

  // still: one picture for a video, when it is only being looked at
  private async renderDraftGraphic(orgId: string, draft: StoredCaptionDraft, still: boolean) {
    const layout = this.graphicLayoutFor(draft);
    if (!layout) {
      return null;
    }
    // a month's posts have pictures and videos of their own
    if (draft.monthIdea) {
      return (await this._monthMedia?.render(orgId, draft, still)) || null;
    }
    const graphic = await this._graphicService.render(orgId, {
      platform: draft.platform as CaptionPlatform,
      layout,
      facts: (draft.facts || []) as { field: string; value: string }[],
    });
    return graphic && { image: graphic.png, mime: 'image/png', drawnFrom: graphic.drawnFrom, madeWithAi: false };
  }

  // The picture a post gets: the owner's photo when they chose one (photo
  // touch-ups), otherwise its graphic. A chosen photo that can't be read
  // fails rather than quietly posting something else.
  // photoVersion: undefined for a preview; for an approval, the photo
  // version the owner saw, or null when they saw no photo
  private async draftImage(orgId: string, draft: StoredCaptionDraft, photoVersion?: number | null, still = false) {
    if (draft.photoId && isPhotoEditingEnabled()) {
      const photo = await this._photoService.photoForPost(orgId, draft.photoId);
      if (!photo) {
        throw changedSinceSeen(PHOTO_GONE);
      }
      if (photoVersion !== undefined && photo.version !== photoVersion) {
        throw changedSinceSeen(PHOTO_CHANGED);
      }
      return { image: photo.jpeg, mime: 'image/jpeg', madeWithAi: photo.madeWithAi, drawnFrom: null, photo: true };
    }
    if (photoVersion !== undefined && photoVersion !== null) {
      // the owner saw a photo that this post no longer carries (taken off, or
      // photo touch-ups switched off since)
      throw changedSinceSeen(PHOTO_CHANGED);
    }
    const graphic = await this.renderDraftGraphic(orgId, draft, still);
    return graphic ? { ...graphic, photo: false } : null;
  }

  // Photo touch-ups: before an approval claims anything, the post's photo is
  // the version the owner saw (null: they saw no photo). A photo deleted
  // since is let go of, so the post shows its graphic again.
  private async checkPhotoSeen(orgId: string, draft: StoredCaptionDraft, photoVersion: number | null) {
    if (!this.usesPhoto(draft)) {
      if (photoVersion !== null) throw changedSinceSeen(PHOTO_CHANGED);
      return;
    }
    const photo = await this._photoService.summary(orgId, draft.photoId!);
    if (!photo) {
      await this.letGoOfPhoto(orgId, draft.id, draft.photoId!);
      throw changedSinceSeen(PHOTO_GONE);
    }
    if (photo.version !== photoVersion) throw changedSinceSeen(PHOTO_CHANGED);
  }

  // a waiting post whose photo is gone uses its graphic again (or `instead`),
  // unless it has another photo by now
  private async letGoOfPhoto(orgId: string, draftId: string, photoId: string, instead: string | null = null) {
    try {
      await this._captionRepository.swapPhoto(orgId, draftId, photoId, instead);
    } catch (e) {
      this._logger.error(`Could not take a deleted photo off draft=${draftId} for org=${orgId}: ${(e as Error)?.message}`);
    }
  }

  // A preview of a caption's picture (graphic or photo), made now. Once
  // approved, the screen shows the image that was attached instead. A month's
  // video is shown as one still unless the video itself is asked for.
  async getGraphic(orgId: string, draftId: string, still = true) {
    const draft = await this._captionRepository.getDraft(orgId, draftId);
    if (!draft) {
      throw new HttpException('Caption not found', 404);
    }
    const picture = await this.draftImage(orgId, draft, undefined, still);
    if (!picture) {
      throw new HttpException('This post has no graphic', 404);
    }
    return { image: picture.image, mime: picture.mime };
  }

  // Photo touch-ups: use one of the owner's photos instead of the graphic
  // (null puts the graphic back).
  async setPhoto(orgId: string, draftId: string, photoId: string | null) {
    if (!isPhotoEditingEnabled()) {
      throw new HttpException('Not found', 404);
    }
    if (photoId && !(await this._photoService.summary(orgId, photoId))) {
      throw new HttpException('Photo not found', 404);
    }
    const before = (await this.waitingDraft(orgId, draftId)).photoId;
    // only over the picture read just now: one chosen meanwhile (in another
    // tab or window) stays, and the screen reloads to show it
    if (!(await this._captionRepository.swapPhoto(orgId, draftId, before, photoId))) {
      await this.waitingDraft(orgId, draftId);
      throw changedSinceSeen(PICTURE_CHANGED);
    }
    // deleted while it was being chosen: never left on the post, which keeps
    // the picture it had (the screen reloads it)
    if (photoId && !(await this._photoService.summary(orgId, photoId))) {
      await this.letGoOfPhoto(orgId, draftId, photoId, before !== photoId ? before : null);
      // ...unless that one was deleted meanwhile too: then its graphic
      if (before && before !== photoId && !(await this._photoService.summary(orgId, before))) {
        await this.letGoOfPhoto(orgId, draftId, before);
      }
      throw new HttpException('Photo not found', 404);
    }
    return this.getWeek(orgId);
  }

  // The photos the week's posts use, as the photo screen shows them.
  private async photosOf(orgId: string, drafts: Pick<StoredCaptionDraft, 'photoId'>[]) {
    const ids = [...new Set(drafts.map((d) => d.photoId).filter((id): id is string => !!id))];
    return new Map((await this._photoService.summaries(orgId, ids)).map((p) => [p.id, p]));
  }

  async setGraphicLayout(orgId: string, draftId: string, layout: string) {
    const stored = layout === 'auto' ? null : layout;
    if (stored !== null && stored !== NO_GRAPHIC && !isGraphicLayout(stored)) {
      throw new HttpException('Unknown layout', 400);
    }
    if (!(await this._captionRepository.getDraft(orgId, draftId))) {
      throw new HttpException('Caption not found', 404);
    }
    if (!(await this._captionRepository.setGraphicLayout(orgId, draftId, stored))) {
      throw new HttpException('The graphic can only be changed before the post is approved.', 400);
    }
    return this.getWeek(orgId);
  }

  // UK dates never stop captions being written: if they can't be read, the
  // week is written from the profile alone.
  private async seasonalFacts(orgId: string, weekStart: string) {
    try {
      return await this._seasonalService.factsForWeek(orgId, weekStart);
    } catch (e) {
      this._logger.error(`Could not read UK dates for org=${orgId}: ${(e as Error)?.message}`);
      return [];
    }
  }

  // The profile's facts and, with business learning, what the owner confirmed
  // or turned down, for posts from one day until another.
  private async factsFor(orgId: string, fields: ProfileFields, goodUntil?: string, from?: string): Promise<CaptionFact[]> {
    const facts = factsFromProfile(fields);
    return (await this._businessFactService?.forPosts(orgId, facts, goodUntil, from)) ?? facts;
  }

  // What each post the owner edited is checked against: the facts for its own
  // day, and those its week (or month) was written from, which say how long a
  // closure lasts.
  private async factsToCheck(orgId: string, week: StoredCaptionWeek, lastDay: string, drafts: StoredCaptionDraft[], fields?: ProfileFields) {
    const facts = new Map<string, CaptionFact[]>();
    const edited = drafts.filter((d) => d.editedAt);
    if (!fields || !edited.length) return facts;
    const ofWeek = await this.factsFor(orgId, fields, lastDay, week.weekStart);
    const ofDay = new Map<string, CaptionFact[]>();
    for (const d of edited) {
      const day = dayjs(d.scheduledFor).tz(week.timezone || captionTimezone()).format('YYYY-MM-DD');
      if (!ofDay.has(day)) ofDay.set(day, await this.factsFor(orgId, fields, day, day));
      facts.set(d.id, [...ofWeek, ...ofDay.get(day)!]);
    }
    return facts;
  }

  // Content engine E2: the Checker passes, fixes or drops each caption before
  // the hard rules. If the check itself fails, the captions go on to the hard
  // rules unchanged: those still run, and the owner still approves each post.
  private async check(
    orgId: string,
    raw: RawCaptionPlan,
    facts: CaptionFact[],
    checker: CaptionChecker | null,
    postsAt?: (day: number, platform: string) => string | undefined,
    budget?: CaptionWeekBudget
  ): Promise<RawCaptionPlan> {
    if (!checker) {
      return raw;
    }
    try {
      // Content engine E4: what the owner has shown they don't want
      const brief = await this._brandMemoryService.brief(orgId, ['avoid', 'phrases']);
      const output = await checker.check({
        facts, captions: captionsToCheck(raw, postsAt),
        ...(brief ? { brief } : {}), ...(budget ? { budget } : {}),
      });
      await this.logUsages(orgId, output.usages, CAPTION_CHECK_FEATURE);
      const checked = applyChecks(raw, output.results);
      this._logger.log(
        `Caption check for org=${orgId} (${checker.name}): fixed ${checked.fixed}, dropped ${checked.dropped}`
      );
      return checked.raw;
    } catch (e) {
      if (budget) throw e;
      if (e instanceof CaptionCheckerError) {
        await this.logUsages(orgId, e.usages, CAPTION_CHECK_FEATURE);
      }
      this._logger.error(`Caption check skipped for org=${orgId}: ${(e as Error)?.message}`);
      return raw;
    }
  }

  private async logUsages(
    orgId: string,
    usages: Parameters<AiUsageService['logCall']>[2][],
    feature = CAPTIONS_FEATURE
  ) {
    for (const usage of usages) {
      await this._aiUsageService.logCall(orgId, feature, usage);
    }
  }

  private present(
    week: StoredCaptionWeek,
    drafts: StoredCaptionDraft[],
    profile?: { fields: unknown; updatedAt: Date | string } | null,
    calendar: Map<string, CalendarPost> = new Map(),
    drawnFrom: GraphicSource | null = null,
    photos: Map<string, Awaited<ReturnType<PhotoService['summaries']>>[number]> = new Map(),
    factsToCheck: Map<string, CaptionFact[]> = new Map()
  ) {
    const fields = profile?.fields as ProfileFields | undefined;
    // OURS (2026-12-14): the supervised writing budget never permits rewrites.
    const maxRewrites = captionBudgetOn() ? 0 : MAX_REWRITES;
    const photoOf = (d: StoredCaptionDraft) => (d.photoId ? photos.get(d.photoId) || null : null);
    const photoChoice = (d: StoredCaptionDraft) => {
      const p = photoOf(d);
      return p ? { id: p.id, edited: p.useEdited, demo: !!(p.useEdited && p.edit?.demo), version: p.version } : null;
    };
    // a yes given ahead counts for the post as it was then, and no other, and
    // while it can still go out
    const aheadOf = (d: StoredCaptionDraft) => {
      const canGo = d.status === OursCaptionStatus.PENDING_APPROVAL && d.scheduledFor.getTime() >= Date.now() + MIN_LEAD_MS;
      const yes = canGo ? (d.approvedAhead as unknown as ApprovedAhead | null) : null;
      const holds = !!yes && yes.version === this.versionOf(d, drawnFrom) && yes.photoVersion === (photoChoice(d)?.version ?? null);
      return { approvedAhead: holds ? yes.at : null, askAgain: !!yes && !holds };
    };
    const drawnLayout = (d: StoredCaptionDraft) => {
      if (photoOf(d) || d.monthIdea) return null;
      const wanted = this.graphicLayoutFor(d);
      if (!wanted || !fields) return null;
      return graphicContent(wanted, (d.facts || []) as { field: string; value: string }[], fields)?.layout || null;
    };
    return {
      id: week.id,
      weekStart: week.weekStart,
      timezone: week.timezone,
      status: week.status,
      errorMessage: week.errorMessage,
      demo: week.writer === 'demo',
      droppedCount: week.droppedCount,
      // Milestone 8: what past results steered this week towards
      preferences: (week.preferences || null) as Pick<WriterPreferences, 'favour' | 'avoid' | 'simulated' | 'basedOn'> | null,
      // rewrites come from the demo writer when no AI service is connected
      demoRewrites: captionWriterName() === 'demo',
      maxRewrites,
      // posts closer than this to their time can't be approved any more
      minLeadMs: MIN_LEAD_MS,
      captions: drafts.map((d) => ({
        id: d.id,
        // QA R11-003: sent back with an approval, so only this version is approved
        version: this.versionOf(d, drawnFrom),
        platform: d.platform,
        scheduledFor: d.scheduledFor,
        theme: d.theme,
        monthIdea: d.monthIdea,
        text: d.text,
        facts: (d.facts || []) as Pick<CaptionFact, 'field' | 'value' | 'label' | 'source'>[],
        status: d.status,
        channelId: d.integrationId,
        postId: d.postId,
        // what became of the approved post in the calendar, if it's known,
        // and whether its wording was changed there after approval
        calendar: d.postId && calendar.has(d.postId) ? calendarWording(d.text, calendar.get(d.postId)!) : null,
        approvedAt: d.approvedAt,
        // a month's post the owner said yes to in their free trial: when, and
        // whether it has changed since, so they are asked again
        ...aheadOf(d),
        editedAt: d.editedAt,
        rejectedAt: d.rejectedAt,
        rejectReason: d.rejectReason,
        rewritesLeft: Math.max(0, maxRewrites - d.rewriteCount),
        // the version before the AI rewrites, while the owner can go back to it
        previousText: d.status === OursCaptionStatus.PENDING_APPROVAL ? d.previousText : null,
        maxLength: CAPTION_PLATFORMS.find((p) => p.key === d.platform)?.maxLength || 0,
        // details in the owner's own words that the profile doesn't have:
        // shown as a reminder to check, never removed
        notInProfile:
          d.editedAt && fields
            ? unsupportedDetails(
                withoutCitedDates(d.text, ((d.facts || []) as unknown as CaptionFact[]).filter(isSeasonalFact)),
                factsToCheck.get(d.id) || []
              )
            : [],
        graphic: {
          choice: photoOf(d) ? 'photo' : d.graphicLayout || 'auto',
          layout: drawnLayout(d),
          size: photoOf(d) ? null : GRAPHIC_SIZES[d.platform as CaptionPlatform] || null,
          // photo touch-ups: the owner's photo this post uses instead
          photo: photoChoice(d),
          // whether that is what goes out. An approved post keeps the photo
          // attached to it, also once it is gone from the owner's photos.
          ownPhoto: d.status === OursCaptionStatus.APPROVED ? !!d.photoId : !!photoOf(d),
          // the image attached to the scheduled post, once approved
          path: d.graphicPath,
          // that image was touched up with AI (the post asked for the label)
          madeWithAi: d.imageMadeWithAi,
          // changes when the profile does, so previews redraw
          profileVersion: profile ? new Date(profile.updatedAt).getTime() : null,
          // QA R11-003: the same for the brand kit, so a reload that brings a
          // new version always brings the picture it was drawn with
          brandVersion: drawnFrom?.brandKit ? new Date(drawnFrom.brandKit).getTime() : null,
          // the same for the owner's photos in a month's picture or video
          photosVersion: photosOfIdea(d, drawnFrom),
        },
      })),
    };
  }
}
