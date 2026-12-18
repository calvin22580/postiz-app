// OURS (2026-12-16): consume only results already recorded by 211ef03d.
// Never return this value from a provider queue. Older main workers save
// every successful comment result as a real platform publication.
export const skippedCommentId = (id: string) => `skipped-comment:${id}`;
