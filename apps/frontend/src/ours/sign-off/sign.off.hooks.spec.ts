// OURS (2026-12-27): who sees Approvals in the menu, and which channels of a
// post share one card.
import { describe, expect, it, vi } from 'vitest';
import type { SignOffPost } from './sign.off.hooks';

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: vi.fn() }));
vi.mock('@gitroom/react/helpers/variable.context', () => ({ useVariables: vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: vi.fn() }));
vi.mock('@gitroom/frontend/ours/profile/business.profile.hooks', () => ({ BusinessSwitchedError: class extends Error {} }));

import { approvalsFor, inCards } from './sign.off.hooks';

describe('the menu', () => {
  const person = (waits: boolean) => ({ id: 'm', email: 'm@example.test', name: null as string | null, role: 'USER' as const, waits });
  const owner = { on: true, owner: true, waits: false, people: [person(false)], marks: [] as { postId: string; status: 'WAITING' | 'CHANGES'; batch: string; mine: boolean }[] };

  it('shows nothing while it is off, still loading, or nobody is checked', () => {
    for (const data of [undefined, { ...owner, on: false }, owner, { ...owner, owner: false }]) {
      expect(approvalsFor(data)).toEqual({ shown: false, count: 0 });
    }
  });

  it('counts for the owner what waits for them, and not what they sent back', () => {
    expect(approvalsFor({ ...owner, people: [person(true)] })).toEqual({ shown: true, count: 0 });
    // posts sent before the owner stopped checking still need an answer
    const marks = [
      { postId: 'a', status: 'WAITING' as const, batch: 'one', mine: false }, { postId: 'b', status: 'WAITING' as const, batch: 'one', mine: false },
      { postId: 'c', status: 'CHANGES' as const, batch: 'two', mine: false },
    ];
    expect(approvalsFor({ ...owner, marks })).toEqual({ shown: true, count: 1 });
    expect(approvalsFor({ ...owner, owner: false, waits: true, people: [], marks })).toEqual({ shown: true, count: 0 });
    // and somebody nobody checks any more still sees what they sent, not what others did
    expect(approvalsFor({ ...owner, owner: false, people: [], marks })).toEqual({ shown: false, count: 0 });
    expect(approvalsFor({ ...owner, owner: false, people: [], marks: [{ ...marks[0], mine: true }] })).toEqual({ shown: true, count: 0 });
  });
});

describe('the cards', () => {
  const post = (id: string, more: Partial<SignOffPost> = {}) => ({
    id, batch: 'one', status: 'WAITING', askedBy: 'Milo', date: '2099-08-01T10:30:00.000Z', asap: false, repeats: null, title: '', more: false,
    parts: [{ id: id + '-part', text: 'Fresh bread', images: [{ path: '/a.jpg' }] }], notes: [], ...more,
  }) as unknown as SignOffPost;

  it('put one post for several channels together', () => {
    expect(inCards([post('a'), post('b')], true).map((card) => card.map(({ id }) => id))).toEqual([['a', 'b']]);
  });

  it('put what the reader has to answer first', () => {
    const posts = [post('a', { status: 'CHANGES' }), post('b', { batch: 'two' }), post('c', { batch: 'three' })];
    const order = (owner: boolean) => inCards(posts, owner).map(([{ id }]) => id);
    expect(order(true)).toEqual(['b', 'c', 'a']);
    expect(order(false)).toEqual(['a', 'b', 'c']);
  });

  it('keep apart anything the owner would read differently', () => {
    const others = [
      { batch: 'two' }, { status: 'CHANGES' as const }, { askedBy: 'Tess' }, { date: '2099-08-02T10:30:00.000Z' }, { asap: true }, { repeats: 7 },
      { title: 'Offer' }, { more: true }, { parts: [{ id: 'x', text: 'Stale bread', images: [{ path: '/a.jpg' }] }] },
      { parts: [{ id: 'x', text: 'Fresh bread', images: [{ path: '/b.jpg' }] }] },
      { notes: [{ id: 'n', text: 'Which shop?', at: '', by: 'Olive', mine: false }] },
    ];
    for (const more of others) expect(inCards([post('a'), post('b', more)], true)).toHaveLength(2);
  });
});
