// @vitest-environment jsdom
// OURS: the photo picker on a weekly post (photo touch-ups) waits, like the
// layout, while another change to the post is on its way, and holds approval
// while its own change saves.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Caption } from '@gitroom/frontend/ours/captions/captions.hooks';

const serverFetch = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => serverFetch }));
vi.mock('@gitroom/frontend/ours/photos/photos.hooks', () => ({
  usePhotos: () => ({
    data: { on: true, photos: [{ id: 'p1', originalPath: '/uploads/p1.jpg', useEdited: false, edit: null }] },
  }),
  photoShown: (p: { originalPath: string }) => p.originalPath,
}));

import { CaptionPhotoPicker } from './caption.photo.picker';

afterEach(() => {
  cleanup();
  serverFetch.mockReset();
});

const caption = (photo: Caption['graphic']['photo'] = null) =>
  ({ id: 'caption-1', graphic: { photo } }) as unknown as Caption;

it('locks every button while another change to the post is on its way', () => {
  render(createElement(CaptionPhotoPicker, { caption: caption({ id: 'p1', edited: false, demo: false, version: 1 }), onChanged: vi.fn(), disabled: true }));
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
