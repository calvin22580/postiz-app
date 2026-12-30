// @vitest-environment jsdom
// OURS (2026-12-28): the holiday opening hours maker: its dates, what each choice
// makes, and that the words stay on the sheet and inside a story's safe zone.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { site } from '../site';
import { figures, guide } from './holiday-opening-hours.mjs';

const root = site('open', 'all');
const html = readFileSync(join(root, guide.path, 'index.html'), 'utf8');
const script = readFileSync(join(root, 'holiday-opening-hours.js'), 'utf8');

type Drawn = { text: string; left: number; right: number; y: number; size: number };

// A visitor on a given day, with a canvas that writes down what it's asked to draw.
function open(today: string) {
  vi.setSystemTime(new Date(today + 'T12:00:00'));
  const page = new DOMParser().parseFromString(html, 'text/html');
  const get = <T extends HTMLElement = HTMLInputElement>(id: string) => page.getElementById(id) as T;
  let drawn: Drawn[] = [];
  const size = (font: string) => Number(/([\d.]+)px/.exec(font)![1]);
  const pen = {
    font: '', textAlign: 'left',
    measureText: (text: string) => ({ width: text.length * size(pen.font) * 0.56 }),
    fillRect: vi.fn(() => undefined), strokeRect: vi.fn(),
    fillText(text: string, x: number, y: number) {
      const width = pen.measureText(text).width;
      const left = pen.textAlign === 'right' ? x - width : pen.textAlign === 'center' ? x - width / 2 : x;
      drawn.push({ text: text.replace(/\u00a0/g, ' '), left, right: left + width, y, size: size(pen.font) });
    },
  };
  const canvas = get<HTMLCanvasElement>('picture');
  vi.spyOn(canvas, 'getContext').mockReturnValue(pen as never);
  canvas.toDataURL = () => 'data:image/png;base64,';
  const listeners: Record<string, () => void> = {};
  const print = vi.fn();
  new Function('document', 'window', script)(page, { print, addEventListener: (name: string, run: () => void) => { listeners[name] = run; } });

  const fire = (node: Element, type: string) => node.dispatchEvent(new Event(type));
  const during = (act: () => void) => { drawn = []; act(); };
  const tools = {
    page, get, print, listeners, canvas, pen,
    drawn: () => drawn,
    texts: () => drawn.map(({ text }) => text),
    type: (id: string, value: string) => during(() => { get(id).value = value; fire(get(id), get(id).matches('[type=text]') ? 'input' : 'change'); }),
    pick: (name: string, value: string) => during(() => { const input = page.querySelector<HTMLInputElement>(`input[name=${name}][value="${value}"]`)!; input.checked = true; fire(input, 'change'); }),
    tick: (selector: string, on: boolean) => during(() => { const input = page.querySelector<HTMLInputElement>(selector)!; input.checked = on; fire(input, 'change'); }),
    click: (id: string) => during(() => get(id).click()),
    days: () => Array.from(page.querySelectorAll('.day legend'), (legend) => legend.firstChild!.textContent),
    row: (day: string) => {
      const row = Array.from(page.querySelectorAll<HTMLElement>('.day')).find((fields) => fields.querySelector('legend')!.textContent!.startsWith(day))!;
      const set = (node: HTMLInputElement | HTMLSelectElement, value: string, type: string) => during(() => { node.value = value; fire(node, type); });
      return {
        row,
        status: (value: string) => set(row.querySelector('select')!, value, 'change'),
        time: (at: number, value: string) => set(row.querySelectorAll('input')[at], value, 'input'),
        button: (label: RegExp) => during(() => Array.from(row.querySelectorAll('button')).find((button) => label.test(button.textContent!))!.click()),
        state: () => row.querySelector('select')!.value,
        hint: () => row.querySelector('.hint')!.textContent,
      };
    },
    words: (id: string) => get<HTMLTextAreaElement>(id + '-words').value,
    said: () => { vi.advanceTimersByTime(1000); return get('result').textContent; },
  };
  return tools;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('gives each nation the bank holidays GOV.UK lists', () => {
  const closed = (id: string, nation: string) => figures().periods.find((period) => period.id === id)!.days[nation]?.map(([iso, name]: [string, string]) => `${iso} ${name}`.trim());
  const ids = (nation: string) => figures().periods.filter(({ days }) => days[nation]).map(({ id }) => id);
  expect(ids('ew')).toEqual(['christmas-2026', 'easter', 'early-may', 'spring', 'summer', 'christmas-2027']);
  expect(ids('sc')).toEqual(['christmas-2026', 'easter', 'early-may', 'spring', 'summer-scotland', 'st-andrews-day', 'christmas-2027']);
  expect(ids('ni')).toEqual(['christmas-2026', 'st-patricks-day', 'easter', 'early-may', 'spring', 'july', 'summer', 'christmas-2027']);
  expect(closed('easter', 'ew')).toEqual(['2027-03-26 Good Friday', '2027-03-27', '2027-03-28 Easter Sunday', '2027-03-29 Easter Monday']);
  expect(closed('christmas-2026', 'ew')!.at(-1)).toBe('2027-01-01 New Year’s Day');
  expect(closed('christmas-2026', 'sc')!.at(-1)).toBe('2027-01-04 Bank holiday');
  expect(closed('christmas-2027', 'ew')!.at(-1)).toBe('2028-01-03 Bank holiday');
  expect(closed('christmas-2027', 'sc')!.at(-1)).toBe('2028-01-04 Bank holiday');
  // 2 January is a holiday of its own in Scotland, whichever day the bank holiday falls on.
  const second = (id: string, nation: string) => figures().periods.find((period) => period.id === id)!.days[nation].find(([iso]: [string]) => iso.endsWith('-01-02'));
  expect(second('christmas-2026', 'sc')).toEqual(['2027-01-02', '2nd January holiday', true]);
  expect(second('christmas-2027', 'sc')).toEqual(['2028-01-02', '2nd January holiday', true]);
  expect(second('christmas-2027', 'ew')).toEqual(['2028-01-02', '', false]);
  // Easter Monday isn't a bank holiday in Scotland, so it starts from the usual week.
  const monday = (nation: string) => figures().periods.find(({ id }) => id === 'easter')!.days[nation].at(-1)[2];
  expect([monday('ew'), monday('sc'), monday('ni')]).toEqual([true, false, true]);
});

it('helps without JavaScript and carries no mark of ours', () => {
  const page = new DOMParser().parseFromString(html, 'text/html');
  expect(page.getElementById('maker')!.hidden).toBe(true);
  expect(page.getElementById('words')!.hidden).toBe(true);
  expect(page.querySelectorAll('.paper dl > div')).toHaveLength(4);
  expect(page.querySelector('#christmas h2')!.textContent).toBe('Christmas opening hours template');
  expect(page.querySelector('#bank-holiday h2')!.textContent).toBe('Bank holiday opening hours template');
  expect(page.querySelector('#christmas .example-post')!.textContent).toContain('Saturday 25 December (Christmas Day): [closed]');
  const table = Array.from(page.querySelectorAll('#dates tbody tr'), (row) => Array.from(row.children, (cell) => cell.textContent));
  expect(table).toHaveLength(12);
  expect(table.find(([name]) => name === 'Summer bank holiday')).toEqual(['Summer bank holiday', 'Mon 30 August', 'Mon 2 August', 'Mon 30 August']);
  expect(table.find(([name]) => name === 'Easter Monday')![2]).toBe('Not a bank holiday');
  expect(table.flat().filter((cell) => cell === 'Not a bank holiday')).toHaveLength(4 + 3 + 2);
  expect(page.querySelector('main')!.textContent!.match(/Kanosena/g)).toHaveLength(1);
  expect(script.replace(/^\s*\/\/.*$/gm, '')).not.toMatch(/kanosena/i);
});

it('starts with the next holiday, without the days that have gone', () => {
  const now = open('2026-12-28');
  expect(now.get<HTMLSelectElement>('holiday').selectedOptions[0].textContent).toBe('Christmas and New Year, 28 December to 1 January 2027');
  expect(now.days()[0]).toBe('Monday 28 December');
  expect(now.said()).toBe('Your door notice is ready. It covers 5 days, 2 of them closed.');
  expect(now.texts()).toEqual(expect.arrayContaining(['Monday 28 December', 'Tue 29 and Wed 30 December', '9am to 5pm', 'Normal hours from Saturday 2 January']));
  now.pick('nation', 'sc');
  expect(now.days().at(-1)).toBe('Monday 4 January');
  expect(now.get('council').hidden).toBe(false);

  expect(open('2027-01-02').get('holiday').value).toBe('easter');
  const ireland = open('2027-01-02');
  ireland.pick('nation', 'ni');
  // The holiday picked stays picked while the nation has it.
  expect(ireland.get('holiday').value).toBe('easter');
  expect(ireland.get<HTMLSelectElement>('holiday').options[0].textContent).toBe('St Patrick’s Day, 17 March 2027');
  ireland.type('holiday', 'st-patricks-day');
  ireland.pick('nation', 'ew');
  expect(ireland.get('holiday').value).toBe('easter');
});

it('still works when every holiday it knows has gone', () => {
  const later = open('2028-02-01');
  expect(later.get('holiday').value).toBe('other');
  expect(later.days()).toHaveLength(7);
  expect(later.texts().join(' ')).toContain('Changed opening hours');
  expect(later.texts()).toContain('Closed');
});

it('takes other dates, and says what is wrong with them', () => {
  const page = open('2027-06-01');
  page.type('holiday', 'other');
  expect(page.get('other').hidden).toBe(false);
  page.type('first', '2027-07-30');
  expect(page.get('other-problem').textContent).toBe('The last day is before the first.');
  expect(page.get<HTMLButtonElement>('print').disabled).toBe(true);
  expect(page.canvas.hidden).toBe(true);
  expect(page.said()).toContain('There are no days to show yet');
  page.type('last', '2027-08-20');
  expect(page.get('other-problem').textContent).toContain('Choose 14 days or fewer');
  page.type('last', '');
  expect(page.get('other-problem').textContent).toBe('Choose your first and last day.');
  page.type('last', '2027-08-06');
  expect(page.get('other-problem').textContent).toBe('');
  expect(page.get<HTMLButtonElement>('print').disabled).toBe(false);
  expect(page.texts()).toContain('Fri 30 Jul to Fri 6 Aug');
  expect(page.words('post')).toBe('Changed opening hours\n\nFriday 30 July to Friday 6 August: closed\n\nNormal hours from Saturday 7 August.');
});

it('writes the post, website line, voicemail and picture description', () => {
  const page = open('2027-02-01');
  page.type('business', 'Harbour Lane Café');
  page.type('message', 'Happy Easter');
  page.type('contact', 'Urgent? Call 01632 960123.');
  page.row('Saturday').button(/Add a break/);
  page.row('Sunday').status('appointment');
  expect(page.words('post')).toBe(`Harbour Lane Café: Easter opening hours

Friday 26 March (Good Friday): closed
Saturday 27 March: 9am to 1pm and 2pm to 5pm
Sunday 28 March (Easter Sunday): by appointment
Monday 29 March (Easter Monday): closed

Normal hours from Tuesday 30 March.

Happy Easter

Urgent? Call 01632 960123.`);
  expect(page.words('website')).toBe('Easter opening hours. Friday 26 March (Good Friday): closed. Saturday 27 March: 9am to 1pm and 2pm to 5pm. Sunday 28 March (Easter Sunday): by appointment. Monday 29 March (Easter Monday): closed. Normal hours from Tuesday 30 March. Urgent? Call 01632 960123.');
  expect(page.words('voicemail')).toContain('Hello, you’ve reached Harbour Lane Café. Our opening hours have changed');
  expect(page.words('voicemail')).toContain(`On Friday 26 March, Good Friday, we’re closed.
On Saturday 27 March we’re open from 9am to 1pm, and from 2pm to 5pm.
On Sunday 28 March, Easter Sunday, we’re open by appointment only.`);
  expect(page.words('alt')).toMatch(/^Opening hours notice for Harbour Lane Café\. Easter opening hours\. .* Happy Easter\. Urgent\? Call 01632 960123\.$/);
  expect(page.canvas.getAttribute('aria-label')).toBe(page.words('alt'));
  page.type('heading', 'Oriau agor y Pasg');
  expect(page.texts().join(' ')).toContain('Oriau agor y Pasg');
  expect(page.texts()).toEqual(expect.arrayContaining(['9am to 1pm', '2pm to 5pm', 'By appointment']));
  page.tick('#normal', false);
  expect(page.words('post')).not.toContain('Normal hours');
  page.type('heading', '');
  expect(page.texts().join(' ')).toContain('Easter opening hours');
});

it('shows times both ways, past midnight and round the clock', () => {
  const page = open('2027-02-01');
  page.type('opens', '12:00');
  page.type('closes', '17:30');
  expect(page.texts()).toContain('midday to 5:30pm');
  const saturday = page.row('Saturday');
  saturday.time(1, '01:00');
  expect(saturday.hint()).toBe('Closes at 1am the next day.');
  expect(page.texts()).toContain('midday to 1am');
  saturday.time(1, '00:00');
  expect(saturday.hint()).toBe('');
  expect(page.texts()).toContain('midday to midnight');
  saturday.time(1, '12:00');
  expect(saturday.hint()).toContain('open 24 hours');
  expect(page.words('voicemail')).toContain('On Saturday 27 March we’re open 24 hours.');
  saturday.time(1, '01:00');
  page.pick('clock', '24');
  expect(page.texts()).toContain('12:00 to 01:00');
  expect(page.words('post')).toContain('12:00 to 01:00');
});

it('names the day whose hours need putting right', () => {
  const page = open('2027-02-01');
  const saturday = page.row('Saturday');
  saturday.time(0, '');
  expect(saturday.hint()).toBe('Add an opening and a closing time.');
  expect(saturday.row.querySelector('input')!.getAttribute('aria-invalid')).toBe('true');
  expect(page.said()).toBe('Check the hours for Saturday 27 March.');
  expect(page.words('post')).toBe('');
  saturday.time(0, '09:00');
  saturday.button(/Add a break/);
  expect(saturday.hint()).toBe('');
  expect(page.texts()).toEqual(expect.arrayContaining(['9am to 1pm', '2pm to 5pm']));
  saturday.time(1, '15:00');
  expect(saturday.hint()).toContain('must be after you close for the break');
  expect(page.get<HTMLButtonElement>('download').disabled).toBe(true);
  saturday.time(1, '02:00');
  expect(saturday.hint()).toBe('Type when the break starts in the first Close at box.');
  saturday.time(1, '13:00');
  saturday.time(2, '');
  expect(saturday.hint()).toContain('Add both times');
  saturday.time(2, '17:00');
  expect(saturday.hint()).toContain('are the same');
  saturday.time(3, '01:00');
  expect(saturday.hint()).toBe('Closes at 1am the next day.');
  expect(page.texts()).toContain('5pm to 1am');
  saturday.button(/Remove the break/);
  expect(page.texts()).toContain('9am to 1am');
});

it('adds a break to places that open late', () => {
  const page = open('2027-02-01');
  const saturday = page.row('Saturday');
  const times = () => Array.from(saturday.row.querySelectorAll('input'), ({ value }) => value);
  const hours = (from: string, to: string) => { saturday.time(0, from); saturday.time(1, to); };
  hours('12:00', '00:00');
  saturday.button(/Add a break/);
  expect(times()).toEqual(['12:00', '13:00', '14:00', '00:00']);
  expect(page.texts()).toEqual(expect.arrayContaining(['midday to 1pm', '2pm to midnight']));
  saturday.button(/Remove the break/);
  // Lunch is no use to these, so the gap is theirs to fill in. The closing time is kept.
  for (const [from, to] of [['18:00', '23:00'], ['17:00', '02:00'], ['08:00', '13:30']]) {
    hours(from, to);
    saturday.button(/Add a break/);
    expect(times()).toEqual([from, '', '', to]);
    expect(saturday.hint()).toBe('Type when the break starts in the first Close at box.');
    saturday.button(/Remove the break/);
    expect(times().slice(0, 2)).toEqual([from, to]);
    expect(saturday.hint()).not.toContain('break');
  }
  hours('18:00', '23:00');
  saturday.button(/Add a break/);
  saturday.time(1, '20:00');
  expect(saturday.hint()).toContain('Add both times');
  saturday.time(2, '20:30');
  expect(saturday.hint()).toBe('');
  expect(page.texts()).toEqual(expect.arrayContaining(['6pm to 8pm', '8:30pm to 11pm']));
});

it('refuses split hours that run into the next opening', () => {
  const page = open('2027-02-01');
  const saturday = page.row('Saturday');
  saturday.time(0, '12:00');
  saturday.button(/Add a break/);
  saturday.time(1, '15:00');
  saturday.time(2, '18:00');
  saturday.time(3, '13:00');
  expect(saturday.hint()).toBe('These hours run into the next day’s opening. Check the last closing time.');
  expect(page.get<HTMLButtonElement>('print').disabled).toBe(true);
  // Closing just as the next day opens is allowed.
  for (const last of ['12:00', '02:00', '23:00']) {
    saturday.time(3, last);
    expect(saturday.hint(), last).not.toContain('run into');
    expect(page.get<HTMLButtonElement>('print').disabled, last).toBe(false);
  }
});

it('says normal hours start on a day the business opens', () => {
  const page = open('2026-12-28');
  expect(page.texts()).toContain('Normal hours from Saturday 2 January');
  page.tick('input[name=usual][value="6"]', false);
  expect(page.texts()).toContain('Normal hours from Monday 4 January');
  expect(page.words('voicemail')).toContain('Our normal hours start again on Monday 4 January.');
  for (const day of [1, 2, 3, 4]) page.tick(`input[name=usual][value="${day}"]`, false);
  expect(page.texts()).toContain('Normal hours from Friday 8 January');
  page.tick('input[name=usual][value="5"]', false);
  expect(page.texts()).toContain('Normal hours from Saturday 2 January');
});

it('keeps holiday names on dates of their own, and starts them all closed', () => {
  const page = open('2027-02-01');
  expect(page.get('guess').textContent).toContain('from your usual week');
  page.type('holiday', 'other');
  page.type('last', '2027-03-29');
  page.type('first', '2027-03-26');
  expect(page.get('guess').textContent).toBe('We’ve started every day as closed. Change any that are wrong.');
  expect(Array.from(page.page.querySelectorAll('.day legend'), (legend) => legend.textContent)).toEqual(['Friday 26 MarchGood Friday', 'Saturday 27 March', 'Sunday 28 MarchEaster Sunday', 'Monday 29 MarchEaster Monday']);
  page.click('after');
  expect(page.days().map((day) => page.row(day!).state())).toEqual(Array(5).fill('closed'));
  page.row('Sunday').status('open');
  expect(page.words('post')).toContain('Sunday 28 March (Easter Sunday): 9am to 5pm');
  expect(page.get('large').textContent).toContain('must close on Easter Sunday');
  page.type('holiday', 'early-may');
  expect(page.get('guess').textContent).toContain('from your usual week');
});

it('won’t make a notice for dates that have gone', () => {
  const page = open('2027-06-10');
  page.type('holiday', 'other');
  page.type('first', '2027-06-01');
  page.type('last', '2027-06-09');
  expect(page.get('other-problem').textContent).toBe('Those dates have gone. Choose today or later.');
  expect(page.days()).toEqual([]);
  expect(page.get<HTMLButtonElement>('print').disabled).toBe(true);
  page.type('last', '2027-06-10');
  expect(page.get('other-problem').textContent).toBe('');
  expect(page.days()).toHaveLength(10);
});

it('reads the form again after Back, but not while a day is being changed', () => {
  const page = open('2026-12-28');
  // What the browser does: the choices come back without telling the page.
  page.get('holiday').value = 'easter';
  page.page.querySelector<HTMLInputElement>('input[name=usual][value="6"]')!.checked = false;
  expect(page.days()[0]).toBe('Monday 28 December');
  page.listeners.pageshow();
  expect(page.get('holiday').value).toBe('easter');
  expect(page.days()[0]).toBe('Friday 26 March');
  expect(page.row('Saturday').state()).toBe('closed');
  expect(page.words('post')).toContain('Easter opening hours');
  const { row } = page.row('Friday');
  vi.spyOn(page.page, 'activeElement', 'get').mockReturnValue(row.querySelector('select'));
  page.listeners.pageshow();
  expect(page.row('Friday').row === row).toBe(true);
});

it('fills days from the usual week, but not over what was typed', () => {
  const page = open('2027-02-01');
  expect(['Friday', 'Saturday', 'Sunday', 'Monday'].map((day) => page.row(day).state())).toEqual(['closed', 'open', 'closed', 'closed']);
  page.row('Saturday').time(0, '11:00');
  page.type('opens', '08:00');
  page.tick('input[name=usual][value="0"]', true);
  expect(page.row('Sunday').state()).toBe('open');
  expect(page.texts()).toEqual(expect.arrayContaining(['11am to 5pm', '8am to 5pm']));
  // Looking at another holiday and coming back keeps it.
  page.type('holiday', 'early-may');
  expect(page.days()).toEqual(['Monday 3 May']);
  page.type('holiday', 'easter');
  expect(page.texts()).toContain('11am to 5pm');
});

it('adds days either side, removes them and puts them back', () => {
  const page = open('2027-05-02');
  expect(page.days()).toEqual(['Monday 3 May']);
  page.click('before');
  expect(page.days()).toEqual(['Sunday 2 May', 'Monday 3 May']);
  // Today is the first day that's any use.
  expect(page.get<HTMLButtonElement>('before').disabled).toBe(true);
  page.click('after');
  expect(page.texts()).toContain('Normal hours from Wednesday 5 May');
  page.row('Tuesday').button(/Remove day/);
  page.row('Monday').button(/Remove day/);
  page.row('Sunday').button(/Remove day/);
  expect(page.days()).toEqual([]);
  expect(page.get<HTMLButtonElement>('download').disabled).toBe(true);
  page.click('restore');
  expect(page.days()).toEqual(['Monday 3 May']);
  expect(page.get('restore').hidden).toBe(true);
  for (let i = 0; i < 20; i++) page.click('after');
  expect(page.days()).toHaveLength(14);
});

it('mentions the rule for large shops only when it applies', () => {
  const page = open('2027-02-01');
  const says = () => (page.get('large').hidden ? '' : page.get('large').textContent);
  expect(says()).toBe('');
  page.row('Sunday').status('open');
  expect(says()).toContain('must close on Easter Sunday');
  page.pick('nation', 'sc');
  expect(says()).toBe('');
  page.type('holiday', 'christmas-2027');
  page.row('Saturday 25').status('open');
  expect(says()).toContain('must close on Christmas Day');
  page.row('Saturday 25').status('closed');
  expect(says()).toBe('');
  // By its date in later years, when the calendar here has no name for it.
  page.type('holiday', 'other');
  page.type('last', '2029-12-26');
  page.type('first', '2029-12-24');
  page.row('Tuesday 25').status('open');
  expect(says()).toContain('must close on Christmas Day');
});

it('gives large shops their Sunday hours for the nation', () => {
  const page = open('2027-05-02');
  const says = () => (page.get('large').hidden ? '' : page.get('large').textContent);
  page.click('before');
  expect(says()).toBe('');
  page.row('Sunday').status('open');
  expect(says()).toBe('Is your shop over 280 square metres? On Sundays, most that size can open only for 6 hours in a row between 10am and 6pm, and not at all on Easter Sunday. See “Two things to check” below.');
  page.pick('nation', 'ni');
  page.type('holiday', 'early-may');
  page.click('before');
  expect(page.row('Sunday').state()).toBe('open');
  expect(says()).toContain('can open only between 1pm and 6pm');
  page.pick('nation', 'sc');
  page.click('before');
  expect(page.row('Sunday').state()).toBe('open');
  expect(says()).toBe('');
  // Easter Sunday and another Sunday in the same notice.
  const easter = open('2027-02-01');
  for (let i = 0; i < 6; i++) easter.click('after');
  easter.tick('input[name=usual][value="0"]', true);
  easter.row('Sunday 28').status('open');
  expect(easter.get('large').textContent).toContain('must close on Easter Sunday. On other Sundays, most that size can open only for 6 hours');
  expect(easter.get('large').textContent).not.toContain('not at all');
  const card = new DOMParser().parseFromString(html, 'text/html').querySelector('#rules')!;
  expect(card.textContent).toContain('On other Sundays, large shops in England and Wales can open for only 6 hours in a row between 10am and 6pm, and must show those hours inside and outside the shop. In Northern Ireland they can open only between 1pm and 6pm.');
  expect(card.querySelector('a[href="https://www.nibusinessinfo.co.uk/content/when-can-shops-open-sundays-northern-ireland"]')).not.toBeNull();
});

it('puts a long run of days on fewer lines, with their names', () => {
  const page = open('2027-11-01');
  expect(page.days()).toHaveLength(11);
  expect(page.texts()).toEqual(expect.arrayContaining(['Sat 25 to Tue 28 December', 'Including Christmas Day and Boxing Day', 'Wed 29 to Fri 31 December', 'Sat 1 to Mon 3 January']));
  expect(page.words('voicemail')).toContain('From Saturday 25 to Tuesday 28 December, including Christmas Day and Boxing Day, we’re closed.');
});

it('reads well when the only name is a bank holiday', () => {
  const page = open('2026-12-28');
  page.pick('nation', 'sc');
  expect(page.texts().join(' ')).toContain('Including New Year’s Day and 2nd January holiday');
  page.row('Saturday 2').status('open');
  expect(page.texts()).toContain('Including the bank holiday');
  expect(page.words('post')).toContain('Sunday 3 and Monday 4 January (including the bank holiday): closed');
  expect(page.words('voicemail')).toContain('On Sunday 3 and Monday 4 January, including the bank holiday, we’re closed.');
});

const LONG = {
  business: 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch Garage Ltd',
  heading: 'Christmas and New Year opening hours at both of our branches',
  message: 'W'.repeat(100),
  contact: 'Boiler broken or a burst pipe? Call our engineers on 01632 960123 or text Sam on 07700 900123 today',
};
it.each([['notice', 2480, 3508, 0, 0], ['post', 1080, 1350, 34, 0], ['story', 1080, 1920, 0, 250]])('keeps every word on the %s, however much there is', (kind, width, height, side, top) => {
  const page = open('2027-11-01');
  page.pick('nation', 'sc');
  page.pick('kind', kind);
  const check = (what: string) => {
    expect([page.canvas.width, page.canvas.height], what).toEqual([width, height]);
    expect(page.drawn().length, what).toBeGreaterThan(3);
    for (const { text, left, right, y, size } of page.drawn()) {
      expect(left, what + text).toBeGreaterThan(side + 1);
      expect(right, what + text).toBeLessThan(width - side - 1);
      expect(y - size, what + text).toBeGreaterThanOrEqual(top - size * 0.35);
      expect(y + size * 0.3, what + text).toBeLessThan(height - (kind === 'story' ? 340 : 0));
      expect(size, what + text).toBeGreaterThan(width * 0.009);
    }
    // No line sits on another.
    const lines = page.drawn();
    for (const a of lines) for (const b of lines) {
      if (a !== b && a.left < b.right && b.left < a.right && a.y <= b.y) expect(b.y - a.y, `${what}${a.text} / ${b.text}`).toBeGreaterThan(b.size * 0.75);
    }
  };
  for (const style of ['plain', 'bold', 'friendly']) {
    page.pick('style', style);
    check(style + ' ');
  }
  for (const [id, value] of Object.entries(LONG)) page.type(id, value);
  page.days().forEach((day, i) => {
    page.row(day!).status('open');
    page.row(day!).button(/Add a break/);
    page.row(day!).time(1, '12:30');
    page.row(day!).time(3, `22:${10 + i}`);
  });
  for (const style of ['plain', 'bold', 'friendly']) {
    page.pick('style', style);
    check(style + ', full ');
  }
  expect(page.said()).toContain('The words are small.');
  for (const holiday of ['st-andrews-day', 'christmas-2027']) page.type('holiday', holiday);
  page.type('holiday', 'st-andrews-day');
  check('one day ');
});

it('prints the notice whichever picture is showing, and names the download', () => {
  const page = open('2027-02-01');
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
  const names: string[] = [];
  page.pick('kind', 'story');
  expect(page.get('download').textContent).toBe('Download the story picture');
  page.click('download');
  page.type('heading', '???');
  page.click('download');
  expect(names).toEqual(['easter-opening-hours-story.png', 'opening-hours-story.png']);
  page.click('print');
  expect(page.print).toHaveBeenCalledOnce();
  expect(page.canvas.width).toBe(2480);
  expect(page.page.documentElement.classList.contains('notice-only')).toBe(true);
  page.listeners.afterprint();
  expect(page.canvas.height).toBe(1920);
  expect(page.page.documentElement.classList.contains('notice-only')).toBe(false);
  clicked.mockRestore();
});
