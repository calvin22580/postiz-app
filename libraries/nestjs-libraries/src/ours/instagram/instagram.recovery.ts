// OURS (2026-12-16): Meta's IG Container returns only id, status and
// status_code. PUBLISHED confirms publication, but id identifies the container.
// https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container
export const publishedWithoutMediaId = () => ({
  status: 'completed' as const,
  postId: '',
  releaseURL: '',
});
