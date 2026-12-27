// @vitest-environment jsdom
// OURS (2026-12-27): the Photos screen opens a photo in the ordinary post
// editor, as a picture from the media library.
import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PhotoInPost } from './photos.panel';

const state = vi.hoisted(() => ({
  photos: {} as { data?: unknown; error?: unknown; mutate: () => void },
  channels: {} as { data?: unknown[]; isLoading?: boolean; mutate?: () => Promise<unknown> },
  fetch: vi.fn(),
  openModal: vi.fn(),
  closeAll: vi.fn(),
  use: null as PhotoInPost | null,
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => state.fetch }));
vi.mock('@gitroom/frontend/ours/photos/photos.hooks', () => ({ usePhotos: () => state.photos }));
vi.mock('@gitroom/frontend/ours/photos/photos.panel', () => ({
  aboutPhotos: () => 'About your photos.',
  PhotosPanel: ({ use }: { use: PhotoInPost }) => {
    state.use = use;
    return null;
  },
}));
vi.mock('@gitroom/frontend/ours/graphics/brand.kit.panel', () => ({ BrandKitPanel: () => createElement('div', { 'data-testid': 'brand-kit' }) }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({ usePlanFeatures: () => ({ data: { weeklyPosts: false } }) }));
vi.mock('@gitroom/frontend/components/new-launch/add.edit.modal', () => ({ AddEditModal: () => null }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({ useIntegrationList: () => state.channels }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => ({ openModal: state.openModal, closeAll: state.closeAll }) }));
vi.mock('@gitroom/frontend/components/layout/set.timezone', () => ({ fromUtc: (date: string) => date }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'org-1' }) }));

import { PhotosPage } from './photos.page';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

const on = { on: true, words: {}, adverts: null as null, allowance: { limit: 0 } };
const photo = { id: 'p1', version: 7 } as Parameters<PhotoInPost['open']>[0];
const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const answers = (copy: ReturnType<typeof answer>, slot = answer({ date: '2026-12-28T09:00:00' })) =>
  state.fetch.mockImplementation(async (path: string) => (path === '/posts/find-slot' ? slot : copy));
const openPhoto = async () => {
  let refused: Awaited<ReturnType<PhotoInPost['open']>> = null;
  await act(async () => {
    refused = await state.use!.open(photo);
  });
  return refused;
};

beforeEach(() => {
  state.photos = { data: on, mutate: vi.fn() };
  state.channels = { data: [{ id: 'sbx', name: 'Sandbox' }] };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('opens the post editor with the picture, at the next free time, and says when the post is saved', async () => {
  answers(answer({ id: 'media-1', path: 'https://media.example/1.jpeg' }));
  render(createElement(PhotosPage));
  expect(await openPhoto()).toBeNull();
  expect(state.fetch).toHaveBeenLastCalledWith('/ours/photos/p1/copy', { method: 'POST', body: JSON.stringify({ version: 7 }) });
  const { children: editor } = state.openModal.mock.calls[0][0];
  expect(editor.props).toMatchObject({
    date: '2026-12-28T09:00:00',
    integrations: [{ id: 'sbx' }],
    selectedChannels: ['sbx'],
    onlyValues: [{ content: '', image: [{ id: 'media-1', path: 'https://media.example/1.jpeg' }] }],
  });

  // closed without saving
  act(() => editor.props.onClose());
  expect(screen.queryByTestId('photos-post-saved')).toBeNull();
  act(() => {
    editor.props.mutate();
    editor.props.onClose();
  });
  expect(screen.getByRole('status').textContent).toBe('Your post is saved in your calendar.');
});

it('doesn’t say the post is saved when the editor couldn’t tell', async () => {
  answers(answer({ id: 'media-1', path: 'https://media.example/1.jpeg' }));
  render(createElement(PhotosPage));
  expect(await openPhoto()).toBeNull();
  const { children: editor } = state.openModal.mock.calls[0][0];
  // no answer from the server: the editor asks for a refresh and stays open
  editor.props.mutate();
  await new Promise((resolve) => setTimeout(resolve));
  act(() => editor.props.onClose());
  expect(screen.queryByTestId('photos-post-saved')).toBeNull();
});

it('opens nothing when the photo changed, or the editor can’t open', async () => {
  answers(answer({ message: 'This photo changed after you opened it. Check it, then try again.' }, 409));
  render(createElement(PhotosPage));
  expect(await openPhoto()).toEqual({ message: 'This photo changed after you opened it. Check it, then try again.', reload: true });

  const failed = { message: 'We couldn’t open the post editor. Please try again.', reload: false };
  state.fetch.mockClear();
  answers(answer({}), answer({}, 500));
  expect(await openPhoto()).toEqual(failed);
  // no copy is made for an editor that can't open
  expect(state.fetch).toHaveBeenCalledTimes(1);
  state.fetch.mockRejectedValue(new Error('offline'));
  expect(await openPhoto()).toEqual(failed);
  expect(state.openModal).not.toHaveBeenCalled();
});

it('offers only channels that can take a post, and tries again when none were read', async () => {
  const signIn = { id: 'fb', refreshNeeded: true };
  answers(answer({ id: 'media-1', path: 'https://media.example/1.jpeg' }));
  for (const [channels, expected] of [
    [{ data: [], isLoading: true }, 'ready'],
    [{ data: [] }, 'none'],
    [{ data: [signIn, { id: 'ig', disabled: true }, { id: 'li', inBetweenSteps: true }] }, 'unusable'],
    [{ data: [signIn, { id: 'sbx' }] }, 'ready'],
  ] as const) {
    cleanup();
    state.channels = channels as unknown as typeof state.channels;
    render(createElement(PhotosPage));
    expect(state.use!.channels).toBe(expected);
  }
  // the only one that can take it is chosen
  expect(await openPhoto()).toBeNull();
  expect(state.openModal.mock.calls[0][0].children.props.selectedChannels).toEqual(['sbx']);

  // an empty list may be one that couldn't be read
  cleanup();
  state.fetch.mockClear();
  const mutate = vi.fn<() => Promise<unknown>>(async () => undefined);
  state.channels = { data: [], mutate };
  render(createElement(PhotosPage));
  expect(await openPhoto()).toEqual({ message: 'We couldn’t open the post editor. Please try again.', reload: false });
  mutate.mockResolvedValueOnce([]);
  expect(await openPhoto()).toEqual({ message: 'Add a channel first, then use your photo in a post.', reload: false });
  expect(state.fetch).not.toHaveBeenCalled();
  mutate.mockResolvedValueOnce([{ id: 'sbx' }]);
  expect(await openPhoto()).toBeNull();
});

it('says when the photos can’t be read, or the tools aren’t switched on', () => {
  state.photos = { error: new Error('down'), mutate: vi.fn() };
  render(createElement(PhotosPage));
  screen.getByText('Try again').click();
  expect(state.photos.mutate).toHaveBeenCalledTimes(1);
  cleanup();
  state.photos = { data: { on: false }, mutate: vi.fn() };
  render(createElement(PhotosPage));
  expect(screen.getByTestId('photos-off')).toBeTruthy();
  expect(screen.queryByTestId('brand-kit')).toBeNull();
});

it('offers the brand colour and logo only for something here, and never another business’s', () => {
  const shown = (value: typeof state.photos) => {
    cleanup();
    state.photos = value;
    render(createElement(PhotosPage));
    return !!screen.queryByTestId('brand-kit');
  };
  const mutate = vi.fn();
  expect(shown({ data: on, mutate })).toBe(true);
  expect(shown({ data: { ...on, words: null }, mutate })).toBe(false);
  expect(shown({ data: { ...on, words: null, allowance: { limit: 5 } }, mutate })).toBe(true);
  expect(shown({ data: on, error: new BusinessSwitchedError(), mutate })).toBe(false);
});
