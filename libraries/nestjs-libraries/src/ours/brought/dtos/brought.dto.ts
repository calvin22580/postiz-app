// OURS: request bodies for "What this brought you". They check shapes and
// sizes; the service checks what they say.
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ANSWERS, LABEL_MAX, MonthAnswer, NOTE_MAX, URL_MAX } from '@gitroom/nestjs-libraries/ours/brought/brought.config';

// The screen sends the business it was showing: nothing is saved when the
// session has moved to another business since.
class BroughtDto {
  @IsString()
  @MaxLength(128)
  organizationId: string;
}

export class MonthAnswerDto extends BroughtDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}$/)
  month: string;

  @IsIn(ANSWERS)
  answer: MonthAnswer;

  @IsOptional()
  @IsString()
  @MaxLength(NOTE_MAX, { message: `Keep it under ${NOTE_MAX} characters.` })
  note?: string;
}

export class LinkAddressDto extends BroughtDto {
  @IsString()
  @MaxLength(URL_MAX, { message: 'That web address is too long.' })
  url: string;
}

export class CountedLinkDto extends LinkAddressDto {
  @IsString()
  @MaxLength(LABEL_MAX, { message: `Keep where you’ll use it under ${LABEL_MAX} characters.` })
  label: string;
}
