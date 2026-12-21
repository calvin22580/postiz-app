// @vitest-environment jsdom
// OURS (2026-12-21): the Sandbox post page names a renamed channel as the
// calendar does (QA round 7), with the calendar's label for a channel that
// shares its name (QA R10-002). Offline render checks only, no network requests.
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { SandboxPostView } from '@gitroom/frontend/ours/sandbox/sandbox.post.view';

const request = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));

const json = (body: unknown) => ({ ok: true, json: async () => body });
const post = {
  content: '<p>Loom test</p>',
  state: 'QUEUE',
  publishDate: '2026-12-28T08:30:00Z',
  integration: { id: 'int-1', name: 'Sandbox · Lark A', providerIdentifier: 'sandbox' },
};

const show = (channels: unknown[]) => {
  request.mockImplementation(async (path: string) =>
    path === '/integrations/list' ? json({ integrations: channels }) : json({ posts: [post] })
  );
  render(
    createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } },
      createElement(SandboxPostView, { id: 'p1' }))
  );
};

afterEach(() => {
  cleanup();
  request.mockReset();
});

describe('SandboxPostView', () => {
  it('names the channel by its current name', async () => {
    show([
      { id: 'int-2', name: 'Sandbox · Lark A' },
      { id: 'int-1', name: 'Blue Loom' },
    ]);
    expect(await screen.findByText('Channel: Blue Loom')).toBeTruthy();
  });

  // QA R10-002: the second of two Sandbox channels called Fog Blue is
  // "Fog Blue (2)" on the calendar, and once a channel is literally named
  // "Fog Blue (2)", "Fog Blue (3)"
  it('names the second of two channels of the same name by its calendar label', async () => {
    show([
      { id: 'int-0', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' },
      { id: 'int-1', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' },
    ]);
    expect(await screen.findByText('Channel: Fog Blue (2)')).toBeTruthy();
  });

  it('skips a label another channel already has as its name', async () => {
    show([
      { id: 'int-0', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' },
      { id: 'int-1', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox' },
      { id: 'int-2', name: 'Fog Blue (2)', identifier: 'sandbox', display: 'sandbox' },
    ]);
    expect(await screen.findByText('Channel: Fog Blue (3)')).toBeTruthy();
  });

  it('keeps the recorded name when the channel is no longer listed', async () => {
    show([]);
    expect(await screen.findByText('Channel: Sandbox · Lark A')).toBeTruthy();
  });
});
