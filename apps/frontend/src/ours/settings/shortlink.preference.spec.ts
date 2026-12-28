// @vitest-environment jsdom
// OURS (2026-12-27): the short link setting shows only where it does something.
import { createElement as h } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, expect, it, vi } from 'vitest';

const answer = vi.hoisted(() => ({ ok: true, ask: false, asked: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string, init: RequestInit) => {
    answer.asked(path, init);
    return { ok: answer.ok, json: async () => ({ ask: answer.ask }) };
  },
}));
vi.mock('@gitroom/frontend/components/settings/shortlink-preference.component', () => ({ default: () => 'Shortlink Preference' }));

import OursShortlinkPreference from './shortlink.preference';

const show = () => render(h(SWRConfig, { value: { provider: () => new Map() } }, h(OursShortlinkPreference)));
afterEach(() => {
  cleanup();
  answer.asked.mockClear();
});

it('shows the setting when the server has a link shortener', async () => {
  Object.assign(answer, { ok: true, ask: true });
  show();
  expect(await screen.findByText('Shortlink Preference')).toBeTruthy();
  expect(answer.asked).toHaveBeenCalledWith('/posts/should-shortlink', expect.objectContaining({ method: 'POST' }));
});

it.each([[true, false], [false, true]])('leaves it out otherwise (ok %s, ask %s)', async (ok, ask) => {
  Object.assign(answer, { ok, ask });
  const { container } = show();
  await waitFor(() => expect(answer.asked).toHaveBeenCalled());
  await new Promise((done) => setTimeout(done, 20));
  expect(container.textContent).toBe('');
});
