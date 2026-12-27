// OURS: AI credits (22/12/2026). A paid AI tool holds its credits before it
// calls any AI, then confirms them when the job works or releases them when
// it fails. The hold is a row of its own, saved with the job, so a restart
// can't lose it.
// OURS (2026-12-27): a post that costs credits is charged as it is scheduled
// (charge), in the transaction that saves it, and gets them back if it never
// goes out (giveBack). Once it is scheduled nothing here can stop it.
// Everything is read from our own tables: nothing waits for Autumn.
import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  creditsOn,
  creditSalesOpen,
  CreditTool,
  DAILY_LIMIT_FEATURES,
  dailyLimitUsd,
  HOLD_EXPIRES_MS,
  includedCredits,
} from '@gitroom/nestjs-libraries/ours/credits/credit.config';
import { Charge, CreditRepository, HoldRefusal } from '@gitroom/nestjs-libraries/ours/credits/credit.repository';
import {
  allowancePeriod,
  formatDay,
  PlanService,
  PLAN_LIMIT_STATUS,
  usagePeriod,
} from '@gitroom/nestjs-libraries/ours/plans/plan.service';

dayjs.extend(utc);
dayjs.extend(timezone);

// The month a paid period is in, counted back from its end, which is a year
// away on a yearly plan. Named after the month it ends in, which no two of
// them share, also for a customer billed on the 31st. Moving to a yearly plan
// starts a new one that day, so the two are told apart.
const paidMonth = ({ until, interval }: { until: Date; interval: string }, now: Date) => {
  const at = (months: number) => dayjs.utc(until).add(months, 'month');
  let months = 0;
  while (at(months - 1).isAfter(now)) months--;
  // a renewal we haven't read yet carries on from there
  while (!at(months).isAfter(now)) months++;
  const end = at(months);
  return { key: `${interval}-${end.format('YYYY-MM')}`, end: end.toDate(), resetsOn: end.tz(captionTimezone()).format('YYYY-MM-DD') };
};

const NOT_ON_PLAN = 'Credits aren’t available on your plan yet.';
const MORE = ' You can buy more on Plan and usage.';

// paying: not in a free trial, nor after the plan has ended
type Pot = { period: string; limit: number; end: Date; resetsOn: string | null; paying?: boolean };

const dayStart = (now: Date) => dayjs(now).tz(captionTimezone()).startOf('day').toDate();

@Injectable()
export class CreditService {
  private _logger = new Logger(CreditService.name);

  constructor(
    private _creditRepository: CreditRepository,
    private _planService: PlanService,
    private _aiUsageService: AiUsageService
  ) {}

  // What the plan includes and the period it covers; null for the Autumn test
  // sandbox, which keeps its own.
  private async pot(orgId: string, now: Date): Promise<Pot | null> {
    const { row, plan, status } = await this._planService.current(orgId, now);
    // OURS (2026-12-27): on a plan billed by Autumn they come back each month on
    // the day it is paid for, also when that is once a year. Its trial has one
    // amount for the whole of it.
    if (row.billedBy) {
      if (status === 'trial') return { period: 'trial', limit: includedCredits('trial'), end: row.trialEndsAt ?? now, resetsOn: null };
      const { key, end, resetsOn } = row.billedBy.paidFor ? paidMonth(row.billedBy.paidFor, now) : usagePeriod(row.startedAt, now);
      return { period: key, limit: status === 'active' ? includedCredits(plan.key) : 0, end, resetsOn, paying: status === 'active' };
    }
    const { key, end, resetsOn } = allowancePeriod(row, now);
    return key ? { period: key, limit: includedCredits(plan.key), end, resetsOn } : null;
  }

  // used, limit and resetsOn are the plan's included credits, in the same shape
  // as its other allowances (PlanService.allowance). bought: what is left of
  // the bought ones. left: both. onSale: more can be bought on this plan.
  async balance(orgId: string, now: Date = new Date()) {
    const pot = await this.pot(orgId, now);
    const bought = Math.max(0, await this._creditRepository.bought(orgId, now));
    const onSale = !!pot?.paying && creditSalesOpen();
    if (!pot?.limit) return { used: 0, limit: 0, resetsOn: null as string | null, bought, left: bought, onSale };
    const used = Math.min(await this._creditRepository.used(orgId, pot.period, now), pot.limit);
    return { used, limit: pot.limit, resetsOn: pot.resetsOn, bought, left: pot.limit - used + bought, onSale };
  }

  // Returns the hold's id, to save with the job. Refuses in plain words.
  // credits: what the job takes from the pot. estimateUsd: the most it should
  // cost us; 0 for one that calls no AI. expiresMs: longer than the slowest job
  // of a tool that needs more than the usual time.
  async hold(
    orgId: string, tool: CreditTool, credits: number, estimateUsd: number, now: Date = new Date(), expiresMs = HOLD_EXPIRES_MS
  ): Promise<string> {
    await this._planService.assertCanUseCredits(orgId, NOT_ON_PLAN, now);
    const pot = await this.pot(orgId, now);
    if (!pot || !creditsOn()) {
      throw new HttpException(NOT_ON_PLAN, PLAN_LIMIT_STATUS);
    }
    return this.take(orgId, tool, credits, estimateUsd, now, pot, expiresMs);
  }

  // OURS (2026-12-27): for work that is scheduled now and done later. Sets what
  // it costs altogether, in the transaction that saves it: the same amount again
  // takes nothing, a smaller one gives the rest back, and 0 gives back all of it.
  // Bought credits only. Refuses in plain words, and then nothing may be saved.
  async charge(tx: Prisma.TransactionClient, orgId: string, work: Charge, now: Date = new Date()) {
    if (!Number.isSafeInteger(work.credits) || work.credits < 0) throw new Error('Not a number of credits');
    if (await this._creditRepository.charge(tx, orgId, work, now)) return;
    const left = Math.max(0, await this._creditRepository.bought(orgId, now, tx));
    throw new HttpException(
      `This needs ${work.credits} credits and you have ${left} left to spend on it.${creditSalesOpen() ? MORE : ''}`, PLAN_LIMIT_STATUS
    );
  }

  // It never went out, so everything it paid goes back, once. Never throws:
  // the caller is already handling a failure, or a post being deleted.
  async giveBack(orgId: string, tool: string, reference: string) {
    try {
      await this._creditRepository.giveBack(orgId, tool, reference);
    } catch (e) {
      this._logger.error(`Could not give credits back for org=${orgId} ${tool}=${reference}: ${(e as Error)?.message}`);
    }
  }

  // What each piece of work has paid, by its reference.
  async taken(orgId: string, tool: string, references: string[]) {
    const rows = references.length ? await this._creditRepository.taken(orgId, tool, references) : [];
    return new Map(rows.map(({ reference, credits }) => [reference!, credits]));
  }

  // For a paid tool that takes no credits, as the plan counts it another way
  // (photo touch-ups). Its expected cost still counts towards the daily limit
  // until it says how it went.
  holdCost(orgId: string, tool: CreditTool, estimateUsd: number, now: Date = new Date()) {
    return this.take(orgId, tool, 0, estimateUsd, now, {
      period: dayjs(dayStart(now)).tz(captionTimezone()).format('YYYY-MM-DD'), limit: 0, end: now, resetsOn: null,
    });
  }

  private async take(
    orgId: string, tool: CreditTool, credits: number, estimateUsd: number, now: Date, pot: Pot, expiresMs = HOLD_EXPIRES_MS
  ) {
    const held = await this._creditRepository.hold(
      orgId,
      {
        tool,
        credits,
        period: pot.period,
        estimateUsd,
        expiresAt: new Date(now.getTime() + expiresMs),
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
          !pot.resetsOn
            ? pot.limit ? 'You don’t have enough credits left in your free trial.' : 'Your free trial doesn’t include credits.'
            : 'You don’t have enough credits left.' + (pot.limit ? ` You get more on ${formatDay(pot.end)}.` : '') +
              (pot.paying && creditSalesOpen() ? MORE : ''),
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
