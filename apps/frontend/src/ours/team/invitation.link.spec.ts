// OURS (2026-12-23): an invitation link through the actual Next proxy, without
// a backend, with team invitations off (the default) and on.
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

it('opens the app like any other link while invitations are off', async () => {
  vi.stubEnv('OURS_TEAM_INVITES', '');
  const member = await visit('/?org=invitation', true);
  expect(member.to).toBe(origin + '/launches');
  expect(member.cookies.get('showorg')).toBeUndefined();
  const visitor = await visit('/auth?org=invitation', false);
  expect(visitor.to).toBeNull();
  expect(visitor.cookies.get('org')).toBeUndefined();
  expect(internalFetch).not.toHaveBeenCalled();
});

it('joins as upstream does once they are on', async () => {
  vi.stubEnv('OURS_TEAM_INVITES', 'true');
  const member = await visit('/?org=invitation', true);
  expect(member.to).toBe(origin + '/?added=true');
  expect(member.cookies.get('showorg')?.value).toBe('team');
  const visitor = await visit('/auth?org=invitation', false);
  expect(visitor.cookies.get('org')?.value).toBe('invitation');
});

it('keeps someone signed in when joining could not be answered', async () => {
  vi.stubEnv('OURS_TEAM_INVITES', 'true');
  // the empty 503 of a request the database couldn't check, then no answer at all
  vi.mocked(internalFetch)
    .mockResolvedValueOnce(new Response(null, { status: 503 }) as any)
    .mockRejectedValueOnce(new Error('fetch failed'));
  for (let i = 0; i < 2; i++) {
    const member = await visit('/?org=invitation', true);
    expect(member.to).toBe(origin + '/');
    expect(member.cookies.get('auth')).toBeUndefined();
    expect(member.cookies.get('showorg')).toBeUndefined();
  }
  expect((await visit('/', true)).to).toBe(origin + '/launches');
});
