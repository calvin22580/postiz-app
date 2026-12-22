// OURS: request bodies for the photo touch-up endpoints.
import { Equals, IsBoolean, IsIn, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import {
  MAX_PHOTO_BYTES,
  PHOTO_BACKGROUNDS,
  PHOTO_EDIT_KEYS,
  REMOVE_NOTE_MAX,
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

  // "remove": what to take out
  @ValidateIf((o) => o.kind === 'remove')
  @IsString()
  @MaxLength(REMOVE_NOTE_MAX * 2)
  note?: string;

  // "background": white or the brand colour
  @IsOptional()
  @IsIn(PHOTO_BACKGROUNDS)
  background?: string;
}

export class PhotoVersionDto {
  @IsIn(['edited', 'original'])
  version: 'edited' | 'original';
}

// the photo a weekly post uses instead of its graphic; null puts the graphic back
export class CaptionPhotoDto {
  @ValidateIf((o) => o.photoId !== null)
  @IsString()
  @MaxLength(64)
  photoId: string | null;
}
