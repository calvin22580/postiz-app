// OURS (2026-12-14): use the actual Next proxy, without a backend.
import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { proxy } from '@gitroom/frontend/proxy';

vi.mock('@gitroom/helpers/utils/internal.fetch', () => ({ internalFetch: vi.fn() }));

const origin = 'https://app.example.invalid';

it('sends only the fixed assistants destination to sign-in', async () => {
  const response = await proxy(new NextRequest(
    origin + '/connect-claude?returnUrl=https://other.invalid/&provider=google&org=unexpected'
  ));
  expect(response.status).toBe(307);
  const login = new URL(response.headers.get('location')!);
  expect(login.origin + login.pathname).toBe(origin + '/auth/login');
  expect(Array.from(login.searchParams)).toEqual([['returnUrl', '/connect-claude']]);
});

it('leaves signed-in visits and the signed-out consent route alone, and gives neighbours no return', async () => {
  const signedIn = await proxy(new NextRequest(origin + '/connect-claude', {
    headers: { cookie: 'auth=fixture' },
  }));
  expect(signedIn.headers.get('location')).toBeNull();
  const other = await proxy(new NextRequest(origin + '/connect-claude/other'));
  expect(other.headers.get('location')).toBe(origin + '/auth/login');
  const consent = await proxy(new NextRequest(origin + '/oauth/authorize-connector'));
  expect(consent.headers.get('location')).toBeNull();
});
