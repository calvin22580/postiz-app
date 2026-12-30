import { describe, expect, it, vi } from 'vitest';
import type { ManyPostsChannel } from './many.posts.hooks';
import { isMonthFirst, isOwnTwin, look, photosFor, placesFor, placesOf, repeatsOf, spread, when } from './many.posts.look';
import { changePicture, goesAt, newPicture, Row, rowOf, setManyPosts, useManyPostsStore } from './many.posts.store';

vi.mock('@gitroom/frontend/components/layout/set.timezone', async () => {
  const dayjs = (await import('dayjs')).default;
  dayjs.extend((await import('dayjs/plugin/utc')).default);
  dayjs.extend((await import('dayjs/plugin/timezone')).default);
  return { newDayjs: (d?: string) => dayjs(d).tz('Europe/London'), getTimezone: () => zone.name };
});
const zone = vi.hoisted(() => ({ name: 'Europe/London' }));

const channel = (id: string, identifier: string, name: string, more: Partial<ManyPostsChannel> = {}): ManyPostsChannel => ({
  id, identifier, name, suffix: null, picture: null, why: null, needsPicture: false, choose: null, settings: {}, ...more,
});
const channels = [
  channel('fb', 'facebook', 'Hove Heating'),
  channel('ig', 'instagram', 'hoveheating', { needsPicture: true }),
  channel('ig2', 'instagram-standalone', 'Bread, Butter & Co', { needsPicture: true }),
];
const row = (text: string, more: Partial<Row> = {}): Row => ({
  ...rowOf({ text, pictures: [], channels: '', date: '', time: '', unread: '' }, null, ''),
  ...more,
});
const soon = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 19);
const looked = (r: Row, more: Partial<Parameters<typeof look>[1]> = {}) =>
  look([r], {
    channelsOf: (x) => placesFor(x, ['fb', 'ig'], channels),
    timeOf: () => soon,
    timesSettled: true,
    checkOf: () => ({ already: null, problems: [] }),
    repeats: new Map(),
    channels,
    main: ['fb', 'ig'],
    ...more,
  })[0];

describe('where a list says a post goes', () => {
  it('knows platforms, short names, account names and "all"', () => {
    expect(placesOf('FB', channels)).toEqual({ ids: ['fb'], unknown: '' });
    expect(placesOf('Facebook and Insta', channels).ids).toEqual(['fb', 'ig', 'ig2']);
    expect(placesOf('Hove Heating', channels).ids).toContain('fb');
    expect(placesOf('Bread, Butter & Co', channels).ids).toEqual(['ig2']);
    expect(placesOf('All channels', channels)).toEqual({ ids: null, unknown: '' });
    expect(placesOf('', channels).ids).toBeNull();
  });

  it('says what it did not know, rather than choosing for the owner', () => {
    expect(placesOf('TikTok', channels)).toEqual({ ids: [], unknown: 'TikTok' });
    expect(looked(row('Hello', { channels: [], unknown: 'TikTok' })).problems[0]).toContain('“TikTok”');
  });
});

describe('a channel that takes only pictures', () => {
  it('is skipped for words alone, and the post says so', () => {
    const l = looked(row('Hello'));
    expect(l.channels).toEqual(['fb']);
    expect(l.note).toBe('Not going to Instagram without a photo.');
    expect(l.ready).toBe(true);
  });
  it('gets a post with a picture, and one the owner sends there', () => {
    expect(looked(row('Hello', { pictures: [newPicture('van.jpg', 'ready')] })).channels).toEqual(['fb', 'ig']);
    expect(looked(row('Hello', { channels: ['ig'] })).channels).toEqual(['ig']);
  });
  it('is not skipped when there is nowhere else', () => {
    expect(placesFor(row('Hello'), ['ig'], channels)).toEqual(['ig']);
  });
});

describe('repeats', () => {
  const of = (rows: Row[], already: string | null = null) =>
    repeatsOf(rows, (r) => r.channels || ['fb'], () => ({ already, problems: [] }));
  it('leaves out the same words on the same channel until the owner says otherwise', () => {
    const rows = [row('Hello there'), row(' hello  THERE '), row('Hello there', { channels: ['ig'] })];
    expect([...of(rows)]).toEqual([[rows[1].key, 'The same words as post 1.']]);
    expect(of([rows[0], { ...rows[1], again: true }]).size).toBe(0);
  });
  it('knows a picture without words again', () => {
    const photo = (id: string, state: 'ready' | 'sending' = 'ready') => row('', { pictures: [{ ...newPicture('van.jpg', state), media: state === 'ready' ? { id, path: 'p' } : null }] });
    const rows = [photo('a'), photo('b'), photo('a'), photo('a', 'sending')];
    expect([...of(rows)]).toEqual([[rows[2].key, 'The same pictures as post 1.']]);
    expect([...of([rows[1]], '2099-01-05T09:00:00.000Z').values()]).toEqual(['This is already in your calendar for 05/01/2099.']);
  });
  it('says when the words went out, or will', () => {
    const r = row('Hello');
    expect(of([r], '2026-01-05T10:00:00.000Z').get(r.key)).toBe('These words already went out on 05/01/2026.');
    expect(of([r], `${soon}.000Z`).get(r.key)).toContain('are already in your calendar for');
  });
});

describe('what needs the owner', () => {
  it('names a missing photo, a day that has passed and a full day', () => {
    expect(looked(row('Hello', { pictures: [newPicture('van.jpg')] })).problems).toEqual(['Add the photo “van.jpg”, or take it out.']);
    expect(looked(row('Hello', { date: '2026-01-05' })).problems).toEqual(['This day has passed. Choose a later one.']);
    expect(looked(row('Hello'), { timeOf: () => null }).problems).toEqual(['There’s no free time left that day. Choose a time.']);
  });
  it('waits for the owner when it couldn’t read a time, or the post is too long', () => {
    expect(looked(row('Ring us on [your phone number]'))).toMatchObject({ problems: ['Fill in “[your phone number]” first, or take it out.'], ready: false });
    expect(looked(row('Book at [Booking link]')).problems).toHaveLength(1);
    expect(looked(row('Only [£XX] this week')).problems).toHaveLength(1);
    expect(looked(row('[Ad] New van [gifted]')).problems).toEqual([]);
    expect(looked(row('Hello', { unread: 'Monday 5 January', meant: '2027-01-05' }))).toMatchObject({ problems: ['5 January is a Tuesday. Choose when this goes.'], ready: false });
    expect(looked(row('Hello', { unread: 'Monday' }))).toMatchObject({ problems: ['We couldn’t read “Monday”. Choose when this goes.'], ready: false });
    expect(looked(row('a'.repeat(10001)), { checkOf: () => undefined })).toMatchObject({
      problems: ['Too long: 10,001 characters. A post here can have up to 10,000.'], waiting: false, ready: false,
    });
  });
  it('waits until the owner says whether words belong, and when they go', () => {
    expect(looked(row('Hello', { ask: 'post' }))).toMatchObject({ problems: ['Is this one of your posts?'], ready: false });
    expect(looked(row('Hello\n\nHope that helps!', { ask: 'ending' })).problems).toEqual(['Is “Hope that helps!” part of this post?']);
    const quiz = row('Monday 7pm: Quiz', { ask: 'when', says: 'Monday 7pm', date: '2032-01-05', time: '19:00' });
    expect(looked(quiz)).toMatchObject({ problems: ['It starts with “Monday 7pm”. Is that when it goes out?'], ready: false });
    const answered = (isWhen: boolean) => {
      setManyPosts({ rows: [quiz] });
      goesAt(quiz.key, isWhen);
      const { ask, text, date, time, aside } = useManyPostsStore.getState().rows[0];
      return [ask, text, date, time, aside];
    };
    expect(answered(true)).toEqual(['', 'Quiz', '2032-01-05', '19:00', 'Monday 7pm']);
    expect(answered(false)).toEqual(['', 'Monday 7pm: Quiz', '', '', '']);
    // said in a column of its own, so the words stay whole
    const night = row('Quiz night on Friday', { ask: 'when', says: 'Friday', isBeside: true, date: '2027-01-01' });
    setManyPosts({ rows: [night] });
    goesAt(night.key, true);
    expect(useManyPostsStore.getState().rows[0]).toMatchObject({ ask: '', text: 'Quiz night on Friday', date: '2027-01-01', aside: '' });
    // crossed out, and no day we can read: a free time will do
    const off = row('Soup is on', { ask: 'when', says: 'TBC', isBeside: true, unread: 'TBC' });
    setManyPosts({ rows: [off] });
    goesAt(off.key, false);
    expect(useManyPostsStore.getState().rows[0]).toMatchObject({ ask: '', unread: '', text: 'Soup is on' });
  });
  it('points out words that start with another day than the post goes out', () => {
    const note = (text: string) => looked(row(text, { channels: ['fb'], date: '2027-01-06' }), { timeOf: () => '2027-01-06T09:00:00' }).note;
    expect(note('Tuesday 5pm: Buns are out')).toBe('It starts with “Tuesday”, and goes out on a Wednesday.');
    for (const text of ['Wednesday: Pie', 'Monday to Friday we open at 8', 'Mondays are for cake', 'Every Monday: 2 for 1', 'Pie on Monday']) expect(note(text)).toBe('');
  });
  it('points out a day in the words of a post that takes a free one', () => {
    const at = { timeOf: () => '2027-01-06T09:00:00' };
    const note = (more: Partial<Row>, text = 'We’re back from Monday 4 January.') => looked(row(text, { channels: ['fb'], ...more }), at).note;
    expect(note({})).toBe('It mentions “Monday 4 January”, and goes out on Wednesday 6 January.');
    expect(note({}, 'Pie on Friday. The fair is on 6 January')).toContain('“Friday”');
    expect([note({}, 'Pie on Wednesday 6 January'), note({ date: '2027-01-06' })]).toEqual(['', '']);
    const beside = { channels: ['fb'], ask: 'when' as const, says: '04/01/2027', isBeside: true };
    expect(looked(row('Soup', beside), { timeOf: () => soon }).problems).toEqual(['Your list says “04/01/2027”. Is that when it goes out?']);
  });
  it('says how many posts, how often, and the first and last day', () => {
    const of = (...days: string[]) => spread(days.map((d, i) => ({ key: `${i}`, date: `${d}T09:00:00`, channels: [] })));
    const year = new Date().getUTCFullYear() + 3;
    expect(of(`${year}-01-06`, `${year}-01-04`, `${year}-01-05`)).toMatch(/^3 posts, one a day, from \w+ 4 Jan \d+ to \w+ 6 Jan \d+\.$/);
    expect(of(`${year}-01-04`, `${year}-01-06`, `${year}-01-08`)).toContain('3 posts, one every other day, from');
    expect(of(`${year}-01-04`, `${year}-01-11`)).toContain('2 posts, one a week, from');
    expect(of(`${year}-01-04`, `${year}-01-04`, `${year}-01-09`)).toContain('3 posts, on 2 different days, from');
    expect([of(`${year}-01-04`), of(`${year}-01-04`, `${year}-01-04`)].map((s) => s.split(' on ')[0])).toEqual(['1 post', '2 posts, all']);
  });
  it('leaves out what was taken from the list, and what the calendar has', () => {
    const sent = { to: ['fb', 'ig'], text: 'Hello', pictures: [], date: soon, as: 'schedule' as const };
    const partly = row('Hello', { sent, went: [{ ...sent, saved: ['fb'], posts: ['p'], lost: 0 }] });
    expect(placesFor(partly, ['fb'], channels)).toEqual(['ig']);
    expect(placesFor({ ...partly, dropped: true }, ['fb'], channels)).toEqual([]);
  });
  it('knows words the calendar has from this very list', () => {
    const sent = { to: ['fb'], text: 'Pie', pictures: [], date: soon, as: 'schedule' as const };
    const first = row('Pie', { sent, went: [{ ...sent, saved: ['fb'], posts: ['p'], lost: 0 }] });
    expect([isOwnTwin(row('pie '), [first], ['fb']), isOwnTwin(row('Soup'), [first], ['fb'])]).toEqual([true, false]);
    // for another channel it is a post of its own
    expect([isOwnTwin(row('Pie'), [first], ['ig']), isOwnTwin(row('Pie'), [first], ['ig', 'fb'])]).toEqual([false, true]);
  });
  it('is never ready before its answers are in', () => {
    expect(looked(row('Hello'), { checkOf: () => undefined })).toMatchObject({ waiting: true, ready: false });
    expect(looked(row('Hello'), { timesSettled: false })).toMatchObject({ waiting: true, ready: false });
  });
  it('says a problem once, with its channel when only one has it', () => {
    const r = row('Hello', { channels: ['fb', 'ig'] });
    const both = { already: null, problems: [{ channel: 'fb', problem: 'Too long.' }, { channel: 'ig', problem: 'Too long.' }] };
    expect(looked(r, { checkOf: () => both }).problems).toEqual(['Too long.']);
    expect(looked(r, { checkOf: () => ({ ...both, problems: [both.problems[1]] }) }).problems).toEqual(['hoveheating: Too long.']);
  });
  it('reads times in the owner’s time zone', () => {
    expect(when('2026-07-01T09:00:00')).toContain('10:00');
  });
});

describe('photos from the owner’s device', () => {
  const matched = (files: string[], names: string[]) => photosFor(files, names.map((n) => newPicture(n))).map((found) => found.map((p) => p.name));
  it('go to the picture with their name, before one that is only like it', () => {
    expect(matched(['van.png', 'van.jpg'], ['van.jpg', 'van.png', 'photos/Van.JPG'])).toEqual([['van.png'], ['van.jpg', 'photos/Van.JPG']]);
    expect(matched(['van.jpg'], ['van.jpg', 'van.png'])).toEqual([['van.jpg']]);
  });
  it('go to the one name like theirs, and nowhere when it could be another', () => {
    expect(matched(['van.heic', 'shop.jpg'], ['van.jpg', 'shop'])).toEqual([['van.jpg'], ['shop']]);
    expect(matched(['van.heic'], ['van.jpg', 'van.png'])).toEqual([[]]);
    expect(matched(['van.jpg', 'van.png'], ['van'])).toEqual([[], []]);
    expect(matched(['other.jpg'], ['van.jpg'])).toEqual([[]]);
  });
  it('arrive though their post was joined to another meanwhile', () => {
    const picture = newPicture('van.jpg', 'sending');
    setManyPosts({ rows: [row('A', { pictures: [picture] }), row('B')] });
    const [a, b] = useManyPostsStore.getState().rows;
    setManyPosts({ rows: [{ ...b, pictures: a.pictures }] });
    changePicture(picture.key, { state: 'ready', media: { id: 'm', path: '/van.jpg' } });
    expect(useManyPostsStore.getState().rows.map((r) => r.pictures[0].state)).toEqual(['ready']);
  });
});

describe('05/01', () => {
  it('is 1 May only for an American in America', () => {
    const language = vi.spyOn(navigator, 'language', 'get');
    const read = (lang: string, name: string) => {
      language.mockReturnValue(lang);
      zone.name = name;
      return isMonthFirst();
    };
    expect([read('en-US', 'Europe/London'), read('en-GB', 'America/New_York'), read('en-US', 'America/New_York')]).toEqual([false, false, true]);
    language.mockRestore();
    zone.name = 'Europe/London';
  });
});
