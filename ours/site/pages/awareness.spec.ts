// @vitest-environment jsdom
// OURS (2026-12-27): the UK awareness days guide and its two files.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { AWARENESS_FILE, awareness, awarenessDays, picks, waiting } from './awareness.mjs';
import { AWARENESS_PATH, CALENDAR_FILE, CALENDAR_PATH, months } from './basics.mjs';
import { site } from './site';

const root = site('open');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');
const weekday = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(iso));

it('puts every day in its own month, in order, with the organiser’s page', () => {
  expect(awareness.map((month) => month.name)).toEqual(months.map((month) => month.name));
  awareness.forEach(({ name, dates }, index) => {
    for (const { iso, end, url } of dates) {
      expect(iso.slice(0, 7), name).toBe(`2027-${String(index + 1).padStart(2, '0')}`);
      if (end) expect([end > iso, end.slice(0, 7)], name).toEqual([true, iso.slice(0, 7)]);
      expect(url).toMatch(/^https:\/\//);
    }
    expect(dates.map(({ iso }) => iso)).toEqual(dates.map(({ iso }) => iso).sort());
  });
  expect(new Set(awarenessDays.map(({ name }) => name)).size).toBe(awarenessDays.length);
});

it('agrees with the organisers’ own weekdays', () => {
  const on = (name: string) => awarenessDays.find((day) => day.name === name)!;
  for (const name of ['Deaf Awareness Week', 'Mental Health Awareness Week', 'Volunteers’ Week', 'Carers Week', 'Learning Disability Week', 'National Curry Week']) {
    expect([weekday(on(name).iso), weekday(on(name).end!)], name).toEqual(['Mon', 'Sun']);
  }
  expect(['Safer Internet Day', 'Time to Talk Day', 'Red Nose Day', 'GivingTuesday', 'Small Business Saturday'].map((name) => weekday(on(name).iso))).toEqual(['Tue', 'Thu', 'Fri', 'Tue', 'Sat']);
  // The same day appears in the calendar guide, so the two mustn't drift apart.
  for (const day of months.flatMap((month) => month.dates)) {
    const same = awarenessDays.find(({ name }) => name === day.name);
    if (same) expect(same.iso, day.name).toBe(day.iso);
  }
});

it('gives the same days in the page, the calendar file and the spreadsheet', () => {
  const page = html(AWARENESS_PATH);
  expect(Array.from(page.querySelectorAll('#dates dd b a'), (link) => link.textContent)).toEqual(awarenessDays.map(({ name }) => name));
  expect(page.querySelector('.lede')!.textContent).toContain(`${awarenessDays.length} days`);
  expect(page.querySelectorAll('.hero a[download]')).toHaveLength(2);
  const ics = read(AWARENESS_PATH + AWARENESS_FILE + '.ics').replace(/\r\n /g, '');
  expect(ics.match(/^DTSTART;VALUE=DATE:\d{8}$/gm)).toHaveLength(awarenessDays.length);
  expect(ics).toContain('DTSTART;VALUE=DATE:20270510\r\nDTEND;VALUE=DATE:20270517\r\nSUMMARY:Mental Health Awareness Week');
  expect(ics).not.toContain('(expected)');
  expect(ics).toContain('SUMMARY:Sun Awareness Week (starts)');
  expect(ics.match(/^DESCRIPTION:No sales posts\./gm)).toHaveLength(7);
  expect(page.querySelector('#dates')!.textContent).not.toContain('No sales posts.');
  // Someone who adds both files keeps both ideas for a day that's in each.
  const uids = [...ics.match(/^UID:.+$/gm)!, ...read(CALENDAR_PATH + CALENDAR_FILE + '.ics').replace(/\r\n /g, '').match(/^UID:.+$/gm)!];
  expect(new Set(uids).size).toBe(uids.length);
  expect(read(AWARENESS_PATH + AWARENESS_FILE + '.csv').trimEnd().split('\r\n')).toHaveLength(awarenessDays.length + 1);
});

it('picks days that are in the list, and keeps selling away from days of remembrance', () => {
  for (const [trade, names] of picks) for (const name of names) expect(awarenessDays.some((day) => day.name === name), `${trade}: ${name}`).toBe(true);
  const page = html(AWARENESS_PATH);
  expect(Array.from(page.querySelectorAll('#dates .where.holiday'), (tag) => tag.closest('dd')!.querySelector('b')!.textContent)).toEqual(['Holocaust Memorial Day', 'Eating Disorders Awareness Week', 'Stephen Lawrence Day', 'World Suicide Prevention Day', 'Yom Kippur', 'Trans Day of Remembrance', 'World AIDS Day']);
  expect(html(CALENDAR_PATH).querySelector(`main a[href="${AWARENESS_PATH}"]`)).toBeTruthy();
});

it('lists the undated days in the order they came last year, and only there', () => {
  const start = ([, last]: string[]) => Date.parse(`${last.split(' to ')[0].replace(/^(\d+)$/, `$1 ${last.split(' ').at(-1)}`)} 2026 UTC`);
  expect(waiting.map(start)).toEqual(waiting.map(start).sort((a, b) => a - b));
  for (const [name] of waiting) expect(awarenessDays.some((day) => day.name === name), name).toBe(false);
  expect(html(AWARENESS_PATH).querySelectorAll('#waiting tbody tr')).toHaveLength(waiting.length);
  expect(html('/social-media-for/pubs/').querySelector(`#year a[href="${AWARENESS_PATH}"]`)).toBeTruthy();
});
