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
  // only the owner knows whether its last words are part of it, whether it is
  // a post at all, or whether the "Monday 7pm" it says is when it goes or when
  // the quiz is
  ask?: 'ending' | 'post' | 'when';
  says?: string;
  // that day stood in a column of its own, not in the words
  isBeside?: boolean;
  // its day was worked out from a "Monday" or a "Week 2"
  isWorkedOut?: boolean;
}

export interface ReadList {
  posts: ReadPost[];
  // columns that aren't part of a post
  unused: string[];
  // sheets of the same file that we left alone
  sheets?: string[];
  // what an assistant said around the posts, left out of them
  said?: string[];
  // how many rows are hidden in the spreadsheet, as a filter does
  hidden?: number;
  // or crossed out in it
  crossed?: number;
  // the day, or the error, of each row without a post
  empty?: string[];
  // what the owner should know of it before they schedule it
  checks?: string[];
  isSheet?: boolean;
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

const readTime = (whole: string) => {
  // "@ 0930", "18.30hrs"
  const text = whole.trim().replace(/^(?:at\s+|@\s*)/i, '').replace(/(\d)\s*hrs?$/i, '$1').replace(/^(\d{1,2})h([0-5]\d)?$/i, (_, h, m) => `${h}:${m || '00'}`).replace(/^(?!20[2-9]\d$)([01]\d|2[0-3])([0-5]\d)$/, '$1:$2');
  if (/^(12\s*)?(noon|midday)$/i.test(text)) return '12:00';
  // never "04.01.27"
  const parts = /^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2}(?:\.\d+)?|\.00)?\s*([ap])?\.?(?:m\.?)?$/i.exec(text);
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
  const named = /^\s*(mon|tue|wed|thu|fri|sat|sun)/i.exec(text);
  // "Monday 4th": the first 4th to come that is a Monday
  const alone = named && /^\s*[a-z]+\.?,?\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?$/i.exec(text.trim());
  if (alone) {
    // any day falls on the 29th within a few years, when only its shape matters
    const months = Array.from({ length: today === ANY_YEAR ? 48 : 3 }, (_, n) => n).map((n) => dayjs(today).startOf('month').add(n, 'month'));
    return months.map((m) => day(m.year(), m.month() + 1, Number(alone[1]))).find((d) => d && d >= today && dayjs(d).day() === weekdayOf(named[1])) || null;
  }
  const date = dateOf(text, monthFirst, today);
  // "Monday 5 January" when the 5th is a Tuesday: only the owner knows which
  return date && named && dayjs(date).day() !== weekdayOf(named[1]) ? null : date;
};
// when only the shape of a date matters
const ANY_YEAR = '2024-01-01';
// no year: the next time that day comes round, unless it has only just passed
const comes = (month: number, date: number, today: string) => {
  const year = Number(today.slice(0, 4));
  const recent = dayjs(today).subtract(1, 'month').format('YYYY-MM-DD');
  return [year - 1, year, year + 1].map((y) => day(y, month, date)).find((d) => d && d >= recent) || null;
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
  // "05/01", never "24/7"
  parts = /^(?!24\/7$)(\d{1,2})\/(\d{1,2})$/.exec(value);
  if (parts) {
    const [a, b] = [Number(parts[1]), Number(parts[2])];
    return monthFirst ? comes(a, b, today) || comes(b, a, today) : comes(b, a, today) || comes(a, b, today);
  }
  parts =
    /^(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?[\s-]+([a-z]{3,9})\.?,?(?:(?:\s+|-)(\d{4}|\d{2}))?$/i.exec(value) ||
    /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}))?$/i.exec(value);
  if (!parts) return null;
  const [date, name] = /^\d/.test(parts[1]) ? [parts[1], parts[2]] : [parts[2], parts[1]];
  const month = MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  if (!month || !dayjs(`2024-${pad(month)}-01`).format('MMMM').toLowerCase().startsWith(name.toLowerCase().replace(/^sept$/, 'sep'))) return null;
  // "4 January 1830" is half past six, not a year
  if (parts[3] && today !== ANY_YEAR && Math.abs(fullYear(parts[3]) - Number(today.slice(0, 4))) > 2) return null;
  return parts[3] ? day(fullYear(parts[3]), month, Number(date)) : comes(month, Number(date), today);
};
// one 01/25/2027 says how a whole list writes its dates, unless another can
// only be a day first
const isMonthFirst = (texts: string[], usual: boolean) => {
  const pairs = texts.flatMap((text) => {
    const parts = /^\W{0,6}(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+)?(?!24\/7\b)(\d{1,2})([-/.])(\d{1,2})(?:[-/.]\d{2,4}\b|(?![\d/.-]))/i.exec(text);
    return parts && (parts[2] === '/' || /[-/.]\d+$/.test(parts[0].slice(parts[0].indexOf(parts[2]) + 1))) ? [[Number(parts[1]), Number(parts[3])]] : [];
  });
  return !pairs.some(([first]) => first > 12) && (usual || pairs.some(([, second]) => second > 12));
};

// a time in a zone of its own, on the owner's clock
const ownClock = (iso: string) => {
  const at = newDayjs(iso);
  return at.isValid() ? { date: at.format('YYYY-MM-DD'), time: at.format('HH:mm') } : null;
};

// "05/01/2027 9am", "2027-01-05 09:00", "Tuesday 5 January at 9:30", "9am"
export const readWhen = (text: string, monthFirst: boolean, today: string) => {
  // a day alone, as many programs write it out
  const value = text.replace(/\s+/g, ' ').trim().replace(/^(\S*\d[-/.]\d+)[T ]0?0:00:00(?:\.0+)?$/, '$1');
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
  const both = /^(.+?),?(?:\s+(?:at|[|@–—-]))?\s+(@?\d{1,2}(?:[:.]\d{2}){0,2}\s*(?:[ap]\.?m?\.?|hrs?)?|(?:[01]\d|2[0-3])[0-5]\d(?:\s*hrs?)?|\d{1,2}h(?:[0-5]\d)?|noon|midday)$/i.exec(value);
  // "9am Monday 4 January"
  const turned = /^(\d{1,2}(?:[:.]\d{2})?\s*(?:[ap]\.?m\.?)?|noon|midday),?\s+(?:on\s+)?(.{4,})$/i.exec(value);
  // "04/01/2027 2030": with a year before it, the rest is a time
  const read = (day: string, hour: string) => [readDate(day, monthFirst, today), readTime(/(?:\d{4}|[-/.]\d\d)$/.test(day) ? hour.replace(/^(\d\d)(\d\d)/, '$1:$2') : hour)];
  let [first, last] = both ? read(both[1], both[2]) : [null, null];
  if (turned && !(first && last)) [first, last] = read(turned[2], turned[1]);
  return first && last ? { date: first, time: last } : null;
};

// "Monday", "Tues 9am": a day of the week, without its date
export const namesDay = (text: string) => new RegExp(`^${DAY_NAME}\\b`, 'i').test(text);
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAME = '(?:mon|tues?|wed(?:s|nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?';
const weekdayOf = (name: string) => DAYS.indexOf(name.slice(0, 3).toLowerCase());
const readWeekday = (text: string) => {
  const parts = new RegExp(`^(?:week\\s+(\\d{1,2})[\\s,:–—-]+)?(${DAY_NAME})(?:,?\\s+(.+))?$`, 'i').exec(text.trim());
  const time = parts?.[3] ? readTime(parts[3]) : '';
  return parts && time !== null ? { weekday: weekdayOf(parts[2]), time, week: Number(parts[1] || 0) } : null;
};

const weeksOn = (today: string, weeks: number) => dayjs(today).add(weeks * 7 + 1, 'day').format('YYYY-MM-DD');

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
  // the post above it, whose day is written once for both
  under?: ReadPost;
}
const setDates = (days: OnDay[], today: string) => {
  const last = new Map<string, { at: dayjs.Dayjs; week: number }>();
  const tomorrow = dayjs(today).add(1, 'day');
  let start = { at: tomorrow, week: days[0]?.week || 0 };
  for (const day of days) {
    const { post, weekday, week = 0, from, under } = day;
    day.dated = !!post.date;
    const before = last.get(post.channels) || start;
    let first = from ? dayjs(from) : before.at;
    if (!from && last.size && week > before.week) {
      first = first.add(((8 - first.day()) % 7 || 7) + (week - before.week - 1) * 7, 'day');
    }
    const at = post.date || under?.date ? dayjs(post.date || under!.date) : first.add((weekday - first.day() + 7) % 7, 'day');
    // the ones after a date that has passed are still to come
    const reached = { at: at.isBefore(tomorrow) ? tomorrow : at, week };
    if (!last.size) start = reached;
    last.set(post.channels, reached);
    if (!post.date) Object.assign(post, { date: at.format('YYYY-MM-DD'), isWorkedOut: true });
  }
};
// "Week 2 (11–17 January)", "w/c 11 January", "04/01/2027": the day a week
// starts on, which is the first date in it
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ORDINAL = '(?:st|nd|rd|th)?';
// never the hour of "4 January 10am"
const YEAR = '(?:,?\\s+(?:20)?\\d\\d(?![\\d:.]|\\s*[ap]\\.?m))?';
const RANGED = new RegExp(`^(\\d{1,2})${ORDINAL}\\s*(?:[–—-]|to)\\s*\\d{1,2}${ORDINAL}\\s+(${MONTH})\\b(${YEAR})`, 'i');
// "05/01" with nothing after it but a time or the words it is over, so never
// "1/2 price"
const SHORT = '(?!24/7\\b)\\d{1,2}/\\d{1,2}(?=\\s*(?:$|[:|(),–—-]|(?:at\\s+)?\\d{1,2}(?:[:.]?\\d\\d|h|\\s*[ap]\\.?m)))';
const STARTS = new RegExp(`^(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}-${MONTH}-\\d{2,4}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|${SHORT}|\\d{1,2}${ORDINAL}\\s+(?:of\\s+)?${MONTH}\\b${YEAR}|${MONTH}\\.?\\s+\\d{1,2}${ORDINAL}\\b${YEAR})`, 'i');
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

// "Here’s a week of posts, for the week of 11 January:"
const OVER = /\b(?:week (?:of|commencing|beginning|starting|from)|w\/c|(?:starting|beginning)(?: on| from)?|from|for(?=\s+\d{1,2}\w{0,2}\s*(?:to|[–—-])))\s+(?:the\s+)?(?=(.{3,40}))/gi;
const weekOver = (said: string[], monthFirst: boolean, today: string) => {
  for (const line of said) {
    for (const [, words] of line.matchAll(OVER)) {
      const from = weekStart(words.replace(/[\s:.,!)–—-]+$/, ''), monthFirst, today);
      if (from) return from;
    }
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

// Cells, with quoted ones that hold commas, quotes and new lines. A quote that
// isn't around the whole cell is the owner's own: "Great service" - Jo
const cells = (text: string, between: string) => {
  const rows: string[][] = [[]];
  const ends = `\\n${between.replace(/[\]\\^-]/, '\\$&')}`;
  const quoted = new RegExp(` *"([^"]*(?:""[^"]*)*)"[^\\S${ends}]*(?=[${ends}]|$)`, 'y');
  const plain = new RegExp(`[^${ends}]*`, 'y');
  for (let at = 0; at <= text.length; at++) {
    quoted.lastIndex = plain.lastIndex = at;
    const whole = quoted.exec(text);
    const cell = whole || plain.exec(text)!;
    rows[rows.length - 1].push(whole ? whole[1].replace(/""/g, '"') : cell[0]);
    at += cell[0].length;
    if (text[at] === '\n') rows.push([]);
  }
  return rows;
};

type Field = 'text' | 'picture' | 'when' | 'date' | 'time' | 'channels' | 'link' | 'hashtags';
const NAMES: Record<Field, string> = {
  text: 'text post posts caption captions message messages content copy words wording body description posttext postcopy postcontent',
  picture: 'image images imageurl imageurls imagelink photo photos photourl picture pictures media mediaurl mediaurls file filename video videourl',
  when: 'postingtime datetime dateandtime dateandtimeutc scheduledtime scheduledat scheduledfor scheduled schedule scheduledate scheduleddate scheduleddatetime scheduleddateandtime scheduledatetime scheduledateandtime timeanddate golive golivedate golivetime when publishtime publishdate publishat posttime postat',
  date: 'date day weekday dayofweek scheduledday postday postdate postingday postingdate',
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

// a tick box, as a spreadsheet keeps it
const isTickBox = (cell: string) => /^(?:true|false)$/i.test(cell.trim());

// No names above the columns: what is in them says what they are
const guessColumns = (rows: string[][], monthFirst: boolean, today: string) => {
  const width = Math.max(...rows.map((r) => r.length));
  const fields: (Field | undefined)[] = Array(width).fill(undefined);
  let longest = { at: -1, size: 0 };
  for (let at = 0; at < width; at++) {
    const filled = rows.map((r) => (r[at] || '').trim()).filter(Boolean);
    if (!filled.length) continue;
    const most = (test: (cell: string) => unknown) => filled.filter(test).length > filled.length / 2;
    if (most(isTickBox)) continue;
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

// what a spreadsheet shows where a cell went wrong
const ERROR = /^#(?:NAME\?|N\/A|DIV\/0!|GETTING_DATA|(?:REF|VALUE|NUM|NULL|SPILL|CALC|ERROR|FIELD|BLOCKED|CONNECT|BUSY|UNKNOWN|EXTERNAL|PYTHON|TIMEOUT)!)$/;
// a few words, not a date or a name
const isWords = (cell: string) => /\p{L}+\S*\s+\S*\p{L}+\S*\s+\S*\p{L}+/u.test(cell);

// crossed: the cells of a row with words crossed out in the spreadsheet, and
// those words where others stand beside them. sheetOf: which sheet a row is on
export const readTable = (table: string[][], usualMonthFirst: boolean, today: string, above: string[] = [], around: string[] = [], crossed = new Map<string[], Map<number, string>>(), sheetOf = new Map<string[], number>()): ReadList => {
  const filledRows = table.filter((r) => r.some((c) => c.trim()));
  // colour in thousands of empty cells beside the posts makes them part of it
  const width = filledRows.reduce((most, r) => Math.max(most, r.reduce((last, c, at) => (c.trim() ? at + 1 : last), 0)), 0);
  const cut = new Map(filledRows.map((r) => [r.slice(0, width), crossed.get(r)]));
  const whole = [...cut.keys()];
  const sheets = new Map(whole.map((r, i) => [r, sheetOf.get(filledRows[i])]));
  if (!whole.length) return { posts: [], unused: [] };
  // a title over the sheet, before the names of its columns
  const isNames = (r: string[]) => new Set(r.map(fieldOf).filter(Boolean)).size > 1 && r.map(fieldOf).includes('text');
  const names = whole.slice(0, 6).findIndex(isNames);
  const over = names > 0 && whole.slice(0, names).every((r) => r.filter((c) => c.trim()).length < 3 && !r.some((c) => readWhen(c, usualMonthFirst, today))) ? names : 0;
  const filled = whole.slice(over);
  const said = [...around, ...whole.slice(0, over).map((r) => r.filter((c) => c.trim()).join(' '))];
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
  // "Post?" over tick boxes holds no posts
  named.forEach((f, at) => {
    const cells = rows.slice(1).map((r) => (r[at] || '').trim()).filter(Boolean);
    if (f && cells.length && cells.every(isTickBox)) named[at] = undefined;
  });
  // a post's own words don't say how the sheet writes its dates: they aren't in
  // a column of dates, or as short as one
  const monthFirst = isMonthFirst(
    rows.flatMap((r) => r.filter((c, at) => (hasNames ? named[at] === 'when' || named[at] === 'date' : c.trim().length < 30) && !readTime(c))),
    usualMonthFirst
  );
  const fields = hasNames ? named : guessColumns(rows, monthFirst, today);
  // "Best time to post": the one other column with a time in most of its cells
  const others = hasNames && !fields.some((f) => f === 'time' || f === 'when') ? fields.flatMap((f, at) => (f ? [] : [at])) : [];
  const timed = others.filter((at) => {
    const filledIn = rows.slice(1).map((r) => (r[at] || '').trim()).filter(Boolean);
    return filledIn.filter(readTime).length > filledIn.length / 2;
  });
  if (timed.length === 1) fields[timed[0]] = 'time';
  // "Publish date" beside the "Date" of the event: one of them says when it goes
  const dated = fields.flatMap((f, at) => {
    const filledIn = f === 'when' || f === 'date' ? rows.slice(hasNames ? 1 : 0).map((r) => (r[at] || '').trim()).filter(Boolean) : [];
    return filledIn.filter((c) => readWhen(c, monthFirst, today)?.date).length > filledIn.length / 2 ? [at] : [];
  });
  const isSameDay = rows.every((r) => new Set(dated.flatMap((at) => readWhen((r[at] || '').trim(), monthFirst, today)?.date || [])).size < 2);
  const isLikely = (at: number) => (hasNames && /post|publish|schedul|go(?:es)? ?(?:live|out)/i.test(rows[0][at]) ? 0 : 2) + (fields[at] === 'when' ? 0 : 1) + (hasNames && rows[0][at].includes('(') ? 2 : 0);
  if (!isSameDay) dated.sort((a, b) => isLikely(a) - isLikely(b)).slice(1).forEach((at) => (fields[at] = undefined));
  // a row whose words are crossed out has gone, or isn't wanted
  const isCrossed = (r: string[]) => {
    const holds = (field: Field) => fields.flatMap((f, at) => (f === field && r[at]?.trim() ? [at] : []));
    const at = holds('text').length ? holds('text') : holds('picture');
    return at.length > 0 && at.every((a) => cut.get(r)?.get(a) === '');
  };
  const gone = rows.filter((r, i) => (i || !hasNames) && isCrossed(r));
  gone.forEach((r) => rows.splice(rows.indexOf(r), 1));
  // a sheet of only pictures is fine, unless a column we don't know holds words
  const wordy = (at: number) => !/\b(?:alt|notes?|status)\b/i.test(rows[0][at] || '') && rows.slice(1).some((r) => (r[at] || '').trim().length > 30);
  if (hasNames && !fields.includes('text') && (!fields.includes('picture') || fields.some((f, at) => !f && wordy(at)))) {
    throw new ReadError('We couldn’t find your posts in this. Name the column that holds them “Post”, then try again.');
  }
  const days: OnDay[] = [];
  // which week each post is in, and whether a day isn't its date's
  const weeks = new Map<ReadPost, number>();
  let isUnsure = false;
  const weekAt = hasNames ? rows[0].findIndex((name) => /^\s*(?:(?:week|wk)(?:\s*(?:no\.?|number|#|commencing|beginning|starting|of))?|w\/c)\s*$/i.test(name)) : -1;
  let week = '';
  let before: ReadPost | null = null;
  const posts = (hasNames ? rows.slice(1) : rows).map((row, i, all) => {
    // a sheet doesn't go on with the day of the one before it
    if (i && sheets.get(row) !== sheets.get(all[i - 1])) before = null;
    const post = empty();
    const lines: string[] = [];
    const after: string[] = [];
    let utc = false;
    let weekday = -1;
    const isSameWeek = !row[weekAt]?.trim() || row[weekAt].trim() === week;
    week = row[weekAt]?.trim() || week;
    const number = /^\W*(?:(?:week|wk)\s*)?(\d{1,2})(?![\d/.]|st|nd|rd|th)/i.exec(week)?.[1];
    weeks.set(post, Number(number || 0));
    fields.forEach((field, at) => {
      const cell = (row[at] || '').trim();
      if (!cell) return;
      const struck = field && cut.get(row)?.get(at);
      const isDay = field === 'when' || field === 'date';
      // a day with a line through it may be off, so the owner says
      if (isDay && struck === '') Object.assign(post, { ask: 'when', says: plainDates(cell), isBeside: true });
      else if (!isDay && struck !== undefined) post.aside = [post.aside, struck || cell].filter(Boolean).join('. ');
      if (!isDay && struck === '') return;
      // any other column with one waits for the owner on the post's card
      if (['text', 'link', 'hashtags'].includes(field || '') && ERROR.test(cell)) {
        post.aside = [post.aside, cell].filter(Boolean).join('. ');
        return;
      }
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
    // a day written once for its posts: a later time under it is on that day
    const over = days.find((d) => d.post === before);
    if (before && isSameWeek && (before.date || over) && post.time && !post.date && !post.unread && weekday < 0) {
      if (post.time > before.time) {
        if (over) days.push({ ...over, post, under: before });
        Object.assign(post, { date: before.date, ...(before.ask && { ask: before.ask, says: before.says, isBeside: true }) });
      } else post.unread = post.time;
    }
    before = post;
    const words = lines.join('\n\n');
    post.text = tidy([words, ...after.filter((a) => !words.includes(a))].filter(Boolean).join('\n\n'));
    return post;
  });
  // "Week 1" to "Week 4" and no days, one post each: a week apart
  const numbers = posts.map((p) => weeks.get(p)!);
  const isWeekly = posts.length > 1 && numbers.every((n, i) => n && (!i || n > numbers[i - 1])) && posts.every((p) => !p.date && !p.unread) && !days.length;
  if (isWeekly) posts.forEach((p, i) => Object.assign(p, { date: weeksOn(today, numbers[i] - numbers[0]), isWorkedOut: true }));
  const isDay = new Map(days.map((d) => [d.post, d]));
  // a post with a date of its own says how far the list has got
  const inOrder = posts.flatMap((post) => isDay.get(post) || (post.date ? { post, weekday: -1, week: weeks.get(post) } : []));
  // after a day that can't be right, nobody can say which Wednesday comes next
  if (isWeekly) inOrder.length = 0;
  if (isUnsure) inOrder.filter((d) => !d.post.date).forEach((d) => (d.post.unread = [dayjs(today).day(d.weekday).format('dddd'), d.post.unread].filter(Boolean).join(' ')));
  else {
    const over = weekOver([...above, ...said], monthFirst, today);
    if (inOrder[0] && !inOrder[0].from && !inOrder[0].week) inOrder[0].from = over;
    setDates(inOrder, today);
    startSooner(inOrder, posts, [...above, ...table.flat()], today);
  }
  // a column we don't know may say when, and only the owner knows. So may the
  // week a post is in
  let inWeek = '';
  setDates(posts.flatMap((post, i) => {
    const row = rows[hasNames ? i + 1 : i];
    inWeek = row[weekAt]?.trim() || inWeek;
    if (post.date || post.unread) return [];
    const read = (cell: string) => readWhen(cell, monthFirst, today);
    const told = row.find((c, at) => !fields[at] && at !== weekAt && nearDay(c) && !((read(c)?.date || today) < today))?.trim();
    const from = told ? undefined : weekStart(inWeek, monthFirst, today);
    const when = from ? { date: from, time: '' } : read(told || '');
    const day = told && !when ? readWeekday(told) : null;
    // in a cell of its own it can only be when
    if (told && !when?.date && !day && told.length < 25) {
      post.unread = told;
      return [];
    }
    if (when?.date || day) Object.assign(post, { date: when?.date || '', time: (when || day)!.time || post.time, ask: 'when', says: plainDates(told || inWeek), isBeside: true });
    return day ? [{ post, weekday: day.weekday }] : [];
  }), today);
  // no words are left out without a word about it
  posts.forEach((p, i) => {
    if (!p.text && !p.pictures.length) said.push(...rows[hasNames ? i + 1 : i].filter((c) => isWords(c) && !readWhen(c, monthFirst, today)).map(tidy));
  });
  // a day with its post still to be written, unless the next post took it
  const rowOf = (i: number) => rows[hasNames ? i + 1 : i] || [];
  const bare = posts.flatMap((p, i) => {
    if (p.text || p.pictures.length || rowOf(i).some((c) => isWords(c) && !readWhen(c, monthFirst, today))) return [];
    const says = rowOf(i).filter((c, at) => (fields[at] === 'text' && ERROR.test(c.trim())) || ((fields[at] === 'when' || fields[at] === 'date') && (readWhen(c, monthFirst, today)?.date || readWeekday(c))));
    return says.length && !(p.date && posts[i + 1]?.text && posts[i + 1].date === p.date) ? [plainDates(says.join(', '))] : [];
  });
  const nameOf = (at: number) => {
    const name = hasNames && rows[0][at]?.trim();
    // "Post" twice, of two tables side by side
    return !name ? letterOf(at) : rows[0].filter((n) => n.trim() === name).length > 1 ? `${name}, column ${letterOf(at)}` : name;
  };
  const unused = Array.from({ length: width }, (_, at) => at)
    .filter((at) => !fields[at] && (at !== weekAt || (!days.length && !isWeekly)) && rows.some((r) => r[at]?.trim()));
  const list = {
    posts: posts.filter((p) => p.text || p.pictures.length).map((p) => settle(p, monthFirst, today)),
    ...(said.length && { said }),
    unused: unused.map(nameOf),
    crossed: gone.length,
    empty: bare,
    isSheet: true,
  };
  const from = (what: string, ...which: Field[]) => {
    const at = fields.flatMap((f, i) => (f && which.includes(f) ? [i] : []));
    return at.length ? [`the ${what} from ${quoted(at.map(nameOf))}`] : [];
  };
  const took = [...from('words', 'text'), ...from('day', 'when', 'date'), ...from('time', 'time')];
  const besides = rows.flatMap((r) => r.filter((c, at) => !fields[at] && at !== weekAt));
  // a day read from its own column needs no second look
  const isRead = (c: string, at: number) => ['when', 'date', 'time'].includes(fields[at] || '') && !!readWhen(c, monthFirst, today);
  return checked(list, [...around, ...whole.flatMap((r) => (gone.includes(r) ? [] : r.filter((c, at) => !isRead(c, at))))].join('\n'), {
    beside: besides.join('\n'),
    notes: [
      ...(hasNames && (took.length > 1 || fields.filter((f) => f === 'text').length > 1) ? [`We took ${took.length > 1 ? `${took.slice(0, -1).join(', ')} and ${took[took.length - 1]}` : took[0]}.`] : []),
      // "Posted" down a column of its own
      ...unused.flatMap((at) => {
        const marks = [...new Set(rows.slice(hasNames ? 1 : 0).map((r) => (r[at] || '').trim()).filter(Boolean))];
        const isFew = marks.length < 4 && marks.every((m) => m.length < 30 && !/^\d+$/.test(m) && !readWhen(m, monthFirst, today));
        // of many, those of a post that has gone out or isn't ready
        const told = isFew ? marks : marks.filter((m) => m.length < 40 && NOT_READY.test(m));
        return told.length ? [`“${nameOf(at)}” says ${quoted(told, 8)}, and we didn’t use it.`] : [];
      }),
    ],
  });
};

// ---------------------------------------------------------------- lists

// a line of markdown that is all heading
const HEADING = /^(?:#{1,6}\s+\S|(?:\d{1,3}[.)]\s+)?\*\*[^*]+\*\*:?\s*$)/;
const DASHES = /^\s*(?:-{3,}|\*{3,}|_{3,}|={3,}|—{2,})\s*$/;
const NUMBER =
  /^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:(?:post|day|week|caption)\s*#?\s*(\d{1,3})(?:\*\*)?\s*(?:[.):\-–—]|(?<=post\s*#?\s*\d{1,3}\s*)(?=\()|$)|(\d{1,3})\s*[.)](?=\s))(?:\*\*)?\s*/i;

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

// What only comes before a list: "Of course, here you go:", "3 Facebook posts
// for a plumber:"
const OPENS = /^(?:(?:of course|sure(?: thing)?|certainly|absolutely|got it|no problem|great (?:idea|choice|question))\s*[,!.:–—-]|here(?:’|')?s? (?:(?:is|are) )?(?:you go|(?:your|the|a) [^.]{0,30}\bplan)\b|[^.]{0,80}\b(?:posts|captions|post ideas)\b[^.]{0,60}:$)/i;
const isOpener = (p: string) => !p.trim().includes('\n') && p.length < 200 && OPENS.test(tidy(p));

const numberedAt = (lines: string[]) => {
  const at: number[] = [];
  let named = false;
  for (let i = 0; i < lines.length; i++) {
    const found = NUMBER.exec(lines[i]);
    // a list inside "Post 2" isn't more of them
    if (!found || (named && !found[1])) continue;
    // 1, 2, 3 all the way down: a list inside a post starts again at 1
    if (Number(found[1] || found[2]) !== at.length + 1) return [];
    if (!at.length) named = !!found[1];
    at.push(i);
  }
  const before = lines.slice(0, at[0] || 0).join('\n').trim();
  // "No worries, Dave." and then posts with gaps between them
  const isApart = !/\n|:$/.test(before) && at.every((i) => !lines[i - 1]?.trim());
  return at.length > 1 && (!before || isOpener(before) || isApart) ? at : [];
};

// what can come before the words of a line, boxes and "1️⃣" too
const ICONS = /^(?:\p{Extended_Pictographic}|\uFE0F|\u200D|[\d#*]\uFE0F?\u20E3|[☐✓]|\s)+/u;
const BETWEEN = /^(?:[\s:,|()–—-]|\p{Extended_Pictographic}|\uFE0F|\u200D)+/u;
// "### Monday – Meet the team", "**Tuesday, 9am:** Soup today": the day a line
// starts with, and what is left of it. "Monday, Tuesday and Friday", "Monday 9am
// to 5pm" and "Friday-night specials" are somebody's words.
const DAY = new RegExp(`^(${DAY_NAME})\\b(.*)$`, 'i');
const RANGE = new RegExp(`^\\s*(?:[-–—&/+,]|to\\b|and\\b)\\s*(?:\\d|${DAY_NAME}\\b)`, 'i');
const DATES = new RegExp(`^\\s*(?:[-–—&/+,]|to\\b|and\\b|until\\b)\\s*(?:${DAY_NAME}\\b|\\d{1,2}${ORDINAL}\\s+${MONTH}\\b|${MONTH}\\s+\\d|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d|\\d{1,2}/\\d{1,2}\\b|\\d{1,2}\\s*(?:$|[),]))`, 'i');
// "5/5" and "9/10" can be what a customer gave, as well as a day
const MARKS = /^(?:[0-5]\/5|\d\/10|10\/10)(?![\d/])/;
const PART_OF_DAY = /^\s+(?:morning|lunchtime|afternoon|evening|night|am|pm)(?=\s*(?:$|[:|()–—]|-\s))/i;
// "32/01", "4th/5th": meant for a date
const LIKE_DATE = /^\s+(?:the\s+)?\d{1,2}(?:st|nd|rd|th|\/\d)[^:|–—]{0,20}?(?=\s*(?:$|:(?!\d)|[|–—]|-\s))/i;
// "08/01/27, 9ish", "Wednseday 6 January @ 9", "Tuesday morning", "Dydd Llun 4
// Ionawr": nothing but a day, though we can't tell which or when. Hours, such
// as "Monday 9 to 5", and "4 to 8 January" are no one day
const NEAR = '(?:today|tonight|tomorrow|(?:next|this)\\s+' + DAY_NAME + '\\b)';
const SLIP = '(?:' + DAY_NAME + '\\b|[mtwfs][a-z]{3,6}(?:day|dya|ady|say)\\b|dydd\\s+[a-z]+)';
const SAID_MONTH = `(?:${MONTH}|j[aeu]n[a-z]*|feb[a-z]*|sep[a-z]*|ionawr|chwefror|mawrth|ebrill|mai|mehefin|gorffennaf|awst|medi|hydref|tachwedd|rhagfyr)\\b`;
const DATED = `(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}-${MONTH}-\\d{2,4}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{1,2}\\/\\d{1,2}|\\d{1,2}${ORDINAL}\\s+(?:of\\s+)?${SAID_MONTH}|${SAID_MONTH}\\s+\\d{1,2}${ORDINAL})\\b`;
const HOUR = '(?:(?:[01]\\d|2[0-3])[0-5]\\d(?:\\s*hrs?)?\\b|\\d{1,2}h(?:[0-5]\\d)?\\b|\\d{1,2}(?:[:.]\\d\\d)?\\s*(?:(?:[ap]m)?-?ish\\b|[ap]\\.?m\\b\\.?|hrs?\\b|o(?:’|\')?clock\\b)?|noon|midday|midnight|first thing|onwards|(?:early |mid |late )?(?:morning|lunchtime|lunch|afternoon|evening|night|am|pm)\\b)';
const FILLS = '(?:date|day|time|week|on|at|about|around|approx|by|from|the|gmt|bst|tbc|tba)\\b';
const isSomeDay = (text: string) => {
  let days = 0;
  let dates = 0;
  const left = text.replace(MARKS, '?').replace(/\b24\/7\b/, '?')
    .replace(new RegExp(`\\b${DATED}`, 'gi'), () => (dates++, ' '))
    .replace(new RegExp(`\\b(?:${NEAR}|${SLIP})`, 'gi'), () => (days++, ' '))
    .replace(/\b20\d\d\b/, ' ');
  const hours = new RegExp(`\\d\\s*(?:[ap]m)?\\s*(?:[–—-]|to\\b|(?:un)?till?\\b)\\s*\\d`, 'i').test(left);
  const rest = left.replace(new RegExp(`\\b${HOUR}`, 'gi'), ' ').replace(new RegExp(`\\b(?:${FILLS}|to|till?|until|st|nd|rd|th)\\b`, 'gi'), ' ').replace(/\bsharp\b/i, ' ');
  if (dates > 1 || days > 1 || /[^\s.,:;@|()*–—-]/.test(rest)) return false;
  return dates ? !(hours && /(?<!\d):\s*\d+\s*(?:[ap]m)?\s*(?:[–—-]|to\b)/i.test(left)) : !!days && !hours;
};
// "4th, 9am" too
const isBareDay = (text: string) => isSomeDay(text) || isSomeDay(text.replace(/\b\d{1,2}(?:st|nd|rd|th)\b/, '4 May'));
const headOf = (line: string, monthFirst: boolean, today: string) => {
  const bare = line.trim().replace(/^#{1,6}\s*/, '').replace(/^[*•-]\s+/, '').replace(/^\d{1,3}[.)]\s+/, '').replace(/\*\*/g, '').replace(ICONS, '')
    // WhatsApp's own bold
    .replace(/^\*([^*]+)\*(?=\s*(?:$|[:–—-]))/, '$1')
    .replace(/^(?:post|day|week)\s*\d{1,3}\s*[:.,(–—-]?\s*/i, '');
  const known = headIn(bare, line, monthFirst, today);
  // "Monday 11 January, first thing" is all about when
  return known && !(known.date && known.words && isSomeDay(bare)) ? known : oddHead(bare, line, monthFirst, today);
};
type Head = ReturnType<typeof newHead>;
const newHead = (line: string, found: RegExpExecArray | null) => {
  const marked = /^(?:#|(?:[-*•]\s+)?(?:\d{1,3}[.)]\s+)?[^\w*]*\*\*)/.test(line.trim());
  return {
    weekday: found ? weekdayOf(found[1]) : -1, date: '', time: '', words: '', unread: '',
    // the date it may be, and whether it may be none
    meant: '', unsure: false,
    // a heading with a day in it, such as "Monday motivation"
    loose: false,
    // a day we can't read
    odd: false,
    marked, named: !!found, bullet: /^\s*[-*•]\s/.test(line),
    // a heading of its own, not the start of the words
    title: marked && (/^\s*#/.test(line) || (/\*\*:?\s*$/.test(line) && line.split('**').length === 3)),
  };
};
// What is left when a line isn't a day we know: one that waits for the owner
const oddHead = (bare: string, line: string, monthFirst: boolean, today: string): Head | null => {
  if (labelOf(line)) return null;
  for (let cut = Math.min(bare.length, 60); cut > 3; cut--) {
    const after = bare.slice(cut);
    // never inside "12:00"
    if (after && (!/^(?:[:|()–—]|\s-\s)/.test(after) || /^\d:\d/.test(bare.slice(cut - 1)))) continue;
    const said = bare.slice(0, cut).trim();
    if (!isSomeDay(said) || DATES.test(after)) continue;
    const when = readWhen(said, monthFirst, today);
    const words = after.replace(BETWEEN, '');
    if (when?.date) return { ...newHead(line, null), ...when, weekday: dayjs(when.date).day(), words };
    // "Monday 9am" and "Monday" are days we know
    return readWeekday(said) ? null : { ...newHead(line, null), unread: said, words, odd: true };
  }
  return null;
};
const headIn = (bare: string, line: string, monthFirst: boolean, today: string): Head | null => {
  const found = DAY.exec(bare);
  // "29 December: Scones today."
  if (!found && !STARTS.test(bare)) return null;
  const rest = found ? found[2] : bare;
  const head = newHead(line, found);
  // the longest start of it that says when
  const whenIn = (words: string) => {
    for (let cut = Math.min(words.length, 40); cut > 0; cut--) {
      // never inside "12:00"
      if (cut < words.length && (!/[:,|()–—-]/.test(words[cut]) || /^\d:\d/.test(words.slice(cut - 1, cut + 2)))) continue;
      if (/^-ish\b/i.test(words.slice(cut))) continue;
      const said = words.slice(0, cut).replace(BETWEEN, '').replace(/\s+(?:gmt|bst|uk time)$/i, '');
      const isDayOfMonth = found && (/^(?:the\s+)?\d{1,2}(?:st|nd|rd|th)\b/i.test(said) || (cut === words.length && /^\d{1,2}$/.test(said.trim())));
      const when = readWhen(said, monthFirst, today) || (isDayOfMonth ? readWhen(`${found[1]} ${said}`, monthFirst, today) : null);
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
    const inside = /^\s*\(([^()]*)\)[*_]*\s*[:–—-]?\s*(.*)$/.exec(when.words);
    // "(Facebook)", "(reel)", "(Dave to check): New year sale"
    const words = inside ? inside[2].replace(BETWEEN, '') || (ONLY_PLATFORMS.test(inside[1]) ? inside[1] : `(${inside[1]})`) : when.words.replace(BETWEEN, '');
    // "Monday 5 January" when the 5th is a Tuesday
    const wrong = !!found && !!when.date && dayjs(when.date).day() !== head.weekday;
    if (!found && MARKS.test(bare)) return { ...head, words, unread: MARKS.exec(bare)![0], meant: when.date, time: when.time, unsure: true };
    if (!found) head.weekday = dayjs(when.date).day();
    return { ...head, ...when, words, ...(wrong && { weekday: -1, date: '', unread: bare.slice(0, bare.length - when.words.length).trim() }) };
  }
  // "31 June", "Monday 32/01 – Coffee": a day that doesn't exist waits for the owner
  const shaped = found ? LIKE_DATE.exec(rest)?.[0] : STARTS.exec(bare)?.[0];
  if (shaped && !RANGE.test(rest) && /^\s*(?:$|[:|)–—]|-\s)/.test(rest.slice(shaped.length)) && !DATES.test(rest.slice(shaped.length))) {
    return { ...head, weekday: -1, unread: `${found?.[1] || ''}${shaped}`.trim(), words: rest.slice(shaped.length).replace(BETWEEN, '') };
  }
  if (!found || RANGE.test(rest)) return null;
  // "Monday evening": the day is clear, the time is for the owner
  const part = PART_OF_DAY.exec(rest)?.[0];
  if (part) return { ...head, unread: `${found[1]}${part}`, words: rest.slice(part.length).replace(BETWEEN, '') };
  if (/^\s*(?:$|[:|()–—]|-\s|\p{Extended_Pictographic})/u.test(rest)) return { ...head, words: rest.replace(BETWEEN, '') };
  return head.title && !/\d/.test(rest) ? { ...head, words: rest.trim(), loose: true } : null;
};
const anyHead = (line: string) => headOf(line, false, ANY_YEAR);

const WEEK = /^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:[^\w*\s]{1,4}\s)?(?:week\s+\d{1,2}(?:\s*[:(–—-].{0,60})?|(?:week (?:commencing|beginning|starting|of)|w\/c)\s.{3,40}|\d{1,2}\s*[–—-]\s*\d{1,2}\s+[a-z]{3,9}(?:\s+20\d\d)?)(?:\*\*)?\s*$/i;
// "Week 1 – Monday" is a day, "Week 1: Monday 4 – Sunday 10 January" a week
const isWeek = (line: string) => WEEK.test(line) && (!(anyHead(line)?.named || anyHead(line)?.words) || new RegExp(`\\b${DAY_NAME}\\b.*\\b${DAY_NAME}\\b`, 'i').test(line));
const headLine = (piece: string) => piece.trim().split('\n').find((l) => l.trim() && !isWeek(l)) || '';
const daysAt = (lines: string[]) => {
  const heads = lines.map((l) => (isWeek(l) ? null : anyHead(l)));
  // "5/5 – Great service" over each is no list of dates
  if (heads.every((h) => !h || h.unsure)) return [];
  // "Monday motivation" is a day when every heading beside it has one
  const known = heads.flatMap((h, i) => (h ? [i] : []));
  const others = lines.some((l, i) => i > known[0] && i < known[known.length - 1] && !heads[i] && HEADING.test(l) && !isWeek(l) && !labelOf(l) && !(lines[i - 1] || '').trim());
  if (others) heads.forEach((h, i) => h?.loose && (heads[i] = null));
  const first = heads.find((h) => h);
  // "Friday 8 January, 7pm" right under "Quiz night", where the days have a gap above them
  const spaced = heads.some((h, i) => h && !h.words && i > known[0] && !(lines[i - 1] || '').trim());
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
      ((h.words || h.odd) && !h.marked && listing) ||
      // a list of days inside a post, or a line that only looks like one
      h.bullet !== first!.bullet || (!h.words && tight && spaced) || (h.odd && tight && !first!.words) ||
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
  if (split === 'lines') return lines.map((l) => l.replace(/^\s*[*•·▪◦–-]\s+/, ''));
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
    const [, title, when] = AFTER_IT.exec(line) || [];
    if (title && HEADING.test(title) && isSomeDay(when)) return `### ${title.replace(NUMBER, '').replace(/\*\*/g, '')} (${when})`;
    // "Day 1 - free mince pie" can be an owner's own twelve days
    if (left.trim() && !HEADING.test(line) && /^\s*(?:day|week)/i.test(line)) return line;
    if (left.trim() && HEADING.test(line)) return `### ${left.replace(/\*\*/g, '')}`;
    return left.split('**').length % 2 ? left : left.replace(/\*\*\s*$/, '');
  };
  // "Of course, here you go:" is for the owner to leave out
  const before = lines.slice(0, at[0] || 0).filter((l) => l.trim());
  return [...before, ...at.map((from, i) => [unnumbered(lines[from]), ...lines.slice(from + 1, at[i + 1]).filter((l) => !DASHES.test(l))].join('\n'))];
};
const TAGS = /^\s*(?:#[\p{L}\p{N}_]+[\s,]*)+$/u;
const partsOf = (text: string, split: Split) => {
  const parts = pieces(text, split).filter((p) => tidy(p));
  if (split !== 'gaps' && split !== 'lines') return parts;
  // each post's day under its words, all the way down. It may be the day of
  // the quiz, so it stays for the owner to say
  const isUnder = parts.length > 3 && parts.length % 2 === 0 && parts.every((p, i) => (isBareDay(tidy(p)) || !!anyHead(p)?.date && !anyHead(p)?.words) === (i % 2 === 1));
  if (isUnder) return parts.flatMap((p, i) => (i % 2 ? [] : [`${p.trimEnd()}\n${tidy(parts[i + 1])}`]));
  // "Hashtags: #hove" or "#hove" in a paragraph of its own belongs to the post above
  return parts.reduce<string[]>((all, p) => {
    if (all.length && (TAGS.test(p) || (split === 'gaps' && isTheirs(labelOf(p.split('\n')[0]))))) all[all.length - 1] += `\n\n${p}`;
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
  aside: /^(?:(?:suggested |recommended )?(?:image|photo|picture|visual|graphic|video)s? (?:idea|suggestion|prompt|concept|description)s?|suggested (?:image|photo|picture|visual|graphic|video)|alt text|notes? (?:for you|to self))$/i,
  // "Photo: Jo Smith" can be a credit
  maybe: /^(?:image|visual|graphic|photo|picture|video)$/i,
  about: /^(?:goal|objective|purpose|theme|topic|focus|category|format|pillar|tone|content type|post type|why (?:it|this) works)$/i,
  when: /^(?:(?:best|suggested|recommended|posting|post) (?:posting )?(?:time|day|date)(?: to post)?|scheduled?(?: for)?)$/i,
  // "Date: 15 January" can be the quiz night's
  time: /^(?:time|when|(?:date|day)(?:\s*(?:&|and|\/|\+)\s*time)?)$/i,
  where: /^(?:platforms?|channels?)$/i,
  platform: /^(?:facebook|instagram|linkedin|threads|bluesky|x)$/i,
};
// "The Big Clear-Out (Monday 4 January, 9am)": what it is about, and when
const AFTER_IT = /^(.*\S)\s*\(([^()]{3,40})\)\W*$/;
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
const GREETS = /^(?:of course|sure|certainly|absolutely|great|got it|no problem|no worries|happy to help|perfect|thanks?)\b[^\n]{0,60}$/i;
const ASKING = '(?:would|do) you (?:like|want|need)|want me to|shall i|let me know|feel free to|happy to|i(?:(?:’|\')ll| can| could|(?:’|\')d be happy to)|(?:just )?(?:tell|send|give) me|if you\\b.*\\bi(?:(?:’|\')ll| can| could)';
const ABOUT = 'posts?|captions?|versions?|hashtags?|(?:photo|image|picture) ideas?|(?:next|another|following)\\b.*\\b(?:weeks?|month)|tone|images?|content|changes|different|adjust|tweak|edit|customi[sz]e|personali[sz]e|tailor|swap|replace|copy|rewrite|shorter|longer|calendar|schedule|expand|which ones|(?:make|turn) (?:these|them)|write';
// on its own, with none of an assistant's marks on the list
const CLOSING = new RegExp(
  '^(?:(?:(?:would|do) you (?:like|want) me to|want me to|shall i)\\s+(?:\\w+\\s+)?(?:(?:write|turn|rewrite|make|draft|create|adapt|tailor|suggest|add|plan)\\b.*\\b(?:posts?|captions?|versions?|hashtags?|content|(?:photo|image|picture) ideas?)\\b' +
    '|(?:do|write|plan|draft|create)\\s+(?:the next|next|another|the following)\\b.*\\b(?:weeks?|month)\\b)' +
    '|let me know if you(?:(?:’|\')d| would)? (?:want|like|need) (?:any |to make any )?(?:changes|tweaks|edits)\\W*$)', 'i'
);
// said only of a list that is an assistant's anyway, and about the posts
const POSTS = /\b(?:posts?|posting|captions?|hashtags?|versions?|tailor|tone|funnier|punchier|rewrite|expand on|more ideas|copy and paste)\b/i;
const AFTERWARDS = new RegExp(
  `^(?:(?:enjoy|perfect|great|done)[!.]\\s*)?(?:(?:(?:${ASKING})\\b.*\\b(?:me|i|more|another)\\b.*\\b(?:more|another|these|them)|(?:${ASKING}|these (?:posts|captions|are|should|will)|i(?:’|')ve|just (?:replace|swap|add)|remember to)\\b.*\\b(?:${ABOUT}|want more|like more|some (?:more|for))\\b)|you can (?:post|share|schedule|copy) (?:these|them)\\b|good luck\\b|happy posting|(?:i )?hope (?:this|these) helps?)`, 'i'
);
// "I can replace fence posts from £40": the business talking to its customers
const OWNERS = /£|\bcall (?!to action)|\b(?:ring|book|message|dm) (?:me|us|now|today|your)\b|\bshare this\b|\bpost (?:it )?(?:out|anywhere|to you)\b/i;
const TIPS = /^(?:#{1,6}\s*)?(?:\*\*)?[^\w*#]*(?:\*\*)?(?:(?:quick |pro |posting |bonus )*tips?(?: for\b.*| to\b.*)?|(?:a few )?notes?|next steps|why (?:this|these) works?)\s*(?:\*\*)?\s*(?::|$)/im;

// "Tip: bleed your radiators" can be the post's own
const ADVICE = /\b(?:posts?|posting|captions?|hashtags?|stock (?:images?|photos?)|engagement|followers|audience|algorithm|brackets|comments|with your own|each one)\b/i;
const isTips = (p: string) => TIPS.test(p.split('\n')[0]) && (/^\W*(?:why|next steps)/i.test(p) || ADVICE.test(p));

// Words that can only be the business's: how to find it, a price, its tags
const isOwn = (p: string) => TAGS.test(p) || OWNERS.test(p) || /\b0\d[\d\s]{7,}\d\b|https?:|www\.|(?:^|\s)@\w|\w\.(?:co\.uk|com|uk|org|net)\b/i.test(p);
const I_WROTE = /^happy to help\b|^these are (?:ready|short|friendly|all)\b|\bi(?:(?:’|')ve)? (?:(?:kept|made) (?:them|these|it|each)|(?:wrote|written) (?:them|these|some|a|two|three|four|five|six|seven|\d+|your))\b/i;
const OFFERS = /^(?:want me to|shall i|(?:would|do) you (?:like|want) (?:me to|a|an|some|another|more)\b.*\b(?:posts?|captions?|versions?|set|week|month)\b|if you (?:tell|give|send) me\b|i can also\b|these are ready\b|happy to\b)/i;
const CHATTY = /\b(?:posts?|posting|captions?|hashtags?|these|style|tone|characters|anything else|anything you|want me|shall i|like me|i(?:(?:’|')(?:ve|ll|d)| can| could| kept))\b|\b(?:this|that) helps\b|^(?:let me know|feel free|remember to|need any|shall i|sorry|thanks|cheers|next steps?|bonus)\b/i;

// The parts of a post's words, and whether its last one may be an assistant's
// ("Need anything else?") rather than the post's. Nobody but the owner knows.
const partsIn = (text: string) => {
  const parts = text.split(/\n[ \t]*\n+/);
  return parts.length > 1 ? parts : text.split('\n');
};
export const lastOf = (text: string) => partsIn(text).pop()!;
// "Monday 9am: Soup" loses its day, "Friday night is curry night" doesn't
export const withoutWhen = (text: string, when: string) => {
  const at = text.indexOf(when);
  // it was in a column of its own
  if (at < 0) return text;
  const [before, after] = [text.slice(0, at), text.slice(at + when.length)];
  if (/^every\b/i.test(when)) return text;
  // "Monday Madness" and "SUNDAY ROAST" are names
  if (new RegExp(`^${DAY_NAME}(?:\\s+[a-z]+)?$`, 'i').test(when) && /^[ \t]+\p{L}/u.test(after)) return text;
  if (!/[\p{L}\p{N}]/u.test(before)) return /^[*_]*\s*(?:$|\n|[*_]*[:|,()–—-])|^[^\p{L}\p{N}\s]+\s|^\s+[^\p{Ll}\d\s]/u.test(after) ? after.replace(/^[*_\])"”;.!]+/, '').replace(BETWEEN, '').replace(/^[→=>]+\s*/, '') || text : text;
  return /^[\s)*_]*$/.test(after) ? before.replace(/[\s(|*_–—-]+$/, '') : text;
};
export const withoutLast = (text: string) => text.slice(0, text.lastIndexOf(lastOf(text))).trim();
export const mayEndOver = (text: string) => partsIn(text).length > 1 && !TAGS.test(lastOf(text));
// a whole list of days in one, under words that aren't
const isList = (p: ReadPost) => p.text.includes('\n') && p.text.split('\n').every((l) => anyHead(l)?.date || anyHead(l)?.unread || isOnDay(anyHead(l), l));
const askAbout = (posts: ReadPost[], split: Split, theirs: boolean, isTopped: boolean) => {
  const [first, last] = [posts[0], posts[posts.length - 1]];
  if (posts.length < 2) return;
  const opens = isOpener(first.text) || (split === 'gaps' && /:$/.test(first.text) && !first.text.includes('\n'));
  // "No worries, Dave. I kept them short." over the posts, or over "1."
  const isGap = split === 'gaps' || split === 'lines' || split === 'dashes';
  const isTalk = isTopped || (isGap && ((I_WROTE.test(first.text) && !isOwn(first.text)) || (!first.text.includes('\n') && OPENING.test(first.text)) || (!NUMBER.test(first.text) && posts.length > 2 && posts.slice(1).every((p) => NUMBER.test(p.text)))));
  if ((opens || isTalk) && !first.ask) first.ask = 'post';
  const isEmail = posts.some((p) => /^(?:from|sent|subject|to):/im.test(p.text) && PRIVATE.test(p.text));
  // "Option 1: ..." over "Option 2: ..."
  const isChoice = (p: ReadPost) => p.text.split('\n').filter((l) => /^\W*(?:option|version)\s*(?:\d|[a-c]\b)/i.test(l)).length > 1;
  posts.forEach((p) => {
    if (!p.ask && ((!p.date && PRIVATE.test(p.text)) || isChoice(p) || (isEmail && /^(?:hi|hiya|hey|hello|dear|morning)\b/i.test(p.text)))) p.ask = 'post';
    else if (!p.ask && partsIn(p.text).length > 1 && PRIVATE.test(lastOf(p.text))) p.ask = 'ending';
  });
  // where the others say when they go, one that doesn't may be a note
  const saysWhen = (p: ReadPost) => !!(p.date || p.unread) && !(p.ask === 'when' && withoutWhen(p.text, p.says!) === p.text);
  if (posts.filter(saysWhen).length >= Math.max(2, posts.length / 2)) posts.filter((p) => !p.ask && !p.time && !p.date && !p.unread).forEach((p) => (p.ask = 'post'));
  if (last.ask) return;
  const end = lastOf(last.text);
  const isParted = !TAGS.test(end) && partsIn(last.text).length > 1;
  // an assistant's last words can hold a price or a phone number too, so they
  // are always asked about: nothing in them proves they are the business's
  if (theirs || isTalk || isOpener(first.text)) {
    if (isGap && !(split === 'dashes' && isParted)) last.ask = 'post';
    else if (isParted && (/\n[ \t]*\n/.test(last.text) || CHATTY.test(end) || posts.slice(0, -1).every((p) => !p.text.includes('\n')))) last.ask = 'ending';
    return;
  }
  const isChatty = OFFERS.test(end) || (CHATTY.test(end) && !isOwn(end));
  // a paragraph or a line of its own at the end of a list can be a post of its own
  if (isGap) {
    if (OFFERS.test(last.text) || (isChatty && !isOwn(last.text) && (opens || /\b(?:posts?|captions?|hashtags?)\b/i.test(last.text) || /^need any\b.*\?/i.test(last.text)))) last.ask = 'post';
    return;
  }
  // a line right under the others only when it sounds like one, or when its
  // other posts end another way
  const like = (p: ReadPost) => partsIn(p.text).length === partsIn(last.text).length && !TAGS.test(lastOf(p.text));
  if (isParted && (isChatty || ((opens || split === 'days') && /\n[ \t]*\n/.test(last.text) && !isOwn(end) && !posts.slice(0, -1).every(like)))) last.ask = 'ending';
};

// A day that is still in the words: "Quiz night (Mon 4 Jan, 9am)", "4/1 9am New
// stock", or on a line of its own under them. It may be when it goes out, or
// when the quiz is, so the owner says
// "1/2 price", "5/5", "24/7": a date only beside one that must be
const NOT_ONE = /^(?:24\/7|(\d+)\/\1|1\/2|[1-3]\/[34]|\d\/5|\d+\/10)$/;
// "Post for Monday 4 January at 9am:", "Every Monday 9am"
const LEADS = /^[\W_]*(?:(?:(?:please )?(?:post(?:ing)?|schedule|send|publish)(?: this| it)?|goes out|to go out|scheduled|go(?:es)? live)(?: date| day| time)?(?: for| on)?:? |(?:date|day|when)\s*:\s*|(?:for|on|every|each|from|by) )?/i;
const ENDS = new RegExp(`(?:\\d(?:st|nd|rd|th|\\s*[ap]\\.?m\\.?|\\s*hrs?)?|\\d\\d?h\\d*|ish|day|dya|ady|mon|tues?|weds?|thurs?|thu|fri|sat|sun|morning|afternoon|evening|night|lunchtime|noon|midday|tomorrow|today|tonight|${SAID_MONTH})$`, 'i');
// the longest start of a line that says when, and what comes after it
const whenAtStart = (line: string, among = false) => {
  const lead = LEADS.exec(line)![0];
  const words = line.slice(lead.length).split(/(?<=\s)/);
  for (let n = Math.min(words.length, 9); n > 0; n--) {
    const said = words.slice(0, n).join('').replace(/(?:[\s.:|,;!?"”*_()–—-]|(?<=[a-z])\])+$/i, '');
    const after = line.slice(lead.length + said.length);
    if (!ENDS.test(said) || !isSomeDay(said)) continue;
    const isAll = !/[\p{L}\p{N}]/u.test(after);
    // hours, more than one day, and a "today" or "Sun is out" in somebody's words
    if (!isAll && (RANGE.test(after) || DATES.test(after) || isHours(after.replace(BETWEEN, '')) || new RegExp(`^${NEAR}$`, 'i').test(said) || (/^(?:sat|sun|wed)$/i.test(said) && !/^(?:\s*[:;|–—-]|\t|[.,]?\s+\p{Lu})/u.test(after)))) return null;
    return NOT_ONE.test(said) && !among ? null : { said, says: `${lead.replace(/^\W+/, '')}${said}` };
  }
  return null;
};
// "Wed 6 Jan Pie night" under another day's words
const innerDay = (line: string) => {
  const said = whenAtStart(line)?.said || '';
  const after = line.slice(line.indexOf(said) + said.length);
  return /[\p{L}\p{N}]/u.test(after) && (/\d/.test(said) || /^\s*[:;|–—-]/.test(after) || (said.length < 6 && /^\s+\p{Lu}/u.test(after))) ? said : '';
};
// "Saturday 9 January, 10am - 4pm" is when the fair is
const OPEN = /\d\s*(?:[ap]m)?\s*(?:[–—-]|to\b|(?:un)?till?\b)\s*\d{1,2}(?:[:.]\d\d)?\s*(?:[ap]m)?$/i;
// "New year sale - Mon 4 Jan 9am", never "Monday - Friday"
const AT_END = new RegExp(`(?<!(?:^|[^£\\d])\\d{1,2}|\\d[ap]m|:\\d\\d|${DAY_NAME})\\s+[|–—-]\\s+([^|–—]{3,40})$`, 'i');
// the 4th of what
const NO_MONTH = /^\W*(?:the\s+)?(\d{1,2}(?:st|nd|rd|th))\s*(?:$|[:,–—-])/i;
const sayDay = (post: ReadPost, among: boolean, monthFirst: boolean, today: string) => {
  if (post.ask || post.unread) return;
  const lines = post.text.split('\n');
  const [first, last] = [lines[0], lines[lines.length - 1]];
  // "Morning (9am)" under a date
  if (post.date) {
    const time = /^\W*(\d{1,2}(?:[:.]\d\d)?\s*[ap]m|\d{1,2}[:.]\d\d)\s*[:–—-](?!\s*\d)/i.exec(first)?.[1];
    const inner = lines.flatMap((l, i) => (i > 0 && innerDay(l) ? [i] : []));
    if (!post.time && lines.length > 1 && isSomeDay(`4 May ${first.replace(/[*_]/g, '')}`)) post.unread = first;
    // "9am: Open for new patients"
    else if (!post.time && time) post.unread = time;
    // another day over more words may be another post, two or more a timetable
    else post.unread = lines.find((l, i) => i > 0 && !lines[i - 1].trim() && lines[i + 1]?.trim() && (isSomeDay(l) || readTime(l))) || (inner.length === 1 && !/:\W*$/.test(lines[inner[0] - 1]) ? innerDay(lines[inner[0]]) : '');
    return;
  }
  const noMonth = NO_MONTH.exec(first)?.[1] || /^\W*(\d{1,2}(?:[:.]\d\d)?\s*[ap]m|\d{1,2}[:.]\d\d)\s*(?:$|[:–—-](?!\s*\d))/i.exec(first)?.[1];
  if (noMonth) return void (post.unread = noMonth);
  const start = whenAtStart(first, among);
  const bare = (l: string) => l.replace(/^[\W_]+|[\s:*_–—)\]-]+$/g, '');
  const led = (l: string) => l.slice(LEADS.exec(l)![0].length);
  const dated = start && !/\d/.test(start.said) && lines.slice(1).map(bare).find((l) => /\d/.test(l) && isSomeDay(l) && readWhen(l, monthFirst, today)?.date);
  const says = dated || start?.says || [AFTER_IT.exec(first)?.[2], AFTER_IT.exec(last)?.[2], AT_END.exec(first)?.[1], AT_END.exec(last)?.[1], ...lines.slice(1).map(bare)].find((said) => said && isSomeDay(led(said)) && !OPEN.test(said.replace(new RegExp(DATED, 'gi'), '')));
  if (!says) return;
  const said = start && says === start.says ? start.said : says.slice(LEADS.exec(says)![0].length);
  const when = readWhen(said, monthFirst, today);
  if (when?.date) return void Object.assign(post, { ...when, ask: 'when', says });
  // "Friday night": the day is clear
  const day = new RegExp(`^${DAY_NAME}(?:\\s+[a-z]+)?$`, 'i').test(said) ? { ...readWeekday(said.split(' ')[0])!, time: '' } : readWeekday(said);
  if (day) Object.assign(post, { ask: 'when', says, time: day.time });
  else post.unread = says;
  return day?.weekday;
};

// The days a post's words hold anywhere, to point out beside the one it goes
// out on: "Join us on Thursday", "ends 31 January", "Mother's Day". Not "every
// Friday", "Mondays", "Monday to Friday", "9/10" or "our 10th year"
const FULL_DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
const USUAL = new RegExp(`\\b(?:every|each|all|most)\\s+(?:other\\s+)?${DAY_NAME}\\b(?:\\s*(?:,|&|\\band\\b|\\bor\\b)\\s*${DAY_NAME}\\b)*|\\b${FULL_DAY}s\\b|\\b${DAY_NAME}\\s+(?:mornings|lunchtimes|afternoons|evenings|nights)\\b|\\b${DAY_NAME}\\s*(?:[–—-]|\\bto\\b|\\b(?:un)?till?\\b|\\bthrough\\b)\\s*${DAY_NAME}\\b`, 'gi');
const OCCASION = `(?:valentine(?:’|')?s?(?:\\s+day)?|(?:mother|father)(?:’|')?s(?:’|')?\\s+day|pancake\\s+day|easter|halloween|bonfire\\s+night|christmas(?:\\s+(?:eve|day))?|boxing\\s+day|new\\s+year(?:’|')?s?\\s+(?:eve|day)|happy\\s+new\\s+year|burns\\s+night|bank\\s+holiday|st\\.?\\s+(?:patrick|george|david|andrew)(?:’|')?s?\\s+day|(?:world|national|international)\\s+(?:[\\w’']+\\s+){1,3}day)`;
const ON = '(?:on|by|until|till|before|from|this|next|closed|open|see you)';
const DAY_WORDS = [
  ...[
    `(?:${DAY_NAME},?\\s+)?(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{1,2}${ORDINAL}(?:\\s+(?:of\\s+)?|-)${SAID_MONTH}|${MONTH}\\.?\\s+(?:the\\s+)?\\d{1,2}${ORDINAL}\\b(?![:%]))`,
    `${DAY_NAME}\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\b(?![:.]?\\d|\\s*[ap]\\.?m)`,
    `(?:${FULL_DAY}|tues?|weds|thur?s?|fri|tomorrow|(?:this|next)\\s+weekend|next\\s+week)\\b`,
    // "this Sat from 10", "on the 14th for soup"
    `(?<=\\b${ON}\\s{1,3})(?:mon|tue|wed|thur?|fri|sat|sun)\\b`,
    `(?<=\\b(?:on|by|until|till|before|from)\\s{1,3}(?:the\\s{1,3})?)\\d{1,2}(?:st|nd|rd|th)\\b`,
    // "ends 31.01", never half past five in the evening
    `(?:0[1-9]|1[3-9]|2\\d|3[01])\\.(?:0[1-9]|1[0-2])\\b(?!\\.?\\d|%|\\s*[ap]\\.?m)`,
    `${OCCASION}\\b`,
  ].map((words) => new RegExp(`(?<![\\p{L}\\d£.,/])${words}`, 'giu')),
  // "January" over the words
  new RegExp(`(?<=(?:^|\\n)[^\\p{L}\\d\\n]{0,20})${MONTH}(?:\\s+20\\d\\d)?(?=\\s*(?:[:–—-]|\\n|$))`, 'giu'),
  /(?<![\p{L}\d])(?:Mon|Tue|Wed|Thur?|Fri|Sat|Sun)\b(?=\.?\s*(?:\d|[&+/:,;)|–—-]|\n|$)|\s+(?:from|at|night|morning|afternoon|evening|and)\b)/gu,
  /(?<![\d/.£])(?!24\/7\b)(?!(\d+)\/\1\b)(?!(?:1\/2|[1-3]\/[34]|\d\/5|(?:\d|10)\/10)\b)(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])\b(?![\d/])/g,
  /(?<![\p{L}\d£.])(?:[12]?\d|3[01])(?:st|nd|rd|th)\b(?!\s+(?!(?:at|and|from|of|or|to|until)\b)\p{Ll})/gu,
];
const daysIn = (text: string) => {
  const left = text.replace(USUAL, (usual) => ' '.repeat(usual.length));
  const found = DAY_WORDS.flatMap((words) => [...left.matchAll(words)].map((m) => ({ at: m.index!, said: m[0].trim() })));
  // the longest of those at one place, and "you may 2 or 3 times" is no 2 May
  return found.filter(({ at, said }) => !/^may\b/.test(said) && !found.some((f) => f.said.length > said.length && f.at <= at && f.at + f.said.length >= at + said.length))
    .sort((a, b) => a.at - b.at).map(({ said }) => said);
};
// The first of them, or the first that isn't the day a post goes out on
export const mentionsDay = (text: string, date = '', monthFirst = false) =>
  daysIn(text).find((said) => {
    if (!date) return true;
    // "the 29th" says no month
    if (/^\d+\p{L}+$/u.test(said)) return parseInt(said, 10) !== dayjs(date).date();
    return /\d/.test(said) ? readWhen(said, monthFirst, date)?.date !== date : !namesDay(said) || weekdayOf(said) !== dayjs(date).day();
  }) || '';
// a cell of a sheet can say it in fewer words: "fri", "sat am", "the 9th please"
const nearDay = (cell: string) =>
  !!mentionsDay(cell) || (cell.length < 25 && new RegExp(`\\b(?:${DAY_NAME}|today|tonight|weekend|\\d{1,2}(?:st|nd|rd|th))\\b`, 'i').test(cell));

// Not for customers: "Hi Karen, here’s the posts", "Note to self: ask Dad",
// "[28/12/2026, 08:16:10] Jo: ", an email’s first lines
const PRIVATE = new RegExp(`^\\W*(?:to ?do\\s*(?::|$)|(?:(?:hi|hey|hello)\\b[^\\n]{0,20}\\s)?(?:please )?(?:can|could) (?:you|u) (?:please )?(?:put|post|schedule) (?:this|these|them|those)\\b|let me know what you think\\b|(?:cheers|ta)\\s*\\n|(?:cheers|ta)\\W*$|(?:kind|best|warm|many) (?:regards|wishes)\\s*,?\\s*\\n|(?:sent from|get) outlook\\b|\\d{1,2}:\\d\\d(?: ?[ap]m)?, \\d{1,2}\\/\\d{1,2}\\/\\d{4}\\]|notes? (?:to self|for you)\\b|nb\\b|n\\.b\\.|note:|draft\\s*[-:–(]|don(?:’|')t post\\b|let me know if you need (?:any )?(?:more )?(?:photos|pictures|pics|images|changes)\\b|(?:hi|hiya|hey|hello|dear|morning)\\b[^\\n]*\\b(?:posts|post (?:these|this|them)|these are|for the page|attached|below)\\b|sent from my\\b|(?:hi|hiya|hey|hello|dear)\\s+\\w+\\W*$|(?:many |kind |best |warm )?(?:thanks|regards|wishes)\\b\\W*(?:\\w+\\W*){0,2}$|(?:from|sent|subject|to|cc):|\\d{1,2}\\/\\d{1,2}\\/\\d{4}, \\d|(?:[a-z]+ ){0,3}posts$|${MONTH}(?:\\s+20\\d\\d)?\\W*$)`, 'i');

// ------------------------------------------------------- the whole list

// We can't know every way to say when, or every line that isn't for a post. So
// no list goes out before its owner has seen every post by day, with what in it
// may have been read wrong named above them. These would rather see too much
// than too little.
const DAY_SIGNS = [
  new RegExp(`\\b(?:${FULL_DAY}s?|tues?|weds|thur?s?|fri|(?:on|by|this|next|from|until|till) (?:mon|wed|sat|sun)|jan(?:uary)?|feb(?:ruary)?|april|june|july|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b`, 'gi'),
  /\b(?:Mon|MON|Wed|WED|Sat|SAT|Sun|SUN|Mar(?:ch)?|MAR(?:CH)?|Apr|APR|May|MAY|Jun|JUN|Jul|JUL)\b/g,
  /\b\d{1,2}(?:st|nd|rd|th)\b|\b(?:on|by|from|until|till|before|after) the \d{1,2}\b/gi,
  /(?<![\d/.£$€])(?!24\/7\b)(?!(\d+)\/\1\b)(?!(?:1\/2|[1-3]\/[34]|\d\/5|(?:\d|10)\/10)\b)(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{1,2}\.\d{1,2}\.\d{2,4})(?![\d/%]|\s*(?:years?|yrs?|months?|mins?|minutes|hours|hrs|people|kg|g|ml|mm|cm|m|miles|percent)\b)/g,
  /(?<![\d.:£$€])\d{1,2}[:.][0-5]\d(?![\d%]|\s*(?:kg|g|ml|mm|cm|m|miles|stars?)\b)|\b\d{1,2}\s*(?:[ap]\.?m\b|o(?:’|')?clock)|\b(?:noon|midday|midnight)\b/gi,
  /(?:^|\n)\W{0,4}(?:(?:early |mid[ -]?|late )?(?:morning|lunch(?:time)?|afternoon|evening|night)|am|pm|today)\b(?=\s*(?:[:|–—-]|\n|$))/gi,
  /\b(?:tomorrow|tonight|weekends?|fortnight(?:ly)?|weekly|daily|(?:next|last|first|second|third|\d+(?:st|nd|rd|th)|every|each|one|a|per|other) week|every (?:other|second|third) day|week (?:\d+|of|commencing|beginning|starting|ending|after|one|two|three|four)|weekly|w\/c|wk ?\d+|day \d+)\b/gi,
  new RegExp(`\\b(?:${OCCASION}|new year|christmas|xmas|black friday|ramadan|eid|diwali|hanukkah|lent|advent)\\b`, 'gi'),
  /\b[A-Z][\w’']+ Day\b/g,
  // "07 / 01 / 2027", "0900: Soup", "half 6: Soup", "in two weeks"
  /\b\d{1,2} ?[/.-] ?\d{1,2} ?[/.-] ?\d{2,4}\b/g,
  /(?:^|\n)\W{0,4}(?:(?:[01]\d|2[0-3])[0-5]\d(?: ?h(?:ou)?rs)?|(?:half|quarter) (?:past |to )?\w{1,6}|tea ?time|breakfast|brunch|dinner(?: ?time)?|(?:first|last) thing|later|then|next|after that|pay ?day|whenever|any ?time|some ?time[^\n:.)]{0,20})(?=\s*(?:[:)|–—-]|\n|$))/gi,
  /\b(?:days?|weeks?|months?) (?:later|after)\b|\b(?:start|beginning|middle|end) of (?:the |this |next )?(?:week|month|year)\b|\bin (?:an?|one|two|three|four|a few|\d{1,2}) (?:days?|weeks?|months?)\b|\b(?:no|which|what|any) (?:date|day|time)\b|\b(?:not sure|don(?:’|')?t know|unsure) (?:when|what day|which day)\b/gi,
  // "4.1 New soup"
  /(?:^|\n)\s*\d{1,2}\.\d{1,2}(?=\s+\p{L})/gu,
];
// in the order they come, and "Monday 14 March" as one
const daySigns = (text: string) => {
  const spans: [number, number][] = [];
  DAY_SIGNS.flatMap((sign) => Array.from(text.matchAll(sign), (m) => [m.index! + m[0].search(/[\p{L}\d]/u), m.index! + m[0].length]))
    .sort((a, b) => a[0] - b[0])
    .forEach(([from, to]) => {
      const last = spans[spans.length - 1];
      if (last && (from < last[1] || /^,?[ \t]{1,3}(?:\d{1,2}[ \t]{1,3})?(?:of[ \t])?$/.test(text.slice(last[1], from)))) last[1] = Math.max(last[1], to);
      else spans.push([from - (/\b\d{1,2}[ \t]$/.exec(text.slice(Math.max(0, from - 4), from))?.[0].length || 0), to]);
    });
  return spans.map(([from, to]) => text.slice(from, to));
};

// what an assistant, an email or a note to a colleague says, and what is left
// of a list, on a line of a post
const TALK_SIGNS = [
  /\b(?:posts?|captions?|drafts?|versions?|options?|hashtags?|chat ?gpt|gemini|copilot|claude|tone|tweak|adapt(?:ed)?|wording|reworded?|characters|words?\)|copy|paste|schedule|approved?|(?:let|give|send|tell|want|ask) me|(?:would|do) you (?:like|want|need)|if you(?:(?:’|')?d| would) like|if you (?:want|need) (?:me|any|more)|as (?:you )?(?:asked|requested)|feel free|happy to|i can|i could|i(?:’|')ve|i have|i left|i kept|(?:content|posting|social media) (?:plan|calendar|ideas)|shout|regards|speak soon|sent from|notes?|nb|to ?do|tb[ac]|reminder to|images?|visuals?|graphics?|carousel|reels?|photo (?:of|idea|from)|picture of|use the (?:photo|picture)|hook|cta|why (?:it|this) works|goal|theme|check important|any of these|these (?:will|should|would|work|are)|swap|don(?:’|')?t forget to add|your (?:own|business|audience|followers|page|brand|logo|booking link|café|cafe|shop|salon|pub|restaurant|team))\b|^\W*(?:ask (?!us|for|about)|only if|same time|(?:this|it) (?:one )?goes out|pic\b)|\bhope (?:that|this|these|it|they) helps?\b/iu,
  /^\W*(?:hi|hiya|hey|hello|dear|morning|good morning|afternoon|thanks|many thanks|cheers|best|tip|here (?:is|are)|here(?:’|')s|sure|of course|certainly|absolutely|great)\b[^.!?]{0,40}[,:.!]*$/i,
  /^\s*(?:\d\uFE0F?\u20E3|[-*•·▪◦–—]|\d{1,3}[.)]|#{1,6}|>)\s|\||\*\*|^\s*[[(].*[\])]\s*$|:\s*$/,
];
const wordsIn = (line: string): string[] => line.match(/[\p{L}\d]+(?:[’'.@/-][\p{L}\d]+)*/gu) || [];
const isOdd = (line: string, at: number) => {
  const words = wordsIn(line);
  if (/^\s*[#@]/.test(line) && !/\s#+\s|^#+\s/.test(line)) return false;
  // what is left of "(blank)"
  if (/^[^(]*[\p{L}\d]\)\s*$/u.test(line) && words.length < 5) return true;
  return !words.length ? !/\p{Extended_Pictographic}/u.test(line) : (words.length < (at ? 5 : 3) && !/[.!?)…]\W*$/.test(line)) || TALK_SIGNS.some((sign) => sign.test(line));
};

// what a column says of a post that has gone out, or isn't to go yet
const NOT_READY = /\b(?:posted|published|scheduled|sent|gone|done|used|completed?|expired|duplicate|drafts?|(?:on )?hold|pending|to ?do|tb[ac]|(?:a)?wait(?:ing)?|parked|paused|skip(?:ped)?|cancel(?:led|ed)?|reject(?:ed)?|declined|archived?|unapproved|not|don(?:’|')?t|need(?:s|ed)?|in progress|wip|unfinished|review)\b|^\W*(?:old|live|ideas?|no?|x)\W*$/i;
// "Skip this one", "need something about the raffle", "Soup is on. POSTED"
const NOT_NOW = /^\W*(?:skip(?: (?:this|it|that|one|week))?(?=\W*$|[,.;:–—-]|\s+(?:one|week|post|for|until|till)\b)|(?:don(?:’|')?t|do not) (?:use|post|send|publish|share)(?=\W*$|\s*[,.;:–—-]|\s+(?:this|it|that|these|them|yet|until|till)\b)|need:? (?:something (?:about|for|on|from)\b|words\b|an? (?:photo|picture)\b))|(?<!\byou )\bposted\b|[[(](?:done|sent|out)\b|^\W*done\)|\balready (?:out|sent)\b/i;
// "Jo - don't put this up until Mrs Hill has said yes", "[Photo: the van]",
// "something about the raffle, Jo has the details"
const NOTES = [
  /\b(?:don(?:’|')?t|do not|not to) (?:put (?:(?:this|it|that|these|them) (?:up|out)\b|(?:up|out) (?:yet|until|till)\b)|(?:post|publish|upload|schedule) (?:this|it|that|these|them|until|till|yet)\b|(?:use|send|share) (?:(?:this|it|that|these|them) )?(?:one|yet|post)\b)/i,
  /\b(?:until|till|once)\b[^.!?\n]{0,60}\b(?:has|have) (?:said (?:yes|ok(?:ay)?)|agreed|approved|confirmed)\b|\bhasn(?:’|')?t (?:said (?:yes|ok(?:ay)?)|agreed|approved|confirmed)\b/i,
  /\bhas the (?:details|info|photos?|pictures?|words|wording)\b|\bblur (?:her|his|the|their|out)\b|\brepeat the (?:one|post)\b/i,
  /\bcheck (?:with (?!us\b|your\b|our\b|the\b)|(?:the )?(?:prices?|dates?|spelling|photos?)(?: with\b|\W*$))/i,
  /^\W*(?:something|a post) (?:about|on)\b(?![^\n]{30,}[.!?]\W*$)/i,
  /^\W*(?!(?:how|what|when|where|time|ready|text|ring|call|reply|email|message|phone|dm|press|click|tap) )\p{L}+ to (?:write|confirm)\b/iu,
  /^\s*[[(][^\])\n]*\b(?:photos?|pics?|pictures?|images?|videos?|graphic|logo|link|caption|notes?|check|draft|tb[ac]|to ?do)\b[^\])\n]*[\])]\s*$/i,
  /\b[Aa]sk (?!(?:Us|The|For|About|Your|Our|Me)\b)\p{Lu}\p{Ll}+\b(?! (?:about|for)\b)/u,
];
const TICK = /^\s*(?:[✓✔☑✅]|\[x\])/iu;

// "Teatime: Pie", "Week1 - Soup", "2027/01/04 Soup": what comes first may not be
// for the words
const LABEL = /^(?:(?=[^:\n]{0,70}\p{L})[^\p{L}\d]{0,4}[\p{L}\d][^\s:]{0,20}(?: [^\s:]{1,20}){0,2}:(?=\s*[^\s/])|[^\p{L}\d]{0,4}[\p{L}\d][^\s:]{0,20}(?: [^\s:]{1,20}){0,2} ?[–—-] (?=\S)|[^\p{L}\d]{0,4}\d[\d ./-]{1,12}\d(?![\d%]))/u;

// in the cell for the words: "tbc", "Rest day", "???"
const NO_POST = /^[^\p{L}\n]+$|^\W*(?:\p{L}+|(?:rest|no|day|not|nothing|leave|to be|bank|ask(?! (?:us|about|for|me)\b)) .{0,20})\W*$/iu;
// Excel's own dates, as people write them
const plainDates = (text: string) => text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (date) => (dayjs(date, 'YYYY-MM-DD', true).isValid() ? dayjs(date).format('D MMM YYYY') : date));
export const quoted = (said: string[], most = 4) => {
  const some = [...new Set(said.map((s) => ([...s].length > 60 ? `${[...s].slice(0, 60).join('').trim()}…` : s)))];
  const shown = some.slice(0, some.length > most ? most - 1 : most).map((s) => `“${s}”`);
  if (some.length > shown.length) shown.push(`${some.length - shown.length} more`);
  return shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
};
// A post on a date of its own says when by itself, unless a line further on
// does too, or a few words at its top do: those may be the next post's
const hasOwnDay = (post: ReadPost) => {
  if (post.unread || post.ask === 'when') return true;
  const isTop = (line: string) => wordsIn(line).length < 7 && !/[.!…]\W*$/.test(line);
  return !!post.date && !post.isWorkedOut && !daySigns(post.text.split('\n').filter((l, i) => i || isTop(l)).join('\n')).length;
};

// "Pie night." and "raffle prizes", among posts that all end as a sentence does
const isEnded = (text: string) => /[.!?…)”"’]\s*$|\p{Extended_Pictographic}\uFE0F?\s*$|(?:#|@|https?:|www\.)\S*\s*$|\d\s*$/u.test(text);

// What in the words that go out may not be meant to
export const doubts = (texts: string[], isSheet = false) => {
  const labels = isSheet ? [] : texts.flatMap((t) => LABEL.exec(t)?.[0].trim() || []);
  const last = texts.length - 1;
  // "Hope that helps!" and "Anything else?"
  const isShort = (t: string, i: number) => last > 1 && (!i || i === last) && t.length < 80 && wordsIn(t).length < 5 && /[!?]\W*$/.test(t);
  const open = texts.filter((t) => !isEnded(t));
  const isFew = last > 1 && open.length <= Math.max(1, texts.length / 4);
  // of a long line, only the sentence that is a note
  const notes = texts.flatMap((t) => t.split('\n').flatMap((line) => {
    const isNote = (words: string) => [NOT_NOW, ...NOTES].some((sign) => sign.test(words));
    if (!isNote(line)) return [];
    const sentences = line.length > 60 ? line.split(/(?<=[.!?])\s+/).filter(isNote) : [];
    return sentences.length ? sentences : [line];
  }));
  const others = texts.flatMap((t, i) => {
    const lines = t.split('\n').filter((l) => l.trim());
    if (isShort(t, i) || (isSheet && (PRIVATE.test(t) || NO_POST.test(t) || (i > 0 && i === last && TALK_SIGNS.some((sign) => sign.test(t)))))) return [t];
    const odd = isSheet ? [] : t.split('\n').filter((l, at) => l.trim() && isOdd(l, at));
    // an invitation at the end of a post often has no full stop
    const isOpen = lines.length === 1 && isFew && open.includes(t) && !odd.length && (/^\W*\p{Ll}/u.test(t) || wordsIn(t).length < 5);
    return isOpen ? lines : odd;
  });
  // what is surely a note comes first, and is always shown
  const odd = [...notes, ...others.filter((o) => !notes.some((n) => o.includes(n)))];
  return [
    labels.length > 1 && `Some posts start with ${quoted(labels)}. That goes out too.`,
    odd.length && `${quoted(odd.map(tidy), Math.max(4, new Set(notes).size + 1))} may not be for posting.`,
  ].flatMap((c) => c || []);
};

const checked = (list: ReadList, whole: string, { beside = '', notes = [] as string[] } = {}): ReadList => {
  const { posts } = list;
  const days = daySigns(posts.every(hasOwnDay) ? beside : whole);
  // on some of the posts and not on others
  const ticked = (list.isSheet ? posts.map((p) => p.text) : whole.split('\n')).filter((l) => TICK.test(l));
  const checks = [
    ...notes,
    ticked.length > 0 && ticked.length < posts.length && `${quoted(ticked)} ${new Set(ticked).size === 1 ? 'has a tick. Check that you want it' : 'have a tick. Check that you want them'} to go out.`,
    days.length && `Your list mentions ${quoted(days.map(plainDates))}. Check the days.`,
    !days.length && posts.some((p) => p.isWorkedOut) && 'We worked out some of the days. Check them.',
  ].flatMap((c) => c || []);
  return checks.length && posts.length ? { ...list, checks } : list;
};

// Whether an assistant wrote this list. Only then does anything but the split
// change the words: an owner's own go as they were typed.
const isAssistants = (text: string) =>
  text.split('\n').filter((l) => HEADING.test(l) || HEADING.test(AFTER_IT.exec(l)?.[1] || '') || /^\s*post\s*#?\s*\d{1,3}\s*:?\s*$/i.test(l) || anyHead(l)?.marked).length > 1 ||
  labelsIn(text).filter((l) => isTheirs(l) || /caption/i.test(l.name)).length > 1 ||
  // "Date:" and "Post:" over each, or over the only one
  (['time', 'words'] as Label[]).every((label) => labelsIn(text).filter((l) => l.label === label).length > 1) ||
  (/^(?:time|when)$/.test(labelOf(text.trim().split('\n')[0])?.label || '') && labelsIn(text).filter((l) => l.label === 'words').length === 1);

// a page copied whole: "You said: ... ChatGPT said: ..."
const SPEAKS = /^(?:you|chatgpt|claude|gemini|copilot|assistant) said:?\s*$/i;
const withoutTalk = (whole: string) => {
  const lines = whole.replace(/\r\n?/g, '\n').split('\n');
  const spoke = lines.map((l) => SPEAKS.test(l.trim())).lastIndexOf(true) + 1;
  const pasted = spoke ? lines.slice(spoke).join('\n') : whole;
  const parts = pasted.replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/);
  const said: string[] = spoke ? [tidy(lines.slice(0, spoke).join('\n'))] : [];
  // "Of course!" on a line or in a paragraph of its own before it
  const linesOf = (p: string) => tidy(p).split('\n').filter((l) => l.trim());
  const opening = parts.findIndex((p) => !linesOf(p).every((l) => GREETS.test(l)));
  const opens = opening >= 0 && opening < parts.length - 1 && parts[opening].length < 400 && isOpening(linesOf(parts[opening]).pop() || '') && linesOf(parts[opening]).slice(0, -1).every((l) => GREETS.test(l));
  const theirs = opens || !!spoke || isAssistants(pasted);
  const top = (p: string) => p.split('\n').find((l) => l.trim() && !isWeek(l) && !DASHES.test(l)) || '';
  // a day or a number over each post
  const starts = parts.map((p) => !!anyHead(top(p)) || NUMBER.test(top(p)));
  const [first, last] = theirs && starts.filter(Boolean).length > 1 ? [starts.indexOf(true), starts.lastIndexOf(true)] : [opens ? opening + 1 : 0, 0];
  let end = parts.length;
  const tips = parts.findIndex((p, i) => theirs && i > last && i > 0 && isTips(p) && !parts.slice(i).some(isOwn));
  if (tips > 0) end = tips;
  // lines of dashes between the posts, and one more before the assistant's last words
  const ruledOff = parts.findIndex((p, i) => i > last && i < end && DASHES.test(p));
  const isRuled = last > first && parts.filter((p, i) => i > first && i < last && DASHES.test(p)).length >= starts.filter(Boolean).length - 1;
  if (isRuled && ruledOff > 0 && !HEADING.test(parts[ruledOff + 1] || '')) end = Math.min(end, ruledOff);
  const isLast = (p: string) => DASHES.test(p) || CLOSING.test(tidy(p)) || (theirs && !isOwn(p) && POSTS.test(p) && AFTERWARDS.test(tidy(p).replace(/\n/g, ' ')));
  while (end > Math.max(first, last) + 1 && isLast(parts[end - 1].replace(/^\s*-{3,}\s*\n/, ''))) end--;
  // the heading of the first week stays with it
  const above = parts.slice(0, first);
  const kept = above.filter((p) => isWeek(p.trim()));
  said.push(...[...above.filter((p) => !kept.includes(p)), ...parts.slice(end)].flatMap((p) => tidy(p.split('\n').filter((l) => !DASHES.test(l) && !/^\s*```/.test(l)).join('\n')) || []));
  return { text: said.length ? [...kept, ...parts.slice(first, end)].join('\n\n') : pasted, said, theirs, opens, spoke: spoke > 0 };
};

const IDEA = /^\W*[📸📷🖼🎥]\uFE0F?\W*(?:a |an )?(?:photo|picture|image|video|graphic)s? (?:of|showing|with)\b/iu;

// One post out of an assistant's piece: its day, its labels and its headings
// go, and the card says which lines were left out
const readTheirs = (piece: string, byDay: boolean, monthFirst: boolean, today: string): OnDay => {
  const post = empty();
  const aside: string[] = [];
  let weekday = -1;
  // "📸 Photo of the team outside the garage"
  const [ideas, others] = [true, false].map((is) => piece.trim().split('\n').filter((l) => IDEA.test(l) === is));
  let lines = others.length ? others : ideas;
  if (others.length) aside.push(...ideas.map((l) => tidy(l).replace(ICONS, '')));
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
    else if (isSomeDay(AFTER_IT.exec(words)?.[2] || '')) {
      const [, about, when] = AFTER_IT.exec(words)!;
      aside.push(about);
      if (!read(when)) post.unread = when;
    } else if (labelOf(words)?.label === 'when' || labelOf(words)?.label === 'time') {
      // "(Best time: 5pm)" beside the day
      if (!read(labelOf(words)!.value)) post.unread = labelOf(words)!.value;
    } else if (!read(words)) {
      const [, first, more] = /^(.{3,30}?)\s+[–—-]\s+(.+)$/.exec(words) || [];
      if (first && read(first)) aside.push(more);
      else if (new RegExp(`^${DAY_NAME}\\s+\\d`, 'i').test(words) || STARTS.exec(words)?.[0] === words) post.unread = words;
      else aside.push(words);
    }
  };
  const head = byDay ? headOf(lines[0], monthFirst, today) : null;
  if (head) {
    Object.assign(post, { date: head.date, time: head.time, unread: head.unread, meant: head.meant });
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
    const isOwn = (found?.label === 'about' && !/^why\b/i.test(found.name)) || found?.label === 'time' ? !labelled && kept.some((l) => l.trim()) : found?.label === 'platform';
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
  const isWhen = rest.length > 0 && !MARKS.test(first) && read(first.replace(ICONS, '').replace(/[:\-–—]\s*$/, ''));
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
  const read = headOf(first, monthFirst, today);
  // among posts without dates, "5/5" is what a customer gave
  const head = read?.unsure && !byDay ? null : read;
  const when = rest.length && !read?.unsure ? readWhen(alone, monthFirst, today) : null;
  // "5:30pm" can be on the line under the day
  const under = (time: string) => {
    const below = rest.join('\n').trim().split('\n');
    const own = !time && below.length > 1 && readTime(below[0]);
    return own ? { time: own, text: below.slice(1).join('\n').trim() } : { time, text: below.join('\n') };
  };
  if (head?.date && rest.length && ONLY_PLATFORMS.test(head.words)) return { post: { ...post, date: head.date, ...under(head.time), channels: head.words }, weekday: head.weekday };
  if (head?.unread && !head.words && rest.length && (byDay || head.weekday < 0)) return { post: { ...post, ...under(head.time), unread: head.unread, meant: head.meant }, weekday: head.weekday };
  if (head?.date && !head.words && rest.length) return { post: { ...post, date: head.date, ...under(head.time) }, weekday: byDay ? head.weekday : -1 };
  if (when) return { post: { ...post, ...when, text: rest.join('\n').trim() }, weekday: when.date && head && byDay ? head.weekday : -1 };
  // "29 December: Scones today.", where every post starts with its date
  if (byDay && head && (head.date || head.unread)) {
    const said = first.slice(0, first.length - head.words.length).replace(/^[*•-]\s+/, '').replace(/[\s:|)–—-]+$/, '');
    const text = [head.words, ...rest].join('\n').trim();
    // "31 December: 12:00" may be all of the words
    if (!text) return { post: { ...post, unread: said, meant: head.date || head.meant }, weekday: -1 };
    // what a customer gave may be the start of the words
    if (head.unsure) return { post: { ...post, unread: said, meant: head.meant }, weekday: -1 };
    // "1 January: closed" says nothing without its day
    const words = isHours(text) ? {} : { text, aside: said };
    return { post: { ...post, date: head.date, time: head.time, unread: head.unread, ...words }, weekday: head.weekday };
  }
  if (rest.length && head && byDay && !head.words) return { post: { ...post, ...under(head.time) }, weekday: head.weekday };
  // "Monday 7pm: Quiz night"
  if (head?.time && head.words && head.weekday >= 0 && !head.date && !isHours(head.words)) {
    const says = first.slice(0, first.length - head.words.length).replace(/[\s:|–—-]+$/, '');
    return { post: { ...post, time: head.time, ask: 'when', says }, weekday: head.weekday };
  }
  return { post, weekday: head && byDay && !head.date && !head.time ? head.weekday : -1 };
};

// "Monday: New week, hot coffee": the day can go when each post is on its own
// day and no line inside one starts with another. "Monday: closed" and
// "Tuesday: 9 till 5" are a list's own words
const ON_DAY = new RegExp(`^\\s*(?:[-*•]\\s+)?(?:week\\s*\\d{1,2}\\s*[,–—-]?\\s*)?(?:\\d{1,3}[.)]\\s+)?(${DAY_NAME})(?:\\s*:\\s*|\\s+[|–—-]\\s+)(?=\\S)`, 'i');
const ANY_DAY = new RegExp(`^\\s*(?:[-*•]\\s+)?${DAY_NAME}\\b`, 'i');
const SHUT = /^(?:we(?:(?:’|')re| are) )?(?:closed|shut)\b|^\d{1,2}(?:[:.]\d\d)?\s*(?:am|pm)?\s*(?:[-–—]|to\b|(?:un)?till?\b)\s*(?:\d|noon|late|midnight)/i;
const HOURS = /^(?:\d{1,2}(?:[:.]\d\d)?(?:am|pm)?|am|pm|we(?:’|')re|we|are|open|closed|shut|from|to|(?:un)?till?|and|for|all|day|late|early|noon|midnight|kitchen|bar|shop|breakfast|lunch|dinner|by|appointment|only|as|usual|normal|hours)[.!]?$/i;
const isHours = (text: string) => SHUT.test(text) || (/\d|open|closed|shut/i.test(text) && text.trim().split(/[\s,;&/–—-]+/).every((w) => HOURS.test(w)));
const isOnDay = (h: ReturnType<typeof anyHead>, text: string) =>
  !!h && h.weekday >= 0 && !h.date && !(h.words ? isHours(h.words) : isHours(text.trim().split('\n').slice(1).join(' '))) && !!(h.words || text.trim().includes('\n'));
const isOnItsDay = (post: ReadPost) => {
  const { text, date } = post;
  if (post.ask === 'when') return true;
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
  // its day over one post, however many paragraphs it has
  const top = headLine(text);
  const isDay = (l: string) => anyHead(l)?.words === '' || !!readTime(l) || (!!whenAtStart(l) && !/[\p{L}\p{N}]/u.test(l.slice(l.indexOf(whenAtStart(l)!.said) + whenAtStart(l)!.said.length)));
  if (!days.length && !theirs && (ways[0] === 'gaps' || ways[0] === 'lines') && isDay(top) && !text.split('\n').some((l) => l.trim() !== top.trim() && (anyHead(l) || isDay(l)))) return ['one', ...ways];
  // "Date:", "Time:" and "Post:" of a single one
  if (labelsIn(text).filter((l) => l.label === 'words').length === 1 && /^(?:time|when)$/.test(labelOf(top)?.label || '')) return ['one', ...ways];
  if (days.length) {
    // first when an assistant's, or when each day is a line of its own
    // or a date of its own, with nothing between them that starts without one
    const heads = days.map((d) => anyHead(headLine(d)));
    const sure =
      theirs || heads.every((h) => h?.words === '') || (ways[0] === 'numbers' && days.length > many('numbers') && text.split('\n').every((l) => !NUMBER.test(l) || /^\W*week\b/i.test(l))) ||
      // more than one in a paragraph, or a week's own heading over them
      heads.every((h) => h?.words && !h.odd) && (text.split('\n').some(isWeek) || partsOf(text, 'gaps').every((p) => p.split('\n').filter((l) => anyHead(l)?.words).length > 1)) ||
      (heads.every((h) => h?.date || h?.unread) && partsOf(text, 'gaps').every((p) => !headLine(p) || anyHead(headLine(p))));
    const more = (['dashes', 'numbers'] as Split[]).filter((way) => many(way) > days.length);
    ways.splice(sure ? more.length : ways.filter((w) => w !== 'lines').length, 0, 'days');
  }
  return text.trim() ? [...ways, 'one'] : [];
};

export const readPieces = (pasted: string, split: Split, usualMonthFirst: boolean, today: string): ReadList => {
  const monthFirst = isMonthFirst(pasted.split('\n'), usualMonthFirst);
  // one post out of a list that could be more is all of it
  const whole = split === 'one' && splitsOf(pasted)[0] !== 'one';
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
  const allHeads = parts.map((p) => headOf(headLine(p), monthFirst, today));
  const byDay = split === 'days' || (parts.length > 1 && allHeads.every((h) => h) && allHeads.some((h) => !h!.unsure));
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
    const own = theirs || !heading || !isWeek(top) || !p.trim().includes('\n') ? p : p.trim().split('\n').slice(1).join('\n');
    const day = (theirs ? readTheirs : readOwn)(own, byDay, monthFirst, today);
    const from = heading ? weekStart(heading, monthFirst, today) : undefined;
    // "Week 2: 5 January" over a post with no day of its own
    if (from && !byDay && isWeek(top) && !day.post.date && !day.post.unread && day.weekday < 0) Object.assign(day.post, { unread: dayjs(from).format('D MMMM'), meant: from });
    return { ...day, week: named || week, from };
  });
  // "Saturday 9 January: Craft fair" says when the fair is, and then so may the others
  const dated = theirs || !allHeads.some((h, i) => byDay && !read[i].post.date && h?.date);
  // a post with a date of its own says how far the list has got
  const onDays = read.filter((r) => r.weekday >= 0 || r.post.date);
  // after a day that can't be right, nobody can say which Wednesday comes next
  if (byDay && allHeads.some((h) => h?.unread && h.weekday < 0)) onDays.filter((r) => !r.post.date).forEach((r) => (r.post.unread = dayjs(today).day(r.weekday).format('dddd')));
  else if (dated) {
    if (onDays[0] && !onDays[0].from && !heading) onDays[0].from = weekOver(talk.said, monthFirst, today);
    setDates(onDays, today);
    startSooner(onDays, read.map((r) => r.post), pasted.split('\n'), today);
  }
  // "Week 1" to "Week 4", one post each: a week apart
  if (split === 'numbers' && read.every((r) => !r.post.date && !r.post.unread)) {
    const lines = text.split('\n');
    const at = numberedAt(lines);
    if (at.every((i) => /^\W*week\b/i.test(lines[i]))) read.slice(-at.length).forEach(({ post }, i) => Object.assign(post, { date: weeksOn(today, i), isWorkedOut: true }));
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
  const heads = byDay ? [] : allHeads.map((h) => (h?.words && (h.date || (h.unread && h.weekday < 0)) ? h : null));
  if (heads.filter((h) => h).length > 1 && heads.some((h) => h && !h.unsure)) {
    heads.forEach((h, i) => {
      const { post } = read[i];
      if (h && !post.date && !post.unread) {
        const meant = h.date || h.meant;
        Object.assign(post, { unread: h.unread || dayjs(h.date).format('D MMMM'), time: h.time, ...(meant && { meant }) });
      }
    });
  }
  // lines that came to nothing but what was left out go with the post above
  const posts = read.reduce<ReadPost[]>((all, { post }) => {
    if (post.text || !all.length) all.push(post);
    else if (post.aside) all[all.length - 1].aside = [all[all.length - 1].aside, post.aside].filter(Boolean).join('. ');
    return all;
  }, []);
  const answer = posts.filter((p) => p.text).map((p) => settle(p, monthFirst, today));
  // a day still in the words: "Monday: Pie" under "Hi Sam"
  const among = answer.some((p) => /^\W*\d{1,2}\/\d/.test(p.text) && whenAtStart(p.text.split('\n')[0]));
  setDates(answer.flatMap((post) => {
    if (!whole && !post.date && !post.unread && !post.ask && isList(post)) post.ask = 'post';
    const weekday = sayDay(post, among, monthFirst, today);
    return weekday === undefined ? [] : [{ post, weekday }];
  }), today);
  // where words beside the posts are nothing but a day, the others may have one too
  const alone = answer.find((p) => isBareDay(p.text));
  if (alone && !whole) answer.filter((p) => !p.date && !p.unread && !p.ask).forEach((p) => (p.unread = alone.text));
  // words over "1." that no list starts with, or an assistant's first ones
  const isTopped = (split === 'numbers' && numberedAt(text.split('\n'))[0] > 0) || (talk.spoke && !talk.opens && split === 'gaps');
  if (!whole) askAbout(answer, split, theirs || talk.opens, isTopped);
  return checked({ posts: answer, unused: [], said: whole ? [] : talk.said }, pasted, { notes: split === 'lines' ? ['Each line is a post of its own.'] : [] });
};

// Cells copied from a spreadsheet arrive with tabs between them, a table from
// an assistant with lines. One without a column of posts is part of a post.
const COUNTED = /^\s*(?:\d{1,3}[.)]|[*•·▪◦–-])\t[^\t]*$/;
const isRule = (line: string) => /^[\s|:-]+$/.test(line);
const ruled = (text: string) => {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 1 && l.startsWith('|') && l.endsWith('|'));
  const rows = lines.filter((l) => !isRule(l)).map((l) => l.slice(1, -1).split(/(?<!\\)\|/).map((c) => tidy(c.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n'))));
  return lines.some(isRule) && rows[0]?.map(fieldOf).includes('text') ? rows : null;
};
// "date,time,post", as an assistant writes a spreadsheet out
const isSeparated = (text: string) => {
  const names = text.trim().split(/\r?\n/)[0].replace(/"/g, '').split(',').map(fieldOf);
  return names.length > 1 && names.includes('text') && names.filter(Boolean).length > names.length / 2;
};
export const isCells = (text: string) => {
  if (isSeparated(text)) return true;
  // a cell in quotes can hold lines of its own
  const lines = text.replace(/(^|\t)"[^"]*(?:""[^"]*)*"(?=\t|\r?\n|$)/gm, (cell) => cell.replace(/\n/g, ' ')).split(/\r?\n/).filter((l) => l.trim());
  const tabbed = lines.filter((l) => l.includes('\t'));
  // "1.", a tab and the words are a list from Word
  return !!ruled(text) || (tabbed.length > lines.length / 2 && !tabbed.every((l) => COUNTED.test(l)));
};
export const readCells = (text: string, monthFirst: boolean, today: string): ReadList => {
  const table = ruled(text);
  if (!table && isSeparated(text)) return readSeparated(text, monthFirst, today);
  if (!table) return readTable(cells(text.replace(/\r\n?/g, '\n'), '\t'), monthFirst, today);
  const around = text.split(/\r?\n/).filter((l) => !/^\s*\|.*\|\s*$/.test(l) && !DASHES.test(l)).join('\n').split(/\n[ \t]*\n+/).map(tidy).filter(Boolean);
  return readTable(table, monthFirst, today, text.slice(0, text.indexOf('|')).split('\n'), around);
};

export const readSeparated = (text: string, monthFirst: boolean, today: string) => {
  const plain = text.replace(/\r\n?/g, '\n');
  // Excel's own first line, which names what is between the cells
  const told = /^\s*"?sep=(.)"?[^\n]*\n/i.exec(plain);
  // the first line with any: a title can be above it
  const outside = plain.replace(/"[^"]*"?/g, '').split('\n').slice(0, 6).map((l) => [',', ';', '\t'].map((c) => ({ c, n: l.split(c).length })).sort((a, b) => b.n - a.n)[0]);
  const likeliest = (outside.find((o) => o.n > 1) || outside[0]).c;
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
const words = (cell: Element) => all(cell, 't').filter((t) => (t.parentNode as Element)?.localName !== 'rPh').map((t) => t.textContent || '').join('')
  // Excel's own way to write a character that XML can't hold
  .replace(/_x([\dA-F]{4})_/gi, (_, code) => String.fromCharCode(parseInt(code, 16))).replace(/\r/g, '');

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
  const strung = strings ? all(strings, 'si') : [];
  const shared = strung.map(words);
  // <strike/>, unless it says it isn't
  const isStruck = (from: Element) => all(from, 'strike').some((e) => !/^(0|false)$/.test(e.getAttribute('val') || ''));
  const fonts = styles && all(styles, 'fonts')[0] ? all(all(styles, 'fonts')[0], 'font').map(isStruck) : [];
  // each part of a cell's words can have a look of its own
  const crossedOf = (from: Element | undefined, isCellStruck: boolean) => {
    const parts = from ? all(from, 'r') : [];
    const isGone = (r: Element) => (all(r, 'rPr').length ? isStruck(r) : isCellStruck);
    // those with other words between them stay apart
    const gone = parts.map((r) => (isGone(r) ? words(r) : '\0')).join('').split('\0').map((w) => w.trim()).filter(Boolean).join(', ');
    const left = parts.filter((r) => !isGone(r)).map(words).join('').replace(/ {2,}/g, ' ').trim();
    // a full stop after them isn't words
    return { isAll: gone ? !/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(left) : !left && isCellStruck, gone, left };
  };
  const codes = new Map(styles ? all(styles, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') || '']) : []);
  const formats = styles && all(styles, 'cellXfs')[0] ? all(all(styles, 'cellXfs')[0], 'xf') : [];
  const looks = formats.map((x) => Number(x.getAttribute('numFmtId')));
  const crosses = formats.map((x) => !!fonts[Number(x.getAttribute('fontId'))]);
  const isDate = (style: number) => {
    const code = codes.get(looks[style]);
    return code === undefined ? DATE_STYLES.includes(looks[style]) : /[ymdhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));
  };
  const since1904 = /^(1|true)$/.test((book && all(book, 'workbookPr')[0]?.getAttribute('date1904')) || '');
  const tables: { name: string; table: string[][]; hidden: number; crossed: Map<string[], Map<number, string>> }[] = [];
  const unseen: string[] = [];
  for (const sheet of book ? all(book, 'sheet') : []) {
    const state = sheet.getAttribute('state') || '';
    if (/^hidden$/i.test(state)) unseen.push(sheet.getAttribute('name') || '');
    if (/hidden/i.test(state)) continue;
    const id = Array.from(sheet.attributes).find((a) => a.localName === 'id')?.value;
    const target = links ? all(links, 'Relationship').find((r) => r.getAttribute('Id') === id)?.getAttribute('Target') : null;
    if (!target) continue;
    const page = await open(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const lines = page ? all(page, 'row') : [];
    const crossedAt = lines.map(() => new Map<number, string>());
    const table = lines.map((row, i) => {
      const line: string[] = [];
      for (const cell of all(row, 'c')) {
        const at = cell.getAttribute('r') ? columnOf(cell.getAttribute('r')!) : line.length;
        const type = cell.getAttribute('t');
        const value = all(cell, 'v')[0]?.textContent || '';
        line[at] =
          type === 's' ? shared[Number(value)] || ''
          : type === 'inlineStr' ? words(cell)
          : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE')
          : (!type || type === 'n') && value && isDate(Number(cell.getAttribute('s') || 0)) ? asDate(Number(value), since1904)
          : value;
        const struck = crossedOf(type === 's' ? strung[Number(value)] : cell, crosses[Number(cell.getAttribute('s') || 0)]);
        if (struck.isAll) crossedAt[i].set(at, '');
        // "Hull" crossed out and "Leeds" beside it: only Leeds is still to be read
        else if (struck.gone) {
          crossedAt[i].set(at, struck.gone);
          line[at] = struck.left;
        }
      }
      return Array.from(line, (c) => c || '');
    });
    // cells merged down hold what their first one does
    const numbers = lines.map((row, i) => Number(row.getAttribute('r') || i + 1));
    for (const merged of page ? all(page, 'mergeCell') : []) {
      const [from, to] = (merged.getAttribute('ref') || '').split(':');
      const [top, bottom] = [from, to || from].map((ref) => Number(/\d+$/.exec(ref)?.[0]));
      const value = table[numbers.indexOf(top)]?.[columnOf(from)];
      const struck = crossedAt[numbers.indexOf(top)]?.get(columnOf(from));
      if (value) table.forEach((line, i) => {
        if (numbers[i] <= top || numbers[i] > bottom) return;
        line[columnOf(from)] = value;
        if (struck !== undefined) crossedAt[i].set(columnOf(from), struck);
      });
    }
    const isFilled = (r: string[]) => r.some((c) => c?.trim());
    // a filter hides the rows its owner doesn't want
    const isHidden = lines.map((row, i) => isFilled(table[i]) && /^(1|true)$/.test(row.getAttribute('hidden') || ''));
    const crossed = new Map<string[], Map<number, string>>();
    const rows = table.flatMap((r, i) => {
      if (!isFilled(r) || isHidden[i]) return [];
      const line = Array.from(r, (c) => c || '');
      crossed.set(line, crossedAt[i]);
      return [line];
    });
    const hidden = isHidden.filter(Boolean).length;
    if (rows.length || hidden) tables.push({ name: sheet.getAttribute('name') || '', table: rows, hidden, crossed });
  }
  return { tables, unseen };
};

// The table in a file, or the words of a plain text one. Where several sheets
// hold posts, only the owner knows which are still to go out: "January" and
// "February", or "To post" and "Already posted"
export const readFile = async (file: File, monthFirst: boolean, today: string, chosen?: string[]): Promise<ReadList | { text: string } | { choose: string[] }> => {
  if (file.size > MOST_BYTES) throw new ReadError('This file is too large. Keep the posts in a file of their own, without pictures in it.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...codes: number[]) => codes.every((c, i) => bytes[i] === c);
  if (starts(0x50, 0x4b)) {
    const files = unzip(bytes);
    const holds = (part: string) => [...files.keys()].some((name) => name.startsWith(part));
    if (holds('word/')) throw new ReadError('This is a Word document. Copy the words and paste them here instead.');
    if (holds('Index/') || holds('Index.zip')) throw new ReadError('This is a Numbers file. In Numbers, choose File, Export To, Excel, then add that file.');
    if (!files.has('xl/workbook.xml')) throw new ReadError('We can’t read posts from this file. Use a spreadsheet, or paste your posts here.');
    let book: Awaited<ReturnType<typeof readWorkbook>>;
    try {
      book = await readWorkbook(files);
    } catch (e) {
      throw e instanceof ReadError ? e : new ReadError(DAMAGED);
    }
    const hiddenOnly = book.tables.filter((t) => !t.table.length);
    const tables = book.tables.filter((t) => t.table.length);
    if (!tables.length) {
      if (hiddenOnly.length) throw new ReadError('Every row of this spreadsheet is hidden. Clear its filter, save it, then add it again.');
      return { posts: [], unused: [] };
    }
    // a sheet for each month has the same names above its columns. "Notes" can
    // come before the one with a column of posts
    const names = (rows: string[][]) => JSON.stringify(rows[0].map((c) => c.trim().toLowerCase()));
    const isNamed = (rows: string[][]) => rows.slice(0, 6).some((r) => r.map(fieldOf).includes('text'));
    const filled = tables.filter((t, i) => t.table.length > 1 && (!i || isNamed(t.table) || names(t.table) === names(tables[0].table)));
    if (filled.length > 1 && !chosen) return { choose: filled.map((t) => t.name) };
    const used = chosen ? filled.filter((t) => chosen.includes(t.name)) : filled.length ? filled : tables.slice(0, 1);
    const lists = [...new Set(used.map((t) => names(t.table)))].map((name) => {
      const [first, ...others] = used.filter((t) => names(t.table) === name);
      // the names once. In a sheet without any, the first row is a post
      const from = first.table.slice(0, 6).some((r) => r.some(fieldOf)) ? 1 : 0;
      return readTable([...first.table, ...others.flatMap((o) => o.table.slice(from))], monthFirst, today, [], [], new Map([first, ...others].flatMap((t) => [...t.crossed])), new Map([first, ...others].flatMap((t, i) => t.table.map((r) => [r, i] as const))));
    });
    const each = <T>(of: (list: ReadList) => T[] | undefined) => [...new Set(lists.flatMap((l) => of(l) || []))];
    return {
      posts: lists.flatMap((l) => l.posts),
      unused: each((l) => l.unused),
      said: each((l) => l.said),
      checks: each((l) => l.checks),
      crossed: lists.reduce((sum, l) => sum + (l.crossed || 0), 0),
      empty: each((l) => l.empty),
      isSheet: true,
      sheets: [...[...tables.filter((t) => !filled.includes(t) && !used.includes(t)), ...hiddenOnly].map((t) => t.name), ...book.unseen],
      hidden: used.reduce((sum, t) => sum + t.hidden, 0),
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
