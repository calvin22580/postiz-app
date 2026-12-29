// @vitest-environment jsdom
// OURS (2026-12-28): the Plugs tab never tells an owner to add a channel that
// has no plugs here, or that Add Channel doesn't offer.
import { createElement as h } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

const answers = vi.hoisted(() => ({}) as Record<string, any>);
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string) => ({ ok: path in answers, status: 200, json: async () => answers[path] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@gitroom/frontend/components/plugs/plug', () => ({ Plug: () => null }));

import { Plugs } from '@gitroom/frontend/components/plugs/plugs';

const channel = (identifier: string, name: string) => ({ identifier, name, plugs: [{}] });
const linkedin = channel('linkedin-page', 'LinkedIn Page');
const threads = channel('threads', 'Threads');
const bluesky = channel('bluesky', 'Bluesky');

// X is connected, and its plugs are switched off, so it isn't in the plug list
const open = (plugs: any[], social?: any[]) => {
  answers['/integrations/plug/list'] = { plugs };
  answers['/integrations/list'] = { integrations: [{ id: 'x1', identifier: 'x', name: 'Our X' }] };
  if (social) answers['/integrations/available'] = { social };
  // fresh cache for each test
  render(h(SWRConfig, { value: { provider: () => new Map(), shouldRetryOnError: false } }, h(Plugs)));
};

afterEach(() => {
  cleanup();
  for (const path of Object.keys(answers)) delete answers[path];
});

describe('the Plugs tab without a channel that has plugs', () => {
  it('names the channels with plugs that can be added, and not X', async () => {
    open([linkedin, threads, bluesky], [{ identifier: 'x' }, linkedin, threads, bluesky]);
    await waitFor(() => expect(document.body.textContent).toContain('add LinkedIn Page, Threads or Bluesky.'));
    expect(document.body.textContent).toContain('None of your channels can use plugs.');
    expect(document.body.textContent).not.toMatch(/\bX\b/);
    expect(screen.getByRole('button', { name: /Go to the calendar/ })).toBeTruthy();
  });

  it('leaves out a channel that Add Channel does not offer', async () => {
    open([linkedin, bluesky], [{ identifier: 'x' }, bluesky]);
    await waitFor(() => expect(document.body.textContent).toContain('add Bluesky.'));
    expect(document.body.textContent).not.toContain('LinkedIn');
  });

  it.each([
    ['none can be added', [{ identifier: 'x' }]],
    ['the channels did not load', undefined],
  ])('asks for nothing when %s', async (_, social) => {
    open([linkedin], social);
    await screen.findByText(/None of your channels can use plugs/);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.body.textContent).not.toContain('To use one');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
