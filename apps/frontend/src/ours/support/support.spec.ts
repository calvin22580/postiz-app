// @vitest-environment jsdom
// OURS (2026-12-25): the Help button and the ways to reach a person.
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { legalFacts } from '@gitroom/frontend/ours/legal/legal';
import { PrivacyPolicy } from '@gitroom/frontend/ours/legal/privacy.policy';
import { support, whatsappLink, whatsappNumber } from './support';
import { SupportButton } from './support.button';

const firstWeek = vi.hoisted(() => ({ data: undefined as { on: boolean } | undefined }));
vi.mock('@gitroom/frontend/ours/first-week/first.week.hooks', () => ({
  useFirstWeek: () => firstWeek,
  useFirstWeekActions: () => ({}),
}));

// a number Ofcom keeps for made-up use
const NUMBER = '447700900123';
const button = () => screen.getByRole('button', { name: 'Help' });
const links = () => screen.queryAllByRole('link').map((link) => link.getAttribute('href'));

afterEach(() => {
  cleanup();
  support.whatsapp = '';
  firstWeek.data = undefined;
});

it('takes only a full number with its country code', () => {
  expect(whatsappNumber(NUMBER)).toBe(NUMBER);
  for (const wrong of [undefined, '', '07700900123', '+447700900123', '44 7700 900123', '4477']) {
    expect(whatsappNumber(wrong)).toBe('');
  }
});

it('offers email alone until a WhatsApp number is set', () => {
  render(createElement(SupportButton));
  expect(links()).toEqual([]);
  fireEvent.click(button());
  expect(links()).toEqual(['mailto:support@kanosena.com']);
  // Tab goes from the button into what it opened
  expect(button().compareDocumentPosition(screen.getByRole('link')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText(support.reply)).toBeTruthy();
});

it('puts WhatsApp first, and the help pages last while they exist', () => {
  support.whatsapp = NUMBER;
  firstWeek.data = { on: true };
  render(createElement(SupportButton));
  fireEvent.click(button());
  expect(links()).toEqual([
    whatsappLink(NUMBER, 'Hi, I’d like some help with Kanosena.'),
    'mailto:support@kanosena.com',
    '/help.html',
  ]);
  expect(links()[0]).toMatch(/^https:\/\/wa\.me\/447700900123\?text=Hi%2C%20I/);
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

it('explains WhatsApp in the privacy policy only while there is a number', () => {
  const policy = (number: string) =>
    renderToStaticMarkup(createElement(PrivacyPolicy, { facts: legalFacts({ NEXT_PUBLIC_SUPPORT_WHATSAPP: number }) }));
  expect(policy(NUMBER)).toContain('If you message us on WhatsApp');
  expect(policy(NUMBER)).toContain('With WhatsApp, if you choose to message us there.');
  expect(policy('0770')).not.toContain('WhatsApp');
});
