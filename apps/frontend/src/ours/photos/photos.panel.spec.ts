// @vitest-environment jsdom
// OURS: "Your photos" (photo touch-ups). When the photos can't be read again,
// the panel says so and keeps what the owner is typing.
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { PhotosOverview } from '@gitroom/frontend/ours/photos/photos.hooks';

const photos = vi.hoisted(() => ({ value: {} as { data?: unknown; error?: unknown; mutate: () => void } }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => vi.fn() }));
vi.mock('@gitroom/frontend/ours/photos/photos.hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gitroom/frontend/ours/photos/photos.hooks')>()),
  usePhotos: () => photos.value,
}));
vi.mock('@gitroom/frontend/ours/graphics/graphics.hooks', () => ({ usePhotoImage: () => ({ data: undefined, error: undefined }) }));

import { PhotosPanel } from './photos.panel';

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
