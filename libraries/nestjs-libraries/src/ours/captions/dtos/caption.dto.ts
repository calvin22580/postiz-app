// OURS: request bodies for the caption endpoints.
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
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

// QA R11-003: a page from before approvals carried what the owner saw
// sends no version: it approves nothing until it is reloaded.
const RELOAD_TO_CHECK = 'Reload this page and check your posts before approving them.';

// A post as the owner saw it: its id and version, as GET /ours/captions gave
// them.
export class SeenCaptionDto {
  @IsString({ message: RELOAD_TO_CHECK })
  @MinLength(1, { message: RELOAD_TO_CHECK })
  @MaxLength(100, { message: RELOAD_TO_CHECK })
  id: string;

  @IsString({ message: RELOAD_TO_CHECK })
  @MinLength(1, { message: RELOAD_TO_CHECK })
  @MaxLength(64, { message: RELOAD_TO_CHECK })
  version: string;

  // photo touch-ups: the version of the post's photo the owner saw
  @IsOptional()
  @IsInt({ message: RELOAD_TO_CHECK })
  photoVersion?: number | null;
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

  // QA R11-003: the version of the post the owner saw. Nothing is approved
  // when the post has changed since (an edit or rewrite in another tab).
  @IsString({ message: RELOAD_TO_CHECK })
  @MinLength(1, { message: RELOAD_TO_CHECK })
  @MaxLength(64, { message: RELOAD_TO_CHECK })
  version: string;

  // Approve all: the posts confirmed with this one that are still to be
  // approved, as the owner saw them. If any has changed, this one isn't
  // approved either, so the batch stops before scheduling anything unseen.
  // Left out for one approval; null, or an entry that isn't a post, is
  // refused rather than read as no other posts.
  @ValidateIf((_, value) => value !== undefined)
  @IsArray({ message: RELOAD_TO_CHECK })
  @ArrayMaxSize(100, { message: RELOAD_TO_CHECK })
  @IsObject({ each: true, message: RELOAD_TO_CHECK })
  @ValidateNested({ each: true, message: RELOAD_TO_CHECK })
  @Type(() => SeenCaptionDto)
  batch?: SeenCaptionDto[];

  // photo touch-ups: the version of the post's photo the owner saw
  @IsOptional()
  @IsInt()
  photoVersion?: number;
}

const RELOAD_TO_EDIT = 'Reload this page and check your post before changing it.';

// Milestone 5: the owner's own wording. The longest platform limit is
// LinkedIn's 3,000 characters; the service checks each platform's own limit.
export class EditCaptionDto {
  @IsString()
  @MaxLength(3000)
  text: string;

  // QA R13-001: the post's version when the editor opened. Nothing is saved
  // when it has changed since (another tab's edit); a page from before this
  // sends none and saves nothing until it is reloaded.
  @IsString({ message: RELOAD_TO_EDIT })
  @MinLength(1, { message: RELOAD_TO_EDIT })
  @MaxLength(64, { message: RELOAD_TO_EDIT })
  version: string;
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
