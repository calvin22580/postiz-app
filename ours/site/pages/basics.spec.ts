// @vitest-environment jsdom
// OURS (2026-12-21): the free guides and the downloads they offer.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { CALENDAR_FILE, CALENDAR_PATH, SCHEDULE_PATH, TIMES_PATH, basics, months } from './basics.mjs';
import { site } from './site';
import { TRIAL_DAYS } from '../../autumn/catalogue';

// Once sign-up opens. access.spec.ts checks the site before that.
const root = site('open', 'one');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');
const days = months.flatMap((month) => month.dates);

it('publishes each guide with its own search details and links it from the site', () => {
  const sitemap = read('sitemap.xml');
  const graph = (page: Document) => JSON.parse(page.querySelector('script[type="application/ld+json"]')!.textContent!)['@graph'];
  const listed = graph(html('/social-media-for/'))[0].hasPart.map((node: { '@id': string }) => node['@id']);
  for (const { path, name } of basics) {
    const page = html(path);
    const url = 'https://kanosena.com' + path;
    expect(page.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(url);
    expect(page.querySelectorAll('h1'), path).toHaveLength(1);
    expect(page.title.length, path).toBeLessThanOrEqual(60);
    const description = page.querySelector('meta[name=description]')!.getAttribute('content')!;
    expect(description.length, path).toBeGreaterThan(70);
    expect(description.length, path).toBeLessThanOrEqual(160);
    expect(sitemap).toContain(`<loc>${url}</loc><lastmod>${graph(page)[0].dateModified}</lastmod>`);
    expect(listed).toContain(url + '#webpage');
    expect(html('/social-media-for/').querySelector(`main a[href="${path}"] h3`)?.textContent).toBe(name);
    expect(html('/').querySelector(`main a[href="${path}"]`), path).toBeTruthy();
    for (const link of page.querySelectorAll<HTMLAnchorElement>('main a[href^="#"]')) {
      expect(page.getElementById(link.getAttribute('href')!.slice(1)), link.outerHTML).toBeTruthy();
    }
    for (const link of page.querySelectorAll('main a[href^="/"]')) {
      const file = link.getAttribute('href')!.split(/[?#]/)[0];
      expect(() => read(file.endsWith('/') ? file + 'index.html' : file), file).not.toThrow();
    }
  }
  expect(html('/social-media-for/estate-agents/').querySelector(`#year a[href="${CALENDAR_PATH}"]`)).toBeTruthy();
  expect(html('/channels/facebook/').querySelector(`main a[href="${SCHEDULE_PATH}"]`)).toBeTruthy();
  expect(html('/channels/discord/').querySelector(`main a[href="${SCHEDULE_PATH}"]`)).toBeNull();
});

it('adds no guide links to the frozen app page or the legal pages', () => {
  for (const path of ['/app/', '/privacy/', '/terms/', '/data-deletion/']) {
    expect(read(path + 'index.html'), path).not.toContain('/guides/');
  }
});

it('lists the dates in order and works out the moving ones from their rules', () => {
  const weekday = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDay();
  const on = (name: string) => days.find((day) => day.name.startsWith(name))!.iso;
  const after = (iso: string, count: number) =>
    new Date(Date.parse(iso + 'T00:00:00Z') + count * 86400000).toISOString().slice(0, 10);
  for (const month of months) {
    const isos = month.dates.map((day) => day.iso);
    expect(isos, month.name).toEqual([...isos].sort());
    for (const iso of isos) {
      expect(new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(iso))).toBe(month.name);
    }
  }
  const easter = on('Easter Sunday');
  expect(easter).toBe('2027-03-28');
  expect(on('Pancake Day')).toBe(after(easter, -47));
  expect(on('Mothering Sunday')).toBe(after(easter, -21));
  expect(on('Good Friday')).toBe(after(easter, -2));
  expect(on('Easter Monday')).toBe(after(easter, 1));
  // First Monday, last Mondays, third Sunday, first Saturday.
  expect(['2027-05-03', '2027-05-31', '2027-08-02', '2027-08-30'].map(weekday)).toEqual([1, 1, 1, 1]);
  expect([on('Father’s Day'), on('Remembrance Sunday'), on('Small Business Saturday')]).toEqual(['2027-06-20', '2027-11-14', '2027-12-04']);
  expect([weekday(on('Father’s Day')), weekday(on('Remembrance Sunday')), weekday(on('Small Business Saturday'))]).toEqual([0, 0, 6]);
});

it('marks the bank holidays GOV.UK lists for each nation', () => {
  const holidays = (nation: string) =>
    days
      .filter(({ where = '' }) => where === 'Bank holiday' || where === `Bank holiday in ${nation}` || (where === 'Bank holiday except in Scotland' && nation !== 'Scotland'))
      .map((day) => day.iso.slice(5));
  const england = ['01-01', '03-26', '03-29', '05-03', '05-31', '08-30', '12-27', '12-28'];
  expect(holidays('England')).toEqual(england);
  expect(holidays('Scotland')).toEqual(['01-01', '01-04', '03-26', '05-03', '05-31', '08-02', '11-30', '12-27', '12-28']);
  expect(holidays('Northern Ireland')).toEqual([...england, '03-17', '07-12'].sort());
  const spoken = england.map((day) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`2027-${day}`)));
  const answer = html(CALENDAR_PATH).querySelector('#questions')!.textContent;
  expect(answer).toContain(`they are ${spoken.slice(0, -1).join(', ')} and ${spoken.at(-1)}.`);
});

it('sends the bare guides address to the hub', () => {
  expect(read('_redirects')).toMatch(/^\/guides \/social-media-for\/ 302$/m);
  expect(read('_redirects')).toMatch(/^\/guides\/ \/social-media-for\/ 302$/m);
});

it('gives the same dates in the page, the calendar file and the spreadsheet', () => {
  const page = html(CALENDAR_PATH);
  expect(Array.from(page.querySelectorAll('#dates dd b'), (el) => el.textContent)).toEqual(days.map((day) => day.name));
  expect(page.querySelectorAll('.hero a[download]')).toHaveLength(2);
  expect(page.querySelector('form')).toBeNull();
  // Its own script only marks the month being read in the menu; the other asks about cookies.
  expect(Array.from(page.querySelectorAll('script:not([type="application/ld+json"])'), (s) => s.getAttribute('src'))).toEqual(['/marketing.js', '/visitors/visitors.js']);

  const ics = read(CALENDAR_PATH + CALENDAR_FILE + '.ics');
  expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  const lines = ics.split('\r\n');
  for (const line of lines) expect(Buffer.byteLength(line), line).toBeLessThanOrEqual(75);
  const unfolded = ics.replace(/\r\n /g, '');
  expect(unfolded.match(/^DTSTART;VALUE=DATE:\d{8}$/gm)).toHaveLength(days.length);
  expect(unfolded).toContain('DTSTART;VALUE=DATE:20270702\r\nDTEND;VALUE=DATE:20270705');
  expect(unfolded).toContain('SUMMARY:Ramadan begins (expected)');
  const uids = unfolded.match(/^UID:.+$/gm)!;
  expect(new Set(uids).size).toBe(days.length);

  const csv = read(CALENDAR_PATH + CALENDAR_FILE + '.csv');
  expect(csv.startsWith('\ufeff"Date"')).toBe(true);
  expect(csv.trimEnd().split('\r\n')).toHaveLength(days.length + 1);
  expect(csv).toContain('"26/03/2027","","Good Friday","Bank holiday"');
});

it('names the studies it quotes and says who can use Kanosena', () => {
  const times = html(TIMES_PATH);
  for (const host of ['sproutsocial.com', 'buffer.com', 'blog.hootsuite.com']) {
    expect(times.querySelector(`#facebook a[href^="https://${host}/"]`), host).toBeTruthy();
  }
  const day = (name: string) => [...times.querySelectorAll('#days tbody tr')].find((row) => row.querySelector('th')!.textContent === name)!.textContent;
  expect(day('Monday')).toContain('6pm to 9pm All three studies agree');
  expect(day('Thursday')).toContain('5pm to 10pm The UK study. No two agree');
  expect(day('Sunday')).toContain('5pm to 7pm The UK study. The two worldwide ones share 8am');
  const pitch = html(SCHEDULE_PATH).querySelector('#kanosena')!.textContent;
  expect(pitch).toMatch(new RegExp(`${TRIAL_DAYS}-day free trial, then £29 a month, charged automatically unless you cancel on the Plan and usage page.*You need a card`));
  expect(pitch).toContain('which accounts you can connect');
});
