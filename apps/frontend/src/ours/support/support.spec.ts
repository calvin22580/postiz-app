// @vitest-environment jsdom
// OURS (2026-12-25): the Help button and the ways to reach a person.
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { legalFacts } from '@gitroom/frontend/ours/legal/legal';
import { PrivacyPolicy } from '@gitroom/frontend/ours/legal/privacy.policy';
import { chatId, chatLink, support } from './support';
import { SupportButton } from './support.button';

const firstWeek = vi.hoisted(() => ({ data: undefined as { on: boolean } | undefined }));
vi.mock('@gitroom/frontend/ours/first-week/first.week.hooks', () => ({
  useFirstWeek: () => firstWeek,
  useFirstWeekActions: () => ({}),
}));

const page = vi.hoisted(() => ({ path: '/launches' }));
vi.mock('next/navigation', () => ({ usePathname: () => page.path }));

// made up
const CHAT = '00000000-aaaa-4bbb-8ccc-000000000000';
const button = () => screen.getByRole('button', { name: 'Help' });
const chatButton = () => screen.queryByRole('button', { name: /^Chat with us/ });
const frame = () => document.querySelector('iframe');
const links = () => screen.queryAllByRole('link').map((link) => link.getAttribute('href'));

afterEach(() => {
  cleanup();
  support.chat = '';
  firstWeek.data = undefined;
  page.path = '/launches';
});

it('takes only a full Website ID', () => {
  expect(chatId(CHAT)).toBe(CHAT);
  for (const wrong of [undefined, '', 'abc', CHAT.slice(1), `${CHAT}&x=1`, ` ${CHAT}`]) {
    expect(chatId(wrong)).toBe('');
  }
});

it('offers email alone until a chat is set', () => {
  render(createElement(SupportButton));
  expect(links()).toEqual([]);
  fireEvent.click(button());
  expect(chatButton()).toBeNull();
  expect(links()).toEqual(['mailto:support@kanosena.com']);
  // Tab goes from the button into what it opened
  expect(button().compareDocumentPosition(screen.getByRole('link')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText(support.reply)).toBeTruthy();
});

it('shows the help pages last while they exist', () => {
  firstWeek.data = { on: true };
  render(createElement(SupportButton));
  fireEvent.click(button());
  expect(links()).toEqual(['mailto:support@kanosena.com', '/help.html']);
});

it('loads nothing from Crisp until the customer asks for the chat, then keeps it', () => {
  support.chat = CHAT;
  render(createElement(SupportButton));
  expect(frame()).toBeNull();
  fireEvent.click(button());
  expect(frame()).toBeNull();
  expect(chatButton()?.textContent).toContain('cookie');
  fireEvent.click(chatButton()!);
  const first = frame();
  expect(first?.getAttribute('src')).toBe(chatLink(CHAT));
  expect(document.activeElement).toBe(first);
  // email stays, in case the chat doesn't load
  expect(links()).toEqual(['mailto:support@kanosena.com']);
  expect(screen.getByText(support.reply)).toBeTruthy();
  // it stays while the customer tries things on the screen
  fireEvent.pointerDown(document.body);
  expect(document.getElementById('ours-support')?.classList.contains('hidden')).toBe(false);
  // closing hides the chat, and opening shows the same one
  fireEvent.click(screen.getByRole('button', { name: 'Close chat' }));
  expect(document.getElementById('ours-support')?.classList.contains('hidden')).toBe(true);
  fireEvent.click(button());
  expect(frame()).toBe(first);
  expect(document.getElementById('ours-support')?.classList.contains('hidden')).toBe(false);
});

it('closes with the button, Escape or a click outside', () => {
  render(createElement(SupportButton));
  const open = () => button().getAttribute('aria-expanded');
  fireEvent.click(button());
  expect(open()).toBe('true');
  fireEvent.click(button());
  expect(open()).toBe('false');
  fireEvent.click(button());
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(open()).toBe('false');
  expect(document.activeElement).toBe(button());
  fireEvent.click(button());
  fireEvent.pointerDown(document.body);
  expect(open()).toBe('false');
});

it('keeps off the free trial button on a phone until it is opened', () => {
  const floats = () => !button().parentElement!.classList.contains('mobile:static');
  render(createElement(SupportButton));
  expect(floats()).toBe(true);
  cleanup();
  page.path = '/plan';
  render(createElement(SupportButton));
  expect(floats()).toBe(false);
  // what it opens would run off the end of the page
  fireEvent.click(button());
  expect(floats()).toBe(true);
  fireEvent.click(button());
  expect(floats()).toBe(false);
});

it('explains the live chat in the privacy policy only while there is one', () => {
  const policy = (chat: string) =>
    renderToStaticMarkup(createElement(PrivacyPolicy, { facts: legalFacts({ NEXT_PUBLIC_SUPPORT_CHAT: chat }) }));
  for (const words of ['If you open our live chat', 'Crisp IM SAS', 'crisp-client (cookies)']) {
    expect(policy(CHAT)).toContain(words);
    expect(policy('abc')).not.toContain(words);
  }
});
