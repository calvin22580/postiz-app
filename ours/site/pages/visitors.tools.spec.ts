// @vitest-environment jsdom
// OURS (2026-12-31): some pages say that what people choose or write there isn't
// sent to us. After a yes, PostHog may count the visit but nothing pressed inside
// those tools (ours/docs/visitors.md). The real posthog-js, with our settings.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CaptureResult } from 'posthog-js';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { saveChoice } from '@gitroom/helpers/ours/cookie.choice';
import { posthogOptions } from '@gitroom/frontend/ours/analytics/posthog';
import { site } from './site';

// Where the promise is about one part of the page.
const PART: Record<string, string> = { 'index.html': '#calendar-to-try', 'start/chatgpt/index.html': '#try' };
const TOOLS = [
  'guides/facebook-and-instagram-qr-codes/index.html', 'guides/giveaway-rules/index.html', 'guides/holiday-opening-hours/index.html',
  'guides/instagram-safe-zones/index.html', 'guides/make-a-dates-calendar/index.html', 'guides/social-media-tool-price-calculator/index.html',
  'index.html', 'sample-week/index.html', 'start/chatgpt/index.html',
];
const PROMISE = /\b(sent to us|(is|are) sent|leaves this page|stays? (here|in your browser|on (your device|this page)))\b/i;
const CONTROLS = 'button, input, select, textarea';

const live = site();
const read = (page: string) => readFileSync(join(live, page), 'utf8');
const show = (page: string) => {
  const { body } = new DOMParser().parseFromString(read(page), 'text/html');
  document.body.innerHTML = body.innerHTML;
  // jsdom can't follow a link or open a file picker
  document.body.onclick = (event) => event.preventDefault();
};
const controls = (page: string) => Array.from(document.querySelectorAll<HTMLElement>(`${PART[page] ?? 'main'} :is(${CONTROLS})`));

const sent: CaptureResult[] = [];
const presses = () => sent.filter(({ event }) => event !== '$pageview');

beforeAll(async () => {
  const values = new Map<string, string>();
  const storage = {
    get length() { return values.size; },
    key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('sessionStorage', storage);
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"status":1}')));
  saveChoice({ analytics: 'yes' });
  const { default: posthog } = await import('posthog-js');
  const options = posthogOptions(window.location.origin);
  posthog.init('phc_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6', {
    ...options,
    before_send: (event) => {
      const cleaned = (options.before_send as (event: CaptureResult | null) => CaptureResult | null)(event);
      if (cleaned) sent.push(cleaned);
      return cleaned;
    },
  });
});
beforeEach(() => void sent.splice(0));

it('knows every page that says so', () => {
  const pages = readdirSync(live, { recursive: true, encoding: 'utf8' }).filter((page) => page.endsWith('index.html'));
  const promising = pages.filter((page) => {
    const source = read(page);
    const scripts = Array.from(source.matchAll(/<script defer src="\/([^"]+)"/g), ([, file]) => readFileSync(join(live, file), 'utf8'));
    const main = new DOMParser().parseFromString(source, 'text/html').querySelector('main')!;
    return source.includes('/visitors/visitors.js') && main.querySelector(CONTROLS) && PROMISE.test([main.textContent, ...scripts].join('\n'));
  });
  expect(promising.sort()).toEqual(TOOLS);
});

it.each(TOOLS)('records nothing pressed in the tool on %s', (page) => {
  show(page);
  expect(controls(page).length).toBeGreaterThan(0);
  for (const control of controls(page)) {
    control.click();
    control.closest('label')?.click();
  }
  expect(presses()).toEqual([]);
  // it is listening: a press outside the tool is recorded
  document.querySelector<HTMLElement>('header a')!.click();
  expect(presses().map(({ event }) => event)).toEqual(['$autocapture']);
});

it('records nothing kept, skipped, shortened or edited in the sample week', async () => {
  show('sample-week/index.html');
  vi.resetModules();
  // @ts-expect-error a plain script with no exports
  await import('../public/sample-week/week.js');
  const press = (id: string) => document.getElementById(id)!.click();
  press('keep');
  press('skip');
  press('shorten');
  press('edit');
  (document.getElementById('editor') as HTMLTextAreaElement).value = 'My own words';
  press('save');
  document.querySelector<HTMLElement>('#days button')!.click();
  expect(document.getElementById('score')!.textContent).toMatch(/^[1-5] of 5 reviewed/);
  expect(document.body.textContent).toContain('My own words');
  expect(presses()).toEqual([]);
});
