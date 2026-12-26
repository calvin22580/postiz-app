// OURS (2026-12-24): request bodies for approving posts by a link.
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { SeenCaptionDto } from '@gitroom/nestjs-libraries/ours/captions/dtos/caption.dto';
import { NAME_LENGTH, NOTE_LENGTH } from '@gitroom/nestjs-libraries/ours/approval-links/approval.link.config';

const NAME = 'Type a name, using letters and numbers.';
const WHO = `Say who it’s for, in up to ${NAME_LENGTH} characters.`;
const RELOAD_TO_CHECK = 'Open the posts again and check this one first.';
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

// A post to share as the owner saw it, and the channel they chose for it.
export class SharedPostDto extends SeenCaptionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  integrationId: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  choice?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  choiceName?: string;
}

// The screen sends the business it was showing: nothing is saved when the
// session has moved to another business since.
export class ApprovalLinkDto {
  @IsString()
  @MaxLength(100)
  organizationId: string;
}

// Posts that changed since they were shared, as the owner has now seen them.
// Where each one goes was settled when the link was made.
export class ShareAgainDto extends ApprovalLinkDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => SeenCaptionDto)
  posts: SeenCaptionDto[];
}

export class CreateApprovalLinkDto extends ApprovalLinkDto {
  // the exact posts the owner chose, as they saw them
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => SharedPostDto)
  posts: SharedPostDto[];

  // who it is for, as the owner knows them
  @Transform(trimmed)
  @IsString({ message: WHO })
  @MinLength(1, { message: WHO })
  @MaxLength(NAME_LENGTH, { message: WHO })
  name: string;
}

// The person with the link. approval.link.middleware.ts has already checked
// the token and code in the same body, before any of these.
export class SharedPictureDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  id: string;
}

export class AnswerDto extends SharedPictureDto {
  // who is answering, in their own words. Plain letters only: it is shown in
  // the owner's notifications, which turn web addresses into links.
  @Transform(trimmed)
  @IsString({ message: NAME })
  @MaxLength(NAME_LENGTH, { message: NAME })
  @Matches(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’-]*$/u, { message: NAME })
  name: string;

  // the version of the post they saw
  @IsString({ message: RELOAD_TO_CHECK })
  @MinLength(1, { message: RELOAD_TO_CHECK })
  @MaxLength(64, { message: RELOAD_TO_CHECK })
  version: string;
}

export class ApproveSharedDto extends AnswerDto {
  // photo touch-ups: the version of the post's photo they saw
  @IsOptional()
  @IsInt({ message: RELOAD_TO_CHECK })
  photoVersion?: number;
}

export class AskForChangeDto extends AnswerDto {
  @Transform(trimmed)
  @IsString({ message: 'Say what you’d like changed.' })
  @MinLength(1, { message: 'Say what you’d like changed.' })
  @MaxLength(NOTE_LENGTH, { message: `Keep it to ${NOTE_LENGTH} characters.` })
  note: string;
}
