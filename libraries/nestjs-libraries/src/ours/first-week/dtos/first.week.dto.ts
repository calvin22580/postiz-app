// OURS (2026-12-22): request bodies for the guided first week.
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { NOTE_LENGTH } from '@gitroom/nestjs-libraries/ours/first-week/first.week.config';

// The screen sends the business it was showing: nothing is saved when the
// session has moved to another business since.
export class FirstWeekDto {
  @IsString()
  @MaxLength(100)
  organizationId: string;
}

export class RemindersDto extends FirstWeekDto {
  @IsBoolean()
  on: boolean;
}

// No choice and no note: the owner skipped the question.
export class FirstWeekAnswerDto extends FirstWeekDto {
  @IsString()
  @IsIn(['heard', 'start', 'stay', 'leave'])
  question: 'heard' | 'start' | 'stay' | 'leave';

  @IsOptional()
  @IsString()
  @MaxLength(40)
  choice?: string;

  @IsOptional()
  @IsString()
  @MaxLength(NOTE_LENGTH)
  note?: string;
}
