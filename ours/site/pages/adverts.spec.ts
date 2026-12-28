// @vitest-environment jsdom
// OURS (2026-12-24): the pages our adverts open. sample-week.spec.ts checks the
// price and card beside every trial button, here too.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { SIGNUP_SOURCES } from '@gitroom/helpers/ours/signup.source';
import { TRIAL_DAYS } from '../../autumn/catalogue';
import { START_PATH, adverts } from './adverts.mjs';
import { site } from './site';

const root = site('open');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');
const redirects = read('_redirects').split('\n').filter((line) => line.startsWith('/')).map((line) => line.split(' '));
const paths = adverts.map(({ slug }) => `${START_PATH}${slug}/`);

it('sends every trial button on an advert’s page to sign-up with that advert’s label', () => {
  for (const { slug } of adverts) {
    const label = `ad-${slug}-a`;
    const links = [...html(`${START_PATH}${slug}/`).querySelectorAll('a[href*="/auth/"]:not([href$="/auth/login"]), a[href$="/go"]')];
    const app = `https://app.kanosena.com/auth/trial?from=${label}`;
    // its own address when public/_redirects has one, which leads to the same place
    const go = `${START_PATH}${slug}/go`;
    const line = redirects.find(([from]) => from === go);
    if (line) expect(line.slice(1), go).toEqual([app, '302']);
    expect(links.map((link) => link.getAttribute('href')), slug).toEqual(Array(2).fill(line ? go : app));
    expect(SIGNUP_SOURCES).toContain(label);
  }
});

it('counts visits to the ChatGPT page’s trial buttons at an address of their own', () => {
  expect(redirects.map(([from]) => from)).toContain('/start/chatgpt/go');
  expect(read('sitemap.xml')).not.toContain('/start/');
});

it('has a price to read before the trial button, and nothing that leads nowhere', () => {
  for (const path of paths) {
    const page = html(path);
    expect(page.querySelectorAll('h1'), path).toHaveLength(1);
    expect(page.querySelector('.crumbs'), path).toBeNull();
    expect(page.querySelector('.hero .small')!.textContent, path).toMatch(/then (?:from )?£29 a month unless you cancel\. Card needed/);
    for (const link of page.querySelectorAll('header a.btn, .hero a.btn:not(.btn-ghost)')) {
      expect(link.getAttribute('href'), path).toBe('#pricing');
    }
    for (const link of page.querySelectorAll('main a[href^="#"]')) {
      expect(page.getElementById(link.getAttribute('href')!.slice(1)), link.outerHTML).toBeTruthy();
    }
    for (const link of page.querySelectorAll('main a[href^="/"]:not([href$="/go"]), main img')) {
      const file = (link.getAttribute('href') ?? link.getAttribute('src'))!.split('#')[0];
      expect(existsSync(join(root, file.endsWith('/') ? file + 'index.html' : file)), file).toBe(true);
    }
  }
});

it('gives the trial we sell, and the refund and reminder in the homepage’s own words', () => {
  const notForYou = (page: Document, item: string) =>
    [...page.querySelectorAll(`#pricing ${item}`)].map((el) => el.textContent!.replace(/\s+/g, ' ').trim()).find((text) => text.startsWith('Not for you?'))!.replace('Not for you?', '').trim();
  const refund = notForYou(html('/'), '.stops div');
  expect(refund).toContain('Cancel within 14 days of your first payment');
  for (const path of paths) {
    const page = html(path);
    expect(notForYou(page, '.say p'), path).toBe(refund);
    // Every other number of days on the page, and in what Google and chat previews read, is the trial's
    const rest = (page.head.innerHTML + page.body.textContent).replace(/\s+/g, ' ').replace(refund, '');
    const days = [...rest.matchAll(/(\d+)[- ]days?\b/g)].map(([, n]) => Number(n));
    expect(days.length, path).toBeGreaterThan(3);
    expect(new Set(days), path).toEqual(new Set([TRIAL_DAYS]));
  }
});

it('keeps to what the places we advertise allow', () => {
  for (const path of paths) {
    const source = read(path + 'index.html');
    // OpenAI turns down pages that link to Instagram or straight to a chat or group
    expect(source, path).not.toMatch(/href="[^"]*(?:instagram\.com|wa\.me|whatsapp|t\.me|m\.me|messenger|discord\.(?:gg|com))/i);
    // the only scripts are our own: the page's, and the one that asks before it records anything (visitors.ts)
    const scripts = (source.match(/<script(?! type="application\/ld\+json")[^>]*>/g) ?? []).filter((tag) => !tag.includes('src="/visitors/visitors.js"'));
    expect(scripts, path).toEqual(adverts.find(({ slug }) => path.endsWith(`/${slug}/`))!.paste ? ['<script defer src="/start.js">'] : []);
    expect(source, path).not.toContain('<iframe');
  }
  expect(read(START_PATH + 'chatgpt/index.html')).toContain('It isn’t part of ChatGPT or connected with OpenAI.');
});

it('puts a visitor’s own post in the week, and keeps their words on the page', async () => {
  // Their words are never stored or sent, as the page says
  expect(read('start.js')).not.toMatch(/fetch|XMLHttp|sendBeacon|Storage|cookie|location|innerHTML|new Image/);
  const page = html(START_PATH + 'chatgpt/');
  document.body.innerHTML = page.body.innerHTML;
  const get = (id: string) => document.getElementById(id)!;
  const words = get('words') as HTMLTextAreaElement;
  const time = get('time') as HTMLInputElement;
  const day = (at: number) => get('week').children[at].querySelectorAll('li');
  vi.resetModules();
  // @ts-expect-error a page script, with nothing to export
  await import('../public/start.js');

  get('put').click();
  expect(get('said').textContent).toBe('Add some text for your post.');
  expect(words.getAttribute('aria-invalid')).toBe('true');

  words.dispatchEvent(new Event('input'));
  expect(get('said').textContent).toBe('');
  // a whole week at once isn't something the app takes yet, so the page says so
  for (const week of ['Here’s a week:\n\n**Monday:** Buns\n\n**Tuesday:** Soup', '1. Buns\n\n2. Soup', 'Mon: Buns\nTue: Soup', 'Caption 1: Buns\nCaption 2: Soup']) {
    words.value = week;
    get('put').click();
    expect(get('said').textContent, week).toContain('one at a time');
  }
  words.value = 'a'.repeat(2201);
  get('put').click();
  expect(get('said').textContent).toContain('over 2,200 characters');
  words.value = 'Soup';
  time.value = '';
  get('put').click();
  expect(day(1)).toHaveLength(0);
  expect(get('next').hidden).toBe(true);
  time.value = '12:00';

  words.value = '  <b>Soup</b> is on from today  ';
  get('put').click();
  expect(day(1)).toHaveLength(1);
  expect(day(1)[0].textContent).toBe('12:00  <b>Soup</b> is on from today');
  expect(day(1)[0].querySelector('.photo')).toBeNull();
  expect(get('said').textContent).toContain('Added to Tuesday at 12:00.');
  expect(words.value).toBe('');
  expect(get('next').hidden).toBe(false);

  // the next one is offered the next free day, and a full day stays in order
  const next = () => document.querySelector<HTMLInputElement>('[name=day]:checked')!.value;
  expect(next()).toBe('2');
  for (const then of ['3', '5', '6', '0']) {
    words.value = 'Open until 5pm';
    get('put').click();
    expect(next()).toBe(then);
  }
  document.querySelectorAll<HTMLInputElement>('[name=day]')[4].checked = true;
  for (const at of ['18:30', '09:00']) {
    words.value = 'At ' + at;
    time.value = at;
    get('put').click();
    document.querySelectorAll<HTMLInputElement>('[name=day]')[4].checked = true;
  }
  expect([...day(4)].map((post) => post.textContent!.trim().slice(0, 5))).toEqual(['09:00', '17:00', '18:30']);

  // one post can look like several, so a second press adds it
  words.value = 'Monday to Friday, 9 to 5\n\nSaturday, 9 to 1';
  get('put').click();
  expect(day(4)).toHaveLength(3);
  get('put').click();
  expect(day(4)).toHaveLength(4);
  expect(words.hasAttribute('aria-invalid')).toBe(false);
});

it('is complete without its script, and says early who can use it', () => {
  const page = html(START_PATH + 'chatgpt/');
  expect(page.querySelector('.words')!.hasAttribute('hidden')).toBe(true);
  for (const part of ['.hero .top', '#pricing']) expect(page.querySelector(part)!.textContent!.toLowerCase(), part).toContain('you need a facebook page');
  expect(page.querySelectorAll('#pricing tbody tr')).toHaveLength(4);
  // the trial buttons at the top jump past "Is it right for you?", so the price says it too
  expect(page.querySelector('#pricing')!.textContent).toContain('can’t connect LinkedIn');
});

it('keeps them out of search, the sitemap and our other pages', () => {
  expect(read('sitemap.xml')).not.toContain(START_PATH);
  for (const path of paths) {
    expect(html(path).querySelector('meta[name=robots]')?.getAttribute('content'), path).toContain('noindex');
  }
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.html') && !file.startsWith(START_PATH.slice(1))) expect(read(file), file).not.toContain(`href="${START_PATH}`);
  }
});

it('leaves them out while accounts are by invitation', () => {
  const invitation = site('invitation');
  for (const path of paths) expect(existsSync(join(invitation, path, 'index.html')), path).toBe(false);
});
