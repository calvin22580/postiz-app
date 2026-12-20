import { describe, expect, it, vi } from 'vitest';
import { cachedAsset, isCacheableAsset } from '../src/static.cache';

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

describe('edge cache for built files', () => {
  it('serves a hashed build file from the cache after the first request', async () => {
    const cache = memoryCache();
    const url = 'https://app.example.test/_next/static/chunks/abc123.js';
    const first = await run(url, cache, () => asset());
    expect(first.app).toHaveBeenCalledTimes(1);
    expect(await first.res.text()).toBe('chunk');
    const second = await run(url, cache, () => asset(), { headers: { cookie: 'auth=x' } });
    expect(second.app).not.toHaveBeenCalled();
    expect(await second.res.text()).toBe('chunk');
  });

  it('never caches pages, API calls, queries, other methods, errors, cookies or non-immutable files', async () => {
    expect(isCacheableAsset(new Request('https://app.example.test/auth/login'))).toBe(false);
    expect(isCacheableAsset(new Request('https://app.example.test/api/_next/static/x.js'))).toBe(false);
    expect(isCacheableAsset(new Request('https://app.example.test/_next/static/x.js?v=1'))).toBe(false);
    expect(isCacheableAsset(new Request('https://app.example.test/_next/static/x.js', { method: 'POST' }))).toBe(false);
    const cache = memoryCache();
    const base = 'https://app.example.test/_next/static/chunks/';
    await run(base + 'a.js', cache, () => asset({}, 404));
    await run(base + 'b.js', cache, () => asset({ 'Set-Cookie': 'mode=dark' }));
    await run(base + 'c.js', cache, () => new Response('x', { headers: { 'Cache-Control': 'no-store' } }));
    await run('https://app.example.test/auth/login', cache, () => asset());
    expect(cache.put).not.toHaveBeenCalled();
  });
});
