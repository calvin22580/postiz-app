// @vitest-environment jsdom
// OURS: an owner's list or spreadsheet, read into posts.
import { File as NodeFile } from 'node:buffer';
import { deflateRawSync } from 'node:zlib';
import dayjs from 'dayjs';
import { describe, expect, it, vi } from 'vitest';
import {
  doubts,
  isCells,
  lastOf,
  mayEndOver,
  mentionsDay,
  ReadList,
  readCells,
  readFile,
  readPieces,
  readTable,
  readSeparated,
  readWhen,
  splitsOf,
  withoutLast,
  withoutWhen,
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
    const { posts, unused, checks } = csv(
      'Text,Image URL,Tags,Posting Time\n"Hello, ""world""\nand all",https://a.test/1.jpg,News,2027-01-05 09:00\nSecond,,,\n'
    );
    expect(posts).toEqual([
      { text: 'Hello, "world"\nand all', pictures: ['https://a.test/1.jpg'], date: '2027-01-05', time: '09:00', channels: '', unread: '' },
      { text: 'Second', pictures: [], date: '', time: '', channels: '', unread: '' },
    ]);
    // one of them has no day
    expect(checks).toEqual([
      'We took the words from “Text” and the day from “Posting Time”.',
      '“Tags” says “News”, and we didn’t use it.',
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
    expect(csv('Post,Day\nHello,some day').posts[0]).toMatchObject({ text: 'Hello', date: '', unread: 'some day' });
  });
  it('takes a day of the week as the next one from tomorrow, in the list’s order', () => {
    const { posts } = csv('Post,Day,Platform\nA,Monday 9am,Facebook\nB,Wed,Instagram\nC,Friday,Facebook\nD,Monday,Facebook\nE,Sunday,TikTok');
    expect(posts.map((p) => [p.date, p.time])).toEqual([
      ['2026-12-28', '09:00'], ['2026-12-30', ''], ['2027-01-01', ''], ['2027-01-04', ''], ['2027-01-03', ''],
    ]);
    expect(csv('Post,Day,Date\nHello,Tuesday,05/01/2027').posts[0]).toMatchObject({ date: '2027-01-05', unread: '' });
    expect(csv('Week,Day,Post\n1,05/01/2027,A\n1,Wednesday,B\n1,Friday,C\n2,Monday,D').posts.map((p) => p.date)).toEqual(['2027-01-05', '2027-01-06', '2027-01-08', '2027-01-11']);
    // the next Wednesday after a date of the list's own
    expect(csv('Post,When\nA,05/01/2027\nB,Wednesday').posts.map((p) => p.date)).toEqual(['2027-01-05', '2027-01-06']);
  });
  it('waits for the owner when the day in one column isn’t the date’s in another', () => {
    for (const sheet of ['Post,Day,Date,Time\nHello,Monday,05/01/2027,9am', 'Post,Date,Time,Day\nHello,05/01/2027,9am,Monday']) {
      expect(csv(sheet).posts[0]).toMatchObject({ date: '', time: '09:00', unread: 'Monday, 5 January', meant: '2027-01-05', onDay: '2027-01-04' });
    }
    // and the days after it wait too
    expect(csv('Post,Day,Date\nA,Monday,05/01/2027\nB,Wednesday,').posts.map((p) => [p.date, p.unread])).toEqual([['', 'Monday, 5 January'], ['', 'Wednesday']]);
    // with its year, where the next 5 January isn't the one
    expect(csv('Post,Day,Date\nHello,Monday,05/01/2028').posts[0]).toMatchObject({ unread: 'Monday, 5 January 2028', meant: '2028-01-05', onDay: '2028-01-03' });
  });
  it('knows a heading over nothing but pictures', () => {
    expect(csv('Picture\nvan.jpg\nshop.png').posts.map((p) => [p.text, p.pictures])).toEqual([['', ['van.jpg']], ['', ['shop.png']]]);
  });
  it('reads a list copied from Word as one, with every line', () => {
    const word = '1.\tNew van this week.\n2.\tBoiler service £75.\nCall 01273 555123.\n3.\tMeet Sam.';
    expect(isCells(word)).toBe(false);
    expect(list(word).map((p) => p.text)).toEqual(['New van this week.', 'Boiler service £75.\nCall 01273 555123.', 'Meet Sam.']);
    expect(isCells('•\tNew van\n•\tMeet Sam')).toBe(false);
    expect(isCells('1\tNew van\n2\tMeet Sam')).toBe(true);
  });
  it('finds the names of the columns under a title, and says which words it left out', () => {
    expect(csv('Hove Plumbing January posts,\nPost,Channel\nNew van,Facebook\nMeet Sam,Instagram')).toMatchObject({
      posts: [{ text: 'New van', channels: 'Facebook' }, { text: 'Meet Sam', channels: 'Instagram' }], said: ['Hove Plumbing January posts'],
    });
    expect(csv('Plan for us\n\nPost;Date\nA, b;05/01/2027').posts).toMatchObject([{ text: 'A, b', date: '2027-01-05' }]);
    expect(csv('Post,Notes\nA,\n,ask Sam for a photo')).toMatchObject({ posts: [{ text: 'A' }], said: ['ask Sam for a photo'] });
    expect(csv('Post,Date\nA,\n,05/01/2027').said).toBeUndefined();
  });
  it('keeps the quotes a customer’s words have, and a day written with an empty time', () => {
    const jo = '"Great service" - Jo';
    expect(readCells(`Post\tDate\n${jo}\t05/01/2027\n"Open today\t06/01/2027\n\t07/01/2027\n"Two\nlines, ""quoted"""\t08/01/2027`, false, TODAY).posts.map((p) => [p.text, p.date])).toEqual([
      [jo, '2027-01-05'], ['"Open today', '2027-01-06'], ['Two\nlines, "quoted"', '2027-01-08'],
    ]);
    expect(csv('Post,Time,Date\nA,09:00,2027-01-05 00:00:00\nB,,2027-01-06T00:00:00').posts.map((p) => [p.date, p.time])).toEqual([['2027-01-05', '09:00'], ['2027-01-06', '']]);
  });
  it('gives a later time under a date that day, and reads lines inside a cell, or commas', () => {
    const cells = (text: string) => (expect(isCells(text)).toBe(true), readCells(text, false, TODAY).posts.map((p) => [p.date, p.time, p.unread, p.text]));
    expect(cells('Date\tTime\tPost\n04/01/2027\t09:00\tA\n\t17:00\tB\n\t09:00\tC')).toEqual([['2027-01-04', '09:00', '', 'A'], ['2027-01-04', '17:00', '', 'B'], ['', '09:00', '09:00', 'C']]);
    expect(cells('Date\tPost\n04/01/2027\t"Damp:\n\n1. Open a window\n2. Ring us\n3. Wait"\n06/01/2027\tFree survey.').map((p) => [p[0], p[3]])).toEqual([['2027-01-04', 'Damp:\n\n1. Open a window\n2. Ring us\n3. Wait'], ['2027-01-06', 'Free survey.']]);
    expect(cells('date,time,post\n04/01/2027,09:00,"Hello, 2027"\n06/01/2027,17:00,Quiz')).toEqual([['2027-01-04', '09:00', '', 'Hello, 2027'], ['2027-01-06', '17:00', '', 'Quiz']]);
    expect(isCells('Eggs, bacon, post\nToast, tea, jam')).toBe(false);
  });
  it('names a column by its letter when nothing is above it', () => {
    expect(csv('Post,Date,\nHello,05/01/2027,van.jpg,x').unused).toEqual(['C', 'D']);
  });
  it('never cuts a long post', () => {
    expect(csv(`Post\n${'a'.repeat(12000)}`).posts[0].text).toHaveLength(12000);
  });
  it('asks for a name when it can’t tell which column holds the posts', () => {
    expect(() => csv('Date,What the post says,Picture\n05/01/2027,Our new van is on the road this week,van.jpg')).toThrow('Name the column');
    expect(csv('Date,Status,Picture\n05/01/2027,Ready,van.jpg').posts[0].pictures).toEqual(['van.jpg']);
    expect(() => csv('Date,Time,Thing\n05/01/2027,9am,Hello')).toThrow('Name the column');
  });
  it('knows cells copied from a sheet from a pasted list', () => {
    const copied = 'Post\tDate\n"Two\nlines"\t05/01/2027\nOne\t06/01/2027';
    expect(isCells(copied)).toBe(true);
    expect(readCells(copied, false, TODAY).posts.map((p) => p.text)).toEqual(['Two\nlines', 'One']);
    expect(isCells('One post\n\nAnother, with\ta tab\n\nThird')).toBe(false);
  });
});

describe('a column we don’t know', () => {
  it('is asked about where it holds a day, and read where its name says when', () => {
    const read = (text: string) => csv(text).posts.map((p) => [p.date, p.time, p.unread, p.ask, p.says]);
    expect(read('Post,Go live\nNew van,04/01/2027\nMeet Sam,06/01/2027 9am')).toEqual([['2027-01-04', '', '', undefined, undefined], ['2027-01-06', '09:00', '', undefined, undefined]]);
    expect(read('Weekday,Post\nThursday,New van\nSaturday,Meet Sam').map((p) => p[0])).toEqual(['2026-12-31', '2027-01-02']);
    expect(read('Post,Launch\nNew van,04/01/2027\nMeet Sam,Friday\nCake day,early January 4th week\nSoup,Bold')).toEqual([
      ['2027-01-04', '', '', 'when', '04/01/2027'], ['2027-01-01', '', '', 'when', 'Friday'], ['', '', 'early January 4th week', undefined, undefined], ['', '', '', undefined, undefined],
    ]);
    // the day it was written isn’t when it goes
    expect(read('Post,Added\nNew van,04/12/2026')).toEqual([['', '', '', undefined, undefined]]);
    expect(read('Post,Added,Launch\nNew van,04/12/2026,08/01/2027')).toEqual([['2027-01-08', '', '', 'when', '08/01/2027']]);
  });
  it('says a day in few words or among many', () => {
    const read = (cell: string) => csv(`Post,Notes\nNew van,${cell}`).posts[0];
    expect(read('fri')).toMatchObject({ date: '2027-01-01', ask: 'when', says: 'fri', isBeside: true, text: 'New van' });
    for (const cell of ['this fri', 'sat am', 'Sat please', 'the 9th please', 'tomorrow', 'this weekend']) expect(read(cell).unread).toBe(cell);
    const long = csv('Post,Notes\nNew van,to go out on Friday 8 January if you can please Dave');
    expect(long.checks).toEqual(['Your list mentions “Friday 8 January”. Check the days.']);
    for (const cell of ['Sam', 'asap', 'bold']) expect(read(cell)).toMatchObject({ date: '', unread: '' });
  });
  it('may be the week, on its own or beside a day', () => {
    const read = (text: string) => csv(text).posts.map((p) => [p.date, p.ask, p.says]);
    expect(read('Week commencing,Post\n11/01/2027,Pie\n,Soup')).toEqual([['2027-01-11', 'when', '11/01/2027'], ['2027-01-11', 'when', '11/01/2027']]);
    expect(read('Week,Day,Post\n11/01/2027,Monday,Pie\n,Tuesday,Soup')).toEqual([['2027-01-11', undefined, undefined], ['2027-01-12', undefined, undefined]]);
  });
});

describe('a whole list', () => {
  const checks = (text: string) => {
    const read = isCells(text) ? readCells(text, false, TODAY) : readPieces(text, splitsOf(text)[0], false, TODAY);
    const going = read.posts.filter((p) => p.ask !== 'post' && p.ask !== 'ending').map((p) => p.text);
    return [...(read.checks || []), ...doubts(going, read.isSheet)].join(' ');
  };
  it('has nothing to point out when each post has its own date, or none says a day or a time', () => {
    for (const text of [
      'Boiler playing up? Ring us.\n\nWe fit bathrooms all over Hove.\n\n5/5 from Jo, thank you! £4.50 off, 24/7 call-out.',
      'Mon 4 Jan\nWe’re back! Open 8 till 4 as usual.\n\nWed 6 Jan\nNew on the menu: soup. The fair is on 23 January.',
    ]) expect(checks(text)).toBe('');
    // but where a sheet's days come from
    expect(checks('Post\tDate\nNew van\t04/01/2027\nMeet Sam\t06/01/2027')).toBe('We took the words from “Post” and the day from “Date”.');
  });
  it('names what to check when it says a day, a time or a month anywhere else', () => {
    for (const [text, said] of [
      ['February content plan\n\n**Monday**\nPie is on.\n\n**Tuesday**\nSoup is on.', '“February”, “Monday” and “Tuesday”'],
      ['One a week starting 11th January\n\nOur soup is on.\n\nMeet our Sam.', '“a week” and “11th January”'],
      ['4.1 New soup is on\n5.1 Meet our Sam', '“4.1”'],
      ['Morning: our soup is on.\n\nEvening: our pie is on.', '“Morning”'],
      ['Post\tDate\tBest\nNew van\t04/01/2027\tround 5pm', '“5pm”'],
      ['Post\tOffer ends\nNew van\t2027-01-31', '“31 Jan 2027”'],
      ['Soup is on.\n\nOne every other day please.\n\nMeet our Sam.', '“every other day”'],
    ]) expect(checks(text)).toContain(`Your list mentions ${said}`);
    // two posts under one date
    expect(checks('Monday 4 January\nMorning: Soup is on.\nEvening: Pie is on.\n\nTuesday 5 January\nMeet our Sam.')).toContain('Check the days.');
    expect(checks('Wk\tPost\n1\tNew van\n2\tMeet Sam')).toContain('We worked out some of the days. Check them.');
  });
  it('names what to check when a day it can’t read stands between posts with dates', () => {
    const between = (line: string, gap: string) =>
      ['4 January 2027\nOur boiler checks start today.', `${line}\nTwo engineers wanted. Tell your mates.`, '8 January 2027\nNew vans have arrived.'].join(gap);
    for (const gap of ['\n\n', '\n'])
      for (const line of ['Week of 11 January', 'w/c 11 Jan', '6 & 8 January 2027', '7 Jan / 9 Jan', 'Then 7 January', 'LATER: 7 Jan', '7 January?', '07 / 01 / 2027', 'Sixth of January', 'No date yet', 'Not sure when', 'mid January', 'payday', 'Whenever', 'After the school run'])
        expect([line, checks(between(line, gap))]).not.toEqual([line, '']);
    // and straight under a date
    for (const line of ['Week of 11 January', '6 & 8 January 2027', '7, 9 and 11 January 2027', '7 January?', 'No date yet'])
      expect([line, checks(`4 January 2027\n\n${line}\nTwo engineers wanted. Tell your mates.\n\n8 January 2027\nNew vans have arrived.`)]).not.toEqual([line, '']);
    // a date in a sentence at the top is what the post is about
    expect(checks('Mon 4 Jan\nOur open day is on 14 January.\n\nWed 6 Jan\nNew vans have arrived.')).toBe('');
  });
  it('names what to check when a time in other words, or a label, starts its posts', () => {
    for (const start of ['0900', 'half 6', 'Teatime', 'First thing', 'In two weeks'])
      expect(checks(`${start}: Our soup is on.\n\nWe fit bathrooms all over Hove.`)).toContain(`“${start}`);
    expect(checks('Post one: Our soup is on.\n\nWinter offer: We fit bathrooms all over Hove.')).toContain('Some posts start with “Post one:” and “Winter offer:”. That goes out too.');
    for (const [a, b] of [['Week1:', 'Week2:'], ['Mondya -', 'Tuesdya -'], ['M -', 'W -'], ['2027/01/04', '2027/01/06'], ['04 01 2027', '06 01 2027'], ['040127', '060127'], ['Facebook:', 'Instagram:']])
      expect(checks(`${a} Our soup is on.\n\n${b} We fit bathrooms all over Hove.`)).toContain(`${b.replace(/ -$/, '')}`);
    expect(checks('04/01/2027 09:00 Our soup is on.\n05/01/2027 09:00 Meet our Sam.')).not.toContain('09:');
  });
  it('names what to check when lines of it may not be for posting, or a column is left', () => {
    for (const line of ['Would you like a few more?', 'I left out a discount.', 'Speak soon,', 'Karen', '???', '| 1 | Pie |', 'Option 2: Short and Punchy', 'Posts for the café:'])
      expect(checks(`Our soup is on today, come and try it.\n\nMeet our Sam, who joined us.\n${line}\n\nWe fit bathrooms all over Hove.`)).toContain(`“${line}” may not be for posting.`);
    for (const line of ['Hope that helps!', 'Anything else?', 'All three are short, as you asked.', 'Soup is back on (done)', 'Skip this one, Sam has left.', 'Don’t use, Dave hates it', 'blank)', 'Need something about the raffle.', 'Meet Jo. POSTED'])
      expect(checks(`Our soup is on today, come and try it.\n\nMeet our Sam, who joined us.\n\n${line}`)).toContain(`“${line}” may not be for posting.`);
    expect(checks('Our soup is on today.\nMeet our Sam, who joined us.')).toBe('Each line is a post of its own.');
    expect(checks('✅ 4 January: Our soup is on.\n\n6 January: Meet our Sam.')).toContain('“✅ 4 January: Our soup is on.” has a tick. Check that you want it to go out.');
    expect(checks('✅ Our soup is on.\n\n✅ Meet our Sam, who joined us.')).toBe('');
    expect(checks('We’ll keep you posted about the fair.\n\nMeet our Sam, who joined us.')).toBe('');
    // the fourth and those after it are counted
    expect(checks(['Karen', 'Jo to check', 'Option 2', 'Draft two', 'Speak soon,'].map((l) => `Our soup is on today.\n${l}`).join('\n\n'))).toContain('“Option 2” and 2 more may not be for posting.');
    expect(checks('Post\tDate\tStatus\nNew van\t04/01/2027\tDO NOT POST')).toContain('“Status” says “DO NOT POST”, and we didn’t use it.');
    // however many marks a column has
    expect(checks(['Post\tDate\tStatus', ...['Posted', 'Approved', 'Draft', 'Ready', 'On hold', 'Idea'].map((mark, i) => `Pie week ${i}\t0${i + 1}/01/2027\t${mark}`)].join('\n'))).toContain('“Status” says “Posted”, “Draft”, “On hold” and “Idea”, and we didn’t use it.');
    expect(checks(['Post\tTopic', ...['Old town walk', 'Live music night', 'Gift ideas', 'No fuss lunches'].map((topic, i) => `Pie week ${i}\t${topic}`)].join('\n'))).not.toContain('Topic');
    // another post under a date of its own, in the same cell
    expect(checks('Post\tDate\n"Soup is on.\n\nTuesday 5 January\nPie is on."\t04/01/2027')).toContain('Your list mentions “Tuesday 5 January”');
    expect(checks('Our soup is on today, come and try it.\nSee you there :)\n\nMeet our Sam, who joined us.')).toBe('');
    expect(checks('Post\nNew van\nMeet Sam\nWould you like me to add photo ideas for each one?')).toContain('photo ideas for each one?” may not be');
    for (const cell of ['tbc', 'Rest day', 'Note to self: ring Dave']) expect(checks(`Post\tDate\nNew van\t04/01/2027\n${cell}\t05/01/2027`)).toContain(`“${cell}” may not be`);
  });
  it('names a note to somebody at the end of a post, in a sheet too', () => {
    for (const note of ['Jo - don’t put this up until Mrs Hill has said yes', '[Photo: the van outside]', 'NB check the price with Dad first', 'Ask Karen which one', 'Skip this one']) {
      expect(checks(`Post\tDate\n"Our soup is on today, come and try it.\n${note}"\t04/01/2027\nMeet our Sam, who joined us.\t05/01/2027`)).toContain(`“${note}” may not be for posting.`);
      // one that is asked about on its card already isn't named again
      const pasted = `Our soup is on today, come and try it.\n${note}\n\nMeet our Sam, who joined us.`;
      if (!/^NB/.test(note)) expect(checks(pasted)).toContain(`“${note}” may not be for posting.`);
      else expect(readPieces(pasted, splitsOf(pasted)[0], false, TODAY).posts[0].ask).toBe('ending');
    }
    // the only one that doesn’t end as the others do
    expect(checks('Soup is back on.\n\nraffle prizes\n\nMeet our Sam!\n\nOpen until 5pm.')).toContain('“raffle prizes” may not be for posting.');
    expect(checks('Soup is back on the menu\n\nPie night is on again\n\nMeet our Sam!\n\nWe are open until late')).toBe('');
    for (const line of ['Ask us for a quote.', 'What to write on a card?', 'How to post a parcel.', 'Check the date on your boiler.', 'Something for everyone.'])
      expect(checks(`Post\tDate\nOur soup is on today.\t04/01/2027\n${line}\t05/01/2027\nMeet our Sam.\t06/01/2027`)).toBe('We took the words from “Post” and the day from “Date”.');
  });
  it('names a note before a greeting, and only its sentence of a long line', () => {
    const hello = ['everyone', 'Hull', 'all', 'folks'].map((who, i) => `"Hi ${who}!\nSoup number ${i} is on today."\t0${i + 4}/01/2027`);
    expect(checks(`Post\tDate\n${hello.join('\n')}\n"We are fitting a new kitchen in Hove this week, come and see it. Jo - don’t put this up until Mrs Hill has said yes."\t09/01/2027`)).toContain(' “Jo - don’t put this up until Mrs Hill has said yes.” may not be for posting.');
  });
  it('leaves the ordinary words of a plumber, a café and a salon alone', () => {
    for (const line of ['Don’t put it off, book your boiler service today.', 'Do not put these down the toilet: wipes, nappies and floss.', 'Smell gas? Turn it off and do not use it until an engineer has been.', 'Something for the weekend? Our cheese scones are back.', 'The council has approved our new terrace!', 'Text to confirm your slot.', 'Check with us before you book a holiday.', 'Ask Kelly about balayage at your next visit.', 'Two pies for £10.\n(While stocks last)', 'Skip the gym and join our litter pick instead.', 'Need something to do this weekend? Come and plant a tree.', 'Don’t use hot water on fresh colour.', 'Something about a cinnamon bun just makes January better.', 'Gift vouchers available all year round', 'Soup is on.\n(Closed Sundays)'])
      expect([line, doubts(['Our soup is on today.', line, 'Meet our Sam.'], true)]).toEqual([line, []]);
  });
  it('never takes tick boxes for words', () => {
    const list = readCells('Date\tPost?\tCaption\n04/01/2027\tTRUE\tSoup is on.\n05/01/2027\tFALSE\tMeet Sam.\n\tFALSE\t', false, TODAY);
    expect(list.posts.map((p) => p.text)).toEqual(['Soup is on.', 'Meet Sam.']);
    expect(list.checks).toContain('“Post?” says “TRUE” and “FALSE”, and we didn’t use it.');
    expect(readTable([['Pie.', 'TRUE'], ['Meet Sam.', 'FALSE'], ...Array.from({ length: 40 }, () => ['', 'FALSE'])], false, TODAY).posts.map((p) => p.text)).toEqual(['Pie.', 'Meet Sam.']);
  });
  it('always names each note to somebody, and leaves an invitation alone', () => {
    const posts = ['Boilers fixed today. Give us a shout on 01273 555010.', 'New soup is on.\nTell me below!', 'We are hiring.\nLink in bio', 'Pie night.\nEmail hall@example.com to book', 'Quiz night.\nTreat yourself'];
    expect(doubts([...posts, 'Meet Sam.'], true)).toEqual([]);
    const notes = ['Ask Karen which one', 'Ask Dave which one', 'Skip this one', 'Check with Sue', 'Jo - don’t put this up until Mrs Hill has said yes'];
    for (const isSheet of [true, false]) for (const note of notes) expect(doubts([...posts, ...notes], isSheet).join()).toContain(`“${note}”`);
  });
  it('names the rows with a day and no post, and what an error stood for', () => {
    const list = (table: string) => readCells(table, false, TODAY);
    expect(list('Date\tPost\n04/01/2027\tSoup is on.\n05/01/2027\t\n06/01/2027\t#NAME?\n07/01/2027\tMeet Sam.').empty).toEqual(['05/01/2027', '06/01/2027, #NAME?']);
    // over a post that didn't take its day, too
    expect(list('Date\tPost\n04/01/2027\t\n\tSoup is on.\n\t\n05/01/2027\tMeet Sam.').empty).toEqual(['04/01/2027']);
    expect(list('Post\tLink\tChannels\tPicture\nBook here:\t#REF!\t#N/A\t#VALUE!').posts).toMatchObject([{ text: 'Book here:', aside: '#REF!', channels: '#N/A', pictures: ['#VALUE!'] }]);
    // two tables side by side
    expect(list('Date\tPost\tDate\tPost\n04/01/2027\tSoup is on.\t05/01/2027\tMeet Sam.').unused).toContain('Date, column C');
  });
  it('takes the time from the one other column of times, and says so', () => {
    const read = readCells('Post\tDate\tBest time to post\nNew van\t04/01/2027\t5:30pm\nMeet Sam\t06/01/2027\t9am', false, TODAY);
    expect(read.posts.map((p) => p.time)).toEqual(['17:30', '09:00']);
    expect(read.checks).toEqual(['We took the words from “Post”, the day from “Date” and the time from “Best time to post”.']);
  });
  it('goes by the day to publish, not the day of the event', () => {
    for (const [names, says] of [['Publish date\tDate', '“Publish date”'], ['Date\tPublish date', '“Publish date”'], ['Date\tDate (of event)', '“Date”'], ['Date (of event)\tDate', '“Date”'], ['Post date\tDate', '“Post date”']]) {
      const isFirst = `“${names.split('\t')[0]}”` === says;
      const row = (when: string, event: string) => (isFirst ? [when, event] : [event, when]).join('\t');
      const read = readCells(`${names}\tPost\n${row('04/01/2027', '09/01/2027')}\tQuiz night\n${row('06/01/2027', '16/01/2027')}\tCraft fair`, false, TODAY);
      expect([names, ...read.posts.map((p) => p.date)]).toEqual([names, '2027-01-04', '2027-01-06']);
      expect(read.checks![0]).toBe(`We took the words from “Post” and the day from ${says}.`);
      expect(read.unused).toHaveLength(1);
    }
    // the same day twice loses neither, nor the time with one of them
    expect(readCells('Scheduled date\tDate and time\tPost\n04/01/2027\t04/01/2027 09:00\tPie', false, TODAY)).toMatchObject({ unused: [], posts: [{ date: '2027-01-04', time: '09:00' }] });
    expect(readCells('When\tPost date\tPost\n09/01/2027\t04/01/2027\tQuiz night', false, TODAY).posts[0].date).toBe('2027-01-04');
    // an empty column says nothing
    expect(readCells('Date\tPost\tNotes\tNotes\n04/01/2027\tPie\t\t', false, TODAY).checks).toEqual(['We took the words from “Post” and the day from “Date”.']);
    // a day beside its date is no second date
    expect(readCells('Day\tDate\tPost\nMonday\t04/01/2027\tPie', false, TODAY)).toMatchObject({ unused: [], posts: [{ date: '2027-01-04' }] });
    expect(readCells('Date\tPost 1\tPost 2\n04/01/2027\tPie\tSoup', false, TODAY).checks![0]).toContain('the words from “Post 1” and “Post 2”');
  });
  it('reads a sheet with thousands of empty cells beside its posts as fast as any', () => {
    const at = performance.now();
    const wide = (text: string) => [text, ...Array(3000).fill('')];
    expect(readTable([wide('Post'), ...Array.from({ length: 100 }, (_, i) => wide(`Words of post ${i}`))], false, TODAY).posts).toHaveLength(100);
    expect(readTable([['Post'], ['Pie'], ...Array.from({ length: 200000 }, () => ['', ''])], false, TODAY).posts).toHaveLength(1);
    expect(performance.now() - at).toBeLessThan(1000);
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
    expect(posts.map((p) => [p.text, p.date, p.time, p.aside])).toEqual([
      ['It’s here.', '', '', 'Our new van'],
      ['Open late on Friday', '', '', ''],
      ['Last one', '2027-01-05', '09:00', ''],
    ]);
  });
  const week = [
    'Here’s a week of posts for your plumbing business:',
    '### Monday – Meet the team\n**Caption:** Meet Sam, who joined us this month.\n\n**Hashtags:** #Hove #Plumber\n**Image idea:** Sam next to the van',
    '---',
    '### Tuesday – Quick tip\n**Caption:** Radiators cold at the top?\n\n- Have a cloth ready\n\n**Image idea:** A radiator valve',
    '---',
    'Would you like me to write shorter versions for Instagram?',
  ].join('\n\n');
  it('reads a week an assistant wrote: its days, and none of its headings, photo ideas or talk', () => {
    expect(splitsOf(week)[0]).toBe('days');
    const { posts, said } = readPieces(week, 'days', false, TODAY);
    expect(posts.map((p) => [p.date, p.text, p.aside])).toEqual([
      ['2026-12-28', 'Meet Sam, who joined us this month.\n\n#Hove #Plumber', 'Meet the team. Image idea: Sam next to the van'],
      ['2026-12-29', 'Radiators cold at the top?\n\n- Have a cloth ready', 'Quick tip. Image idea: A radiator valve'],
    ]);
    expect(said).toEqual(['Here’s a week of posts for your plumbing business:', 'Would you like me to write shorter versions for Instagram?']);
    // all of it, when the owner says it is one post
    expect(readPieces(week, 'one', false, TODAY).posts[0].text).toContain('Here’s a week of posts');
  });
  it('takes a day off the front of each post, however it is written', () => {
    const days = (text: string) => list(text).map((p) => [p.date, p.time, p.text]);
    const both = [['2026-12-28', '', 'Buns are back.'], ['2026-12-30', '', 'Soup today.']];
    expect(days('Here’s a week of posts for your café:\n\n**Monday:** Buns are back.\n\n**Wednesday:** Soup today.')).toEqual(both);
    expect(days('Monday\nBuns are back.\n\nWednesday\nSoup today.')).toEqual(both);
    expect(days('1. **Monday** – Buns are back.\n2. **Wednesday** – Soup today.')).toEqual(both);
    expect(days('**Monday (Treats)**\n“Buns are back.”\n\n**Wednesday (Lunch)**\nSoup today.')).toEqual(both);
    expect(days('**Post 1 – Monday, 9:00 AM**\n\nBuns are back.\n\n**Post 2 – Monday 4 January, 12:30**\n\nSoup today.')).toEqual([
      ['2026-12-28', '09:00', 'Buns are back.'], ['2027-01-04', '12:30', 'Soup today.'],
    ]);
    expect(days('## Week 1\n\n**Monday**\nA\n\n**Friday**\nB\n\n## Week 2\n\n**Monday**\nC').map((d) => [d[0], d[2]])).toEqual([
      ['2026-12-28', 'A'], ['2027-01-01', 'B'], ['2027-01-04', 'C'],
    ]);
  });
  it('starts each week a week on, and reads labels with their value below, best times and one caption for each platform', () => {
    const weeks = '## Week 1\n**Monday**\nA\n\n**Wednesday**\nB\n\n## Week 2\n\n**Wednesday**\nC';
    expect(list(weeks).map((p) => p.date)).toEqual(['2026-12-28', '2026-12-30', '2027-01-06']);
    const below = '**Monday**\n**Caption:** A\n\n**Image idea:**\n\nSam by the van\n\n**Tuesday**\n**Caption:** B';
    expect(list(below).map((p) => [p.text, p.aside])).toEqual([['A', 'Image idea: Sam by the van'], ['B', '']]);
    const best = '**Post 1**\nBuns.\nBest time to post: Monday, 9am\n\n**Post 2**\nSoup.\nBest time to post: 9 to 11 AM';
    expect(list(best).map((p) => [p.text, p.date, p.time, p.unread])).toEqual([['Buns.', '2026-12-28', '09:00', ''], ['Soup.', '', '', '9 to 11 AM']]);
    const each = '### Monday\n**Facebook caption:** Long\n**Instagram caption:** Short\n\n### Tuesday\n**Facebook caption:** Soup';
    expect(list(each).map((p) => [p.text, p.date, p.channels])).toEqual([
      ['Long', '2026-12-28', 'Facebook'], ['Short', '2026-12-28', 'Instagram'], ['Soup', '2026-12-29', 'Facebook'],
    ]);
  });
  it('takes no word out of a list an owner typed', () => {
    const lists = [
      ['Boiler service only £75 this month.\nText: 07700 900123 to book', 'New van.\nText: 07700 900123 to book'],
      ['Quiz night is back!\nDate: 15 January\nTime: 7pm\nVenue: The Crown', 'Steak night!\nDate: 16 January\nTime: 6pm'],
      ['Monday, Tuesday and Wednesday we are closed', 'Friday-night specials are back'],
      ['31 December: we close at 12:00', 'New mugs are in.'],
      ['29 December - 5 January: closed', '6 January: open'],
      ['5 January sale starts', '6 January we rest'],
      ['Monday: closed for training', 'Tuesday: open late'],
      ['Our buns are fresh.', '| Item | Price |\n|---|---|\n| Bun | £1 |', 'See you soon.'],
      ['Here are some fence posts we put in this week in Shoreham.', 'Decking from £80 a metre.'],
      ['Day 1 - free mince pie with any coffee', 'Day 2 - free tea'],
      ['"Fixed it in an hour"', '“Lovely job”'],
      ['New mugs are in.', 'Let me know if you want one and I’ll post it out.'],
      ['Gates too.', 'I can replace broken fence posts from £40.'],
      ['Won 3-1!\nGoal: Jamie Smith 23’', 'Lost 0-1\nGoal: Al 3’'],
      ['Kitchen done\n📸 Photo: Jo Smith Photography', 'Bath done\n📸 Photo: Jo Smith Photography'],
      ['10 fence posts for £60, this week only:', 'Gates too.', 'I can also come to you, any evening this month.'],
      ['If you like cake, you’ll love these.', 'Here’s how we set fence posts:', 'Want me to fix these for you?'],
    ];
    for (const texts of lists) {
      const text = texts.join('\n\n');
      expect(isCells(text)).toBe(false);
      expect(list(text)).toMatchObject(texts.map((t) => ({ text: t, time: '' })));
      expect(readPieces(text, 'gaps', false, TODAY).said).toEqual([]);
    }
    // the day it names is when it goes out, though the words stay
    expect(list('Monday: closed for training\n\nTuesday: open late').map((p) => p.date)).toEqual(['2026-12-28', '2026-12-29']);
  });
  it('takes the day off a plain week, where every post starts with one, and names it', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.aside, p.text]);
    const week = [['2026-12-28', 'Monday', 'New week, hot coffee'], ['2026-12-29', 'Tues', 'Pie night tonight']];
    for (const between of ['\n', '\n\n']) expect(read(`Monday: New week, hot coffee${between}Tues: Pie night tonight`)).toEqual(week);
    expect(read('- Monday: New week, hot coffee\n- Tues: Pie night tonight')).toEqual(week);
    expect(readPieces('Week 1\nMonday: A\nFriday: B\n\nWeek 2\nMonday: C\nAnd tea.', 'days', false, TODAY).posts.map((p) => [p.date, p.aside, p.text])).toEqual([
      ['2026-12-28', 'Monday', 'A'], ['2027-01-01', 'Friday', 'B'], ['2027-01-04', 'Monday', 'C\nAnd tea.'],
    ]);
    // opening hours, a day without words, a day inside a post, and one post of them all stay as typed
    for (const text of ['Monday: closed\nTuesday: 9 to 5', 'Monday: 9am-5pm\nTuesday: open late', 'Monday: 9 till 5\nTuesday: 10am til 4pm', 'Monday: Lunch 12-2, dinner 5-9\nTuesday: Open until 8pm']) {
      expect(read(text).map((p) => [p[1], p[2]])).toEqual(text.split('\n').map((l) => [undefined, l]));
    }
    for (const inside of ['Tuesday: Pie', 'Tuesday - Pie', 'Sat & Sun: Roast']) expect(read(`Monday: Soup\n${inside}\n\nWednesday: Cake`).map((p) => p[2])).toEqual([`Monday: Soup\n${inside}`, 'Wednesday: Cake']);
    // 5 January is a Tuesday
    expect(read('5 January\nMonday: Coffee\n\n6 January\nWednesday: Pie').map((p) => p[2])).toEqual(['Monday: Coffee', 'Wednesday: Pie']);
    expect(readPieces('Monday: Soup\nTuesday: Pie', 'one', false, TODAY).posts.map((p) => p.text)).toEqual(['Monday: Soup\nTuesday: Pie']);
  });
  it('takes a list’s days from its first full date', () => {
    expect(list('Monday 11 January\nBack open\n\nWednesday\nHalf price\n\nFriday\nLate night').map((p) => [p.date, p.text])).toEqual([
      ['2027-01-11', 'Back open'], ['2027-01-13', 'Half price'], ['2027-01-15', 'Late night'],
    ]);
    // the day of one goes as the date of the other does
    expect(list('Monday 11 January: Back open\n\nWednesday: half price').map((p) => [p.date, p.text])).toEqual([
      ['2027-01-11', 'Back open'], ['2027-01-13', 'half price'],
    ]);
  });
  it('finds the days under any opening, and keeps a post’s own paragraphs together', () => {
    const week = '### Monday – Coffee\nTwo for one.\n\nAll day.\n\n### Tuesday – Cake\nCake day.';
    for (const opening of ['# Weekly Social Media Plan', 'Got it! Here’s a content calendar for January.', 'Here’s a 5-day plan for your café ☕']) {
      const text = `${opening}\n\n${week}`;
      expect(list(text).map((p) => [p.date, p.text])).toEqual([['2026-12-28', 'Two for one.\n\nAll day.'], ['2026-12-29', 'Cake day.']]);
      expect(readPieces(text, 'days', false, TODAY).said).toEqual([opening.replace('# ', '')]);
    }
    expect(list('**Monday, 28 December – 9:00am**\nA\n\n**Tuesday, 29 December | 5:30 PM**\nB').map((p) => [p.date, p.time, p.text])).toEqual([
      ['2026-12-28', '09:00', 'A'], ['2026-12-29', '17:30', 'B'],
    ]);
  });
  it('leaves an assistant’s titles, ideas and tips out of numbered posts', () => {
    const text = 'Here are 2 posts for your bakery:\n\n---\n\n**Post 1: Fresh bread**\n\nBread is out.\n\n*Image idea: a loaf*\n\n---\n\n**Post 2: Cakes**\n\nCakes too.\n\n[Image: a cake]\n\n*Hashtags: #cake*\n\n---\n\nEnjoy! These posts are ready to copy.\n\n### Posting tips\n\n- Reply quickly';
    expect(splitsOf(text)[0]).toBe('numbers');
    const answer = readPieces(text, 'numbers', false, TODAY);
    expect(answer.posts.map((p) => [p.text, p.aside])).toEqual([
      ['Bread is out.', 'Fresh bread. Image idea: a loaf'], ['Cakes too.\n\n#cake', 'Cakes. Image: a cake'],
    ]);
    expect(answer.said).toEqual(['Here are 2 posts for your bakery:', 'Enjoy! These posts are ready to copy.', 'Posting tips', '- Reply quickly']);
  });
  it('makes a post for each platform under a day, and one of the bonus after the last', () => {
    expect(list('### Monday\n\n**Facebook:**\nLong\n\n**Instagram:**\nShort\n\n### Tuesday\n**Theme:** Fun\n**Text:** B\n\n---\n\n**Bonus post**\nC')
      .map((p) => [p.date, p.channels, p.text, p.aside])).toEqual([
      ['2026-12-28', 'Facebook', 'Long', ''], ['2026-12-28', 'Instagram', 'Short', ''],
      ['2026-12-29', '', 'B', 'Theme: Fun'], ['', '', 'Bonus post\nC', ''],
    ]);
  });
  it('sends a post with one platform over it to that platform', () => {
    const read = (text: string) => readPieces(text, splitsOf(text)[0], false, TODAY).posts.map((p) => [p.channels, p.text]);
    expect(read('### Monday\n**Facebook:** Long caption\n\n### Tuesday\n**Instagram:**\nShort caption')).toEqual([['Facebook', 'Long caption'], ['Instagram', 'Short caption']]);
    // not where the words say how to find the business
    expect(read('### Monday\nCome and see us.\nInstagram: @hovecafe\n\n### Tuesday\nSoup today.\nFacebook: Hove Cafe')).toEqual([
      ['', 'Come and see us.\nInstagram: @hovecafe'], ['', 'Soup today.\nFacebook: Hove Cafe'],
    ]);
    expect(read('### Monday\n**We are open late!**\nInstagram: hovecafe\n\n### Tuesday\n**Soup is back**\nFacebook: Hove Cafe')).toEqual([
      ['', 'We are open late!\nInstagram: hovecafe'], ['', 'Soup is back\nFacebook: Hove Cafe'],
    ]);
    expect(read('### Monday\n**Caption:** Come and see us.\nFacebook: Hove Cafe\n\n### Tuesday\n**Instagram:**\n**Caption:** Soup today.').map(([, text]) => text)[0]).toBe('Come and see us.\nFacebook: Hove Cafe');
  });
  it('goes by the number of a week, its year, and the dates between its days', () => {
    const dates = (text: string) => readPieces(text, 'days', false, TODAY).posts.map((p) => p.date);
    expect(dates('## Week 1\n**Monday:** A\n\n## Week 3\n**Monday:** B')).toEqual(['2026-12-28', '2027-01-11']);
    expect(dates('## Week 53\n**Monday:** A\n\n## Week 1\n**Monday:** B\n\n## Week 2\n**Monday:** C')).toEqual(['2026-12-28', '2027-01-04', '2027-01-11']);
    expect(dates('## Week 53\n**Monday:** A\n\n## Week 1\n**Monday:** B\n\n## Week 3\n**Monday:** C')).toEqual(['2026-12-28', '2027-01-04', '2027-01-18']);
    expect(dates('## Week 52\n**Monday:** A\n\n## Week 2\n**Monday:** B')).toEqual(['2026-12-28', '2027-01-11']);
    expect(dates('## Week 1 – Facebook\n**Monday:** A\n\n## Week 1 – Instagram\n**Monday:** B\n\n## Week 3\n**Monday:** C')).toEqual(['2026-12-28', '2027-01-04', '2027-01-11']);
    expect(dates('## Week 4–10 January\n**Monday:** A\n\n**Tuesday:** B')).toEqual(['2027-01-04', '2027-01-05']);
    expect(dates('## 3–9 January 2028\n**Monday:** A\n\n**Tuesday:** B')).toEqual(['2028-01-03', '2028-01-04']);
    expect(dates('**5 January:** A\n\n**Wednesday:** B\n\n**Friday:** C')).toEqual(['2027-01-05', '2027-01-06', '2027-01-08']);
  });
  it('keeps a last paragraph that is the post’s own', () => {
    for (const last of ['Feel free to pop in for a chat.', 'I can’t thank you all enough 💕', 'These are selling fast.', 'Let me know if you’d like a quote.'])
      expect(list(`**Monday**\nA\n\n**Tuesday**\nB\n\n${last}`)[1].text).toBe(`B\n\n${last}`);
  });
  it('goes by a date on a line of its own, and a week’s own dates', () => {
    const labels = '### Post 1\n**Date:** Monday 4 January 2027\n**Time:** 9:00 AM\n**Platform:** Facebook\n**Caption:** Back!\n\n### Post 2\n**Day:** Friday\n**Caption:** Fish';
    expect(list(labels).map((p) => [p.date, p.time, p.channels, p.text])).toEqual([['2027-01-04', '09:00', 'Facebook', 'Back!'], ['2027-01-08', '', '', 'Fish']]);
    expect(list('Post 1\nDate: 4 January\nTime: 9am\nBack\n\nPost 2\nDate: 6 January\nSoup').map((p) => [p.date, p.time, p.text])).toEqual([
      ['2027-01-04', '09:00', 'Back'], ['2027-01-06', '', 'Soup'],
    ]);
    for (const [one, two] of [['## Week 1 (4–10 January)', '## Week 2 (11–17 January)'], ['Week 1: Jan 4 - 10', 'Week 2: Jan 11 - 17'], ['**Week commencing 4 January**', '**Week commencing 11 January**']])
      expect(list(`${one}\n\n### Monday\nA\n\n### Friday\nB\n\n${two}\n\n### Monday\nC`).map((p) => [p.date, p.text])).toEqual([
        ['2027-01-04', 'A'], ['2027-01-08', 'B'], ['2027-01-11', 'C'],
      ]);
    for (const week of [
      '## Week 1 (4 January 2027 – 10 January 2027)', '## Week 1 (4 January – 10 January 2027)', '## Week 1: January 4 – 10, 2027', '**Week 1 – 4 January**',
      '## Week 1 (04/01/2027 – 10/01/2027)', '## Week 1: Monday 4 January – Sunday 10 January', '## 4–10 January',
    ]) expect(list(`${week}\n\n### Monday\nA\n\n### Friday\nB`).map((p) => [p.date, p.text]), week).toEqual([['2027-01-04', 'A'], ['2027-01-08', 'B']]);
    for (const [name, one, two] of [['Week', '04/01/2027', '11/01/2027'], ['Week', '4 January', '11 January'], ['Week commencing', '2027-01-04', '2027-01-11']])
      expect(csv(`${name},Day,Post\n${one},Monday,A\n${two},Monday,B`).posts.map((p) => p.date)).toEqual(['2027-01-04', '2027-01-11']);
    // a weekday written once for its posts, as a date is
    const under = (sheet: string) => csv(sheet).posts.map((p) => [p.date, p.time, p.unread]);
    expect(under('Day,Time,Post\nFriday,09:00,A\n,12:00,B\n,17:00,C\nSaturday,10:00,D')).toEqual([['2027-01-01', '09:00', ''], ['2027-01-01', '12:00', ''], ['2027-01-01', '17:00', ''], ['2027-01-02', '10:00', '']]);
    expect(under('Day,Time,Post\nFriday,09:00,A\n,08:00,B')).toEqual([['2027-01-01', '09:00', ''], ['', '08:00', '08:00']]);
    expect(under('Day,Time,Channel,Post\nFriday,09:00,Facebook,A\nMonday,09:00,Facebook,B\n,17:00,Instagram,C').map(([date]) => date)).toEqual(['2027-01-01', '2027-01-04', '2027-01-04']);
    expect(under('Week,Day,Time,Post\n1,Friday,09:00,A\n2,,17:00,B')[1][0]).not.toBe('2027-01-01');
    expect(under('Week,Date,Time,Post\n1,2027-01-08,09:00,A\n,,12:00,B\n2,,17:00,C')).toEqual([['2027-01-08', '09:00', ''], ['2027-01-08', '12:00', ''], ['', '17:00', '']]);
    expect(csv('w/c,Day,Post\n4th,Monday,A').posts[0]).toMatchObject({ date: '', unread: '4th Monday' });
    expect(list('**Post 1**\n**Date & Time:** Monday 4 January, 9am\nA\n\n**Post 2 – 6 January**\nB').map((p) => [p.date, p.time, p.text])).toEqual([
      ['2027-01-04', '09:00', 'A'], ['2027-01-06', '', 'B'],
    ]);
    expect(list('**Week 1 – Monday**\nA\n\n**Week 2 – Wednesday**\nB').map((p) => p.date)).toEqual(['2026-12-28', '2027-01-06']);
    expect(csv('Week,Day,Channel,Post\n1,Monday,Facebook,A\n2,Monday,Facebook,B\n1,Tuesday,Instagram,C\n2,Tuesday,Instagram,D').posts.map((p) => p.date))
      .toEqual(['2026-12-28', '2027-01-04', '2026-12-29', '2027-01-05']);
  });
  it('waits for the owner where a day and its date disagree, or have just passed', () => {
    expect(readWhen('Monday 5 January', false, TODAY)).toBeNull();
    expect(readWhen('26 December', false, TODAY)?.date).toBe('2026-12-26');
    for (const text of ['Monday 5 January\nBack\n\nWednesday\nHalf price', '**Monday, 5 January**\nBack\n\n**Wednesday**\nHalf price'])
      expect(list(text).map((p) => [p.date, p.unread.replace(',', ''), p.text])).toEqual([['', 'Monday 5 January', 'Back'], ['', 'Wednesday', 'Half price']]);
  });
  it('splits at the days under week headings, and offers the dates where the days are wrong', () => {
    const week = 'Week 1: \nMonday 29 December - 7:00am\nSlow down.\n\nWednesday 31 December - 12:00pm\nCome as you are.\n\nWeek 2:\nTuesday 5 January - 10:30am\nBack tonight.';
    expect(splitsOf(week)[0]).toBe('days');
    expect(list(week).map((p) => [p.date, p.time, p.unread, p.meant, p.text])).toEqual([
      ['', '07:00', 'Monday 29 December - 7:00am', '2026-12-29', 'Slow down.'],
      ['', '12:00', 'Wednesday 31 December - 12:00pm', '2026-12-31', 'Come as you are.'],
      ['2027-01-05', '10:30', '', undefined, 'Back tonight.'],
    ]);
    // the American way round, where only that fits the days, and a year of its own
    const meant = (text: string) => csv(`Post,Date\nHello,${text}`).posts[0].meant;
    expect(['Monday 1/4/2027', 'Wednesday 1/6/2027', 'Monday 5 Jan 28', 'Monday 5 January 10am'].map(meant)).toEqual(['2027-01-04', '2027-01-06', '2028-01-05', '2027-01-05']);
    expect(meant('Monday 5 January morning')).toBeUndefined();
    expect(readWhen('5 - Jan - 27', false, TODAY)?.date).toBe('2027-01-05');
    // never 31/12/2012
    expect(readWhen('31 December - 12:00pm', false, TODAY)).toEqual({ date: '2026-12-31', time: '12:00' });
    expect(csv('Post,Date\nHello,Monday 5 January 9am').posts[0]).toMatchObject({ date: '', time: '09:00', meant: '2027-01-05' });
  });
  it('splits where every post starts with its date, and names the date it took out', () => {
    const posts = [['2026-12-29', '', '29 December', 'Scones today.'], ['2026-12-31', '17:00', '31 December 5pm', 'Early close.']];
    const read = (text: string) => list(text).map((p) => [p.date, p.time, p.aside, p.text]);
    for (const between of ['\n', '\n\n']) expect(read(['29 December: Scones today.', '31 December 5pm: Early close.'].join(between))).toEqual(posts);
    expect(read('- 29 December: Scones today.\n- 31 December 5pm: Early close.')).toEqual(posts);
    expect(read('Week 1:\n29 December: Scones today.\n31 December 5pm: Early close.\n\nWeek 2:\n5 January: Cake.\nAnd tea.')).toEqual([...posts, ['2027-01-05', '', '5 January', 'Cake.\nAnd tea.']]);
    expect(read('### Week 1\n\n**29 December 2026**\nScones.\n\n**31 December 2026**\nSoup.\n\n### Week 2\n\n**5 January 2027**\nCake.').map((p) => [p[0], p[3]])).toEqual([
      ['2026-12-29', 'Scones.'], ['2026-12-31', 'Soup.'], ['2027-01-05', 'Cake.'],
    ]);
    // one 01/25 says the other is a month first too
    expect(read('01/04/2027: A\n\n01/25/2027: B').map((p) => p[0])).toEqual(['2027-01-04', '2027-01-25']);
    // dates inside a day's post start nothing
    expect(read('### Monday\nOpening hours:\n29 December: closed\n31 December: closed\n\n### Tuesday\nSoup').map((p) => p[3])).toEqual(['Opening hours:\n29 December: closed\n31 December: closed', 'Soup']);
  });
  it('leaves the dates in a post’s words, and never loses a post', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.unread, p.text]);
    const hours = 'New year hours:\n31 December: closed\n1 January: closed';
    expect(read(`29 December\nScones today.\n\n30 December\n${hours}`)).toEqual([['2026-12-29', '', 'Scones today.'], ['2026-12-30', '', hours]]);
    expect(read(`29 December: Scones today.\n\n30 December: ${hours}`)).toEqual([['2026-12-29', '', 'Scones today.'], ['2026-12-30', '', hours]]);
    // a colon elsewhere in a post keeps nothing from starting
    expect(read('28 December: Tea.\n\n29 December: Scones today.\nBook here:\nhttps://a.co/x\n\n30 December: Today’s specials:\n- Soup\n\n31 December: Cake.').map((p) => [p[0], p[2]])).toEqual([
      ['2026-12-28', 'Tea.'], ['2026-12-29', 'Scones today.\nBook here:\nhttps://a.co/x'], ['2026-12-30', 'Today’s specials:\n- Soup'], ['2026-12-31', 'Cake.'],
    ]);
    // some with a weekday or in bold
    expect(read('29 December: A\n\nWed 30 December: B\n\n**31 December:** C').map((p) => [p[0], p[2]])).toEqual([['2026-12-29', 'A'], ['2026-12-30', 'B'], ['2026-12-31', 'C']]);
    // a time may be all there is to say
    expect(read('31 December: 5pm\n1 January: Closed.')).toEqual([['', '31 December: 5pm', '31 December: 5pm'], ['2027-01-01', '', '1 January: Closed.']]);
    expect(read('Week 1: 29 December: A\nWeek 2: 5 January: B').map((p) => [p[0], p[2]])).toEqual([['2026-12-29', 'A'], ['2027-01-05', 'B']]);
    expect(read('Week 1: 29 December\nA\n\nWeek 2: 5 January\nB')).toEqual([['', '29 December', 'A'], ['', '5 January', 'B']]);
  });
  it('starts a plain Monday to Sunday with the next day it names', () => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const week = (names = days, title = '') => `${title}${names.map((d) => `### ${d} – Post\nWords for ${d}.`).join('\n\n')}`;
    const on = (text: string, today: string) => readPieces(text, splitsOf(text)[0], false, today).posts.map((p) => [p.date, p.later]);
    // on a Monday, Monday's goes last
    expect(on(week(), '2026-12-28')).toEqual([
      ['2027-01-04', '2027-01-04'], ['2026-12-29', '2027-01-05'], ['2026-12-30', '2027-01-06'], ['2026-12-31', '2027-01-07'],
      ['2027-01-01', '2027-01-08'], ['2027-01-02', '2027-01-09'], ['2027-01-03', '2027-01-10'],
    ]);
    // Monday is close enough to wait for on a Friday
    expect(on(week(), '2027-01-01').map((d) => d[0])).toEqual(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10']);
    // two weeks, a week that says when it is, and days in an order of their own stay as they are
    for (const text of [
      `${week(days, '## Week 1\n\n')}\n\n${week(days, '## Week 2\n\n')}`, week(days, '## Week 1 (4 January)\n\n'), week([...days, 'Monday']), week(['Monday', 'Friday', 'Wednesday']),
    ]) {
      expect(on(text, '2026-12-28').map((d) => d[1]).filter(Boolean)).toEqual([]);
      expect(on(text, '2026-12-28')[0][0]).toBe('2027-01-04');
    }
    // words above that say which week it is, and a table with a date in it
    for (const title of ['Here’s your content plan for next week:\n\n', 'Posts for the week of 4 January:\n\n', '## 4–10 January\n\n']) {
      expect(on(week(days, title), '2026-12-28')[1]).toEqual(['2027-01-05', undefined]);
    }
    expect(on(`${week()}\n\nWould you like me to write next week’s posts too?`, '2026-12-28')[1][0]).toBe('2026-12-29');
    const table = (rows: string[][]) => readTable([['Day', 'Post'], ...rows], false, '2026-12-28').posts.map((p) => p.date);
    expect(table([['Monday', 'Soup'], ['Tuesday', 'Pie']])).toEqual(['2027-01-04', '2026-12-29']);
    expect(table([['Monday', 'Soup'], ['Tuesday', 'Pie'], ['Thursday 7 January', 'Quiz']])).toEqual(['2027-01-04', '2027-01-05', '2027-01-07']);
  });
  it('offers the weekday too when it isn’t the date’s', () => {
    const read = (text: string, today = '2026-12-28') => readPieces(text, splitsOf(text)[0], false, today).posts.map((p) => [p.unread, p.meant, p.onDay]);
    // the 4th is a Monday
    expect(read('Sunday 4 January\nSunday night wind-down\n\nMonday 5 January\nMonday class is on tonight')).toEqual([
      ['Sunday 4 January', '2027-01-04', '2027-01-03'], ['Monday 5 January', '2027-01-05', '2027-01-04'],
    ]);
    // the Monday is today, and a week later is another week's
    expect(read('Monday 29 December\nA\n\nTuesday 30 December\nB').map((p) => p[2])).toEqual([undefined, '2026-12-29']);
  });
  it('knows an assistant’s first and last words in more forms', () => {
    const plain = 'Monday 11 January\nMats out at seven.\n\nWednesday 13 January\nLegs up the wall.';
    const week = '**Monday 11 January**\nMats out at seven.\n\n**Wednesday 13 January**\nLegs up the wall.';
    const words = ['Mats out at seven.', 'Legs up the wall.'];
    const read = (text: string) => { const { posts, said } = readPieces(text, splitsOf(text)[0], false, TODAY); return { words: posts.map((p) => p.text), said }; };
    for (const opening of ['Here are two more weeks of posts for your classes:', 'Here are seven posts for your classes:', 'Here’s another week of posts for your classes:', 'Two more weeks of posts for your classes:']) {
      for (const list of [plain, week]) expect(read(`${opening}\n\n${list}`)).toEqual({ words, said: [opening] });
    }
    for (const closing of ['Would you like me to suggest a photo idea to go with each one?', 'Shall I do the next two weeks?', 'Let me know if you want any changes.', 'Want me to add hashtags?']) {
      for (const list of [plain, week]) expect(read(`${list}\n\n${closing}`)).toEqual({ words, said: [closing] });
    }
    // an owner's own
    for (const own of ['Let me know if you want any changes to your booking.', 'Shall I do your next cut on Saturday?', 'Here are two dates for your diary: 9 and 16 January.', 'Three weeks of half-price classes start today.', 'Here are two posts for your garden fence, £40 each.', 'Would you like me to add you to the list?']) {
      expect(read(`New mugs are in.\n\n${own}`)).toEqual({ words: ['New mugs are in.', own], said: [] });
      expect(read(`${own}\n\nNew mugs are in.`)).toEqual({ words: [own, 'New mugs are in.'], said: [] });
    }
  });
  it('asks when only some posts start with a date', () => {
    expect(list('31 December: we close at 12:00\n\nNew mugs are in.\n\n2 January: back open').map((p) => [p.date, p.unread, p.meant, p.text])).toEqual([
      ['', '31 December', '2026-12-31', '31 December: we close at 12:00'], ['', '', undefined, 'New mugs are in.'], ['', '2 January', '2027-01-02', '2 January: back open'],
    ]);
  });
  it('leaves out an assistant’s tip, not a post’s own', () => {
    const week = '1. **Monday (9am)** – "Fresh fluff!"\n\n2. **Tuesday (12pm)** – "Muddy walk?"';
    const tip = '💡 **Tip:** Posts with real photos of your own dogs will perform much better than stock images.';
    const answer = readPieces(`${week}\n\n${tip}`, 'days', false, TODAY);
    expect(answer.posts.map((p) => p.text)).toEqual(['Fresh fluff!', 'Muddy walk?']);
    expect(answer.said).toEqual([tip.replace(/\*/g, '')]);
    for (const last of ['**Note:** Replace the details in brackets with your own.', '**Pro tip:** Reply to comments within an hour.', '**Why this works:** It mixes warmth and offers.', '**Next steps:** fill in the prices.'])
      expect(readPieces(`${week}\n\n${last}`, 'days', false, TODAY).said).toEqual([last.replace(/\*/g, '')]);
    expect(list('**Monday**\nA\n\n**Tuesday**\nB\n\nTip: bleed your radiators first.')[1].text).toBe('B\n\nTip: bleed your radiators first.');
  });
  it('waits where an assistant’s day and date disagree', () => {
    const wrong = '### Post 1\n**Day:** Monday\n**Date:** 5 January 2027\nA\n\n### Post 2\nB';
    expect(list(wrong)[0]).toMatchObject({ date: '', unread: 'Monday, 5 January', text: 'A' });
  });
  it('tells an assistant’s last words from a post’s own', () => {
    const read = (last: string) => readPieces(`Here are 2 posts for your salon:\n\n**1. New Year**\nNew hair.\n\n**2. Colour**\nCall 01273.\n\n${last}`, 'numbers', false, TODAY);
    const said = (last: string) => read(last).said!.includes(last);
    for (const last of [
      'Want me to turn these into a posting schedule?', 'If you tell me your opening hours, I can tailor these further.', 'You can post these on Monday and Friday.', 'If you’d like, I can make these funnier.',
    ]) expect(said(last), last).toBe(true);
    // those that could be either are asked about, and stay until the owner says
    for (const last of [
      'Would you like some for Valentine’s Day too?', 'Let me know if you want more like these.', 'Want me to do February as well?', 'Need anything else?', 'Hope that helps! 😊', 'Remember to add your booking link.',
      'Let me know in the comments what you’d do different!', 'Good luck to everyone running the Brighton Marathon!', 'If you want a new bathroom, I can send you some different ideas.',
    ]) expect(read(last).posts.map((p) => [p.text, p.ask]), last).toEqual([['New hair.', undefined], [`Call 01273.\n\n${last}`, 'ending']]);
    for (const last of [
      'Would you like a free quote? Ring Sam.', 'If you need a plumber, I can be there in an hour.', 'Happy to help with any job.', 'Just tell me what you need and I’ll do the rest.',
      'Want me to take a look at your boiler? Ring now.', 'Feel free to share this post!', 'You can use the car park behind us.',
    ]) expect(said(last), last).toBe(false);
  });
  it('always asks about the last paragraph of an assistant’s list, and not about an owner’s', () => {
    const asks = (text: string) => list(text).map((p) => p.ask);
    // a price or a phone number is no proof of whose words they are
    const ends = ['Pop in and say hello.', 'Call us on 01273 555123.', 'Want me to do another three around your £75 boiler service?', 'You can schedule these for free with Buffer.com.', 'All written in British English.'];
    for (const end of ends) {
      expect(asks(`**Post 1**\nNew van.\n\n**Post 2**\nMeet Sam.\n\n${end}`)).toEqual([undefined, 'ending']);
      expect(asks(`**Post 1**\nNew van.\n\nCome and see it.\n\n**Post 2**\nMeet Sam.\n\n${end}`)).toEqual([undefined, 'ending']);
      expect(asks(`Here are 2 posts for your business:\n\nNew van.\n\nMeet Sam.\n\n${end}`)).toEqual([undefined, undefined, 'post']);
    }
    expect(asks('**Post 1**\nNew van.\n\n**Post 2**\nMeet Sam.\n\n#plumber #hove')).toEqual([undefined, undefined]);
    expect(asks('1. New van.\n2. Meet Sam.\n\nCall us on 01273 555123.')).toEqual([undefined, undefined]);
    expect(asks('1. New van.\n2. Meet Sam.\n\nWant me to do another three around your £75 boiler service?')).toEqual([undefined, 'ending']);
    expect(asks('1. New van.\n2. Meet Sam.\n\nPop in and say hello.')).toEqual([undefined, undefined]);
    // the end of a post stays when a tip comes before it
    const tip = 'Dripping tap?\n\nTip: replace the washer before you comment.\n\nCall us on 01273 555123.\n\n#plumber #hove';
    expect(list(`**Post 1**\nNew van.\n\n**Post 2**\n${tip}`)[1]).toMatchObject({ text: tip });
    expect([lastOf(`A\n\n${tip}`), withoutLast('A\n\nB\nC\n\nD'), mayEndOver('A'), mayEndOver('A\n\nB')]).toEqual(['#plumber #hove', 'A\n\nB\nC', false, true]);
  });
  it('asks whether an opening or closing line among plain posts is a post', () => {
    const read = (text: string) => list(text).map((p) => [p.text, p.ask]);
    for (const opens of ['Of course, here you go:', 'Certainly! Below are three short posts you can use this week.', 'Here’s your January plan:', '3 Facebook posts for a Hove plumber:']) {
      expect(read(`${opens}\n\nNew van.\n\nMeet Sam.`)).toEqual([[opens, 'post'], ['New van.', undefined], ['Meet Sam.', 'post']]);
      expect(read(`${opens}\n\n1. New van.\n\n2. Meet Sam.`)).toEqual([[opens, 'post'], ['New van.', undefined], ['Meet Sam.', undefined]]);
    }
    expect(read('New from us:\n\nNew van.\n\nMeet Sam.')).toEqual([['New from us:', 'post'], ['New van.', undefined], ['Meet Sam.', undefined]]);
    // words no list is known to start with, and a page copied whole
    expect(read('No worries, Dave. I kept them short.\n\n1. New van.\n\n2. Meet Sam.')).toEqual([['No worries, Dave. I kept them short.', 'post'], ['New van.', undefined], ['Meet Sam.', undefined]]);
    expect(readPieces('You said:\nwrite me 2 posts\nChatGPT said:\nHere are 2 posts for your business:\n\n1. New van.\n\n2. Meet Sam.', 'numbers', false, TODAY)).toMatchObject({
      posts: [{ text: 'New van.' }, { text: 'Meet Sam.' }], said: ['You said:\nwrite me 2 posts\nChatGPT said:', 'Here are 2 posts for your business:'],
    });
    expect(read('New van.\n\nMeet Sam.\n\nWant me to do February as well?')[2]).toEqual(['Want me to do February as well?', 'post']);
    expect(read('Of course we’re open on Boxing Day!\n\nMeet Sam.')).toEqual([['Of course we’re open on Boxing Day!', undefined], ['Meet Sam.', undefined]]);
  });
  it('reads a day without its year or month, and never puts a day it can’t read on another', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.unread, p.aside || '', p.text]);
    expect(read('**Monday 04/01 – Coffee**\nTwo for one.\n\n**Wednesday 06/01 – Soup**\nTomato.')).toEqual([['2027-01-04', '', 'Coffee', 'Two for one.'], ['2027-01-06', '', 'Soup', 'Tomato.']]);
    expect(read('05/01: Scones are back.\n07/01: Soup today.')).toEqual([['2027-01-05', '', '05/01', 'Scones are back.'], ['2027-01-07', '', '07/01', 'Soup today.']]);
    expect(read('Monday 4th\nScones\n\nWednesday 6th\nSoup\n\nMonday 1st\nPie')).toEqual([['2027-01-04', '', '', 'Scones'], ['2027-01-06', '', '', 'Soup'], ['2027-02-01', '', '', 'Pie']]);
    // the 5th is a Tuesday, and there is no 32nd, 31 June or, in 2027, 29 February
    for (const day of ['Monday 5th', 'Monday 32/01', '31 June', '29 February']) expect(read(`4 January\nScones\n\n${day}\nSoup\n\n6 January\nPie`)[1]).toEqual(['', day, '', 'Soup']);
    // the day is clear, and the time is for the owner
    expect(read('**Monday Morning**\nTwo for one.\n\n**Monday Evening**\nQuiz.\n\n**Thursday Morning**\nCake.')).toEqual([
      ['2026-12-28', 'Monday Morning', '', 'Two for one.'], ['2026-12-28', 'Monday Evening', '', 'Quiz.'], ['2026-12-31', 'Thursday Morning', '', 'Cake.'],
    ]);
    expect(read('**Monday Motivation**\nA\n\n**Friday Feeling**\nB')).toEqual([['2026-12-28', '', 'Motivation', 'A'], ['2027-01-01', '', 'Feeling', 'B']]);
    expect(read('Monday 4 January\n5:30pm\nScones.\n\nWednesday 6 January\n5:30pm\nSoup.').map((p) => p[3])).toEqual(['Scones.', 'Soup.']);
    expect(list('Monday\n5:30pm\nScones.\n\nWednesday (9am)\nSoup.').map((p) => [p.date, p.time, p.text])).toEqual([['2026-12-28', '17:30', 'Scones.'], ['2026-12-30', '09:00', 'Soup.']]);
    // American, as only one of them can be
    expect(list('01/04: A\n01/25: B').map((p) => p.date)).toEqual(['2027-01-04', '2027-01-25']);
  });
  it('finds the day a post’s words hold anywhere, and none in a usual week, marks or an anniversary', () => {
    for (const [text, day] of [
      ['We’re back on the tools from Monday 4 January.', 'Monday 4 January'], ['Pop in Thursday for cake', 'Thursday'], ['Offer ends 31st January', '31st January'], ['Back Mon 4', 'Mon 4'],
      ['Open again on the 4th at 9', '4th'], ['4th New van', '4th'], ['Fair on 23/01', '23/01'], ['Fair on 23.01.27', '23.01.27'], ['Valentine’s Day\nRoses in', 'Valentine’s Day'], ['January\nNew van', 'January'], ['Soup is on - Fri', 'Fri'],
    ]) expect(mentionsDay(text)).toBe(day);
    for (const text of ['Every Friday and Saturday', 'No need to book Tuesday mornings', 'Mondays are for cake', 'Open Monday to Friday, 9 till 5', 'Mon-Fri 8 to 6', '24/7 call-out', '5/5 from Jo, 9/10 from Al', '1/2 price', 'Our 10th year in Hove', 'January sale now on', 'The sun is out and we sat down', 'You may 2 get one', '£4/5 each', 'Ring 01273 555123'])
      expect(mentionsDay(text)).toBe('');
    for (const [text, day] of [
      ['Back on the 14th for soup', '14th'], ['This Sat from 10', 'Sat'], ['Come along Fri from 7', 'Fri'], ['fri for pie', 'fri'], ['See you thurs!', 'thurs'], ['St Patrick’s Day pies', 'St Patrick’s Day'],
      ['Sale ends 31.01', '31.01'], ['Back Jan. 9', 'Jan. 9'], ['Closed tomorrow', 'tomorrow'],
    ]) expect(mentionsDay(text)).toBe(day);
    const start = Date.now();
    for (const text of ['-'.repeat(10000), ' '.repeat(10000), 'Fri '.repeat(2500), 'world '.repeat(1600)]) mentionsDay(text);
    expect(Date.now() - start).toBeLessThan(3000);
  });
  it('says the first of several days that isn’t the one a post goes out on', () => {
    expect(mentionsDay('Join us on Friday. The fair is on 14 January', '2027-01-01')).toBe('14 January');
    for (const text of ['Friday 1 January', 'Fri 1 Jan', '01/01', 'the 1st', 'Pie on Friday']) expect(mentionsDay(text, '2027-01-01')).toBe('');
  });
  it('goes by the week an assistant’s first line names', () => {
    const days = '\n\n### Monday\nPie\n\n### Tuesday\nSoup';
    for (const words of ['Here’s a week of posts for your café, for the week of 11 January:', 'Here are your posts, starting Monday 11 January:', 'Here are 2 posts for 11 to 15 January:'])
      expect(list(words + days).map((p) => p.date)).toEqual(['2027-01-11', '2027-01-12']);
    // the day of the opening isn't when its week starts
    expect(list(`Here are your posts for the 16 January open day:${days}`)[0].date).not.toBe('2027-01-18');
  });
  it('asks about an assistant’s first words, however they are laid out', () => {
    const three = 'Pie\n\nSoup\n\nCake';
    const asked = (text: string) => list(text)[0];
    for (const first of ['Here are three posts for The Corner Café.', 'Happy to help! These are friendly and local.', 'These are ready to copy and paste.']) expect(asked(`${first}\n\n${three}`)).toMatchObject({ ask: 'post', text: first });
    expect(asked('No worries, Dave.\n1. Pie\n2. Soup\n3. Cake')).toMatchObject({ ask: 'post', text: 'No worries, Dave.' });
    for (const first of ['Of course!\n\nHere are three posts for your café:', 'Of course!\nHere are three posts for your café:']) expect(asked(`${first}\n\n${three}`).text).toBe('Pie');
    for (const first of ['Great news, we’re open!', 'Thanks for all your support this year']) expect(asked(`${first}\n\n${three}`).ask).toBeUndefined();
  });
  it('puts the day under each post’s words on it, and lets none go where a day stands alone', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.unread, p.text]);
    // it may be the day of the quiz, so it's asked about
    expect(list('New van.\n4 January\nMeet Sam.\n6 January').map((p) => [p.date, p.ask, p.says, p.text])).toEqual([
      ['2027-01-04', 'when', '4 January', 'New van.\n4 January'], ['2027-01-06', 'when', '6 January', 'Meet Sam.\n6 January'],
    ]);
    expect(read('Tue 29\nNew van.\nWed 30\nMeet Sam.')).toEqual([['2026-12-29', '', 'New van.'], ['2026-12-30', '', 'Meet Sam.']]);
    expect(read('New van.\nMeet Sam.\n4 January').slice(0, 2)).toEqual([['', '4 January', 'New van.'], ['', '4 January', 'Meet Sam.']]);
    expect(read('4th\nNew van.\n\n6th\nMeet Sam.')).toEqual([['', '4th', '4th\nNew van.'], ['', '6th', '6th\nMeet Sam.']]);
    expect(list('**Monday (Best time: 12pm)**\nNew van.\n\n**Wednesday (Best time: 5pm)**\nMeet Sam.').map((p) => p.time)).toEqual(['12:00', '17:00']);
  });
  it('leaves alone what only looks like a date', () => {
    for (const texts of [['24/7: call us any time', '24/7 emergency plumber'], ['5/5 – Great service. Jo', '5/5 – Lovely job. Al'], ['1/2 price pizza: tonight', '3/4 of you said yes'], ['5/5\nGreat service', '10/10\nLovely job']]) {
      expect(list(texts.join('\n\n')).map((p) => [p.date, p.unread, p.text])).toEqual(texts.map((t) => ['', '', t]));
    }
    // among days, it may be one
    expect(list('4/5: Scones\n6/5: Soup').map((p) => [p.date, p.unread, p.meant || '', p.text])).toEqual([['', '4/5', '2027-05-04', '4/5: Scones'], ['2027-05-06', '', '', 'Soup']]);
  });
  it('asks whether the day and time a post starts with is when it goes', () => {
    expect(list('Monday 9am: Soup is on\nTuesday 5pm: Buns are out').map((p) => [p.date, p.time, p.ask, p.says, p.text])).toEqual([
      ['2026-12-28', '09:00', 'when', 'Monday 9am', 'Monday 9am: Soup is on'], ['2026-12-29', '17:00', 'when', 'Tuesday 5pm', 'Tuesday 5pm: Buns are out'],
    ]);
    expect(list('Monday 9am: open\nTuesday 10am: closed').map((p) => p.ask)).toEqual([undefined, undefined]);
    expect([withoutWhen('Monday 9am: Soup is on', 'Monday 9am'), withoutWhen('Monday (9am) - Soup', 'Monday (9am)')]).toEqual(['Soup is on', 'Soup']);
  });
  it('asks, or waits, where only some posts start with a day', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.time, p.ask || p.unread, p.text]);
    expect(read('Monday 9am - Soup is on\n\nWe love Hove\n\nNew mugs')).toEqual([['2026-12-28', '09:00', 'when', 'Monday 9am - Soup is on'], ['', '', '', 'We love Hove'], ['', '', '', 'New mugs']]);
    expect(read('We love Hove\n\nNext Monday\nSoup').map((p) => [p[2], p[3]])).toEqual([['', 'We love Hove'], ['Next Monday', 'Soup']]);
    expect(read('2027-01-04 09:00 Scones\n2027-01-06 17:00 Soup').map((p) => p[2])).toEqual(['when', 'when']);
    expect(read('1 January: closed\n2 January: Soup is back')).toEqual([['2027-01-01', '', '', '1 January: closed'], ['2027-01-02', '', '', 'Soup is back']]);
  });
  it('makes a post wait for any day or time it can’t read, and gives it back whole', () => {
    const between = (when: string) => {
      const read = list(`04/01/2027 9am\nBikes serviced.\n\n${when}\nHelmets half price.\n\n09/01/2027 5pm\nLocks are in.`);
      expect(read.map((p) => p.text), when).toEqual(['Bikes serviced.', 'Helmets half price.', 'Locks are in.']);
      return [read[1].date, read[1].time, read[1].unread];
    };
    for (const when of [
      '08/01/27, 9ish', 'Mon 11th Jan, first thing', 'Monday 4 January 9 o\'clock', 'Monday 4 January, 9am - 10am', 'Tuesday 5 January 9-10am', 'Monday 4 January midnight', 'Monday 4 January 2pm onwards',
      'Tomorrow 9am', 'Next Monday 9am', '30/02/2027', 'Dydd Llun 4 Ionawr 2027, 9am', 'Janurary 6 2027 9am', 'Mon 4th Jan (am)', '4 January, evening', 'Monday 4 January: time TBC', 'Friday, 8 January – 6:00–7:00 PM',
    ]) expect(between(when), when).toEqual(['', '', when]);
    for (const when of ['Tuesday 5 January @ 9am', '9am Tuesday 5 January', '*Tuesday 5 January, 9am*', '1️⃣ Tuesday 5 January, 9am', '05/01/2027 0900', 'Tuesday 5 January 09.00hrs', '☐ Tuesday 5 January at 9am', 'Tuedsay 5 January 9am']) {
      expect(between(when), when).toEqual(['2027-01-05', '09:00', '']);
    }
  });
  it('asks about a day under or after the words, and takes it out when it is when the post goes', () => {
    for (const [says, text] of [['Mon 4 Jan, 9am', 'New stock. (Mon 4 Jan, 9am)'], ['Mon 4 Jan, 9am', 'New stock.\nMon 4 Jan, 9am'], ['4/1 9am', '4/1 9am New stock.']]) {
      expect(list(`${text}\n\nWe love Hove`)[0]).toMatchObject({ text, says, ask: 'when', date: '2027-01-04', time: '09:00' });
      expect(withoutWhen(text, says)).toBe('New stock.');
    }
    // it may be when the quiz is, and then every word stays
    const quiz = 'Quiz night!\nFriday 8 January, 7pm\nThe Crown';
    expect(list(`${quiz}\n\nWe love Hove`)[0]).toMatchObject({ text: quiz, says: 'Friday 8 January, 7pm', ask: 'when', date: '2027-01-08', time: '19:00' });
    expect(withoutWhen(quiz, 'Friday 8 January, 7pm')).toBe(quiz);
    expect(['Friday night is curry night', 'Every Monday 9am\nCoffee'].map((t, i) => withoutWhen(t, ['Friday night', 'Every Monday 9am'][i]))).toEqual(['Friday night is curry night', 'Every Monday 9am\nCoffee']);
    // when it is open is the post's own
    for (const own of ['New year hours:\n31 December: 10am-2pm\n1 January: closed', 'We’re back on Monday 4 January at 9am.', 'Tomorrow we open at 9am']) {
      expect(list(`${own}\n\nWe love Hove`)[0]).toMatchObject({ text: own, date: '', unread: '' });
    }
  });
  it('reads dots, "Weds" and weeks of one-line posts, and never joins one to another', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.ask || p.unread, p.text]);
    expect(readCells('Date\tPost\n04.01.27\tA\n12.01.27\tB', false, TODAY).posts.map((p) => [p.date, p.time])).toEqual([['2027-01-04', ''], ['2027-01-12', '']]);
    expect(read('Mon 4 Jan: A\nWeds 6 Jan: B\n8 Jan - TBC')).toEqual([['2027-01-04', '', 'A'], ['2027-01-06', '', 'B'], ['', '8 Jan - TBC', '8 Jan - TBC']]);
    const weeks = [['2027-01-04', '', 'A'], ['2027-01-06', '', 'B'], ['2027-01-11', '', 'C'], ['2027-01-13', '', 'D']];
    for (const gap of ['\n', '\n\n']) expect(read(`W/C 4 January${gap}Monday: A\nWednesday: B\n\nW/C 11 January${gap}Monday: C\nWednesday: D`)).toEqual(weeks);
    expect(read('Monday: A\nThursday: B\n\nMonday: C\nThursday: D').map((p) => p[0])).toEqual(['2027-01-04', '2027-01-07', '2027-01-11', '2027-01-14'].map((d) => dayjs(d).subtract(7, 'day').format('YYYY-MM-DD')));
  });
  it('asks where the days are there but not how a list has them', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.time, p.ask || p.unread]);
    expect(read('Monday 4 January\n9am: Open for new patients\n5pm: Late slots\n\nTuesday 5 January\nPie')).toEqual([['2027-01-04', '', '9am'], ['2027-01-05', '', '']]);
    expect(read('4 Jan Open for new patients\n11 Jan Teeth whitening')).toEqual([['2027-01-04', '', 'when'], ['2027-01-11', '', 'when']]);
    expect(list('Hi Sam\n\nMonday: Pie\n\nTuesday: Soup').map((p) => [p.date, p.ask || p.unread, p.meant])).toEqual([['', 'post', undefined], ['2026-12-28', 'when', undefined], ['2026-12-29', 'when', undefined]]);
    expect(read('Hi Sam\n\nMonday: closed\n\nTuesday: 9 to 5').map((p) => p[2]).slice(1)).toEqual(['', '']);
    expect(read('1/2 Open again\n3/2 Winter sale').map((p) => p[0])).toEqual(['2027-02-01', '2027-02-03']);
    expect(read('4 January, 9am, Back open\n\n6 January, 5pm, Quiz night')).toEqual([['2027-01-04', '09:00', 'when'], ['2027-01-06', '17:00', 'when']]);
    expect(read('Hi Sam\n\nMon 4 Jan - One\nMon 11 Jan - Two\n\nKind regards\nPriya').map((p) => p[2])).toEqual(['post', 'post', 'post']);
  });
  it('takes one post’s day from the line over it', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.time, p.ask || p.unread, p.text]);
    expect(read('Monday 4 January 2027 at 9am\nWe’re back. Phones are open from 8.')).toEqual([['2027-01-04', '09:00', '', 'We’re back. Phones are open from 8.']]);
    expect(read('Date: 04/01/2027\nTime: 09:00\nPost: We’re back.')).toEqual([['2027-01-04', '09:00', '', 'We’re back.']]);
    expect(read('Friday 6pm\nCurry night is back.')).toEqual([['2027-01-01', '18:00', 'when', 'Friday 6pm\nCurry night is back.']]);
    expect(read('Post for Monday 4 January at 9am:\nWe’re back.')[0].slice(0, 3)).toEqual(['2027-01-04', '09:00', 'when']);
    expect(read('tomorrow 9am\nCurry night is back.')[0].slice(0, 3)).toEqual(['', '', 'tomorrow 9am']);
    expect(read('Mon 4 Jan - We’re back.').map((p) => p[2])).toEqual(['when']);
  });
  it('keeps two posts, and two days, apart', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.time, p.ask || p.unread, p.text]);
    expect(read('9am\nCoffee’s on\n\n5pm\nLast orders')).toEqual([['', '09:00', '', 'Coffee’s on'], ['', '17:00', '', 'Last orders']]);
    expect(read('Mon 4 Jan - Coffee’s on\nWed 6 Jan Pie night\nFri 8 Jan - Tea’s on').map((p) => [p[0], p[2]])).toEqual([['2027-01-04', 'Wed 6 Jan'], ['2027-01-08', '']]);
    // when the quiz is, under the words about it
    const quiz = 'Quiz night\nFriday 8 January, 7pm\nThe Crown';
    expect(read(`Monday 4 January\n${quiz}\n\nWednesday 6 January\nPie`).map((p) => [p[0], p[3]])).toEqual([['2027-01-04', quiz], ['2027-01-06', 'Pie']]);
    expect(read('Monday 4 January\nOur specials:\nMonday: pie\nTuesday: soup\n\nWednesday 6 January\nPie').map((p) => p[2])).toEqual(['', '']);
    expect(read('Monday 1 March! Spring offer')[0].slice(0, 3)).toEqual(['2027-03-01', '', 'when']);
    expect(read('Week 1 - New year sale\nWeek 2 - Meet the team').map((p) => p[0])).toEqual(['2026-12-28', '2027-01-04']);
    expect(read('Mon 4 Jan, 9am-ish\nNew year sale')).toEqual([['', '', 'Mon 4 Jan, 9am-ish', 'New year sale']]);
    expect([withoutWhen('Monday 1 March! Spring offer', 'Monday 1 March'), withoutWhen('Monday Madness: £8', 'Monday')]).toEqual(['Spring offer', 'Monday Madness: £8']);
  });
  it('asks about lines that are for whoever posts them', () => {
    const asks = (line: string) => list(`${line}\n\nPie is on\n\nSoup is on`)[0].ask;
    for (const line of ['[08:16, 28/12/2026] Jo: here you go', 'Hi Sam, can you put this up Monday please', 'Kind regards,\nJo Smith\nSmith Plumbing', 'TODO: ask Dad', 'Hi love, can you post these this week?', 'DRAFT - check with Sue first']) expect(asks(line), line).toBe('post');
    for (const line of ['Can you put a shelf up? We can!', 'Cheers to 2027!', 'Hello Hove, we’re back!']) expect(asks(line), line).toBeUndefined();
    expect(list('Option 1: Pie\nOption 2: Get your pie\n\nSoup')[0].ask).toBe('post');
  });
  it('never leaves a day in the words without asking', () => {
    const read = (text: string) => list(text).map((p) => [p.date, p.time, p.ask || p.unread]);
    expect(read('04/01/2027 0900\nPost A\n\n05/01/2027 1830hrs\nPost B')).toEqual([['2027-01-04', '09:00', ''], ['2027-01-05', '18:30', '']]);
    expect(read('Monday 4 January 9h30\nA\n\nTuesday 5 January 14h\nB')).toEqual([['2027-01-04', '09:30', ''], ['2027-01-05', '14:00', '']]);
    expect(read('January\n4th - A\n6th - B').map((p) => p[2])).toEqual(['post', '4th', '6th']);
    expect(read('Friday night is curry night\n\nEvery Monday 9am\nCoffee')).toEqual([['2027-01-01', '', 'when'], ['2027-01-04', '09:00', 'when']]);
    expect(read('Today we baked\n\nSun is out in Hove\n\nMondays are for cake\n\n1/2 price pizza').map((p) => p[2])).toEqual(['', '', '', '']);
  });
  it('asks about a message around the posts, or a note between them', () => {
    const asks = (text: string) => list(text).map((p) => p.ask);
    const [hello, sorry] = ['Hi Karen, here’s the posts for next week x', 'Sorry it’s late, been manic. Can you check the prices? Thanks hun x'];
    const days = 'Monday 4th Jan 9am\nLessons start again.\n\nThursday 7th Jan 5pm\nThree spaces left.';
    expect(asks(`${hello}\n\n${days}\n\n${sorry}`)).toEqual(['post', undefined, undefined, 'post']);
    expect(asks(`${days}\n\n${sorry}`)).toEqual([undefined, 'ending']);
    for (const note of ['January posts', 'From: Jo\nSubject: posts', 'Sent from my iPhone', 'NB don’t mention Leeds', '[28/12/2026, 08:16:10] Jo: not the first one']) expect(asks(`New mugs.\n\n${note}\n\nMeet Sam.`)[1], note).toBe('post');
  });
  it('keeps one post with its day on top whole, and finds the days in an assistant’s weeks', () => {
    expect(list('Monday 4 January 2027 at 9am\n\nWe’re back.\n\nRing us.')).toMatchObject([{ date: '2027-01-04', time: '09:00', text: 'We’re back.\n\nRing us.' }]);
    const weeks = '## Week 1: 4–10 January\n\n- **Mon 4 Jan, 9am** – Mugs\n- **Wed 6 Jan, 9am** – Sam\n\n## Week 2: 11–17 January\n\n- **Mon 11 Jan, 9am** – Cake';
    expect(list(weeks).map((p) => [p.date, p.text])).toEqual([['2027-01-04', 'Mugs'], ['2027-01-06', 'Sam'], ['2027-01-11', 'Cake']]);
    expect(list('Week 1\nMon: Soup\nThu: Pie\n\nWeek 2\nMon: Cake').map((p) => [p.date, p.text])).toEqual([['2026-12-28', 'Soup'], ['2026-12-31', 'Pie'], ['2027-01-04', 'Cake']]);
    expect(list('Date: 04/01/2027\nTime: 09:00\nPost: Boilers.\n\nDate: 06/01/2027\nTime: 17:00\nPost: Taps.').map((p) => [p.date, p.time, p.text])).toEqual([['2027-01-04', '09:00', 'Boilers.'], ['2027-01-06', '17:00', 'Taps.']]);
    expect(list('**1. The Clear-Out** (Monday 4 January, 9am)\nAll must go.\n\n**2. Frames** (Wednesday 6 January, 9am)\n📸 Photo of the shop\nCome in.\n**#️⃣ Hashtags:** #hove')).toMatchObject([
      { date: '2027-01-04', time: '09:00', aside: 'The Clear-Out', text: 'All must go.' }, { date: '2027-01-06', time: '09:00', aside: 'Photo of the shop. Frames', text: 'Come in.\n#hove' },
    ]);
  });
  it('sends one post a week where each has a week of its own', () => {
    const weeks = ['2026-12-28', '2027-01-04', '2027-01-11'];
    expect(list('Here are 3 weeks of posts for your café:\n\n**Week 1: New Year**\nA\n\n**Week 2: Coffee**\nB\n\n**Week 3: Cake**\nC').map((p) => p.date)).toEqual(weeks);
    expect(csv('Week,Post\n1,A\n2,B\n3,C')).toMatchObject({ posts: weeks.map((date) => ({ date })), unused: [] });
    expect(csv('Week,Post\n1,A\n1,B\n2,C').posts.map((p) => p.date)).toEqual(['', '', '']);
  });
  it('is quick with a very long paste', () => {
    const started = Date.now();
    for (const line of [' '.repeat(9000) + 'x', 'Image idea: y\n'.repeat(700), '**'.repeat(4000), 'some posts a week '.repeat(500)]) {
      const text = `Here are 100 posts for your café:\n\n${`**Monday**\n${line}\n\n`.repeat(100)}`;
      readPieces(text, splitsOf(text)[0], false, TODAY);
    }
    expect(Date.now() - started).toBeLessThan(4000);
  });
  it('leaves a day alone where it is the owner’s own words', () => {
    const texts = (text: string) => list(text).map((p) => p.text);
    expect(texts('Monday: closed for training.\n\nNew menu is here.\n\nTuesday: quiz night.')).toEqual(['Monday: closed for training.', 'New menu is here.', 'Tuesday: quiz night.']);
    expect(texts('Monday to Friday: 9 to 5\nSaturday: 10 to 4\nSunday: closed\n\nNew menu is here.')[0]).toBe('Monday to Friday: 9 to 5\nSaturday: 10 to 4\nSunday: closed');
    expect(texts('Monday blues? We’ve got coffee.\n\nSunday lunch is back.')).toEqual(['Monday blues? We’ve got coffee.', 'Sunday lunch is back.']);
    expect(texts('Photo: Jo Smith\nOur new shop\n\nCome and see us')[0]).toBe('Photo: Jo Smith\nOur new shop');
    expect(texts('Our posts are strong. Fences too.\n\nWould you like me to quote for yours?')).toHaveLength(2);
  });
  it('reads a table an assistant drew', () => {
    const table = '| Day | Platform | Caption | Image idea |\n|---|:--|---|---|\n| Monday | Facebook | **New** van | Van |\n| Tuesday | Instagram | Soup<br>today | Soup |';
    expect(isCells(`Here you go:\n\n${table}`)).toBe(true);
    expect(readCells(`Here you go:\n\n${table}`, false, TODAY)).toMatchObject({
      posts: [{ date: '2026-12-28', channels: 'Facebook', text: 'New van' }, { date: '2026-12-29', channels: 'Instagram', text: 'Soup\ntoday' }],
      unused: ['Image idea'],
    });
  });
  it('keeps a list inside “Post 2” in it, and a line of hashtags with its post', () => {
    const signs = '3 signs your boiler needs a service:\n\n1. It bangs\n2. It smells\n3. It is cold\n\nCall us today.';
    expect(list(`**Post 1**\nNew van.\n\n**Post 2**\n${signs}\n\n**Post 3**\nMeet Sam.`).map((p) => p.text)).toEqual(['New van.', signs, 'Meet Sam.']);
    expect(list('New van.\n\n#plumber #hove\n\nMeet Sam.\n\n#team').map((p) => p.text)).toEqual(['New van.\n\n#plumber #hove', 'Meet Sam.\n\n#team']);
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
    // a hidden one is named
    expect(answer.sheets).toEqual(['Old']);
  });
  it('reads a sheet for each month, and names the sheets it leaves alone', async () => {
    const lines = (...words: string[]) => `<worksheet><sheetData>${words.map((w) => `<row><c t="inlineStr"><is><t>${w}</t></is></c></row>`).join('')}</sheetData></worksheet>`;
    const file = blob('year.xlsx', zip({
      ...sheet,
      'xl/workbook.xml': sheet['xl/workbook.xml'].replace(' state="hidden"', ''),
      'xl/worksheets/sheet1.xml': lines('Post', 'January one'),
      'xl/worksheets/sheet2.xml': lines('post ', 'February one', 'February two'),
      'xl/worksheets/sheet3.xml': lines('Ideas', 'Not a post'),
    }));
    // one of them may be "Already posted", so the owner chooses
    expect(await read(file)).toEqual({ choose: ['Notes', 'Old'] });
    const answer = async (...chosen: string[]) => (await readFile(file, false, TODAY, chosen)) as ReadList;
    expect((await answer('Notes', 'Old')).posts.map((p) => p.text)).toEqual(['January one', 'February one', 'February two']);
    expect((await answer('Old')).posts.map((p) => p.text)).toEqual(['February one', 'February two']);
    expect((await answer('Old')).sheets).toEqual(['Posts']);
  });
  it('keeps the first post of every sheet that has no names above its posts', async () => {
    const row = (...cells: string[]) => `<row>${cells.map((c) => `<c t="inlineStr"><is><t>${c}</t></is></c>`).join('')}</row>`;
    const page = (...rows: string[]) => `<worksheet><sheetData>${rows.join('')}</sheetData></worksheet>`;
    const posts = async (one: string[], two: string[]) => {
      const file = blob('both.xlsx', zip({
        ...sheet,
        'xl/workbook.xml': sheet['xl/workbook.xml'].replace(' state="hidden"', ''),
        'xl/worksheets/sheet1.xml': page(...one),
        'xl/worksheets/sheet2.xml': page(...two),
      }));
      const { choose } = (await read(file)) as { choose: string[] };
      return ((await readFile(file, false, TODAY, choose.slice(0, 2))) as ReadList).posts.map((p) => p.text);
    };
    const open = 'We are open until six every day this week.';
    expect(await posts([row(open), row('New mugs are in.')], [row(open), row('Pie is back on Friday.')])).toEqual([open, 'New mugs are in.', open, 'Pie is back on Friday.']);
    // a title over both, and then the names
    expect(await posts([row('Our plan'), row('Day', 'Post'), row('Monday', 'Pie')], [row('Our plan'), row('Day', 'Post'), row('Tuesday', 'Soup')])).toEqual(['Pie', 'Soup']);
  });
  it('asks about each post under a crossed-out weekday, and starts every sheet without the day before it', async () => {
    const cell = (words: string, style = 0) => `<c t="inlineStr" s="${style}"><is><t>${words}</t></is></c>`;
    const page = (...rows: string[][]) => `<worksheet><sheetData>${rows.map((r) => `<row>${r.join('')}</row>`).join('')}</sheetData></worksheet>`;
    const names = ['Day', 'Time', 'Post'].map((n) => cell(n));
    const file = blob('both.xlsx', zip({
      ...sheet,
      'xl/workbook.xml': sheet['xl/workbook.xml'].replace(' state="hidden"', ''),
      'xl/styles.xml': '<styleSheet><fonts><font/><font><strike/></font></fonts><cellXfs><xf fontId="0"/><xf fontId="1"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet1.xml': page(names, [cell('Friday', 1), cell('09:00'), cell('Pie')], [cell(''), cell('17:00'), cell('Soup')]),
      'xl/worksheets/sheet2.xml': page(names, [cell(''), cell('18:00'), cell('Cake')]),
    }));
    const { choose } = (await read(file)) as { choose: string[] };
    const { posts } = (await readFile(file, false, TODAY, choose.slice(0, 2))) as ReadList;
    expect(posts.map((p) => [p.text, p.ask || '', p.date, p.unread])).toEqual([['Pie', 'when', '2027-01-01', ''], ['Soup', 'when', '2027-01-01', ''], ['Cake', '', '', '']]);
  });
  it('asks about a sheet of notes before the one with a column of posts, and reads each its own way', async () => {
    const row = (...cells: string[]) => `<row>${cells.map((c) => `<c t="inlineStr"><is><t>${c}</t></is></c>`).join('')}</row>`;
    const page = (...rows: string[]) => `<worksheet><sheetData>${rows.join('')}</sheetData></worksheet>`;
    const file = blob('plan.xlsx', zip({
      ...sheet,
      'xl/worksheets/sheet3.xml': page(row('Remember to ask Dave'), row('Buy more tape')),
      'xl/worksheets/sheet4.xml': page(row('Date', 'Post'), row('05/01/2027', 'New van')),
      'xl/workbook.xml': '<workbook><sheets><sheet name="Notes" r:id="rId9" xmlns:r="r"/><sheet name="Posts" r:id="rId8" xmlns:r="r"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId9" Target="worksheets/sheet3.xml"/><Relationship Id="rId8" Target="worksheets/sheet4.xml"/></Relationships>',
    }));
    const answer = await read(file);
    // the first may be posts too, without a name above them
    expect(answer).toEqual({ choose: ['Notes', 'Posts'] });
    const [posts, both] = (await Promise.all([['Posts'], ['Notes', 'Posts']].map((c) => readFile(file, false, TODAY, c)))) as ReadList[];
    expect(posts.posts.map((p) => p.text)).toEqual(['New van']);
    expect(both.posts.map((p) => p.text)).toEqual(['Remember to ask Dave', 'Buy more tape', 'New van']);
  });
  it('leaves out rows whose words are crossed out, and counts them', async () => {
    const cell = (words: string, style = 0) => `<c t="inlineStr" s="${style}"><is><t>${words}</t></is></c>`;
    const row = (...cells: string[]) => `<row>${cells.join('')}</row>`;
    const run = (words: string, look: string) => `<r>${look && `<rPr>${look}</rPr>`}<t>${words}</t></r>`;
    const answer = (await read(blob('done.xlsx', zip({
      ...sheet,
      'xl/styles.xml': '<styleSheet><fonts><font/><font><strike/></font><font><strike val="0"/></font></fonts><cellXfs><xf fontId="0"/><xf fontId="1"/><xf fontId="2"/></cellXfs></styleSheet>',
      'xl/sharedStrings.xml': `<sst><si>${run('Struck ', '<strike/>')}${run('by hand', '<strike/>')}</si><si>${run('Half', '<strike/>')}${run(' struck', '')}</si><si>${run('Old ', '')}${run('new words', '<b/>')}</si></sst>`,
      'xl/worksheets/sheet3.xml': `<worksheet><sheetData>${[
        row(cell('Post'), cell('Notes')),
        // the words count, not the longest cell
        row(cell('New van', 1), cell('a much longer note about this one')),
        row(cell('Meet Sam', 2), cell('a longer note that is crossed out', 1)),
        row('<c t="s"><v>0</v></c>'),
        row('<c t="s"><v>1</v></c>'),
        row('<c t="s" s="1"><v>2</v></c>'),
      ].join('')}</sheetData></worksheet>`,
    })))) as ReadList;
    expect(answer.posts.map((p) => p.text)).toEqual(['Meet Sam', 'struck', 'new words']);
    // the words that others took the place of, named for the owner
    expect(answer.posts.map((p) => p.aside)).toEqual([undefined, 'Half', 'Old']);
    expect(answer.crossed).toBe(2);
    // a day crossed out by itself, over a later time too, is for the owner to say
    const days = (await read(blob('days.xlsx', zip({
      ...sheet,
      'xl/styles.xml': '<styleSheet><fonts><font/><font><strike/></font></fonts><cellXfs><xf fontId="0"/><xf fontId="1"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet3.xml': `<worksheet><sheetData>${[
        row(cell('Date'), cell('Time'), cell('Post')),
        row(cell('05/01/2027', 1), cell('09:00'), cell('New van')),
        row(cell(''), cell('17:00'), cell('Meet Sam')),
        row(cell('06/01/2027'), cell('09:00', 1), cell('Pie week')),
      ].join('')}</sheetData></worksheet>`,
    })))) as ReadList;
    expect(days.posts.map((p) => [p.date, p.time, p.ask, p.says, p.aside])).toEqual([
      ['2027-01-05', '09:00', 'when', '05/01/2027', undefined],
      ['2027-01-05', '17:00', 'when', '05/01/2027', undefined],
      ['2027-01-06', '', undefined, undefined, '09:00'],
    ]);
    // in any column, and beside other words of the same post
    const more = (await read(blob('more.xlsx', zip({
      ...sheet,
      'xl/styles.xml': '<styleSheet><fonts><font/><font><strike/></font></fonts><cellXfs><xf fontId="0"/><xf fontId="1"/></cellXfs></styleSheet>',
      'xl/sharedStrings.xml': `<sst><si>${run('#old', '<strike/>')}${run(' #new', '')}</si><si>${run('Monday', '<strike/>')}${run(' We open ', '')}${run('Tuesday', '<strike/>')}${run(' at 9', '')}</si></sst>`,
      'xl/worksheets/sheet3.xml': `<worksheet><sheetData>${[
        row(cell('Text'), cell('Caption'), cell('Hashtags')),
        row(cell('Old words', 1), cell('New words'), '<c t="s"><v>0</v></c>'),
        row(cell(''), '<c t="s"><v>1</v></c>', cell('#gone', 1)),
      ].join('')}</sheetData></worksheet>`,
    })))) as ReadList;
    expect(more.posts.map((p) => [p.text, p.aside])).toEqual([['New words\n\n#new', 'Old words. #old'], ['We open at 9', 'Monday, Tuesday. #gone']]);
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
    const table = 'Here you go:\n\n| Day | Caption |\n|---|---|\n| Monday | Buns |';
    expect(await read(blob('p.txt', table))).toEqual({ text: table });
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
