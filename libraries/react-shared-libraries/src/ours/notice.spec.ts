// @vitest-environment jsdom
// OURS (2026-12-24): upstream's own toaster, with its messages long enough to
// read, held by the mouse, closable and read out.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_key: string, text: string) => text }));

import { Toaster, useToaster } from '@gitroom/react/toaster/toaster';
import { noticeTime } from './notice';

// jsdom has no pointer events
window.PointerEvent ??= class extends MouseEvent {
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType || '';
  }
} as unknown as typeof PointerEvent;

const REFUSED = 'Instagram (Petal & Fern): Should have at least one media';
let show: ReturnType<typeof useToaster>['show'];
const say = (...message: Parameters<typeof show>) => act(() => show(...message));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const box = (text: string) => screen.getByText(text).parentElement!;

beforeEach(() => {
  vi.useFakeTimers();
  render(createElement(Toaster));
  show = renderHook(() => useToaster()).result.current.show;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('stays long enough to read, and longer when something went wrong', () => {
  expect(noticeTime('Added successfully', 'success')).toBe(5_000);
  expect(noticeTime('Not sent', 'warning')).toBe(10_000);
  expect(noticeTime('a'.repeat(120), 'success')).toBe(11_600);
  expect(noticeTime('a'.repeat(1000), 'warning')).toBe(30_000);
  say(REFUSED, 'warning');
  wait(9_900);
  screen.getByText(REFUSED);
  wait(200);
  expect(screen.queryByText(REFUSED)).toBeNull();
});

it('gives a message that follows another its own time', () => {
  say('Uploading');
  wait(4_000);
  say('Added successfully');
  wait(4_900);
  screen.getByText('Added successfully');
  wait(200);
  expect(screen.queryByText('Added successfully')).toBeNull();
});

it('waits while the mouse or the keyboard is on it, but not for a finger', () => {
  say('Added successfully');
  fireEvent.pointerEnter(box('Added successfully'), { pointerType: 'mouse' });
  wait(60_000);
  // another one in its place is held too
  say('Updated successfully');
  wait(60_000);
  fireEvent.pointerLeave(box('Updated successfully'), { pointerType: 'mouse' });
  wait(4_900);
  fireEvent.focus(screen.getByRole('button', { name: 'Close' }));
  wait(60_000);
  fireEvent.blur(screen.getByRole('button', { name: 'Close' }));
  wait(5_100);
  expect(screen.queryByText('Updated successfully')).toBeNull();
  say('Deleted');
  fireEvent.pointerEnter(box('Deleted'), { pointerType: 'touch' });
  wait(5_100);
  expect(screen.queryByText('Deleted')).toBeNull();
});

it('waits for the mouse still on it after the keyboard has left', () => {
  say('Added successfully');
  fireEvent.pointerEnter(box('Added successfully'), { pointerType: 'mouse' });
  fireEvent.focus(screen.getByRole('button', { name: 'Close' }));
  fireEvent.blur(screen.getByRole('button', { name: 'Close' }));
  wait(60_000);
  fireEvent.pointerLeave(box('Added successfully'), { pointerType: 'mouse' });
  wait(5_100);
  expect(screen.queryByText('Added successfully')).toBeNull();
});

it('is not held by the message it replaced', () => {
  say('Added successfully');
  fireEvent.pointerEnter(box('Added successfully'), { pointerType: 'mouse' });
  fireEvent.focus(screen.getByRole('button', { name: 'Close' }));
  // the mouse passing over it doesn't end what the keyboard holds
  fireEvent.pointerLeave(box('Added successfully'), { pointerType: 'mouse' });
  wait(60_000);
  say(REFUSED, 'warning');
  wait(10_100);
  expect(screen.queryByText(REFUSED)).toBeNull();
});

it('does not fade out by itself: the animation it had ended after 4 seconds', () => {
  say(REFUSED, 'warning');
  expect(box(REFUSED).className).toContain('animate-fadeIn');
  expect(box(REFUSED).className).not.toContain('fadeDown');
});

it('can be closed, and the next one still goes by itself', () => {
  say(REFUSED, 'warning');
  fireEvent.pointerEnter(box(REFUSED), { pointerType: 'mouse' });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByText(REFUSED)).toBeNull();
  say('Added successfully');
  wait(5_100);
  expect(screen.queryByText('Added successfully')).toBeNull();
});

it('is added to a region that is on the page all along', () => {
  const [status, alert] = [screen.getByRole('status'), screen.getByRole('alert')];
  expect(status.textContent + alert.textContent!).toBe('');
  say('Added successfully');
  expect(status.textContent).toBe('Added successfully');
  say(REFUSED, 'warning');
  expect(alert.textContent).toBe(REFUSED);
  expect(status.textContent).toBe('');
  wait(11_000);
  expect(screen.getByRole('alert')).toBe(alert);
  expect(alert.textContent).toBe('');
});
