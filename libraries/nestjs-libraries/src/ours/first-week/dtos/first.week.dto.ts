// OURS (2026-12-22): request bodies for the guided first week.
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { NOTE_LENGTH } from '@gitroom/nestjs-libraries/ours/first-week/first.week.config';

export class RemindersDto {
  @IsBoolean()
  on: boolean;
}

// No choice and no note: the owner skipped the question.
export class FirstWeekAnswerDto {
  @IsString()
  @IsIn(['start', 'end'])
  question: 'start' | 'end';

  @IsOptional()
  @IsString()
  @MaxLength(40)
  choice?: string;

  @IsOptional()
  @IsString()
  @MaxLength(NOTE_LENGTH)
  note?: string;
}
