// Exercise the real post-login handler and the same-origin return URL check.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Params } from '@gitroom/helpers/utils/custom.fetch.func';
import LayoutContext from '@gitroom/frontend/components/layout/layout.context';

let afterRequest: NonNullable<Params['afterRequest']>;
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  FetchWrapperComponent: (params: Params): null => {
    afterRequest = params.afterRequest!;
    return null;
  },
}));
vi.mock('@gitroom/react/helpers/variable.context', () => ({
  useVariables: () => ({ isGeneral: true, isSecured: true }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useDecisionModal: vi.fn() }));

async function land(headers: Record<string, string>, returnUrl?: string) {
  const location = {
    origin: 'https://app.example.invalid', protocol: 'https:',
    pathname: '/auth/login', href: 'https://app.example.invalid/auth/login', reload: vi.fn(),
  };
  const storage = new Map([['returnUrl', location.origin + '/abandoned']]);
  const tab = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => tab.get(key) ?? null,
    removeItem: (key: string) => tab.delete(key),
  });
  if (returnUrl) {
    location.href += '?resume=active';
    tab.set('kanosena.authReturn', JSON.stringify({
      id: 'active', target: returnUrl, expires: Date.now() + 60_000,
    }));
  }
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal('window', { location });
  renderToStaticMarkup(createElement(LayoutContext, { children: 'Sign in' }));
  await afterRequest('/auth/login', { method: 'POST' }, new Response(null, { headers }));
  expect(storage.has('returnUrl')).toBe(false);
  expect(tab.size).toBe(0);
  return location;
}

afterEach(() => vi.unstubAllGlobals());

describe('first sign-in after a free trial', () => {
  const first = { reload: 'true', onboarding: 'business-profile' };

  it('goes directly to the profile without opening channel setup', async () => {
    const location = await land(first);
    expect(location.href).toBe('/business-profile');
    expect(location.reload).not.toHaveBeenCalled();
  });

  it('keeps intentional same-site destinations and discards external ones', async () => {
    const target = 'https://app.example.invalid/oauth/authorize?state=test';
    expect((await land(first, target)).href).toBe(target);
    expect((await land(first, 'https://other.example.invalid/')).href).toBe('/business-profile');
  });

  it('keeps normal sign-in and upstream onboarding separate', async () => {
    expect((await land({ reload: 'true' })).reload).toHaveBeenCalledOnce();
    expect((await land({ onboarding: 'true' })).href).toBe('/launches?onboarding=true');
  });
});
