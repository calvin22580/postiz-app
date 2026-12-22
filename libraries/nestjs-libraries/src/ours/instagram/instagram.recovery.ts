import { BadBody } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { LostAnswer } from '@gitroom/nestjs-libraries/ours/publishing/send.errors';

// OURS (2026-12-16): Meta's IG Container returns only id, status and
// status_code. PUBLISHED confirms publication, but id identifies the container.
// https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container
// OURS (2026-12-19): postWorkflowV113 skips the comments of a post without an
// ID and tells the owner through the note, as upstream does for Reddit.
export const publishedWithoutMediaIdNote =
  'Instagram published this post but did not tell us its ID, so it has no link here and any comments were not posted.';

export const publishedWithoutMediaId = () => ({
  status: 'completed' as const,
  postId: '',
  releaseURL: '',
  note: publishedWithoutMediaIdNote,
});

// On a publish mutation these errors can mean the container is already
// live. Return control to the caller even on 429 or generic retry messages.
export class UnconfirmedPublish extends BadBody {}

// So does an answer that never arrived (ours/publishing/send.rules.ts).
export const unconfirmedPublish = (err: unknown) =>
  err instanceof UnconfirmedPublish || err instanceof LostAnswer;

// What igContainerStatus throws for a container that failed or expired. Any
// other error means that the container couldn't be read.
export const containerVerdict = (err: unknown) =>
  err instanceof BadBody && !!(err.details as { json?: string }[])?.[0]?.json?.includes('status_code');

export function checkInstagramPublishError(url: string, body: string) {
  if (!url.split('?')[0].endsWith('/media_publish')) return;
  // Match the provider's existing error classification, including a code
  // embedded in Graph's error text. It only triggers a read of this container.
  const code = body.match(/\b(2207032|2207051)\b/)?.[1];
  if (!code) return;
  throw new UnconfirmedPublish(
    'instagram',
    body,
    '{}',
    code === '2207032'
      ? 'Failed to create media, please try again'
      : 'Instagram blocked your request'
  );
}
