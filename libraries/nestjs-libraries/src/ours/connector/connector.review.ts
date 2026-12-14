// OURS (2026-12-14): post IDs also identify public previews. Only send a
// one-way reference in review links. It grants no access or authority.
import { createHash } from 'node:crypto';

export const reviewHandle = (postId: string) =>
  createHash('sha256').update('assistant-draft:' + postId).digest('hex').slice(0, 32);
