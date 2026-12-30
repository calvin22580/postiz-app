// @vitest-environment jsdom
// OURS (2026-12-24): the busy months by trade, and the how-to guides beside it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { awarenessGuides } from './awareness.mjs';
import { ACCESS_PATH, LINK_PATH, NAME_PATH, facebookGuides } from './facebook.mjs';
import { FIND_PATH, PAGE_PATH, SAFE_PATH, SEARCHES_PATH, SIZES_PATH, advert, howtos, templates } from './howtos.mjs';
import { QR_PATH, REPLY_PATH, REVIEW_LINK_PATH, reviewGuides } from './reviews.mjs';
import { searches } from './searches.mjs';
import { site } from './site';
import { trades } from './trades.mjs';

const root = site('open');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');
const rows = searches.flatMap((group) => group.rows);

it.each([...howtos, ...facebookGuides, ...reviewGuides, ...awarenessGuides].map((guide) => [guide.path, guide] as const))('publishes %s with its own search details and links it from the hub', (path, { name }) => {
  const page = html(path);
  const url = 'https://kanosena.com' + path;
  const graph = (doc: Document) => JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!)['@graph'];
  const hub = html('/social-media-for/');
  expect(page.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(url);
  expect(page.querySelectorAll('h1')).toHaveLength(1);
  expect(page.title.length).toBeLessThanOrEqual(60);
  const description = page.querySelector('meta[name=description]')!.getAttribute('content')!;
  expect(description.length).toBeGreaterThan(70);
  expect(description.length).toBeLessThanOrEqual(160);
  expect(read('sitemap.xml')).toContain(`<loc>${url}</loc><lastmod>${graph(page)[0].dateModified}</lastmod>`);
  expect(graph(hub)[0].hasPart.map((node: { '@id': string }) => node['@id'])).toContain(url + '#webpage');
  expect(hub.querySelector(`main a[href="${path}"] h3`)?.textContent).toBe(name);
  for (const link of page.querySelectorAll('main a[href^="#"]')) {
    expect(page.getElementById(link.getAttribute('href')!.slice(1)), link.outerHTML).toBeTruthy();
  }
  for (const link of page.querySelectorAll('main a[href^="/"]')) {
    const file = link.getAttribute('href')!.split(/[?#]/)[0];
    expect(() => read(file.endsWith('/') ? file + 'index.html' : file), file).not.toThrow();
  }
  expect(page.querySelector('main')!.textContent).not.toMatch(/&lt;|undefined|\$\{/);
});

it('keeps each trade’s twelve months around an average of 100', () => {
  expect(new Set(rows.map(([trade]) => trade)).size).toBe(rows.length);
  for (const [trade, , slug, values, busy, quiet] of rows) {
    expect(values, trade).toHaveLength(12);
    expect(Math.abs(values.reduce((sum, value) => sum + value) / 12 - 100), trade).toBeLessThan(3);
    for (const month of busy) expect(values[month], trade).toBeGreaterThanOrEqual(115);
    for (const month of quiet) expect(values[month], trade).toBeLessThanOrEqual(85);
    if (slug && slug !== 'roofers') expect(trades.map((guide) => guide.slug), trade).toContain(slug);
  }
});

it('says in words what the figures say', () => {
  const page = html(SEARCHES_PATH);
  const values = (trade: string) => rows.find(([name]) => name === trade)![3];
  const busy = (trade: string) => rows.find(([name]) => name === trade)![4];
  const text = page.querySelector('main')!.textContent!;
  expect(page.querySelectorAll('.searches tbody tr')).toHaveLength(rows.length);
  expect(page.querySelectorAll('.spark .busy')).toHaveLength(rows.flatMap((row) => row[4]).length);
  expect(text).toContain(`Searches for gardeners go from ${values('Gardeners')[11]} in December to ${values('Gardeners')[3]} in April and ${values('Gardeners')[4]} in May`);
  expect(text).toContain(`Chimney sweeps go from ${values('Chimney sweeps')[4]} in May to ${values('Chimney sweeps')[8]} in September`);
  const peak = (trade: string) => values(trade).indexOf(Math.max(...values(trade)));
  expect(['Landscapers', 'Boiler servicing', 'Gutter cleaning', 'Plumbers', 'Gardeners'].map(peak)).toEqual([3, 9, 9, 9, 4]);
  for (const trade of ['Gyms', 'Dentists', 'Loft conversions', 'Mortgage advisers', 'Wedding venues', 'Builders', 'Roofers', 'Electricians']) expect(busy(trade), trade).toContain(0);
  for (const trade of ['Butchers', 'Jewellers', 'Gift shops', 'Bookshops', 'Boiler repairs']) expect(busy(trade), trade).toContain(11);
  const row = (trade: string) => Array.from(page.querySelectorAll('.searches tbody tr')).find((tr) => tr.querySelector('th')!.firstChild!.textContent === trade)!;
  const cells = (trade: string) => Array.from(row(trade).querySelectorAll('td'), (td) => td.textContent).slice(1);
  expect(cells('Boiler repairs')).toEqual(['Nov to Jan', 'May to Aug', 'Oct']);
  expect(cells('Boiler servicing')).toEqual(['Jan, Sep to Nov', 'Apr to Jul', 'Dec, Aug']);
  expect(cells('Locksmiths')).toEqual(['No clear peak', 'None', 'Any time']);
  for (const [trade, phrase] of rows) expect(row(trade).querySelector('th small')!.textContent, trade).toBe(`“${phrase}”`);
  expect(html('/social-media-for/builders/').querySelector(`#year a[href="${SEARCHES_PATH}"]`)).toBeTruthy();
});

it('offers templates in the sizes it names', () => {
  const page = html(SIZES_PATH);
  for (const { file, width, height } of [...templates, advert]) {
    const png = readFileSync(join(root, SIZES_PATH, file));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], file).toEqual([width, height]);
    if (file !== advert.file) expect(page.querySelector(`a[download][href="${SIZES_PATH}${file}"]`), file).toBeTruthy();
  }
});

it('gives the safe zones for an advert that Meta’s percentages come to', () => {
  const text = html(SAFE_PATH).querySelector('main')!.textContent!;
  const pixels = [advert.height * 0.14, advert.height * 0.35, advert.width * 0.06].map(Math.ceil);
  expect([advert.top, advert.bottom, advert.side]).toEqual(pixels);
  expect(text).toContain(`On 1080 × 1920 that’s ${pixels[0]}, ${pixels[1]} and ${pixels[2]} pixels.`);
  expect(html(SAFE_PATH).querySelectorAll('.stage [data-zone]:not([hidden])')).toHaveLength(1);
  for (const file of [templates[0].file, advert.file]) expect(html(SAFE_PATH).querySelector(`a[download][href="${SIZES_PATH}${file}"]`), file).toBeTruthy();
});

it('checks a picture without sending it anywhere', () => {
  const script = read('safe-zone.js');
  expect(script).not.toMatch(/fetch|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|cookie/);
  expect(html(SAFE_PATH).querySelector('script[src="/safe-zone.js"]')).toBeTruthy();
});

it('draws a QR code without sending the link anywhere', () => {
  const page = html(QR_PATH);
  // Beside the page's own scripts there can be the one that asks before it records anything (visitors.ts).
  const files = Array.from(page.querySelectorAll('script[src]'), (script) => script.getAttribute('src')).filter((file) => file !== '/visitors/visitors.js');
  expect(files).toEqual(['/qrcode-generator.js', '/qr-code.js']);
  for (const file of files) expect(read(file!), file!).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|cookie/);
  expect(read('qrcode-generator.js')).toContain('Copyright (c) 2009 Kazuhiko Arase');
  const canvas = page.getElementById('code') as HTMLCanvasElement;
  const fillRect = vi.fn();
  vi.spyOn(canvas, 'getContext').mockReturnValue({ fillRect } as never);
  new Function('document', 'window', read('qrcode-generator.js') + '\n' + read('qr-code.js'))(page, {});
  const link = page.getElementById('link') as HTMLInputElement;
  const type = (value: string) => {
    fillRect.mockClear();
    link.value = value;
    link.dispatchEvent(new Event('input'));
    return page.getElementById('goes')!.textContent;
  };
  expect(type('facebook.com/yourpage')).toBe('https://facebook.com/yourpage');
  expect(fillRect.mock.calls.length).toBeGreaterThan(100);
  expect(canvas.hidden).toBe(false);
  for (const wrong of ['', 'not a link', 'javascript:alert(1)', 'https://a.com/' + 'z'.repeat(3000)]) {
    expect(type(wrong), wrong.slice(0, 20)).toBe('');
    expect(fillRect).not.toHaveBeenCalled();
    expect((page.getElementById('print') as HTMLButtonElement).disabled).toBe(true);
  }
});

it('links the how-to guides to each other', () => {
  for (const path of [REVIEW_LINK_PATH, PAGE_PATH]) expect(html(path).querySelector(`main a[href^="${QR_PATH}"]`), path).toBeTruthy();
  expect(html(REVIEW_LINK_PATH).querySelector(`main a[href="${REPLY_PATH}"]`)).toBeTruthy();
  expect(html(REPLY_PATH).querySelector(`main a[href="${REVIEW_LINK_PATH}"]`)).toBeTruthy();
  for (const path of [LINK_PATH, NAME_PATH]) expect(html(path).querySelector(`main a[href^="${ACCESS_PATH}"]`), path).toBeTruthy();
  expect(html('/guides/schedule-facebook-and-instagram-posts/').querySelector(`main a[href="${FIND_PATH}"]`)).toBeTruthy();
  expect(html(PAGE_PATH).querySelector(`main a[href="${SIZES_PATH}"]`)).toBeTruthy();
});
