// @vitest-environment jsdom
// OURS (2026-12-22): Delete Post on any occurrence of a repeating post deletes
// the one stored post, so the whole series goes (QA R11-002). The question
// said only "Are you sure you want to delete this post?"; for a repeating post it
// now says plainly that the whole repeating post goes, every occurrence, past
// and future. It gives no advice on stopping the repeat instead: that path can
// still publish a series that has already gone out once (review of PR 215).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h, useEffect } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const dialog = vi.hoisted(() => ({ calls: [] as string[][] }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  // cancelled: nothing is deleted
  deleteDialog: async (...args: string[]) => {
    dialog.calls.push(args);
    return false;
  },
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }),
  useDecisionModal: () => ({ open: async () => true }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn() }));
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));
const requests = vi.hoisted(() => [] as string[]);
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string) => {
    requests.push(path);
    return { status: 200, json: async () => ({}) };
  },
}));

import { repeatingDeleteWarning } from './calendar.delete';
import { usePostActions } from '@gitroom/frontend/components/launches/calendar';
import { CalendarContext } from '@gitroom/frontend/components/launches/calendar.context';

afterEach(() => {
  cleanup();
  dialog.calls = [];
  requests.length = 0;
});

const english = (_key: string, fallback: string) => fallback;

describe('repeatingDeleteWarning', () => {
  it('says only that the whole repeating post goes, every occurrence, past and future', () => {
    expect(repeatingDeleteWarning(english, 7)).toBe(
      ' This is a repeating post. Deleting it deletes the whole repeating post, with every occurrence, past and future, not just this one.'
    );
  });

  it('gives no advice to stop it repeating instead', () => {
    expect(repeatingDeleteWarning(english, 7)).not.toMatch(/Do Not Repeat|stop it repeating|open it/);
  });

  it('says nothing for a post that does not repeat', () => {
    expect(repeatingDeleteWarning(english, null)).toBe('');
    expect(repeatingDeleteWarning(english, undefined)).toBe('');
    expect(repeatingDeleteWarning(english, 0)).toBe('');
  });

  it('is translated like the other Calendar messages', () => {
    expect(repeatingDeleteWarning(() => 'Traduction', 7)).toBe(' Traduction');
  });
});

describe("a calendar card's Delete Post (R11-002)", () => {
  const ask = async (post: Record<string, unknown>, integrations: unknown[] = []) => {
    const Card = () => {
      const { deletePost } = usePostActions();
      useEffect(() => { deletePost(post)(); }, []);
      return null;
    };
    await act(async () => {
      render(h(CalendarContext.Provider, {
        value: { integrations: [], allIntegrations: integrations, reloadCalendarView: vi.fn() } as any,
        children: h(Card),
      }));
    });
    expect(dialog.calls).toHaveLength(1);
    return dialog.calls[0][0];
  };

  it('warns that the whole repeating post goes, from any occurrence', async () => {
    const question = await ask({ id: 'p1', group: 'g1', intervalInDays: 1, publishDate: '2026-12-25T11:30:00Z', actualDate: '2026-12-23T11:30:00Z' });
    expect(question).toMatch(/^Are you sure you want to delete this post\? This is a repeating post\./);
    expect(question).toMatch(/every occurrence, past and future/);
    // cancelled: nothing was deleted
    expect(requests).toEqual([]);
  });

  it("keeps upstream's question for a post that doesn't repeat", async () => {
    expect(await ask({ id: 'p2', group: 'g2', intervalInDays: null })).toBe('Are you sure you want to delete this post?');
  });

  it('names the platform and the channel', async () => {
    const question = await ask({ id: 'p3', group: 'g3', integration: { id: 'c1' } }, [
      { id: 'c2', name: 'D & S Pipes', identifier: 'instagram' },
      { id: 'c1', name: 'D & S Pipes', identifier: 'facebook' },
    ]);
    expect(question).toBe('Are you sure you want to delete this post? It’s the Facebook one, for D & S Pipes.');
  });

  it('says a published post stays live', async () => {
    expect(await ask({ id: 'p4', group: 'g4', state: 'PUBLISHED' })).toMatch(/stays live where it was published\.$/);
  });

  it('says it of what a repeating post has already sent', async () => {
    const question = await ask({ id: 'p5', group: 'g5', state: 'PUBLISHED', intervalInDays: 7 });
    expect(question).toMatch(/not just this one\. Anything already published stays live\.$/);
  });

  it('never calls a Sandbox post live once its channel has gone', async () => {
    const integration = { id: 'c4', providerIdentifier: 'sandbox' };
    expect(await ask({ id: 'p7', group: 'g7', state: 'PUBLISHED', integration })).toBe('Are you sure you want to delete this post?');
  });

  it('never calls a Sandbox post live', async () => {
    const question = await ask({ id: 'p6', group: 'g6', state: 'PUBLISHED', integration: { id: 'c3' } }, [
      { id: 'c3', name: 'Sandbox', identifier: 'sandbox' },
    ]);
    expect(question).not.toContain('live');
  });
});

// The editor and its preview delete through upstream's manage modal, which
// takes the whole composer to render: check its two questions carry the
// warning, for one channel and for a post on several.
describe("the editor's Delete Post (R11-002)", () => {
  const modal = readFileSync(join(__dirname, '../../components/new-launch/manage.modal.tsx'), 'utf8');

  it('asks the one-channel question as the calendar does', () => {
    expect(modal).toContain('deletePostNote(t, { ...existingData.posts?.[0], integration: { id: existingData.integration } }, integrations)');
  });

  it('adds the warning to the choose-channels question when any of them repeats', () => {
    expect(modal).toContain('{existingPosts.some((p) => p.posts?.[0]?.intervalInDays) && <div className="mt-[10px] text-[14px]">{repeatingDeleteWarning(t, true).trim()}</div>}');
  });
});
