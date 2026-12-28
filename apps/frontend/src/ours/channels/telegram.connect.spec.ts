// @vitest-environment jsdom
// OURS (2026-12-28): the owner sees which chat was found before it is connected.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ fetch: vi.fn(), found: undefined as undefined | ((code: string, state: string) => void) }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/frontend/components/launches/web3/providers/telegram.provider', () => ({
  TelegramProvider: ({ onComplete }: any) => {
    mock.found = onComplete;
    return 'Waiting for the code';
  },
}));

import { web3List } from '@gitroom/frontend/components/launches/web3/web3.list';

const bakery = { id: -1001, name: 'Joe’s Bakery', channel: true, username: 'joesbakery', picture: 'data:image/jpeg;base64,AA' };
const club = { id: -1002, name: 'Run club', channel: false, picture: '' };
let chats: object[];
const complete = vi.fn();
const show = () => {
  const { component } = web3List.find(({ identifier }) => identifier === 'telegram')!;
  return render(h(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } }, h(component, { nonce: 'aB3dE6gH9j||state', onComplete: complete })));
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  chats = [bakery];
  complete.mockReset();
  mock.fetch.mockReset().mockImplementation(async () => new Response(JSON.stringify({ chatId: -1001, chats })));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('shows the chat that has the code, and connects it when the owner says so', async () => {
  show();
  expect(screen.getByText('Waiting for the code')).toBeTruthy();
  expect(mock.fetch).not.toHaveBeenCalled();
  act(() => mock.found!('-1001', 'state'));
  expect(await screen.findByText('Connect this one?')).toBeTruthy();
  expect(mock.fetch).toHaveBeenCalledWith('/integrations/telegram/updates?word=aB3dE6gH9j');
  expect(screen.getByText('Channel @joesbakery')).toBeTruthy();
  expect(complete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Connect Joe’s Bakery' }));
  expect(complete.mock.calls).toEqual([['-1001', 'state']]);
});

it('adds a chat where the code is posted later, and connects the one that is chosen', async () => {
  show();
  act(() => mock.found!('-1001', 'state'));
  await screen.findByText('Connect this one?');
  chats = [bakery, club];
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(await screen.findByText('Which one is yours?')).toBeTruthy();
  expect(screen.getByText('Private group')).toBeTruthy();
  // Telegram has no answer for a moment
  mock.fetch.mockImplementation(async () => new Response('{}'));
  await act(() => vi.advanceTimersByTimeAsync(3000));
  fireEvent.click(screen.getByRole('button', { name: 'Connect Run club' }));
  fireEvent.click(screen.getByRole('button', { name: 'Connect Joe’s Bakery' }));
  await waitFor(() => expect(complete.mock.calls).toEqual([['-1002', 'state']]));
});

it('says to start again when the list is full, as no other chat can appear', async () => {
  chats = [1, 2, 3, 4].map((id) => ({ ...club, id }));
  show();
  act(() => mock.found!('1', 'state'));
  await screen.findByText('Which one is yours?');
  expect(document.body.textContent).toContain('/connect aB3dE6gH9j in your own channel or group, and it appears here.');
  chats = [bakery, ...chats];
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(await screen.findByText(/Close this and start again for a new code\./)).toBeTruthy();
  expect(document.body.textContent).not.toContain('it appears here');
});
