// OURS (2026-12-16): PlanService checks the active catalogue on every change.
// OURS: request body for changing plan (Milestone 7).
import { IsBoolean, IsIn, IsInt, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';
import { CREDIT_PACKS, HIGHEST_CAP_MINOR } from '@gitroom/nestjs-libraries/ours/credits/credit.config';
import { COUNTRIES } from '@gitroom/nestjs-libraries/ours/plans/autumn/countries';
import { OFFERS } from '@gitroom/nestjs-libraries/ours/plans/autumn/offers';
import { KNOWN_PAID_PLANS } from '@gitroom/nestjs-libraries/ours/plans/plans.config';

const PAYS_WITH = /^(card:[a-z0-9_]{1,40}:\d{4}|type:[a-z0-9_]{1,40})$/;

export class ChangePlanDto {
  @IsString()
  @IsIn(KNOWN_PAID_PLANS.map((p) => p.key))
  plan: string;

  // OURS (2026-12-19): the price the owner was shown (currency code and
  // monthly amount in its minor units). A payment page opens only if it
  // still charges exactly that.
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  monthlyPence?: number;
}

// OURS (2026-12-20): starting Standard through Autumn. The payment method the
// owner was shown ("card:visa:4242", "type:sepa_debit"), or null for Stripe's
// payment page. Nothing is charged if it has changed since.
export class StartSubscriptionDto {
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(PAYS_WITH)
  paysWith: string | null;

  // OURS (2026-12-22): true when the owner was shown the free trial, false
  // when they were shown paying today. Refused if it isn't what they'd get.
  @IsBoolean()
  trial: boolean;

  // OURS (2026-12-23): the country the owner chose
  @IsIn(COUNTRIES)
  country: string;

  // OURS (2026-12-23): the dates they were shown (agreement.dates).
  // Refused when they would now be others.
  @IsString()
  dates: string;

  // OURS (2026-12-24): which plan; Standard by the month when left out, as on
  // a page opened before there were others
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(OFFERS.map((o) => o.id))
  plan?: string;
}

// OURS (2026-12-24): moving to another plan, first to see what it costs.
export class QuoteMoveDto {
  @IsIn(OFFERS.map((o) => o.id))
  plan: string;
}

export class MovePlanDto extends QuoteMoveDto {
  // as in StartSubscriptionDto
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(PAYS_WITH)
  paysWith: string | null;

  // what they were shown: the amount taken today in minor units, or null for a
  // move that waits, and the day it happens or is next paid for
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  today: number | null;

  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  on: string | null;
}

// OURS (2026-12-27): buying credits (ours/credits).
export class BuyCreditsDto {
  // the business the screen shows, as the team can switch in another tab
  @IsString()
  organizationId: string;

  @IsIn(CREDIT_PACKS.map((pack) => pack.id))
  pack: string;

  // as in StartSubscriptionDto
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(PAYS_WITH)
  paysWith: string | null;
}

// the most that credits can cost in a month, in minor units
export class CreditCapDto {
  @IsString()
  organizationId: string;

  @IsInt()
  @Min(0)
  @Max(HIGHEST_CAP_MINOR)
  cap: number;
}
