// OURS: the consent screen names the place upstream really sends the owner
// back to, whatever the link says.
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@gitroom/frontend/components/new-layout/logo', () => ({ Logo: () => null }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => fetch }));

import { returnAddress, returnPlace, withIssuer } from '@gitroom/frontend/ours/connector/consent.page';

describe('consent screen return address', () => {
  it('uses the checked address of an app that registered itself', () => {
    expect(returnPlace(returnAddress('pcd_abc', 'https://claude.ai/api/mcp/auth_callback', null))).toEqual({
      host: 'claude.ai',
      loopback: false,
    });
  });

  it('uses the address saved on any other app, not the one in the link', () => {
    const back = returnPlace(
      returnAddress('pca_abc', 'https://claude.ai/api/mcp/auth_callback', 'https://evil.example/callback')
    );
    expect(back.host).toBe('evil.example');
  });

  it('says when it goes back to an app on this computer', () => {
    expect(returnPlace(returnAddress('pcd_abc', 'http://127.0.0.1:33418/callback', null))).toEqual({
      host: 'an app on this computer',
      loopback: true,
    });
  });

  it('names nothing when there is no address', () => {
    expect(returnPlace(returnAddress('pca_abc', 'https://claude.ai/x', null)).host).toBe('');
  });
});

describe('consent screen answer', () => {
  it('adds our issuer to the answer, allowed or denied (RFC 9207)', () => {
    const allowed = new URL(
      withIssuer('https://chatgpt.com/connector_platform_oauth_redirect?code=abc&state=s1', 'https://app.kanosena.com')
    );
    expect(allowed.searchParams.get('iss')).toBe('https://app.kanosena.com');
    expect(allowed.searchParams.get('code')).toBe('abc');
    expect(allowed.searchParams.get('state')).toBe('s1');
    const denied = new URL(withIssuer('https://claude.ai/api/mcp/auth_callback?error=access_denied', 'https://app.kanosena.com'));
    expect(denied.searchParams.get('iss')).toBe('https://app.kanosena.com');
  });

  it('keeps an app on this computer and other address types working', () => {
    expect(new URL(withIssuer('http://127.0.0.1:7777/oauth/callback?code=x', 'https://app.kanosena.com')).searchParams.get('iss')).toBe(
      'https://app.kanosena.com'
    );
    expect(withIssuer('cursor://anysphere.cursor-mcp/oauth/callback?code=x', 'https://app.kanosena.com')).toContain(
      'iss=https%3A%2F%2Fapp.kanosena.com'
    );
    expect(withIssuer('https://claude.ai/cb?code=x')).toBe('https://claude.ai/cb?code=x');
  });
});
