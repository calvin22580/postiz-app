// @vitest-environment jsdom
// OURS (2026-12-14): exercise both forms' shared hook and the post-login reader.
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OFFERS } from '@gitroom/nestjs-libraries/ours/plans/autumn/offers';
import { keepTrialReturn, takeLoginReturn, takeTrialReturn, useAuthReturnLink } from './auth.return';
import { planPath } from './checkout.return';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const target = window.location.origin + '/oauth/authorize-connector?' +
  'redirect_uri=http%3A%2F%2F127.0.0.1%2F&state=a%2Bb%3D&resource=a&resource=b&code_challenge=fixture';
const login = (value: string) => '/auth/login?returnUrl=' + encodeURIComponent(value);

function visit(url: string) {
  window.history.replaceState(null, '', url);
  const path = window.location.pathname === '/auth/login' ? '/auth' : '/auth/login';
  const { result, unmount } = renderHook(() => useAuthReturnLink(path));
  unmount();
  return result.current;
}

beforeEach(() => {
  // Node can expose Web Storage globals independently of jsdom.
  for (const name of ['localStorage', 'sessionStorage']) {
    const values = new Map<string, string>();
    vi.stubGlobal(name, {
      setItem: (key: string, value: string) => values.set(key, value),
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => values.delete(key),
    });
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

it('keeps the exact request through trial, refresh and login, then consumes it once', () => {
  const trial = visit(login(target));
  expect(trial).toMatch(/^\/auth\?resume=[a-f0-9-]{36}$/);
  expect(localStorage.getItem('returnUrl')).toBeNull();
  const signIn = visit(trial + '&utm_source=ad');
  expect(window.location.search).toBe(trial.slice('/auth'.length));
  expect(visit(trial)).toBe(signIn);
  expect(visit(signIn)).toBe(trial);
  expect(takeLoginReturn()).toBe(target);
  expect(takeLoginReturn()).toBeNull();
  expect(visit(signIn)).toBe('/auth');
});

it('resolves the fixed assistants path on the browser origin', () => {
  visit(login('/connect-claude'));
  expect(takeLoginReturn()).toBe(window.location.origin + '/connect-claude');
});

// OURS (2026-12-15): the browser inherits the fragment on the proxy's 307.
const draft = '#draft=' + '0123456789abcdef'.repeat(2);

it('keeps the draft in this tab across login, trial and reload, then consumes it once', () => {
  const trial = visit(login('/connect-claude') + draft);
  expect(trial).toMatch(/^\/auth\?resume=[a-f0-9-]{36}$/);
  expect(window.location.hash).toBe('');
  expect(window.location.search).toBe(trial.slice('/auth'.length));
  expect(localStorage.getItem('returnUrl')).toBeNull();
  const signIn = visit(trial);
  expect(visit(signIn)).toBe(trial);
  expect(takeLoginReturn()).toBe(window.location.origin + '/connect-claude' + draft);
  expect(takeLoginReturn()).toBeNull();
});

it.each([
  '#draft=', '#draft=private', draft.toUpperCase(), draft.slice(0, -1), draft + '0',
  draft + '&open=true', draft + '#other', draft.replace('0', '%30'),
])('returns to the missing draft notice without retaining malformed input (%#)', hash => {
  visit(login('/connect-claude') + hash);
  expect(window.location.hash).toBe('');
  expect(takeLoginReturn()).toBe(window.location.origin + '/connect-claude#draft=');
});

it('does not attach an inherited fragment to consent or an unrelated login', () => {
  visit(login(target) + draft);
  expect(takeLoginReturn()).toBe(target);
  visit('/auth/login' + draft);
  expect(takeLoginReturn()).toBeNull();
});

it('takes a new sign-up on to the plan page after signing in', () => {
  visit(login('/plan'));
  expect(takeLoginReturn()).toBe(window.location.origin + '/plan');
});

// OURS (2026-12-27): a plan card on our website, all the way to that plan
it('takes a new sign-up on to the plan they pressed, and only to one we sell', () => {
  for (const { id } of OFFERS) {
    visit(login(planPath(id)));
    expect(takeLoginReturn()).toBe(window.location.origin + '/plan?choose=' + id);
  }
  for (const other of ['/plan?choose=gold', '/plan?choose=', '/plan?choose=team_month&checkout=success']) {
    visit(login(other));
    expect(takeLoginReturn(), other).toBeNull();
  }
});

// OURS (2026-12-24): QA R30-001, the settings link in our emails
it('takes an owner signing in from a settings link on to Settings', () => {
  visit(login('/settings'));
  expect(takeLoginReturn()).toBe(window.location.origin + '/settings');
});

it('keeps the assistants return fixed even for an absolute link with extra parameters', () => {
  const assistants = window.location.origin + '/connect-claude';
  visit(login(assistants + '?org=other&returnUrl=elsewhere' + draft + '&text=private'));
  expect(sessionStorage.getItem('kanosena.authReturn')).not.toContain('private');
  expect(takeLoginReturn()).toBe(assistants + '#draft=');
});

it('drops the fragment even when session storage is blocked', () => {
  vi.stubGlobal('sessionStorage', undefined);
  expect(visit(login('/connect-claude') + draft)).toBe('/auth');
  expect(window.location.href).toBe(window.location.origin + '/auth/login');
  expect(takeLoginReturn()).toBeNull();
});

it.each([
  // OURS (2026-12-18): never extend the fixed paths to arbitrary plan URLs.
  '/plan?org=other', '/plan#extra', '/plan/other', '/plan?checkout=success&org=other', '/plan?checkout=cancelled#extra',
  '/plan?checkout=success&checkout=cancelled', '/plan?checkout=unknown',
  '', 'not a URL', '//other.invalid', '/relative', 'javascript:alert(1)',
  'https://other.invalid', 'blob:' + target, window.location.origin + '//other.invalid',
  window.location.origin.replace('://', '://user@'),
])('discards invalid input and both stale returns (%#)', (input) => {
  visit(login(target));
  localStorage.setItem('returnUrl', target);
  expect(visit(login(input))).toBe('/auth');
  expect(window.location.search).toBe('');
  expect(takeLoginReturn()).toBeNull();
  expect(localStorage.getItem('returnUrl')).toBeNull();
});

it.each([
  '/auth', '/auth/login', '/auth/trial?returnUrl=' + encodeURIComponent(target),
  '/auth/login?resume=stale', login(target) + '&returnUrl=other',
])('starts clean on unrelated or ambiguous entries (%#)', (entry) => {
  const old = visit(login(target));
  expect(visit(entry)).not.toContain('?');
  expect(visit(old)).toBe('/auth/login');
});

it('expires abandoned references without renewing on refresh', () => {
  vi.useFakeTimers();
  const trial = visit(login(target));
  vi.advanceTimersByTime(20 * 60_000);
  const signIn = visit(trial);
  vi.advanceTimersByTime(11 * 60_000);
  expect(visit(signIn)).toBe('/auth');
  expect(takeLoginReturn()).toBeNull();
});

it('keeps the forms usable without storage', () => {
  vi.stubGlobal('sessionStorage', undefined);
  vi.stubGlobal('localStorage', undefined);
  expect(visit(login(target))).toBe('/auth');
  expect(takeLoginReturn()).toBeNull();
});

// OURS (2026-12-27): the account is signed in on the trial page itself.
it('takes a new account back to an unfinished return first, else to its plan, once and in this tab only', () => {
  visit(visit(login(target)));
  keepTrialReturn('/plan?choose=team_year');
  expect(takeTrialReturn()).toBe(target);
  expect(takeTrialReturn()).toBeNull();

  visit('/auth/trial?plan=team_year');
  keepTrialReturn('/plan?choose=team_year');
  expect(localStorage.getItem('returnUrl')).toBeNull();
  expect(takeTrialReturn()).toBe(window.location.origin + '/plan?choose=team_year');
});
