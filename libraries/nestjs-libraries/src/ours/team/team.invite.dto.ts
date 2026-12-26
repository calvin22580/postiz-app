// OURS (2026-12-24): what the invitation routes accept.
import { IsByteLength, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { OwnerEmailDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import type { TeamRole } from './team.invites';

export class TeamInviteDto extends OwnerEmailDto {
  @IsIn(['USER', 'ADMIN'])
  role: TeamRole;

  // the business on the screen, in case another tab has switched since
  @IsString()
  @MaxLength(100)
  organizationId: string;
}

export class TeamInviteTokenDto {
  // 32 random bytes, base64url
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token: string;
}

export class TeamInviteAcceptDto extends TeamInviteTokenDto {
  // Only from someone without an account. The same rule as the trial sign-up
  // (TrialCompleteDto): never trimmed, and bcrypt reads only 72 bytes.
  @IsOptional()
  @IsString()
  @Length(12, 64)
  @IsByteLength(12, 72)
  password?: string;
}
