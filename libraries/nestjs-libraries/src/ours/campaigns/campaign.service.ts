// OURS: "Promote something". The owner tells us about one thing (an offer, an
// event, something new, quiet days to fill) and gets a whole campaign:
// owner's answers + profile facts → writer (AI or demo) → hard rules
// (campaign.checks.ts) → saved, waiting for the owner. Its posts are ordinary
// caption drafts, approved one by one or together like a week's. The adverts,
// email and signs are copied by the owner: nothing is sent, published or
// spent from here. Off unless OURS_CAMPAIGNS=true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OursCampaignStatus, OursCaptionWeekStatus, Prisma } from '@prisma/client';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  CaptionPlatform,
  captionTimezone,
  factsFromProfile,
  hasEnoughToWrite,
  toneFromProfile,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { BUSINESS_SWITCHED, CaptionService } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import {
  CaptionWriterError,
  CaptionWriterWithUsageError,
} from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { BroughtService } from '@gitroom/nestjs-libraries/ours/brought/brought.service';
import { PLAN_LIMIT_STATUS, PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import {
  CampaignRepository,
  StoredCampaign,
} from '@gitroom/nestjs-libraries/ours/campaigns/campaign.repository';
import {
  advertDays,
  briefProblem,
  CAMPAIGN_FIELD,
  CampaignBrief,
  campaignCurrency,
  campaignMoments,
  campaignPostTime,
  campaignsUsedMessage,
  cleanBrief,
  factsFromBrief,
  SMALL_PRINT_ID,
  taggedLink,
  today,
} from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';
import {
  CampaignPieces,
  checkCampaign,
  printFor,
  roomFor,
} from '@gitroom/nestjs-libraries/ours/campaigns/campaign.checks';
import { CampaignWriter } from '@gitroom/nestjs-libraries/ours/campaigns/writers/campaign.writer';
import { AnthropicCampaignWriter } from '@gitroom/nestjs-libraries/ours/campaigns/writers/anthropic.campaign.writer';
import { DemoCampaignWriter } from '@gitroom/nestjs-libraries/ours/campaigns/writers/demo.campaign.writer';

// AI cost feature (ours_ai_usage.feature), named like the others
export const CAMPAIGN_FEATURE = 'campaign';
const STALE_AFTER_MS = 10 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
// failed tries are free for the owner, but not without end
const TRIES_EACH = 3;
// the campaigns the screen lists
const SHOWN = 12;
const WRITING_ERROR = 'Something went wrong while writing your campaign. Please try again.';
const TOO_LONG = 'Writing your campaign took too long. Please try again.';

export const campaignsOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_CAMPAIGNS === 'true';

// How many campaigns a business can have written in any 30 days, and how many
// in its free trial. Ours to set until campaigns are part of a plan.
export const campaignLimit = (trial = false, env: NodeJS.ProcessEnv = process.env) => {
  const [set, usual] = trial ? [env.OURS_CAMPAIGNS_TRIAL_LIMIT, 1] : [env.OURS_CAMPAIGNS_LIMIT, 4];
  const n = Number(set || usual);
  return Number.isInteger(n) && n >= 0 ? n : usual;
};

// A plan for scheduling counts no platforms to write for, so a campaign on
// one is written for the channels it has, up to this many (Standard's five).
const MOST_PLATFORMS = 5;

// The most one business's campaigns may cost us in 30 days, in US dollars.
// The plans for scheduling have no AI limit of their own, so this is what
// stops it: nothing starts unless all it may cost still fits.
const customerBudgetUsd = () => {
  const usd = Number(process.env.OURS_CAMPAIGNS_CUSTOMER_MAX_USD || 2);
  return Number.isFinite(usd) && usd >= 0 ? usd : 2;
};
// the longest answer the writer may give, with everything it reads
const CAMPAIGN_MAX_USD = 0.5;
const NO_ROOM = 'We’ve written as much for you as we can for now. Please get in touch and we’ll sort it out. You can still approve and copy the campaigns you have.';

export const campaignWriterName = (): CampaignWriter['name'] =>
  process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'demo';

export const createCampaignWriter = (): CampaignWriter =>
  campaignWriterName() === 'anthropic' ? new AnthropicCampaignWriter() : new DemoCampaignWriter();

@Injectable()
export class CampaignService {
  private _logger = new Logger(CampaignService.name);

  constructor(
    private _campaignRepository: CampaignRepository,
    private _captionService: CaptionService,
    private _businessProfileService: BusinessProfileService,
    private _aiUsageService: AiUsageService,
    private _planService: PlanService,
    private _brandMemoryService: BrandMemoryService,
    private _broughtService: BroughtService
  ) {}

  private assertOn() {
    if (!campaignsOn()) {
      throw new HttpException('Not found', 404);
    }
  }

  // The menu asks this on every page, so it reads nothing.
  status() {
    return { on: campaignsOn() };
  }

  async overview(orgId: string) {
    this.assertOn();
    await this.failStale(orgId);
    const [{ profile }, campaigns, used, trial] = await Promise.all([
      this._businessProfileService.getProfile(orgId),
      this._campaignRepository.latest(orgId, SHOWN),
      this.used(orgId),
      this.inTrial(orgId),
    ]);
    return {
      organizationId: orgId,
      // written from templates when no AI service is connected
      demo: campaignWriterName() === 'demo',
      profileReady:
        profile?.status === 'READY' && hasEnoughToWrite(factsFromProfile(profile.fields as ProfileFields)),
      trial,
      limit: campaignLimit(trial),
      left: Math.max(0, campaignLimit(trial) - used.written),
      currency: campaignCurrency(),
      campaigns: campaigns
        .map((c) => ({
          id: c.id,
          status: c.status,
          startedAt: c.startedAt,
          ...this.briefOf(c),
        }))
        // newest first: one that couldn't be written goes once it was tried again
        .filter((c, i, all) => c.status !== 'FAILED' || !all.slice(0, i).some((later) => later.headline === c.headline)),
    };
  }

  private used(orgId: string) {
    return this._campaignRepository.startedSince(orgId, new Date(Date.now() - THIRTY_DAYS_MS));
  }

  private async inTrial(orgId: string) {
    return (await this._planService.current(orgId)).status === 'trial';
  }

  // Before anything is paid for: everything it may cost has to fit in what is
  // left for this business.
  private async assertRoom(orgId: string) {
    const spent = await this._aiUsageService.spentUsd(
      orgId, [CAMPAIGN_FEATURE], new Date(Date.now() - THIRTY_DAYS_MS), CAMPAIGN_MAX_USD
    );
    if (spent + CAMPAIGN_MAX_USD > customerBudgetUsd()) {
      this._logger.warn(`Spending limit for campaigns reached, org=${orgId}: ${spent} USD`);
      throw new HttpException(NO_ROOM, PLAN_LIMIT_STATUS);
    }
  }

  private briefOf(c: StoredCampaign) {
    return c.brief as unknown as CampaignBrief;
  }

  async getCampaign(orgId: string, id: string) {
    this.assertOn();
    let campaign = await this.find(orgId, id);
    if (this.isStale(campaign)) {
      await this._campaignRepository.fail(orgId, id, TOO_LONG);
      campaign = await this.find(orgId, id);
    }
    const brief = this.briefOf(campaign);
    const pieces = campaign.pieces as unknown as CampaignPieces | null;
    const email = taggedLink(brief.link, 'email', 'email', brief);
    const counted = pieces?.email ? await this._broughtService.campaignAddress(orgId, id, brief.headline, email) : null;
    return {
      organizationId: orgId,
      campaign: {
        id: campaign.id,
        status: campaign.status,
        errorMessage: campaign.errorMessage,
        startedAt: campaign.startedAt,
        demo: campaign.writer === 'demo',
        droppedCount: campaign.droppedCount,
        brief,
        currency: campaignCurrency(),
        pieces,
        // when its adverts should run, for the steps beside them
        advertDays: advertDays(
          brief,
          campaignMoments(brief, campaign.timezone, campaign.startedAt)[0]?.date,
          campaign.timezone
        ),
        links: {
          google: taggedLink(brief.link, 'google', 'cpc', brief),
          meta: taggedLink(brief.link, 'facebook', 'paid_social', brief),
          email: counted || email,
        },
        // the email's address is one we count the clicks on (ours/brought)
        emailCounted: !!counted,
        // the posts exactly as the weekly screen shows a week's, so its cards
        // approve, edit and reject them
        posts:
          campaign.status === OursCampaignStatus.READY
            ? await this._captionService.show(orgId, {
                id: campaign.id,
                weekStart: brief.startsOn,
                timezone: campaign.timezone,
                status: OursCaptionWeekStatus.READY,
                errorMessage: null,
                writer: campaign.writer,
                droppedCount: campaign.droppedCount,
                preferences: null,
                startedAt: campaign.startedAt,
              })
            : null,
      },
    };
  }

  private async find(orgId: string, id: string) {
    const campaign = await this._campaignRepository.getCampaign(orgId, id);
    if (!campaign) {
      throw new HttpException('Campaign not found', 404);
    }
    return campaign;
  }

  private isStale(c: Pick<StoredCampaign, 'status' | 'startedAt'>) {
    return c.status === OursCampaignStatus.WRITING && Date.now() - c.startedAt.getTime() > STALE_AFTER_MS;
  }

  // one left behind by a restart would hold the next one up for good. Only
  // the newest can still be being written.
  private async failStale(orgId: string) {
    const [latest] = await this._campaignRepository.latest(orgId, 1);
    if (latest && this.isStale(latest)) {
      await this._campaignRepository.fail(orgId, latest.id, TOO_LONG);
    }
  }

  async start(orgId: string, shownOrgId: string, input: CampaignBrief) {
    this.assertOn();
    if (shownOrgId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
    const tz = captionTimezone();
    const brief = cleanBrief(input);
    const problem = briefProblem(brief, tz);
    if (problem) {
      throw new HttpException(problem, 400);
    }
    const { profile } = await this._businessProfileService.getProfile(orgId);
    if (!profile || profile.status !== 'READY') {
      throw new HttpException('Set up your business profile first, so we know who we’re writing for.', 400);
    }
    const fields = profile.fields as ProfileFields;
    const profileFacts = factsFromProfile(fields);
    if (!hasEnoughToWrite(profileFacts)) {
      throw new HttpException('Add your business name and what you do or offer to your profile first.', 400);
    }
    await this._planService.assertWithinFairUse(orgId);
    await this.failStale(orgId);
    const trial = await this.inTrial(orgId);
    const limit = campaignLimit(trial);
    const used = await this.used(orgId);
    if (used.written < limit && used.tried >= limit * TRIES_EACH) {
      throw new HttpException(
        'We’ve tried many times and couldn’t write this. Please email support and we’ll look at it with you.',
        400
      );
    }
    if (used.written >= limit) {
      throw new HttpException(`${campaignsUsedMessage(limit, trial)} You can still approve and copy the ones you have.`, 400);
    }
    await this.assertRoom(orgId);
    const platforms = await this._captionService.platformsForWeek(orgId, MOST_PLATFORMS);
    const campaign = await this._campaignRepository.start(orgId, brief as unknown as Prisma.InputJsonValue, tz);
    if (!campaign) {
      throw new HttpException('We’re already writing a campaign for you. Wait for it to finish first.', 409);
    }
    // background: the request returns now, the screen polls for progress
    this.runWriting(orgId, campaign, profileFacts, toneFromProfile(fields), platforms).catch((e) =>
      this._logger.error(`Campaign writing crashed for org=${orgId}: ${e?.message}`)
    );
    return { id: campaign.id };
  }

  async runWriting(
    orgId: string,
    campaign: Pick<StoredCampaign, 'id' | 'brief' | 'timezone' | 'startedAt'>,
    profileFacts: ReturnType<typeof factsFromProfile>,
    tone: string,
    platforms: CaptionPlatform[],
    writer?: CampaignWriter
  ) {
    try {
      writer ??= createCampaignWriter();
      const brief = campaign.brief as unknown as CampaignBrief;
      const own = factsFromBrief(brief, today(campaign.timezone, campaign.startedAt));
      const facts = [...own, ...profileFacts];
      const moments = campaignMoments(brief, campaign.timezone, campaign.startedAt);
      const brandBrief = await this._brandMemoryService.brief(orgId);
      let output;
      try {
        output = await writer.write({
          brief,
          facts,
          tone,
          moments,
          platforms: platforms.map((key) => ({ key, room: roomFor(brief, key) })),
          ...(brandBrief ? { brandBrief } : {}),
        });
      } catch (e) {
        if (e instanceof CaptionWriterWithUsageError) {
          await this.logUsages(orgId, e.usages);
        }
        throw e;
      }
      await this.logUsages(orgId, output.usages);
      const { posts, pieces, reasons } = checkCampaign(output.raw, brief, facts, moments, platforms);
      this._logger.log(
        `Campaign for org=${orgId}: kept ${posts.length} posts and ${Object.values(pieces).filter(Boolean).length} other pieces${reasons.length ? ` (left out: ${reasons.join('; ')})` : ''}`
      );
      if (!posts.length) {
        throw new CaptionWriterError(
          'We couldn’t write a campaign we were sure about. Tell us a little more about it and try again.'
        );
      }
      const saved = await this._campaignRepository.finish(orgId, campaign.id, {
        writer: writer.name,
        pieces: pieces as unknown as Prisma.InputJsonValue,
        // how many posts are missing, which is what the owner would notice
        droppedCount: moments.length * platforms.length - posts.length,
        drafts: posts.map((p) => ({
          platform: p.platform,
          scheduledFor: campaignPostTime(moments[p.moment].date, p.platform, campaign.timezone),
          theme: p.theme,
          text: p.text,
          // with the small print last, so an edit that takes it out is noticed
          facts: [
            ...own.map(({ id, field, value, label }) => ({ id, field, value, ...(label ? { label } : {}) })),
            { id: SMALL_PRINT_ID, field: CAMPAIGN_FIELD, value: printFor(brief, p.platform) },
          ].filter((f) => f.value),
          // both show the campaign itself with its last day, and take turns
          graphicLayout: p.moment % 2 ? 'card' : 'statement',
        })),
      });
      if (!saved) {
        this._logger.warn(`Campaign ${campaign.id} for org=${orgId} was no longer being written; result discarded`);
      }
    } catch (e) {
      const known = e instanceof CaptionWriterError;
      if (!known) {
        this._logger.error(`Campaign writing failed for org=${orgId}: ${(e as Error)?.stack}`);
      }
      await this._campaignRepository.fail(orgId, campaign.id, known ? (e as Error).message : WRITING_ERROR);
    }
  }

  private async logUsages(orgId: string, usages: Parameters<AiUsageService['logCall']>[2][]) {
    for (const usage of usages) {
      await this._aiUsageService.logCall(orgId, CAMPAIGN_FEATURE, usage);
    }
  }
}
