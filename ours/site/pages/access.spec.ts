// @vitest-environment jsdom
// OURS (2026-12-22): before sign-up opens, no page may offer the trial, give the
// price or lead to a page that isn't there. The specs that check the price and
// the trial build the site as it is after sign-up opens.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { expect, it } from 'vitest';
import { buyerGuides } from './buyers.mjs';
import { comparisons } from './compare.mjs';
import { PUBLIC, site } from './site';

const root = site('invitation');
const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? files(join(folder, entry.name)) : [join(folder, entry.name)]);
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const html = (file: string) => new DOMParser().parseFromString(read(file), 'text/html');
// their words come from the app and stay as Google's reviewers saw them
const FROZEN = ['app/index.html', 'privacy/index.html', 'terms/index.html', 'data-deletion/index.html'];
const pages = files(root).filter((file) => basename(file) === 'index.html').map((file) => relative(root, file));
const ours = pages.filter((page) => !FROZEN.includes(page));
const ASK = 'mailto:support@kanosena.com?subject=Early%20access%20to%20Kanosena';

it('is built from the words in the repo', () => {
  const live = site();
  const published = files(PUBLIC).filter((file) => file.endsWith('.html')).map((file) => relative(PUBLIC, file));
  expect(files(live).filter((file) => file.endsWith('.html')).map((file) => relative(live, file)).sort()).toEqual(published.sort());
  for (const page of [...published, 'sitemap.xml']) expect(readFileSync(join(PUBLIC, page), 'utf8'), page).toBe(readFileSync(join(live, page), 'utf8'));
});

it('won’t build the other part into the live folder', () => {
  // If this ever fails, public/ now holds the wrong part: restore it with git.
  const build = join(PUBLIC, '..', 'build-pages.mjs');
  const other = readFileSync(build, 'utf8').includes("const LIVE = 'open'") ? 'invitation' : 'open';
  for (const out of [[], ['--out', relative(process.cwd(), PUBLIC)]]) {
    expect(() => execFileSync(process.execPath, [build, '--sign-up', other, ...out], { stdio: 'pipe' })).toThrow(/public\/ holds the part that is live/);
  }
});

it.each(['open', 'invitation'] as const)('keeps the spaces between sentences when %s', (part) => {
  for (const page of ['index.html', 'sample-week/index.html']) {
    const doc = new DOMParser().parseFromString(readFileSync(join(site(part), page), 'utf8'), 'text/html');
    for (const words of Array.from(doc.querySelectorAll('p, dd'))) expect(words.textContent, page).not.toMatch(/[a-z][.?!][A-Z]/);
    expect(doc.querySelector('meta[name=description]')?.getAttribute('content'), page).not.toMatch(/[a-z][.?!][A-Z]/);
  }
});

it.each(ours)('says accounts are by invitation on %s, with no price, trial or sign-up link', (page) => {
  const source = read(page);
  const doc = html(page);
  expect(source).not.toMatch(/£29|auth\/trial|free trial|charged automatically|your trial ends|Card needed|need a card|Plan and usage/i);
  expect(source).not.toMatch(/<!-- \/?(?:open|invitation) -->/);
  for (const { path } of [...comparisons, ...buyerGuides]) expect(source).not.toContain(path);
  expect(doc.querySelector('header a.btn')?.getAttribute('href')).toBe('/#try');
  const closing = doc.querySelector('.closing, #trial');
  expect(closing?.textContent).toContain('New accounts are by invitation for now.');
  expect(closing?.querySelector('a.btn')?.getAttribute('href')).toBe(ASK);
});

it('asks for an invitation on the homepage and says what it costs today', () => {
  const home = html('index.html');
  expect(home.querySelector('.hero a.btn')?.getAttribute('href')).toBe('#try');
  expect(home.querySelector('.hero .start a:not(.btn)')?.getAttribute('href')).toBe('#pricing');
  expect(home.querySelector('meta[name=description]')?.getAttribute('content')).toContain('by invitation for now');
  const plan = home.querySelector('#pricing')!;
  expect(home.querySelectorAll('#pricing .plan')).toHaveLength(1);
  expect(plan.querySelector('a.btn')?.getAttribute('href')).toBe(ASK);
  expect(plan.textContent).toContain('paid plans aren’t open yet');
  const app = JSON.parse(home.querySelector('script[type="application/ld+json"]')!.textContent!)['@graph'][2];
  expect(app['@type']).toBe('WebApplication');
  expect(app).not.toHaveProperty('offers');
});

it('leads nowhere that isn’t there', () => {
  const there = new Set(files(root).map((file) => '/' + relative(root, file)));
  for (const page of pages) {
    const doc = html(page);
    for (const link of Array.from(doc.querySelectorAll('a[href^="/"]'))) {
      const path = link.getAttribute('href')!.split(/[?#]/)[0];
      expect(there.has(path.endsWith('/') ? path + 'index.html' : path), `${page} to ${path}`).toBe(true);
    }
  }
  for (const [, path] of read('sitemap.xml').matchAll(/<loc>https:\/\/kanosena\.com([^<]*)<\/loc>/g)) {
    expect(there.has(path + 'index.html'), path).toBe(true);
  }
});
