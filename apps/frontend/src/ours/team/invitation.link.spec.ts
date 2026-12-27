// OURS (2026-12-23): invitation links through the actual Next proxy, without a
// backend, with our team invitations off (the default) and on.
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { proxy } from '@gitroom/frontend/proxy';
import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';

vi.mock('@gitroom/helpers/utils/internal.fetch', () => ({ internalFetch: vi.fn() }));

const origin = 'https://app.example.invalid';
const visit = async (path: string, signedIn: boolean) => {
  const response = await proxy(new NextRequest(origin + path, signedIn ? { headers: { cookie: 'auth=fixture' } } : {}));
  return { to: response.headers.get('location'), cookies: response.cookies };
};

beforeEach(() => {
  vi.stubEnv('FRONTEND_URL', origin);
  vi.stubEnv('IS_GENERAL', 'true');
  vi.mocked(internalFetch).mockReset().mockResolvedValue({ json: async () => ({ id: 'team' }) } as any);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it.each(['', 'true'])('reads one of upstream’s links as any other link, with OURS_TEAM_INVITES=%j', async (setting) => {
  vi.stubEnv('OURS_TEAM_INVITES', setting);
  const member = await visit('/?org=invitation', true);
  expect(member.to).toBe(origin + '/launches');
  expect(member.cookies.get('showorg')).toBeUndefined();
  const visitor = await visit('/auth?org=invitation', false);
  expect(visitor.to).toBeNull();
  expect(visitor.cookies.get('org')).toBeUndefined();
  expect(internalFetch).not.toHaveBeenCalled();
});

it('opens our invitation page signed in or not, and only that address', async () => {
  for (const signedIn of [true, false]) {
    const { to, cookies } = await visit('/join-team', signedIn);
    expect(to).toBeNull();
    expect(cookies.get('auth')).toBeUndefined();
  }
  expect((await visit('/join-team/settings', false)).to).toMatch(/\/auth/);
});
