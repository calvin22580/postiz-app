// @vitest-environment jsdom
// OURS (2026-12-18): follow the real proxy through login and its one-use return.
import { renderHook } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';
import { proxy } from '@gitroom/frontend/proxy';
import { useReturnUrl } from '@gitroom/frontend/app/(app)/auth/return.url.component';
import { useAuthReturnLink } from './auth.return';

vi.mock('@gitroom/helpers/utils/internal.fetch', () => ({ internalFetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const origin = 'https://app.example.invalid';
afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

it.each(['success', 'cancelled'])('returns to the exact %s plan after sign-in', async outcome => {
  vi.stubGlobal('sessionStorage', window.sessionStorage);
  vi.stubGlobal('localStorage', window.localStorage);
  const plan = '/plan?checkout=' + outcome;
  for (const extra of ['', '&org=other&provider=google&returnUrl=https://other.invalid&resume=old']) {
    const response = await proxy(new NextRequest(origin + plan + extra));
    expect(response.status).toBe(307);
    const login = new URL(response.headers.get('location')!);
    expect(login.href).toBe(origin + '/auth/login?returnUrl=' + encodeURIComponent(plan));
    expect((await proxy(new NextRequest(login))).headers.get('location')).toBeNull();

    window.history.replaceState(null, '', login.pathname + login.search + '#ignored');
    const form = renderHook(() => useAuthReturnLink('/auth'));
    const reader = renderHook(useReturnUrl);
    expect(reader.result.current.getAndClear()).toBe(window.location.origin + plan);
    expect(reader.result.current.getAndClear()).toBeNull();
    reader.unmount();
    form.unmount();
  }
  const signedIn = await proxy(new NextRequest(origin + plan, { headers: { cookie: 'auth=fixture' } }));
  expect(signedIn.headers.get('location')).toBeNull();
});

it.each(['/plan', '/plan?billing=updated', '/plan?checkout=unknown', '/plan/other?checkout=success'])(
  'preserves ordinary signed-out routing for %s', async path => {
    const response = await proxy(new NextRequest(origin + path));
    expect(response.headers.get('location')).toBe(origin + '/auth' + new URL(origin + path).search);
  }
);

// OURS (2026-12-27): a plan card on our website, pressed by someone signed in
it.each([['/auth/trial?from=home&plan=pro_year', '/plan?choose=pro_year'], ['/auth/trial?plan=gold', '/?plan=gold'], ['/auth/trial', '/']])(
  'takes someone signed in from %s to %s', async (from, to) => {
    const signedIn = await proxy(new NextRequest(origin + from, { headers: { cookie: 'auth=fixture' } }));
    expect(signedIn.headers.get('location')).toBe(origin + to);
    expect((await proxy(new NextRequest(origin + from))).headers.get('location')).toBeNull();
  }
);

// OURS (2026-12-27): the plan they chose is in the address, so a reload after signing out keeps it
it.each([['?choose=team_year', '/auth/login?returnUrl=' + encodeURIComponent('/plan?choose=team_year')], ['?choose=gold', '/auth?choose=gold'], ['?choose=team_year&choose=pro_year', '/auth?choose=team_year&choose=pro_year']])(
  'sends someone signed out from /plan%s to %s', async (search, to) => {
    const response = await proxy(new NextRequest(origin + '/plan' + search));
    expect(response.headers.get('location')).toBe(origin + to);
  }
);

it('does not choose between ambiguous outcomes or relay a supplied return', async () => {
  const response = await proxy(new NextRequest(
    origin + '/plan?checkout=success&checkout=cancelled&returnUrl=https://other.invalid'
  ));
  expect(response.headers.get('location')).toBe(origin + '/auth/login');
});
