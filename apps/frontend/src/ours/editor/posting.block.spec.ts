// @vitest-environment jsdom
// OURS (2026-12-23): a channel's settings grey out the editor's post buttons.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, FC } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MobileTopBar } from '@gitroom/frontend/components/new-launch/mobile.top.bar';
import { useBlockPosting, usePostingBlock } from './posting.block';

const Settings: FC<{ id?: string; reason?: string }> = ({ id, reason }) => {
  useBlockPosting(id, reason);
  return null;
};
const Editor: FC = () => createElement('output', null, usePostingBlock() ?? 'free');
const editor = (...channels: { id?: string; reason?: string }[]) =>
  createElement(
    'div',
    null,
    createElement(Editor),
    ...channels.map((channel, index) => createElement(Settings, { key: channel.id ?? index, ...channel }))
  );
const shown = () => screen.getByRole('status').textContent;

afterEach(cleanup);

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
    expect(screen.getByText('Choose one')).toBeTruthy();
    fireEvent.click(screen.getByText('Save as Draft'));
    expect(draft).toHaveBeenCalledOnce();
  });
});
