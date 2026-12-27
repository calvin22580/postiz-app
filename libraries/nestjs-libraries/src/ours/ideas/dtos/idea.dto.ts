// OURS (2026-12-27): request bodies for ideas and saved words.
import { OursSavedWordsKind } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { IDEA_MEDIA_MAX, NAME_MAX, WORDS_MAX } from '@gitroom/nestjs-libraries/ours/ideas/idea.config';

const TOO_LONG = `Keep it to ${WORDS_MAX} characters.`;

class ShownBusinessDto {
  // the business the screen was showing, as the list gave it. The signed-in
  // session still decides the business; this only stops something new landing
  // in another one after a switch in another tab.
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  organizationId: string;
}

export class IdeaDto extends ShownBusinessDto {
  @IsString()
  @MaxLength(WORDS_MAX, { message: TOO_LONG })
  text: string;

  // of the media library
  @IsArray()
  @ArrayMaxSize(IDEA_MEDIA_MAX, { message: `Choose up to ${IDEA_MEDIA_MAX} photos or videos.` })
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  mediaIds: string[];
}

export class SavedWordsDto extends ShownBusinessDto {
  @IsIn(['CAPTION', 'HASHTAGS'])
  kind: OursSavedWordsKind;

  // may be empty
  @IsString()
  @MaxLength(NAME_MAX, { message: `Keep the name to ${NAME_MAX} characters.` })
  name: string;

  @IsString()
  @MaxLength(WORDS_MAX, { message: TOO_LONG })
  text: string;
}
