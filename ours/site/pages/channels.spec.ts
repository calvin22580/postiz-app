// @vitest-environment jsdom
// OURS (2026-12-15): keep the static journey usable without a login or client script.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(__dirname, '..', 'public', path), 'utf8');
const channels = [
  ['facebook', 'publish on your business Page', 'text only'],
  ['instagram', 'business or creator account linked to a Facebook Page', 'attach your own picture'],
  ['discord', 'manage the server', 'channel permissions'],
  ['tumblr', 'publish on your chosen blog', 'separate topics with commas'],
];

it.each(channels)('shows an example and the requirements for %s before asking for access', (slug, account, check) => {
  const path = '/channels/' + slug + '/';
  const doc = new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');
  const main = doc.querySelector('main')!;
  const url = 'https://kanosena.com' + path;
  expect(doc.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(url);
  expect(doc.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(url);
  expect(read('sitemap.xml').split('<loc>' + url + '</loc>')).toHaveLength(2);
  expect(main.querySelector('.hero .lede')?.textContent).toContain(account);
  expect(main.querySelector('.hero figcaption')?.textContent).toContain('Fictional example');
  expect(main.querySelector('.hero blockquote p')?.textContent).toBeTruthy();
  expect(main.querySelector('.hero img.post-art')?.getAttribute('alt')).toBeTruthy();
  expect(main.querySelector('#steps')?.textContent).toContain(check);
  expect(main.querySelectorAll('#steps ol li')).toHaveLength(3);
  for (const target of [
    '#steps', '#draft', '/connected-accounts/#' + slug, '/sample-week/', '/ai-assistants/#connect',
    'https://app.kanosena.com/auth/login',
  ]) expect(main.querySelector('a[href="' + target + '"]'), target).toBeTruthy();
  expect(main.querySelector('#draft #first-request')?.textContent)
    .toContain('Show the draft here. Don’t save, schedule or publish it.');
  expect(main.querySelector('#copy-request[hidden]')?.textContent).toBe('Copy chat prompt');
  expect(main.querySelector('#draft .copy')?.textContent).toContain('assistant and its provider');
  expect(main.querySelector('#first-request')?.textContent).toContain('Don’t use tools or connect to anything');
  expect(main.querySelector('.closing')?.textContent).toContain('The connection can’t publish or schedule');
  expect(main.querySelector('.closing')?.textContent).toContain('An authorised team member can schedule in the Calendar editor');
  expect(doc.querySelector('form, iframe, script[src^="http"], img[src^="http"]')).toBeNull();
});

it('gives each channel a distinct example, search description and chat request', () => {
  const pages = channels.map(([slug]) => new DOMParser().parseFromString(
    read('channels/' + slug + '/index.html'), 'text/html',
  ));
  for (const selector of ['title', 'meta[name=description]', 'h1', 'blockquote', '#first-request']) {
    const values = pages.map(page => {
      const node = page.querySelector(selector)!;
      return node.getAttribute('content') ?? node.textContent;
    });
    expect(new Set(values).size, selector).toBe(channels.length);
  }
});
