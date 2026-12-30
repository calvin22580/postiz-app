// @vitest-environment jsdom
// OURS (2026-12-23): a channel's settings grey out the editor's post buttons.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, FC } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MobileTopBar } from '@gitroom/frontend/components/new-launch/mobile.top.bar';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { PostingBlockNote, useBlockPosting, usePostingBlock } from './posting.block';

const Settings: FC<{ id?: string; reason?: string }> = ({ id, reason }) => {
  useBlockPosting(id, reason);
  return null;
};
let applies: (id: string) => boolean = () => true;
const Editor: FC = () => createElement('output', null, usePostingBlock(applies) ?? 'free');
const editor = (...channels: { id?: string; reason?: string }[]) =>
  createElement(
    'div',
    null,
    createElement(Editor),
    ...channels.map((channel, index) => createElement(Settings, { key: channel.id ?? index, ...channel }))
  );
const shown = () => screen.getByRole('status').textContent;

const choose = (...channels: { id: string; name: string }[]) =>
  useLaunchStore.setState({
    integrations: channels as any,
    selectedIntegrations: channels.map((integration) => ({ integration })) as any,
  });

afterEach(() => {
  cleanup();
  applies = () => true;
  choose();
});

describe('posting block', () => {
  it('blocks while a channel gives a reason and lifts when it is settled', () => {
    const { rerender } = render(editor({ id: 'tiktok' }));
    expect(shown()).toBe('free');
    rerender(editor({ id: 'tiktok', reason: 'Choose one' }));
    expect(shown()).toBe('Choose one');
    rerender(editor({ id: 'tiktok', reason: 'Too long' }));
    expect(shown()).toBe('Too long');
    rerender(editor({ id: 'tiktok' }));
    expect(shown()).toBe('free');
  });

  it('keeps blocking until every channel is settled or removed', () => {
    const { rerender } = render(editor({ id: 'a', reason: 'A' }, { id: 'b', reason: 'B' }));
    rerender(editor({ id: 'b', reason: 'B' }));
    expect(shown()).toBe('B');
    rerender(editor());
    expect(shown()).toBe('free');
  });

  it('is gone after the editor closes', () => {
    render(editor({ id: 'a', reason: 'A' })).unmount();
    render(editor());
    expect(shown()).toBe('free');
  });

  it('leaves out channels this save does not send', () => {
    applies = (id) => id !== 'a';
    const { rerender } = render(editor({ id: 'a', reason: 'A' }));
    expect(shown()).toBe('free');
    rerender(editor({ id: 'a', reason: 'A' }, { id: 'b', reason: 'B' }));
    expect(shown()).toBe('B');
  });

  it('names the channel only when several are chosen', () => {
    const shop = { id: 'a', name: 'Shop' };
    choose(shop);
    const { unmount } = render(editor({ id: 'a', reason: 'Choose one' }));
    expect(shown()).toBe('Choose one');
    unmount();
    choose(shop, { id: 'b', name: 'Cafe' });
    render(editor({ id: 'a', reason: 'Choose one' }));
    expect(shown()).toBe('Shop: Choose one');
  });

  it('says the reason in words, and nothing without one', () => {
    const { rerender } = render(createElement(PostingBlockNote, { reason: 'Choose one' }));
    expect(shown()).toBe('Choose one');
    rerender(createElement(PostingBlockNote, {}));
    expect(shown()).toBe('');
  });

  it('greys out the phone actions with the reason, but not the draft', () => {
    const post = vi.fn();
    const draft = vi.fn();
    render(
      createElement(MobileTopBar, {
        onBack: vi.fn(),
        disabled: false,
        loading: false,
        children: null,
        actions: [
          { label: 'Post Now', variant: 'secondary', onClick: post, blocked: 'Choose one' },
          { label: 'Save as Draft', variant: 'tertiary', onClick: draft, blocked: undefined },
        ],
      })
    );
    fireEvent.click(screen.getByText('Post'));
    fireEvent.click(screen.getByText('Post Now'));
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByText('Post Now').getAttribute('aria-describedby')).toBe(
      screen.getByText('Choose one').id
    );
    fireEvent.click(screen.getByText('Save as Draft'));
    expect(draft).toHaveBeenCalledOnce();
  });

  it('names the phone back arrow, which the keyboard can press too', () => {
    const onBack = vi.fn();
    render(createElement(MobileTopBar, { onBack, disabled: false, loading: false, children: null, actions: [] }));
    const back = screen.getByRole('button', { name: 'Back' });
    expect(back.tabIndex).toBe(0);
    fireEvent.click(back);
    fireEvent.keyDown(back, { key: 'Enter' });
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});
