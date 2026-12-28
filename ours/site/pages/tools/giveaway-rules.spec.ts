// @vitest-environment jsdom
// OURS (2026-12-28): Giveaway rules maker. What it writes for every kind of answer.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { site } from '../site';
import { guide } from './giveaway-rules.mjs';

const { CHECKED, SOURCES, START, make, plain } = createRequire(import.meta.url)('../../public/giveaway-rules.js');
const root = site('open', 'all');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = () => new DOMParser().parseFromString(read(guide.path + 'index.html'), 'text/html');

const TODAY = '2026-12-28';
const FULL = {
  name: 'Bluebell Café Ltd', address: '1 High Street, Leeds LS1 1AA', contact: 'hello@example.co.uk', prize: 'A hamper', value: '40',
  opens: '2027-01-04', closes: '2027-01-17', full: 'example.co.uk/draw', privacy: 'example.co.uk/privacy',
};
type Answers = Record<string, string | boolean>;
const write = (more: Answers = {}) => {
  const result = make({ ...FULL, ...more }, TODAY);
  return { ...result, ...(result.stop ? {} : { terms: plain.terms(result), post: plain.post(result), story: plain.story(result), message: plain.message(result), titles: result.checks.map(({ title }: { title: string }) => title) }) };
};
const BROKEN = /undefined|null|NaN|Invalid|\bfalse\b|\btrue\b| {2}|\.\.|: *\.|, *\.|\[\]/;

// The page as a visitor has it, with the script running.
const running = () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 12), toFake: ['Date'] });
  const page = html();
  document.head.replaceChildren(...Array.from(page.head.childNodes));
  document.body.replaceChildren(...Array.from(page.body.childNodes));
  new Function(read('giveaway-rules.js'))();
  const field = (id: string) => document.getElementById(id) as HTMLInputElement;
  return {
    field,
    text: (id: string) => field(id).textContent!,
    set: (id: string, value: string | boolean) => {
      if (typeof value === 'boolean') field(id).checked = value;
      else field(id).value = value;
      field(id).dispatchEvent(new Event('input', { bubbles: true }));
    },
    kind: (value: string) => {
      const radio = document.querySelector(`input[value=${value}]`) as HTMLInputElement;
      radio.checked = true;
      radio.dispatchEvent(new Event('input', { bubbles: true }));
    },
  };
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('writes every part from a full set of answers', () => {
  const { blanks, fixes, checks, terms, post, story, message } = write();
  expect([blanks, fixes, checks]).toEqual([[], [], []]);
  expect(terms).toContain('run by Bluebell Café Ltd, 1 High Street, Leeds LS1 1AA');
  expect(terms).toContain('opens at 9am on Monday 4 January 2027 and closes at 11:59pm on Sunday 17 January 2027, UK time');
  expect(terms).toContain('one prize: a hamper, worth £40.');
  expect(terms).toContain('by Wednesday 20 January 2027, and try more than once. They’ll have 14 days');
  expect(terms).toContain('so that it arrives by Sunday 14 February 2027');
  expect(terms).toContain('delete them by Saturday 17 April 2027');
  expect(terms).toContain('release Instagram');
  // What the Code calls significant has to be in the post itself.
  for (const words of ['Win a hamper, worth £40', 'free to enter', 'Like this post', 'Opens at 9am', 'Closes at 11:59pm on Sunday 17 January 2027', '18 or over, Great Britain only', 'One entry', 'One winner', 'at random', 'Bluebell Café Ltd, 1 High Street', 'Full terms: example.co.uk/draw']) expect(post).toContain(words);
  for (const words of ['Free to enter', '17 January 2027', '18 or over', 'Full terms']) expect(story).toContain(words);
  expect(message).toContain('within 14 days');
  expect(message).toContain('never ask for your card');
  expect([terms, post, story].join()).not.toMatch(/\[|Kanosena/);
});

it('leaves words in brackets for every blank, never a broken sentence', () => {
  const empty = Object.fromEntries(Object.keys(START).filter((id) => typeof START[id] === 'string' && !['kind', 'limit', 'delivery', 'arrives', 'age', 'place', 'platform', 'entries', 'pick', 'tells', 'told', 'reply', 'who', 'keep'].includes(id)).map((id) => [id, ' ']));
  const none = write({ ...empty, place: 'other', platform: 'other', bonus: true, like: false, comment: false });
  expect(none.blanks.map(([id]: string[]) => id).sort()).toEqual(['address', 'app', 'area', 'bonusFor', 'closes', 'closesAt', 'contact', 'full', 'like', 'name', 'opens', 'opensAt', 'privacy', 'prize', 'winners']);
  for (const made of [none.terms, none.post, none.story, none.message]) expect(made).not.toMatch(BROKEN);
  for (const id of Object.keys(FULL).filter((id) => id !== 'value')) {
    const { blanks, terms, post, story, message } = write({ [id]: '' });
    expect(blanks.map(([blank]: string[]) => blank), id).toEqual([id]);
    expect(terms, id).toContain('[');
    for (const made of [terms, post, story, message]) expect(made, id).not.toMatch(BROKEN);
  }
  expect(write({ value: '' }).terms).toContain('one prize: a hamper.');
});

it('reads well whatever is chosen', () => {
  const page = html();
  const options = (id: string) => Array.from(page.querySelectorAll(`#${id} option`), (option) => option.getAttribute('value')!);
  for (const id of ['limit', 'delivery', 'arrives', 'age', 'place', 'platform', 'entries', 'pick', 'tells', 'told', 'reply', 'who', 'keep']) {
    expect(options(id)).toContain(START[id]);
    for (const value of options(id)) {
      for (const winners of ['1', '3']) {
        const { blanks, terms, post, story, message } = write({ [id]: value, winners, area: 'Leeds', app: 'Threads', bonus: true, bonusFor: 'a second comment' });
        expect(blanks).toEqual([]);
        for (const made of [terms, post, story, message]) expect(made, id + ' ' + value).not.toMatch(BROKEN);
      }
    }
  }
  expect(write({ delivery: 'collect' }).terms).toContain('ready for the winner to collect');
  expect(write({ pick: 'person' }).terms).toContain('someone independent of us');
  expect(write({ who: 'publish', platform: 'meta' }).terms).toContain('publish the surname and county of the winner on Instagram and Facebook');
  expect(write({ comment: false }).terms).not.toContain('replying to their comment');
  expect(write({ place: 'local', area: 'Leeds and Bradford' }).post).toContain('Leeds and Bradford only');
});

it('stops when it isn’t a free draw', () => {
  for (const [kind, source] of [['paid', 'free'], ['raffle', 'raffles'], ['skill', 'skill']]) {
    const { stop, terms, post } = make({ ...FULL, kind }, TODAY);
    expect(stop.sources[0]).toBe(source);
    expect(stop.sources).toContain('free');
    expect([terms, post]).toEqual([undefined, undefined]);
  }
  for (const more of [{ step: 'Buy a coffee' }, { step: 'please spend £10' }, { bonus: true, bonusFor: 'Order online' }]) {
    expect(write(more).stop.text).toContain(more.step || more.bonusFor);
  }
  // What's typed for an extra entry doesn't count once the box is unticked.
  expect(write({ bonus: false, bonusFor: 'Order online' }).stop).toBeUndefined();
  expect(write({ step: 'Show us your receipt' }).titles).toEqual(['Is it still free?']);
  expect(write({ says: 'your best bargain' }).titles).toEqual([]);
});

it.each<[string, Answers, string]>([
  ['a story share', { share: true }, 'Sharing to a story is hard to check'],
  ['a tag', { tag: true }, 'Tagging a friend'],
  ['extra entries', { bonus: true, bonusFor: 'a second comment' }, 'Extra entries have to count'],
  ['a follow', { follow: true }, 'Can you list everyone?'],
  ['a like alone', { comment: false }, 'Can you list everyone?'],
  ['two platforms', { platform: 'meta' }, 'Two places, one list'],
  ['a late prize', { arrives: '45' }, 'That’s a long wait for the prize'],
  ['a slow reply', { arrives: '14' }, 'The dates are tight'],
  ['a short reply', { reply: '3' }, 'That’s not long to reply'],
  ['16-year-olds', { age: '16' }, 'Under-18s can enter'],
  ['alcohol', { limit: 'alcohol', age: 'any' }, 'Alcohol as a prize'],
  ['another limit', { limit: 'other' }, 'A prize with an age limit'],
  ['a published name', { who: 'publish' }, 'Sharing the winner’s name'],
  ['the whole UK', { place: 'uk' }, 'Northern Ireland has its own gambling law'],
  ['a Belfast address', { address: '1 Main Street, Belfast BT1 1AA' }, 'Northern Ireland has its own gambling law'],
  ['other countries', { place: 'other', area: 'Ireland' }, 'Other countries have their own rules'],
  ['a big prize', { value: '£1,000' }, 'That’s a big prize'],
  ['many smaller prizes', { value: '100', winners: '10' }, 'That’s a big prize'],
  ['a past date', { opens: '2026-12-01', closes: '2026-12-20' }, 'That closing date has passed'],
  ['early deletion', { arrives: '60', keep: '1' }, 'You’d delete their details too soon'],
  ['telling them by email', { tells: 'email' }, 'How will you get their email address?'],
])('warns about %s but still writes the terms', (_, more, title) => {
  const { titles, terms, checks } = write(more);
  expect(titles).toContain(title);
  expect(terms).toContain('Terms for our free prize draw');
  for (const { sources } of checks) for (const source of sources) expect(SOURCES[source], source).toBeTruthy();
});

it('puts what matters in the post when an answer is out of the ordinary', () => {
  expect(write({ arrives: '45' }).post).toContain('The winner will get the prize by Wednesday 3 March 2027');
  expect(write({ reply: '3' }).post).toContain('You’ll have 3 days to reply');
  expect(write({ age: 'any' }).post).toContain('Get a parent or guardian’s permission first');
  expect(write({ limit: 'alcohol', age: 'any' }).post).toContain('18 or over');
  expect(write({ details: 'valid until 30 June 2027.' }).post).toContain('About the prize: valid until 30 June 2027.');
  expect(write({ arrives: '30' }).titles).toEqual([]);
});

it('copes with awkward dates, numbers and names', () => {
  for (const closes of ['2027-01-04', '2027-01-03']) {
    const { fixes, terms } = write({ closes, closesAt: '09:00' });
    expect(fixes.map(([id]: string[]) => id)).toEqual(['closes']);
    expect(terms).toContain('[closing date]');
    expect(terms).not.toMatch(BROKEN);
  }
  for (const closes of ['0002-01-01', '2027-02-31', '20271-01-01', 'soon']) expect(write({ closes }).blanks, closes).toEqual([['closes', 'closing date']]);
  expect(write({ closesAt: '00:00' }).terms).toContain('midnight at the start of the day on Sunday 17 January 2027');
  expect(write({ closesAt: '12:00' }).terms).toContain('closes at 12 noon on');
  expect(write({ closesAt: '12:30' }).terms).toContain('closes at 12:30pm on');
  for (const winners of ['0', '-1', '1.5', 'two']) expect(write({ winners }).fixes, winners).toHaveLength(1);
  for (const value of ['lots', '-5', '1.234']) expect(write({ value }).fixes, value).toHaveLength(1);
  expect(write({ value: '£1,250.50' }).terms).toContain('worth £1,250.50');
  const name = 'The Very Long Named '.repeat(6) + '& Sons <b>Ltd</b>.';
  expect(write({ name }).terms).toContain('& Sons <b>Ltd</b>, 1 High Street');
  expect(make({ ...FULL, winners: '50' }, TODAY).record).toMatchObject({ winners: 21, more: true });
});

it('shows the rule beside each term, with the date it was checked', () => {
  const page = html();
  const rules = Array.from(page.querySelectorAll('#terms > li'), (li) => li.querySelector('.rule')!);
  expect(rules).toHaveLength(13);
  for (const rule of rules) {
    expect(rule.querySelector('a')!.getAttribute('href')).toMatch(/^https:\/\/(www\.asa\.org\.uk|www\.gamblingcommission\.gov\.uk|help\.instagram\.com|ico\.org\.uk)\//);
    expect(rule.textContent).toContain(`Checked ${CHECKED}`);
  }
  const text = page.querySelector('main')!.textContent!;
  expect(text).toContain('helps you follow the UK advertising rules');
  expect(text).toContain('starting point, not legal advice');
  expect(text).not.toMatch(/compliant|guarantee(d|s)|—|→/i);
  // The template works on its own, and the questions wait for the script.
  expect(page.querySelector('#post mark')).toBeTruthy();
  expect(page.querySelector('.maker')!.hasAttribute('hidden')).toBe(true);
  const ids = Array.from(page.querySelectorAll('[id]'), ({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const field of page.querySelectorAll('.maker :is(input,select)')) {
    expect(field.closest('label') || page.querySelector(`label[for="${field.id}"]`), field.outerHTML).toBeTruthy();
    for (const id of (field.getAttribute('aria-describedby') || '').split(' ').filter(Boolean)) expect(page.getElementById(id), id).toBeTruthy();
    expect(Object.keys(START)).toContain(field.getAttribute('name'));
  }
});

it('works on the page', async () => {
  const { field, text, set, kind } = running();
  expect(field('opens').value).toBe('2026-12-29');
  expect(field('closes').value).toBe('2027-01-12');
  expect(text('summary')).toBe('6 things still to fill in.');
  const jump = document.querySelector('#blanks a[href="#name"]') as HTMLAnchorElement;
  jump.click();
  expect(document.activeElement).toBe(field('name'));
  for (const [id, value] of Object.entries(FULL)) set(id, value);
  expect(text('summary')).toBe('Everything’s filled in.');
  set('name', '<img src=x onerror=alert(1)>');
  expect(document.querySelector('#made img')).toBeNull();
  expect(text('post')).toContain('<img src=x');

  set('closes', '2027-01-01');
  expect(field('closes').getAttribute('aria-invalid')).toBe('true');
  expect(text('closes-wrong')).toContain('closes before it opens');
  set('closes', '2027-01-17');
  expect(text('closes-wrong')).toBe('');
  expect(field('area').parentElement!.hidden).toBe(true);
  set('place', 'local');
  expect(field('area').parentElement!.hidden).toBe(false);
  set('place', 'gb');

  kind('raffle');
  expect(field('made').hidden).toBe(true);
  expect(text('stop')).toContain('lottery');
  expect(document.querySelector('#stop a[href*="gamblingcommission.gov.uk"]')).toBeTruthy();
  kind('free');
  expect(field('made').hidden).toBe(false);
  expect(field('stop').hidden).toBe(true);

  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const copy = async (id: string) => {
    const button = document.querySelector(`[data-copy=${id}]`) as HTMLButtonElement;
    button.click();
    await new Promise((done) => setTimeout(done));
    return button.parentElement!.querySelector('[role=status]')!.textContent;
  };
  expect(await copy('terms')).toBe('Copied.');
  expect(writeText.mock.calls[0][0]).toMatch(/^Terms for our free prize draw\n\n1\. Who runs it/);
  expect(writeText.mock.calls[0][0]).not.toMatch(/CAP Code|Checked/);
  expect(await copy('message')).toContain('Fill in the words in [brackets]');
  writeText.mockRejectedValue(new Error('no'));
  expect(await copy('post')).toContain('Copy the selected text');

  const print = vi.fn(() => expect(document.body.dataset.printing).toBe('record'));
  vi.stubGlobal('print', print);
  (document.querySelector('[data-print=record]') as HTMLButtonElement).click();
  expect(print).toHaveBeenCalled();
  dispatchEvent(new Event('afterprint'));
  expect(document.body.dataset.printing).toBeUndefined();
});
