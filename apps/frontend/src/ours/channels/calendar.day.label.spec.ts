// @vitest-environment jsdom
// OURS (2026-12-21): a Day view slot hands its cards only the channels posting
// in that slot, yet a card still labels its channel over the whole channel
// list, so the second of two "Fog Blue" channels stays "Fog Blue (2)" and no
// card borrows a label another channel already shows (review of QA R09-001,
// R09-004).
import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.hoisted(() => ({ integrations: [] as any[] }));

vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }),
  useDecisionModal: () => ({ open: async () => true }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn() }));
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));
// the whole channel list, as /integrations/list returns it
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async () => ({ status: 200, json: async () => ({ integrations: list.integrations }) }),
}));

import { CalendarItem } from '@gitroom/frontend/components/launches/calendar';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

const channel = (id: string, name: string) => ({ id, name, identifier: 'sandbox', display: 'sandbox', picture: '', time: [] });
const fogA = channel('a', 'Fog Blue');
const fogB = channel('b', 'Fog Blue');
const literal = channel('c', 'Fog Blue (2)');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('a Day view card', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    list.integrations = [fogA, fogB, literal];
  });

  it("labels its channel over all channels, not only the slot's", async () => {
    const post = {
      id: 'p1', group: 'p1', content: '<p>Collect from unit 2</p>', publishDate: '2026-12-22T10:30:00.000Z',
      state: 'QUEUE', tags: [], creationMethod: 'UNKNOWN', intervalInDays: null, releaseURL: null, releaseId: null,
      integration: { id: 'b', name: 'Sandbox · Display', providerIdentifier: 'sandbox', picture: '' },
    } as any;
    // the slot only has the second Fog Blue
    render(h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
      date: newDayjs('2026-12-22 10:30:00'), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
      deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), integrations: [fogB], state: 'QUEUE',
      display: 'day', showTime: false, post,
    } as any) }));
    const named = await screen.findByRole('button', { name: /^Delete Post: Fog Blue \((?!2\))/ });
    // not the bare name, and not the label the channel literally called "Fog Blue (2)" shows
    expect(named.getAttribute('aria-label')).not.toMatch(/^Delete Post: Fog Blue, /);
    expect(named.getAttribute('aria-label')).not.toMatch(/^Delete Post: Fog Blue \(2\), /);
  });
});
