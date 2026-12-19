// OURS (2026-12-16): PlanService checks the active catalogue on every change.
// OURS: request body for changing plan (Milestone 7).
import { IsIn, IsInt, IsString, Matches, Min, ValidateIf } from 'class-validator';
import { KNOWN_PAID_PLANS } from '@gitroom/nestjs-libraries/ours/plans/plans.config';

export class ChangePlanDto {
  @IsString()
  @IsIn(KNOWN_PAID_PLANS.map((p) => p.key))
  plan: string;

  // Only the supervised local purchase can use a revision.
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  approvalRevision?: number;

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
