import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Period, PERIODS, POSTS_MAX, Sort, SORTS } from '@gitroom/nestjs-libraries/ours/post-results/post.results.config';

export class PostResultsDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn(PERIODS)
  days?: Period;

  @IsOptional()
  @IsIn(SORTS)
  sort?: Sort;

  // one channel's posts only
  @IsOptional()
  @IsString()
  @MaxLength(100)
  channel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(POSTS_MAX)
  limit?: number;

  // posts to skip, for the next part of the list
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}
