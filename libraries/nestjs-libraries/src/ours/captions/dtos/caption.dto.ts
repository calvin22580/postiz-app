// OURS: request bodies for the caption endpoints.
import { IsIn, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import {
  REJECT_REASON_KEYS,
  RejectReason,
} from '@gitroom/nestjs-libraries/ours/memory/brand.signal';

// A page from before the check below sends nothing: it starts nothing either.
const RELOAD_FIRST =
  'Reload this page, then try again, so your posts are written for the right business.';

// Which business the weekly screen was showing, as GET /ours/captions gave
// it. The signed-in session still decides the business; this only stops a
// week starting (and using an allowance) for a business the owner wasn't
// looking at, after a switch in another tab or window.
export class WriteCaptionsDto {
  @IsString({ message: RELOAD_FIRST })
  @MinLength(1, { message: RELOAD_FIRST })
  @MaxLength(128, { message: RELOAD_FIRST })
  organizationId: string;
}

export class ApproveCaptionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  integrationId: string;

  // what the owner picked from the channel's own list, for platforms that
  // need it (a Discord channel, a Pinterest board)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  choice?: string;

  // photo touch-ups: the version of the post's photo the owner saw
  @IsOptional()
  @IsInt()
  photoVersion?: number;
}

// Milestone 5: the owner's own wording. The longest platform limit is
// LinkedIn's 3,000 characters; the service checks each platform's own limit.
export class EditCaptionDto {
  @IsString()
  @MaxLength(3000)
  text: string;
}

// What the owner would like changed in a rewrite (optional).
export class RewriteCaptionDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

// Content engine E1: why the owner rejected a post, from a fixed list.
export class RejectReasonDto {
  @IsIn(REJECT_REASON_KEYS)
  reason: RejectReason;
}
