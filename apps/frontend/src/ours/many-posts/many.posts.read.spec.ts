// @vitest-environment jsdom
// OURS: an owner's list or spreadsheet, read into posts.
import { File as NodeFile } from 'node:buffer';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  isCells,
  ReadList,
  readCells,
  readFile,
  readPieces,
  readSeparated,
  readWhen,
  splitsOf,
} from '@gitroom/frontend/ours/many-posts/many.posts.read';

vi.mock('@gitroom/frontend/components/layout/set.timezone', async () => {
  const dayjs = (await import('dayjs')).default;
  dayjs.extend((await import('dayjs/plugin/utc')).default);
  dayjs.extend((await import('dayjs/plugin/timezone')).default);
  return { newDayjs: (d?: string) => dayjs(d).tz('Europe/London') };
});

const TODAY = '2026-12-27';
const csv = (text: string, monthFirst = false) => readSeparated(text, monthFirst, TODAY);
const list = (text: string, split = splitsOf(text)[0]) => readPieces(text, split, false, TODAY).posts;
// jsdom's own File can't be read
const blob = (name: string, content: BlobPart) => new NodeFile([content as string], name) as unknown as File;

// a zip as spreadsheets write them: one file packed, one stored
const zip = (files: Record<string, string>) => {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  Object.entries(files).forEach(([name, text], i) => {
    const raw = Buffer.from(text);
    const data = i % 2 ? raw : deflateRawSync(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(i % 2 ? 0 : 8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(head, Buffer.from(name), data);
    index.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  });
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, ...index, end]));
};

describe('dates and times', () => {
  it('reads what owners in the UK write', () => {
    const read = (text: string) => {
      const when = readWhen(text, false, TODAY);
      return when && [when.date, when.time].join(' ').trim();
    };
    expect(read('05/01/2027')).toBe('2027-01-05');
    expect(read('5.1.27 9am')).toBe('2027-01-05 09:00');
    expect(read('05/01/2027 09:30:00')).toBe('2027-01-05 09:30');
    expect(read('2027-01-05 18:05')).toBe('2027-01-05 18:05');
    expect(read('2027-01-05T18:05:00Z')).toBe('2027-01-05 18:05');
    expect(read('Tuesday 5 January at 9.30pm')).toBe('2027-01-05 21:30');
    expect(read('Tue, 5th Jan 2027')).toBe('2027-01-05');
    expect(read('January 5, 2027 12:15 PM')).toBe('2027-01-05 12:15');
    expect(read('5-Jan-27')).toBe('2027-01-05');
    expect(read('29 December')).toBe('2026-12-29');
    expect(read('12am')).toBe('00:00');
    expect(read('17:45')).toBe('17:45');
    expect(read('5 Jan at noon')).toBe('2027-01-05 12:00');
  });
  it('says so rather than guess', () => {
    for (const text of ['Monday', 'soon', '31/02/2027', '25:00', '2027-02-30T09:00', '2027-01-05T25:00', '5 Junk 2027', '9', '13pm', '']) {
      expect(readWhen(text, false, TODAY), text).toBeNull();
    }
  });
  it('puts a time in a zone of its own on the owner’s clock', () => {
    expect(readWhen('2027-07-05T09:00:00Z', false, TODAY)).toEqual({ date: '2027-07-05', time: '10:00' });
    expect(readWhen('2027-07-05T21:00:00-05:00', false, TODAY)).toEqual({ date: '2027-07-06', time: '03:00' });
    expect(csv('Post,Date and time UTC\na,05/07/2027 23:30').posts[0]).toMatchObject({ date: '2027-07-06', time: '00:30' });
    expect(csv('Post,Date,Time (UTC)\na,05/07/2027,09:00\nb,,09:00').posts).toMatchObject([
      { date: '2027-07-05', time: '10:00', unread: '' },
      { date: '', time: '', unread: '09:00 UTC' },
    ]);
    expect(csv('Post,Scheduled at (UTC)\na,2027-07-05T09:00:00Z').posts[0].time).toBe('10:00');
  });
  it('knows a day from a month when only one is possible', () => {
    expect(readWhen('01/25/2027', false, TODAY)?.date).toBe('2027-01-25');
    expect(readWhen('25/01/2027', true, TODAY)?.date).toBe('2027-01-25');
    expect(readWhen('01/05/2027', true, TODAY)?.date).toBe('2027-01-05');
    // one American date in a sheet says how the others are written
    expect(csv('Post,Date\na,01/05/2027\nb,01/25/2027').posts.map((p) => p.date)).toEqual(['2027-01-05', '2027-01-25']);
    // but not when another can only be British
    expect(csv('Post,Date\na,05/01/2027\nb,25/01/2027\nc,01/13/2027').posts.map((p) => p.date)).toEqual(['2027-01-05', '2027-01-25', '2027-01-13']);
    expect(csv('Post,Date,Schedule\na,05/01/2027,10.30.00').posts[0]).toMatchObject({ date: '2027-01-05', time: '10:30' });
    // a post's own words say nothing about them
    expect(csv('Post,Date\n10-15-20 is the recipe,05/01/2027').posts[0].date).toBe('2027-01-05');
  });
});

describe('spreadsheets', () => {
  it('reads Buffer’s own template as it is', () => {
    const { posts, unused } = csv(
      'Text,Image URL,Tags,Posting Time\n"Hello, ""world""\nand all",https://a.test/1.jpg,News,2027-01-05 09:00\nSecond,,,\n'
    );
    expect(posts).toEqual([
      { text: 'Hello, "world"\nand all', pictures: ['https://a.test/1.jpg'], date: '2027-01-05', time: '09:00', channels: '', unread: '' },
      { text: 'Second', pictures: [], date: '', time: '', channels: '', unread: '' },
    ]);
    expect(unused).toEqual(['Tags']);
  });
  it('takes any names, order, semicolons, empty rows and separate dates and times', () => {
    const { posts } = csv('sep=;\nPlatform;Post Date;Time;Caption;Photos;Hashtags;Link\r\n;;;;;;\r\nFacebook, Instagram;6 Jan 2027;9;New van;van 1.jpg, van2.jpg;#van;https://a.test\r\n');
    expect(posts).toEqual([
      { text: 'New van\n\n#van\n\nhttps://a.test', pictures: ['van 1.jpg', 'van2.jpg'], date: '2027-01-06', time: '09:00', channels: 'Facebook, Instagram', unread: '' },
    ]);
  });
  it('works out columns without names, as in Hootsuite’s template', () => {
    expect(csv('05/01/2027 09:00,Our new van is here,https://a.test/page\n06/01/2027 09:00,Open late,\n').posts).toMatchObject([
      { text: 'Our new van is here\n\nhttps://a.test/page', date: '2027-01-05', time: '09:00' },
      { text: 'Open late', date: '2027-01-06' },
    ]);
    // and says which it left alone
    expect(csv('Instagram,Our new van is here,05/01/2027\nFacebook,We are open late tonight,06/01/2027').unused).toEqual(['A']);
  });
  it('keeps a date it can’t read, so the owner sees it', () => {
    expect(csv('Post,Day\nHello,Monday').posts[0]).toMatchObject({ text: 'Hello', date: '', unread: 'Monday' });
  });
  it('names a column by its letter when nothing is above it', () => {
    expect(csv('Post,Date,\nHello,05/01/2027,van.jpg,x').unused).toEqual(['C', 'D']);
  });
  it('never cuts a long post', () => {
    expect(csv(`Post\n${'a'.repeat(12000)}`).posts[0].text).toHaveLength(12000);
  });
  it('asks for a name when it can’t tell which column holds the posts', () => {
    expect(() => csv('Date,Time,Thing\n05/01/2027,9am,Hello')).toThrow('Name the column');
  });
  it('knows cells copied from a sheet from a pasted list', () => {
    const copied = 'Post\tDate\n"Two\nlines"\t05/01/2027\nOne\t06/01/2027';
    expect(isCells(copied)).toBe(true);
    expect(readCells(copied, false, TODAY).posts.map((p) => p.text)).toEqual(['Two\nlines', 'One']);
    expect(isCells('One post\n\nAnother, with\ta tab\n\nThird')).toBe(false);
  });
});

describe('pasted lists', () => {
  it('splits at blank lines, numbers, dashes or every line, likeliest first', () => {
    expect(list('One\nstill one\n\nTwo\n\n\nThree').map((p) => p.text)).toEqual(['One\nstill one', 'Two', 'Three']);
    expect(list('1. One\n\nmore of one\n2) Two\n3. Three').map((p) => p.text)).toEqual(['One\n\nmore of one', 'Two', 'Three']);
    expect(list('One\n\nstill one\n---\nTwo').map((p) => p.text)).toEqual(['One\n\nstill one', 'Two']);
    expect(list('One\nTwo\n- Three').map((p) => p.text)).toEqual(['One', 'Two', 'Three']);
    expect(splitsOf('Just one')).toEqual(['one']);
    expect(splitsOf(' \n ')).toEqual([]);
    expect(splitsOf('One\n\nTwo')).toEqual(['gaps', 'lines', 'one']);
  });
  it('reads what an assistant writes', () => {
    const posts = list('**Post 1: Our new van**\nIt’s **here**.\n\n### Post 2\n“Open late on Friday”\n\n**Post 3**\nTuesday 5 January, 9am\nLast one');
    expect(posts.map((p) => [p.text, p.date, p.time])).toEqual([
      ['Our new van\nIt’s here.', '', ''],
      ['Open late on Friday', '', ''],
      ['Last one', '2027-01-05', '09:00'],
    ]);
  });
  it('doesn’t take a list inside a post for the posts', () => {
    expect(list('Three tips:\n1. Bleed it\n2. Check it\n\nCall us today').map((p) => p.text)).toEqual(['Three tips:\n1. Bleed it\n2. Check it', 'Call us today']);
    expect(list('Day 1 of our challenge\n\nDay 2 of our challenge').map((p) => p.text)).toEqual(['Day 1 of our challenge', 'Day 2 of our challenge']);
  });
});

describe('files', () => {
  const read = (file: File) => readFile(file, false, TODAY);
  const sheet = {
    '[Content_Types].xml': '<Types/>',
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Notes" r:id="r1"/><sheet name="Old" state="hidden" r:id="r2"/><sheet name="Posts" r:id="r3"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/><Relationship Id="r3" Target="/xl/worksheets/sheet3.xml"/></Relationships>',
    'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy;@"/><numFmt numFmtId="165" formatCode="0.00 &quot;days&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="20"/><xf numFmtId="165"/></cellXfs></styleSheet>',
    'xl/sharedStrings.xml': '<sst><si><t>Post</t></si><si><t>Date</t></si><si><r><t>Tom &amp; </t></r><r><t>Jo</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData/></worksheet>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row><c t="inlineStr"><is><t>secret</t></is></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet3.xml':
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Time</t></is></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2" s="1"><v>46392</v></c><c r="D2" s="2" t="n"><v>0.39583333333333331</v></c></row></sheetData></worksheet>',
  };
  it('reads an Excel file: its first sheet with anything in it, dates and all', async () => {
    const answer = (await read(blob('posts.xlsx', zip(sheet)))) as ReadList;
    expect(answer.posts).toMatchObject([{ text: 'Tom & Jo', date: '2027-01-05', time: '09:30' }]);
    expect(answer.sheets).toEqual([]);
  });
  it('reads a sheet for each month, and names the sheets it leaves alone', async () => {
    const lines = (...words: string[]) => `<worksheet><sheetData>${words.map((w) => `<row><c t="inlineStr"><is><t>${w}</t></is></c></row>`).join('')}</sheetData></worksheet>`;
    const answer = (await read(blob('year.xlsx', zip({
      ...sheet,
      'xl/workbook.xml': sheet['xl/workbook.xml'].replace(' state="hidden"', ''),
      'xl/worksheets/sheet1.xml': lines('Post', 'January one'),
      'xl/worksheets/sheet2.xml': lines('post ', 'February one', 'February two'),
      'xl/worksheets/sheet3.xml': lines('Ideas', 'Not a post'),
    })))) as ReadList;
    expect(answer.posts.map((p) => p.text)).toEqual(['January one', 'February one', 'February two']);
    expect(answer.sheets).toEqual(['Posts']);
  });
  it('stops at a file that unpacks to far more than it says', async () => {
    const bomb = zip({ 'xl/workbook.xml': ' '.repeat(41 * 1024 * 1024) });
    const view = new DataView(bomb.buffer, bomb.byteOffset);
    view.setUint32(bomb.length - 22 - 46 - 'xl/workbook.xml'.length + 24, 10, true);
    await expect(read(blob('bomb.xlsx', bomb))).rejects.toThrow('too large');
  });
  it('reads a CSV from an older Excel, and a plain text list', async () => {
    const old = (await read(blob('p.csv', new Uint8Array([...Buffer.from('Post\nCaf'), 0xe9, ...Buffer.from(' \n'), 0xa3, 0x35])))) as ReadList;
    expect(old.posts.map((p) => p.text)).toEqual(['Café', '£5']);
    expect(await read(blob('p.txt', '\uFEFFOne\n\nTwo'))).toEqual({ text: 'One\n\nTwo' });
  });
  it('says what to do with a file it can’t read', async () => {
    const said = (name: string, content: BlobPart) => read(blob(name, content)).then(() => '', (e) => e.message);
    expect(await said('a.docx', zip({ 'word/document.xml': '<a/>' }))).toContain('Word document');
    expect(await said('a.numbers', zip({ 'Index/Document.iwa': 'x' }))).toContain('Export To');
    expect(await said('a.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toContain('.xlsx');
    expect(await said('a.pdf', '%PDF-1.7')).toContain('PDF');
    expect(await said('a.jpg', new Uint8Array([0xff, 0xd8, 0, 0, 1]))).toContain('Use a spreadsheet');
    expect(await said('a.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]))).toContain('couldn’t open');
    expect(await said('a.xlsx', zip({ 'xl/workbook.xml': '<a/>' }))).toBe('');
  });
});
