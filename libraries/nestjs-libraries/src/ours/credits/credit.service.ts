// OURS: AI credits (22/12/2026). A paid AI tool holds its credits before it
// calls any AI, then confirms them when the job works or releases them when
// it fails. The hold is a row of its own, saved with the job, so a restart
// can't lose it. A stand-in for Autumn's balance for now: billing will put
// the same three calls in front of its catalogue. Whatever happens here only
// ever stops an AI job: scheduling and posting never come through it.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  CreditTool,
  DAILY_LIMIT_FEATURES,
  dailyLimitUsd,
  HOLD_EXPIRES_MS,
  monthlyCredits,
} from '@gitroom/nestjs-libraries/ours/credits/credit.config';
import { CreditRepository, HoldRefusal } from '@gitroom/nestjs-libraries/ours/credits/credit.repository';
import {
  allowancePeriod,
  formatDay,
  PlanService,
  PLAN_LIMIT_STATUS,
} from '@gitroom/nestjs-libraries/ours/plans/plan.service';

dayjs.extend(utc);
dayjs.extend(timezone);

const NOT_ON_PLAN = 'AI credits aren’t available on your plan yet.';

type Pot = { period: string; limit: number; end: Date; resetsOn: string | null };

const dayStart = (now: Date) => dayjs(now).tz(captionTimezone()).startOf('day').toDate();

@Injectable()
export class CreditService {
  private _logger = new Logger(CreditService.name);

  constructor(
    private _creditRepository: CreditRepository,
    private _planService: PlanService,
    private _aiUsageService: AiUsageService
  ) {}

  // The pot and the period it covers; null when the plan has no credits: one
  // for scheduling only, or a workspace billed by Autumn until its catalogue
  // has them.
  private async pot(orgId: string, now: Date) {
    const { row, plan } = await this._planService.current(orgId, now);
    const { key, end, resetsOn } = allowancePeriod(row, now);
    const limit = monthlyCredits();
    return row.billedBy || !plan.limits.aiSpendUsd || !key || !limit ? null : { period: key, limit, end, resetsOn };
  }

  // in the same shape as the plan's own allowances (PlanService.allowance)
  async balance(orgId: string, now: Date = new Date()) {
    const pot = await this.pot(orgId, now);
    if (!pot) return { used: 0, limit: 0, resetsOn: null as string | null };
    const used = await this._creditRepository.used(orgId, pot.period, now);
    return { used: Math.min(used, pot.limit), limit: pot.limit, resetsOn: pot.resetsOn };
  }

  // Returns the hold's id, to save with the job. Refuses in plain words.
  // credits: what the job takes from the pot. estimateUsd: the most it should
  // cost us; 0 for one that calls no AI.
  async hold(orgId: string, tool: CreditTool, credits: number, estimateUsd: number, now: Date = new Date()): Promise<string> {
    await this._planService.assertCanSpend(orgId, NOT_ON_PLAN, now);
    const pot = await this.pot(orgId, now);
    if (!pot) {
      throw new HttpException(NOT_ON_PLAN, PLAN_LIMIT_STATUS);
    }
    return this.take(orgId, tool, credits, estimateUsd, now, pot);
  }

  // For a paid tool that takes no credits, as the plan counts it another way
  // (photo touch-ups). Its expected cost still counts towards the daily limit
  // until it says how it went.
  holdCost(orgId: string, tool: CreditTool, estimateUsd: number, now: Date = new Date()) {
    return this.take(orgId, tool, 0, estimateUsd, now, {
      period: dayjs(dayStart(now)).tz(captionTimezone()).format('YYYY-MM-DD'), limit: 0, end: now, resetsOn: null,
    });
  }

  private async take(orgId: string, tool: CreditTool, credits: number, estimateUsd: number, now: Date, pot: Pot) {
    const held = await this._creditRepository.hold(
      orgId,
      {
        tool,
        credits,
        period: pot.period,
        estimateUsd,
        expiresAt: new Date(now.getTime() + HOLD_EXPIRES_MS),
      },
      { pot: pot.limit, dailyUsd: dailyLimitUsd(), dayStart: dayStart(now), features: DAILY_LIMIT_FEATURES },
      now
    );
    if ('refused' in held) throw this.refusal(orgId, held.refused, pot);
    return held.id;
  }

  private refusal(orgId: string, refused: HoldRefusal, pot: Pot) {
    switch (refused) {
      case 'running':
        return new HttpException('We’re still working on your last one. You can start another when it’s ready.', 409);
      case 'pot':
        return new HttpException(
          pot.resetsOn
            ? `You don’t have enough AI credits left. You get more on ${formatDay(pot.end)}.`
            : 'You don’t have enough AI credits left in your free trial.',
          PLAN_LIMIT_STATUS
        );
      case 'daily':
        if (!dailyLimitUsd()) {
          this._logger.error(`No daily limit is set for paid AI tools (OURS_AI_TOOLS_DAILY_USD): refused org=${orgId}`);
          return new HttpException('This isn’t switched on yet. Your posts aren’t affected.', 503);
        }
        this._logger.error(`Daily limit for paid AI tools reached (${dailyLimitUsd()} USD): refused org=${orgId}`);
        return new HttpException(
          'Our AI tools have reached their limit for today. Please try again tomorrow. Your posts aren’t affected.',
          503
        );
      case 'busy':
        return new HttpException('We couldn’t start that just now. Please try again.', 503);
    }
  }

  // The job worked. Never throws: the owner has what they asked for, and an
  // unconfirmed hold stops counting when it expires.
  async confirm(orgId: string, holdId: string | null) {
    await this.settle(orgId, holdId, 'CONFIRMED');
  }

  // The job failed: the credits go back, once. Never throws, as the caller is
  // already handling a failure.
  async release(orgId: string, holdId: string | null) {
    await this.settle(orgId, holdId, 'RELEASED');
  }

  // The job never said how it went (a restart), or what it cost (no answer
  // came back). Its credits go back, and as we may have been charged, its
  // expected cost goes in the cost log.
  async releaseLost(orgId: string, holdId: string | null) {
    const hold = await this.settle(orgId, holdId, 'RELEASED');
    if (hold && hold.estimateUsd > 0) {
      await this._aiUsageService.logDataCall(orgId, hold.tool, {
        provider: 'unknown',
        endpoint: 'cost-unknown',
        costUsd: hold.estimateUsd,
      });
    }
  }

  // Lost jobs nothing points at any more: the photo was deleted while its
  // advert or touch-up was stuck.
  async releaseExpired(orgId: string, now: Date = new Date()) {
    for (const { id } of await this._creditRepository.expired(orgId, now)) {
      await this.releaseLost(orgId, id);
    }
  }

  private async settle(orgId: string, holdId: string | null, status: 'CONFIRMED' | 'RELEASED') {
    if (!holdId) return null;
    try {
      return await this._creditRepository.settle(orgId, holdId, status);
    } catch (e) {
      this._logger.error(`Could not mark AI credits ${status} for org=${orgId} hold=${holdId}: ${(e as Error)?.message}`);
      return null;
    }
  }
}
