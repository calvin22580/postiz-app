// OURS: request bodies for the blog post endpoints (B1). The service checks
// the words themselves (blogShapeProblem); these only cap the sizes.
// Rewrites and reject reasons use the caption DTOs (RewriteCaptionDto,
// RejectReasonDto): the same note and the same reasons.
import { IsBoolean, IsDateString, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { NEWS_MAX } from '@gitroom/nestjs-libraries/ours/blog/blog.post.service';

// The owner's answer to "Anything new to tell customers?" (optional).
export class WriteBlogPostDto {
  @IsOptional()
  @IsString()
  @MaxLength(NEWS_MAX)
  news?: string;
}

// A page from before approvals carried what the owner saw sends no version: it
// approves and saves nothing until it is reloaded (as for weekly posts).
const RELOAD_TO_CHECK = 'Reload this page and check your blog post first.';

// The post's version, as GET /ours/blog-posts gave it to the screen.
export class ApproveBlogPostDto {
  @IsString({ message: RELOAD_TO_CHECK })
  @MinLength(1, { message: RELOAD_TO_CHECK })
  @MaxLength(64, { message: RELOAD_TO_CHECK })
  version: string;
}

// Where an approved post goes (B2): one of the owner's connected websites.
export class SendBlogPostDto extends ApproveBlogPostDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  integrationId: string;

  // saved on the website as a draft, straight away, instead of published
  @IsOptional()
  @IsBoolean()
  draft?: boolean;

  // when it is published (not used for a draft)
  @IsOptional()
  @IsDateString()
  date?: string;
}

export class EditBlogPostDto extends ApproveBlogPostDto {
  @IsString()
  @MaxLength(200)
  title: string;

  @IsString()
  @MaxLength(400)
  description: string;

  @IsString()
  @MaxLength(30000)
  body: string;
}
