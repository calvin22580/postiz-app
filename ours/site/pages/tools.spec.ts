// @vitest-environment jsdom
// OURS (2026-12-28): the free tools. What each one makes is checked in its own spec in tools/.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { site } from './site';
import { freeTools, toolFiles } from './tools.mjs';

const root = site('open', 'all');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');

it.each(freeTools.map((tool) => [tool.path, tool] as const))('publishes %s with its own search details, date and files', (path, { name, short }) => {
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
  expect(page.querySelector('.hero .small')!.textContent).toMatch(/\d\d\/\d\d\/20\d\d/);
  for (const link of page.querySelectorAll('main a[href^="#"]')) {
    expect(page.getElementById(link.getAttribute('href')!.slice(1)), link.outerHTML).toBeTruthy();
  }
  for (const link of page.querySelectorAll('main a[href^="/"]')) {
    const file = link.getAttribute('href')!.split(/[?#]/)[0];
    expect(() => read(file.endsWith('/') ? file + 'index.html' : file), file).not.toThrow();
  }
});

it.each(freeTools.map(({ path }) => path))('keeps what people type into %s in their browser', (path) => {
  const { scripts, styles } = toolFiles(path)!;
  const page = html(path);
  for (const name of scripts) {
    expect(page.querySelector(`script[src="/${name}.js"]`)).toBeTruthy();
    expect(read(`${name}.js`)).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|document\.cookie|innerHTML/);
  }
  for (const name of styles) expect(page.querySelector(`link[href="/${name}.css"]`)).toBeTruthy();
});
