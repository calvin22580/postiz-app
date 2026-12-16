import { BadBody } from '@gitroom/nestjs-libraries/integrations/social.abstract';

// OURS (2026-12-16): Meta's IG Container returns only id, status and
// status_code. PUBLISHED confirms publication, but id identifies the container.
// https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container
export const publishedWithoutMediaId = () => ({
  status: 'completed' as const,
  postId: '',
  releaseURL: '',
});

// On a publish mutation these errors can mean the container is already
// live. Return control to the caller even on 429 or generic retry messages.
export class UnconfirmedPublish extends BadBody {}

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
