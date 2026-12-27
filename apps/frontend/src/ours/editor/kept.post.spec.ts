// @vitest-environment jsdom
// OURS (2026-12-27): a new post being written survives the page going away.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { dropKeptPost, keepWhenHidden, keptPost, putBack, setSending } from './kept.post';

const helen = { id: 'u1', orgId: 'o1' };
const york = { id: 'c1', name: 'Helens York' } as any;
const leeds = { id: 'c2', name: 'Helens Leeds' } as any;
const value = (content: string) => [{ id: 'v', delay: 0, content, media: [{ id: 'm', path: '/a.jpg' }] }];
const store = useLaunchStore;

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
  setSending(false);
  dropKeptPost();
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

  it('is dropped once the editor closes', () => {
    write();
    see('hidden');
    see('visible');
    stop();
    expect(keptPost(helen)).toBeUndefined();
  });

  it('is not kept empty', () => {
    see('hidden');
    expect(keptPost(helen)).toBeUndefined();
  });

  it('is not offered back while it may be on its way out', () => {
    write();
    see('hidden');
    setSending(true);
    see('hidden');
    expect(keptPost(helen)).toBeUndefined();
  });

  it('comes back with its text, photos, channels, time, repeat and tags', () => {
    write();
    see('hidden');
    const kept = keptPost(helen)!;
    store.getState().reset();
    const { date, selectedChannels } = putBack(kept);
    expect(date.toISOString()).toBe('2027-01-04T09:00:00.000Z');
    expect(selectedChannels).toEqual(['c1', 'c2']);
    // as the editor starts, with Leeds no longer connected
    store.getState().addOrRemoveSelectedIntegration(york, {});
    store.getState().addGlobalValue(0, [{ id: 'blank', delay: 0, content: '', media: [] }]);
    const { global, internal, repeater, tags } = store.getState();
    expect(global).toEqual(value('<p>Half a post</p>'));
    expect(internal).toEqual([]);
    expect(repeater).toBe(7);
    expect(tags).toEqual([{ label: 'Offers', value: 'Offers' }]);
    // only once: what is typed next stays
    store.getState().setGlobalValueText(0, '<p>More</p>');
    expect(store.getState().global[0].content).toBe('<p>More</p>');
  });
});
