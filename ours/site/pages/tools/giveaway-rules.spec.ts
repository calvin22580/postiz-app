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
  opens: '2027-01-04', closes: '2027-01-17', full: 'example.co.uk/draw', privacy: 'example.co.uk/privacy', place: 'gb',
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
  expect(terms).toContain('delete our own copies by Saturday 17 April 2027');
  expect(terms).toContain('release Instagram');
  // What the Code calls significant has to be in the post itself.
  for (const words of ['Win a hamper, worth £40', 'free to enter', 'Like this post', 'Opens at 9am', 'Closes at 11:59pm on Sunday 17 January 2027', '18 or over, Great Britain only', 'Not open to our staff or their families', 'One entry', 'One winner', 'at random', 'Bluebell Café Ltd, 1 High Street', 'Full terms: example.co.uk/draw']) expect(post).toContain(words);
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
  for (const id of Object.keys(FULL).filter((id) => !['value', 'place'].includes(id))) {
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
  expect(write({ says: 'your best bargain' }).titles).toEqual([]);
});

it('stops for any step people pay for, and says so beside it', () => {
  for (const words of ['You must buy a coffee', 'Donating £2', 'Become a member (£5 a month)', 'Show us your receipt', 'Visit us and order a cake', 'Please book a table', 'Order your free sample with any £10 order', 'You’d need to buy a cake', 'Don’t forget to buy a coffee', 'Give 50p', 'Place an order']) {
    for (const more of [{ step: words }, { bonus: true, bonusFor: words }] as Answers[]) {
      const { stop, fixes, terms } = write(more);
      expect(stop?.text, words).toContain(words);
      expect(fixes.map(([id]: string[]) => id)).toEqual([more.step ? 'step' : 'bonusFor']);
      expect(terms).toBeUndefined();
    }
  }
  expect(write({ step: 'Buy a cake', bonus: true, bonusFor: 'Pay £1' }).fixes).toHaveLength(2);
  for (const step of ['Pay us a visit', 'Order your free sample', 'No purchase needed', 'You don’t have to buy anything', 'Tell us what you’d buy with £50', 'Put the photos in order']) {
    expect(write({ step }).stop, step).toBeUndefined();
    expect(write({ step }).titles, step).toEqual([]);
  }
  expect(write({ says: 'what you bought' }).titles).toEqual(['Is it still free?']);
  expect(write({ step: 'Say who you’ll take with the tickets' }).titles).toEqual(['Is it still free?']);
});

it('covers the whole UK unless told otherwise', () => {
  expect(START.place).toBe('uk');
  const { post, checks, titles } = write({ place: START.place });
  expect(post).toContain('18 or over, UK only.');
  expect(titles).toEqual(['Northern Ireland has its own gambling law']);
  expect(checks[0].text).toContain('Since 27 April 2022');
  expect(SOURCES.ni[1]).toBe('https://www.legislation.gov.uk/nia/2022/14/section/12');
});

it('only counts another comment as another entry', () => {
  const { terms, post } = write({ entries: 'many' });
  for (const made of [terms, post]) expect(made).toContain('Do every step once. After that, each extra comment counts as another entry.');
  expect(terms).not.toContain('More comments or more accounts');
  // Without a comment there's nothing to do twice.
  expect(write({ entries: 'many', comment: false }).terms).toContain('One entry for each person.');
});

it('asks for proof of age in the terms, not only in the message', () => {
  for (const limit of ['alcohol', 'other']) {
    const { terms, message } = write({ limit });
    expect(terms).toContain('The winner must show proof that they’re 18 or over.');
    expect(message).toContain('proof of your age');
  }
  expect(write({ limit: 'other', winners: '2' }).terms).toContain('Each winner must show proof');
  expect(write().terms).not.toContain('proof that');
});

it('knows Facebook’s own rules', () => {
  const title = 'Facebook doesn’t allow tagging or sharing to enter';
  for (const platform of ['facebook', 'meta']) {
    for (const more of [{ tag: true }, { share: true }, { step: 'Repost this' }, { says: 'tag someone who’d love it' }, { bonus: true, bonusFor: 'Sharing it to your timeline' }] as Answers[]) {
      const { titles, terms } = write({ platform, ...more });
      expect(titles).toContain(title);
      expect(titles).not.toContain('Tagging a friend');
      expect(titles).not.toContain('Sharing to a story is hard to check');
      expect(terms).toMatch(/release .*Facebook and (its|their) owner, Meta, from/);
    }
    const term = make({ ...FULL, platform }, TODAY).terms[11];
    expect(term.rules).toContain(SOURCES.facebook);
    expect(term.note).not.toContain('haven’t checked');
  }
  expect(write({ platform: 'facebook', says: 'share your favourite cake' }).titles).toEqual([]);
  expect(write({ tag: true }).titles).toEqual(['Tagging a friend']);
  expect(make({ ...FULL, platform: 'tiktok' }, TODAY).terms[11].note).toContain('haven’t checked');
});

it('spots judged entries, reviews and mailing lists', () => {
  const only = (more: Answers) => write(more).titles;
  for (const says of ['The funniest comment wins', 'the first right answer wins', 'our favourite will win', 'Best photo wins']) expect(only({ says }), says).toEqual(['Is it still picked at random?']);
  for (const says of ['your favourite cake to win', 'the best day out']) expect(only({ says }), says).toEqual([]);
  for (const step of ['Leave us a Google review', 'Rate us 5 stars']) expect(only({ step }), step).toEqual(['Don’t reward a review']);
  expect(only({ step: 'Preview our new menu' })).toEqual([]);
  for (const step of ['Join our mailing list', 'Sign up to our emails', 'Subscribe on our website', 'Subscribe to our YouTube channel and newsletter']) expect(only({ step }), step).toEqual(['Is that a mailing list?']);
  expect(only({ step: 'Subscribe to our YouTube channel' })).toEqual([]);
  expect(only({ bonus: true, bonusFor: 'Join our newsletter' })).toContain('Is that a mailing list?');
});

it('compares the real dates for deleting and delivering', () => {
  const title = 'You’d delete their details too soon';
  // A month after 1 February is 1 March, which is only 28 days.
  const february = { opens: '2027-01-20', closes: '2027-02-01', keep: '1' };
  expect(write({ ...february, arrives: '28' }).titles).toContain(title);
  expect(write({ ...february, arrives: '21' }).titles).not.toContain(title);
  expect(write({ closes: '2027-01-17', keep: '1', arrives: '30' }).titles).not.toContain(title);
  expect(write({ closes: '', keep: '1', arrives: '30' }).titles).toContain(title);
  expect(write({ closes: '', keep: '3', arrives: '30' }).titles).not.toContain(title);
});

it('always protects a child’s name when under-18s can enter', () => {
  for (const age of ['16', 'any']) for (const who of ['ask', 'publish']) {
    expect(write({ age, who }).checks.find(({ title }: { title: string }) => title === 'Under-18s can enter').text).toContain('Don’t share a child’s name without a parent’s agreement.');
  }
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
  ['a local draw', { place: 'local', area: 'Newry' }, 'Northern Ireland has its own gambling law'],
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
  expect(text('summary')).toBe('6 things still to fill in. 1 thing to think about.');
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

  expect(field('entries').parentElement!.hidden).toBe(false);
  set('comment', false);
  expect(field('entries').parentElement!.hidden).toBe(true);
  set('comment', true);

  set('step', 'Buy a cake');
  expect(field('made').hidden).toBe(true);
  expect(field('step').getAttribute('aria-invalid')).toBe('true');
  expect(text('step-wrong')).toContain('we’ve stopped');
  set('step', '');
  expect(text('step-wrong')).toBe('');
  expect(field('made').hidden).toBe(false);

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
