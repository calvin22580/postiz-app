// OURS (2026-12-27): what the business's own team does with the comments on a
// post's preview page. Writing and resolving them stays with PostsService.
import { Injectable, NotFoundException } from '@nestjs/common';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { PreviewCommentsRepository } from './preview.comments.repository';

@Injectable()
export class PreviewCommentsService {
  constructor(private _posts: PostsService, private _repository: PreviewCommentsRepository) {}

  async list(orgId: string, previewId: string) {
    return { comments: await this._posts.getComments(previewId, orgId) };
  }

  async delete(orgId: string, id: string) {
    if (!(await this._repository.delete(orgId, id))) throw new NotFoundException('Comment not found');
    return { deleted: true };
  }
}
