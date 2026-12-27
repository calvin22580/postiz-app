// @vitest-environment jsdom
// OURS: the photo picker on a weekly post (photo touch-ups) waits, like the
// layout, while another change to the post is on its way, and holds approval
// while its own change saves.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Caption } from '@gitroom/frontend/ours/captions/captions.hooks';

const serverFetch = vi.hoisted(() => vi.fn());
const photos = vi.hoisted(() => ({
  error: undefined as unknown,
  reload: vi.fn(async () => undefined),
  list: [{ id: 'p1', originalPath: '/uploads/p1.jpg', useEdited: false, canPost: true, edit: null }] as unknown[],
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => serverFetch }));
vi.mock('@gitroom/frontend/ours/photos/photos.hooks', () => ({
  usePhotos: () => ({
    data: { on: true, photos: photos.list },
    error: photos.error,
    mutate: photos.reload,
  }),
  photoShown: (p: { originalPath: string }) => p.originalPath,
}));

import { CaptionPhotoPicker } from './caption.photo.picker';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

afterEach(() => {
  cleanup();
  serverFetch.mockReset();
  photos.reload.mockClear();
  photos.error = undefined;
  photos.list = [{ id: 'p1', originalPath: '/uploads/p1.jpg', useEdited: false, canPost: true, edit: null }];
});

const caption = (photo: Caption['graphic']['photo'] = null) =>
  ({ id: 'caption-1', graphic: { photo } }) as unknown as Caption;

it('locks every button while another change to the post is on its way', () => {
  render(createElement(CaptionPhotoPicker, { caption: caption({ id: 'p1', edited: false, demo: false, madeWithAi: false, advert: false, version: 1 }), onChanged: vi.fn(), disabled: true }));
  expect((screen.getByTestId('caption-photo-open') as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByTestId('caption-photo-clear') as HTMLButtonElement).disabled).toBe(true);
});

it('says it is saving until the posts have reloaded, so approval waits for it', async () => {
  serverFetch.mockResolvedValueOnce({ ok: true });
  let reloaded: (value?: unknown) => void = () => undefined;
  const onChanged = vi.fn(() => new Promise((resolve) => { reloaded = resolve; }));
  const onSaving = vi.fn();
  render(createElement(CaptionPhotoPicker, { caption: caption(), onChanged, onSaving }));
  fireEvent.click(screen.getByTestId('caption-photo-open'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('caption-photo-option'));
  });
  expect(serverFetch).toHaveBeenCalledWith('/ours/captions/caption-1/photo', expect.objectContaining({ method: 'PUT' }));
  expect(onSaving.mock.calls).toEqual([[true]]);
  expect((screen.getByTestId('caption-photo-open') as HTMLButtonElement).disabled).toBe(true);
  await act(async () => reloaded());
  expect(onSaving.mock.calls).toEqual([[true], [false]]);
});

it('says so when the change was saved but the posts can’t be reloaded', async () => {
  serverFetch.mockResolvedValueOnce({ ok: true });
  const onChanged = vi.fn(async () => { throw new Error('offline'); });
  render(createElement(CaptionPhotoPicker, { caption: caption(), onChanged }));
  fireEvent.click(screen.getByTestId('caption-photo-open'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('caption-photo-option'));
  });
  expect(screen.getByRole('alert').textContent).toContain('Reload this page to see it');
});

it('shows the post and the photos as they are now when a change is refused (a photo deleted as it was chosen)', async () => {
  serverFetch.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Photo not found' }), { status: 404 }));
  const onChanged = vi.fn(async () => undefined);
  render(createElement(CaptionPhotoPicker, { caption: caption(), onChanged }));
  fireEvent.click(screen.getByTestId('caption-photo-open'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('caption-photo-option'));
  });
  expect(screen.getByRole('alert').textContent).toContain('Photo not found');
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(photos.reload).toHaveBeenCalledTimes(1);
});

it('asks for a reload when the change is refused and the post can’t be read again', async () => {
  serverFetch.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Photo not found' }), { status: 404 }));
  render(createElement(CaptionPhotoPicker, { caption: caption(), onChanged: vi.fn(async () => { throw new Error('offline'); }) }));
  fireEvent.click(screen.getByTestId('caption-photo-open'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('caption-photo-option'));
  });
  expect(screen.getByRole('alert').textContent).toBe('Photo not found. Reload this page to see the post as it is now.');
});

it('offers no photos after a switch to another business in another tab', () => {
  photos.error = new BusinessSwitchedError();
  render(createElement(CaptionPhotoPicker, { caption: caption(), onChanged: vi.fn() }));
  expect(screen.queryByTestId('caption-photo-picker')).toBeNull();
});

it('still says why when the photo deleted was the last one', async () => {
  serverFetch.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Photo not found' }), { status: 404 }));
  const view = render(createElement(CaptionPhotoPicker, { caption: caption(), onChanged: vi.fn(async () => undefined) }));
  fireEvent.click(screen.getByTestId('caption-photo-open'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('caption-photo-option'));
  });
  // the reload finds no photos left
  photos.list = [];
  view.rerender(createElement(CaptionPhotoPicker, { caption: caption(), onChanged: vi.fn(async () => undefined) }));
  expect(screen.getByRole('alert').textContent).toContain('Photo not found');
  // with nothing left to choose from, there's nothing to open
  expect(screen.queryByTestId('caption-photo-open')).toBeNull();
  expect(screen.queryByRole('listbox')).toBeNull();
});
