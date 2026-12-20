// OURS: the app's built files (/_next/static/...) have a content hash in
// their name and are sent as immutable, so the Worker keeps a copy in
// Cloudflare's cache at the edge. Repeat requests from any visitor are then
// answered there, not by the single 1-vCPU container. Only a GET with no
// query, a 200 and an immutable cache header is stored, and never a response
// that sets a cookie.
const STATIC_PREFIX = '/_next/static/';

export function isCacheableAsset(request: Request): boolean {
  const url = new URL(request.url);
  return request.method === 'GET' && url.pathname.startsWith(STATIC_PREFIX) && !url.search;
}

export async function cachedAsset(
  request: Request,
  fetchFromApp: () => Promise<Response>,
  waitUntil: (promise: Promise<unknown>) => void,
  cache: Cache = caches.default
): Promise<Response> {
  if (!isCacheableAsset(request)) return fetchFromApp();
  // Keyed on the address alone: the files are the same for everyone.
  const key = new Request(new URL(request.url).toString(), { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;
  const response = await fetchFromApp();
  if (
    response.status === 200 &&
    /\bimmutable\b/.test(response.headers.get('Cache-Control') || '') &&
    !response.headers.has('Set-Cookie')
  ) {
    waitUntil(cache.put(key, response.clone()).catch(() => undefined));
  }
  return response;
}
