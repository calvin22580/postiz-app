// OURS: blog post endpoints (B1, B2), under /ours/blog-posts. The organisation
// always comes from the signed-in session. Everything answers 404 unless
// OURS_BLOG_POSTS=true, except the overview, which says it is off.
import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { BlogPostService } from '@gitroom/nestjs-libraries/ours/blog/blog.post.service';
import {
  RejectReasonDto,
  RewriteCaptionDto,
} from '@gitroom/nestjs-libraries/ours/captions/dtos/caption.dto';
import {
  ApproveBlogPostDto,
  EditBlogPostDto,
  SendBlogPostDto,
  WriteBlogPostDto,
} from '@gitroom/nestjs-libraries/ours/blog/dtos/blog.post.dto';

@ApiTags('Blog posts')
@Controller('/ours/blog-posts')
export class BlogPostsController {
  constructor(private _blogPostService: BlogPostService) {}

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization) {
    return this._blogPostService.overview(org.id);
  }

  @Post('/write')
  write(@GetOrgFromRequest() org: Organization, @Body() body: WriteBlogPostDto) {
    return this._blogPostService.startWriting(org.id, body.news);
  }

  // Approving here publishes nothing: the owner copies the post into their website.
  @Post('/:id/approve')
  approve(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: ApproveBlogPostDto
  ) {
    return this._blogPostService.approve(org.id, id, body.version);
  }

  // B2: approves the post, if it is still waiting, and puts it in the calendar
  // for the owner's connected website. It creates a post, so it counts towards
  // the plan's monthly posts.
  @Post('/:id/send')
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  send(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: SendBlogPostDto
  ) {
    return this._blogPostService.send(org.id, id, body);
  }

  @Put('/:id/words')
  editWords(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: EditBlogPostDto
  ) {
    return this._blogPostService.editWords(org.id, id, body, body.version);
  }

  @Post('/:id/reject')
  reject(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._blogPostService.reject(org.id, id);
  }

  @Put('/:id/reject-reason')
  rejectReason(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: RejectReasonDto
  ) {
    return this._blogPostService.setRejectReason(org.id, id, body.reason);
  }

  @Post('/:id/restore')
  restore(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._blogPostService.restore(org.id, id);
  }

  @Post('/:id/rewrite')
  rewrite(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: RewriteCaptionDto
  ) {
    return this._blogPostService.rewrite(org.id, id, body.note);
  }

  // back to the version before the AI rewrites
  @Post('/:id/keep-previous')
  keepPrevious(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._blogPostService.keepPrevious(org.id, id);
  }
}
