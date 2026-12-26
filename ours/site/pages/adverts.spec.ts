// @vitest-environment jsdom
// OURS (2026-12-24): the pages our adverts open. sample-week.spec.ts checks the
// price and card beside every trial button, here too.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { SIGNUP_SOURCES } from '@gitroom/helpers/ours/signup.source';
import { TRIAL_DAYS } from '../../autumn/catalogue';
import { START_PATH, adverts } from './adverts.mjs';
import { site } from './site';

const root = site('open');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');
const paths = adverts.map(({ slug }) => `${START_PATH}${slug}/`);

it('sends every trial button on an advert’s page to sign-up with that advert’s label', () => {
  for (const { slug } of adverts) {
    const label = `ad-${slug}-a`;
    const links = [...html(`${START_PATH}${slug}/`).querySelectorAll('a[href*="/auth/"]:not([href$="/auth/login"])')];
    expect(links.map((link) => link.getAttribute('href')), slug).toEqual(Array(2).fill(`https://app.kanosena.com/auth/trial?from=${label}`));
    expect(SIGNUP_SOURCES).toContain(label);
  }
});

it('has a price to read before the trial button, and nothing that leads nowhere', () => {
  for (const path of paths) {
    const page = html(path);
    expect(page.querySelectorAll('h1'), path).toHaveLength(1);
    expect(page.querySelector('.hero .small')!.textContent, path).toMatch(/then (?:from )?£29 a month unless you cancel\. Card needed/);
    for (const link of page.querySelectorAll('header a.btn, .hero a.btn:not(.btn-ghost)')) {
      expect(link.getAttribute('href'), path).toBe('#pricing');
    }
    for (const link of page.querySelectorAll('main a[href^="#"]')) {
      expect(page.getElementById(link.getAttribute('href')!.slice(1)), link.outerHTML).toBeTruthy();
    }
    for (const link of page.querySelectorAll('main a[href^="/"], main img')) {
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
    // no tracking, as our privacy policy promises
    expect(source.match(/<script(?! type="application\/ld\+json")/g), path).toBeNull();
    expect(source, path).not.toContain('<iframe');
  }
  expect(read(START_PATH + 'chatgpt/index.html')).toContain('It isn’t part of ChatGPT or connected with OpenAI.');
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
