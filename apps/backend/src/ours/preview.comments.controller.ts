// OURS (2026-12-27): the comments on a post's preview page as its own team
// sees them, under /ours/preview-comments. Anyone else reads
// /public/posts/:id/comments, which leaves out what visitors wrote. The
// organisation always comes from the signed-in session.
import { Controller, Delete, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { PreviewCommentsService } from '@gitroom/nestjs-libraries/ours/preview/preview.comments.service';

@ApiTags('Preview comments')
@Controller('/ours/preview-comments')
export class PreviewCommentsController {
  constructor(private _comments: PreviewCommentsService) {}

  @Get('/:postId')
  list(@GetOrgFromRequest() org: Organization, @Param('postId') postId: string) {
    return this._comments.list(org.id, postId);
  }

  @Delete('/:id')
  delete(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._comments.delete(org.id, id);
  }
}
