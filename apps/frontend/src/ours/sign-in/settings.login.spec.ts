// OURS (2026-12-24): QA R29-002, a signed-out settings link opened an empty
// /auth?provider=GITHUB page. Addresses and codes below are made up.
import { describe, expect, it } from 'vitest';
import { settingsLoginProvider, signedOutSettingsLogin } from './settings.login';

const at = (path: string) => new URL(path, 'https://app.example.test');
const go = (path: string, env: Record<string, string | undefined> = {}) =>
  signedOutSettingsLogin(at(path), env)?.toString() ?? null;

describe('a signed-out settings link', () => {
  it('opens the sign-in form while neither GitHub nor generic OAuth sign-in is configured', () => {
    expect(go('/settings')).toBe('https://app.example.test/auth/login');
    expect(go('/settings?tab=team')).toBe('https://app.example.test/auth/login');
    // even with a code: no such sign-in could have sent it
    expect(go('/settings?code=made-up&state=login')).toBe('https://app.example.test/auth/login');
  });

  it('opens the sign-in form when a sign-in is configured but the address is no OAuth return', () => {
    expect(go('/settings', { GITHUB_CLIENT_ID: 'made-up' })).toBe('https://app.example.test/auth/login');
    expect(go('/settings', { POSTIZ_GENERIC_OAUTH: 'true' })).toBe('https://app.example.test/auth/login');
  });

  it("leaves a configured sign-in's return to upstream", () => {
    expect(go('/settings?code=made-up&state=login', { GITHUB_CLIENT_ID: 'made-up' })).toBeNull();
    expect(go('/settings?code=made-up', { POSTIZ_GENERIC_OAUTH: 'true' })).toBeNull();
  });

  it('leaves every other address to upstream', () => {
    expect(go('/launches')).toBeNull();
    expect(go('/integrations/social/youtube?code=made-up&google=1')).toBeNull();
  });

  it('names the provider upstream would, generic first', () => {
    expect(settingsLoginProvider({})).toBeNull();
    expect(settingsLoginProvider({ GITHUB_CLIENT_ID: 'made-up' })).toBe('GITHUB');
    expect(settingsLoginProvider({ GITHUB_CLIENT_ID: 'made-up', POSTIZ_GENERIC_OAUTH: 'true' })).toBe('GENERIC');
    expect(settingsLoginProvider({ GITHUB_CLIENT_ID: '' })).toBeNull();
  });
});
