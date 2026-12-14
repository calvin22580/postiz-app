// @vitest-environment jsdom
// OURS (2026-12-14): exercise both forms' shared hook and the post-login reader.
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { takeLoginReturn, useAuthReturnLink } from './auth.return';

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

it.each([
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
