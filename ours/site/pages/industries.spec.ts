// @vitest-environment jsdom
// OURS (2026-12-22): the researched sections on the trade guides.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { industries } from './industries.mjs';
import { unreleased } from './professions.mjs';
import { trades } from './trades.mjs';

const root = join(__dirname, '..', 'public', 'social-media-for');
const page = (slug: string) => new DOMParser().parseFromString(readFileSync(join(root, slug, 'index.html'), 'utf8'), 'text/html');
const slugs = Object.keys(industries);

it('only adds research to a trade guide that exists', () => {
  const known = trades.map(({ slug }) => slug);
  for (const slug of slugs) expect(known).toContain(slug);
});

it.each(slugs)('shows the research, dates and drafts on %s', (slug) => {
  const doc = page(slug);
  const { facts, dates, drafts } = industries[slug as keyof typeof industries];
  const sources = [...doc.querySelectorAll('#customers .src')].map((el) => [el.textContent, el.getAttribute('href')]);
  expect(sources).toEqual(facts.map(([, , [label, url]]) => [label, url ?? null]));
  expect(doc.querySelectorAll('#start tbody tr')).toHaveLength(dates.length);
  expect(doc.querySelectorAll('#fill-in .drafts > li')).toHaveLength(drafts.length);
  for (const link of doc.querySelectorAll('.jump a')) expect(doc.querySelector(link.getAttribute('href')!)).toBeTruthy();
});

it('keeps a guide from Google until its step, while visitors can still find it', () => {
  const known = trades.map(({ slug }) => slug);
  const sitemap = readFileSync(join(root, '..', 'sitemap.xml'), 'utf8');
  const hub = page('');
  for (const slug of unreleased) expect(known).toContain(slug);
  for (const slug of known) {
    const held = unreleased.includes(slug);
    const robots = page(slug).querySelector('meta[name=robots]')?.getAttribute('content');
    expect(robots, slug).toBe(held ? 'noindex, follow' : undefined);
    expect(sitemap.includes(`/social-media-for/${slug}/</loc>`), slug).toBe(!held);
    expect(hub.querySelector(`main a[href="/social-media-for/${slug}/"]`), slug).toBeTruthy();
  }
});

it.each(slugs)('leaves every fact in a draft on %s for the owner', (slug) => {
  for (const [heading, text] of industries[slug as keyof typeof industries].drafts) {
    expect(text, heading).toMatch(/\[[^\]]+\]/);
    // A figure outside the brackets would be a made-up fact about the owner's business.
    expect(text.replace(/\[[^\]]+\]/g, ''), heading).not.toMatch(/\d|£|%/);
  }
  const shown = page(slug).querySelectorAll('#fill-in blockquote');
  expect(shown).toHaveLength(industries[slug as keyof typeof industries].drafts.length);
  for (const draft of shown) expect(draft.querySelector('mark')).toBeTruthy();
});

it.each(slugs)('has been rebuilt since the words for %s last changed', (slug) => {
  const text = page(slug).querySelector('main')!.textContent;
  const { lead, facts, plan, dates, drafts } = industries[slug as keyof typeof industries];
  for (const words of [lead, ...facts.map(([h, p]) => [h, p]), ...plan, ...dates, ...drafts].flat()) expect(text).toContain(words);
});

it.each(slugs)('has a figure above every finding on %s', (slug) => {
  for (const { textContent } of page(slug).querySelectorAll('#customers li>b')) expect(textContent).toMatch(/\S/);
  expect(page(slug).querySelector('main')!.textContent).not.toContain('undefined');
});

// OURS (2026-12-27): the app's First week offers the same posts
it('has been built into the app since the posts last changed', () => {
  const file = join(__dirname, '../../../apps/frontend/src/ours/first-week/trade.posts.json');
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(
    trades.map(({ slug, name, group }) => ({ slug, name, group, posts: industries[slug as keyof typeof industries].drafts }))
  );
});

it('asks for the energy rating in every advert for a home', () => {
  const adverts = industries['estate-agents'].drafts.filter(([heading]) => ['New on the market', 'To let'].includes(heading));
  expect(adverts).toHaveLength(2);
  for (const [heading, text] of adverts) expect(text, heading).toContain('EPC rating [rating]');
});

it.each(slugs)('keeps our price and trial out of the new sections on %s', (slug) => {
  const text = ['#customers', '#start', '#fill-in'].map((id) => page(slug).querySelector(id)!.textContent).join(' ');
  expect(text).not.toMatch(/£29|free trial|14.day|Kanosena|Postiz/i);
});
