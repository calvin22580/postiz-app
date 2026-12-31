// @vitest-environment jsdom
// OURS: verify the committed visitor pages, including the no-script journey.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { roofers } from './roofers.mjs';

const root = join(__dirname, '..', 'public');
const route = '/social-media-for/roofers/';
const origin = 'https://kanosena.com';
const html = (path: string) => new DOMParser().parseFromString(
  readFileSync(join(root, path, 'index.html'), 'utf8'),
  'text/html',
);

it('connects the roofing examples to both the sample week and trade guides', () => {
  const page = html(route);
  for (const from of ['/social-media-for/', '/social-media-for/tradespeople/', '/sample-week/']) {
    expect(html(from).querySelector(`main a[href="${route}"]`), from).toBeTruthy();
    expect(page.querySelector(`main a[href="${from}"]`), from).toBeTruthy();
  }
  const examples = page.querySelectorAll('section:not(#reply) blockquote p');
  expect(examples).toHaveLength(5);
  expect(Array.from(examples, (e) => e.textContent)).toEqual(roofers.examples.map((e) => e.post));
  expect(page.title).toBe(roofers.title);
  expect(page.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(roofers.description);
  expect(new Set(Array.from(examples, (e) => e.textContent)).size).toBe(5);
  expect(page.querySelector('.lede')?.textContent).toContain('fictional');
  expect(page.querySelector('#reply blockquote')?.textContent).toContain('garage');
  expect(page.querySelector('form')).toBeNull();
  // The posts are there without a script. Its own two only add the Copy buttons and mark the menu; the third asks about cookies.
  expect(Array.from(page.querySelectorAll('script:not([type="application/ld+json"])'), (s) => s.getAttribute('src'))).toEqual(['/guide.js', '/marketing.js', '/visitors/visitors.js']);
  expect(page.querySelectorAll('[data-copy][hidden]')).toHaveLength(5);
});

it('publishes a single, consistent URL for each static guide in the sitemap and page metadata', () => {
  const sitemap = new DOMParser().parseFromString(
    readFileSync(join(root, 'sitemap.xml'), 'utf8'),
    'application/xml',
  );
  const urls = Array.from(sitemap.querySelectorAll('url'));
  const locations = urls.map((url) => url.querySelector('loc')!.textContent!);
  expect(locations).toContain(origin + route);
  expect(new Set(locations).size).toBe(locations.length);
  const hub = html('/social-media-for/');
  const graph = (page: Document) => JSON.parse(page.querySelector('script[type="application/ld+json"]')!.textContent!)['@graph'];
  const links = graph(hub)[0].hasPart.map((node: { '@id': string }) => node['@id']);
  for (const [i, url] of locations.entries()) {
    const path = new URL(url).pathname;
    if (!path.startsWith('/social-media-for/')) continue;
    const page = html(path);
    expect(page.querySelector('link[rel=canonical]')?.getAttribute('href'), path).toBe(url);
    expect(page.querySelector('meta[property="og:url"]')?.getAttribute('content'), path).toBe(url);
    expect(page.querySelectorAll('h1'), path).toHaveLength(1);
    const [website, crumbs] = graph(page);
    expect(website.url, path).toBe(url);
    expect(website.dateModified, path).toBe(urls[i].querySelector('lastmod')!.textContent);
    expect(crumbs.itemListElement.at(-1).item, path).toBe(url);
    if (path !== '/social-media-for/') expect(links).toContain(website['@id']);
  }
});
