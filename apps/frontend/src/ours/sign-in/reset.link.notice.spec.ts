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

async function submit(answer: unknown) {
  act(() => view.render(createElement(ForgotReturn, { token: 'fixture-token' })));
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  for (const name of ['password', 'repeatPassword']) {
    const input = document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    await act(async () => {
      set.call(input, password);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  mock.fetch.mockResolvedValue({ json: async () => answer });
  await act(async () => { document.querySelector('form')!.requestSubmit(); });
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  expect(mock.fetch.mock.calls[0][0]).toBe('/auth/forgot-return');
  expect(JSON.parse(mock.fetch.mock.calls[0][1].body)).toEqual({
    token: 'fixture-token', password, repeatPassword: password,
  });
}

it('keeps the form and says nothing changed when the link is refused', async () => {
  await submit({ reset: false });
  expect(document.body.textContent).not.toContain(success);
  const alert = document.querySelector('[role="alert"]')!;
  expect(alert.textContent).toContain('This link has expired or has already been used, so your password has not changed.');
  expect(alert.querySelector('a')!.getAttribute('href')).toBe('/auth/forgot');
  expect(document.querySelector('input[name="password"]')).toBeTruthy();
  expect(document.querySelector('button')!.dataset.loading).toBe('false');
});

it('shows the success message only when the API reset the password', async () => {
  await submit({ reset: true });
  expect(document.body.textContent).toContain(success);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(document.querySelector('input[name="password"]')).toBeNull();
});
