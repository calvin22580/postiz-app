// @vitest-environment jsdom
// OURS (2026-12-21): upstream's reset page showed "We successfully reset your
// password" before reading the API's answer, so a used, replaced or expired
// link looked like a successful reset (Codex QA round 1, R01-014).
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ForgotReturn } from '@gitroom/frontend/components/auth/forgot-return';

const mock = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, label: string) => label,
}));
vi.mock('@gitroom/react/translation/translated-label', () => ({
  TranslatedLabel: ({ label }: { label: string }) => label,
}));
vi.mock('@gitroom/react/form/button', async () => {
  const { createElement: h } = await import('react');
  return {
    Button: ({ loading, children, ...rest }: { loading?: boolean; children: ReactNode }) =>
      h('button', { ...rest, 'data-loading': String(!!loading) }, children),
  };
});
vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
      h('a', { href, ...rest }, children),
  };
});

const success = 'We successfully reset your password';
const expired = 'This link has expired or has already been used, so your password has not changed.';
const failed = 'Something went wrong, please try again.';
const reply = (body: unknown, status = 201) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const password = 'correct horse battery';
let view: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  view = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(() => {
  act(() => view.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function submit(answer: () => Promise<unknown>) {
  act(() => view.render(createElement(ForgotReturn, { token: 'fixture-token' })));
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  for (const name of ['password', 'repeatPassword']) {
    const input = document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    await act(async () => {
      set.call(input, password);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  mock.fetch.mockImplementation(answer);
  await act(async () => { document.querySelector('form')!.requestSubmit(); });
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  expect(mock.fetch.mock.calls[0][0]).toBe('/auth/forgot-return');
  expect(JSON.parse(mock.fetch.mock.calls[0][1].body)).toEqual({
    token: 'fixture-token', password, repeatPassword: password,
  });
}

function expectFormKept() {
  expect(document.body.textContent).not.toContain(success);
  expect(document.querySelector('input[name="password"]')).toBeTruthy();
  expect(document.querySelector('button')!.dataset.loading).toBe('false');
}

it('keeps the form and says nothing changed when the link is refused', async () => {
  await submit(() => reply({ reset: false }));
  expectFormKept();
  const alert = document.querySelector('[role="alert"]')!;
  expect(alert.textContent).toContain(expired);
  expect(alert.querySelector('a')!.getAttribute('href')).toBe('/auth/forgot');
});

it('shows the success message only when the API reset the password', async () => {
  await submit(() => reply({ reset: true }));
  expect(document.body.textContent).toContain(success);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(document.querySelector('input[name="password"]')).toBeNull();
});

it.each([
  ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['a reply that is not JSON', () => Promise.resolve(new Response('<html>502 Bad Gateway</html>', { status: 502 }))],
  ['a JSON server error', () => reply({ statusCode: 500, message: 'Internal server error' }, 500)],
  ['a refused password rule (400)', () => reply({ statusCode: 400, message: ['too short'] }, 400)],
  ['an error status that says reset: false', () => reply({ reset: false }, 503)],
  ['a success status without an answer', () => reply({})],
])('stops loading and asks to try again after %s, without claiming the link expired', async (_name, answer) => {
  await submit(answer);
  expectFormKept();
  const alert = document.querySelector('[role="alert"]')!;
  expect(alert.textContent).toBe(failed);
  expect(alert.querySelector('a')).toBeNull();
  expect(document.body.textContent).not.toContain(expired);
});
