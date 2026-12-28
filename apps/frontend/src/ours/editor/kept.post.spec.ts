// @vitest-environment jsdom
// OURS (2026-12-27): a new post being written survives the page going away.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { keepWhenHidden, keptPosts, putBack, setSent } from './kept.post';

const helen = { id: 'u1', orgId: 'o1' };
const york = { id: 'c1', name: 'Helens York' } as any;
const leeds = { id: 'c2', name: 'Helens Leeds' } as any;
const value = (content: string) => [{ id: 'v', delay: 0, content, media: [{ id: 'm', path: '/a.jpg' }] }];
const store = useLaunchStore;
const keptPost = (user?: typeof helen) => keptPosts(user)[0];

const see = (state: 'visible' | 'hidden') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
};
const write = () => {
  store.getState().addOrRemoveSelectedIntegration(york, {});
  store.getState().addOrRemoveSelectedIntegration(leeds, {});
  store.setState({
    global: value('<p>Half a post</p>'),
    internal: [{ integration: leeds, integrationValue: value('<p>For Leeds</p>') }],
    date: newDayjs('2027-01-04T09:00:00Z'),
    repeater: 7,
    tags: [{ label: 'Offers', value: 'Offers' }],
  });
};

let stop: () => void;
beforeEach(() => {
  store.getState().reset();
  stop = keepWhenHidden(helen, () => store.getState().global.map(({ content }) => content).join(''));
});
afterEach(() => {
  stop();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('a new post being written', () => {
  it('is kept when the page is hidden, for the same login and business only', () => {
    write();
    expect(keptPost(helen)).toBeUndefined();
    see('hidden');
    expect(keptPost(helen)?.global[0].content).toBe('<p>Half a post</p>');
    expect(keptPost({ id: 'u2', orgId: 'o1' })).toBeUndefined();
    expect(keptPost({ id: 'u1', orgId: 'o2' })).toBeUndefined();
    expect(keptPost(undefined)).toBeUndefined();
  });

  it('is dropped on coming back to the open editor, and when it closes', () => {
    write();
    see('hidden');
    see('visible');
    expect(keptPost(helen)).toBeUndefined();
    see('hidden');
    stop();
    expect(keptPost(helen)).toBeUndefined();
  });

  it('is not kept once its words are deleted', () => {
    write();
    see('hidden');
    store.setState({ global: [], internal: [] });
    see('hidden');
    expect(keptPost(helen)).toBeUndefined();
  });

  it('is not kept once any of it may have been sent, until that is ruled out', () => {
    write();
    // hidden while the checks before a save still run, then sent
    see('hidden');
    expect(keptPost(helen)).toBeDefined();
    setSent(true);
    expect(keptPost(helen)).toBeUndefined();
    see('hidden');
    expect(keptPost(helen)).toBeUndefined();
    // refused, still hidden
    setSent(false);
    expect(keptPost(helen)).toBeDefined();
  });

  it('offers nothing from storage that isn’t a whole post', () => {
    write();
    see('hidden');
    const post = keptPost(helen)!;
    const keep = (stored: unknown) => sessionStorage.setItem('ours-kept-posts', JSON.stringify(stored));
    for (const stored of [null, { owner: 'u1:o1' }, 'post']) {
      keep(stored);
      expect(keptPosts(helen)).toEqual([]);
    }
    keep([null, { ...post, global: undefined }, { ...post, internal: [{ id: 'c2' }] }, post]);
    expect(keptPosts(helen)).toEqual([post]);
  });

  it('stays when another one is written and closed', () => {
    write();
    see('hidden');
    // the page reloaded, and a second editor opened there
    const [first] = keptPosts(helen);
    vi.spyOn(Date, 'now').mockReturnValue(first.editor + 1);
    const close = keepWhenHidden(helen, () => 'more');
    store.setState({ global: value('<p>Another</p>') });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(keptPosts(helen)).toHaveLength(2);
    close();
    expect(keptPosts(helen).map(({ editor }) => editor)).toEqual([first.editor]);
  });

  it('comes back with its text, photos, repeat, tags and each channel’s own version', () => {
    write();
    see('hidden');
    const kept = keptPost(helen)!;
    expect(kept.date).toBe('2027-01-04T09:00:00');
    expect(kept.channels).toEqual(['c1', 'c2']);
    store.getState().reset();
    putBack(kept);
    // the order the editor starts in: the channel list, the blank value, the
    // chosen channels
    store.getState().setAllIntegrations([york, leeds]);
    store.getState().addGlobalValue(0, [{ id: 'blank', delay: 0, content: '', media: [] }]);
    store.getState().addOrRemoveSelectedIntegration(york, {});
    store.getState().addOrRemoveSelectedIntegration(leeds, {});
    const { global, internal, repeater, tags } = store.getState();
    expect(global).toEqual(value('<p>Half a post</p>'));
    expect(internal).toEqual([{ integration: leeds, integrationValue: value('<p>For Leeds</p>') }]);
    expect(repeater).toBe(7);
    expect(tags).toEqual([{ label: 'Offers', value: 'Offers' }]);
    // only once: what is typed next stays
    store.getState().setGlobalValueText(0, '<p>More</p>');
    expect(store.getState().global[0].content).toBe('<p>More</p>');
  });

  it('comes back without the version of a channel no longer connected', () => {
    write();
    see('hidden');
    const kept = keptPost(helen)!;
    store.getState().reset();
    putBack(kept);
    store.getState().setAllIntegrations([york]);
    store.getState().addGlobalValue(0, [{ id: 'blank', delay: 0, content: '', media: [] }]);
    expect(store.getState().internal).toEqual([]);
    expect(store.getState().global).toEqual(value('<p>Half a post</p>'));
  });

  it('keeps words written only for a channel no longer connected', () => {
    write();
    see('hidden');
    const kept = { ...keptPost(helen)!, global: [{ ...value('<p></p>')[0], media: [] }] };
    store.getState().reset();
    putBack(kept);
    store.getState().setAllIntegrations([york]);
    store.getState().addGlobalValue(0, [{ id: 'blank', delay: 0, content: '', media: [] }]);
    expect(store.getState().global).toEqual(value('<p>For Leeds</p>'));
  });
});
