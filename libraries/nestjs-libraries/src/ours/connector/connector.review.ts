// OURS (2026-12-15): keep IDs out of links. Only send a
// one-way reference in review links. It grants no access or authority.
import { createHash } from 'node:crypto';
import { connectorOn, frontendUrl, reviewUrl } from './connector.config';

export const reviewHandle = (postId: string) =>
  createHash('sha256').update('assistant-draft:' + postId).digest('hex').slice(0, 32);

export const assistantReviewLink = (id: string, draft: boolean, env = process.env) =>
  draft && connectorOn(env)
    ? reviewUrl(env) + '#draft=' + reviewHandle(id)
    : frontendUrl(env) + '/launches';
