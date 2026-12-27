// @vitest-environment jsdom
// OURS (2026-12-21): the channel deletion confirmation says what goes with it.
// OURS (2026-12-22): the Delete and Disable confirmations name the channel by
// its label, on the real channel menu (QA R10-001).
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const dialog = vi.hoisted(() => ({ calls: [] as string[][] }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  // cancelled, as in QA: nothing is disabled or deleted
  deleteDialog: async (...args: string[]) => {
    dialog.calls.push(args);
    return false;
  },
}));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }),
  useDecisionModal: () => ({ open: async () => true }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn() }));
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));
const requests = vi.hoisted(() => [] as string[]);
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string) => {
    requests.push(path);
    return { status: 200, json: async () => [] };
  },
}));

import { deleteChannelWarning, disableChannelQuestion } from './channel.delete';
import { Menu } from '@gitroom/frontend/components/launches/menu/menu';
import { CalendarContext } from '@gitroom/frontend/components/launches/calendar.context';

afterEach(() => {
  cleanup();
  dialog.calls = [];
  requests.length = 0;
});

describe('deleteChannelWarning', () => {
  it('names every kind of post the deletion removes, and what stays', () => {
    const t = vi.fn((_key: string, fallback: string) => fallback);
    const message = deleteChannelWarning(t);
    expect(t).toHaveBeenCalledWith('ours_delete_channel_warning', message);
    expect(message).toMatch(/scheduled posts, drafts and the record of posts already published/);
    expect(message).toMatch(/won’t be published/);
    expect(message).toMatch(/account itself isn’t touched, and posts already published stay on it/);
    expect(message).toMatch(/Reconnecting the channel won’t bring any of them back/);
  });

  it('uses a translation when there is one', () => {
    expect(deleteChannelWarning(() => 'Traduction')).toBe('Traduction');
    expect(deleteChannelWarning(() => 'Traduction', 'Fog Blue')).toBe('Traduction');
    expect(disableChannelQuestion(() => 'Traduction', 'Fog Blue')).toBe('Traduction');
  });

  it('passes the name to the translation, unescaped', () => {
    const t = vi.fn((_key: string, fallback: string) => fallback);
    deleteChannelWarning(t, 'Tom & Jo');
    expect(t).toHaveBeenCalledWith('ours_delete_named_channel_warning', expect.stringMatching(/^Deleting \{\{name\}\} also removes/), {
      name: 'Tom & Jo',
      interpolation: { escapeValue: false },
    });
    disableChannelQuestion(t);
    expect(t).toHaveBeenLastCalledWith('are_you_sure_disable_channel', 'Are you sure you want to disable this channel?');
  });
});

// QA R10-001: two Sandbox channels renamed Fog Blue; the second's three dots
// say "Fog Blue (2)", but its Delete and Disable confirmations said only
// "this channel" while the sidebar behind them was blurred
describe("the channel menu's confirmations (R10-001)", () => {
  const fog = [
    { id: 'i1', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox', picture: '', disabled: false },
    { id: 'i2', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox', picture: '', disabled: false },
  ];
  const choose = (channels: typeof fog, id: string, action: string) => {
    render(h(CalendarContext.Provider, {
      value: { integrations: channels, reloadCalendarView: vi.fn() } as any,
      children: h(Menu, {
        id, canEnable: false, canDisable: true, canChangeProfilePicture: false, canChangeNickName: false,
        refreshChannel: () => () => {}, mutate: vi.fn(), onChange: vi.fn(),
      } as any),
    }));
    const dots = screen.getByRole('button', { name: /^Channel actions/ });
    act(() => { fireEvent.click(dots); });
    return act(async () => { fireEvent.click(screen.getByText(action)); });
  };

  it.each([
    ['i2', 'Fog Blue (2)'],
    ['i1', 'Fog Blue'],
  ])('names %s as %s when it is about to be deleted', async (id, label) => {
    await choose(fog, id, 'Delete');
    expect(dialog.calls).toHaveLength(1);
    expect(dialog.calls[0][0]).toMatch(new RegExp(`^Deleting ${label.replace(/[()]/g, '\\$&')} also removes all of its posts`));
    expect(dialog.calls[0][0]).not.toMatch(/this channel/);
    expect(requests).toEqual([]);
  });

  it.each([
    ['i2', 'Fog Blue (2)'],
    ['i1', 'Fog Blue'],
  ])('names %s as %s when it is about to be disabled', async (id, label) => {
    await choose(fog, id, 'Disable Channel');
    expect(dialog.calls.map((call) => call[0])).toEqual([`Are you sure you want to disable ${label}?`]);
    expect(requests).toEqual([]);
  });

  it('skips a label another channel already has as its name', async () => {
    const three = [...fog, { ...fog[0], id: 'i3', name: 'Fog Blue (2)' }];
    await choose(three, 'i2', 'Delete');
    expect(dialog.calls[0][0]).toMatch(/^Deleting Fog Blue \(3\) also removes/);
  });
});
