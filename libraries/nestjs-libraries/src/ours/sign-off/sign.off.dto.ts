// OURS (2026-12-27): what the sign-off routes accept.
import { Transform } from 'class-transformer';
import { IsBoolean, IsISO8601, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export const NOTE_LENGTH = 1000;

export class SignOffPersonDto {
  @IsBoolean()
  waits: boolean;

  // the business on their screen, which another tab may have switched since
  @IsString()
  organizationId: string;
}

export class SignOffApproveDto {
  // the newest change of the post as the owner saw it, so only that is approved
  @IsISO8601({ strict: true })
  version: string;

  // its time has passed, and the owner chose to post it now
  @IsOptional()
  @IsBoolean()
  now?: boolean;
}

export class SignOffNoteDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Write a note first.' })
  @MaxLength(NOTE_LENGTH, { message: `Keep the note under ${NOTE_LENGTH} characters.` })
  text: string;

  // the owner wants it changed before they say yes
  @IsOptional()
  @IsBoolean()
  sendBack?: boolean;
}
