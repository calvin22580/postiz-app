// OURS (2026-12-22): a Facebook post takes one video, or photos. Upstream sent
// a first video, left everything after it out and reported the post as published.
import { hasExtension } from '@gitroom/helpers/utils/has.extension';
import { BadBody } from '@gitroom/nestjs-libraries/integrations/social.abstract';

const message = 'A Facebook post can have one video, or photos, but not both. Post the video on its own.';

export const checkPostMedia = (media?: { path: string }[]) =>
  media && media.length > 1 && media.some(({ path }) => hasExtension(path, 'mp4')) ? message : true;

// Posts scheduled before this check existed.
export function assertPostMedia(media?: { path: string }[]) {
  if (checkPostMedia(media) !== true) throw new BadBody('facebook', '{}', '{}', message);
}
