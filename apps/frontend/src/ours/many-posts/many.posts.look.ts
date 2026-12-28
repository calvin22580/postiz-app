// OURS: what the look-through says about each post: when and where it goes,
// what stands in its way, and whether its words are a repeat.
import dayjs from 'dayjs';
import { getTimezone, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { MAX_POST_CHARACTERS } from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.config';
import { platformForProvider } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import type { Checked, ManyPostsChannel } from '@gitroom/frontend/ours/many-posts/many.posts.hooks';
import { daysBefore, lastOf, mentionsDay, namesDay } from '@gitroom/frontend/ours/many-posts/many.posts.read';
import { Goes, Picture, Row, savedOn } from '@gitroom/frontend/ours/many-posts/many.posts.store';

// 05/01 is 1 May only in American English in America. The clock people choose
// (isUSCitizen) says nothing about it.
export const isMonthFirst = () => /^en-us$/i.test(navigator.language || '') && /^(?:America|US)\/|^Pacific\/Honolulu$/.test(getTimezone());

const localOf = (date: string) => newDayjs(date.endsWith('Z') ? date : `${date}Z`);
export const when = (date: string) => {
  const local = localOf(date);
  // a post a week runs into the year after next
  return local.format(local.diff(newDayjs(), 'day') > 300 ? 'ddd D MMM YYYY, HH:mm' : 'ddd D MMM, HH:mm');
};

// "8 posts, one a day, from Tue 29 Dec to Tue 5 Jan."
const PACE: Record<number, string> = { 1: 'one a day', 2: 'one every other day', 7: 'one a week' };
export const spread = (going: Goes[]) => {
  const dates = going.map((g) => g.date).sort();
  const days = [...new Set(dates.map((d) => localOf(d).format('YYYY-MM-DD')))];
  const [first, last] = [dates[0], dates[dates.length - 1]].map((d) => when(d).split(',')[0]);
  if (days.length === 1) return `${dates.length === 1 ? '1 post' : `${dates.length} posts, all`} on ${first}.`;
  const gaps = new Set(days.slice(1).map((d, i) => dayjs(d).diff(days[i], 'day')));
  const pace = days.length === dates.length && gaps.size === 1 ? PACE[[...gaps][0]] : '';
  return `${dates.length} posts, ${pace || `on ${days.length} different days`}, from ${first} to ${last}.`;
};

const nameOf = (file: string) => file.split(/[\\/]/).pop()!.trim().toLowerCase();
const stemOf = (file: string) => nameOf(file).replace(/\.[a-z0-9]{2,5}$/, '');

// The pictures of the list each photo is for: those with its name, or else the
// one name like it, such as "van.jpg" for van.heic. Two that could be the same
// one are left for the owner.
export const photosFor = (files: string[], pictures: Picture[]) => {
  const exact = files.map((f) => pictures.filter((p) => nameOf(p.name) === nameOf(f)));
  const open = pictures.filter((p) => !exact.some((found) => found.includes(p)));
  const like = files.map((f, i) =>
    exact[i].length ? [] : open.filter((p) => stemOf(p.name) === stemOf(f) || nameOf(p.name) === stemOf(f) || stemOf(p.name) === nameOf(f))
  );
  return files.map((f, i) => {
    if (exact[i].length) return exact[i];
    const isClear =
      new Set(like[i].map((p) => nameOf(p.name))).size === 1 &&
      !files.some((other, at) => nameOf(other) !== nameOf(f) && like[at].some((p) => like[i].includes(p)));
    return isClear ? like[i] : [];
  });
};

export const channelName = (c: ManyPostsChannel) => `${c.name}${c.suffix ? ` (${c.suffix})` : ''}`;

// what people call the platforms, where it isn't the platform's own name
const ALSO: Record<string, string> = {
  fb: 'facebook', ig: 'instagram', insta: 'instagram', twitter: 'x', google: 'gmb', googlebusiness: 'gmb', gbp: 'gmb',
};
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// The owner's channels a list means by "Facebook, Insta", and what it names
// that none of them is. Null means wherever the whole list goes.
export const placesOf = (written: string, channels: ManyPostsChannel[]): { ids: string[] | null; unknown: string } => {
  const names = written.split(/[,;/&|+\n]|\sand\s/i).map((n) => n.trim()).filter(Boolean);
  if (!names.length || names.some((n) => /^all(\schannels|\splatforms)?$/i.test(n))) return { ids: null, unknown: '' };
  const ids = new Set<string>();
  const unknown: string[] = [];
  const whole = plain(written);
  for (const name of names) {
    const wanted = plain(name);
    const found = channels.filter((c) => {
      const platform = platformForProvider(c.identifier);
      const called = [c.name, channelName(c), c.identifier, platform?.label || '', platform?.key || ''].map(plain);
      return called.includes(wanted) || called.includes(ALSO[wanted]) || plain(c.name) === whole;
    });
    found.forEach((c) => ids.add(c.id));
    if (!found.length) unknown.push(name);
  }
  return { ids: [...ids], unknown: unknown.join(', ') };
};

// Where a post still has to go: where the owner or the list says, otherwise
// wherever the whole list goes. There a channel that takes only pictures is
// skipped for a post without one, unless it is the only channel.
export const placesFor = (row: Row, main: string[], channels: ManyPostsChannel[]) => {
  if (row.dropped) return [];
  const said = row.channels || (row.went.length ? row.sent!.to : null);
  if (said) return said.filter((id) => !savedOn(row).includes(id));
  const fit = row.pictures.length ? main : main.filter((id) => !channels.find((c) => c.id === id)?.needsPicture);
  return fit.length ? fit : main;
};
export const skippedFor = (row: Row, main: string[], channels: ManyPostsChannel[]) => {
  const goes = placesFor(row, main, channels);
  return row.channels || row.went.length ? [] : channels.filter((c) => main.includes(c.id) && !goes.includes(c.id));
};

const sameWords = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();
// whether the calendar has these words from this very list
export const isOwnTwin = (row: Row, rows: Row[]) => rows.some((r) => r.went.some((w) => (row.text.trim() ? sameWords(w.text) === sameWords(row.text) : row.pictures.every((p) => p.media) && w.pictures.join() === row.pictures.map((p) => p.media?.id).join())));

export const isToCome = (date: string) => localOf(date).isAfter(newDayjs());
export const alreadyThere = (already: string, words: string) => {
  const [is, went] = words.trim() ? ['These words are', 'These words'] : ['This is', 'This'];
  return `${isToCome(already) ? `${is} already in your calendar for` : `${went} already went out on`} ${localOf(already).format('DD/MM/YYYY')}.`;
};

// Posts whose words, or pictures without words, are in the list already, or on the calendar, on one of
// the same channels. They are left out until the owner says otherwise.
export const repeatsOf = (rows: Row[], channelsOf: (row: Row) => string[], checkOf: (row: Row) => Checked | undefined) => {
  const repeats = new Map<string, string>();
  const seen = new Map<string, number>();
  rows.forEach((row, i) => {
    const pictures = row.pictures.map((p) => p.media?.id);
    const words = sameWords(row.text) || (pictures.every(Boolean) && pictures.join());
    if (!words) return;
    const keys = channelsOf(row).map((id) => `${id} ${words}`);
    const twin = keys.map((k) => seen.get(k)).find((n) => n !== undefined);
    const already = checkOf(row)?.already;
    keys.forEach((k) => seen.has(k) || seen.set(k, i));
    if (row.again) return;
    if (twin !== undefined) repeats.set(row.key, `The same ${row.text.trim() ? 'words' : 'pictures'} as post ${twin + 1}.`);
    else if (already) repeats.set(row.key, alreadyThere(already, row.text));
  });
  return repeats;
};

export interface Looked {
  row: Row;
  channels: string[];
  date: string | null | undefined;
  problems: string[];
  // nothing to do about it, but the owner may want to
  note: string;
  repeat: string;
  waiting: boolean;
  ready: boolean;
}

// "[your phone number]": an assistant leaves these for the owner to fill in
const GAP = /\[(?:[^\]\n]{0,40}\b)?(?:your|insert|add|name|phone|address|link|website|date|time|price|location|town|city|email|number|hours|amount|£?x+%?)\b[^\]\n]{0,40}\]|\[£?x+%?\]|\((?:insert|add) (?:an? |your |the )?(?:photo|picture|image|video|link|name|phone|address|website|date|price|number)\b[^)\n]{0,60}\)/i;

// "Monday" in the words of a post for Monday
export const saysDay = (row: Row) => !!row.onDay && new RegExp(`\\b${dayjs(row.onDay).format('dddd')}\\b`, 'i').test(row.text);

// A day in the words of a post that takes a free one, where that is another
const otherMention = (row: Row, date: string) => {
  const mentions = !row.date ? mentionsDay(row.text, localOf(date).format('YYYY-MM-DD'), isMonthFirst()) : '';
  return mentions && `It mentions “${mentions}”, and goes out on ${localOf(date).format('dddd D MMMM')}.`;
};

// The days in its words that are over by the time it goes out
export const overBy = (text: string, date: string) => daysBefore(text, localOf(date).format('YYYY-MM-DD'), isMonthFirst());

// "Tuesday 5pm: Buns are out" for a Wednesday. "Monday to Friday" and "Mondays"
// are no day of theirs
const STARTS_ON = /^[^\p{L}\d]*(?:(?:next|this|on)\s+)?((?:mon|tues|wednes|thurs|fri|satur|sun)day)\b(?!(?:\s*[,&–—-]\s*|\s+(?:to|and|or|till?|until)\s+)(?:mon|tue|wed|thu|fri|sat|sun))/iu;
const otherDay = (row: Row, date: string) => {
  const day = localOf(date).format('dddd');
  const said = STARTS_ON.exec(row.text)?.[1];
  return said && said.toLowerCase() !== day.toLowerCase() ? `It starts with “${said}”, and goes out on a ${day}.` : '';
};

// What the calendar has against a post. The same words for each channel are said
// once
export const inTheWay = (checked: Checked | undefined, goes: string[], channels: ManyPostsChannel[]) => {
  const said = new Map<string, string[]>();
  for (const { channel, problem } of checked?.problems || []) said.set(problem, [...(said.get(problem) || []), channel]);
  return [...said].map(([problem, ids]) => {
    const names = ids.map((id) => channels.find((c) => c.id === id)).filter((c) => !!c).map((c) => channelName(c!));
    return !names.length || (ids.length === goes.length && goes.length > 1) ? problem : `${names.join(', ')}: ${problem}`;
  });
};

const short = (text: string) => (text.length > 140 ? `${text.slice(0, 140).trim()}…` : text);

export const look = (
  rows: Row[],
  {
    channelsOf,
    timeOf,
    timesSettled,
    checkOf,
    repeats,
    channels,
    main,
  }: {
    channelsOf: (row: Row) => string[];
    timeOf: (row: Row) => string | null | undefined;
    timesSettled: boolean;
    checkOf: (row: Row) => Checked | undefined;
    repeats: Map<string, string>;
    channels: ManyPostsChannel[];
    main: string[];
  }
): Looked[] =>
  rows.map((row) => {
    const goes = channelsOf(row);
    const date = timeOf(row);
    const checked = checkOf(row);
    const repeat = repeats.get(row.key) || '';
    const problems: string[] = [];
    if (row.ask === 'post') problems.push('Is this one of your posts?');
    if (row.ask === 'ending') problems.push(`Is “${short(lastOf(row.text))}” part of this post?`);
    if (row.ask === 'when') problems.push(`${row.isBeside ? 'Your list says' : row.text.startsWith(row.says) ? 'It starts with' : 'It says'} “${row.says}”. Is that when it goes out?`);
    if (row.unread) {
      const isWrong = namesDay(row.unread) && !row.unread.toLowerCase().startsWith(dayjs(row.meant).format('ddd').toLowerCase());
      problems.push(
        !row.meant ? `We couldn’t read “${row.unread}”. Choose when this goes.`
          : isWrong ? `${dayjs(row.meant).format('D MMMM [is a] dddd')}. Choose when this goes.`
          : `Does this go out on ${dayjs(row.meant).format('dddd D MMMM')}?`
      );
    }
    const gap = GAP.exec(row.text)?.[0];
    if (gap) problems.push(`Fill in “${gap}” first, or take it out.`);
    const long = row.text.length > MAX_POST_CHARACTERS;
    if (long) {
      const number = (n: number) => new Intl.NumberFormat('en-GB').format(n);
      problems.push(`Too long: ${number(row.text.length)} characters. A post here can have up to ${number(MAX_POST_CHARACTERS)}.`);
    }
    if (row.unknown) {
      problems.push(`Your list says “${row.unknown}”, which isn’t one of your channels. Choose where this goes.`);
    } else if (!goes.length) problems.push('Choose where this goes.');
    for (const p of row.pictures) {
      if (p.state === 'wanted') problems.push(`Add the photo “${p.name}”, or take it out.`);
      if (p.state === 'lost') problems.push(p.problem || 'A photo didn’t send.');
    }
    const day = newDayjs().format('YYYY-MM-DD');
    if (row.date && row.date < day) problems.push('This day has passed. Choose a later one.');
    else if (date && !localOf(date).isAfter(newDayjs())) problems.push('This time has passed. Choose a later one.');
    else if (date === null && timesSettled) problems.push('There’s no free time left that day. Choose a time.');
    // a photo on its way may be all that is missing
    if (goes.length && row.pictures.every((p) => p.state === 'ready')) problems.push(...inTheWay(checked, goes, channels));
    const skipped = skippedFor(row, main, channels);
    const note = [
      skipped.length
        ? `Not going to ${[...new Set(skipped.map((c) => platformForProvider(c.identifier)?.label || c.name))].join(' or ')} without a photo.`
        : '',
      date && !row.ask && !row.unread ? otherMention(row, date) || otherDay(row, date) : '',
      problems.includes(row.problem) ? '' : row.problem,
    ].filter(Boolean).join(' ');
    const waiting =
      !repeat && !!goes.length && (row.pictures.some((p) => p.state === 'sending') || (!checked && !long) || !timesSettled || date === undefined);
    return { row, channels: goes, date, problems, note, repeat, waiting, ready: !waiting && !problems.length && !repeat && !!goes.length && !!date };
  });
