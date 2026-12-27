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
}

export interface ReadList {
  posts: ReadPost[];
  // columns that aren't part of a post
  unused: string[];
  // sheets of the same file that we left alone
  sheets?: string[];
}

// for the owner, as it is
export class ReadError extends Error {}

export type Split = 'dashes' | 'numbers' | 'gaps' | 'lines' | 'one';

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
  const value = text.trim().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, '');
  let parts = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
  if (parts) return day(Number(parts[1]), Number(parts[2]), Number(parts[3]));
  parts = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(value);
  if (parts) {
    const [a, b, year] = [Number(parts[1]), Number(parts[2]), fullYear(parts[3])];
    // 25/01 can only be a day first, 01/25 only a month
    return monthFirst ? day(year, a, b) || day(year, b, a) : day(year, b, a) || day(year, a, b);
  }
  parts =
    /^(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?[\s-]+([a-z]{3,9})\.?,?(?:[\s-]+(\d{4}|\d{2}))?$/i.exec(value) ||
    /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}))?$/i.exec(value);
  if (!parts) return null;
  const [date, name] = /^\d/.test(parts[1]) ? [parts[1], parts[2]] : [parts[2], parts[1]];
  const month = MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  if (!month || !dayjs(`2024-${pad(month)}-01`).format('MMMM').toLowerCase().startsWith(name.toLowerCase().replace(/^sept$/, 'sep'))) return null;
  if (parts[3]) return day(fullYear(parts[3]), month, Number(date));
  // no year: the next time that day comes round
  const year = Number(today.slice(0, 4));
  const thisYear = day(year, month, Number(date));
  return thisYear && thisYear >= today ? thisYear : day(year + 1, month, Number(date));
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
  const both = /^(.+?),?(?:\s+at)?\s+(\d{1,2}(?:[:.]\d{2}){0,2}\s*(?:[ap]\.?m?\.?)?|noon|midday)$/i.exec(value);
  const [first, last] = both ? [readDate(both[1], monthFirst, today), readTime(both[2])] : [null, null];
  return first && last ? { date: first, time: last } : null;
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
    if (most((c) => readWhen(c, monthFirst, today))) fields[at] = 'when';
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

export const readTable = (table: string[][], usualMonthFirst: boolean, today: string): ReadList => {
  const rows = table.filter((r) => r.some((c) => c.trim()));
  if (!rows.length) return { posts: [], unused: [] };
  const named = rows[0].map(fieldOf);
  const hasNames = named.includes('text') || new Set(named.filter(Boolean)).size > 1;
  // one 01/25/2027 says how the whole sheet writes its dates, unless another
  // can only be a day first. A post's own words don't: they aren't in a column
  // of dates, or as short as one
  const pairs = rows.flatMap((r) =>
    r.filter((c, at) => (hasNames ? named[at] === 'when' || named[at] === 'date' : c.trim().length < 30) && !readTime(c))
      .flatMap((c) => [/^\s*(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}\b/.exec(c)].filter((m) => !!m))
  );
  const monthFirst = !pairs.some((p) => Number(p![1]) > 12) && (usualMonthFirst || pairs.some((p) => Number(p![2]) > 12));
  const fields = hasNames ? named : guessColumns(rows, monthFirst, today);
  if (hasNames && !fields.includes('text') && !fields.includes('picture')) {
    throw new ReadError('We couldn’t find your posts in this. Name the column that holds them “Post”, then try again.');
  }
  const posts = (hasNames ? rows.slice(1) : rows).map((row) => {
    const post = empty();
    const lines: string[] = [];
    const after: string[] = [];
    let utc = false;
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
        if (!when) post.unread = [post.unread, cell].filter(Boolean).join(' ');
        else {
          post.date = when.date || post.date;
          post.time = when.time || post.time;
        }
      }
    });
    if (utc && post.time) {
      const own = post.date ? ownClock(`${post.date}T${post.time}:00Z`) : null;
      if (own) Object.assign(post, own);
      else Object.assign(post, { time: '', unread: `${post.time} UTC` });
    }
    const words = lines.join('\n\n');
    post.text = tidy([words, ...after.filter((a) => !words.includes(a))].filter(Boolean).join('\n\n'));
    return post;
  });
  return {
    posts: posts.filter((p) => p.text || p.pictures.length),
    unused: Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, at) => at)
      .filter((at) => !fields[at] && rows.some((r) => r[at]?.trim()))
      .map((at) => (hasNames && rows[0][at]?.trim()) || letterOf(at)),
  };
};

// ---------------------------------------------------------------- lists

const DASHES = /^\s*(?:-{3,}|\*{3,}|_{3,}|={3,}|—{2,})\s*$/;
const NUMBER =
  /^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:(?:post|day|week|caption)\s*#?\s*(\d{1,3})(?:\*\*)?\s*(?:[.):\-–—]|$)|(\d{1,3})\s*[.)](?=\s))(?:\*\*)?\s*/i;

// What an assistant or a document leaves around the words
const tidy = (text: string) => {
  const words = text
    .replace(/\r/g, '')
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '$1')
    .replace(/^#{1,6}[ \t]+/gm, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const quoted = /^(?:"([^"]*)"|“([^”]*)”)$/.exec(words);
  return (quoted ? quoted[1] ?? quoted[2] : words).trim();
};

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
  const at = numberedAt(lines);
  // "**Post 1: Our new van**" loses its number and both pairs of stars
  const unnumbered = (line: string) => {
    const left = line.replace(NUMBER, '');
    return left.split('**').length % 2 ? left : left.replace(/\*\*\s*$/, '');
  };
  return at.map((from, i) => [unnumbered(lines[from]), ...lines.slice(from + 1, at[i + 1])].join('\n'));
};

// The ways this text can be split into more than one post, likeliest first
export const splitsOf = (text: string): Split[] => {
  const ways = (['dashes', 'numbers', 'gaps', 'lines'] as const).filter(
    (way) => pieces(text, way).filter((p) => tidy(p)).length > 1
  );
  return text.trim() ? [...ways, 'one'] : [];
};

export const readPieces = (text: string, split: Split, monthFirst: boolean, today: string): ReadList => ({
  posts: pieces(text, split)
    .map((piece) => {
      const post = { ...empty(), text: tidy(piece) };
      // a first line that is only a date or a time says when
      const [first, ...rest] = post.text.split('\n');
      const when = rest.length ? readWhen(first.replace(/[:\-–—]\s*$/, ''), monthFirst, today) : null;
      return when ? { ...post, ...when, text: rest.join('\n').trim() } : post;
    })
    .filter((p) => p.text),
  unused: [],
});

// Cells copied from a spreadsheet arrive with tabs between them
export const isCells = (text: string) => {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  return lines.length > 0 && lines.filter((l) => l.includes('\t')).length > lines.length / 2;
};
export const readCells = (text: string, monthFirst: boolean, today: string) =>
  readTable(cells(text.replace(/\r\n?/g, '\n'), '\t'), monthFirst, today);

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
  if (!/\.(csv|tsv|tab)$/i.test(file.name) && !isCells(text)) return { text };
  return readSeparated(text, monthFirst, today);
};
