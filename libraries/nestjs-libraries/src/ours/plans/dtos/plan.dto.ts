// OURS (2026-12-16): PlanService checks the active catalogue on every change.
// OURS: request body for changing plan (Milestone 7).
import { IsIn, IsString } from 'class-validator';
import { KNOWN_PAID_PLANS } from '@gitroom/nestjs-libraries/ours/plans/plans.config';

export class ChangePlanDto {
  @IsString()
  @IsIn(KNOWN_PAID_PLANS.map((p) => p.key))
  plan: string;
}
