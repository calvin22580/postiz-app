// OURS (2026-12-27): what the free "three posts" routes accept.
import { Equals, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { THREE_POSTS_TOKEN } from '@gitroom/helpers/ours/three.posts';

export class ThreePostsStartDto {
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  website: string;

  // "This is my business's website, or I have permission to use it."
  @Equals(true)
  mine: boolean;

  // the robot check's answer, at most 2,048 characters
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  check?: string;
}

export class ThreePostsTokenDto {
  @IsString()
  @Matches(THREE_POSTS_TOKEN)
  token: string;
}
