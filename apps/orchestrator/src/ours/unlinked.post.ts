import type { PostResponse } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

// OURS (2026-12-16): existing workflows forward only postId and releaseURL
// from each comment to updatePost. An empty result or exception fails the
// live parent. This per-comment marker stays inside the activity round trip
// and must never be saved as a platform ID.
export const skippedCommentId = (id: string) => `skipped-comment:${id}`;

export const skippedComment = ({ id }: { id: string }): PostResponse => ({
  id,
  postId: skippedCommentId(id),
  releaseURL: '',
  status: 'skipped',
});
