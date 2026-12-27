// OURS: request bodies for the many-posts endpoints.
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MediaDto } from '@gitroom/nestjs-libraries/dtos/media/media.dto';
import {
  CHECK_AT_ONCE,
  MAX_MANY_POSTS,
  MAX_POST_CHARACTERS,
  MAX_POST_PICTURES,
  PACES,
  UNDO_AT_ONCE,
} from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.config';

const MAX_CHANNELS = 100;

export class ManyPostsTimesDto {
  // the channels whose posting times count
  @IsArray()
  @ArrayMaxSize(MAX_CHANNELS)
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  channels: string[];

  @IsString()
  @MaxLength(64)
  timezone: string;

  @IsInt()
  @IsIn(PACES)
  every: number;

  // one for each post that needs a time: its day, or empty for the next free one
  @IsArray()
  @ArrayMaxSize(MAX_MANY_POSTS)
  @Matches(/^(\d{4}-\d{2}-\d{2})?$/, { each: true })
  wants: string[];

  // the times the list itself already uses
  @IsArray()
  @ArrayMaxSize(MAX_MANY_POSTS)
  @IsDateString({}, { each: true })
  taken: string[];
}

export class ManyPostsRowDto {
  @IsString()
  @MaxLength(MAX_POST_CHARACTERS)
  text: string;

  @IsArray()
  @ArrayMaxSize(MAX_POST_PICTURES)
  @ValidateNested({ each: true })
  @Type(() => MediaDto)
  image: MediaDto[];

  @IsArray()
  @ArrayMaxSize(MAX_CHANNELS)
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  channels: string[];
}

export class ManyPostsCheckDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CHECK_AT_ONCE)
  @ValidateNested({ each: true })
  @Type(() => ManyPostsRowDto)
  posts: ManyPostsRowDto[];

  // what the owner picked for a channel that asks: its board, its channel
  @IsOptional()
  @IsObject()
  choices?: Record<string, string>;
}

export class ManyPostsPictureDto {
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'This doesn’t look like a link to a picture.' })
  @MaxLength(2000)
  url: string;
}

export class ManyPostsFindDto {
  @IsString()
  @MaxLength(128)
  channel: string;

  @IsDateString()
  date: string;

  @IsString()
  @MaxLength(MAX_POST_CHARACTERS)
  text: string;
}

export class ManyPostsUndoDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(UNDO_AT_ONCE)
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  posts: string[];
}
