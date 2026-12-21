// OURS: paths of the app that are not for visitors. Upstream's API serves its
// Swagger reference at /docs (with /docs-json and /docs-yaml), which names
// Postiz, so the Worker answers "not found" for them before they reach the
// app. Express matches routes case-insensitively and nginx decodes the path,
// so the check does the same.
const HIDDEN = ['/api/docs'];

export function isHiddenPath(request: Request): boolean {
  let path = new URL(request.url).pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // a malformed path is refused by nginx
  }
  path = path.toLowerCase().replace(/\/{2,}/g, '/');
  return HIDDEN.some((prefix) => path.startsWith(prefix));
}

export function notFound(): Response {
  return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}
