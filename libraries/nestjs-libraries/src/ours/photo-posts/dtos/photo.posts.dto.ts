// OURS: request bodies for the photo posts endpoints.
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ABOUT_MAX, EVERY_DAYS, MAX_BATCH_PHOTOS, NOTE_MAX } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';

const TOO_MANY = `Choose up to ${MAX_BATCH_PHOTOS} photos at a time.`;
const NO_PHOTOS = 'Choose at least one photo.';

// a photo from the media library, as its upload answered
export class PhotoPostsMediaDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  id: string;

  // sent along by the apps; the library's own address is used
  @IsOptional()
  @IsString()
  path?: string;
}

// The held post these photos are sent again for, with a few words more
export class PhotoPostsReplacesDto {
  @IsUUID('4')
  batch: string;

  @IsString()
  @MaxLength(10)
  post: string;
}

export class PhotoPostsDto {
  // made by the app before it sends anything: the same id is the same batch,
  // however often it is sent
  @IsUUID('4')
  id: string;

  @IsArray({ message: NO_PHOTOS })
  @ArrayMinSize(1, { message: NO_PHOTOS })
  @ArrayMaxSize(MAX_BATCH_PHOTOS, { message: TOO_MANY })
  @ValidateNested({ each: true })
  @Type(() => PhotoPostsMediaDto)
  media: PhotoPostsMediaDto[];

  @IsOptional()
  @IsString()
  @MaxLength(NOTE_MAX, { message: `Keep it to ${NOTE_MAX} characters.` })
  note?: string;

  @IsOptional()
  @IsString()
  @MaxLength(ABOUT_MAX, { message: `Keep it to ${ABOUT_MAX} characters.` })
  about?: string;

  @IsString()
  @MaxLength(64)
  timezone: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one channel.' })
  @ArrayMaxSize(50)
  @IsString({ each: true })
  channels?: string[];

  @IsOptional()
  @IsIn(EVERY_DAYS)
  everyDays?: number;

  @IsOptional()
  @IsBoolean()
  askPeople?: boolean;

  // every post waits for the owner's yes
  @IsOptional()
  @IsBoolean()
  askAll?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => PhotoPostsReplacesDto)
  replaces?: PhotoPostsReplacesDto;

  // an earlier batch of these photos, made with choices the owner has changed
  // since: undone once this one can be made
  @IsOptional()
  @IsUUID('4')
  instead?: string;
}
