// OURS (2026-12-24): QA R29-002, a signed-out settings link opened an empty
// /auth?provider=GITHUB page. Addresses and codes below are made up.
import { describe, expect, it } from 'vitest';
import { invitationNext, oauthSignInShown, signedOutSettingsLogin } from './settings.login';
import { CONNECTION_LOST, SERVER_UNAVAILABLE, unusableAnswer } from './connection.lost';

const at = (path: string) => new URL(path, 'https://app.example.test');
const hosted = { IS_GENERAL: 'true' };
const go = (path: string, env: Record<string, string | undefined> = hosted, org?: string | false | null) =>
  signedOutSettingsLogin(at(path), env, org)?.toString() ?? null;
const login = 'https://app.example.test/auth/login?returnUrl=%2Fsettings';

describe('a signed-out settings link', () => {
  it('opens the sign-in form, then Settings, while neither GitHub nor generic OAuth sign-in is offered', () => {
    expect(go('/settings')).toBe(login);
    expect(go('/settings?tab=team')).toBe(login);
    // even with a code: no such sign-in could have sent it
    expect(go('/settings?code=made-up&state=login')).toBe(login);
  });

  it('opens the sign-in form for an address that merely mentions Google', () => {
    expect(go('/settings?utm_source=google')).toBe(login);
    expect(go('/settings?utm_source=google&code=made-up')).toBe(login);
  });

  // second review: upstream sends any address with "settings" in it to the
  // empty GitHub return, not only Settings itself
  it('opens the sign-in form, without a return, for any other address that mentions settings', () => {
    const plain = 'https://app.example.test/auth/login';
    expect(go('/settingsx')).toBe(plain);
    expect(go('/settings/notifications')).toBe(plain);
    expect(go('/launches?utm_campaign=settings')).toBe(plain);
    expect(go('/launches?utm_campaign=settings', hosted, 'made-up-org')).toBe(plain + '?org=made-up-org');
    expect(go('/launches?utm_campaign=settings&code=made-up', {})).toBeNull();
  });

  it('keeps an invitation the proxy kept', () => {
    expect(go('/settings', hosted, 'made-up-org')).toBe(login + '&org=made-up-org');
    expect(go('/settings', hosted, false)).toBe(login);
  });

  it('opens the sign-in form when a sign-in is offered but the address is no OAuth return', () => {
    expect(go('/settings', {})).toBe(login);
    expect(go('/settings', { IS_GENERAL: 'true', POSTIZ_GENERIC_OAUTH: 'true' })).toBe(login);
  });

  it("leaves an offered sign-in's return to upstream", () => {
    // GitHub: upstream's frontend shows it whenever IS_GENERAL is unset
    expect(go('/settings?code=made-up&state=login', {})).toBeNull();
    expect(go('/settings?code=made-up', { IS_GENERAL: 'true', POSTIZ_GENERIC_OAUTH: 'true' })).toBeNull();
  });

  it('leaves every other address to upstream, Google sign-in returns included', () => {
    expect(go('/launches')).toBeNull();
    expect(go('/integrations/social/settings')).toBeNull();
    expect(go('/launches?utm_source=google&utm_campaign=settings')).toBeNull();
    // GoogleProvider's default redirect_uri is FRONTEND_URL/integrations/social/youtube
    expect(go('/integrations/social/youtube?code=made-up&state=made-up')).toBeNull();
    expect(go('/integrations/social/youtube?code=made-up', { IS_GENERAL: 'true', POSTIZ_GENERIC_OAUTH: 'true' })).toBeNull();
  });

  it('decides which sign-in is offered as upstream\'s layouts and login.tsx do', () => {
    expect(oauthSignInShown({})).toBe(true);
    expect(oauthSignInShown({ IS_GENERAL: 'true' })).toBe(false);
    expect(oauthSignInShown({ IS_GENERAL: 'true', POSTIZ_GENERIC_OAUTH: 'true' })).toBe(true);
    // upstream reads the variable as set or unset, so "false" shows generic sign-in there too
    expect(oauthSignInShown({ IS_GENERAL: 'true', POSTIZ_GENERIC_OAUTH: 'false' })).toBe(true);
    expect(oauthSignInShown({ IS_GENERAL: 'true', POSTIZ_GENERIC_OAUTH: '' })).toBe(false);
  });
});

// second review: only the API's own two answers go to upstream's handling
describe('which answers the sign-in and sign-up forms handle', () => {
  it('leaves a 200 and a 400 to the form, and says so for anything else', () => {
    expect(unusableAnswer({ status: 200 })).toBeNull();
    expect(unusableAnswer({ status: 400 })).toBeNull();
    expect(unusableAnswer({ status: 201 })).toBe(SERVER_UNAVAILABLE);
    expect(unusableAnswer({ status: 503 })).toBe(SERVER_UNAVAILABLE);
    expect(unusableAnswer({ status: 429 })).toBe(SERVER_UNAVAILABLE);
    expect(unusableAnswer(null)).toBe(CONNECTION_LOST);
  });
});

describe('after the invitation step keeps ?org= in a cookie', () => {
  const at = (path: string) => new URL(path, 'https://app.example.test');

  it('goes on to sign-in with the Settings return, without org', () => {
    expect(invitationNext(at('/auth/login?returnUrl=%2Fsettings&org=abc'))).toBe('/auth/login?returnUrl=%2Fsettings');
  });

  it('keeps upstream\'s / everywhere else', () => {
    expect(invitationNext(at('/auth?org=abc'))).toBe('/');
    expect(invitationNext(at('/auth/login?org=abc'))).toBe('/');
    expect(invitationNext(at('/auth/login?returnUrl=https%3A%2F%2Fevil.test&org=abc'))).toBe('/');
    expect(invitationNext(at('/auth/register?returnUrl=%2Fsettings&org=abc'))).toBe('/');
  });
});
