// @vitest-environment jsdom
// OURS: "Photos to posts" on a pretend server: what is sent, what is said
// while it is written, afterwards and when something goes wrong.
// Offline render checks only; no running app, AI calls or network requests.
import { createElement, type FC, type ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhotoBatch, PhotoBatchPost, PhotoPostsReady } from '@gitroom/frontend/ours/photo-posts/photo.posts.hooks';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), search: '', push: vi.fn(), replace: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mocks.fetch }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'org-1' }) }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('next/navigation', () => {
  const router = { push: mocks.push, replace: mocks.replace };
  return { useRouter: () => router, useSearchParams: () => new URLSearchParams(mocks.search) };
});
vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return { default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => h('a', { href, ...rest }, children) };
});

import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { Toaster } from '@gitroom/react/toaster/toaster';
import { PhotoPostsPage } from '@gitroom/frontend/ours/photo-posts/photo.posts.page';
import { PhotoPostsBar } from '@gitroom/frontend/ours/photo-posts/photo.posts.picker';
import { takePhotos } from '@gitroom/frontend/ours/photo-posts/photo.posts.hooks';

const FACEBOOK = { id: 'fb', name: 'Harbour Plumbing', identifier: 'facebook', picture: null as string | null, why: null as string | null, chosen: true, missing: false };
const TIKTOK = { ...FACEBOOK, id: 'tt', identifier: 'tiktok', why: 'Post to this one from the calendar', chosen: false };
const overview = (over: Partial<PhotoPostsReady> = {}): PhotoPostsReady => ({
  on: true, organizationId: 'org-1', demo: false, most: 20, noteMax: 500, about: null,
  channels: [FACEBOOK, TIKTOK], everyDays: 1, askPeople: true, askAll: false, next: null, batches: [], ...over,
});
const post = (key: string, over: Partial<PhotoBatchPost> = {}): PhotoBatchPost => ({
  key,
  photos: [{ id: `m-${key}`, path: `https://media.test/${key}.jpg` }],
  channels: [{ id: 'fb', name: 'Harbour Plumbing', identifier: 'facebook', date: '2026-12-28T12:30:00.000Z', state: 'scheduled', problem: null, text: `Words for ${key}` }],
  held: null,
  ...over,
});
const batch = (over: Partial<PhotoBatch> = {}): PhotoBatch => ({
  id: 'b-1', organizationId: 'org-1', state: 'done', reason: null, demo: false, photos: 2, first: null, posts: [post('p1')], replaces: null, again: [], unsaid: [], ...over,
});

let server: { overview: object; batches: Record<string, PhotoBatch>; post: (path: string, body?: any) => { status?: number; body: object } };
let uploads = 0;
const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const sent = (path: string) => mocks.fetch.mock.calls.filter(([url]) => url === path).map(([, init]) => init?.body && JSON.parse(init.body));

beforeEach(() => {
  uploads = 0;
  setUserTimezone('Europe/London');
  mocks.search = '';
  server = { overview: overview(), batches: {}, post: () => ({ body: batch({ state: 'writing', posts: [] }) }) };
  mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/media/upload-simple') return answer({ id: `m-${++uploads}`, path: `https://media.test/${uploads}.jpg` });
    if (init?.method === 'POST') {
      const { status, body } = server.post(url.replace('/ours/photo-posts', ''), init.body ? JSON.parse(String(init.body)) : undefined);
      return answer(body, status);
    }
    if (url === '/ours/photo-posts') return answer(server.overview);
    const found = server.batches[url.split('/').pop()!];
    return found ? answer(found) : answer({}, 404);
  });
  vi.stubGlobal('createImageBitmap', async (file: File) => {
    if (file.name.endsWith('.heic')) throw new Error('unreadable');
    return { width: 4000, height: 3000, close: vi.fn() };
  });
  URL.createObjectURL = () => 'blob:photo';
  URL.revokeObjectURL = () => undefined;
  HTMLCanvasElement.prototype.getContext = (() => ({ fillRect: vi.fn(), drawImage: vi.fn() })) as never;
  HTMLCanvasElement.prototype.toBlob = function (done: BlobCallback) {
    done(new Blob(['photo'], { type: 'image/jpeg' }));
  };
});
afterEach(() => {
  cleanup();
  takePhotos();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const show = (component = PhotoPostsPage) =>
  render(createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } }, createElement(component)));
const files = (...names: string[]) => names.map((name) => new File([name], name, { type: 'image/jpeg' }));
const choose = async (...names: string[]) => {
  fireEvent.change(await screen.findByTestId('photo-posts-choose-input'), { target: { files: files(...names) } });
  await screen.findByTestId('photo-posts-picked');
};
const tiles = (state: string) => screen.queryAllByTestId('photo-posts-tile').filter((t) => t.dataset.state === state);
const create = () => fireEvent.click(screen.getByTestId('photo-posts-create'));

describe('choosing photos', () => {
  it('sends them once, with the usual choices, and opens the batch', async () => {
    show();
    await choose('a.jpg', 'b.jpg');
    await waitFor(() => expect(tiles('ready')).toHaveLength(2));
    expect(screen.getByTestId('photo-posts-summary').textContent).toBe('A post a day, from your next free day');
    create();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/photo-posts?batch=b-1'));
    expect(sent('/ours/photo-posts/')).toHaveLength(1);
    expect(sent('/ours/photo-posts/')[0]).toMatchObject({
      media: [{ id: 'm-1' }, { id: 'm-2' }], channels: ['fb'], everyDays: 1, askPeople: true, askAll: false,
    });
    expect(sent('/ours/photo-posts/')[0]).not.toHaveProperty('note');
  });

  it('asks before every post when the owner wants that, and says so by the button', async () => {
    show();
    await choose('a.jpg');
    expect(screen.getByTestId('photo-posts-create').textContent).toBe('Create and schedule');
    fireEvent.click(screen.getByTestId('photo-posts-change'));
    fireEvent.click(screen.getByTestId('photo-posts-ask-all'));
    expect(screen.getByTestId('photo-posts-summary').textContent).toBe('A post a day, from your next free day, once you’ve said yes to each');
    expect(screen.getByTestId('photo-posts-create').textContent).toBe('Create my posts');
    await waitFor(() => expect(tiles('ready')).toHaveLength(1));
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')).toHaveLength(1));
    expect(sent('/ours/photo-posts/')[0]).toMatchObject({ askAll: true });
  });

  it('sends the same id when the same photos are tried again, and a new one once something changes', async () => {
    server.post = () => ({ status: 429, body: { message: 'We’re still writing your last photos. Try again in a few minutes.' } });
    show();
    await choose('a.jpg');
    await waitFor(() => expect(tiles('ready')).toHaveLength(1));
    create();
    await screen.findByText(/still writing your last photos/);
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')).toHaveLength(2));
    await waitFor(() => expect((screen.getByTestId('photo-posts-create') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(screen.getByTestId('photo-posts-note'), { target: { value: 'Mrs Lee’s bathroom' } });
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')).toHaveLength(3));
    const [first, second, third] = sent('/ours/photo-posts/');
    expect(second.id).toBe(first.id);
    expect(third.id).not.toBe(first.id);
    expect(third.note).toBe('Mrs Lee’s bathroom');
  });

  const ready = async (n: number) => waitFor(() => expect(tiles('ready')).toHaveLength(n));
  const canPress = () => waitFor(() => expect((screen.getByTestId('photo-posts-create') as HTMLButtonElement).disabled).toBe(false));

  it('takes the place of the batch it already made when the answer was lost and the owner changed something since', async () => {
    let id = '';
    server.post = (_, body) => {
      id = body.id;
      throw new Error('connection lost');
    };
    show();
    await choose('a.jpg');
    await ready(1);
    create();
    await screen.findByText(/couldn’t reach Kanosena/);
    server.batches[id] = batch({ id, state: 'writing', posts: [] });
    await canPress();
    fireEvent.change(screen.getByTestId('photo-posts-note'), { target: { value: 'Mrs Lee’s bathroom' } });
    // refused at first: the one before still stands, and is still replaced later
    server.post = () => ({ status: 429, body: { message: 'Try again in a few minutes.' } });
    create();
    await screen.findByText(/Try again in a few minutes. Your first try still stands/);
    await canPress();
    server.post = (_, body) => ({ body: batch({ id: body.id, state: 'writing', posts: [] }) });
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')).toHaveLength(3));
    const [first, second, third] = sent('/ours/photo-posts/');
    expect(first).not.toHaveProperty('instead');
    for (const again of [second, third]) expect(again).toMatchObject({ note: 'Mrs Lee’s bathroom', instead: first.id });
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(`/photo-posts?batch=${third.id}`));
  });

  it.each(['failed', 'undone'] as const)('doesn’t say the first try still stands when it %s', async (state) => {
    let id = '';
    server.post = (_, body) => {
      id = body.id;
      throw new Error('connection lost');
    };
    show();
    await choose('a.jpg');
    await ready(1);
    create();
    await screen.findByText(/couldn’t reach Kanosena/);
    server.batches[id] = batch({ id, state, posts: [] });
    await canPress();
    fireEvent.change(screen.getByTestId('photo-posts-note'), { target: { value: 'Mrs Lee’s bathroom' } });
    server.post = () => ({ status: 429, body: { message: 'Try again in a few minutes.' } });
    create();
    await screen.findByText(/Try again in a few minutes/);
    expect(document.body.textContent).not.toContain('still stands');
  });

  it.each([['a photo was taken out', 1], ['other photos were chosen', 2]])('after a lost answer, when %s, only what is chosen now counts', async (_, out) => {
    let id = '';
    server.post = (_url, body) => {
      id = body.id;
      throw new Error('connection lost');
    };
    show();
    await choose('a.jpg', 'b.jpg');
    await ready(2);
    create();
    await screen.findByText(/couldn’t reach Kanosena/);
    server.batches[id] = batch({ id, state: 'writing', posts: [] });
    await canPress();
    for (let i = 0; i < out; i++) fireEvent.click(screen.getAllByLabelText(/Take out photo/)[0]);
    if (out === 2) await choose('c.jpg');
    await ready(1);
    server.post = (_url, body) => ({ body: batch({ id: body.id, state: 'writing', posts: [] }) });
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')).toHaveLength(2));
    const [first, second] = sent('/ours/photo-posts/');
    // another pile leaves the first one alone
    expect(second.instead).toBe(out === 1 ? first.id : undefined);
    expect(sent(`/ours/photo-posts/${first.id}/undo`)).toHaveLength(0);
  });

  it('opens the batch it already made when only the answer was lost', async () => {
    let id = '';
    server.post = (_, body) => {
      id = body.id;
      throw new Error('connection lost');
    };
    show();
    await choose('a.jpg');
    await ready(1);
    create();
    await screen.findByText(/couldn’t reach Kanosena/);
    server.batches[id] = batch({ id, state: 'writing', posts: [] });
    await canPress();
    create();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(`/photo-posts?batch=${id}`));
    expect(sent('/ours/photo-posts/')).toHaveLength(1);
  });

  it('keeps photos added after a lost answer, and says they aren’t sent', async () => {
    let id = '';
    server.post = (_, body) => {
      id = body.id;
      throw new Error('connection lost');
    };
    const cache = new Map();
    const page = () => createElement(SWRConfig, { value: { provider: () => cache, dedupingInterval: 0 } }, createElement(PhotoPostsPage));
    const view = render(page());
    await choose('a.jpg');
    await ready(1);
    create();
    await screen.findByText(/couldn’t reach Kanosena/);
    server.batches[id] = batch({ id });
    await canPress();
    fireEvent.change(screen.getByTestId('photo-posts-more-input'), { target: { files: files('b.jpg') } });
    await ready(2);
    create();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
    mocks.search = `batch=${id}`;
    view.rerender(page());
    expect((await screen.findByTestId('photo-posts-rest')).textContent).toContain('1 photo hasn’t been sent yet.');
    mocks.search = '';
    view.rerender(page());
    await ready(1);
    // and then it is sent, as a pile of its own
    server.post = (_, body) => ({ body: batch({ id: body.id, state: 'writing', posts: [] }) });
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')).toHaveLength(2));
    expect(sent('/ours/photo-posts/')[1].id).not.toBe(id);
    expect(sent('/ours/photo-posts/')[1].media).toMatchObject([{ id: 'm-2' }]);
  });

  it('can be pressed again when an answer breaks off half way', async () => {
    show();
    await choose('a.jpg');
    await ready(1);
    const real = mocks.fetch.getMockImplementation()!;
    mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => (url === '/ours/photo-posts/' ? new Response('{"id":') : real(url, init)));
    create();
    await screen.findByText(/couldn’t reach Kanosena/);
    await canPress();
  });

  it('sends them again when the first try never arrived', async () => {
    server.post = () => {
      throw new Error('connection lost');
    };
    show();
    await choose('a.jpg');
    await ready(1);
    create();
    await screen.findByText(/couldn’t reach Kanosena/);
    await canPress();
    server.post = () => ({ body: batch({ state: 'writing', posts: [] }) });
    create();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
    const [first, second] = sent('/ours/photo-posts/');
    expect(second.id).toBe(first.id);
  });

  it('no longer has them ready to send once they are sent, and gives them back if it fails', async () => {
    const view = show();
    const page = () => view.rerender(createElement(SWRConfig, { value: { provider: () => cache, dedupingInterval: 0 } }, createElement(PhotoPostsPage)));
    const cache = new Map();
    page();
    await choose('a.jpg', 'b.jpg');
    await ready(2);
    fireEvent.change(screen.getByTestId('photo-posts-note'), { target: { value: 'Mrs Lee’s bathroom' } });
    server.batches['b-1'] = batch({ state: 'failed', reason: 'Please try again.', posts: [] });
    server.post = () => ({ body: server.batches['b-1'] });
    create();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
    mocks.search = 'batch=b-1';
    page();
    await screen.findByTestId('photo-posts-again');
    // back to the start: nothing is waiting to be sent a second time
    mocks.search = '';
    page();
    await screen.findByTestId('photo-posts-start');
    mocks.search = 'batch=b-1';
    page();
    fireEvent.click(await screen.findByTestId('photo-posts-again'));
    mocks.search = '';
    page();
    await ready(2);
    expect((screen.getByTestId('photo-posts-note') as HTMLTextAreaElement).value).toBe('Mrs Lee’s bathroom');
  });

  it('leaves out photos it can’t open and says so', async () => {
    show();
    await choose('a.jpg', 'b.heic');
    expect((await screen.findByTestId('photo-posts-unreadable')).textContent).toContain('We can’t open 1 photo here, so we’ll leave it out.');
    await waitFor(() => expect(tiles('ready')).toHaveLength(1));
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')).toHaveLength(1));
    expect(sent('/ours/photo-posts/')[0].media).toHaveLength(1);
  });

  it('takes no more than fit', async () => {
    server.overview = overview({ most: 2 });
    show();
    await choose('a.jpg', 'b.jpg', 'c.jpg');
    expect(screen.getAllByTestId('photo-posts-tile')).toHaveLength(2);
    expect(screen.getByText('You can send 2 photos at a time. We left out the last one.')).toBeTruthy();
    expect(screen.queryByTestId('photo-posts-more')).toBeNull();
  });

  it('names the Pages by the button when there are several, and one it can’t use', async () => {
    const [hove, lewes] = [{ ...FACEBOOK, name: 'Bloom Hove' }, { ...FACEBOOK, id: 'fb2', name: 'Bloom Lewes', chosen: false }];
    server.overview = overview({ channels: [hove, lewes] });
    const { unmount } = show();
    await choose('a.jpg');
    expect(screen.getByTestId('photo-posts-where').textContent).toBe('On Bloom Hove');
    unmount();
    // theirs broke: nothing else is ticked for them, and the choice is open
    server.overview = overview({ channels: [{ ...hove, missing: true, why: 'Needs connecting again' }, lewes] });
    show();
    await choose('a.jpg');
    expect(screen.getByTestId('photo-posts-where').textContent).toBe('Choose where these go');
    expect(screen.getByTestId('photo-posts-missing').textContent).toContain('These posts won’t go to Bloom Hove on Facebook. Needs connecting again.');
    expect(within(screen.getByTestId('photo-posts-choices')).getAllByRole('checkbox').slice(0, 2).map((b) => (b as HTMLInputElement).checked)).toEqual([true, false]);
    create();
    expect(await screen.findByText('Choose at least one channel.')).toBeTruthy();
    expect(sent('/ours/photo-posts/')).toHaveLength(0);
  });

  it('keeps a Page that needs connecting again among theirs, until they take it off', async () => {
    const lewes = { ...FACEBOOK, id: 'fb2', name: 'Bloom Lewes', missing: true, why: 'Needs connecting again' };
    server.overview = overview({ channels: [{ ...FACEBOOK, name: 'Bloom Hove' }, lewes] });
    show();
    await choose('a.jpg');
    await ready(1);
    expect(screen.getByTestId('photo-posts-where').textContent).toBe('On Bloom Hove');
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')[0].channels).toEqual(['fb', 'fb2']));
    cleanup();
    show();
    await choose('a.jpg');
    fireEvent.click(screen.getByTestId('photo-posts-change'));
    const box = () => within(screen.getByTestId('photo-posts-choices')).getAllByRole('checkbox')[1] as HTMLInputElement;
    expect([box().checked, box().disabled]).toEqual([true, false]);
    fireEvent.click(box());
    expect([box().checked, box().disabled]).toEqual([false, true]);
    expect(screen.queryByTestId('photo-posts-missing')).toBeNull();
    await ready(1);
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')[1].channels).toEqual(['fb']));
  });

  it('names every channel by the button before the first press', async () => {
    server.overview = overview({ channels: ['facebook', 'instagram', 'telegram'].map((identifier) => ({ ...FACEBOOK, id: identifier, name: 'Bloom', identifier })) });
    show();
    await choose('a.jpg');
    expect(screen.getByTestId('photo-posts-where').textContent).toBe('On Facebook, Instagram and Telegram');
    expect(screen.queryByTestId('photo-posts-choices')).toBeNull();
  });

  it('says from which day, until they choose otherwise', async () => {
    server.overview = overview({ next: '2027-01-18' });
    show();
    await choose('a.jpg');
    expect(screen.getByTestId('photo-posts-summary').textContent).toBe('A post a day, from Mon 18 Jan');
    fireEvent.click(screen.getByTestId('photo-posts-change'));
    fireEvent.click(screen.getByText('A post a week'));
    expect(screen.getByTestId('photo-posts-summary').textContent).toBe('A post a week, from your next free day');
  });

  it('chooses the channels of now, also when it opened with older ones', async () => {
    const cache = new Map([['ours-photo-posts:org-1', { data: overview() }]]);
    server.overview = overview({ channels: [FACEBOOK, { ...FACEBOOK, id: 'fb2', name: 'Harbour Heating' }] });
    render(createElement(SWRConfig, { value: { provider: () => cache as never, dedupingInterval: 0 } }, createElement(PhotoPostsPage)));
    await choose('a.jpg');
    await ready(1);
    await waitFor(() => expect(screen.getByTestId('photo-posts-where').textContent).toContain('Harbour Heating'));
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')[0].channels).toEqual(['fb', 'fb2']));
  });

  describe('when the owner opens another page while the photos are being sent', () => {
    let arrive: (ok: boolean) => void;
    beforeEach(() => {
      const upload = new Promise<boolean>((resolve) => (arrive = resolve));
      const others = mocks.fetch.getMockImplementation()!;
      mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) =>
        url === '/media/upload-simple' && !(await upload) ? answer({}, 500) : others(url, init)
      );
    });
    // the app stays open around it
    const app = () => {
      const cache = new Map();
      const inside = (page: FC) =>
        createElement(SWRConfig, { value: { provider: () => cache, dedupingInterval: 0 } }, createElement(Toaster), createElement(page));
      const { rerender } = render(inside(PhotoPostsPage));
      return (page: FC) => rerender(inside(page));
    };
    const Calendar: FC = () => null;
    const leave = async () => {
      const go = app();
      await choose('a.jpg');
      fireEvent.change(screen.getByTestId('photo-posts-note'), { target: { value: 'Mrs Lee’s bathroom' } });
      create();
      expect((await screen.findByTestId('photo-posts-create')).textContent).toBe('Sending your photos: 0 of 1');
      go(Calendar);
      return go;
    };

    it('makes the posts all the same, asks before the tab is closed, and says so', async () => {
      await leave();
      const closing = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
      expect(closing()).toBe(false);
      arrive(true);
      expect(await screen.findByText('Your photos are in. The bell tells you when your posts are ready.')).toBeTruthy();
      expect(sent('/ours/photo-posts/')).toMatchObject([{ media: [{ id: 'm-1' }], note: 'Mrs Lee’s bathroom', channels: ['fb'] }]);
      // the owner is left where they are
      expect(mocks.replace).not.toHaveBeenCalled();
      expect(closing()).toBe(true);
    });

    it('shows they are on their way when the owner comes back, and opens the posts', async () => {
      const go = await leave();
      go(PhotoPostsPage);
      expect((await screen.findByTestId('photo-posts-sending')).textContent).toContain('Sending your photos');
      arrive(true);
      await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/photo-posts?batch=b-1'));
      expect(sent('/ours/photo-posts/')).toHaveLength(1);
    });

    it('says so over other posts too when it didn’t work, and keeps the photos', async () => {
      server.batches['b-9'] = batch({ id: 'b-9' });
      server.post = () => ({ status: 429, body: { message: 'We’re still writing your last photos. Try again in a few minutes.' } });
      const go = app();
      await choose('a.jpg');
      create();
      mocks.search = 'batch=b-9';
      go(PhotoPostsPage);
      await screen.findByText('1 post is scheduled');
      arrive(true);
      expect(await screen.findByText(/Your photos haven’t been sent/)).toBeTruthy();
      mocks.search = '';
      go(PhotoPostsPage);
      expect(await screen.findByText(/still writing your last photos/)).toBeTruthy();
      expect(tiles('ready')).toHaveLength(1);
    });

    it('keeps the note too when the owner only looked at other posts meanwhile', async () => {
      server.batches['b-9'] = batch({ id: 'b-9' });
      server.post = () => ({ status: 429, body: { message: 'We’re still writing your last photos. Try again in a few minutes.' } });
      const go = app();
      await choose('a.jpg');
      fireEvent.change(screen.getByTestId('photo-posts-note'), { target: { value: 'Mrs Lee’s bathroom' } });
      create();
      mocks.search = 'batch=b-9';
      go(PhotoPostsPage);
      await screen.findByText('1 post is scheduled');
      mocks.search = '';
      go(PhotoPostsPage);
      await screen.findByTestId('photo-posts-sending');
      arrive(true);
      expect(await screen.findByText(/still writing your last photos/)).toBeTruthy();
      expect(tiles('ready')).toHaveLength(1);
      expect((screen.getByTestId('photo-posts-note') as HTMLTextAreaElement).value).toBe('Mrs Lee’s bathroom');
    });

    it('asks them to stay while a photo they added since hasn’t been sent', async () => {
      server.batches['b-9'] = batch({ id: 'b-9' });
      const go = app();
      await choose('a.jpg');
      create();
      mocks.search = 'batch=b-9';
      go(PhotoPostsPage);
      await screen.findByText('1 post is scheduled');
      mocks.search = '';
      go(PhotoPostsPage);
      expect((await screen.findByTestId('photo-posts-sending')).textContent).toContain('You can use the rest of the app meanwhile');
      mocks.search = 'batch=b-9';
      go(PhotoPostsPage);
      fireEvent.change(await screen.findByTestId('photo-posts-new-input'), { target: { files: files('b.jpg') } });
      mocks.search = '';
      go(PhotoPostsPage);
      const text = (await screen.findByTestId('photo-posts-sending')).textContent;
      expect(text).toContain('Stay on this page. 1 photo you added since hasn’t been sent yet.');
      expect(text).not.toContain('rest of the app');
      arrive(true);
      await waitFor(() => expect(sent('/ours/photo-posts/')).toMatchObject([{ media: [{ id: 'm-1' }] }]));
    });

    it('doesn’t give a failed pile back over photos that are being sent', async () => {
      server.post = (_, body) => ({ body: batch({ id: body.id, state: 'writing', posts: [] }) });
      const go = app();
      await choose('a.jpg');
      arrive(true);
      await waitFor(() => expect(tiles('ready')).toHaveLength(1));
      create();
      await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
      const { id } = sent('/ours/photo-posts/')[0];
      server.batches[id] = batch({ id, state: 'failed', reason: 'We couldn’t write your posts.', posts: [] });
      mocks.search = `batch=${id}`;
      go(PhotoPostsPage);
      await screen.findByTestId('photo-posts-again');
      mocks.search = '';
      go(PhotoPostsPage);
      const others = mocks.fetch.getMockImplementation()!;
      let last: () => void = () => undefined;
      const slow = new Promise<void>((resolve) => (last = resolve));
      mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/media/upload-simple') await slow;
        return others(url, init);
      });
      await choose('b.jpg');
      create();
      mocks.search = `batch=${id}`;
      go(PhotoPostsPage);
      await screen.findByText('We couldn’t write your posts.');
      expect(screen.queryByTestId('photo-posts-again')).toBeNull();
      last();
      await waitFor(() => expect(sent('/ours/photo-posts/')).toHaveLength(2));
      expect(sent('/ours/photo-posts/')[1].media).toMatchObject([{ id: 'm-2' }]);
    });

    it('takes no more photos once they are on their way', async () => {
      app();
      await choose('a.jpg');
      create();
      const file = new File(['b.jpg'], 'b.jpg', { type: 'image/jpeg' });
      fireEvent.drop(screen.getByTestId('photo-posts-picked'), { dataTransfer: { types: ['Files'], files: [file] } });
      expect(screen.getAllByTestId('photo-posts-tile')).toHaveLength(1);
      arrive(true);
      await waitFor(() => expect(sent('/ours/photo-posts/')).toMatchObject([{ media: [{ id: 'm-1' }] }]));
    });

    it('keeps the photos, the note and the choices for them when it didn’t work', async () => {
      server.overview = overview({ channels: [FACEBOOK, { ...FACEBOOK, id: 'fb2', name: 'Harbour Heating' }] });
      server.post = () => ({ status: 429, body: { message: 'We’re still writing your last photos. Try again in a few minutes.' } });
      const go = app();
      await choose('a.jpg');
      fireEvent.change(screen.getByTestId('photo-posts-note'), { target: { value: 'Mrs Lee’s bathroom' } });
      fireEvent.click(screen.getByTestId('photo-posts-change'));
      fireEvent.click(within(screen.getByTestId('photo-posts-choices')).getAllByRole('checkbox')[1]);
      create();
      go(Calendar);
      arrive(true);
      expect(await screen.findByText(/Your photos haven’t been sent/)).toBeTruthy();
      go(PhotoPostsPage);
      expect(await screen.findByText(/still writing your last photos/)).toBeTruthy();
      expect(tiles('ready')).toHaveLength(1);
      expect((screen.getByTestId('photo-posts-note') as HTMLTextAreaElement).value).toBe('Mrs Lee’s bathroom');
      create();
      await waitFor(() => expect(sent('/ours/photo-posts/')).toHaveLength(2));
      expect(sent('/ours/photo-posts/')[1]).toEqual(sent('/ours/photo-posts/')[0]);
      expect(sent('/ours/photo-posts/')[1].channels).toEqual(['fb']);
    });
  });

  it('asks a business we don’t know what it does first', async () => {
    server.overview = overview({ about: { question: 'What does your business do?', max: 300 } });
    show();
    await choose('a.jpg');
    await waitFor(() => expect(tiles('ready')).toHaveLength(1));
    create();
    expect(screen.getByTestId('photo-posts-problem').textContent).toContain('Tell us what your business does first');
    expect(sent('/ours/photo-posts/')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('What does your business do?'), { target: { value: 'Plumbing in Hove' } });
    create();
    await waitFor(() => expect(sent('/ours/photo-posts/')[0]).toMatchObject({ about: 'Plumbing in Hove' }));
  });

  it('shows why a channel can’t be used, and needs at least one', async () => {
    show();
    await choose('a.jpg');
    fireEvent.click(screen.getByTestId('photo-posts-change'));
    const [facebook, tiktok] = within(screen.getByTestId('photo-posts-choices')).getAllByRole('checkbox') as HTMLInputElement[];
    expect(tiktok.disabled).toBe(true);
    expect(screen.getByText('Post to this one from the calendar')).toBeTruthy();
    fireEvent.click(facebook);
    create();
    expect(screen.getByTestId('photo-posts-problem').textContent).toContain('Choose at least one channel.');
  });
});

describe('the batch', () => {
  beforeEach(() => {
    mocks.search = 'batch=b-1';
  });

  it('can be stopped while it is written', async () => {
    server.batches['b-1'] = batch({ state: 'writing', posts: [] });
    server.post = () => ({ body: batch({ state: 'undone', posts: [], gone: 0 }) });
    show();
    fireEvent.click(await screen.findByTestId('photo-posts-stop'));
    expect((await screen.findByTestId('photo-posts-undone')).textContent).toBe('Nothing from these photos will go out.');
    expect(mocks.fetch).toHaveBeenCalledWith('/ours/photo-posts/b-1/undo', expect.anything());
  });

  it('undoes everything only after asking', async () => {
    server.batches['b-1'] = batch({ posts: [post('p1'), post('p2')] });
    server.post = () => ({ body: batch({ state: 'undone', gone: 1 }) });
    show();
    expect(await screen.findByText('2 posts are scheduled')).toBeTruthy();
    expect(screen.getByText('On Facebook')).toBeTruthy();
    fireEvent.click(screen.getByTestId('photo-posts-undo'));
    expect(mocks.fetch).not.toHaveBeenCalledWith('/ours/photo-posts/b-1/undo', expect.anything());
    fireEvent.click(screen.getByTestId('photo-posts-undo-yes'));
    expect((await screen.findByTestId('photo-posts-undone')).textContent).toBe('1 post had already gone out. The rest are off your calendar.');
  });

  it('says what the photos need when nothing could be scheduled, and leaves them all out after asking', async () => {
    const ask = (key: string) => post(key, { channels: [], held: { reason: 'What does this photo show?', question: true } });
    server.batches['b-1'] = batch({ posts: [ask('p1'), ask('p2')] });
    server.post = () => ({ body: batch({ state: 'undone', posts: [], gone: 0 }) });
    show();
    expect(await screen.findByRole('heading', { level: 1, name: '2 posts need a quick answer' })).toBeTruthy();
    expect(screen.getByText('Nothing is scheduled yet.')).toBeTruthy();
    expect(screen.getByTestId('photo-posts-undo').textContent).toBe('Leave them all out');
    fireEvent.click(screen.getByTestId('photo-posts-undo'));
    expect(screen.getByText('Leave out all of these?')).toBeTruthy();
    expect(mocks.fetch).not.toHaveBeenCalledWith('/ours/photo-posts/b-1/undo', expect.anything());
    expect(screen.getByTestId('photo-posts-undo-yes').textContent).toBe('Yes, leave them out');
    fireEvent.click(screen.getByTestId('photo-posts-undo-yes'));
    expect((await screen.findByTestId('photo-posts-undone')).textContent).toBe('Nothing from these photos will go out.');
    expect(mocks.fetch).toHaveBeenCalledWith('/ours/photo-posts/b-1/undo', expect.anything());
  });

  it('never calls it leaving out when something may be on the calendar', async () => {
    const ask = (key: string) => post(key, { channels: [], held: { reason: 'What does this photo show?', question: true } });
    const gone = post('p0', { channels: [{ ...post('p0').channels[0], state: 'sent' }] });
    for (const [given, undo] of [
      [{ posts: [post('p0'), ask('p1'), ask('p2')] }, 'Undo all'],
      // it may go out again
      [{ posts: [gone, ask('p1'), ask('p2')] }, undefined],
      // an answer that won't load may be scheduled
      [{ posts: [ask('p1'), ask('p2')], again: ['b-2'] }, 'Undo all'],
    ] as const) {
      server.batches['b-1'] = batch(given as Partial<PhotoBatch>);
      const { unmount } = show();
      await screen.findByText('Needs you');
      expect(screen.queryByTestId('photo-posts-undo')?.textContent).toBe(undo);
      expect(screen.queryByText('Nothing is scheduled yet.')).toBeNull();
      unmount();
    }
  });

  it('asks again when one of them was scheduled since it asked', async () => {
    const face = (key: string) => post(key, { held: { reason: 'Someone’s face can be seen.', question: false } });
    server.batches['b-1'] = batch({ posts: [face('p1'), face('p2')] });
    server.post = () => ({ body: batch({ posts: [post('p1'), face('p2')] }) });
    show();
    fireEvent.click(await screen.findByTestId('photo-posts-undo'));
    expect(screen.getByText('Leave out all of these?')).toBeTruthy();
    fireEvent.click(screen.getAllByTestId('photo-posts-schedule')[0]);
    expect(await screen.findByText('1 post is scheduled')).toBeTruthy();
    expect(screen.queryByTestId('photo-posts-undo-yes')).toBeNull();
    expect(screen.getByTestId('photo-posts-undo').textContent).toBe('Undo all');
  });

  it('keeps Undo all until every post is off the calendar', async () => {
    server.batches['b-1'] = batch();
    server.post = () => ({ status: 503, body: { message: 'We couldn’t take everything off your calendar. Please try again.' } });
    show();
    fireEvent.click(await screen.findByTestId('photo-posts-undo'));
    fireEvent.click(screen.getByTestId('photo-posts-undo-yes'));
    expect((await screen.findByTestId('photo-posts-problem')).textContent).toContain('take everything off');
    // and the same after closing the page
    cleanup();
    server.batches['b-1'] = batch({ state: 'undone', gone: 0, still: 1 });
    server.post = () => ({ body: batch({ state: 'undone', gone: 0, still: 0 }) });
    show();
    expect((await screen.findByTestId('photo-posts-undone')).textContent).toBe('1 post is still on your calendar.');
    fireEvent.click(screen.getByTestId('photo-posts-undo-rest'));
    await waitFor(() => expect(screen.getByTestId('photo-posts-undone').textContent).toBe('Nothing from these photos will go out.'));
  });

  it('shows every photo and every word of a post before the owner says yes to it', async () => {
    const both = post('p2', {
      photos: ['a', 'b'].map((id) => ({ id, path: `https://media.test/${id}.jpg` })),
      channels: ['fb', 'ig'].map((id) => ({ ...post('p2').channels[0], id, identifier: id === 'fb' ? 'facebook' : 'instagram', state: 'waiting' as const, date: null, text: `Words for ${id}` })),
      held: { reason: 'Someone’s face can be seen.', question: false },
    });
    server.batches['b-1'] = batch({ posts: [both] });
    show();
    const held = await screen.findByTestId('photo-posts-held');
    expect(within(held).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['https://media.test/a.jpg', 'https://media.test/b.jpg']);
    expect(within(held).queryByText('Words for ig')).toBeNull();
    fireEvent.click(within(held).getByText('Read the words for Facebook and Instagram'));
    expect(within(held).getByText('Words for ig')).toBeTruthy();
  });

  it('keeps a photo we left out away from what needs the owner, and lets them use it', async () => {
    const copy = post('p2', { channels: [], held: { reason: 'This is nearly the same as another of your photos.', question: true, unused: true } });
    server.batches['b-1'] = batch({ posts: [post('p1'), copy] });
    show();
    await screen.findByText('Not used');
    expect(screen.queryByText('Needs you')).toBeNull();
    expect(screen.queryByTestId('photo-posts-held')).toBeNull();
    fireEvent.click(screen.getByText('Use it anyway'));
    expect(screen.getByTestId('photo-posts-held')).toBeTruthy();
    expect(screen.getByTestId('photo-posts-words')).toBeTruthy();
    // it was only left out, so there may be nothing to add
    expect((screen.getByTestId('photo-posts-schedule') as HTMLButtonElement).disabled).toBe(false);
  });

  it('says which day from the note no post has, and what a batch of one answer is', async () => {
    server.batches['b-1'] = batch({ unsaid: ['Tuesday', 'Santa and elves', '8 pm'] });
    show();
    expect((await screen.findByTestId('photo-posts-unsaid')).textContent).toContain('None of these posts mentions “Tuesday”, “Santa and elves” or “8 pm”, which');
    cleanup();
    server.batches['b-1'] = batch({ replaces: 'b-0', posts: [post('p1', { held: { reason: 'A date.', question: false } })] });
    show();
    expect(await screen.findByText('This one isn’t scheduled yet')).toBeTruthy();
    expect(screen.queryByTestId('photo-posts-unsaid')).toBeNull();
  });

  it('says when each platform’s goes out, and opens the calendar where they are', async () => {
    const at = (identifier: string, date: string) => ({ ...post('p1').channels[0], id: identifier, identifier, date });
    server.batches['b-1'] = batch({
      posts: [post('p1', { channels: [at('instagram', '2026-12-30T18:30:00.000Z'), at('facebook', '2026-12-30T12:30:00.000Z')] })],
    });
    show();
    const shown = await screen.findByTestId('photo-posts-post');
    expect(shown.textContent).toContain('Wed 30 Dec, 12:30 on Facebook, 18:30 on Instagram');
    expect(screen.getByText('Change one in your calendar').getAttribute('href')).toBe('/launches?display=list');
  });

  it('says that AI wrote each post, but not for examples', async () => {
    const face = post('p2', { held: { reason: 'Someone’s face can be seen.', question: false } });
    server.batches['b-1'] = batch({ posts: [post('p1'), face] });
    show();
    expect(await screen.findAllByText('Written by AI')).toHaveLength(2);
    cleanup();
    server.batches['b-1'] = batch({ demo: true, posts: [post('p1'), face] });
    show();
    await screen.findByText('1 post is scheduled');
    expect(screen.queryByText('Written by AI')).toBeNull();
  });

  it('sends a photo it asked about again, with the owner’s words', async () => {
    const asked = post('p2', { channels: [], held: { reason: 'What is this fitting for?', question: true } });
    server.batches['b-1'] = batch({ posts: [post('p1'), asked] });
    server.batches['b-2'] = batch({ id: 'b-2', posts: [post('p1')] });
    server.post = () => {
      server.batches['b-1'] = batch({ posts: [post('p1')], again: ['b-2'] });
      return { body: batch({ id: 'b-2', state: 'writing', posts: [] }) };
    };
    show();
    const held = await screen.findByTestId('photo-posts-held');
    expect((within(held).getByTestId('photo-posts-schedule') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(held).getByTestId('photo-posts-words'), { target: { value: 'A new stopcock' } });
    fireEvent.click(within(held).getByTestId('photo-posts-schedule'));
    await waitFor(() => expect(screen.queryByTestId('photo-posts-held')).toBeNull());
    // the one they answered counts too
    await screen.findByText('2 posts are scheduled');
    expect(sent('/ours/photo-posts/')[0]).toMatchObject({
      media: asked.photos, note: 'A new stopcock', replaces: { batch: 'b-1', post: 'p2' },
    });
  });

  it('lists the posts in the order they go out, those written after an answer too', async () => {
    const on = (key: string, date: string) => post(key, { channels: [{ ...post(key).channels[0], date }] });
    server.batches['b-1'] = batch({ posts: [on('p1', '2026-12-28T12:30:00.000Z'), on('p2', '2026-12-30T12:30:00.000Z')], again: ['b-2'] });
    server.batches['b-1'].unsaid = ['Tuesday', '8pm'];
    server.batches['b-2'] = batch({ id: 'b-2', posts: [on('p1', '2026-12-29T12:30:00.000Z')] });
    server.batches['b-2'].posts[0].channels[0].text = 'Quiz every Tuesday';
    show();
    await screen.findByText('3 posts are scheduled');
    // an answer can say what the first ones didn't
    expect(screen.getByTestId('photo-posts-unsaid').textContent).toContain('mentions “8pm”, which');
    expect(screen.getAllByTestId('photo-posts-post').map((p) => p.textContent!.slice(0, 10))).toEqual(['Mon 28 Dec', 'Tue 29 Dec', 'Wed 30 Dec']);
  });

  it('says once why several posts wait, and why the calendar still won’t take one', async () => {
    const reason = 'You’ve used all 150 scheduled posts in your free trial.';
    const waiting = (key: string, why = reason) => post(key, { held: { reason: why, question: false } });
    server.batches['b-1'] = batch({ posts: [waiting('p1', 'A date.'), waiting('p2'), waiting('p3'), waiting('p4')] });
    server.post = () => ({ body: server.batches['b-1'] });
    show();
    await waitFor(() => expect(screen.getAllByTestId('photo-posts-held')).toHaveLength(4));
    expect(screen.getAllByText(reason)).toHaveLength(1);
    fireEvent.click(within(screen.getAllByTestId('photo-posts-held')[2]).getByTestId('photo-posts-schedule'));
    expect((await screen.findByTestId('photo-posts-problem')).textContent).toContain(reason);
  });

  it('puts what needs the owner first, and says why a post isn’t on a channel', async () => {
    const none = { id: 'ig', name: 'harbour', identifier: 'instagram', date: null as string | null, state: 'failed' as const, problem: 'We couldn’t write the words for it.', text: '' };
    const on = (key: string, ...more: PhotoBatchPost['channels']) => post(key, { channels: [post(key).channels[0], ...more] });
    server.batches['b-1'] = batch({ posts: [on('p1', none), post('p2', { held: { reason: 'What is it?', question: true }, channels: [] })] });
    mocks.search = 'batch=b-1';
    const { unmount } = show();
    const waits = await screen.findByTestId('photo-posts-needs-you');
    expect(waits.compareDocumentPosition(screen.getByTestId('photo-posts-scheduled'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByTestId('photo-posts-post').textContent).toContain('Not scheduled on Instagram. We couldn’t write the words for it.');
    unmount();
    // the same for several posts is said once, above them
    server.batches['b-1'] = batch({ posts: [on('p1', none), on('p2', none)] });
    show();
    expect((await screen.findByTestId('photo-posts-missed')).textContent).toBe('2 posts aren’t scheduled on Instagram. We couldn’t write the words for it.');
    for (const row of screen.getAllByTestId('photo-posts-post')) expect(row.textContent).not.toContain('Not scheduled');
  });

  it('tries a channel again that a post missed', async () => {
    const missed = { id: 'ig', name: 'harbour', identifier: 'instagram', date: null as string | null, state: 'failed' as const, problem: 'We couldn’t schedule this one. Please try again.', text: 'Words' };
    const [fb] = post('p1').channels;
    server.batches['b-1'] = batch({ posts: [post('p1', { channels: [fb, missed] })] });
    server.post = () => ({ body: server.batches['b-1'] });
    mocks.search = 'batch=b-1';
    show();
    const button = await screen.findByTestId('photo-posts-retry');
    expect(button.textContent).toBe('Try Instagram again');
    fireEvent.click(button);
    expect(await screen.findByText('Still not scheduled on Instagram. We couldn’t schedule this one. Please try again.')).toBeTruthy();
    server.post = () => ({ body: batch({ posts: [post('p1', { channels: [fb, { ...missed, date: fb.date, state: 'scheduled', problem: null }] })] }) });
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByTestId('photo-posts-retry')).toBeNull());
    expect(screen.queryByText(/Still not scheduled/)).toBeNull();
  });

  it('names the Pages the posts are on when there are several, and shows a year that is far away', async () => {
    const [fb] = post('p1').channels;
    const on = (n: number) => ({ ...fb, id: `fb${n}`, name: `Page ${n}` });
    mocks.search = 'batch=b-1';
    server.overview = overview({ channels: [FACEBOOK, { ...FACEBOOK, id: 'fb2', name: 'Page 2' }] });
    server.batches['b-1'] = batch({ posts: [post('p1', { channels: [{ ...on(2), date: '2040-12-08T12:30:00.000Z' }] })] });
    const { unmount } = show();
    expect(await screen.findByText('On Page 2')).toBeTruthy();
    expect(screen.getByTestId('photo-posts-post').textContent).toContain('Sat 8 Dec 2040, 12:30');
    unmount();
    server.batches['b-1'] = batch({ posts: [post('p1', { channels: [1, 2, 3, 4, 5].map(on) })] });
    show();
    expect(await screen.findByText('On 5 channels')).toBeTruthy();
  });

  it('says what became of the posts later on', async () => {
    const as = (...states: PhotoBatchPost['channels'][number]['state'][]) =>
      batch({ posts: states.map((state, i) => post(`p${i}`, { channels: [{ ...post(`p${i}`).channels[0], state }] })) });
    mocks.search = 'batch=b-1';
    for (const [given, said] of [
      [as('scheduled', 'sent', 'removed'), '1 post is scheduled'],
      [as('sent', 'sent', 'failed'), '2 posts have gone out'],
      [as('removed', 'draft'), 'Nothing is scheduled now'],
    ] as const) {
      server.batches['b-1'] = given;
      const { unmount } = show();
      expect(await screen.findByRole('heading', { level: 1, name: said })).toBeTruthy();
      if (said.startsWith('2')) expect(screen.getByText('This didn’t go out on Facebook. Your calendar says why.')).toBeTruthy();
      unmount();
    }
  });

  it('schedules or leaves out one that only needs a yes, and keeps it when that fails', async () => {
    const face = post('p2', { held: { reason: 'Someone’s face can be seen.', question: false } });
    server.batches['b-1'] = batch({ posts: [face] });
    server.post = () => ({ status: 409, body: { message: 'These posts changed a moment ago. Please check them and try again.' } });
    show();
    expect(await screen.findByRole('heading', { level: 1, name: '1 post needs a quick look' })).toBeTruthy();
    expect(screen.getByText('Nothing is scheduled yet.')).toBeTruthy();
    // it has its own "Leave it out"
    expect(screen.queryByTestId('photo-posts-undo')).toBeNull();
    fireEvent.click(screen.getByTestId('photo-posts-schedule'));
    expect((await screen.findByTestId('photo-posts-problem')).textContent).toContain('changed a moment ago');
    server.post = () => ({ body: batch({ posts: [post('p2')] }) });
    fireEvent.click(screen.getByTestId('photo-posts-schedule'));
    expect(await screen.findByText('1 post is scheduled')).toBeTruthy();
    expect(mocks.fetch).toHaveBeenCalledWith('/ours/photo-posts/b-1/posts/p2/schedule', expect.anything());
  });

  it('shows how it really is when only the answer was lost', async () => {
    server.batches['b-1'] = batch({ posts: [post('p2', { held: { reason: 'Someone’s face can be seen.', question: false } })] });
    server.post = () => {
      server.batches['b-1'] = batch({ posts: [post('p2')] });
      return { status: 502, body: {} };
    };
    show();
    fireEvent.click(await screen.findByTestId('photo-posts-schedule'));
    expect(await screen.findByText('1 post is scheduled')).toBeTruthy();
  });

  it('says for which channel a post has gone, or was taken off the calendar', async () => {
    const [fb] = post('p1').channels;
    const ig = { ...fb, id: 'ig', identifier: 'instagram', date: '2026-12-28T18:30:00.000Z', text: 'Words for ig' };
    server.batches['b-1'] = batch({ posts: [post('p1', { channels: [{ ...fb, state: 'sent' }, ig] }), post('p2', { channels: [{ ...fb, state: 'removed' }, ig] }), post('p3', { channels: [{ ...fb, state: 'removed' }, { ...ig, state: 'removed' }] })] });
    show();
    const [one, two, three] = await screen.findAllByTestId('photo-posts-post');
    expect(one.textContent).toContain('Mon 28 Dec, 12:30 on Facebook, 18:30 on Instagram. Gone out on Facebook');
    expect(two.textContent).toContain('18:30 on Instagram. Taken off your calendar for Facebook');
    expect(two.textContent).toContain('Words for ig');
    expect(three.textContent).toMatch(/18:30 on Instagram\. Taken off your calendar(?! for)/);
  });

  it('says what went wrong when nothing could be written', async () => {
    server.batches['b-1'] = batch({ state: 'failed', reason: 'We couldn’t write your posts, so nothing was scheduled. Please try again.', posts: [] });
    show();
    expect(await screen.findByText('That didn’t work')).toBeTruthy();
    expect(screen.getByTestId('photo-posts-problem').textContent).toContain('nothing was scheduled');
  });

  it('never shows another business’s posts', async () => {
    server.batches['b-1'] = batch({ organizationId: 'org-2' });
    show();
    expect(await screen.findByText(/You’ve switched to another business/)).toBeTruthy();
    expect(screen.queryByText('Words for p1')).toBeNull();
  });
});

describe('where it starts', () => {
  it('says so while it is off, and shows nothing above the calendar', async () => {
    server.overview = { on: false };
    show();
    expect(await screen.findByText(/This isn’t switched on yet/)).toBeTruthy();
    cleanup();
    const { container } = show(PhotoPostsBar);
    await act(async () => undefined);
    expect(container.innerHTML).toBe('');
  });

  it('sends an owner without a channel to connect one', async () => {
    server.overview = overview({ channels: [TIKTOK] });
    show();
    expect((await screen.findByTestId('photo-posts-no-channel')).textContent).toContain('None of your channels can take these posts now.');
  });

  it('hands photos chosen above the calendar to the page', async () => {
    show(PhotoPostsBar);
    fireEvent.change(await screen.findByTestId('photo-posts-choose-input'), { target: { files: files('a.jpg') } });
    expect(mocks.push).toHaveBeenCalledWith('/photo-posts');
    cleanup();
    show();
    await waitFor(() => expect(tiles('ready')).toHaveLength(1));
  });
});
