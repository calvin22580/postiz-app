// @vitest-environment jsdom
// OURS (2026-12-27): what an accessibility check of the whole app could only do
// with a mouse: the bell, dark mode, the languages and the editor's small
// buttons. And an error beside a field is read out. On the real components.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const modals = vi.hoisted(() => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => modals }));
vi.mock('@gitroom/frontend/components/settings/signatures.component', () => ({ SignaturesComponent: () => null }));
vi.mock('@gitroom/frontend/components/new-launch/providers/high.order.provider', () => ({ PostComment: { ALL: 0, POST: 1, COMMENT: 2 } }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async () => ({ ok: true, status: 200, json: async () => ({ total: 0, notifications: [], lastReadNotifications: '2026-12-01' }) }),
}));

import NotificationComponent from '@gitroom/frontend/components/notifications/notification.component';
import ModeComponent from '@gitroom/frontend/components/layout/mode.component';
import { ChangeLanguageComponent, LanguageComponent } from '@gitroom/frontend/components/layout/language.component';
import { AComponent } from '@gitroom/frontend/components/new-launch/a.component';
import { Bullets } from '@gitroom/frontend/components/new-launch/bullets.component';
import { HeadingComponent } from '@gitroom/frontend/components/new-launch/heading.component';
import { BoldText } from '@gitroom/frontend/components/new-launch/bold.text';
import { UText } from '@gitroom/frontend/components/new-launch/u.text';
import { SignatureBox } from '@gitroom/frontend/components/signature';
import { AddPostButton } from '@gitroom/frontend/components/new-launch/add.post.button';
import { Input } from '@gitroom/react/form/input';

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const enter = async (el: HTMLElement) => { await act(async () => { fireEvent.keyDown(el, { key: 'Enter' }); }); };

describe('the header', () => {
  it('opens the bell with Enter, and Escape closes it with focus back on the bell', async () => {
    render(h(NotificationComponent));
    const bell = button('Notifications');
    expect(bell.tabIndex).toBe(0);
    expect(bell.getAttribute('aria-expanded')).toBe('false');
    await enter(bell);
    expect(bell.getAttribute('aria-expanded')).toBe('true');
    expect(await screen.findByText('No notifications')).toBeTruthy();
    fireEvent.keyDown(bell, { key: 'Escape' });
    expect(screen.queryByText('No notifications')).toBeNull();
    expect(document.activeElement).toBe(bell);
  });

  it('switches dark mode, and says which way it is', async () => {
    render(h(ModeComponent));
    const was = button('Dark mode').getAttribute('aria-pressed');
    await enter(button('Dark mode'));
    expect(button('Dark mode').getAttribute('aria-pressed')).toBe(was === 'true' ? 'false' : 'true');
  });

  it('opens the languages, makes each a Tab stop, and says which is on', async () => {
    render(h(LanguageComponent));
    await enter(button('Change Language'));
    expect(modals.openModal).toHaveBeenCalledOnce();
    cleanup();
    render(h(ChangeLanguageComponent));
    const languages = screen.getAllByRole('button');
    expect(languages.length).toBeGreaterThan(5);
    expect(languages.every((el) => el.tabIndex === 0)).toBe(true);
    expect(languages.filter((el) => el.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
  });
});

it('runs the editor’s small buttons from the keyboard', async () => {
  const commands = Object.fromEntries(['unsetUnderline', 'toggleBold', 'unsetBold', 'toggleUnderline', 'toggleBulletList', 'toggleHeading', 'focus'].map((name) => [name, vi.fn()]));
  const add = vi.fn();
  const link = vi.spyOn(window, 'prompt').mockReturnValue(null);
  render(h('div', {},
    h(BoldText, { editor: { commands }, currentValue: '' }), h(UText, { editor: { commands }, currentValue: '' }),
    h(AComponent, { editor: { commands, getAttributes: () => ({}) }, currentValue: '' }), h(Bullets, { editor: { commands }, currentValue: '' }),
    h(HeadingComponent, { editor: { commands }, currentValue: '' }),
    h(SignatureBox, { editor: { commands } }), h(AddPostButton, { onClick: add, num: 0, postComment: 2 as never })));
  await enter(button('Bold Text'));
  expect(commands.toggleBold).toHaveBeenCalledOnce();
  await enter(button('Underline'));
  expect(commands.toggleUnderline).toHaveBeenCalledOnce();
  await enter(button('Link'));
  expect(link).toHaveBeenCalledOnce();
  await enter(button('Bullets'));
  expect(commands.toggleBulletList).toHaveBeenCalledOnce();
  await enter(button('Title 2'));
  expect(commands.toggleHeading).toHaveBeenCalledWith({ level: 2 });
  await enter(button('Add Signature'));
  expect(modals.openModal).toHaveBeenCalledOnce();
  await enter(button('Add comment'));
  expect(add).toHaveBeenCalledOnce();
});

it('reads out what is wrong with a field, and leaves a good one alone', () => {
  const field = (error?: string) => h(Input, { label: 'Email', name: 'email', disableForm: true, error });
  const { rerender } = render(field());
  expect(screen.getByRole('textbox').hasAttribute('aria-invalid')).toBe(false);
  rerender(field('Invalid user name or password'));
  const box = screen.getByRole('textbox', { name: 'Email' });
  expect(box.getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent).toBe('Invalid user name or password');
  expect(screen.getByRole('alert').textContent).toBe('Invalid user name or password');
});
