// OURS: business learning. Request bodies for /ours/learning.
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsIn,
  IsString,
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
  @IsString()
  @MinLength(3, { message: 'Write a few words.' })
  @MaxLength(MAX_FACT_LENGTH, { message: `Keep it to ${MAX_FACT_LENGTH} characters.` })
  value: string;
}

export class AddFactDto extends ChangeFactDto {
  @IsIn(FACT_CATEGORY_KEYS)
  category: FactCategory;
}

export class AddSampleDto {
  @IsString()
  @MinLength(20, { message: 'Paste a whole post, so there’s enough to learn from.' })
  @MaxLength(MAX_SAMPLE_LENGTH, { message: `Keep it to ${MAX_SAMPLE_LENGTH} characters.` })
  text: string;
}
