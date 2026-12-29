// OURS: drafted replies. The owner pastes in a comment or a review, from
// anywhere, and gets a reply in their own voice: what they pasted + profile
// facts + their note → writer (AI or demo) → hard rules (reply.checks.ts) → the
// screen, to change, copy and post themselves. Nothing is read from a
// platform, sent or posted from here, and nothing about the person is kept:
// what they wrote and the reply are never saved or logged, only what the call
// cost. Off unless OURS_REPLIES=true.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  factsFromProfile,
  hasEnoughToWrite,
  toneFromProfile,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { BUSINESS_SWITCHED } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import {
  CaptionWriterError,
  CaptionWriterWithUsageError,
} from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { PLAN_LIMIT_STATUS, PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { BrandMemoryService } from '@gitroom/nestjs-libraries/ours/memory/brand.memory.service';
import {
  askProblem,
  cleanAsk,
  DraftedReply,
  factsForReply,
  ReplyAsk,
  tidyReply,
} from '@gitroom/nestjs-libraries/ours/replies/reply.plan';
import { privateTrade, replyProblems } from '@gitroom/nestjs-libraries/ours/replies/reply.checks';
import { ReplyWriter, ReplyWriterInput } from '@gitroom/nestjs-libraries/ours/replies/writers/reply.writer';
import { AnthropicReplyWriter } from '@gitroom/nestjs-libraries/ours/replies/writers/anthropic.reply.writer';
import { DemoReplyWriter } from '@gitroom/nestjs-libraries/ours/replies/writers/demo.reply.writer';

// AI cost feature (ours_ai_usage.feature), named like the others
export const REPLY_FEATURE = 'reply';
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const TRIES = 2;
// The most one business's replies may cost us in 30 days, in US dollars, and
// what one may cost with both tries. The plans for scheduling have no AI
// limit of their own, so this is what stops it.
const customerBudgetUsd = () => {
  const usd = Number(process.env.OURS_REPLIES_CUSTOMER_MAX_USD || 3);
  return Number.isFinite(usd) && usd >= 0 ? usd : 3;
};
const REPLY_MAX_USD = 0.25;
const NO_ROOM = 'We’ve written as many replies for you as we can for now. Please get in touch and we’ll sort it out.';
const NOT_SURE = 'We couldn’t write a reply we were sure about. Try again, or tell us a little more in the note first.';

export const repliesOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_REPLIES === 'true';

export const replyWriterName = (): ReplyWriter['name'] => (process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'demo');

export const createReplyWriter = (): ReplyWriter =>
  replyWriterName() === 'anthropic' ? new AnthropicReplyWriter() : new DemoReplyWriter();

@Injectable()
export class ReplyService {
  private _logger = new Logger(ReplyService.name);
  // businesses with one being written: one at a time, so a run of quick
  // clicks can't get past the spending limit
  private _writing = new Set<string>();

  constructor(
    private _businessProfileService: BusinessProfileService,
    private _aiUsageService: AiUsageService,
    private _planService: PlanService,
    private _brandMemoryService: BrandMemoryService
  ) {}

  // The menu asks this on every page, so it reads nothing.
  status() {
    return { on: repliesOn() };
  }

  async overview(orgId: string) {
    this.assertOn();
    const { profile } = await this._businessProfileService.getProfile(orgId);
    return {
      organizationId: orgId,
      // written from templates when no AI service is connected
      demo: replyWriterName() === 'demo',
      profileReady: profile?.status === 'READY' && hasEnoughToWrite(factsFromProfile(profile.fields as ProfileFields)),
    };
  }

  async draft(orgId: string, shownOrgId: string, input: ReplyAsk, writer?: ReplyWriter): Promise<DraftedReply> {
    this.assertOn();
    if (shownOrgId !== orgId) {
      throw new HttpException({ statusCode: 409, message: BUSINESS_SWITCHED, businessSwitched: true }, 409);
    }
    const ask = cleanAsk(input);
    const problem = askProblem(ask);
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
    if (this._writing.has(orgId)) {
      throw new HttpException('We’re already writing a reply for you. Wait for it to finish first.', 409);
    }
    this._writing.add(orgId);
    try {
      await this._planService.assertWithinFairUse(orgId);
      await this.assertRoom(orgId);
      const brandBrief = await this._brandMemoryService.brief(orgId);
      return await this.write(orgId, writer ?? createReplyWriter(), {
        ask,
        facts: factsForReply(ask, profileFacts),
        tone: toneFromProfile(fields),
        ...(brandBrief ? { brandBrief } : {}),
      });
    } catch (e) {
      if (e instanceof HttpException) throw e;
      if (e instanceof CaptionWriterError) throw new HttpException(e.message, 400);
      this._logger.error(`Writing a reply failed for org=${orgId}: ${(e as Error)?.stack}`);
      throw new HttpException('Something went wrong while writing your reply. Please try again.', 400);
    } finally {
      this._writing.delete(orgId);
    }
  }

  private async write(orgId: string, writer: ReplyWriter, input: ReplyWriterInput) {
    let rejected: ReplyWriterInput['rejected'];
    for (let i = 0; i < TRIES; i++) {
      const drafted = tidyReply(await this.ask(orgId, writer, { ...input, ...(rejected ? { rejected } : {}) }));
      // a dentist or a solicitor is always reminded what not to give away
      if (privateTrade(input.facts) && !drafted.cares.includes('private')) drafted.cares.push('private');
      // the owner's word on it is final
      if (input.ask.notSpam) drafted.cares = drafted.cares.filter((c) => c !== 'spam');
      // nothing to say to spam, whatever came with it
      if (drafted.cares.includes('spam')) return { ...drafted, reply: '', missing: [] };
      const problems = replyProblems(drafted, input.facts, input.ask.stars);
      if (!problems.length) return drafted;
      this._logger.log(`Reply for org=${orgId} turned down on try ${i + 1}: ${problems.length} problems`);
      rejected = { reply: drafted.reply, problems };
    }
    throw new HttpException(NOT_SURE, 400);
  }

  // One paid call, with what it cost logged whether it worked or not.
  private async ask(orgId: string, writer: ReplyWriter, input: ReplyWriterInput) {
    try {
      const { raw, usages } = await writer.write(input);
      await this.logUsages(orgId, usages);
      return raw;
    } catch (e) {
      if (e instanceof CaptionWriterWithUsageError) {
        await this.logUsages(orgId, e.usages);
      }
      throw e;
    }
  }

  private async logUsages(orgId: string, usages: Parameters<AiUsageService['logCall']>[2][]) {
    for (const usage of usages) {
      await this._aiUsageService.logCall(orgId, REPLY_FEATURE, usage);
    }
  }

  // Before anything is paid for: everything it may cost has to fit in what is
  // left for this business.
  private async assertRoom(orgId: string) {
    // a call without a known price counts as the most a reply may cost
    const spent = await this._aiUsageService.spentUsd(
      orgId, [REPLY_FEATURE], new Date(Date.now() - THIRTY_DAYS_MS), REPLY_MAX_USD
    );
    if (spent + REPLY_MAX_USD > customerBudgetUsd()) {
      this._logger.warn(`Spending limit for replies reached, org=${orgId}: ${spent} USD`);
      throw new HttpException(NO_ROOM, PLAN_LIMIT_STATUS);
    }
  }

  private assertOn() {
    if (!repliesOn()) {
      throw new HttpException('Not found', 404);
    }
  }
}
