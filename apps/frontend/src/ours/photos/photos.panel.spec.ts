// @vitest-environment jsdom
// OURS: adding several photos at once to "Your photos": one that can't be
// used never holds up the rest, and the owner is told which one and why.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const serverFetch = vi.hoisted(() => vi.fn());
const mocks = vi.hoisted(() => ({ data: {} as any, mutate: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => serverFetch }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'org-1' }) }));
vi.mock('@gitroom/frontend/components/layout/set.timezone', () => ({ newDayjs: () => ({ format: () => '23/12/2026' }) }));
vi.mock('@gitroom/frontend/ours/photos/photos.hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./photos.hooks')>()),
  usePhotos: () => ({ data: mocks.data, error: undefined, mutate: mocks.mutate }),
}));

import { PhotosPanel } from './photos.panel';

const overview = (count: number) => ({
  on: true, organizationId: 'org-1', demo: true, kinds: [{ key: 'light', label: 'Better light', hint: '' }], allowance: { used: 0, limit: 5, resetsOn: null },
  brandColour: '#000000', maxPhotos: 4, maxBytes: 1024 * 1024, maxEditsPerPhoto: 5, removeNoteMax: 200, askNoteMax: 300, askExamples: [], words: null,
  photos: Array.from({ length: count }, (_, i) => ({ id: `p${count - i}`, createdAt: '', width: 1, height: 1, originalPath: `/${i}.jpg`, edit: null, editsLeft: 5, useEdited: false, words: null, leftOut: null, version: 1 })),
});
const file = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: 'image/jpeg' });
const choose = async (...files: File[]) => {
  fireEvent.click(screen.getByTestId('photo-own-checkbox'));
  await act(async () => { fireEvent.change(screen.getByTestId('photo-input'), { target: { files } }); });
  await vi.waitFor(() => expect(screen.queryByText(/^Adding/)).toBeNull());
};

beforeEach(() => {
  mocks.data = overview(0);
  mocks.mutate.mockReset().mockImplementation((next: any) => { if (next) mocks.data = next; });
});
afterEach(() => {
  cleanup();
  serverFetch.mockReset();
});

it('adds the good ones, names the ones it couldn’t, and stays open to say so', async () => {
  let added = 0;
  serverFetch.mockImplementation(async (_: string, { body }: { body: string }) => {
    expect(JSON.parse(body)).toMatchObject({ ownPhoto: true, organizationId: 'org-1' });
    if (serverFetch.mock.calls.length === 2) return new Response(JSON.stringify({ message: 'Choose a JPEG, PNG or WebP photo.' }), { status: 400 });
    return new Response(JSON.stringify(overview(++added)));
  });
  render(createElement(PhotosPanel, { forMonth: 'this' }));
  // touch-ups come later, once a photo is opened
  expect(screen.queryByTestId('photos-allowance')).toBeNull();
  await choose(file('door.jpg'), file('leaflet.jpg'), file('huge.jpg', 1024 * 1024 + 1), file('loaf.jpg'), file('van.jpg'), file('shop.jpg'), file('one-too-many.jpg'));
  // the two that couldn't be added took no space
  expect(serverFetch).toHaveBeenCalledTimes(5);
  expect(screen.getAllByTestId('photo-tile')).toHaveLength(4);
  expect(screen.getByRole('alert').textContent).toBe(
    'leaflet.jpg: Choose a JPEG, PNG or WebP photo.' + 'huge.jpg: This photo is too big. Use one under 1 MB.' + 'You can keep 4 photos, so we left out the last 1.'
  );
});

it('stops at a refusal that isn’t about the photo', async () => {
  serverFetch.mockResolvedValue(new Response(JSON.stringify({ message: 'You switched to another business.' }), { status: 409 }));
  render(createElement(PhotosPanel));
  await choose(file('door.jpg'), file('loaf.jpg'));
  expect(serverFetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert').textContent).toContain('You switched to another business.');
  expect(mocks.mutate).not.toHaveBeenCalled();
});

it('opens a photo added on its own, ready for a touch-up', async () => {
  serverFetch.mockResolvedValue(new Response(JSON.stringify(overview(1))));
  render(createElement(PhotosPanel));
  await choose(file('door.jpg'));
  expect(screen.getByTestId('photo-detail')).toBeTruthy();
  expect(screen.getByTestId('photo-add').className).toContain('hidden');
  expect(screen.getByRole('status').textContent).toBe('1 photo added.');
});

it('names the photos it never got to, after a problem that isn’t about one of them', async () => {
  serverFetch.mockResolvedValueOnce(new Response(JSON.stringify(overview(1)))).mockResolvedValueOnce(new Response('', { status: 502 }));
  render(createElement(PhotosPanel));
  await choose(file('a.jpg'), file('b.jpg'), file('c.jpg'), file('d.jpg'));
  expect(serverFetch).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('alert').textContent).toBe('b.jpg: We couldn’t add this photo. Please try again.We stopped there. Not added: c.jpg, d.jpg.');
  cleanup();
  serverFetch.mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
  render(createElement(PhotosPanel));
  await choose(file('door.jpg'));
  expect(screen.getByRole('alert').textContent).toBe('The connection dropped. Check it, then try again.');
});

it('goes on adding while another photo is open, and still says what went wrong', async () => {
  mocks.data = overview(1);
  let answer = (_: Response) => undefined as void;
  serverFetch.mockImplementation(() => new Promise<Response>((resolve) => { answer = resolve; }));
  const onAdding = vi.fn();
  render(createElement(PhotosPanel, { forMonth: 'next', onAdding }));
  fireEvent.click(screen.getByTestId('photo-add-tile'));
  fireEvent.click(screen.getByTestId('photo-own-checkbox'));
  await act(async () => { fireEvent.change(screen.getByTestId('photo-input'), { target: { files: [file('a.jpg'), file('b.jpg')] } }); });
  await vi.waitFor(() => expect(serverFetch).toHaveBeenCalledTimes(1));
  expect(onAdding.mock.lastCall).toEqual([true]);
  fireEvent.click(screen.getByTestId('photo-tile'));
  expect(screen.getByTestId('photo-add').className).toContain('hidden');
  expect(screen.getByTestId('photo-add-tile').textContent).toContain('Adding 1 of 2…');
  // no second batch over the first
  fireEvent.click(screen.getByTestId('photo-add-tile'));
  expect((screen.getByTestId('photo-add-button') as HTMLButtonElement).disabled).toBe(true);
  await act(async () => answer(new Response(JSON.stringify(overview(2)))));
  await vi.waitFor(() => expect(serverFetch).toHaveBeenCalledTimes(2));
  await act(async () => answer(new Response(JSON.stringify({ message: 'Choose a JPEG, PNG or WebP photo.' }), { status: 400 })));
  await vi.waitFor(() => expect(screen.getByRole('alert').textContent).toBe('b.jpg: Choose a JPEG, PNG or WebP photo.'));
  expect(screen.getByRole('status').textContent).toBe('1 photo added.');
  expect(onAdding.mock.lastCall).toEqual([false]);
});

it('says which photos a month leaves out, and why, but not on the weekly posts', () => {
  mocks.data = overview(2);
  mocks.data.photos[0].leftOut = 'it’s too dark or blurred to make out.';
  render(createElement(PhotosPanel, { forMonth: 'next' }));
  const [dark, fine] = screen.getAllByTestId('photo-tile');
  expect([dark.textContent, fine.textContent]).toEqual(['Not used', '']);
  expect(dark.getAttribute('aria-label')).toContain('not used in your months');
  fireEvent.click(dark);
  expect(screen.getByTestId('photo-left-out').textContent).toBe('We leave this photo out of your months, because it’s too dark or blurred to make out.');
  expect(screen.getByTestId('photo-original-used').textContent).toBe('Not used in your months');
  cleanup();
  render(createElement(PhotosPanel));
  expect(screen.getAllByTestId('photo-tile')[0].textContent).toBe('');
  fireEvent.click(screen.getAllByTestId('photo-tile')[0]);
  expect(screen.getByTestId('photo-original-used').textContent).toBe('Used in your posts');
});

it('says nothing about touch-ups on a plan without them', () => {
  mocks.data = { ...overview(1), allowance: { used: 0, limit: 0, resetsOn: null } };
  render(createElement(PhotosPanel, { forMonth: 'this' }));
  fireEvent.click(screen.getByTestId('photo-tile'));
  expect(screen.getByTestId('photo-detail')).toBeTruthy();
  expect(screen.getByTestId('photo-touch-up').className).toContain('hidden');
  for (const id of ['photos-allowance', 'photos-demo-notice', 'photo-edited']) expect(screen.queryByTestId(id)).toBeNull();
  cleanup();

  // one touched up on an earlier plan can still be swapped back
  mocks.data = { ...mocks.data, photos: [{ ...mocks.data.photos[0], useEdited: true, edit: { status: 'READY', path: '/t.jpg', pathLabel: 'Better light', kind: 'light', demo: false, error: null } }] };
  render(createElement(PhotosPanel, { forMonth: 'this' }));
  fireEvent.click(screen.getByTestId('photo-tile'));
  expect(screen.getByTestId('photo-original-use')).toBeTruthy();
  expect(screen.getByTestId('photo-edited-badge').textContent).toContain('Better light');
});
