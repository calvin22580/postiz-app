import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { bodyMode, brand, keepMode, MODE_COOKIE } from './brand';

const visit = (cookie?: string, extra: Record<string, string> = {}) =>
  new NextRequest('https://app.example.co.uk/launches', {
    headers: { ...(cookie ? { cookie: `${MODE_COOKIE}=${cookie}` } : {}), ...extra },
  });

const modeCookie = (request: NextRequest) =>
  keepMode(request, NextResponse.next()).cookies.get(MODE_COOKIE);

describe('light or dark mode', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('starts in light mode', () => {
    expect(brand.mode).toBe('light');
    expect(bodyMode()).toBe('light');
    expect(bodyMode('purple')).toBe('light');
  });

  it("follows the owner's choice from the sun/moon switch", () => {
    expect(bodyMode('dark')).toBe('dark');
    expect(bodyMode('light')).toBe('light');
  });

  it('writes our default into the cookie on a first visit', () => {
    const cookie = modeCookie(visit());
    expect(cookie?.value).toBe('light');
    expect(cookie?.path).toBe('/');
    // upstream's switch reads and rewrites it in the browser
    expect(cookie?.httpOnly).toBeFalsy();
    expect(cookie?.maxAge).toBe(60 * 60 * 24 * 365);
  });

  it("keeps the owner's dark choice instead of resetting it", () => {
    expect(modeCookie(visit('dark'))?.value).toBe('dark');
    expect(modeCookie(visit('nonsense'))?.value).toBe('light');
  });

  it('leaves the cookie alone on in-app fetches, so flipping the switch mid-fetch sticks', () => {
    expect(modeCookie(visit('light', { rsc: '1' }))).toBeUndefined();
    expect(modeCookie(visit('light', { 'next-router-prefetch': '1' }))).toBeUndefined();
  });

  it('can be switched back to dark by default with an environment variable', async () => {
    vi.stubEnv('NEXT_PUBLIC_BRAND_MODE', 'dark');
    vi.resetModules();
    const fresh = await import('./brand');
    expect(fresh.brand.mode).toBe('dark');
    expect(fresh.bodyMode()).toBe('dark');
  });
});
