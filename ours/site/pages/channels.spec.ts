// @vitest-environment jsdom
// OURS (2026-12-16): keep the static journey usable without a login or client script.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { site } from './site';

// Once sign-up opens. access.spec.ts checks the site before that.
const root = site('open', 'one');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const channels = [
  ['facebook', 'publish on your business Page', 'text only'],
  ['instagram', 'business or creator account linked to a Facebook Page', 'attach your own picture'],
  ['discord', 'manage the server', 'channel permissions'],
  ['tumblr', 'publish on your chosen blog', 'separate topics with commas'],
  ['bluesky', 'Never use your main Bluesky password', 'up to 300 characters'],
  ['x', 'up to 100 X posts a month, without links', 'Leave links out'],
  ['telegram', 'admin of the Telegram channel or group', '1,024 with a picture'],
  ['wordpress', 'your own WordPress site with an https:// address', 'Attached pictures aren’t published'],
  ['listmonk', 'run their own Listmonk newsletter server', 'Attached pictures aren’t sent'],
];

it.each(channels)('shows an example and the requirements for %s before offering a trial', (slug, account, check) => {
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
  // Instagram won't take a post without a picture. WordPress pictures go among the words, never attached.
  const picture = main.querySelector('.hero img.post-art');
  if (slug === 'instagram') expect(picture).toBeTruthy();
  if (picture) expect(picture.getAttribute('alt')).toBeTruthy();
  expect(!!main.querySelector('.compose > img')).toBe(!!picture && slug !== 'wordpress');
  expect(main.querySelector('#steps')?.textContent).toContain(check);
  expect(main.querySelectorAll('#steps ol li')).toHaveLength(3);
  for (const target of [
    '#steps', '/connected-accounts/#' + slug, '/?example=' + slug + '#try', '/#pricing',
    'https://app.kanosena.com/auth/login', 'https://app.kanosena.com/auth/trial?from=channel-' + slug,
  ]) expect(main.querySelector('a[href="' + target + '"]'), target).toBeTruthy();
  expect(main.querySelector('.closing')?.textContent).toMatch(/£29 a month, charged automatically unless you cancel on the Plan and usage page.*You need a card/);
  expect(main.querySelector('#steps')?.textContent).toMatch(/Add Channel[\s\S]*Connect [\s\S]*Create Post[\s\S]*Schedule/);
  expect(main.querySelector('#draft')?.textContent).toContain('simulated calendar');
  expect(main.querySelector('#draft')?.textContent).toContain('edit or cancel');
  expect(main.querySelector('#first-request')).toBeNull();
  const [sample] = JSON.parse(read('examples.json'))[slug].posts;
  expect(sample.channel).toBe(slug);
  expect(sample.copy).toBe(main.querySelector('.hero blockquote p')?.textContent);
  expect(doc.querySelector('form, iframe, script[src^="http"], img[src^="http"]')).toBeNull();
});

it('gives each channel a distinct example, search description and schedule link', () => {
  const pages = channels.map(([slug]) => new DOMParser().parseFromString(
    read('channels/' + slug + '/index.html'), 'text/html',
  ));
  for (const selector of ['title', 'meta[name=description]', 'h1', 'blockquote', '.hero .ctas a']) {
    const values = pages.map(page => {
      const node = page.querySelector(selector)!;
      return node.getAttribute('href') ?? node.getAttribute('content') ?? node.textContent;
    });
    expect(new Set(values).size, selector).toBe(channels.length);
  }
});
