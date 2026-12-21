// @vitest-environment jsdom
// OURS (2026-12-21): the post editor's channel versions, its preview, its save
// warnings and the Calendar's cards name the second of two channels called the
// same "Fog Blue (2)", as the channel picker does (QA R09-001), on the real
// components.
import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }),
  useDecisionModal: () => ({ open: async () => true }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn() }));
// modules the Calendar pulls in that don't load outside the browser build
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));
// the channel list isn't loaded here, so the labels come from the channels
// the editor or the Calendar was given
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async () => ({ status: 200, json: async () => [] }),
}));

import { SelectCurrent } from '@gitroom/frontend/components/new-launch/select.current';
import { GeneralPreviewComponent } from '@gitroom/frontend/components/launches/general.preview.component';
import { IntegrationContext } from '@gitroom/frontend/components/launches/helpers/use.integration';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { CalendarItem } from '@gitroom/frontend/components/launches/calendar';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { withCurrentNames } from '@gitroom/frontend/ours/editor/channel.checks';
import { channelLabel, withChannelLabel } from './channel.label';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

// two Sandbox channels renamed Fog Blue; "b" is the second by id
const fogA = { id: 'a', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox', picture: '', time: [] };
const fogB = { id: 'b', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox', picture: '', time: [] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the post editor (R09-001)', () => {
  beforeEach(() => {
    // the version strip watches its own width
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    useLaunchStore.setState({
      integrations: [fogA, fogB] as any,
      // only the second is chosen
      selectedIntegrations: [{ integration: fogB }] as any,
      current: 'b',
      locked: false,
      internal: [],
      global: [{ id: 'v1', content: '<p>Collect from unit 2</p>', media: [] }] as any,
    });
  });

  it("names the second channel's version tab Fog Blue (2), in its name and its tooltip", () => {
    render(h(SelectCurrent));
    const tab = screen.getByRole('button', { name: 'Fog Blue (2)' });
    expect(tab.getAttribute('aria-pressed')).toBe('true');
    expect(tab.querySelector('[data-tooltip-content]')?.getAttribute('data-tooltip-content')).toBe('Fog Blue (2)');
    expect(screen.queryByRole('button', { name: 'Fog Blue' })).toBeNull();
  });

  it('names the preview after Fog Blue (2)', () => {
    render(h(IntegrationContext.Provider, {
      value: { integration: fogB as any, allIntegrations: [], date: newDayjs(), value: [{ content: '<p>Collect from unit 2</p>' }] },
      children: h(GeneralPreviewComponent, {}),
    }));
    expect(screen.getByText('Fog Blue (2)')).toBeTruthy();
  });

  it("names the save warnings' channel as the picker does", () => {
    const label = (channel: { id: string; name: string }) => channelLabel([fogA, fogB], channel);
    const checks = withCurrentNames(
      [{ id: 'b', identifier: 'sandbox', name: 'Sandbox · Display', tooLong: true }],
      [{ integration: fogB }],
      label
    );
    expect(`${checks[0].name} (${checks[0].identifier})`).toBe('Fog Blue (2) (sandbox)');
    expect(checks[0].tooLong).toBe(true);
  });
});

describe('Calendar cards (R09-001)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });

  // the post keeps the name the channel had when it was connected
  const post = {
    id: 'p1', group: 'p1', content: '<p>Collect from unit 2</p>', publishDate: '2026-12-22T10:30:00.000Z',
    state: 'QUEUE', tags: [], creationMethod: 'UNKNOWN', intervalInDays: null, releaseURL: null, releaseId: null,
    integration: { id: 'b', name: 'Sandbox · Display', providerIdentifier: 'sandbox', picture: '' },
  } as any;

  it.each(['week', 'list'])('names the %s card and its actions after Fog Blue (2)', (display) => {
    render(h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
      date: newDayjs('2026-12-22 10:30:00'), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
      deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), integrations: [fogA, fogB], state: 'QUEUE',
      display, showTime: false, post,
    } as any) }));
    expect(screen.getByRole('img', { name: 'Fog Blue (2)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Delete Post: Fog Blue \(2\), Collect from unit 2/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Duplicate Post: Fog Blue \(2\), / })).toBeTruthy();
  });
});

describe('withChannelLabel', () => {
  it('swaps only the name for the label', () => {
    expect(withChannelLabel([fogA, fogB], fogB)).toEqual({ ...fogB, name: 'Fog Blue (2)' });
    expect(withChannelLabel([fogA, fogB], fogA)).toEqual(fogA);
    expect(withChannelLabel([fogA, fogB], undefined)).toBeUndefined();
  });
});
