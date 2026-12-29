// OURS (2026-12-27): what the free "three posts" routes accept.
import { Equals, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { THREE_POSTS_ABOUT_MAX, THREE_POSTS_TOKEN } from '@gitroom/helpers/ours/three.posts';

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

// Sent with the photos as a form, so everything is text.
export class ThreePostsPhotosDto {
  // what the business does: "Plumber in Leeds"
  @IsString()
  @MinLength(3)
  @MaxLength(THREE_POSTS_ABOUT_MAX)
  about: string;

  // "I took these photos, or I have permission to use them."
  @Equals('true')
  mine: string;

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

// Which of an owner's own free posts went to their calendar, the first being 0.
export class ThreePostsSavedDto {
  @IsInt()
  @Min(0)
  @Max(2)
  post: number;
}
