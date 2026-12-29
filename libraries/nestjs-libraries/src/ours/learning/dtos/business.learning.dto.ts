// OURS: business learning. Request bodies for /ours/learning.
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  FACT_CATEGORY_KEYS,
  FactCategory,
  MAX_FACT_LENGTH,
  MAX_FACTS,
} from '@gitroom/nestjs-libraries/ours/learning/business.facts';

export const MAX_SAMPLE_LENGTH = 3000;

// spaces are no words
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class StartLearningDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  url: string;

  // the owner said the website is theirs, or that they may let us read it
  @Equals(true, { message: 'Please confirm that this is your website, or that you’re allowed to let us read it.' })
  permitted: boolean;
}

export class ConfirmFactsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FACTS)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  ids: string[];
}

export class ChangeFactDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(3, { message: 'Write a few words.' })
  @MaxLength(MAX_FACT_LENGTH, { message: `Keep it to ${MAX_FACT_LENGTH} characters.` })
  value: string;

  // the last day it is true, or null when it doesn't end
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Choose a date.' })
  @IsISO8601({ strict: true }, { message: 'Choose a date.' })
  trueUntil?: string | null;

  // being shut: the first day of that, or that it is the same every week
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Choose a date.' })
  @IsISO8601({ strict: true }, { message: 'Choose a date.' })
  trueFrom?: string | null;

  @IsOptional()
  @IsBoolean()
  everyWeek?: boolean;

  // the owner said that this is all a customer pays, VAT and all
  @IsOptional()
  @IsBoolean()
  wholePrice?: boolean;
}

export class AddFactDto extends ChangeFactDto {
  @IsIn(FACT_CATEGORY_KEYS)
  category: FactCategory;
}

export class TurnDownFactDto {
  // asked which of the two is right, they picked what their profile says
  @IsOptional()
  @IsBoolean()
  profileIsRight?: boolean;
}

export class AddSampleDto {
  @Transform(trimmed)
  @IsString()
  @MinLength(20, { message: 'Paste a whole post, so there’s enough to learn from.' })
  @MaxLength(MAX_SAMPLE_LENGTH, { message: `Keep it to ${MAX_SAMPLE_LENGTH} characters.` })
  text: string;
}
