// @vitest-environment jsdom
// OURS (2026-12-28): a calendar card of a post an assistant saved says where to
// move it, but not once it has gone out.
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
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async () => ({ status: 200, json: async () => ({ integrations: [] }) }),
}));

import { CalendarItem } from '@gitroom/frontend/components/launches/calendar';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

const show = (state: string, creationMethod = 'MCP', intervalInDays: number | null = null) => {
  const { container } = render(h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
    date: newDayjs('2026-12-24 19:00:00'), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
    deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), integrations: [], state,
    display: 'month', showTime: true,
    post: {
      id: 'p1', group: 'p1', content: '<p>Closed tomorrow</p>', publishDate: '2026-12-24T19:00:00.000Z',
      state, tags: [], creationMethod, intervalInDays, releaseURL: null, releaseId: null,
      integration: { id: 'a', name: 'Blue Kiln', providerIdentifier: 'facebook', picture: '' },
    },
  } as any) }));
  return container.querySelector('.k-card')!.getAttribute('title');
};
const hint = () => screen.queryByText('Open editor to move');

describe('the card of a post an assistant saved', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(['DRAFT', 'QUEUE', 'ERROR'])('says where to move it while it is %s', (state) => {
    expect(show(state)).toContain('Open the editor to change the date or time');
    expect(hint()).toBeTruthy();
  });

  it('says nothing about moving it once it has gone out', () => {
    expect(show('PUBLISHED')).toBe('Assistant posts have no public Kanosena preview.');
    expect(hint()).toBeNull();
  });

  it('still does for a repeating one, which goes out again', () => {
    show('PUBLISHED', 'MCP', 7);
    expect(hint()).toBeTruthy();
  });

  it("never does on an owner's own post", () => {
    expect(show('QUEUE', 'WEB')).toBeNull();
    expect(hint()).toBeNull();
  });
});
