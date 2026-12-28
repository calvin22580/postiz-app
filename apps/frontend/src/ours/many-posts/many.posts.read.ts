// OURS: reads an owner's posts out of what they already have: a pasted list,
// cells copied from a spreadsheet, or a .csv, .tsv, .txt or .xlsx file. It
// forgives what people really type: any column names, UK dates, posts split
// however they like. Nothing is guessed silently: what a post was read as is
// shown before anything is scheduled. No spreadsheet library: an .xlsx is a zip
// of XML, and the browser opens both.
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';

dayjs.extend(customParseFormat);

export interface ReadPost {
  text: string;
  // file names or web links
  pictures: string[];
  // YYYY-MM-DD and HH:mm, or empty
  date: string;
  time: string;
  // as written: "Facebook, Instagram"
  channels: string;
  // a date or time we couldn't make out, as written
  unread: string;
  // "Monday 5 January" when the 5th is a Tuesday, or a date that may only be
  // part of the words: the date, for the owner to choose
  meant?: string;
  // and the nearest day to it that has the weekday it names
  onDay?: string;
  // its day in the list's own order, where the list starts with a sooner one
  later?: string;
  // lines of an assistant's that aren't for the post, such as a photo idea
  aside?: string;
}

export interface ReadList {
  posts: ReadPost[];
  // columns that aren't part of a post
  unused: string[];
  // sheets of the same file that we left alone
  sheets?: string[];
  // what an assistant said around the posts, left out of them
  said?: string[];
}

// for the owner, as it is
export class ReadError extends Error {}

export type Split = 'days' | 'dashes' | 'numbers' | 'gaps' | 'lines' | 'one';

export const MOST_BYTES = 5 * 1024 * 1024;
const MOST_UNZIPPED = 40 * 1024 * 1024;

const pad = (n: number) => String(n).padStart(2, '0');
const empty = (): ReadPost => ({ text: '', pictures: [], date: '', time: '', channels: '', unread: '' });

// ---------------------------------------------------------------- dates

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const day = (year: number, month: number, date: number) => {
  const text = `${year}-${pad(month)}-${pad(date)}`;
  return dayjs(text, 'YYYY-MM-DD', true).isValid() ? text : null;
};
const fullYear = (year: string) => (year.length === 2 ? 2000 + Number(year) : Number(year));

const readTime = (text: string) => {
  if (/^(at\s+)?(12\s*)?(noon|midday)$/i.test(text.trim())) return '12:00';
  const parts = /^(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?(?:[:.]\d{2}(?:\.\d+)?)?\s*([ap])?\.?(?:m\.?)?$/i.exec(text.trim());
  if (!parts || (!parts[2] && !parts[3])) return null;
  let hour = Number(parts[1]);
  const minute = Number(parts[2] || 0);
  if (parts[3]) {
    if (!hour || hour > 12) return null;
    hour = (hour % 12) + (parts[3].toLowerCase() === 'p' ? 12 : 0);
  }
  return hour < 24 && minute < 60 ? `${pad(hour)}:${pad(minute)}` : null;
};

const readDate = (text: string, monthFirst: boolean, today: string) => {
  const date = dateOf(text, monthFirst, today);
  const named = /^\s*(mon|tue|wed|thu|fri|sat|sun)/i.exec(text);
  // "Monday 5 January" when the 5th is a Tuesday: only the owner knows which
  return date && named && dayjs(date).day() !== weekdayOf(named[1]) ? null : date;
};
const dateOf = (text: string, monthFirst: boolean, today: string) => {
  const value = text.trim().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, '').replace(/^(\d{1,2})\s*-\s*([a-z]{3,9})\s*-\s*(?=\d)/i, '$1-$2-');
  let parts = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
  if (parts) return day(Number(parts[1]), Number(parts[2]), Number(parts[3]));
  parts = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(value);
  if (parts) {
    const [a, b, year] = [Number(parts[1]), Number(parts[2]), fullYear(parts[3])];
    // 25/01 can only be a day first, 01/25 only a month
    return monthFirst ? day(year, a, b) || day(year, b, a) : day(year, b, a) || day(year, a, b);
  }
  parts =
    /^(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?[\s-]+([a-z]{3,9})\.?,?(?:(?:\s+|-)(\d{4}|\d{2}))?$/i.exec(value) ||
    /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}))?$/i.exec(value);
  if (!parts) return null;
  const [date, name] = /^\d/.test(parts[1]) ? [parts[1], parts[2]] : [parts[2], parts[1]];
  const month = MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  if (!month || !dayjs(`2024-${pad(month)}-01`).format('MMMM').toLowerCase().startsWith(name.toLowerCase().replace(/^sept$/, 'sep'))) return null;
  if (parts[3]) return day(fullYear(parts[3]), month, Number(date));
  // no year: the next time that day comes round, unless it has only just passed
  const year = Number(today.slice(0, 4));
  const recent = dayjs(today).subtract(1, 'month').format('YYYY-MM-DD');
  return [year - 1, year, year + 1].map((y) => day(y, month, Number(date))).find((d) => d && d >= recent) || null;
};

// a time in a zone of its own, on the owner's clock
const ownClock = (iso: string) => {
  const at = newDayjs(iso);
  return at.isValid() ? { date: at.format('YYYY-MM-DD'), time: at.format('HH:mm') } : null;
};

// "05/01/2027 9am", "2027-01-05 09:00", "Tuesday 5 January at 9:30", "9am"
export const readWhen = (text: string, monthFirst: boolean, today: string) => {
  const value = text.replace(/\s+/g, ' ').trim();
  const iso = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(value);
  if (iso) {
    const [date, time] = [readDate(iso[1], monthFirst, today), readTime(iso[2])];
    if (!date || !time) return null;
    return iso[3] ? ownClock(value) : { date, time };
  }
  const time = readTime(value);
  if (time) return { date: '', time };
  const date = readDate(value.replace(/,$/, ''), monthFirst, today);
  if (date) return { date, time: '' };
  const both = /^(.+?),?(?:\s+(?:at|[|–—-]))?\s+(\d{1,2}(?:[:.]\d{2}){0,2}\s*(?:[ap]\.?m?\.?)?|noon|midday)$/i.exec(value);
  const [first, last] = both ? [readDate(both[1], monthFirst, today), readTime(both[2])] : [null, null];
  return first && last ? { date: first, time: last } : null;
};

// "Monday", "Tues 9am": a day of the week, without its date
export const namesDay = (text: string) => new RegExp(`^${DAY_NAME}\\b`, 'i').test(text);
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAME = '(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?';
const weekdayOf = (name: string) => DAYS.indexOf(name.slice(0, 3).toLowerCase());
const readWeekday = (text: string) => {
  const parts = new RegExp(`^(?:week\\s+(\\d{1,2})[\\s,:–—-]+)?(${DAY_NAME})(?:,?\\s+(.+))?$`, 'i').exec(text.trim());
  const time = parts?.[3] ? readTime(parts[3]) : '';
  return parts && time !== null ? { weekday: weekdayOf(parts[2]), time, week: Number(parts[1] || 0) } : null;
};

// The next of each from tomorrow, in the list's own order, so a second Monday
// after a Friday is a week later. Each channel's posts keep an order of their
// own, from the day the list starts.
interface OnDay {
  post: ReadPost;
  weekday: number;
  // which week of the plan it is in, and that week's first day where it says
  week?: number;
  from?: string;
  // it came with a date of its own
  dated?: boolean;
}
const setDates = (days: OnDay[], today: string) => {
  const last = new Map<string, { at: dayjs.Dayjs; week: number }>();
  const tomorrow = dayjs(today).add(1, 'day');
  let start = { at: tomorrow, week: days[0]?.week || 0 };
  for (const day of days) {
    const { post, weekday, week = 0, from } = day;
    day.dated = !!post.date;
    const before = last.get(post.channels) || start;
    let first = from ? dayjs(from) : before.at;
    if (!from && last.size && week > before.week) {
      first = first.add(((8 - first.day()) % 7 || 7) + (week - before.week - 1) * 7, 'day');
    }
    const at = post.date ? dayjs(post.date) : first.add((weekday - first.day() + 7) % 7, 'day');
    // the ones after a date that has passed are still to come
    const reached = { at: at.isBefore(tomorrow) ? tomorrow : at, week };
    if (!last.size) start = reached;
    last.set(post.channels, reached);
    post.date = at.format('YYYY-MM-DD');
  }
};
// "Week 2 (11–17 January)", "w/c 11 January", "04/01/2027": the day a week
// starts on, which is the first date in it
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ORDINAL = '(?:st|nd|rd|th)?';
// never the hour of "4 January 10am"
const YEAR = '(?:,?\\s+(?:20)?\\d\\d(?![\\d:.]|\\s*[ap]\\.?m))?';
const RANGED = new RegExp(`^(\\d{1,2})${ORDINAL}\\s*(?:[–—-]|to)\\s*\\d{1,2}${ORDINAL}\\s+(${MONTH})\\b(${YEAR})`, 'i');
const STARTS = new RegExp(`^(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{1,2}${ORDINAL}\\s+(?:of\\s+)?${MONTH}\\b${YEAR}|${MONTH}\\.?\\s+\\d{1,2}${ORDINAL}\\b${YEAR})`, 'i');
// never the first day of "Week 4–10 January"
const WEEK_NUMBER = 'week\\s+(\\d{1,2})\\b(?![–-]\\d)';
const weekStart = (text: string, monthFirst: boolean, today: string) => {
  const bare = text.replace(new RegExp(`^\\W*${WEEK_NUMBER}`, 'i'), '').replace(/^\W*(?:week|w\/c)\s*(?:commencing|beginning|starting|of)?\b/i, '');
  for (const part of [bare, ...bare.split('(').slice(1)]) {
    const words = part.replace(/^\W+/, '').replace(new RegExp(`^${DAY_NAME},?\\s+`, 'i'), '');
    const range = RANGED.exec(words);
    const date = range ? `${range[1]} ${range[2]}${range[3]}` : STARTS.exec(words)?.[0];
    if (date) return readDate(date, monthFirst, today) || undefined;
  }
  return undefined;
};

// "Monday" to "Sunday" on a Monday would leave a week with nothing in it, so
// Tuesday's goes first and Monday's last. Only for one plain week, in order,
// when nothing around the posts says which week it is.
const WHICH = new RegExp(`\\b(?:next|coming|following) week\\b|\\bweek (?:of|commencing|beginning|starting)\\b|\\bw/c\\b|\\bstarting (?:on |from )?${DAY_NAME}\\b|\\b\\d{1,2}${ORDINAL}\\s+(?:of\\s+)?${MONTH}\\b|\\b${MONTH}\\s+\\d|\\b\\d{1,2}[/.-]\\d{1,2}[/.-]\\d`, 'i');
const startSooner = (days: OnDay[], posts: ReadPost[], lines: string[], today: string) => {
  const first = days[0];
  if (!first?.post.date || dayjs(first.post.date).diff(today, 'day') <= 3) return;
  if (days.some((d) => d.dated || d.from || (d.week || 0) !== (first.week || 0)) || posts.some((p) => (p.date || p.unread) && !days.some((d) => d.post === p))) return;
  const each = Array.from(new Set(days.map((d) => d.post.channels)), (channels) => days.filter((d) => d.post.channels === channels));
  const inOrder = (from: number) => each.every((list) => list.every((d, i) => !i || (d.weekday - from + 7) % 7 >= (list[i - 1].weekday - from + 7) % 7));
  if (!inOrder(1) && !inOrder(0)) return;
  const words = posts.find((p) => p.text)?.text.split('\n')[0] || '';
  const starts = lines.findIndex((l) => words && tidy(l).endsWith(words));
  if (WHICH.test(lines.slice(0, starts < 0 ? lines.length : starts + 1).join('\n').replace(words, ''))) return;
  for (const { post } of days) {
    const sooner = dayjs(post.date).subtract(7, 'day');
    Object.assign(post, { later: post.date, ...(sooner.diff(today, 'day') > 0 && { date: sooner.format('YYYY-MM-DD') }) });
  }
};

// "Monday, 5 January" when the 5th is a Tuesday, with its year where the next
// 5 January isn't the one
const disagree = (weekday: number, date: string, today: string) => {
  const words = dayjs(date).format('D MMMM');
  return `${dayjs(today).day(weekday).format('dddd')}, ${readDate(words, false, today) === date ? words : dayjs(date).format('D MMMM YYYY')}`;
};

// What a day that isn't its date's can have meant
const settle = (post: ReadPost, monthFirst: boolean, today: string) => {
  const named = new RegExp(`^${DAY_NAME},?\\s+`, 'i').exec(post.unread);
  const words = named ? post.unread.slice(named[0].length) : '';
  const said = STARTS.exec(words)?.[0] || '';
  // "Monday 1/4/2027" can only be the American way round
  const dates = [monthFirst, !monthFirst].map((way) => readDate(said, way, today));
  const date = named && (dates.find((d) => d && dayjs(d).day() === weekdayOf(named[0])) || dates[0]);
  const rest = words.slice(said.length).replace(BETWEEN, '').replace(/^at\s+/i, '');
  const time = rest && readTime(rest);
  // anything else it says is still for the owner to read
  if (!date || time === null) return post;
  // "Monday 5 January" when the 5th is a Tuesday: the 4th, unless that has passed
  const near = dayjs(date).add(((weekdayOf(named![0]) - dayjs(date).day() + 10) % 7) - 3, 'day');
  return { ...post, meant: date, time: post.time || time, ...(near.diff(today, 'day') > 0 && !near.isSame(date) && { onDay: near.format('YYYY-MM-DD') }) };
};

// ---------------------------------------------------------------- tables

// Cells, with quoted ones that hold commas, quotes and new lines
const cells = (text: string, between: string) => {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === between) {
      rows[rows.length - 1].push(cell);
      cell = '';
    } else if (c === '\n') {
      rows[rows.length - 1].push(cell);
      cell = '';
      rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows;
};

type Field = 'text' | 'picture' | 'when' | 'date' | 'time' | 'channels' | 'link' | 'hashtags';
const NAMES: Record<Field, string> = {
  text: 'text post posts caption captions message messages content copy words wording body description posttext postcopy postcontent',
  picture: 'image images imageurl imageurls imagelink photo photos photourl picture pictures media mediaurl mediaurls file filename video videourl',
  when: 'postingtime datetime dateandtime dateandtimeutc scheduledtime scheduledat scheduledfor scheduled schedule scheduledate scheduleddate when publishtime publishdate publishat posttime postat',
  date: 'date day postdate postingdate',
  time: 'time hour',
  channels: 'channel channels platform platforms network networks socialnetwork account accounts where profile profiles',
  link: 'link links url website weblink',
  hashtags: 'hashtag hashtags',
};
const fieldOf = (name: string) => {
  const key = name.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z]/g, '');
  return (Object.keys(NAMES) as Field[]).find((f) => NAMES[f].split(' ').includes(key));
};
const isUtc = (name: string) => /\b(utc|gmt)\b/i.test(name);
const isLink = (text: string) => /^https?:\/\/\S+$/i.test(text.trim());
const isPicture = (text: string) => /\.(jpe?g|png|webp|gif|mp4)(\?\S*)?$/i.test(text.trim());

// No names above the columns: what is in them says what they are
const guessColumns = (rows: string[][], monthFirst: boolean, today: string) => {
  const width = Math.max(...rows.map((r) => r.length));
  const fields: (Field | undefined)[] = Array(width).fill(undefined);
  let longest = { at: -1, size: 0 };
  for (let at = 0; at < width; at++) {
    const filled = rows.map((r) => (r[at] || '').trim()).filter(Boolean);
    if (!filled.length) continue;
    const most = (test: (cell: string) => unknown) => filled.filter(test).length > filled.length / 2;
    if (most((c) => readWhen(c, monthFirst, today) || readWeekday(c))) fields[at] = 'when';
    else if (most((c) => c.split(/[\s,]+/).every(isPicture))) fields[at] = 'picture';
    else if (most(isLink)) fields[at] = 'link';
    else {
      const size = filled.reduce((sum, c) => sum + c.length, 0);
      if (size > longest.size) longest = { at, size };
    }
  }
  if (longest.at >= 0) fields[longest.at] = 'text';
  return fields;
};

// a column as a spreadsheet names it
const letterOf = (at: number): string => (at > 25 ? letterOf(Math.floor(at / 26) - 1) : '') + String.fromCharCode(65 + (at % 26));

export const readTable = (table: string[][], usualMonthFirst: boolean, today: string, above: string[] = []): ReadList => {
  const filled = table.filter((r) => r.some((c) => c.trim()));
  if (!filled.length) return { posts: [], unused: [] };
  const named = filled[0].map(fieldOf);
  // the names can come again above each week, and "Post" may only count them
  const rows = filled.filter((r, i) => !i || !named.includes('text') || r.some((c, at) => c.trim() !== (filled[0][at] || '').trim()));
  if (named.filter((f) => f === 'text').length > 1) {
    named.forEach((f, at) => {
      if (f === 'text' && rows.slice(1).every((r) => /^(?:post\s*)?#?\d*$/i.test((r[at] || '').trim()))) named[at] = undefined;
    });
  }
  // "Picture" over nothing but pictures
  const onlyPictures = named.length === 1 && named[0] === 'picture' && filled.length > 1 && filled.slice(1).every((r) => isPicture(r[0]) || isLink(r[0]));
  const hasNames = named.includes('text') || new Set(named.filter(Boolean)).size > 1 || onlyPictures;
  // one 01/25/2027 says how the whole sheet writes its dates, unless another
  // can only be a day first. A post's own words don't: they aren't in a column
  // of dates, or as short as one
  const pairs = rows.flatMap((r) =>
    r.filter((c, at) => (hasNames ? named[at] === 'when' || named[at] === 'date' : c.trim().length < 30) && !readTime(c))
      .flatMap((c) => [/^\s*(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}\b/.exec(c)].filter((m) => !!m))
  );
  const monthFirst = !pairs.some((p) => Number(p![1]) > 12) && (usualMonthFirst || pairs.some((p) => Number(p![2]) > 12));
  const fields = hasNames ? named : guessColumns(rows, monthFirst, today);
  // a sheet of only pictures is fine, unless a column we don't know holds words
  const wordy = (at: number) => !/\b(?:alt|notes?|status)\b/i.test(rows[0][at] || '') && rows.slice(1).some((r) => (r[at] || '').trim().length > 30);
  if (hasNames && !fields.includes('text') && (!fields.includes('picture') || fields.some((f, at) => !f && wordy(at)))) {
    throw new ReadError('We couldn’t find your posts in this. Name the column that holds them “Post”, then try again.');
  }
  const days: OnDay[] = [];
  // which week each post is in, and whether a day isn't its date's
  const weeks = new Map<ReadPost, number>();
  let isUnsure = false;
  const weekAt = hasNames ? rows[0].findIndex((name) => /^\s*(?:week(?:\s*(?:no\.?|number|#|commencing|beginning|starting|of))?|w\/c)\s*$/i.test(name)) : -1;
  let week = '';
  const posts = (hasNames ? rows.slice(1) : rows).map((row) => {
    const post = empty();
    const lines: string[] = [];
    const after: string[] = [];
    let utc = false;
    let weekday = -1;
    week = row[weekAt]?.trim() || week;
    const number = /^\W*(?:(?:week|wk)\s*)?(\d{1,2})(?![\d/.]|st|nd|rd|th)/i.exec(week)?.[1];
    weeks.set(post, Number(number || 0));
    fields.forEach((field, at) => {
      const cell = (row[at] || '').trim();
      if (!cell) return;
      if (field === 'text') lines.push(cell);
      if (field === 'link' || field === 'hashtags') after.push(cell);
      if (field === 'picture') post.pictures.push(...cell.split(isLink(cell) || /\bhttps?:/.test(cell) ? /[\s|]+|,(?=\s*https?:)/ : /[,;|\n]+/).map((p) => p.trim()).filter(Boolean));
      if (field === 'channels') post.channels = [post.channels, cell].filter(Boolean).join(', ');
      if (field === 'when' || field === 'date' || field === 'time') {
        const when = readWhen(field === 'time' && /^\d{1,2}$/.test(cell) ? `${cell}:00` : cell, monthFirst, today);
        if (when && hasNames && isUtc(rows[0][at]) && !/T.*(Z|[+-]\d{2}:?\d{2})$/i.test(cell)) {
          // needs its day, which another column may hold
          utc = true;
        }
        const named = when ? null : readWeekday(cell);
        if (named) {
          weekday = named.weekday;
          const from = weekStart(week, monthFirst, today);
          // a week we can't make out: "w/c 4th"
          if (week && !from && !number && !named.week) post.unread = `${week} ${cell}`;
          else days.push({ post, weekday: named.weekday, week: named.week || Number(number || 0), from });
          post.time = named.time || post.time;
        } else if (!when) post.unread = [post.unread, cell].filter(Boolean).join(' ');
        else {
          post.date = when.date || post.date;
          post.time = when.time || post.time;
        }
      }
    });
    // "Monday" in one column and Tuesday's date in another
    const wrong = post.date && weekday >= 0 && dayjs(post.date).day() !== weekday;
    if (utc && post.time) {
      const own = post.date ? ownClock(`${post.date}T${post.time}:00Z`) : null;
      if (own) Object.assign(post, own);
      else Object.assign(post, { time: '', unread: `${post.time} UTC` });
    }
    if (wrong) {
      Object.assign(post, { unread: [disagree(weekday, post.date, today), post.unread].filter(Boolean).join(' '), date: '' });
      isUnsure = true;
      if (days[days.length - 1]?.post === post) days.pop();
    }
    const words = lines.join('\n\n');
    post.text = tidy([words, ...after.filter((a) => !words.includes(a))].filter(Boolean).join('\n\n'));
    return post;
  });
  const isDay = new Map(days.map((d) => [d.post, d]));
  // a post with a date of its own says how far the list has got
  const inOrder = posts.flatMap((post) => isDay.get(post) || (post.date ? { post, weekday: -1, week: weeks.get(post) } : []));
  // after a day that can't be right, nobody can say which Wednesday comes next
  if (isUnsure) inOrder.filter((d) => !d.post.date).forEach((d) => (d.post.unread = [dayjs(today).day(d.weekday).format('dddd'), d.post.unread].filter(Boolean).join(' ')));
  else {
    setDates(inOrder, today);
    startSooner(inOrder, posts, [...above, ...table.flat()], today);
  }
  return {
    posts: posts.filter((p) => p.text || p.pictures.length).map((p) => settle(p, monthFirst, today)),
    unused: Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, at) => at)
      .filter((at) => !fields[at] && (at !== weekAt || !days.length) && rows.some((r) => r[at]?.trim()))
      .map((at) => (hasNames && rows[0][at]?.trim()) || letterOf(at)),
  };
};

// ---------------------------------------------------------------- lists

// a line of markdown that is all heading
const HEADING = /^(?:#{1,6}\s+\S|(?:\d{1,3}[.)]\s+)?\*\*[^*]+\*\*:?\s*$)/;
const DASHES = /^\s*(?:-{3,}|\*{3,}|_{3,}|={3,}|—{2,})\s*$/;
const NUMBER =
  /^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:(?:post|day|week|caption)\s*#?\s*(\d{1,3})(?:\*\*)?\s*(?:[.):\-–—]|$)|(\d{1,3})\s*[.)](?=\s))(?:\*\*)?\s*/i;

// What an assistant or a document leaves around the words
const tidy = (text: string) => {
  return text
    .replace(/\r/g, '')
    .replace(/\*\*([^*\s](?:[^*\n]*[^*\s])?)\*\*/g, '$1')
    .replace(/^#{1,6}[ \t]+/gm, '')
    .split('\n').map((l) => l.trimEnd()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};
const unquoted = (words: string) => /^["“]([^"“”]*)["”]$/.exec(words)?.[1].trim() ?? words;

const numberedAt = (lines: string[]) => {
  const at: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const found = NUMBER.exec(lines[i]);
    if (!found) continue;
    // 1, 2, 3 all the way down: a list inside a post starts again at 1
    if (Number(found[1] || found[2]) !== at.length + 1) return [];
    at.push(i);
  }
  return at.length > 1 && !lines.slice(0, at[0]).some((l) => l.trim()) ? at : [];
};

// "### Monday – Meet the team", "**Tuesday, 9am:** Soup today": the day a line
// starts with, and what is left of it. "Monday, Tuesday and Friday", "Monday 9am
// to 5pm" and "Friday-night specials" are somebody's words.
const ICONS = /^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u;
const BETWEEN = /^(?:[\s:,|()–—-]|\p{Extended_Pictographic}|\uFE0F|\u200D)+/u;
const DAY = new RegExp(`^(${DAY_NAME})\\b(.*)$`, 'i');
const RANGE = new RegExp(`^\\s*(?:[-–—&/+,]|to\\b|and\\b)\\s*(?:\\d|${DAY_NAME}\\b)`, 'i');
const DATES = new RegExp(`^\\s*(?:[-–—&/+,]|to\\b|and\\b|until\\b)\\s*(?:${DAY_NAME}\\b|\\d{1,2}${ORDINAL}\\s+${MONTH}\\b|${MONTH}\\s+\\d|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d|\\d{1,2}\\s*(?:$|[),]))`, 'i');
const headOf = (line: string, monthFirst: boolean, today: string) => {
  const bare = line.trim().replace(/^#{1,6}\s*/, '').replace(/^\d{1,3}[.)]\s+/, '').replace(/\*\*/g, '').replace(ICONS, '')
    .replace(/^(?:post|day|week)\s*\d{1,3}\s*[:.,(–—-]?\s*/i, '');
  const found = DAY.exec(bare);
  // "29 December: Scones today."
  if (!found && !STARTS.test(bare)) return null;
  const rest = found ? found[2] : bare;
  const marked = /^(?:#|(?:\d{1,3}[.)]\s+)?[^\w*]*\*\*)/.test(line.trim());
  const head = {
    weekday: found ? weekdayOf(found[1]) : -1, date: '', time: '', words: '', unread: '',
    marked, named: !!found,
    // a heading of its own, not the start of the words
    title: marked && (/^\s*#/.test(line) || (/\*\*:?\s*$/.test(line) && line.split('**').length === 3)),
  };
  // the longest start of it that says when
  const whenIn = (words: string) => {
    for (let cut = Math.min(words.length, 40); cut > 0; cut--) {
      // never inside "12:00"
      if (cut < words.length && (!/[:,|()–—-]/.test(words[cut]) || /^\d:\d/.test(words.slice(cut - 1, cut + 2)))) continue;
      const when = readWhen(words.slice(0, cut).replace(BETWEEN, '').replace(/\s+(?:gmt|bst|uk time)$/i, ''), monthFirst, today);
      if (when) return { ...when, words: words.slice(cut) };
    }
    return null;
  };
  let when = whenIn(rest);
  // "Monday, 28 December – 9:00am"
  const later = when?.date && !when.time ? whenIn(when.words) : null;
  if (when && later && !later.date) when = { ...later, date: when.date };
  if (when) {
    if ((when.time && RANGE.test(when.words)) || (when.date && DATES.test(when.words))) return null;
    // "5 January sale" is somebody's words
    if (!found && (!when.date || !(later && !later.date) && !/^\s*(?:$|[:|)–—]|-\s)/.test(when.words))) return null;
    const words = when.words.replace(BETWEEN, '');
    // "Monday 5 January" when the 5th is a Tuesday
    const wrong = !!found && !!when.date && dayjs(when.date).day() !== head.weekday;
    if (!found) head.weekday = dayjs(when.date).day();
    return { ...head, ...when, words, ...(wrong && { weekday: -1, date: '', unread: bare.slice(0, bare.length - when.words.length).trim() }) };
  }
  return found && /^\s*(?:$|[:|()–—]|-\s|\p{Extended_Pictographic})/u.test(rest) && !RANGE.test(rest) ? { ...head, words: rest.replace(BETWEEN, '') } : null;
};
const anyHead = (line: string) => headOf(line, false, '2024-01-01');

const WEEK = /^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:[^\w*\s]{1,4}\s)?(?:week\s+\d{1,2}(?:\s*[:(–—-].{0,60})?|(?:week (?:commencing|beginning|starting|of)|w\/c)\s.{3,40}|\d{1,2}\s*[–—-]\s*\d{1,2}\s+[a-z]{3,9}(?:\s+20\d\d)?)(?:\*\*)?\s*$/i;
// "Week 1 – Monday" is a day, "Week 1: Monday 4 – Sunday 10 January" a week
const isWeek = (line: string) => WEEK.test(line) && (!(anyHead(line)?.named || anyHead(line)?.words) || new RegExp(`\\b${DAY_NAME}\\b.*\\b${DAY_NAME}\\b`, 'i').test(line));
const headLine = (piece: string) => piece.trim().split('\n').find((l) => l.trim() && !isWeek(l)) || '';
const daysAt = (lines: string[]) => {
  const heads = lines.map((l) => (isWeek(l) ? null : anyHead(l)));
  const first = heads.find((h) => h);
  const at: number[] = [];
  // nothing but dates: "31 December: 5pm" and "1 January: closed"
  const only = lines.every((l, i) => heads[i] || !l.trim() || isWeek(l) || DASHES.test(l));
  // right under "Opening hours:", or under another date there
  let listing = false;
  lines.forEach((line, i) => {
    const h = heads[i];
    const above = (lines[i - 1] || '').trim();
    const tight = !!above && !isWeek(above) && !DASHES.test(above);
    if (h && !(
      // dates in the words of a post, such as "31 December: closed", start nothing
      (h.words && !h.marked && listing) ||
      (!h.named && (!(first!.date || first!.unread) || (h.words && tight && !first!.words && !only)))
    )) {
      at.push(i);
      listing = h.words.endsWith(':');
    } else if (!h) listing = !isWeek(line) && /:\W*$/.test(line.slice(-6));
  });
  if (at.length < 2 || lines.slice(0, at[0]).some((l) => l.trim() && !isWeek(l) && !DASHES.test(l))) return [];
  // a week's own heading goes with its first day
  return at.map((from, i) => {
    let above = from - 1;
    while (above > (at[i - 1] ?? -1) && !lines[above].trim()) above--;
    return above > (at[i - 1] ?? -1) && isWeek(lines[above]) ? above : from;
  });
};

const pieces = (text: string, split: Split) => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (split === 'one') return [text];
  if (split === 'lines') return lines.map((l) => l.replace(/^\s*[-*•–]\s+/, ''));
  if (split === 'gaps') return text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/);
  if (split === 'dashes') {
    const parts: string[][] = [[]];
    for (const line of lines) DASHES.test(line) ? parts.push([]) : parts[parts.length - 1].push(line);
    return parts.map((p) => p.join('\n'));
  }
  if (split === 'days') {
    const starts = daysAt(lines);
    const last = starts[starts.length - 1];
    // "**Bonus post**" under a line of its own after the last day
    const extra = lines.findIndex((l, i) => i > last && HEADING.test(l) && DASHES.test(lines.slice(last, i).filter((above) => above.trim()).pop() || ''));
    if (extra > 0) starts.push(extra);
    return starts.map((from, i, at) => lines.slice(from, at[i + 1]).filter((l) => !DASHES.test(l)).join('\n'));
  }
  const at = numberedAt(lines);
  // "**Post 1: Our new van**" loses its number and both pairs of stars
  const unnumbered = (line: string) => {
    const left = line.replace(NUMBER, '');
    // "Day 1 - free mince pie" can be an owner's own twelve days
    if (left.trim() && !HEADING.test(line) && /^\s*(?:day|week)/i.test(line)) return line;
    if (left.trim() && HEADING.test(line)) return `### ${left.replace(/\*\*/g, '')}`;
    return left.split('**').length % 2 ? left : left.replace(/\*\*\s*$/, '');
  };
  return at.map((from, i) => [unnumbered(lines[from]), ...lines.slice(from + 1, at[i + 1]).filter((l) => !DASHES.test(l))].join('\n'));
};
const partsOf = (text: string, split: Split) => {
  const parts = pieces(text, split).filter((p) => tidy(p));
  if (split !== 'gaps') return parts;
  // "Hashtags: #hove" in a paragraph of its own belongs to the post above
  return parts.reduce<string[]>((all, p) => {
    if (all.length && isTheirs(labelOf(p.split('\n')[0]))) all[all.length - 1] += `\n\n${p}`;
    else all.push(p);
    return all;
  }, []);
};

// "**Image idea:** Sam by the van": a line that says what it is
type Label = 'words' | 'also' | 'tags' | 'aside' | 'maybe' | 'about' | 'when' | 'time' | 'where' | 'platform';
const PLATFORM = /^(?:facebook|instagram|linkedin|threads|bluesky|x|google)\b/i;
const ONLY_PLATFORMS = /^(?:(?:facebook|instagram|linkedin|threads|bluesky|x)(?:\s*(?:,|&|\+|\/|\band\b)\s*(?=\w)|(?=\s*(?:post|caption|version)?$)))+\s*(?:post|caption|version)?$/i;
const LABELS: Record<Label, RegExp> = {
  words: /^(?:(?:facebook|instagram|linkedin|threads|bluesky|x|google|social|social media) )?(?:post|caption)(?: text| copy| caption)?$/i,
  also: /^(?:call to action|cta|hook|headline)$/i,
  tags: /^(?:suggested )?hashtags?$/i,
  aside: /^(?:(?:suggested |recommended )?(?:image|photo|picture|visual|graphic|video)s? (?:idea|suggestion|prompt|concept|description)s?|suggested (?:image|photo|picture|visual|graphic|video)|alt text)$/i,
  // "Photo: Jo Smith" can be a credit
  maybe: /^(?:image|visual|graphic|photo|picture|video)$/i,
  about: /^(?:goal|objective|purpose|theme|topic|focus|category|format|pillar|tone|content type|post type|why (?:it|this) works)$/i,
  when: /^(?:(?:best|suggested|recommended|posting|post) (?:posting )?(?:time|day|date)(?: to post)?|scheduled?(?: for)?)$/i,
  // "Date: 15 January" can be the quiz night's
  time: /^(?:time|when|(?:date|day)(?:\s*(?:&|and|\/|\+)\s*time)?)$/i,
  where: /^(?:platforms?|channels?)$/i,
  platform: /^(?:facebook|instagram|linkedin|threads|bluesky|x)$/i,
};
const labelOf = (whole: string) => {
  let line = whole.trim();
  const icon = ICONS.test(line);
  line = line.replace(ICONS, '');
  // "*Image idea: a loaf*", "[Image: a loaf]"
  if (/^(?:\*(?!\*)|_|\[|\()/.test(line) && /(?:[^*]\*|_|\]|\))$/.test(line)) line = line.slice(1, -1);
  const colon = line.indexOf(':');
  if (colon < 0 || colon > 70) return null;
  const before = line.slice(0, colon);
  const name = before.replace(/^\s*[-*•]\s+/, '').replace(/[*_]/g, '').replace(ICONS, '').replace(/\s*\(.*\)$/, '').trim();
  // "Text: 07700 900123" is an owner's, "**Text:**" isn't
  const found = before.includes('**') && /^(?:text|body|copy)$/i.test(name) ? 'words' : (Object.keys(LABELS) as Label[]).find((l) => LABELS[l].test(name));
  if (!found) return null;
  const rest = line.slice(colon + 1).replace(/^\s*[*_]+/, '').trim();
  const value = rest.split('**').length % 2 ? rest : rest.replace(/\*\*$/, '');
  if (found !== 'maybe') return { label: found, name, value };
  const sure = /^(?:image|visual|graphic)$/i.test(name) || icon || line !== whole.trim();
  return sure && !/^@|https?:/i.test(value) ? { label: 'aside' as Label, name, value } : null;
};
type Labelled = ReturnType<typeof labelOf>;
const labelsIn = (text: string) => text.split('\n').flatMap((l) => labelOf(l) || []);
// one that only an assistant writes
const isTheirs = (found: Labelled) => !!found && (found.label === 'tags' || (found.label === 'aside' && / /.test(found.name)));

// "Here’s a week of posts for your café:" and "Would you like me to write
// shorter captions?" are an assistant talking to the owner, not posts
const SOME = '(?:a|an|your|some|the|another|more|\\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)';
const OPENING = new RegExp(
  `^(?:[^.!:]{1,40}[!.,] )?(?:(?:here(?:’|')?s|here (?:is|are)|below (?:is|are)) ${SOME}\\b.*\\b(?:posts|captions|post ideas|social media|content)\\b|(?:${SOME} )?(?:more )?(?:weeks?|month|days)(?:(?:’|')s? worth)? of (?:\\w+ ){0,3}(?:posts|captions)\\b)`, 'i'
);
const isOpening = (line: string) =>
  OPENING.test(line) && !OWNERS.test(line) && !/\b(?:we|our|us)\b/i.test(line) && (/\bfor (?:you|your)\b/i.test(line) || /(?::|\p{Extended_Pictographic}\uFE0F?)$/u.test(line));
const ASKING = '(?:would|do) you (?:like|want|need)|want me to|shall i|let me know|feel free to|happy to|i(?:(?:’|\')ll| can| could|(?:’|\')d be happy to)|(?:just )?(?:tell|send|give) me|if you\\b.*\\bi(?:(?:’|\')ll| can| could)';
const ABOUT = 'posts?|captions?|versions?|hashtags?|(?:photo|image|picture) ideas?|(?:next|another|following)\\b.*\\b(?:weeks?|month)|tone|images?|content|changes|different|adjust|tweak|edit|customi[sz]e|personali[sz]e|tailor|swap|replace|copy|rewrite|shorter|longer|calendar|schedule|expand|which ones|(?:make|turn) (?:these|them)|write';
// on its own, with none of an assistant's marks on the list
const CLOSING = new RegExp(
  '^(?:(?:(?:would|do) you (?:like|want) me to|want me to|shall i)\\s+(?:\\w+\\s+)?(?:(?:write|turn|rewrite|make|draft|create|adapt|tailor|suggest|add|plan)\\b.*\\b(?:posts?|captions?|versions?|hashtags?|content|(?:photo|image|picture) ideas?)\\b' +
    '|(?:do|write|plan|draft|create)\\s+(?:the next|next|another|the following)\\b.*\\b(?:weeks?|month)\\b)' +
    '|let me know if you(?:(?:’|\')d| would)? (?:want|like|need) (?:any |to make any )?(?:changes|tweaks|edits)\\W*$)', 'i'
);
// said only of a list that is an assistant's anyway
const AFTERWARDS = new RegExp(
  `^(?:(?:enjoy|perfect|great|done)[!.]\\s*)?(?:(?:(?:${ASKING})\\b.*\\b(?:me|i|more|another)\\b.*\\b(?:more|another|these|them)|(?:${ASKING}|these (?:posts|captions|are|should|will)|i(?:’|')ve|just (?:replace|swap|add)|remember to)\\b.*\\b(?:${ABOUT}|want more|like more|some (?:more|for))\\b)|you can (?:post|share|schedule|copy) (?:these|them)\\b|good luck\\b|happy posting|(?:i )?hope (?:this|these) helps?)`, 'i'
);
// "I can replace fence posts from £40": the business talking to its customers
const OWNERS = /£|\bcall (?!to action)|\b(?:ring|book|message|dm) (?:me|us|now|today|your)\b|\bshare this\b|\bpost (?:it )?(?:out|anywhere|to you)\b/i;
const TIPS = /^(?:#{1,6}\s*)?(?:\*\*)?[^\w*#]*(?:\*\*)?(?:(?:quick |pro |posting |bonus )*tips?(?: for\b.*| to\b.*)?|(?:a few )?notes?|next steps|why (?:this|these) works?)\s*(?:\*\*)?\s*(?::|$)/im;

// Whether an assistant wrote this list. Only then does anything but the split
// change the words: an owner's own go as they were typed.
// "Tip: bleed your radiators" can be the post's own
const ADVICE = /\b(?:posts?|posting|captions?|hashtags?|stock|engagement|followers|audience|algorithm|perform|brackets|details|comments|adjust|replace|swap|personali[sz]e|tweak|your customers|each one|with your own|booking link|photos?|images?|videos?|reels?|schedul\w+)\b/i;
const isTips = (p: string) => {
  const [first, ...rest] = p.split('\n');
  return TIPS.test(first) && (/^[^:]*:?\W*$/.test(first) || ADVICE.test([first, ...rest].join(' ').replace(/^[^:]*:/, '')) || /^\W*(?:why|next steps)|\bpost/i.test(first));
};
const isAssistants = (text: string) =>
  text.split('\n').filter((l) => HEADING.test(l) || /^\s*post\s*#?\s*\d{1,3}\s*:?\s*$/i.test(l) || anyHead(l)?.marked).length > 1 ||
  labelsIn(text).filter((l) => isTheirs(l) || /caption/i.test(l.name)).length > 1;

const withoutTalk = (pasted: string) => {
  const parts = pasted.replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/);
  const said: string[] = [];
  const opens = parts.length > 1 && parts[0].length < 400 && !parts[0].includes('\n') && isOpening(tidy(parts[0]));
  const theirs = opens || isAssistants(pasted);
  const top = (p: string) => p.split('\n').find((l) => l.trim() && !isWeek(l) && !DASHES.test(l)) || '';
  // a day or a number over each post
  const starts = parts.map((p) => !!anyHead(top(p)) || NUMBER.test(top(p)));
  const [first, last] = theirs && starts.filter(Boolean).length > 1 ? [starts.indexOf(true), starts.lastIndexOf(true)] : [opens ? 1 : 0, 0];
  let end = parts.length;
  const tips = parts.findIndex((p, i) => theirs && i > last && i > 0 && isTips(p));
  if (tips > 0) end = tips;
  // lines of dashes between the posts, and one more before the assistant's last words
  const ruledOff = parts.findIndex((p, i) => i > last && i < end && DASHES.test(p));
  const isRuled = last > first && parts.filter((p, i) => i > first && i < last && DASHES.test(p)).length >= starts.filter(Boolean).length - 1;
  if (isRuled && ruledOff > 0 && !HEADING.test(parts[ruledOff + 1] || '')) end = Math.min(end, ruledOff);
  const isLast = (p: string) => DASHES.test(p) || CLOSING.test(tidy(p)) || (theirs && !OWNERS.test(p) && AFTERWARDS.test(tidy(p).replace(/\n/g, ' ')));
  while (end > Math.max(first, last) + 1 && isLast(parts[end - 1].replace(/^\s*-{3,}\s*\n/, ''))) end--;
  // the heading of the first week stays with it
  const opening = parts.slice(0, first);
  const kept = opening.filter((p) => isWeek(p.trim()));
  said.push(...[...opening.filter((p) => !kept.includes(p)), ...parts.slice(end)].flatMap((p) => tidy(p.split('\n').filter((l) => !DASHES.test(l) && !/^\s*```/.test(l)).join('\n')) || []));
  return { text: said.length ? [...kept, ...parts.slice(first, end)].join('\n\n') : pasted, said, theirs };
};

// One post out of an assistant's piece: its day, its labels and its headings
// go, and the card says which lines were left out
const readTheirs = (piece: string, byDay: boolean, monthFirst: boolean, today: string): OnDay => {
  const post = empty();
  const aside: string[] = [];
  let weekday = -1;
  let lines = piece.trim().split('\n');
  if (isWeek(lines[0])) {
    // "Week 2: Getting to know you"
    if (/\d\s*[:–—-]/.test(lines[0]) && !weekStart(lines[0], monthFirst, today)) aside.push(tidy(lines[0]));
    lines = lines.slice(1).join('\n').trim().split('\n');
  }
  const read = (value: string) => {
    const when = readWhen(value, monthFirst, today);
    const day = when ? null : readWeekday(value);
    if (day && weekday < 0) weekday = day.weekday;
    if (when || day) Object.assign(post, { date: when?.date || post.date, time: (when || day)!.time || post.time });
    return !!(when || day);
  };
  // "Facebook" over the words is where they go, "4 January – New year" also when
  const title = (words: string) => {
    if (ONLY_PLATFORMS.test(words)) post.channels = words.replace(/\s*(?:post|caption|version)$/i, '').split(/\s*(?:,|&|\+|\/|\band\b)\s*/i).join(', ');
    else if (!read(words)) {
      const [, first, more] = /^(.{3,30}?)\s+[–—-]\s+(.+)$/.exec(words) || [];
      if (first && read(first)) aside.push(more);
      else if (new RegExp(`^${DAY_NAME}\\s+\\d`, 'i').test(words)) post.unread = words;
      else aside.push(words);
    }
  };
  const head = byDay ? headOf(lines[0], monthFirst, today) : null;
  if (head) {
    Object.assign(post, { date: head.date, time: head.time, unread: head.unread });
    weekday = head.weekday;
    const isTitle = head.title && lines.slice(1).some((l) => l.trim());
    if (isTitle && head.words) title(tidy(head.words).replace(/^\((.*)\)$/, '$1').replace(/^([^(]*)\)$/, '$1'));
    lines = [isTitle ? '' : head.words, ...lines.slice(1)];
  }
  // "### Quick tip" over the words says what they are about
  if (/^\s*#{1,6}\s/.test(lines[0]) && lines.slice(1).some((l) => l.trim())) title(tidy(lines.shift()!));
  const labelled = lines.filter((l) => labelOf(l)?.label === 'words').length === 1;
  let kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const found = labelOf(lines[i]);
    // these say something of the post itself unless its words have a label too
    const isOwn = found?.label === 'about' || found?.label === 'time' ? !labelled && kept.some((l) => l.trim()) : found?.label === 'platform';
    if (!found || isOwn || (found.label === 'words' && !labelled)) {
      kept.push(lines[i]);
      continue;
    }
    let { value } = found;
    if (!value && found.label !== 'words' && found.label !== 'tags') {
      // it can be on a line below
      const next = lines.findIndex((l, at) => at > i && l.trim());
      if (next > 0 && !labelOf(lines[next])) [value, i] = [lines[next].trim(), next];
    }
    value = tidy(value);
    if (found.label === 'aside' || found.label === 'about') aside.push(value && `${found.name}: ${value}`);
    else if (found.label === 'where') post.channels = value;
    else if (found.label === 'when' || found.label === 'time') {
      if (!read(value) && (!post.time || (found.label === 'time' && !/^time$/i.test(found.name)))) post.unread = value;
    } else {
      // one line above it is what the post is about
      const above = kept.filter((l) => l.trim());
      if (found.label === 'words' && above.length === 1 && above[0].length < 100) {
        aside.push(tidy(above[0]).replace(/^(?:day|week)\s*\d{1,3}\s*[:.)–—-]\s*/i, ''));
        kept = [];
      }
      if (found.label === 'words' && PLATFORM.test(found.name)) post.channels = PLATFORM.exec(found.name)![0];
      kept.push(value);
    }
  }
  const [first, ...rest] = tidy(kept.join('\n')).split('\n');
  const isWhen = rest.length > 0 && read(first.replace(ICONS, '').replace(/[:\-–—]\s*$/, ''));
  post.text = unquoted(tidy((isWhen ? rest : [first, ...rest]).join('\n')))
    .replace(/^(?:day|week)\s*\d{1,3}\s*[:.)–—-]\s*/i, '')
    .replace(/^["“]([^"“”]*)["”]\s*((?:#[\p{L}\p{N}_]+\s*)*)$/u, (_, words, tags) => [words, tags.trim()].filter(Boolean).join('\n\n'));
  post.aside = aside.filter(Boolean).join('. ');
  // "Day: Monday" and "Date: 5 January" when the 5th is a Tuesday
  if (post.date && weekday >= 0 && dayjs(post.date).day() !== weekday) {
    Object.assign(post, { date: '', unread: disagree(weekday, post.date, today) });
    weekday = -1;
  }
  return { post, weekday };
};

// One of an owner's own: only a first line that is nothing but a day or a time
// goes. Whether "Monday:" can go from every post is for the whole list to say.
const readOwn = (piece: string, byDay: boolean, monthFirst: boolean, today: string): OnDay => {
  const post = { ...empty(), text: tidy(piece) };
  const [first, ...rest] = post.text.split('\n');
  const alone = first.replace(/[:\-–—]\s*$/, '');
  const when = rest.length ? readWhen(alone, monthFirst, today) : null;
  const head = headOf(first, monthFirst, today);
  if (head?.unread && !head.words && rest.length) return { post: { ...post, time: head.time, unread: head.unread, text: rest.join('\n').trim() }, weekday: -1 };
  if (head?.date && !head.words && rest.length) return { post: { ...post, date: head.date, time: head.time, text: rest.join('\n').trim() }, weekday: byDay ? head.weekday : -1 };
  if (when) return { post: { ...post, ...when, text: rest.join('\n').trim() }, weekday: when.date && head && byDay ? head.weekday : -1 };
  // "29 December: Scones today.", where every post starts with its date
  if (byDay && head && (head.date || head.unread)) {
    const said = first.slice(0, first.length - head.words.length).replace(/[\s:|)–—-]+$/, '');
    const text = [head.words, ...rest].join('\n').trim();
    // "31 December: 12:00" may be all of the words
    if (!text) return { post: { ...post, unread: said, meant: head.date }, weekday: -1 };
    return { post: { ...post, date: head.date, time: head.time, unread: head.unread, text, aside: said }, weekday: head.weekday };
  }
  const day = rest.length && head && byDay ? readWeekday(alone) : null;
  if (day) return { post: { ...post, time: day.time, text: rest.join('\n').trim() }, weekday: day.weekday };
  return { post, weekday: head && byDay && !head.date && !head.time ? head.weekday : -1 };
};

// "Monday: New week, hot coffee": the day can go when each post is on its own
// day and no line inside one starts with another. "Monday: closed" and
// "Tuesday: 9 till 5" are a list's own words
const ON_DAY = new RegExp(`^\\s*(?:[-*•]\\s+)?(${DAY_NAME})\\s*:\\s*(?=\\S)`, 'i');
const ANY_DAY = new RegExp(`^\\s*(?:[-*•]\\s+)?${DAY_NAME}\\b`, 'i');
const SHUT = /^(?:we(?:(?:’|')re| are) )?(?:closed|shut)\b|^\d{1,2}(?:[:.]\d\d)?\s*(?:am|pm)?\s*(?:[-–—]|to\b|(?:un)?till?\b)\s*(?:\d|noon|late|midnight)/i;
const HOURS = /^(?:\d{1,2}(?:[:.]\d\d)?(?:am|pm)?|am|pm|we(?:’|')re|we|are|open|closed|shut|from|to|(?:un)?till?|and|for|all|day|late|early|noon|midnight|kitchen|bar|shop|breakfast|lunch|dinner|by|appointment|only|as|usual|normal|hours)[.!]?$/i;
const isHours = (text: string) => SHUT.test(text) || (/\d|open|closed|shut/i.test(text) && text.trim().split(/[\s,;&/–—-]+/).every((w) => HOURS.test(w)));
const isOnItsDay = ({ text, date }: ReadPost) => {
  const [first, ...rest] = text.split('\n');
  const day = ON_DAY.exec(first);
  if (!date || rest.some((l) => ANY_DAY.test(l)) || isHours(text.replace(ON_DAY, ''))) return false;
  return day ? weekdayOf(day[1]) === dayjs(date).day() : !anyHead(first);
};

// The ways this text can be split into more than one post, likeliest first
export const splitsOf = (pasted: string): Split[] => {
  const { text, theirs } = withoutTalk(pasted);
  const many = (way: Split) => partsOf(text, way).length;
  const ways = (['dashes', 'numbers', 'gaps', 'lines'] as Split[]).filter((way) => many(way) > 1);
  // "**Post 1**" over each, and lines of dashes only between them
  if (ways[0] === 'dashes' && ways[1] === 'numbers' && many('numbers') >= many('dashes')) ways.splice(0, 2, 'numbers', 'dashes');
  const days = partsOf(text, 'days');
  if (days.length) {
    // first when an assistant's, or when each day is a line of its own
    // or a date of its own, with nothing between them that starts without one
    const heads = days.map((d) => anyHead(headLine(d)));
    const sure =
      theirs || heads.every((h) => h?.words === '') ||
      (heads.every((h) => h?.date || h?.unread) && partsOf(text, 'gaps').every((p) => !headLine(p) || anyHead(headLine(p))));
    const more = (['dashes', 'numbers'] as Split[]).filter((way) => many(way) > days.length);
    ways.splice(sure ? more.length : ways.filter((w) => w !== 'lines').length, 0, 'days');
  }
  return text.trim() ? [...ways, 'one'] : [];
};

export const readPieces = (pasted: string, split: Split, usualMonthFirst: boolean, today: string): ReadList => {
  // one 01/25/2027 says how the whole list writes its dates
  const pairs = [...pasted.matchAll(/^[^\w\n]{0,6}(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}\b/gm)];
  const monthFirst = !pairs.some((p) => Number(p[1]) > 12) && (usualMonthFirst || pairs.some((p) => Number(p[2]) > 12));
  // one post out of a list that could be more is all of it
  const whole = split === 'one' && splitsOf(pasted).length > 1;
  const talk = withoutTalk(pasted);
  const theirs = talk.theirs && !whole;
  const text = whole ? pasted : theirs ? talk.text.replace(/^[ \t]*>[ \t]?/gm, '').replace(/^[ \t]*```.*$/gm, '') : talk.text;
  const parts = partsOf(text, split).flatMap((p) => {
    // a Facebook caption and an Instagram one are two posts
    const lines = p.split('\n');
    const isEach = (found: Labelled) => !!found && !/^(?:@|https?:)\S+$/i.test(found.value) && (found.label === 'platform' || (found.label === 'words' && PLATFORM.test(found.name)));
    const at = theirs ? lines.flatMap((l, i) => (isEach(labelOf(l)) ? [i] : [])) : [];
    // one right under the day says where the words go. Lower down it can be
    // the post's own, such as where else to find the business
    const isTop = (l: string) => !l.trim() || isWeek(l) || /^\s*#{1,6}\s/.test(l) || anyHead(l)?.title || anyHead(l)?.words === '';
    const isOver = at.length === 1 && lines.slice(0, at[0]).every(isTop) && !lines.some((l) => labelOf(l)?.label === 'words');
    if (at.length < 2 && !isOver) return [p];
    return at.map((from, i) => {
      const { name, value } = labelOf(lines[from])!;
      return [...lines.slice(0, at[0]), `${PLATFORM.exec(name)![0]} post: ${value}`, ...lines.slice(from + 1, at[i + 1])].join('\n');
    });
  });
  const byDay = split === 'days' || (parts.length > 1 && parts.every((p) => headOf(headLine(p), monthFirst, today)));
  let heading = '';
  let week = 0;
  let last = 0;
  let yearEnd = 0;
  const read = parts.map((p) => {
    const top = p.trim().split('\n')[0];
    // "Week 3" after "Week 1", but "Week 1" after "Week 53" is the next one
    if (isWeek(top) && top !== heading) {
      const number = Number(new RegExp(`^\\W*${WEEK_NUMBER}`, 'i').exec(top)?.[1] || 0);
      // a new year counts on from the last week of the old one
      if (number && number < last && last >= 52) yearEnd = week;
      [heading, week, last] = [top, Math.max(week + 1, yearEnd + number), number || last];
    }
    const named = Number(/^\W*week\s+(\d{1,2})\b/i.exec(headLine(p))?.[1] || 0);
    const own = theirs || !heading || !isWeek(top) ? p : p.trim().split('\n').slice(1).join('\n');
    const day = (theirs ? readTheirs : readOwn)(own, byDay, monthFirst, today);
    const from = heading ? weekStart(heading, monthFirst, today) : undefined;
    // "Week 2: 5 January" over a post with no day of its own
    if (from && !byDay && isWeek(top) && !day.post.date && !day.post.unread && day.weekday < 0) Object.assign(day.post, { unread: dayjs(from).format('D MMMM'), meant: from });
    return { ...day, week: named || week, from };
  });
  // "Saturday 9 January: Craft fair" says when the fair is, and then so may the others
  const dated = theirs || !parts.some((p, i) => byDay && !read[i].post.date && headOf(headLine(p), monthFirst, today)?.date);
  // a post with a date of its own says how far the list has got
  const onDays = read.filter((r) => r.weekday >= 0 || r.post.date);
  // after a day that can't be right, nobody can say which Wednesday comes next
  if (byDay && parts.some((p) => headOf(headLine(p), monthFirst, today)?.unread)) onDays.filter((r) => !r.post.date).forEach((r) => (r.post.unread = dayjs(today).day(r.weekday).format('dddd')));
  else if (dated) {
    setDates(onDays, today);
    startSooner(onDays, read.map((r) => r.post), pasted.split('\n'), today);
  }
  // the day is when it goes out, as a date is
  if (!theirs && byDay && read.every((r) => isOnItsDay(r.post))) {
    read.forEach(({ post }) => {
      const day = ON_DAY.exec(post.text);
      if (day) Object.assign(post, { aside: day[1], text: post.text.replace(ON_DAY, '') });
    });
  }
  // "2 January: back open", more than once among posts without a date: only the
  // owner knows whether that is when it goes
  const heads = byDay ? [] : parts.map((p) => headOf(headLine(p), monthFirst, today));
  if (heads.filter((h) => h?.words && (h.date || h.unread)).length > 1) {
    heads.forEach((h, i) => {
      const { post } = read[i];
      if (h?.words && (h.date || h.unread) && !post.date && !post.unread) {
        Object.assign(post, { unread: h.unread || dayjs(h.date).format('D MMMM'), time: h.time, ...(h.date && { meant: h.date }) });
      }
    });
  }
  // lines that came to nothing but what was left out go with the post above
  const posts = read.reduce<ReadPost[]>((all, { post }) => {
    if (post.text || !all.length) all.push(post);
    else if (post.aside) all[all.length - 1].aside = [all[all.length - 1].aside, post.aside].filter(Boolean).join('. ');
    return all;
  }, []);
  return { posts: posts.filter((p) => p.text).map((p) => settle(p, monthFirst, today)), unused: [], said: whole ? [] : talk.said };
};

// Cells copied from a spreadsheet arrive with tabs between them, a table from
// an assistant with lines. One without a column of posts is part of a post.
const isRule = (line: string) => /^[\s|:-]+$/.test(line);
const ruled = (text: string) => {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 1 && l.startsWith('|') && l.endsWith('|'));
  const rows = lines.filter((l) => !isRule(l)).map((l) => l.slice(1, -1).split(/(?<!\\)\|/).map((c) => tidy(c.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n'))));
  return lines.some(isRule) && rows[0]?.map(fieldOf).includes('text') ? rows : null;
};
export const isCells = (text: string) => {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  return !!ruled(text) || (lines.length > 0 && lines.filter((l) => l.includes('\t')).length > lines.length / 2);
};
export const readCells = (text: string, monthFirst: boolean, today: string): ReadList => {
  const table = ruled(text);
  if (!table) return readTable(cells(text.replace(/\r\n?/g, '\n'), '\t'), monthFirst, today);
  const around = text.split(/\r?\n/).filter((l) => !/^\s*\|.*\|\s*$/.test(l) && !DASHES.test(l)).join('\n').split(/\n[ \t]*\n+/).map(tidy).filter(Boolean);
  return { ...readTable(table, monthFirst, today, text.slice(0, text.indexOf('|')).split('\n')), said: around };
};

export const readSeparated = (text: string, monthFirst: boolean, today: string) => {
  const plain = text.replace(/\r\n?/g, '\n');
  // Excel's own first line, which names what is between the cells
  const told = /^\s*"?sep=(.)"?[^\n]*\n/i.exec(plain);
  const outside = (plain.split('\n').find((l) => l.trim()) || '').replace(/"[^"]*"?/g, '');
  const likeliest = [',', ';', '\t'].map((c) => ({ c, n: outside.split(c).length })).sort((a, b) => b.n - a.n)[0].c;
  if (told) return readTable(cells(plain.slice(told[0].length), told[1]), monthFirst, today);
  return readTable(cells(plain, likeliest), monthFirst, today);
};

// ---------------------------------------------------------------- files

const decode = (bytes: Uint8Array) => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Excel on Windows, "CSV (comma delimited)"
    return new TextDecoder('windows-1252').decode(bytes);
  }
};

const TOO_LARGE = 'This spreadsheet is too large. Keep the posts in a sheet of their own and try again.';
const DAMAGED = 'We couldn’t open this file. Save it again, or copy the cells and paste them here.';

// The files inside a zip, by name
const unzip = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new ReadError(DAMAGED);
  const files = new Map<string, () => Promise<string>>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const [method, size, full] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint32(at + 24, true)];
    const [name, extra, comment] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true)];
    const local = view.getUint32(at + 42, true);
    files.set(decode(bytes.subarray(at + 46, at + 46 + name)), async () => {
      if (full > MOST_UNZIPPED) throw new ReadError(TOO_LARGE);
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.slice(from, from + size);
      if (!method) return decode(data);
      const packed = new ReadableStream<BufferSource>({
        start(stream) {
          stream.enqueue(data);
          stream.close();
        },
      });
      // counted as it comes: the size a file gives for itself can be wrong
      const decoder = new TextDecoder();
      let text = '';
      let length = 0;
      const reader = packed.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
        length += piece.value.length;
        if (length > MOST_UNZIPPED) {
          void reader.cancel();
          throw new ReadError(TOO_LARGE);
        }
        text += decoder.decode(piece.value, { stream: true });
      }
      return text + decoder.decode();
    });
    at += 46 + name + extra + comment;
  }
  return files;
};

const xml = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
const all = (from: Document | Element, name: string) => Array.from(from.getElementsByTagNameNS('*', name));
// a cell's words, without the reading aids of Japanese text
const words = (cell: Element) => all(cell, 't').filter((t) => (t.parentNode as Element)?.localName !== 'rPh').map((t) => t.textContent || '').join('');

// Dates are stored as days since 1900 (or 1904), and only their style says so
const DATE_STYLES = [14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47];
const asDate = (value: number, since1904: boolean) => {
  const minutes = Math.round(value * 1440);
  const start = since1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const at = new Date(start + minutes * 60000).toISOString();
  if (value < 1) return at.slice(11, 16);
  return minutes % 1440 ? `${at.slice(0, 10)} ${at.slice(11, 16)}` : at.slice(0, 10);
};
const columnOf = (ref: string) => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

const readWorkbook = async (files: Map<string, () => Promise<string>>) => {
  const open = async (name: string) => (files.has(name) ? xml(await files.get(name)!()) : null);
  const [book, links, styles, strings] = [
    await open('xl/workbook.xml'), await open('xl/_rels/workbook.xml.rels'), await open('xl/styles.xml'), await open('xl/sharedStrings.xml'),
  ];
  const shared = strings ? all(strings, 'si').map(words) : [];
  const codes = new Map(styles ? all(styles, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') || '']) : []);
  const looks = styles && all(styles, 'cellXfs')[0] ? all(all(styles, 'cellXfs')[0], 'xf').map((x) => Number(x.getAttribute('numFmtId'))) : [];
  const isDate = (style: number) => {
    const code = codes.get(looks[style]);
    return code === undefined ? DATE_STYLES.includes(looks[style]) : /[ymdhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));
  };
  const since1904 = /^(1|true)$/.test((book && all(book, 'workbookPr')[0]?.getAttribute('date1904')) || '');
  const tables: { name: string; table: string[][] }[] = [];
  for (const sheet of book ? all(book, 'sheet') : []) {
    if (/hidden/i.test(sheet.getAttribute('state') || '')) continue;
    const id = Array.from(sheet.attributes).find((a) => a.localName === 'id')?.value;
    const target = links ? all(links, 'Relationship').find((r) => r.getAttribute('Id') === id)?.getAttribute('Target') : null;
    if (!target) continue;
    const page = await open(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const table = (page ? all(page, 'row') : []).map((row) => {
      const line: string[] = [];
      for (const cell of all(row, 'c')) {
        const at = cell.getAttribute('r') ? columnOf(cell.getAttribute('r')!) : line.length;
        const type = cell.getAttribute('t');
        const value = all(cell, 'v')[0]?.textContent || '';
        line[at] =
          type === 's' ? shared[Number(value)] || ''
          : type === 'inlineStr' ? words(cell)
          : type === 'e' ? ''
          : (!type || type === 'n') && value && isDate(Number(cell.getAttribute('s') || 0)) ? asDate(Number(value), since1904)
          : value;
      }
      return Array.from(line, (c) => c || '');
    });
    const rows = table.filter((r) => r.some((c) => c.trim()));
    if (rows.length) tables.push({ name: sheet.getAttribute('name') || '', table: rows });
  }
  return tables;
};

// The table in a file, or the words of a plain text one
export const readFile = async (file: File, monthFirst: boolean, today: string): Promise<ReadList | { text: string }> => {
  if (file.size > MOST_BYTES) throw new ReadError('This file is too large. Keep the posts in a file of their own, without pictures in it.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...codes: number[]) => codes.every((c, i) => bytes[i] === c);
  if (starts(0x50, 0x4b)) {
    const files = unzip(bytes);
    const holds = (part: string) => [...files.keys()].some((name) => name.startsWith(part));
    if (holds('word/')) throw new ReadError('This is a Word document. Copy the words and paste them here instead.');
    if (holds('Index/') || holds('Index.zip')) throw new ReadError('This is a Numbers file. In Numbers, choose File, Export To, Excel, then add that file.');
    if (!files.has('xl/workbook.xml')) throw new ReadError('We can’t read posts from this file. Use a spreadsheet, or paste your posts here.');
    let tables: Awaited<ReturnType<typeof readWorkbook>>;
    try {
      tables = await readWorkbook(files);
    } catch (e) {
      throw e instanceof ReadError ? e : new ReadError(DAMAGED);
    }
    if (!tables.length) return { posts: [], unused: [] };
    // a sheet for each month has the same names above its columns
    const [first, ...others] = tables;
    const names = (rows: string[][]) => JSON.stringify(rows[0].map((c) => c.trim().toLowerCase()));
    const alike = others.filter((o) => names(o.table) === names(first.table));
    return {
      ...readTable([...first.table, ...alike.flatMap((o) => o.table.slice(1))], monthFirst, today),
      sheets: others.filter((o) => !alike.includes(o)).map((o) => o.name),
    };
  }
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new ReadError('This is an older Excel file. In Excel, save it as an Excel Workbook (.xlsx), then add that file.');
  if (starts(0x25, 0x50, 0x44, 0x46)) throw new ReadError('We can’t read posts from a PDF. Copy the words and paste them here instead.');
  const utf16 = starts(0xff, 0xfe) || starts(0xfe, 0xff);
  if (!utf16 && bytes.subarray(0, 2000).includes(0)) throw new ReadError('We can’t read posts from this file. Use a spreadsheet, or paste your posts here.');
  const text = decode(bytes).replace(/^\uFEFF/, '');
  if (!/\.(csv|tsv|tab)$/i.test(file.name) && (!isCells(text) || ruled(text))) return { text };
  return readSeparated(text, monthFirst, today);
};
