// @vitest-environment jsdom
// OURS (2026-12-27): the guides for people choosing a tool.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buyerGuides } from './buyers.mjs';
import { site } from './site';

const root = site('open', 'all');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');

it.each(buyerGuides.map((guide) => [guide.path, guide] as const))('publishes %s with its own search details, date and sources', (path, { name, short }) => {
  const page = html(path);
  const url = 'https://kanosena.com' + path;
  expect(page.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(url);
  expect(page.querySelectorAll('h1')).toHaveLength(1);
  expect(page.title.length).toBeLessThanOrEqual(60);
  const description = page.querySelector('meta[name=description]')!.getAttribute('content')!;
  expect(description.length).toBeGreaterThan(70);
  expect(description.length).toBeLessThanOrEqual(160);
  expect(read('sitemap.xml')).toContain(`<loc>${url}</loc>`);
  const card = html('/social-media-for/').querySelector(`main a[href="${path}"]`);
  expect(card?.querySelector('h3')?.textContent).toBe(name);
  expect(card?.textContent).toContain(short);

  const main = page.querySelector('main')!;
  expect(main.textContent).not.toMatch(/&lt;|undefined|NaN|\$\{|To be written/);
  expect(main.textContent).not.toMatch(/(at|then|it’s) £29 a month|one plan|No yearly plan/);
  expect(page.querySelector('.hero .small')!.textContent).toMatch(/\d\d\/\d\d\/20\d\d/);
  expect(page.querySelector('.hero .small')!.textContent).toMatch(/We make Kanosena/);
  for (const table of page.querySelectorAll('.table-wrap')) {
    expect(table.classList.contains('stacked'), 'hides columns on a phone').toBe(true);
    expect(table.closest('section')!.querySelector('.fine a[href^="https://"]')).toBeTruthy();
  }
  for (const link of page.querySelectorAll('main a[href^="#"]')) {
    expect(page.getElementById(link.getAttribute('href')!.slice(1)), link.outerHTML).toBeTruthy();
  }
  for (const link of page.querySelectorAll('main a[href^="/"]')) {
    const file = link.getAttribute('href')!.split(/[?#]/)[0];
    expect(() => read(file.endsWith('/') ? file + 'index.html' : file), file).not.toThrow();
  }
});
