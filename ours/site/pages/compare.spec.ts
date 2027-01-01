// @vitest-environment jsdom
// OURS (2026-12-22): the comparison guides, their sources and their sums.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { AI_TOOLS_CHECKED, AI_TOOLS_PATH, COMPARE_CHECKED, COST_PATH, FREE_PATH, PRICES_PATH, comparisons, inPounds, prices } from './compare.mjs';
import { site } from './site';
import { TRIAL_DAYS } from '../../autumn/catalogue';

// Once sign-up opens. access.spec.ts checks the site before that.
const root = site('open', 'one');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');
const TRIAL = `${TRIAL_DAYS}-day free trial, then £29 a month, charged automatically unless you cancel`;

it('publishes each comparison with its own search details and links it from the hub', () => {
  const sitemap = read('sitemap.xml');
  const hub = html('/social-media-for/');
  for (const { path, name } of comparisons) {
    const page = html(path);
    const url = 'https://kanosena.com' + path;
    expect(page.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(url);
    expect(page.querySelectorAll('h1'), path).toHaveLength(1);
    expect(page.title.length, path).toBeLessThanOrEqual(60);
    const description = page.querySelector('meta[name=description]')!.getAttribute('content')!;
    expect(description.length, path).toBeGreaterThan(70);
    expect(description.length, path).toBeLessThanOrEqual(160);
    expect(sitemap).toContain(`<loc>${url}</loc>`);
    expect(hub.querySelector(`.tiles a[href="${path}"] h3`)?.textContent).toBe(name);
    for (const link of page.querySelectorAll<HTMLAnchorElement>('main a[href^="#"]')) {
      expect(page.getElementById(link.getAttribute('href')!.slice(1)), link.outerHTML).toBeTruthy();
    }
    for (const link of page.querySelectorAll('main a[href^="/"]')) {
      const file = link.getAttribute('href')!.split(/[?#]/)[0];
      expect(() => read(file.endsWith('/') ? file + 'index.html' : file), file).not.toThrow();
    }
  }
});

it('dates every comparison, says whose site it is and links a source under each table', () => {
  for (const { path } of comparisons) {
    const page = html(path);
    const small = page.querySelector('.hero .small')!.textContent;
    expect(small, path).toContain(path === AI_TOOLS_PATH ? AI_TOOLS_CHECKED : COMPARE_CHECKED);
    expect(small, path).toMatch(/We make (Kanosena|a scheduling tool)/);
    for (const table of page.querySelectorAll('.table-wrap')) {
      expect(table.classList.contains('stacked'), `${path} hides columns on a phone`).toBe(true);
      expect(table.closest('section')!.querySelector('.fine a[href^="https://"]'), path).toBeTruthy();
    }
  }
});

it('works out the pound prices from the list prices, with VAT', () => {
  expect(inPounds('$', 99)).toBe('£93');
  expect(inPounds('£', 59)).toBe('£71');
  expect(inPounds('€', 20)).toBe('£20');
  expect(inPounds('€', 20, 1)).toBe('£17');
  const pounds = (tool: string, covers: string, when: 'monthly' | 'yearly') => {
    const row = prices.find((p) => p.tool.startsWith(tool) && p.covers.startsWith(covers))!;
    return Number(inPounds((when === 'yearly' && row.yearlyCurrency) || row.currency, row[when]!, row.vat).slice(1));
  };
  // What the page says in words: Buffer least for two accounts, and less than our £29 for five.
  const others = [pounds('Later', '1', 'yearly'), pounds('Metricool', 'Up', 'yearly')];
  expect(pounds('Buffer', '2', 'yearly')).toBeLessThan(Math.min(...others));
  expect(Math.max(...others)).toBeLessThan(pounds('Buffer', '5', 'yearly'));
  expect(pounds('Buffer', '5', 'monthly')).toBeLessThan(29);
  expect(pounds('Hootsuite', '5', 'yearly')).toBeGreaterThan(29);
  expect(html(PRICES_PATH).querySelector('#prices table')!.textContent).toContain('£93 ($99 before VAT)£71 (£59 before VAT)');
});

it('gives our price and the automatic charge, and says what we can’t do', () => {
  expect(html(FREE_PATH).querySelector('#not-free')!.textContent).toContain(TRIAL);
  expect(html(FREE_PATH).querySelector('#pay')!.textContent).toContain('aren’t open to new accounts yet');
  expect(html(PRICES_PATH).querySelector('#kanosena')!.textContent).toContain(TRIAL);
  expect(html(PRICES_PATH).querySelector('#kanosena')!.textContent).toContain('can only connect Facebook Pages, Instagram, Threads, Bluesky, X, Telegram, Discord, Tumblr, WordPress and Listmonk');
  expect(html(COST_PATH).querySelector('#kanosena')!.textContent).toContain('£29 a month');
  expect(html(AI_TOOLS_PATH).querySelector('#kanosena')!.textContent).toContain('It starts from your photos, so if you want a tool to come up with posts without them, one of the others here is a better choice.');
});
