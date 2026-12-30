// @vitest-environment jsdom
// OURS (2026-12-28): Make your own UK dates calendar: what's in it, the choices,
// the files, the calendars people subscribe to and the list for other websites.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { awarenessDays, waiting } from '../awareness.mjs';
import { calendarSources, months } from '../basics.mjs';
import { site } from '../site';
import { EMBED_PATH, KINDS, NATIONS, days, feeds, guide, nationsOf, onceEach } from './make-a-dates-calendar.mjs';

const root = site('open', 'all');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const unfold = (ics: string) => ics.replace(/\r\n /g, '');
const uids = (ics: string) => unfold(ics).match(/^UID:.+$/gm) ?? [];
const day = (name: string) => days.find((found) => found.name === name)!;
const html = read(guide.path + 'index.html');
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// The page as a visitor sees it on that day, with what it saves and prints.
function open(today = '2026-12-28T12:00:00Z') {
  vi.useFakeTimers({ now: new Date(today) });
  document.documentElement.innerHTML = html.replace(/^[^]*?<html[^>]*>|<\/html>/g, '').replace(/<iframe id="preview"/, '<iframe id="preview" data-kept');
  const saved: { name: string; text: string }[] = [];
  let text = '';
  vi.stubGlobal('Blob', class { constructor([content]: string[]) { text = content; } });
  URL.createObjectURL = () => 'blob:saved';
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, text }); });
  window.print = vi.fn();
  new Function(read('make-a-dates-calendar.js'))();
  const change = (element: HTMLElement) => element.dispatchEvent(new Event('change', { bubbles: true }));
  return {
    saved,
    shown: () => Array.from(document.querySelectorAll('#list li:not([hidden]) b'), (name) => name.textContent),
    kinds: (...wanted: string[]) => document.querySelectorAll<HTMLInputElement>('input[name=kind]').forEach((box) => { box.checked = wanted.includes(box.value); change(box); }),
    nation: (value: string) => { get<HTMLSelectElement>('nation').value = value; change(get('nation')); },
    untick: (name: string) => {
      const box = [...document.querySelectorAll('#list li')].find((row) => row.querySelector('b')!.textContent === name)!.querySelector('input')!;
      box.checked = false;
      change(box);
    },
    press: (make: string) => document.querySelector<HTMLButtonElement>(`[data-make=${make}]`)!.click(),
  };
}

it('has every day from both lists once, with a kind, a nation and where its date comes from', () => {
  const names = new Set([...awarenessDays, ...months.flatMap(({ dates }) => dates)].map(({ name }) => name));
  expect(new Set(days.map(({ name }) => name.replace(' (provisional)', '')))).toEqual(names);
  // A new date: add its name to a kind in KINDS, and to FROM if it has no link of its own.
  expect(days.filter(({ kinds }) => !kinds.length).map(({ name }) => name), 'dates with no kind').toEqual([]);
  expect(days.filter(({ from }) => !from).map(({ name }) => name), 'dates with no source').toEqual([]);
  expect(days.filter(({ nations }) => !nations.length)).toEqual([]);
  for (const [, label, listed] of KINDS) expect(new Set(listed).size, label).toBe(listed.length);
  for (const { name, url } of awarenessDays) expect(day(name).url, name).toBe(url);
  expect(day('Good Friday').url).toBe('https://www.gov.uk/bank-holidays');
  expect(day('Remembrance Sunday')).toMatchObject({ quiet: true, from: 'Second Sunday in November' });
});

it('keeps a day in both lists once a year, with its organiser’s page', () => {
  const [organiser, repeat, later] = [{ iso: '2027-03-04', url: 'https://worldbookday.com/' }, { iso: '2027-03-04' }, { iso: '2028-03-02' }].map((found) => ({ ...found, name: 'World Book Day' }));
  expect(onceEach([organiser], [repeat, later])).toEqual([organiser, later]);
});

it('links each festival to a calendar that gives the same date', () => {
  // As printed in each one when we opened it on 28/12/2026.
  const printed = {
    'gov.wales': { 'Lunar New Year': '2027-02-06', 'Ramadan begins': '2027-02-08', 'Eid al-Fitr': '2027-03-09', Holi: '2027-03-22', Vaisakhi: '2027-04-14', 'Eid al-Adha': '2027-05-16' },
    'newham.gov.uk': { Diwali: '2027-10-29' },
    'telford.gov.uk': { 'Passover begins (evening)': '2027-04-21', 'Rosh Hashanah begins (evening)': '2027-10-01', 'Yom Kippur': '2027-10-10', 'Christmas Eve, and Hanukkah begins (evening)': '2027-12-24' },
  };
  for (const [host, dates] of Object.entries(printed)) {
    for (const [name, iso] of Object.entries(dates)) {
      expect(day(name).iso, name).toBe(iso);
      expect(new URL(day(name).url!).hostname, name).toBe('www.' + host);
    }
  }
  expect(day('Yom Kippur').end).toBe('2027-10-11');
  // GOV.UK's page about the clocks doesn't give Easter, and its bank holidays do.
  expect(day('Easter Sunday, and the clocks go forward').url).toBe('https://www.gov.uk/bank-holidays');
  expect(Date.parse(day('Easter Sunday, and the clocks go forward').iso) - Date.parse(day('Good Friday').iso)).toBe(2 * 86400000);
});

it('reads the nations from the words the lists use', () => {
  const [england, scotland, wales, ni] = NATIONS.map(([key]) => key);
  expect(nationsOf({})).toEqual([england, scotland, wales, ni]);
  expect(nationsOf({ where: 'Bank holiday' })).toEqual([england, scotland, wales, ni]);
  expect(nationsOf({ where: 'Bank holiday in Northern Ireland' })).toEqual([ni]);
  expect(nationsOf({ where: 'Bank holiday except in Scotland' })).toEqual([england, wales, ni]);
  expect(nationsOf({ where: 'England, Wales and Northern Ireland' })).toEqual([england, wales, ni]);
});

it('works out the days that have a rule, and the festivals, from their calendars', () => {
  const on = (name: string) => day(name).iso;
  const shift = (iso: string, count: number) => new Date(Date.parse(iso) + count * 86400000).toISOString().slice(0, 10);
  const nth = (month: number, weekday: number, count: number) => {
    const first = new Date(Date.UTC(2027, month - 1, 1));
    return shift(first.toISOString().slice(0, 10), ((weekday - first.getUTCDay() + 7) % 7) + (count - 1) * 7);
  };
  const easter = on('Easter Sunday, and the clocks go forward');
  expect(on('Pancake Day')).toBe(shift(easter, -47));
  expect(on('Mothering Sunday')).toBe(shift(easter, -21));
  expect(on('Father’s Day')).toBe(nth(6, 0, 3));
  expect(on('Remembrance Sunday')).toBe(nth(11, 0, 2));
  expect(on('Black Friday')).toBe(shift(nth(11, 4, 4), 1));
  expect(on('Cyber Monday')).toBe(shift(on('Black Friday'), 3));
  const said = (iso: string, calendar: string) => new Intl.DateTimeFormat(`en-GB-u-ca-${calendar}`, { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(iso));
  // Jewish days begin the evening before.
  expect(said(shift(on('Passover begins (evening)'), 1), 'hebrew')).toBe('15 Nisan');
  expect(said(shift(on('Rosh Hashanah begins (evening)'), 1), 'hebrew')).toBe('1 Tishri');
  expect(said(shift(on('Christmas Eve, and Hanukkah begins (evening)'), 1), 'hebrew')).toBe('25 Kislev');
  expect([on('Ramadan begins'), on('Eid al-Fitr'), on('Eid al-Adha')].map((iso) => said(iso, 'islamic-umalqura').replace(/ AH$/, ''))).toEqual(['1 Ramadan', '1 Shawwal', expect.stringMatching(/^10 Dhu/)]);
});

it('publishes calendars that keep their addresses and each day’s id', () => {
  // Phones already hold these. Add to the list, but never change or remove one.
  expect(feeds.map(({ file }) => file)).toEqual([
    'uk-dates.ics', 'england-dates.ics', 'scotland-dates.ics', 'wales-dates.ics', 'northern-ireland-dates.ics',
    'bank-holidays.ics', 'bank-holidays-england.ics', 'bank-holidays-scotland.ics', 'bank-holidays-wales.ics', 'bank-holidays-northern-ireland.ics',
    'health-and-wellbeing.ics', 'equality-and-history.ics', 'environment.ics', 'food-and-drink.ics', 'children-and-learning.ics',
    'charity-and-community.ics', 'business-and-tax.ics', 'faith-and-culture.ics', 'seasonal-and-sport.ics',
  ]);
  for (const { file, list } of feeds) {
    const ics = read(guide.path + file);
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line), line).toBeLessThanOrEqual(75);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'), file).toBe(true);
    expect(ics).toContain('REFRESH-INTERVAL;VALUE=DURATION:P1D\r\n');
    expect(uids(ics), file).toHaveLength(list.length);
    expect(new Set(uids(ics)).size, file).toBe(list.length);
    expect(list.length, file).toBeGreaterThan(7);
  }
  const everything = unfold(read(guide.path + 'uk-dates.ics'));
  expect(everything).toContain('X-WR-CALNAME:UK dates\r\n');
  // No day or month in an id, so a festival that moves is still the same event.
  for (const id of ['2027-ramadan-begins', '2027-mental-health-awareness-week', '2027-summer-bank-holiday-bank-holiday-in-scotland', '2027-wimbledon']) {
    expect(everything).toContain(`UID:uk-dates-${id}@kanosena.com\r\n`);
  }
  expect(everything).toContain('SUMMARY:Ramadan begins (expected)\r\nDESCRIPTION:Expected date. It depends on the sighting of the moon');
  expect(everything).toContain('SUMMARY:Sun Awareness Week (starts)');
  expect(everything).toContain('SUMMARY:Wimbledon (provisional)');
  expect(everything).toContain('DESCRIPTION:Not a day for sales posts. Date from https://hmd.org.uk/what-is-holocaust-memorial-day/');
  expect(unfold(read(guide.path + 'bank-holidays-scotland.ics')).match(/^DTSTART.+$/gm)!.map((line) => line.slice(-4))).toEqual(['0101', '0104', '0326', '0503', '0531', '0802', '1130', '1227', '1228']);
});

it('shows and saves the days that match the nation and kinds, less the ones unticked', () => {
  const page = open();
  expect(get('choices').hidden).toBe(false);
  expect(page.shown()).toHaveLength(days.length);
  expect(get('picked').textContent).toBe(`${days.length} dates picked.`);
  expect(get('past').hidden).toBe(true);

  page.nation('scotland');
  page.kinds('bank-holidays');
  expect(page.shown()).toHaveLength(9);
  page.untick('Good Friday');
  expect(get('picked').textContent).toBe('8 dates picked for Scotland, with 1 unticked.');
  page.press('ics');
  page.press('csv');
  expect(page.saved.map(({ name }) => name)).toEqual(['uk-dates-2027-scotland.ics', 'uk-dates-2027-scotland.csv']);
  const [ics, csv] = page.saved.map(({ text }) => text);
  expect(unfold(ics)).toContain('X-WR-CALNAME:UK dates 2027 (Scotland)\r\nBEGIN:VEVENT');
  expect(ics.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n')).toBe(true);
  expect(ics).not.toMatch(/Good Friday|[^\r]\n/);
  // The same events a subscriber gets, so someone who does both sees one of each.
  for (const uid of uids(ics)) expect(uids(read(guide.path + 'uk-dates.ics'))).toContain(uid);
  expect(csv.split('\r\n')[0]).toBe('\ufeff"Date","Ends","What","Bank holiday or nation","Post idea","Where the date comes from"');
  expect(csv.trimEnd().split('\r\n')).toHaveLength(9);
  expect(csv).toContain('"02/08/2027","","Summer bank holiday","Bank holiday in Scotland"');
  expect(ics + csv).not.toContain('undefined');
  // Only in the parts of the file that calendar apps don't show.
  expect(unfold(ics).replace(/^(UID|PRODID):.+$/gm, '') + csv).not.toMatch(/kanosena/i);

  page.kinds();
  expect(get('picked').textContent).toBe('Tick at least one kind of day.');
  expect(get('empty').hidden).toBe(false);
  expect(document.querySelectorAll('[data-make]:not(:disabled)')).toHaveLength(0);
  get('all').click();
  expect(page.shown()).toHaveLength(feeds.find(({ file }) => file === 'scotland-dates.ics')!.list.length);
  expect(page.shown()).not.toContain('St George’s Day');
});

it('starts from today, with the days that have passed a tick away', () => {
  const page = open('2027-05-12T12:00:00Z');
  expect(page.shown()).toContain('Mental Health Awareness Week'); // it runs to the 16th
  expect(page.shown()).not.toContain('Deaf Awareness Week');
  expect(get('past').textContent).toMatch(/^\s*Show the \d+ dates that have passed$/);
  const box = get<HTMLInputElement>('show-past');
  box.checked = true;
  box.dispatchEvent(new Event('change'));
  expect(page.shown()).toHaveLength(days.length);
  // Just after midnight in summer it's already the next day here.
  expect(open('2027-07-31T23:30:00Z').shown()).not.toContain('Plastic Free July');
});

it('says so when the year has run out', () => {
  const page = open('2028-01-02T12:00:00Z');
  expect(page.shown()).toEqual([]);
  expect(get('picked').textContent).toBe('No dates left for that choice. Try another kind of day.');
});

it('puts the year on one sheet, and leaves our name off what people print', () => {
  const page = open();
  page.kinds('health-and-wellbeing', 'bank-holidays');
  page.press('year');
  expect(window.print).toHaveBeenCalledOnce();
  expect(document.body.classList.contains('one-page')).toBe(true);
  const lines = Array.from(get('year-page').querySelectorAll('p'), (line) => line.textContent);
  expect(lines).toHaveLength(page.shown().length);
  expect(lines).toEqual(expect.arrayContaining(['10 to 16 Mental Health Awareness Week', 'All month Movember', 'From 10 Sun Awareness Week', 'Mon 3 Early May bank holiday', 'Mon 2 Summer bank holiday (Bank holiday in Scotland)']));
  expect(get('paper-kinds').textContent).toBe('Bank holidays, Health and wellbeing');
  expect(get('dates').textContent).not.toContain('Kanosena');
  window.dispatchEvent(new Event('afterprint'));
  expect(document.body.classList.contains('one-page')).toBe(false);
});

it('gives the address of the calendar picked, for the app and to copy', () => {
  open();
  const which = get<HTMLSelectElement>('which');
  expect([...which.options].map(({ value }) => value)).toEqual(feeds.map(({ file }) => file));
  which.value = 'faith-and-culture.ics';
  which.dispatchEvent(new Event('change'));
  const address = 'kanosena.com' + guide.path + 'faith-and-culture.ics';
  expect(get<HTMLInputElement>('address').value).toBe('https://' + address);
  expect(get<HTMLAnchorElement>('open').href).toBe('webcal://' + address);
});

it('writes embed code with the choices after the #, a plain credit and nothing else', () => {
  const page = open();
  const code = () => get<HTMLTextAreaElement>('snippet').value;
  const plain = `<iframe src="https://kanosena.com${EMBED_PATH}" title="Upcoming UK dates" width="100%" height="530" style="border:0" loading="lazy"></iframe>\n<p>Dates from <a href="https://kanosena.com${guide.path}" rel="nofollow">Kanosena</a></p>`;
  expect(code()).toBe(plain);
  page.nation('wales');
  page.kinds('environment', 'food-and-drink');
  get<HTMLSelectElement>('show').value = '3';
  get('show').dispatchEvent(new Event('change'));
  expect(code()).toBe(plain.replace('embed"', 'embed#nation=wales&amp;kinds=environment,food-and-drink&amp;show=3"').replace('530', '354'));
  // What was picked would reach our server in a query, so there mustn't be one.
  expect(get('preview').getAttribute('src')).toBe(`${EMBED_PATH}#nation=wales&kinds=environment,food-and-drink&show=3`);
  page.nation('');
  get('all').click();
  expect(code()).toBe(plain.replace('embed"', 'embed#show=3"').replace('530', '354'));
});

it('shows other websites the next few days, whatever the address says', () => {
  const embed = read(EMBED_PATH + '.html');
  const show = (hash: string, today = '2027-05-12T12:00:00Z') => {
    vi.useFakeTimers({ now: new Date(today) });
    document.documentElement.innerHTML = embed.replace(/^[^]*?<html[^>]*>|<\/html>/g, '');
    new Function('location', read(guide.path + 'embed.js'))({ hash });
    document.dispatchEvent(new Event('DOMContentLoaded'));
    return Array.from(document.querySelectorAll('li:not([hidden]) :is(a,b)'), (name) => name.textContent);
  };
  expect(show('')).toHaveLength(5);
  expect(show('#kinds=bank-holidays&nation=scotland&show=3')).toEqual(['Spring bank holiday', 'Summer bank holiday', 'St Andrew’s Day']);
  expect(show('#kinds=made-up,%3Cb%3E&nation=france&show=lots')).toEqual(show(''));
  expect(show('#show=-4')).toHaveLength(1);
  expect(show('#show=900')).toHaveLength(20);
  expect(document.querySelector('p')!.hidden).toBe(true);
  expect(show('', '2028-01-02T12:00:00Z')).toEqual([]);
  expect(document.querySelector('p')!.hidden).toBe(false);
  expect(document.querySelector('p')!.textContent).toBe('No more dates to show at the moment.');
});

it('lets other sites frame the embed page only, and keeps it plain and out of search', () => {
  const blocks = read('_headers').split(/\n(?=\/)/).slice(1).map((block) => block.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#')));
  const all = read('_headers').match(/^\/\*\n((?: {2}.+\n)+)/m)![1];
  expect(all).toContain('X-Frame-Options: DENY');
  expect(all).toContain("frame-ancestors 'none'");
  const loose = blocks.filter((lines) => lines.some((line) => /^! |frame-ancestors \*/.test(line)));
  expect(loose).toEqual([[
    EMBED_PATH, '! X-Frame-Options', '! Content-Security-Policy',
    "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors *",
    'X-Robots-Tag: noindex',
  ]]);
  const embed = read(EMBED_PATH + '.html');
  expect(embed).toContain('<meta name="robots" content="noindex">');
  expect(embed).not.toMatch(/href="(\/|https:\/\/([\w-]+\.)*kanosena)|<img|<link/);
  expect(read(guide.path + 'embed.js')).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|document\.cookie|innerHTML/);
  expect(read('sitemap.xml')).not.toContain(EMBED_PATH);
});

it('still helps without its script, and says how to put a date right', () => {
  const page = new DOMParser().parseFromString(html, 'text/html');
  expect(page.querySelectorAll('#list li')).toHaveLength(days.length);
  for (const id of ['choices', 'feed', 'embed-choices', 'embed-copy']) expect(page.getElementById(id)!.hidden, id).toBe(true);
  expect(page.querySelectorAll('#list input:not([hidden])')).toHaveLength(0);
  expect(page.querySelectorAll('.all-feeds a')).toHaveLength(feeds.length);
  expect(page.querySelector('noscript')!.innerHTML).toContain('uk-dates.ics');
  const checked = page.querySelector('#checked')!;
  expect(checked.querySelector('a[href^="mailto:support@kanosena.com"]')).toBeTruthy();
  for (const [name, , , url] of waiting) expect(checked.querySelector(`a[href="${url}"]`)?.textContent).toBe(name);
  for (const [, url] of calendarSources.slice(0, 3)) expect(checked.querySelector(`a[href="${url}"]`)).toBeTruthy();
});

it('promises only what we do about next year, printing and visitors’ privacy', () => {
  const text = new DOMParser().parseFromString(html, 'text/html').querySelector('main')!.textContent!;
  expect(text).toContain('We plan to add next year’s dates');
  expect(text).not.toMatch(/past dates stay in|We add next year’s|new dates arrive/);
  expect(text).toContain('turn off headers and footers');
  expect(text).toContain('What you pick here stays in your browser');
  expect(text).toContain('We don’t set any cookies.');
  expect(text).toContain('our hosting company, Cloudflare, receives their IP address');
});
