// @vitest-environment jsdom
// OURS (2026-12-22): the layout of the guides, and the page that lists them.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { industries } from './industries.mjs';
import { businesses, exampleWeeks } from './showcase.mjs';
import { groups, trades } from './trades.mjs';

const root = join(__dirname, '..', 'public');
const page = (path = '') => new DOMParser().parseFromString(readFileSync(join(root, 'social-media-for', path, 'index.html'), 'utf8'), 'text/html');
const script = readFileSync(join(root, 'guide.js'), 'utf8');
const get = (id: string) => document.getElementById(id)!;

function open(path = '') {
  document.body.replaceChildren(...Array.from(page(path).body.children));
  new Function(script)();
}

it.each(trades.map((trade) => [trade.slug, trade] as const))('says what %s needs to be found and laid out', (slug, trade) => {
  expect(groups).toContain(trade.group);
  expect(trade.one).toMatch(/^an? \S/);
  expect(trade.also.length).toBeGreaterThan(0);
  expect(trade.h1Html).toMatch(/ for \S/);
  expect(industries).toHaveProperty(slug);
  const week = exampleWeeks.find((example) => example.slug === slug)!;
  expect(week.posts.map(({ day, time, channel, words }) => ({ day, time, channel, words })))
    .toEqual(trade.example.cards.map(({ day, time, channel, cp }) => ({ day, time, channel, words: cp })));
});

it.each(trades.map(({ slug }) => slug))('gives %s its answer first, one heading a section, and a way to other guides', (slug) => {
  const doc = page(slug);
  expect(doc.querySelectorAll('h1')).toHaveLength(1);
  expect(doc.querySelector('main section')?.id).toBe('short');
  for (const section of doc.querySelectorAll('.guide section')) expect(section.querySelectorAll('h2'), section.id).toHaveLength(1);
  const more = Array.from(doc.querySelectorAll('#other-trades a'), (link) => link.getAttribute('href'));
  expect(more).toContain('/social-media-for/');
  expect(more).not.toContain(`/social-media-for/${slug}/`);
  expect(new Set(more).size).toBe(Math.min(6, trades.length));
});

it('says where every photo came from', () => {
  const photos = readdirSync(join(root, 'photos')).filter((file) => file.endsWith('.webp')).map((file) => file.slice(0, -5));
  const rows = readFileSync(join(root, 'photos', 'photos.csv'), 'utf8').trim().split('\n').slice(1);
  expect(rows.map((row) => row.split(',')[0]).sort()).toEqual(photos.sort());
  for (const row of rows) expect(row).toMatch(/^[^,]+,(?:Pexels,.+,https:\/\/www\.pexels\.com\/photo\/|Unsplash,.+,https:\/\/unsplash\.com\/photos\/)/);
});

it('lists every guide once, in its group', () => {
  const doc = page();
  for (const { slug } of trades) expect(doc.querySelectorAll(`.tiles a[href="/social-media-for/${slug}/"]`), slug).toHaveLength(1);
  expect(doc.querySelector('.find')?.hasAttribute('hidden')).toBe(true);
});

it('finds a guide by the name people use for the work', () => {
  open();
  const find = get('find') as HTMLInputElement;
  const search = (text: string) => {
    find.value = text;
    find.dispatchEvent(new Event('input'));
    return Array.from(document.querySelectorAll('li[data-find]:not([hidden]) a'), (link) => link.getAttribute('href'));
  };
  const all = search('').length;
  expect(search('Plumbers')).toEqual(['/social-media-for/tradespeople/']);
  expect(search('painter')).toEqual(['/social-media-for/tradespeople/']);
  expect(search('B and B')).toEqual(['/social-media-for/bnbs-and-holiday-lets/']);
  expect(search('car')).toContain('/social-media-for/garages/');
  expect(search('car')).not.toContain('/social-media-for/nurseries-and-childminders/');
  expect(search('cafe')).toContain('/social-media-for/restaurants-and-cafes/');
  expect(get('found').textContent).toMatch(/^\d+ guides?$/);
  expect(search('plumbers in Leeds')).toEqual(['/social-media-for/tradespeople/']);
  expect(search('I am a financial advisor')).toEqual(['/social-media-for/financial-advisers/']);
  // every name in the homepage's picker finds its guide
  for (const { slug, word, guide } of businesses) if (guide) expect(search(word), word).toContain(`/social-media-for/${slug}/`);
  expect(search('zookeeper').every((href) => href!.startsWith('/guides/'))).toBe(true);
  expect(get('found').textContent).toContain('No guide for that yet');
  expect(search('')).toHaveLength(all);
  expect(document.querySelector('.group[hidden]')).toBeNull();
});

it('copies a post, or selects it when copying is refused', async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  open('accountants');
  const button = document.querySelector<HTMLButtonElement>('[data-copy]')!;
  expect(button.hidden).toBe(false);
  button.click();
  const status = button.nextElementSibling!;
  await vi.waitFor(() => expect(status.textContent).toContain('Copied'));
  expect(writeText).toHaveBeenCalledWith(get('post-1').textContent);
  button.click();
  await vi.waitFor(() => expect(status.textContent).toContain('Copy the selected text'));
  expect(document.activeElement).toBe(get('post-1'));
});
