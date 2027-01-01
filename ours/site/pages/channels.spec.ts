// @vitest-environment jsdom
// OURS (2026-12-16): keep the static journey usable without a login or client script.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { SCHEDULE_PATH } from './basics.mjs';
import { CHANNELS_CHECKED, examples } from './channels.mjs';
import { platforms } from './company.mjs';
import { site } from './site';

// Once sign-up opens. access.spec.ts checks the site before that.
const root = site('open', 'one');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
// Only accounts that new customers can connect have a page.
const isOpen = ([slug]: string[]) => platforms.some((p) => p.icon === slug && !p.limitedAccess);
const channels = [
  ['facebook', 'publish on your business Page', 'text only'],
  ['instagram', 'business or creator account linked to a Facebook Page', 'attach your own picture'],
  ['discord', 'manage the server', 'channel permissions'],
  ['tumblr', 'publish on your chosen blog', 'separate topics with commas'],
  ['bluesky', 'Never use your main Bluesky password', 'up to 300 characters'],
  ['x', 'up to 100 X posts a month, without links', 'Leave links out'],
  ['telegram', 'admin of the Telegram channel or group', '1,024 with a picture'],
  ['threads', 'sign in to it on Threads’ own screen', 'one topic tag on each post'],
  ['wordpress', 'your own WordPress site with an https:// address', 'Attached pictures aren’t published'],
  ['listmonk', 'run their own Listmonk newsletter server', 'Attached pictures aren’t sent'],
].filter(isOpen);
// What people search for, and what the platform's own tool does, in the first words of the page.
const searches = [
  ['facebook', 'Facebook post scheduler', 'Meta Business Suite does it for free'],
  ['instagram', 'Instagram scheduler', 'the Instagram app can schedule posts itself, up to 30 days ahead'],
  ['discord', 'schedule Discord messages', 'the plus button beside the message box can do it'],
  ['tumblr', 'Tumblr queue', 'Tumblr can schedule posts itself'],
  ['bluesky', 'Bluesky scheduler', 'Not in the Bluesky app'],
  ['x', 'Schedule posts on X', 'You can do it for free on X itself'],
  ['telegram', 'Schedule Telegram channel posts', 'Telegram does it for free'],
  ['threads', 'Schedule Threads posts', 'Threads does it for free'],
  ['wordpress', 'schedule WordPress posts', 'WordPress schedules its own posts'],
  ['listmonk', 'schedule a Listmonk campaign', 'Listmonk schedules its own campaigns'],
].filter(isOpen);

it.each(channels)('shows an example and the requirements for %s before offering a trial', (slug, account, check) => {
  const path = '/channels/' + slug + '/';
  const doc = new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');
  const main = doc.querySelector('main')!;
  const url = 'https://kanosena.com' + path;
  expect(doc.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(url);
  expect(doc.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(url);
  expect(read('sitemap.xml').split('<loc>' + url + '</loc>')).toHaveLength(2);
  expect(main.querySelector('#steps .section-head')?.textContent).toContain(account);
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

it.each(searches)('answers the search for %s first, with sources and the questions people ask', (slug, words, own) => {
  const doc = new DOMParser().parseFromString(read('channels/' + slug + '/index.html'), 'text/html');
  const main = doc.querySelector('main')!;
  expect(doc.title).toContain(words);
  expect(doc.title).toMatch(/ \| Kanosena$/);
  expect(doc.title.length).toBeLessThanOrEqual(60);
  const description = doc.querySelector('meta[name=description]')!.getAttribute('content')!;
  expect(description.length).toBeGreaterThan(70);
  expect(description.length).toBeLessThanOrEqual(160);
  expect(doc.querySelectorAll('h1')).toHaveLength(1);
  expect(main.querySelector('.hero .lede')?.textContent).toContain(own);
  const checked = (examples as Record<string, { checked?: string }>)[slug].checked ?? CHANNELS_CHECKED;
  expect(main.querySelector('.hero .small')?.textContent).toBe(`Checked on ${checked}. We make Kanosena.`);

  // The platform's own tool comes before ours, and every row fills every column.
  const rows = Array.from(main.querySelectorAll('#options tbody tr'), (row) => Array.from(row.children, (cell) => cell.textContent));
  expect(rows.length).toBeGreaterThan(1);
  for (const row of rows) {
    expect(row).toHaveLength(4);
    for (const cell of row) expect(cell).toBeTruthy();
  }
  expect(rows.map(([where]) => where).indexOf('Kanosena')).toBe(rows.length - 1);
  const source = main.querySelector('#options .fine')!;
  expect(source.textContent).toContain('Checked on ' + checked);
  const links = Array.from(source.querySelectorAll('a'), (a) => a.getAttribute('href')!);
  expect(links.length).toBeGreaterThan(1);
  for (const link of links) expect(link).toMatch(/^https:\/\//);

  const questions = Array.from(main.querySelectorAll('#questions summary'), (summary) => summary.textContent!);
  expect(questions).toEqual(examples[slug as keyof typeof examples].questions.map(([question]) => question));
  expect(questions.length).toBeGreaterThanOrEqual(3);
  expect(questions.length).toBeLessThanOrEqual(4);
  for (const question of questions) expect(question).toMatch(/\?$/);
  for (const answer of Array.from(main.querySelectorAll('#questions details p'))) expect(answer.textContent).toBeTruthy();
});

it.each(['facebook', 'instagram'])('leaves how to schedule on %s to the guide', (slug) => {
  const doc = new DOMParser().parseFromString(read('channels/' + slug + '/index.html'), 'text/html');
  expect(doc.title).toContain('connect your');
  expect(doc.querySelector('h1')?.textContent).toMatch(/^Connect .* to Kanosena$/);
  expect(doc.querySelector(`#options a[href="${SCHEDULE_PATH}"]`)).toBeTruthy();
});

it('gives each channel a distinct example, search description and schedule link', () => {
  const pages = channels.map(([slug]) => new DOMParser().parseFromString(
    read('channels/' + slug + '/index.html'), 'text/html',
  ));
  for (const selector of ['title', 'meta[name=description]', 'h1', '.lede', '#options .section-head p', '#questions .faq', 'blockquote', '.hero .ctas a']) {
    const values = pages.map(page => {
      const node = page.querySelector(selector)!;
      return node.getAttribute('href') ?? node.getAttribute('content') ?? node.textContent;
    });
    expect(new Set(values).size, selector).toBe(channels.length);
  }
});
