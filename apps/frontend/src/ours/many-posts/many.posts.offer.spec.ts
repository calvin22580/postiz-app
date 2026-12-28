// @vitest-environment jsdom
// OURS: "This looks like 3 posts" in the post editor, and the way back to the
// post. The modal, the editor's store and what Back does are the app's own; a
// text box stands in for the editor's (components/new-launch/editor.tsx).
import { createElement, useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import { ModalManager, useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { WaysIn } from '@gitroom/frontend/ours/first-week/first.week.ways';
import { useOursLeaveGuard } from '@gitroom/frontend/ours/editor/leave.guard';
import { BackToPost } from '@gitroom/frontend/ours/many-posts/many.posts.back';
import { ManyPostsOffer } from '@gitroom/frontend/ours/many-posts/many.posts.offer';
import { useManyPosts, useSaving } from '@gitroom/frontend/ours/many-posts/many.posts.hooks';
import { ManyPostsPage } from '@gitroom/frontend/ours/many-posts/many.posts.page';
import { rowOf, setManyPosts, startAfresh, useManyPostsStore } from '@gitroom/frontend/ours/many-posts/many.posts.store';

const h = createElement;
const state = { path: '/launches', many: {} as object, photos: {} as object, slot: '2030-01-01T09:00:00' };
const push = vi.fn();
// the page is there a moment after it was asked for
const arrive = () => {
  state.path = push.mock.lastCall![0];
  history.pushState({}, '', state.path);
};
const opened = vi.fn();
const asked = vi.fn();
const reader = vi.hoisted(() => ({ loaded: 0 }));
vi.mock('@gitroom/frontend/ours/many-posts/many.posts.several', async (original) => {
  reader.loaded++;
  return original();
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => state.path }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string) => {
    asked(path);
    return Response.json(
      path === '/ours/many-posts' ? state.many
      : path === '/ours/many-posts/times' ? { times: [] }
      : path === '/ours/photo-posts' ? state.photos
      : path === '/posts/find-slot' ? { date: state.slot }
      : { integrations: [{ id: 'page', name: 'Brook Lane Bakery', identifier: 'facebook' }] }
    );
  },
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: vi.fn() }) }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'org-1' }) }));
// the editor as it opens: a blank post, or the one it is given
vi.mock('@gitroom/frontend/components/new-launch/add.edit.modal', () => ({
  AddEditModal: (props: any) => {
    useEffect(() => {
      opened(props);
      useLaunchStore.getState().addGlobalValue(0, [{ id: 'again', delay: 0, ...props.set.posts[0].value[0] }]);
    }, []);
    return null;
  },
}));

const WEEK = [
  'Post 1: Meet Sam, who joined the team this week and has already fixed the kettle.',
  'Post 2: We have two gaps left before the end of the month. Message us if you want one.',
  'Post 3: A big thank you to everyone who came along on Saturday. What a day it was.',
].join('\n\n');
const html = (text: string) => text.split('\n').map((line) => `<p>${line}</p>`).join('');
const ready = { id: 'page', name: 'Brook Lane Bakery', identifier: 'facebook', why: null as string | null };
const on = (why: string | null = null) => ({ on: true, organizationId: 'org-1', channels: [{ ...ready, why }], batches: [] as object[] });

let modals: ReturnType<typeof useModals>;
const Grab = () => {
  modals = useModals();
  return null;
};
const Editor = () => {
  useOursLeaveGuard({ off: false, saved: false });
  return h('div', null, h('div', { className: 'ProseMirror', 'data-testid': 'box' }), h(ManyPostsOffer));
};
// the calendar's own line, which has asked before an editor opens
const Asked = () => {
  useManyPosts();
  return null;
};
const app = (...children: any[]) => h(SWRConfig, { value: { provider: () => new Map() } }, h(ModalManager, null, h(Grab), ...children));
let page: ReturnType<typeof render>;
const write = (content: string) => act(async () => useLaunchStore.getState().setGlobalValueText(0, content));
const settle = (ms = 550) => act(() => new Promise((r) => setTimeout(r, ms)));
const openEditor = async (post: object = {}, under: any = Asked) => {
  page = render(app(h(under)));
  await act(async () => {
    useLaunchStore.getState().addGlobalValue(0, [{ id: 'first', content: '', delay: 0, media: [], ...post }]);
    modals.openModal({ id: 'add-edit-modal', askClose: true, removeLayout: true, children: h(Editor) });
  });
};
const paste = async (text: string, content = html(text)) => {
  const event = new Event('paste', { bubbles: true });
  Object.assign(event, { clipboardData: { getData: () => text } });
  await act(async () => {
    screen.getByTestId('box').dispatchEvent(event);
    useLaunchStore.getState().setGlobalValueText(0, content);
  });
  await settle();
};
const offer = () => screen.queryByTestId('many-posts-offer');

beforeEach(() => {
  Object.assign(state, { path: '/launches', many: on(), photos: on() });
  history.pushState({}, '', '/launches');
  startAfresh('');
});
afterEach(async () => {
  await act(async () => modals?.closeAll());
  await settle(60);
  vi.useRealTimers();
  cleanup();
  useLaunchStore.getState().reset();
  vi.clearAllMocks();
});

describe('a list pasted into one post', () => {
  it('is offered to “Add many posts”, as it was pasted, and the editor closes behind it', async () => {
    await openEditor();
    // copied from a page, the editor's own copy loses the lines between the posts
    await paste(WEEK, html(WEEK.replace(/\n\n/g, '\n')));
    expect(offer()?.textContent).toContain('This looks like 3 posts. Add them all at once');
    expect(push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Add them all at once'));
    expect(push).toHaveBeenCalledWith('/many-posts');
    expect(useManyPostsStore.getState()).toMatchObject({ orgId: 'org-1', step: 'start', pasted: WEEK });
    // still writing while the page is on its way
    await write(html(`${WEEK} See you soon!`));
    arrive();
    page.rerender(app(h(ManyPostsPage)));
    await settle(100);
    expect(screen.queryByTestId('box')).toBeNull();
    expect((screen.getByTestId('many-posts-paste') as HTMLTextAreaElement).value).toBe(`${WEEK} See you soon!`);
    // and nothing steps back off the page they were taken to
    expect(window.location.pathname).toBe('/many-posts');
  });

  it('goes with the owner’s changes once there are any', async () => {
    await openEditor();
    await paste(WEEK);
    await write(html(WEEK.replace('two gaps', 'three gaps')));
    await settle();
    fireEvent.click(screen.getByText('Add them all at once'));
    expect(useManyPostsStore.getState().pasted).toBe(WEEK.replace('two gaps', 'three gaps'));
  });

  const lookedThrough = async (text: string) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T10:00:00Z') });
    await openEditor();
    await paste(text);
    fireEvent.click(screen.getByText('Add them all at once'));
    arrive();
    page.rerender(app(h(ManyPostsPage)));
    await settle(100);
    await act(async () => fireEvent.click(screen.getByTestId('many-posts-look')));
  };
  const dates = () => useManyPostsStore.getState().rows.map((r) => r.date);

  it('keeps the days it names: a plain week starts with the next one, or in its own order', async () => {
    await lookedThrough(['Monday', 'Tuesday', 'Wednesday'].map((day) => `**${day}:** Fresh bread and warm cinnamon buns from eight o’clock.`).join('\n\n'));
    expect(useManyPostsStore.getState().ofPost).toBe(true);
    expect(dates()).toEqual(['2027-01-04', '2026-12-29', '2026-12-30']);
    await act(async () => fireEvent.click(screen.getByTestId('many-posts-in-order')));
    expect(dates()).toEqual(['2027-01-04', '2027-01-05', '2027-01-06']);
  });

  it.each([
    ['dates', ['2027-01-04', '2027-01-05', '2027-01-06']],
    ['weekdays', ['2027-01-03', '2027-01-04', '2027-01-05']],
  ])('lets the owner choose the %s where the two disagree', async (which, chosen) => {
    await lookedThrough(['Sunday 4', 'Monday 5', 'Tuesday 6'].map((day) => `**${day} January:** Fresh bread and warm cinnamon buns from eight o’clock.`).join('\n\n'));
    expect(dates()).toEqual(['', '', '']);
    await act(async () => fireEvent.click(screen.getByTestId(`many-posts-use-${which}`)));
    expect(dates()).toEqual(chosen);
  });

  it('is read out: the line’s place is there before its words', async () => {
    await openEditor();
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    await paste(WEEK);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toContain('This looks like 3 posts.');
  });

  const scheduled = (text: string) => ({
    ...rowOf({ text, pictures: [], date: '', time: '', channels: '', unread: '' }, null, ''),
    went: [{ to: ['page'], text, date: '2030-01-01T09:00:00', as: 'schedule' as const, saved: ['page'], posts: [text], lost: 0 }],
  });

  it('is a list of its own after one that is finished', async () => {
    setManyPosts({ orgId: 'org-1', step: 'done', pasted: 'One\nTwo', rows: [scheduled('One'), scheduled('Two')] });
    await openEditor();
    await paste(WEEK);
    fireEvent.click(screen.getByText('Add them all at once'));
    expect(useManyPostsStore.getState()).toMatchObject({ step: 'start', pasted: WEEK, rows: [] });
  });

  it.each([
    ['typed', { step: 'start' as const, pasted: 'Our winter menu starts today' }],
    ['being looked through', { step: 'look' as const, rows: [scheduled('One')] }],
    ['partly scheduled', { step: 'done' as const, rows: [scheduled('One'), { ...scheduled('Two'), went: [] }] }],
    ['scheduled on one channel of two', { step: 'done' as const, rows: [{ ...scheduled('One'), sent: { ...scheduled('One').went[0], to: ['page', 'x'] } }] }],
  ])('never takes the place of a list already %s', async (_, there) => {
    setManyPosts({ orgId: 'org-1', ...there });
    await openEditor();
    await paste(WEEK);
    expect(offer()).toBeNull();
    expect(useManyPostsStore.getState()).toMatchObject(there);
  });

  it('loads and asks nothing while many posts at once is off', async () => {
    const before = reader.loaded;
    vi.resetModules();
    state.many = { on: false };
    await openEditor();
    asked.mockClear();
    await paste(WEEK);
    expect(offer()).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(asked).not.toHaveBeenCalled();
    expect(reader.loaded).toBe(before);
  });

  it('asks nothing where nobody has asked yet', async () => {
    await openEditor({}, () => null);
    await paste(WEEK);
    expect(offer()).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });

  it('is left alone once they close the line', async () => {
    await openEditor();
    await paste(WEEK);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await write(html(`${WEEK} Thank you!`));
    await settle();
    expect(offer()).toBeNull();
  });

  it.each([
    ['an ordinary post', () => undefined, {}, 'We are open late on Saturday, so come in after the match and warm up. '.repeat(4)],
    ['a post with a picture', () => undefined, { media: [{ id: 'm', path: '/van.jpg' }] }, WEEK],
    ['a business that hasn’t got it', () => (state.many = { on: false }), {}, WEEK],
    ['channels that can’t take the posts', () => (state.many = on('Sign in again')), {}, WEEK],
  ])('says nothing for %s', async (_, given, post, text) => {
    given();
    await openEditor(post);
    await paste(text);
    expect(offer()).toBeNull();
  });
});

describe('the way back to the post', () => {
  const post = {
    content: html(WEEK), text: WEEK, channels: [{ id: 'page', settings: { post_type: 'post' } }], date: dayjs().add(1, 'day'),
    tags: [{ label: 'News', value: 'News' }], repeater: 7,
  };

  it('opens the editor as it was left', async () => {
    render(app(h(BackToPost)));
    expect(screen.queryByText('Back to your post')).toBeNull();
    act(() => setManyPosts({ orgId: 'org-1', post, pasted: WEEK }));
    await settle(50);
    await act(async () => fireEvent.click(screen.getByText('Back to your post')));
    await waitFor(() => expect(opened).toHaveBeenCalled());
    const props = opened.mock.calls[0][0];
    expect(props.date).toBe(post.date);
    expect(props.set.posts).toEqual([{ integration: { id: 'page' }, settings: { post_type: 'post' }, value: [{ content: post.content, media: [] }] }]);
    expect(useLaunchStore.getState()).toMatchObject({ tags: post.tags, repeater: 7 });
    expect(screen.queryByText('Back to your post')).toBeNull();
    // so the line can offer it again
    expect(useManyPostsStore.getState().pasted).toBe('');
  });

  const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  it('asks before a reload loses the post', async () => {
    render(app(h(BackToPost)));
    expect(leaves()).toBe(true);
    act(() => setManyPosts({ orgId: 'org-1', post }));
    expect(leaves()).toBe(false);
    act(() => setManyPosts({ post: null }));
    expect(leaves()).toBe(true);
  });

  it.each([
    ['goes once its own list is scheduled', WEEK.replace('two gaps', 'three gaps'), null],
    ['stays when another list is', 'Our winter menu starts today, with a soup.\n\nWe are open late on Saturday, so come in.', post],
  ])('%s', async (_, pasted, left) => {
    startAfresh('org-1');
    setManyPosts({ post, pasted });
    let saving: ReturnType<typeof useSaving>;
    const Save = () => {
      saving = useSaving([]);
      return null;
    };
    render(app(h(ManyPostsPage), h(Save)));
    await settle(50);
    await act(async () => fireEvent.click(screen.getByTestId('many-posts-look')));
    await act(async () => saving.start('schedule', []));
    expect(useManyPostsStore.getState()).toMatchObject({ step: 'done', post: left });
    // and a new list still leaves it
    fireEvent.click(screen.getByTestId('many-posts-new'));
    expect(useManyPostsStore.getState()).toMatchObject({ step: 'start', pasted: '', post: left });
  });

  it('takes the next free time when the post’s own has gone by', async () => {
    render(app(h(BackToPost)));
    act(() => setManyPosts({ orgId: 'org-1', post: { ...post, channels: [], date: dayjs().subtract(1, 'minute') } }));
    await settle(50);
    await act(async () => fireEvent.click(screen.getByText('Back to your post')));
    await waitFor(() => expect(opened).toHaveBeenCalled());
    expect(opened.mock.calls[0][0].date.toISOString()).toBe('2030-01-01T09:00:00.000Z');
  });

  it('is never offered to another business', () => {
    render(app(h(BackToPost)));
    act(() => setManyPosts({ orgId: 'org-2', post }));
    expect(screen.queryByText('Back to your post')).toBeNull();
  });
});

describe('First week', () => {
  const ways = async () => {
    render(app(h(WaysIn)));
    await settle(50);
    return screen.queryAllByRole('link').map((a) => `${a.textContent} ${a.getAttribute('href')}`);
  };

  it('offers photos and a list', async () =>
    expect(await ways()).toEqual(['Send your photos /photo-posts', 'Paste a list of posts /many-posts']));

  it('offers only what is on and has a channel', async () => {
    Object.assign(state, { photos: { on: false } });
    expect(await ways()).toEqual(['Paste a list of posts /many-posts']);
    cleanup();
    Object.assign(state, { many: on('Sign in again') });
    expect(await ways()).toEqual([]);
  });
});
