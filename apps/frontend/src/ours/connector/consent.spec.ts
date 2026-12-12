// OURS (2026-12-12): the consent screen describes the access being granted
// and names the place upstream really sends the owner back to.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const status = vi.hoisted(() => ({ on: true, profileShared: false }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('client_id=pca_test&response_type=code&redirect_uri=https://wrong.invalid'),
}));
vi.mock('swr', () => ({
  default: () => ({ data: { app: { name: 'Sample & Co', redirectUrl: 'https://app.invalid/callback' } } }),
}));
vi.mock('@gitroom/frontend/ours/connector/connector.hooks', () => ({
  useConnectorStatus: () => ({ data: status }),
}));
vi.mock('@gitroom/frontend/components/new-layout/logo', () => ({ Logo: (): null => null }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => fetch }));

import { ConsentPage, returnAddress, returnPlace, withIssuer } from '@gitroom/frontend/ours/connector/consent.page';

describe('consent screen permissions', () => {
  const render = (profileShared: boolean) => {
    status.profileShared = profileShared;
    return renderToStaticMarkup(createElement(ConsentPage, { logged: true }));
  };

  it('identifies the requesting app and explains access across the current workspace', () => {
    const html = render(false);
    expect(html).toContain('Sample &amp; Co');
    expect(html).toContain('app.invalid');
    expect(html).not.toContain('wrong.invalid');
    expect(html).toMatch(/current .*workspace/i);
    expect(html).toMatch(/draft, scheduled, published and failed posts in your calendar/i);
    expect(html).toMatch(/pictures and videos from public links/i);
    expect(html).toMatch(/delete drafts saved by any connected assistant[^<]*awaiting approval/i);
    expect(html).toContain('publish or schedule');
    expect(html).toContain('change or delete scheduled or published posts');
    expect(html).toContain('approve each post');
  });

  it('mentions checked facts, sources and writing preferences only when shared', () => {
    const shared = render(true);
    expect(shared).toContain('checked business facts, their sources and any writing preferences');
    expect(shared).toContain('change your business profile');
    expect(render(false)).not.toMatch(/business facts|sources|writing preferences|business profile/i);
  });
});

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
