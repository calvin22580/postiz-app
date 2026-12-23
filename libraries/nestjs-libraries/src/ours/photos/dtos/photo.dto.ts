// OURS: request bodies for the photo touch-up endpoints.
import { Equals, IsBoolean, IsIn, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import {
  ASK_NOTE_MAX,
  MAX_PHOTO_BYTES,
  PHOTO_BACKGROUNDS,
  PHOTO_EDIT_KEYS,
  PHOTO_VERSIONS,
  PHOTO_WORDS_MAX,
  PHOTO_WORDS_PLACE_KEYS,
  PHOTO_WORDS_STYLE_KEYS,
  PhotoVersion,
  PhotoWordsPlace,
  PhotoWordsStyle,
} from '@gitroom/nestjs-libraries/ours/photos/photo.config';

// A photo as a data URL (JPEG, PNG or WebP). The owner confirms it is theirs
// to use: Google's terms ask for the rights to any image sent for editing.
export class PhotoUploadDto {
  @IsString()
  @MaxLength(Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 100)
  dataUrl: string;

  @IsBoolean()
  @Equals(true, { message: 'Confirm this is your photo to use.' })
  ownPhoto: boolean;
}

export class PhotoEditDto {
  @IsString()
  @IsIn(PHOTO_EDIT_KEYS)
  kind: string;

  // "remove": what to take out; "ask": what to change
  @ValidateIf((o) => o.kind === 'remove' || o.kind === 'ask')
  @IsString()
  @MaxLength(ASK_NOTE_MAX * 2)
  note?: string;

  // "background": white or the brand colour
  @IsOptional()
  @IsIn(PHOTO_BACKGROUNDS)
  background?: string;

  // start from the owner's photo (as usual), or from the touch-up they have
  @IsOptional()
  @IsIn(PHOTO_VERSIONS)
  from?: PhotoVersion;
}

export class PhotoVersionDto {
  @IsIn(PHOTO_VERSIONS)
  version: PhotoVersion;
}

// words and the business's logo drawn over a photo; no words and no logo
// takes them off again
export class PhotoWordsDto {
  @IsString()
  @MaxLength(PHOTO_WORDS_MAX * 2)
  text: string;

  @IsIn(PHOTO_WORDS_PLACE_KEYS)
  place: PhotoWordsPlace;

  @IsIn(PHOTO_WORDS_STYLE_KEYS)
  style: PhotoWordsStyle;

  @IsBoolean()
  logo: boolean;
}

// the photo a weekly post uses instead of its graphic; null puts the graphic back
export class CaptionPhotoDto {
  @ValidateIf((o) => o.photoId !== null)
  @IsString()
  @MaxLength(64)
  photoId: string | null;
}
