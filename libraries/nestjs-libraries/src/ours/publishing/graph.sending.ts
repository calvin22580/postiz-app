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

// Meta's own "unknown" and "temporarily unavailable", also with a 400.
export function graphUnsure(body: string) {
  try {
    return [1, 2].includes(JSON.parse(body).error.code);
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
  unsure: graphUnsure,
  // Facebook answers a retired background with a 500, so the post is not
  // sent again without it: that 500 can also follow a post that went out.
  hint: ({ body }) => typeof body === 'string' && body.includes('text_format_preset_id')
    ? ' If it isn’t, remove the coloured background before you try again.' : '',
};

export const instagramSending: SendRules = {
  publishes: (url, { method }) => method === 'POST' && /\/(media_publish|comments)$/.test(path(url)),
  // These two can follow a post that went out: instagram.recovery.ts asks first.
  // 2207027: the media isn't ready yet.
  busy: (body) => (graphBusy(body) || /\b2207027\b/.test(body)) && !/\b(2207032|2207051)\b/.test(body),
  unsure: graphUnsure,
};

export const threadsSending: SendRules = {
  publishes: (url, { method }) => method === 'POST' && path(url).endsWith('/threads_publish'),
  busy: graphBusy,
  unsure: graphUnsure,
};
