// @vitest-environment jsdom
// OURS (2026-12-23): after connecting an account, the page to post to can be
// chosen with the keyboard, and says whether it is chosen.
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@gitroom/frontend/components/launches/helpers/use.custom.provider.function', () => ({
  useCustomProviderFunction: () => ({ get: vi.fn() }),
}));

import { FacebookContinue } from '@gitroom/frontend/components/new-launch/providers/continue-provider/facebook/facebook.continue';

const pages = ['Ely Bakery', 'Ely Bakery Cafe'].map((name, id) => ({
  id: `${id}`, name, username: '', picture: { data: { url: '/page.jpg' } },
}));
const save = vi.fn(async () => undefined);
const show = (props: { allowMultiple?: boolean; maxNew?: number }) =>
  render(h(FacebookContinue, { onSave: save, existingId: [], connectedIds: [], initialData: pages, ...props }));

afterEach(cleanup);

it('chooses one page with Enter or Space, as a button that is pressed or not', () => {
  show({});
  const [first, second] = pages.map((page) => screen.getByRole('button', { name: new RegExp(`${page.name}$`) }));
  fireEvent.keyDown(first, { key: 'Enter' });
  expect(first.getAttribute('aria-pressed')).toBe('true');
  fireEvent.keyDown(second, { key: ' ' });
  expect([first, second].map((page) => page.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
});

it('ticks several pages where the plan has room, and skips the rest', () => {
  show({ allowMultiple: true, maxNew: 1 });
  const [first, second] = pages.map((page) => screen.getByRole('checkbox', { name: new RegExp(`${page.name}$`) }));
  fireEvent.keyDown(first, { key: ' ' });
  expect(first.getAttribute('aria-checked')).toBe('true');
  expect(second.getAttribute('aria-disabled')).toBe('true');
  expect(second.tabIndex).toBe(-1);
});
