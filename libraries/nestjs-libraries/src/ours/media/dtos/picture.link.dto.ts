// OURS (2026-12-27): the web link of a picture for the media library.
import { IsString, MaxLength, MinLength } from 'class-validator';

export class PictureLinkDto {
  // The screen sends the business it was showing: nothing is added when the
  // session has moved to another business since.
  @IsString()
  @MaxLength(128)
  organizationId: string;

  @IsString()
  @MinLength(1, { message: 'Paste the link of a picture.' })
  @MaxLength(4000, { message: 'That link is too long.' })
  url: string;
}
