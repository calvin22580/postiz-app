// OURS: the app's built files (/_next/static/...) have a content hash in
// their name and are sent as immutable, so the Worker keeps a copy in
// Cloudflare's cache at the edge. Repeat requests from any visitor are then
// answered there, not by the single 1-vCPU container. Only a plain GET of a
// plain path under /_next/static/ (no query, no range, no encoded slashes or
// dot segments) is looked up, and only a 200 that is public, immutable,
// sets no cookie and varies at most by encoding is stored.
const STATIC_PREFIX = '/_next/static/';

export function isCacheableAsset(request: Request): boolean {
  if (request.method !== 'GET' || request.headers.has('Range') || request.url.includes('?')) return false;
  const url = new URL(request.url);
  if (!url.pathname.startsWith(STATIC_PREFIX)) return false;
  // Another server may decode these into a different path.
  if (/%(2f|5c|00)/i.test(url.pathname)) return false;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  return !path.includes('\\') && !path.split('/').some((part) => part === '.' || part === '..');
}

// Public, immutable and safe to share: never private, no-store or no-cache,
// and varying at most by encoding (the edge cache splits nothing else).
export function isShareableAsset(response: Response): boolean {
  if (response.status !== 200 || response.headers.has('Set-Cookie')) return false;
  const directives = (response.headers.get('Cache-Control') || '')
    .split(',')
    .map((part) => part.trim().split('=')[0].trim().toLowerCase());
  if (!directives.includes('public') || !directives.includes('immutable')) return false;
  if (directives.some((d) => d === 'private' || d === 'no-store' || d === 'no-cache')) return false;
  const vary = (response.headers.get('Vary') || '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
  return vary.every((v) => v === 'accept-encoding');
}

export async function cachedAsset(
  request: Request,
  fetchFromApp: () => Promise<Response>,
  waitUntil: (promise: Promise<unknown>) => void,
  cache: Cache = caches.default
): Promise<Response> {
  if (!isCacheableAsset(request)) return fetchFromApp();
  // Keyed on the address alone, with no visitor headers: the files are the
  // same for everyone.
  const url = new URL(request.url);
  const key = new Request(url.origin + url.pathname, { method: 'GET' });
  // The cache is a speed-up only: if it fails, the app answers.
  const hit = await cache.match(key).catch((error) => {
    console.error('Edge cache lookup failed', error);
    return undefined;
  });
  if (hit) return hit;
  const response = await fetchFromApp();
  if (isShareableAsset(response)) {
    waitUntil(
      cache.put(key, response.clone()).catch((error) => console.error('Edge cache store failed', error))
    );
  }
  return response;
}
