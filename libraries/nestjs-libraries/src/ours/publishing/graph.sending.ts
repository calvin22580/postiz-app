// OURS (2026-12-22): which Meta Graph requests publish (send.rules.ts), and
// which answers mean Meta didn't take the request for now.
// https://developers.facebook.com/docs/graph-api/guides/error-handling
// https://developers.facebook.com/docs/graph-api/overview/rate-limiting
import type { SendRules } from './send.rules';

// App, user, Page and business use case limits.
const LIMITS = [4, 17, 32, 613, 80001, 80002];

export function graphBusy(body: string) {
  try {
    const { code, error_subcode } = JSON.parse(body).error;
    // 368 with 1390008: posting too fast, "wait and retry the operation"
    return LIMITS.includes(code) || (code === 368 && error_subcode === 1390008);
  } catch {
    return false;
  }
}

const path = (url: string) => url.split('?')[0];

export const facebookSending: SendRules = {
  publishes: (url, { method }) => method === 'POST' && (
    /\/(feed|videos|comments|photo_stories)$/.test(path(url)) ||
    (path(url).endsWith('/video_stories') && url.includes('upload_phase=finish'))
  ),
  busy: graphBusy,
  // Facebook answers a retired background with a 500, so the post is not
  // sent again without it: that 500 can also follow a post that went out.
  hint: ({ body }) => typeof body === 'string' && body.includes('text_format_preset_id')
    ? ' If it isn’t, remove the coloured background before you try again.' : '',
};

export const instagramSending: SendRules = {
  publishes: (url, { method }) => method === 'POST' && /\/(media_publish|comments)$/.test(path(url)),
  // These two can follow a post that went out: instagram.recovery.ts asks first.
  busy: (body) => graphBusy(body) && !/\b(2207032|2207051)\b/.test(body),
};
