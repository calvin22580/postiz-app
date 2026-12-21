import { describe, expect, it, vi } from 'vitest';
import { cachedAsset, isCacheableAsset, isShareableAsset } from '../src/static.cache';

// A stand-in for caches.default: a map keyed on the address.
const memoryCache = () => {
  const store = new Map<string, Response>();
  return {
    store,
    match: vi.fn(async (req: Request) => store.get(req.url)?.clone()),
    put: vi.fn(async (req: Request, res: Response) => { store.set(req.url, res); }),
  } as unknown as Cache & { store: Map<string, Response>; match: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn> };
};
const asset = (headers: Record<string, string> = {}, status = 200) =>
  new Response('chunk', { status, headers: { 'Cache-Control': 'public, max-age=31536000, immutable', ...headers } });
const run = async (url: string, cache: Cache, response: () => Response, init?: RequestInit) => {
  const pending: Promise<unknown>[] = [];
  const app = vi.fn(async () => response());
  const res = await cachedAsset(new Request(url, init), app, (p) => pending.push(p), cache);
  await Promise.all(pending);
  return { res, app };
};
const base = 'https://app.example.test/_next/static/chunks/';

describe('edge cache for built files', () => {
  it('serves a hashed build file from the cache after the first request, keyed without visitor headers', async () => {
    const cache = memoryCache();
    const url = base + 'abc123.js';
    const first = await run(url, cache, () => asset(), { headers: { cookie: 'auth=x', authorization: 'Bearer y' } });
    expect(first.app).toHaveBeenCalledTimes(1);
    expect(await first.res.text()).toBe('chunk');
    const [key] = cache.put.mock.calls[0] as [Request];
    expect([key.method, key.url, [...key.headers.keys()]]).toEqual(['GET', url, []]);
    expect(cache.match.mock.calls[0][0]).toBe(key);
    const second = await run(url, cache, () => asset(), { headers: { cookie: 'auth=x' } });
    expect(second.app).not.toHaveBeenCalled();
    expect(await second.res.text()).toBe('chunk');
  });

  it('looks up only plain GETs of plain paths under the built files', () => {
    const yes = (url: string, init?: RequestInit) => isCacheableAsset(new Request(url, init));
    expect(yes(base + 'a.js')).toBe(true);
    expect(yes('https://app.example.test/_next/static/media/font%5Bx%5D.woff2')).toBe(true);
    for (const url of [
      'https://app.example.test/auth/login',
      'https://app.example.test/api/_next/static/x.js',
      base + 'x.js?v=1',
      base + 'x.js?',
      base + '..%2f..%2fapi/users/self',
      base + '%2e%2e%2f%2e%2e%2fuploads/a.png',
      base + '..%5capi',
      base + 'a%00.js',
      base + '%E0%A4%A.js',
    ]) expect(yes(url), url).toBe(false);
    expect(yes(base + 'x.js', { method: 'POST' })).toBe(false);
    expect(yes(base + 'x.js', { method: 'HEAD' })).toBe(false);
    expect(yes(base + 'x.js', { headers: { range: 'bytes=0-10' } })).toBe(false);
  });

  it('stores only public, immutable answers that set no cookie and vary at most by encoding', () => {
    expect(isShareableAsset(asset())).toBe(true);
    expect(isShareableAsset(asset({ 'Cache-Control': 'PUBLIC, MAX-AGE=31536000, IMMUTABLE' }))).toBe(true);
    expect(isShareableAsset(asset({ Vary: 'Accept-Encoding' }))).toBe(true);
    for (const headers of [
      { 'Cache-Control': 'public, max-age=600, x-immutable' },
      { 'Cache-Control': 'max-age=31536000, immutable' },
      { 'Cache-Control': 'private, max-age=31536000, immutable' },
      { 'Cache-Control': 'no-store, immutable' },
      { 'Cache-Control': 'no-cache, immutable' },
      { 'Set-Cookie': 'mode=dark' },
      { Vary: '*' },
      { Vary: 'Accept-Encoding, Cookie' },
    ]) expect(isShareableAsset(asset(headers)), JSON.stringify(headers)).toBe(false);
    for (const status of [206, 301, 404, 503]) expect(isShareableAsset(asset({}, status))).toBe(false);
    expect(isShareableAsset(new Response(null, { status: 304, headers: { 'Cache-Control': 'public, immutable' } }))).toBe(false);
  });

  it('never stores pages or refused answers, and falls back to the app if the cache fails', async () => {
    const cache = memoryCache();
    await run(base + 'a.js', cache, () => asset({}, 404));
    await run(base + 'b.js', cache, () => asset({ 'Set-Cookie': 'mode=dark' }));
    await run('https://app.example.test/auth/login', cache, () => asset());
    expect(cache.put).not.toHaveBeenCalled();

    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = memoryCache();
    broken.match.mockRejectedValue(new Error('down'));
    broken.put.mockRejectedValue(new Error('down'));
    const { res, app } = await run(base + 'c.js', broken, () => asset());
    expect(app).toHaveBeenCalledOnce();
    expect(await res.text()).toBe('chunk');
    expect(errors).toHaveBeenCalledTimes(2);
    errors.mockRestore();
  });
});
