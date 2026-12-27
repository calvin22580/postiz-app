// @vitest-environment jsdom
// OURS: "Your photos" (photo touch-ups). When the photos can't be read again,
// the panel says so and keeps what the owner is typing.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { PhotosOverview } from '@gitroom/frontend/ours/photos/photos.hooks';

const serverFetch = vi.hoisted(() => vi.fn());
const photos = vi.hoisted(() => ({ value: {} as { data?: unknown; error?: unknown; mutate: () => void } }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => serverFetch }));
vi.mock('@gitroom/frontend/ours/photos/photos.hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gitroom/frontend/ours/photos/photos.hooks')>()),
  usePhotos: () => photos.value,
}));
vi.mock('@gitroom/frontend/ours/graphics/graphics.hooks', () => ({ usePhotoImage: () => ({ data: undefined, error: undefined }) }));

import { PhotosPanel, type PhotoInPost } from './photos.panel';

afterEach(cleanup);

const overview = {
  on: true,
  demo: false,
  kinds: [{ key: 'light', label: 'Better light', hint: 'Brighter' }],
  allowance: { used: 0, limit: 5, resetsOn: null },
  brandColour: '#1F5F5B',
  maxPhotos: 30,
  maxBytes: 1,
  maxEditsPerPhoto: 5,
  removeNoteMax: 100,
  askNoteMax: 200,
  askExamples: [],
  words: {
    max: 60,
    places: [{ key: 'bottom', label: 'Bottom' }],
    styles: [{ key: 'band', label: 'Band' }],
    hasLogo: false,
  },
  photos: [
    {
      id: 'p1',
      createdAt: '2026-12-22T10:00:00.000Z',
      width: 800,
      height: 600,
      originalPath: 'https://media.example/p1.jpeg',
      edit: null,
      editsLeft: 5,
      useEdited: false,
      canPost: true,
      words: null,
      version: 1,
    },
  ],
} as unknown as PhotosOverview;

const panel = () => createElement(PhotosPanel, { onChanged: async () => undefined });
const words = () => screen.getByTestId<HTMLInputElement>('photo-words-text');

it('keeps the photos, and words not saved yet, when they can’t be read again', () => {
  const mutate = vi.fn();
  photos.value = { data: overview, mutate };
  const { rerender } = render(panel());
  fireEvent.click(screen.getByTestId('photo-grid').querySelector('button')!);
  fireEvent.change(words(), { target: { value: 'Open late' } });

  photos.value = { data: overview, error: new Error('offline'), mutate };
  rerender(panel());
  expect(words().value).toBe('Open late');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(mutate).toHaveBeenCalledTimes(1);

  photos.value = { data: overview, mutate };
  rerender(panel());
  expect(words().value).toBe('Open late');
  expect(screen.queryByTestId('photos-load-error')).toBeNull();
});

it('shows nothing when the first read fails, or touch-ups are off', () => {
  for (const value of [{ error: new Error('offline') }, { data: { on: false }, error: new Error('offline') }]) {
    photos.value = { ...value, mutate: vi.fn() };
    expect(render(panel()).container.innerHTML).toBe('');
    cleanup();
  }
});

// The Photos screen: a photo opens in the post editor
const use = (over: Partial<PhotoInPost> = {}): PhotoInPost => ({ open: vi.fn(async () => null), busy: false, channels: 'ready', ...over });
const open = (props: PhotoInPost, data = overview, weeklyPosts = false) => {
  photos.value = { data, mutate: vi.fn() };
  render(createElement(PhotosPanel, { use: props, weeklyPosts }));
  fireEvent.click(screen.getByTestId('photo-tile'));
};
const useButton = () => screen.getByTestId<HTMLButtonElement>('photo-use-button');
const on = overview as Extract<PhotosOverview, { on: true }>;

it('opens the photo in a post, and says why when it can’t', async () => {
  const props = use();
  open(props);
  fireEvent.click(useButton());
  expect(props.open).toHaveBeenCalledWith(on.photos[0]);
  cleanup();

  open(use({ open: vi.fn(async () => ({ message: 'This photo changed after you opened it. Check it, then try again.', reload: true })) }));
  fireEvent.click(useButton());
  expect(await screen.findByText('This photo changed after you opened it. Check it, then try again.')).toBeTruthy();
  expect(photos.value.mutate).toHaveBeenCalledTimes(1);
});

it('waits for typed words to be saved, and for a channel to post to', () => {
  open(use());
  expect(useButton().disabled).toBe(false);
  fireEvent.change(words(), { target: { value: 'Open on Sundays' } });
  expect(useButton().disabled).toBe(true);
  expect(screen.getByTestId('photo-use').textContent).toContain('aren’t on the picture yet');
  fireEvent.change(words(), { target: { value: '' } });
  expect(useButton().disabled).toBe(false);
  cleanup();

  // an empty list may be one that couldn't be read, so it can still be tried
  open(use({ channels: 'none' }));
  expect(useButton().disabled).toBe(false);
  expect(screen.getByText('Add a channel').getAttribute('href')).toBe('/launches?onboarding=true');
  cleanup();
  open(use({ channels: 'unusable' }));
  expect(useButton().disabled).toBe(true);
  expect(screen.getByTestId('photo-use').textContent).toContain('None of your channels can take a post');
});

it('counts words as saved once the server has tidied them, or their logo is gone', async () => {
  const kept = { text: 'Open late every day', line: '', place: 'bottom', style: 'band', logo: false };
  const saved = { ...on, photos: [{ ...on.photos[0], words: kept, version: 2 }] } as unknown as PhotosOverview;
  serverFetch.mockResolvedValueOnce({ ok: true, json: async () => saved });
  photos.value = { data: overview, mutate: vi.fn() };
  const { rerender } = render(createElement(PhotosPanel, { use: use() }));
  fireEvent.click(screen.getByTestId('photo-tile'));
  fireEvent.change(words(), { target: { value: 'Open late  every day' } });
  await act(async () => void fireEvent.click(screen.getByTestId('photo-words-save')));
  photos.value = { data: saved, mutate: vi.fn() };
  rerender(createElement(PhotosPanel, { use: use() }));
  expect(words().value).toBe('Open late every day');
  expect(useButton().disabled).toBe(false);
  cleanup();

  // a logo deleted since isn't a change the owner made
  open(use(), { ...on, photos: [{ ...on.photos[0], words: { ...kept, logo: true } }] } as unknown as typeof on);
  expect(useButton().disabled).toBe(false);
});

it('shows no touch-ups on a plan without them, and no use for an unfinished advert', () => {
  const none = { ...on, allowance: { used: 0, limit: 0, resetsOn: null as string | null } };
  open(use(), none);
  for (const id of ['photos-allowance', 'photo-edit-kind', 'photo-edited']) expect(screen.queryByTestId(id)).toBeNull();
  expect(screen.getByTestId('photo-original')).toBeTruthy();
  cleanup();

  open(use(), { ...none, photos: [{ ...on.photos[0], canPost: false }] });
  expect(screen.queryByTestId('photo-use')).toBeNull();
  cleanup();

  // on the weekly posts screen each post has its own photo picker
  photos.value = { data: overview, mutate: vi.fn() };
  render(panel());
  fireEvent.click(screen.getByTestId('photo-tile'));
  expect(screen.queryByTestId('photo-use')).toBeNull();
  expect(screen.getByTestId('photo-edit-kind')).toBeTruthy();
});

it('says so when the open photo was deleted somewhere else', () => {
  photos.value = { data: overview, mutate: vi.fn() };
  const { rerender } = render(createElement(PhotosPanel, { use: use() }));
  fireEvent.click(screen.getByTestId('photo-tile'));
  expect(screen.queryByTestId('photo-gone')).toBeNull();
  photos.value = { data: { ...on, photos: [] }, mutate: vi.fn() };
  rerender(createElement(PhotosPanel, { use: use() }));
  expect(screen.getByTestId('photo-gone')).toBeTruthy();
});
