// OURS (2026-12-16): PlanService checks the active catalogue on every change.
// OURS: request body for changing plan (Milestone 7).
import { IsBoolean, IsIn, IsInt, IsString, Matches, Min, ValidateIf } from 'class-validator';
import { COUNTRIES } from '@gitroom/nestjs-libraries/ours/plans/autumn/countries';
import { KNOWN_PAID_PLANS } from '@gitroom/nestjs-libraries/ours/plans/plans.config';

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
  @Matches(/^(card:[a-z0-9_]{1,40}:\d{4}|type:[a-z0-9_]{1,40})$/)
  paysWith: string | null;

  // OURS (2026-12-22): true when the owner was shown the free trial, false
  // when they were shown paying today. Refused if it isn't what they'd get.
  @IsBoolean()
  trial: boolean;

  // OURS (2026-12-23): the country the owner chose
  @IsIn(COUNTRIES)
  country: string;

  // OURS (2026-12-23): the day the dates they were shown count from
  // (agreement.day). Refused on any other day.
  @IsString()
  day: string;
}
