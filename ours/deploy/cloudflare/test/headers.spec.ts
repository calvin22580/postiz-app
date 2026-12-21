import { describe, expect, it } from 'vitest';
import { withSecurityHeaders } from '../src/headers';

describe('Worker security headers', () => {
  it('adds HSTS, nosniff and a referrer policy, and drops X-Powered-By', async () => {
    const res = withSecurityHeaders(
      new Response('<p>hi</p>', {
        status: 200,
        headers: { 'content-type': 'text/html', 'x-powered-by': 'Next.js', 'set-cookie': 'mode=light; Path=/' },
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('strict-transport-security')).toBe('max-age=31536000');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.has('x-powered-by')).toBe(false);
    expect(res.headers.get('set-cookie')).toBe('mode=light; Path=/');
    expect(res.headers.get('content-type')).toBe('text/html');
    expect(await res.text()).toBe('<p>hi</p>');
  });

  it('keeps a value the app already set', () => {
    const res = withSecurityHeaders(
      new Response(null, { status: 302, headers: { location: '/auth/login', 'referrer-policy': 'no-referrer' } })
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/auth/login');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('adds headers to a redirect built with Response.redirect', () => {
    const res = withSecurityHeaders(Response.redirect('https://app.example.test/x', 308));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://app.example.test/x');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('leaves a WebSocket upgrade or other informational answer untouched', () => {
    for (const answer of [{ status: 101 }, { status: 103 }, { status: 200, webSocket: {} }]) {
      const res = { ...answer, headers: new Headers() } as unknown as Response;
      expect(withSecurityHeaders(res)).toBe(res);
    }
  });

  it('handles empty answers and keeps every cookie', async () => {
    for (const status of [204, 304]) {
      const res = withSecurityHeaders(new Response(null, { status }));
      expect(res.status).toBe(status);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    }
    const headers = new Headers();
    headers.append('set-cookie', 'auth=a; Path=/');
    headers.append('set-cookie', 'mode=dark; Path=/');
    const res = withSecurityHeaders(new Response('ok', { headers }));
    expect(res.headers.getSetCookie()).toEqual(['auth=a; Path=/', 'mode=dark; Path=/']);
  });
});
