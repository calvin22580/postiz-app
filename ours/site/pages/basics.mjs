// OURS (2026-12-21): the free guides for any trade under /guides/: a 2027 UK
// dates calendar (with .ics and .csv downloads), how to schedule Facebook and
// Instagram posts, and when to post. build-pages.mjs turns this into static
// HTML. Edit the words here, then run the build.
//
// Rules for this file (FORK_RULES.md, product rules):
// - Every date and platform limit comes from a source linked on its page, or
//   is worked out from the calendar rule named there. Checked on 21/12/2026
//   (BASICS_CHECKED below). Moon-dependent and provisional dates say so.
// - Other companies' studies are named and linked. We have no timing data of
//   our own, so never imply that we do.
// - Kanosena claims match the homepage. The price and trial come from
//   `access` in build-pages.mjs.
// - British English, DD/MM/YYYY. Field text is plain (escaped by the build).

import { platforms } from './company.mjs';

export const BASICS_PATH = '/guides/';
export const BASICS_CHECKED = '21/12/2026';
export const SCHEDULE_CHECKED = '24/12/2026';
export const TIMES_CHECKED = '27/12/2026';
export const CALENDAR_PATH = BASICS_PATH + 'uk-social-media-calendar/';
export const SCHEDULE_PATH = BASICS_PATH + 'schedule-facebook-and-instagram-posts/';
export const TIMES_PATH = BASICS_PATH + 'best-time-to-post-uk/';
export const AWARENESS_PATH = BASICS_PATH + 'uk-awareness-days/';
export const CALENDAR_FILE = 'uk-social-media-dates-2027';
// Telegram joins the lists of accounts in the guides once new accounts can connect it.
export const TELEGRAM = platforms.some((p) => p.icon === 'telegram' && !p.limitedAccess) ? ' Telegram,' : '';

// Cards on the guides hub, in this order.
export const basics = [
  { path: CALENDAR_PATH, name: 'UK social media calendar 2027', short: 'Bank holidays, big days and key tax dates, with a post idea for each. Free to download.' },
  { path: SCHEDULE_PATH, name: 'How to schedule Facebook and Instagram posts', short: 'The free ways to do it, step by step, and the limits to know about.' },
  { path: TIMES_PATH, name: 'Best time to post in the UK', short: 'What three big studies say, where they disagree and how to find your own time.' },
];

// One row per date. `iso` is the day, `end` the last day of a longer event,
// `day` replaces the printed date when it isn't certain, and `where` names the
// nations when it isn't the whole UK.
export const months = [
  {
    name: 'January',
    intro: 'Dry January and Veganuary run all month. People are also back at work and booking things they put off in December.',
    dates: [
      { iso: '2027-01-01', name: 'New Year’s Day', where: 'Bank holiday', idea: 'Post your New Year hours a week before, and the day you’re back.' },
      { iso: '2027-01-04', name: '2nd January holiday (substitute day)', where: 'Bank holiday in Scotland', idea: 'Serving customers in Scotland? Say whether you’re open and when orders restart.' },
      { iso: '2027-01-25', name: 'Burns Night', idea: 'A supper menu, a whisky or a ribbon of tartan in the window. Take bookings from the second week of January.' },
      { iso: '2027-01-31', name: 'Self Assessment deadline', idea: 'Online returns and tax for 2025 to 2026 are due by 11:59pm. It falls on a Sunday, so remind clients on a weekday.' },
    ],
  },
  {
    name: 'February',
    intro: 'A short month with a lot in it. Pancake Day and Valentine’s Day fall in the same week this year.',
    dates: [
      { iso: '2027-02-05', end: '2027-03-13', name: 'Men’s Six Nations', idea: 'Showing the rugby? Post the kick-off time, whether to book and what’s on the menu before each round.' },
      { iso: '2027-02-06', name: 'Lunar New Year', idea: 'The Year of the Goat begins. Korean New Year is a day later, on Sunday 7 February. If your family or team celebrates, share what you do.' },
      { iso: '2027-02-08', day: 'Around Mon 8 February', name: 'Ramadan begins', idea: 'Expected date, set by the sighting of the moon. If you’re opening later or serving iftar, tell people your hours.' },
      { iso: '2027-02-09', name: 'Pancake Day', idea: 'Easy to join in with: a favourite topping poll or a photo of the team’s best flip.' },
      { iso: '2027-02-14', name: 'Valentine’s Day', idea: 'It’s a Sunday. Take table, treatment and flower orders from the last week of January, and post your last order date.' },
    ],
  },
  {
    name: 'March',
    intro: 'Easter is early this year, so Mothering Sunday and the Easter weekend both land in March.',
    dates: [
      { iso: '2027-03-01', name: 'St David’s Day', where: 'Wales', idea: 'Daffodils, Welsh cakes or a few words of Welsh from the team.' },
      { iso: '2027-03-04', name: 'World Book Day', idea: 'Parents need costumes at short notice. Others can share a book that helped them learn the trade.' },
      { iso: '2027-03-07', name: 'Mothering Sunday', idea: 'Start two or three weeks ahead. Post gift vouchers for people who’ve left it late.' },
      { iso: '2027-03-08', name: 'International Women’s Day', idea: 'Introduce a woman in your team or a supplier, in her own words and with her agreement.' },
      { iso: '2027-03-09', day: 'Around Tue 9 March', name: 'Eid al-Fitr', idea: 'Expected date, set by the sighting of the moon. Food, beauty and gift businesses are often busiest just before.' },
      { iso: '2027-03-17', name: 'St Patrick’s Day', where: 'Bank holiday in Northern Ireland', idea: 'Events and music for pubs. Businesses in Northern Ireland should post their hours.' },
      { iso: '2027-03-22', name: 'Holi', idea: 'A colourful day to share if you or your customers celebrate it.' },
      { iso: '2027-03-26', name: 'Good Friday', where: 'Bank holiday', idea: 'Post one clear list of hours for the whole weekend and pin it.' },
      { iso: '2027-03-28', name: 'Easter Sunday, and the clocks go forward', idea: 'Everyone loses an hour the same morning. Remind anyone with an early booking.' },
      { iso: '2027-03-29', name: 'Easter Monday', where: 'Bank holiday except in Scotland', idea: 'Say whether you’re open and when normal hours start again.' },
    ],
  },
  {
    name: 'April',
    intro: 'Longer evenings and the new tax year. A good month for gardens, decorating and getting outdoor work booked in.',
    dates: [
      { iso: '2027-04-06', name: 'New tax year', idea: 'Making Tax Digital for Income Tax now covers sole traders and landlords with qualifying income over £30,000 in the 2025 to 2026 tax year. Bookkeepers can explain who’s affected.' },
      { iso: '2027-04-14', name: 'Vaisakhi', idea: 'Local processions can change parking and opening hours. Wish customers well if you’re part of it.' },
      { iso: '2027-04-21', name: 'Passover begins (evening)', idea: 'Food businesses can post what they’re making and their last order date.' },
      { iso: '2027-04-23', name: 'St George’s Day', where: 'England', idea: 'It’s a Friday. A themed special or a local event is enough.' },
    ],
  },
  {
    name: 'May',
    intro: 'Two bank holiday weekends across the whole UK, at either end of the month.',
    dates: [
      { iso: '2027-05-03', name: 'Early May bank holiday', where: 'Bank holiday', idea: 'Share your hours by the Thursday before, while people are making plans.' },
      { iso: '2027-05-16', day: 'Around Sun 16 May', name: 'Eid al-Adha', idea: 'Expected date, set by the sighting of the moon. Post order deadlines and any change to your hours.' },
      { iso: '2027-05-31', name: 'Spring bank holiday', where: 'Bank holiday', idea: 'Half term in many areas. Post what families can do with you that week.' },
    ],
  },
  {
    name: 'June',
    intro: 'Pride Month, wedding season and the start of a busy summer of sport.',
    dates: [
      { iso: '2027-06-20', name: 'Father’s Day', idea: 'Gift ideas from early June, then a last order date.' },
      { iso: '2027-06-24', end: '2027-07-25', name: 'Women’s World Cup', idea: 'Played in Brazil, so check UK kick-off times before you promise to show a match.' },
      { iso: '2027-06-26', name: 'Armed Forces Day', idea: 'If someone on your team has served and is happy to share it, let them tell the story.' },
      { iso: '2027-06-28', end: '2027-07-11', name: 'Wimbledon', idea: 'Provisional dates. Strawberries, screens and shady tables all make a simple photo post.' },
    ],
  },
  {
    name: 'July',
    intro: 'The Tour de France starts in Britain this year. School holidays begin too, on dates that vary by council.',
    dates: [
      { iso: '2027-07-02', end: '2027-07-04', name: 'Tour de France in Britain', idea: 'Edinburgh to Carlisle, Keswick to Liverpool, then Welshpool to Cardiff. On the route? Post road closures, hours and where to watch.' },
      { iso: '2027-07-12', name: 'Battle of the Boyne', where: 'Bank holiday in Northern Ireland', idea: 'Tell customers your hours for the holiday and the days around it.' },
      { iso: '2027-07-30', end: '2027-08-01', name: 'Tour de France Femmes in Britain', idea: 'Leeds to Manchester, Manchester to Sheffield, then London. The same advice applies if you’re near the route.' },
      { iso: '2027-07-31', name: 'Second Self Assessment payment', idea: 'Due from people who make payments on account. A short reminder in mid July saves a surprise.' },
    ],
  },
  {
    name: 'August',
    intro: 'Holiday cover matters as much as offers. Tell people when you’re away and who to call. Scotland’s exam results come out on a separate day.',
    dates: [
      { iso: '2027-08-02', name: 'Summer bank holiday', where: 'Bank holiday in Scotland', idea: 'Four weeks before the rest of the UK. Say so if you serve customers on both sides of the border.' },
      { iso: '2027-08-12', name: 'A level results day', where: 'England, Wales and Northern Ireland', idea: 'Congratulate a team member, or offer a table for the family. Ask before naming anyone.' },
      { iso: '2027-08-19', name: 'GCSE results day', where: 'England, Wales and Northern Ireland', idea: 'Taking on an apprentice or a Saturday helper? Post the job today.' },
      { iso: '2027-08-30', name: 'Summer bank holiday', where: 'Bank holiday except in Scotland', idea: 'The last long weekend before Christmas. Post your hours and any spare tables or slots.' },
    ],
  },
  {
    name: 'September',
    intro: 'No bank holidays, so it’s a good month to plan. Post back to school help early, then open Christmas bookings and take the photos you’ll need for winter.',
    dates: [],
  },
  {
    name: 'October',
    intro: 'Black History Month in the UK. Boilers, gutters and winter tyres start to matter as the evenings draw in.',
    dates: [
      { iso: '2027-10-01', end: '2027-11-13', name: 'Men’s Rugby World Cup', idea: 'Played in Australia, so many matches will be in the UK morning. A breakfast opening could suit.' },
      { iso: '2027-10-01', name: 'Rosh Hashanah begins (evening)', idea: 'Jewish New Year. Post any change to your hours and wish customers well.' },
      { iso: '2027-10-05', name: 'Register for Self Assessment', idea: 'The deadline for people who need to send a return for the first time. Useful for anyone who started a business last tax year.' },
      { iso: '2027-10-29', name: 'Diwali', idea: 'Share sweets, lights or your own family’s traditions. Take orders at least two weeks before.' },
      { iso: '2027-10-31', name: 'Halloween, and the clocks go back', idea: 'Both on a Sunday. Post costume, pumpkin and party plans from the middle of the month.' },
    ],
  },
  {
    name: 'November',
    intro: 'The busiest month for offers. Decide early whether you want to join in, and only advertise a saving you can show.',
    dates: [
      { iso: '2027-11-05', name: 'Bonfire Night', idea: 'It’s a Friday. Share event times, hot food or tips for keeping pets calm.' },
      { iso: '2027-11-14', name: 'Remembrance Sunday', idea: 'Keep it simple and pause any sales posts for the morning.' },
      { iso: '2027-11-26', name: 'Black Friday', idea: 'You don’t need a discount. A reminder that you’re open, local and bookable works too.' },
      { iso: '2027-11-29', name: 'Cyber Monday', idea: 'One for online shops and gift vouchers. Say when the offer ends.' },
      { iso: '2027-11-30', name: 'St Andrew’s Day', where: 'Bank holiday in Scotland', idea: 'Check whether your team and suppliers are working, then post your hours.' },
    ],
  },
  {
    name: 'December',
    intro: 'Christmas Day and Boxing Day fall at the weekend, so the bank holidays move to Monday and Tuesday.',
    dates: [
      { iso: '2027-12-04', name: 'Small Business Saturday', idea: 'Your day. Thank customers, name a neighbouring business you rate and post what’s special in the shop.' },
      { iso: '2027-12-24', name: 'Christmas Eve, and Hanukkah begins (evening)', idea: 'Post last collection times early in the day, then your emergency number if you have one.' },
      { iso: '2027-12-25', name: 'Christmas Day', idea: 'Schedule a short thank you in advance and take the day off.' },
      { iso: '2027-12-27', name: 'Christmas Day bank holiday (substitute day)', where: 'Bank holiday', idea: 'Easy to forget this one. Include it in the hours you post the week before.' },
      { iso: '2027-12-28', name: 'Boxing Day bank holiday (substitute day)', where: 'Bank holiday', idea: 'Say when normal hours, deliveries and bookings start again.' },
      { iso: '2027-12-31', name: 'New Year’s Eve', idea: 'Party tickets and last tables, or a look back at your favourite job of the year.' },
    ],
  },
];

export const calendarSources = [
  ['UK bank holidays (GOV.UK)', 'https://www.gov.uk/bank-holidays'],
  ['When the clocks change (GOV.UK)', 'https://www.gov.uk/when-do-the-clocks-change'],
  ['Self Assessment deadlines (GOV.UK)', 'https://www.gov.uk/self-assessment-tax-returns/deadlines'],
  ['Making Tax Digital for Income Tax (GOV.UK)', 'https://www.gov.uk/guidance/check-when-to-sign-up-for-making-tax-digital-for-income-tax'],
  ['World Book Day', 'https://worldbookday.com/'],
  ['Small Business Saturday', 'https://smallbusinesssaturdayuk.com/'],
  ['Results days (AQA)', 'https://www.aqa.org.uk/exams-administration/results-days'],
  ['Six Nations fixtures (Irish Rugby)', 'https://www.irishrugby.ie/2026/03/09/guinness-mens-six-nations-fixtures-confirmed-for-2027'],
  ['Women’s World Cup dates (FIFA)', 'https://inside.fifa.com/news/fifa-womens-world-cup-brazil-2027-dates-confirmed'],
  ['Wimbledon 2027 (LTA)', 'https://www.lta.org.uk/fan-zone/wimbledon-championships/news/what-is-the-schedule-for-wimbledon-2027'],
  ['Tour de France stages in Britain (BikeRadar)', 'https://www.bikeradar.com/racing/2027-tour-de-france-great-britain-grand-depart'],
  ['Rugby World Cup schedule (World Rugby)', 'https://www.world.rugby/news/1020949/mens-rugby-world-cup-2027-schedule-revealed-with-first-tickets-available-from-18-february'],
];

const days = months.flatMap((m) => m.dates);
const at = (iso) => new Date(iso + 'T00:00:00Z');
const spell = (iso, options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(at(iso)).replace(',', '');
const dayMonth = { day: 'numeric', month: 'long' };
export const printed = (d) =>
  d.day ?? spell(d.iso, { weekday: 'short', ...dayMonth }) + (d.end ? ' to ' + spell(d.end, dayMonth) : '');
const nextDay = (iso) => {
  const d = at(iso);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
// A moon date is only expected, and `from` marks a week whose last day isn't published.
const sure = (d) => d.name + (d.day ? ' (expected)' : d.from ? ' (starts)' : '');
const label = (d) => d.where ? sure(d).replace(d.name, `${d.name} (${d.where})`) : sure(d);

// All-day events for Google Calendar, Outlook and Apple Calendar (RFC 5545:
// CRLF line ends, lines folded at 75 bytes, DTEND is the day after).
// `prefix` keeps a day that's in two files from replacing itself in a calendar,
// and a day's own `id` keeps it the same event if its date moves.
export function calendarIcs(list = days, { name = 'UK social media dates 2027', stamp = '20261221', prefix = '' } = {}) {
  const text = (s) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
  const compact = (iso) => iso.replace(/-/g, '');
  const fold = (line) => {
    const out = [''];
    for (const char of line) {
      if (Buffer.byteLength(out.at(-1) + char) > 75) out.push(' ');
      out[out.length - 1] += char;
    }
    return out.join('\r\n');
  };
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kanosena//UK social media calendar 2027//EN',
    `X-WR-CALNAME:${name}`,
    ...list.flatMap((d) => [
      'BEGIN:VEVENT',
      `UID:${prefix}${d.id ?? `${compact(d.iso)}-${d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}@kanosena.com`,
      `DTSTAMP:${stamp}T000000Z`,
      `DTSTART;VALUE=DATE:${compact(d.iso)}`,
      `DTEND;VALUE=DATE:${compact(nextDay(d.end ?? d.iso))}`,
      `SUMMARY:${text(label(d))}`,
      `DESCRIPTION:${text(d.idea)}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}

// The byte order mark keeps the apostrophes readable when Excel opens the file.
export function calendarCsv(list = days, where = 'Bank holiday or nation', [last, value] = ['Your post', () => '']) {
  const uk = (iso) => iso.split('-').reverse().join('/');
  const cell = (s) => `"${s.replace(/"/g, '""')}"`;
  return '\ufeff' + [
    ['Date', 'Ends', 'What', where, 'Post idea', last],
    ...list.map((d) => [uk(d.iso), d.end ? uk(d.end) : '', sure(d), d.where ?? '', d.idea, value(d)]),
  ].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export const sourceList = (esc, sources) => sources.map(([l, u]) => `<a href="${u}">${esc(l)}</a>`).join(', ');

export const hero = (esc, { h1Html, under = '', lede, ctas, small, long }) => `<h1${long ? ' class="long"' : ''}>${h1Html}</h1>${under}
      <p class="lede">${esc(lede)}</p>
      <div class="ctas">
        ${ctas}
      </div>
      <p class="small">${esc(small)}</p>`;

// A price and what it was before tax sit on their own lines.
const cell = (text) => text.replace(/^(£[\d,]+) (\(.+\))$/, '<b>$1</b> <small>$2</small>').replace(/^(.+) \| (.+)$/, '<b>$1</b> <span>$2</span>');

export const table = (esc, caption, head, rows, size = '') => `<div class="table-wrap${size}" tabindex="0" role="region" aria-label="${esc(caption)}">
        <table role="table">
          <caption>${esc(caption)}</caption>
          <thead role="rowgroup"><tr role="row">${head.map((h) => `<th role="columnheader" scope="col">${esc(h)}</th>`).join('')}</tr></thead>
          <tbody role="rowgroup">
            ${rows.map(([first, ...rest]) => `<tr role="row"><th role="rowheader" scope="row"${first.startsWith('Kanosena') ? ' data-ours' : ''}>${esc(first)}</th>${rest.map((c, i) => `<td role="cell" data-label="${esc(head[i + 1])}">${cell(esc(c))}</td>`).join('')}</tr>`).join('\n            ')}
          </tbody>
        </table>
      </div>`;

export const steps = (esc, items) => `<ol class="ideas numbered" role="list">
        ${items.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n        ')}
      </ol>`;

export const faq = (esc, items) => `<section id="questions">
    <div class="wrap split">
      <h2>Questions</h2>
      <div class="faq">
        ${items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n        ')}
      </div>
    </div>
  </section>`;

// The page's answer at a glance, beside its heading: a label, the answer and what it leaves out.
export const answers = (esc, items, note = '') => `<dl class="answers">
        ${items.map(([label, answer, rest, icon]) => `<div><dt>${icon ? `<img src="/platforms/large/${icon}.png" width="28" height="28" alt="">` : ''}${esc(label)}</dt><dd><b>${esc(answer)}</b>${rest ? `<span>${esc(rest)}</span>` : ''}</dd></div>`).join('\n        ')}${note && `
        <p>${esc(note)}</p>`}
      </dl>`;

// One post on its way to two accounts.
export const onePost = `<figure class="single planned">
        <figcaption>One post, two accounts<small>Drawing with a made-up café</small></figcaption>
        <ul>${['Facebook', 'Instagram'].map((name) => `<li><img src="/platforms/large/${name.toLowerCase()}.png" width="28" height="28" alt="">${name}</li>`).join('')}</ul>
        <img src="/photos/evening.webp" width="840" height="600" alt="Café windows lit up in the evening">
        <p>We are open until 9pm every Friday.</p>
        <p class="at"><span>Fri 5 February, 17:00</span><b>Schedule</b></p>
      </figure>`;

// One month as a grid, with the days in the list picked out. The list beside it says the same in words.
const grid = ({ name, dates }) => {
  const number = new Date(name + ' 1, 2027').getMonth();
  const first = (new Date(Date.UTC(2027, number, 1)).getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(2027, number + 1, 0)).getUTCDate();
  const kind = (day) => {
    const found = dates.filter(({ iso }) => iso === `2027-${String(number + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
    return found.some(({ where }) => where?.startsWith('Bank holiday')) ? ' class="holiday"' : found.length ? ' class="date"' : '';
  };
  return `<div class="month"><p>${name}<span>2027</span></p><ol>${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day) => `<li>${day}</li>`).join('')}${Array.from({ length }, (_, i) => `<li${kind(i + 1)}${i ? '' : ` style="grid-column:${first + 1}"`}>${i + 1}</li>`).join('')}</ol></div>`;
};

function calendarPage(esc, { hubPath }) {
  return {
    path: CALENDAR_PATH,
    name: 'UK social media calendar 2027',
    title: 'UK social media calendar 2027: free download | Kanosena',
    description: 'Every UK bank holiday in 2027, plus big days and key Self Assessment dates, with a post idea for each. Free calendar and spreadsheet, no sign-up.',
    heroContent: `${hero(esc, {
      h1Html: 'UK social media <span class="hl">calendar 2027</span>',
      lede: `${days.length} dates worth planning around, picked for small businesses. Each one comes with a post idea, and we say when a holiday only applies in part of the UK.`,
      ctas: `<a class="btn btn-butter" href="${CALENDAR_PATH}${CALENDAR_FILE}.ics" download>Add to your calendar</a>
        <a class="btn btn-ghost" href="${CALENDAR_PATH}${CALENDAR_FILE}.csv" download>Get the spreadsheet</a>`,
      small: 'Free, with no email address needed. An .ics file for your calendar, or a .csv file.',
    })}`,
    panel: `<div class="single" aria-hidden="true">${grid(months[2])}<p class="key"><span class="holiday">Bank holiday</span><span class="date">Worth a post</span></p></div>`,
    body: `<nav class="jump" aria-label="Months"><div class="wrap">
    ${months.map((m) => `<a href="#${m.name.toLowerCase()}">${m.name}</a>`).join('')}
  </div></nav>

  <section id="use">
    <div class="wrap">
      <div class="section-head">
        <h2>Pick a few, <span class="hl">skip the rest</span></h2>
        <p>Nobody needs a post for every date. Choose the ones your customers would expect to hear from you about. For Mental Health Awareness Week, Movember and the like, see our <a href="${AWARENESS_PATH}">UK awareness days</a>.</p>
      </div>
      ${steps(esc, [
        ['Mark your own dates first', 'Your busy weeks, holidays, price changes and events matter more than any awareness day. Put those in, then add from the list below.'],
        ['Work back from the decision', 'People book Mothering Sunday lunch weeks ahead and a bank holiday pint on the day. Post when they’re choosing.'],
        ['Always post your hours', 'Bank holidays differ across the UK. A clear note about opening hours is the most useful post you can plan.'],
      ])}
    </div>
  </section>

  <section id="dates">
    <div class="wrap">
      <div class="section-head">
        <h2>Month <span class="hl">by month</span></h2>
        <p>Bank holidays are marked. Where a date applies to part of the UK, we name it.</p>
      </div>
      <div class="glance" aria-hidden="true">
        ${months.map(grid).join('\n        ')}
      </div>
      <p class="key" aria-hidden="true"><span class="holiday">Bank holiday</span><span class="date">Worth a post</span></p>
      <div class="months">
      ${months.map((m) => `<div class="year" id="${m.name.toLowerCase()}">
          <h3>${m.name}</h3>
          <p>${esc(m.intro)}</p>${m.dates.length ? `
          <dl>
            ${m.dates.map((d) => `<div><dt>${d.day || d.end ? esc(printed(d)) : `<time datetime="${d.iso}">${esc(printed(d))}</time>`}</dt><dd><b>${esc(d.name)}</b>${d.where ? ` <span class="where${d.where.startsWith('Bank holiday') ? ' holiday' : ''}">${esc(d.where)}</span>` : ''}<br>${esc(d.idea)}</dd></div>`).join('\n            ')}
          </dl>` : ''}
      </div>`).join('\n      ')}
      </div>
      <p class="fine">Checked on ${BASICS_CHECKED}. Sources: ${sourceList(esc, calendarSources)}. Easter, Mothering Sunday, Father’s Day, Black Friday and religious festivals are worked out from their usual calendar rules. Festivals that depend on the moon can move by a day or two.</p>
      <p class="fine">Big sporting events protect their names and logos. Talk about the day, and don’t suggest you’re a sponsor.</p>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>Turn a date into a post</h2>
      <div class="say">
      <p>Pick your trade in our <a href="${hubPath}">guides by trade</a> for example posts and the advertising rules that apply to you. Then see <a href="${TIMES_PATH}">when to post</a> and <a href="${SCHEDULE_PATH}">how to schedule it</a>.</p>
      <p>Prefer to see a week laid out? <a href="/#try">Try the calendar demo</a> on our homepage. There’s no account to make and nothing gets posted.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['How do I add the dates to Google Calendar?', 'Download the .ics file. On a computer, open Google Calendar, go to Settings, then Import and export, and choose the file. Outlook and Apple Calendar can open it directly. Put the dates in a separate calendar so you can hide them.'],
    ['When are the bank holidays in 2027?', 'In England and Wales they are 1 January, 26 March, 29 March, 3 May, 31 May, 30 August, 27 December and 28 December. Scotland and Northern Ireland have different days, which are marked in the list.'],
    ['Can I use it as a content calendar?', 'Yes. The spreadsheet has an empty column for your post beside each date. Delete the rows you don’t need and add your own dates, such as offers, holidays and quiet weeks.'],
    ['Can I share this calendar?', 'Yes. Print it, share the file with your team or link to this page.'],
  ])}`,
  };
}

function schedulePage(esc, { accountsPath, access, compared, photos }) {
  return {
    path: SCHEDULE_PATH,
    name: 'How to schedule Facebook and Instagram posts',
    title: 'How to schedule Facebook and Instagram posts | Kanosena',
    description: 'Schedule posts for free with Meta Business Suite or the Instagram app. Clear steps, account types and limits for UK small businesses.',
    heroContent: `${hero(esc, {
      h1Html: 'How to <span class="hl">schedule</span> Facebook and Instagram posts',
      lede: 'Yes, you can schedule posts on both for free. Use Meta Business Suite for a Facebook Page and Instagram together, or the Instagram app for Instagram alone.',
      ctas: `<a class="btn btn-butter" href="#business-suite">Show me the steps</a>
        <a class="btn btn-ghost" href="#compare">Compare the options</a>`,
      small: `Steps and limits checked on ${SCHEDULE_CHECKED}. Meta moves its menus often.`,
    })}`,
    panel: onePost,
    body: `<section id="compare">
    <div class="wrap">
      <div class="section-head">
        <h2>Four ways <span class="hl">to do it</span></h2>
        <p>Start with the account you have. A personal Facebook profile is the one that trips people up.</p>
      </div>
      ${table(esc, 'Ways to schedule Facebook and Instagram posts', ['Option', 'Posts to', 'You need', 'How far ahead'], [
        ['Meta Business Suite', 'Facebook Pages and Instagram', 'A Facebook Page. For Instagram, a business or creator account connected to it', 'From 20 minutes to at least 29 days'],
        ['Facebook app', 'Facebook only', 'A Page, or a profile with professional mode turned on', 'The app shows the limit when you pick a date'],
        ['Instagram app', 'Instagram only', 'A public account', 'Up to 30 days, though some guides say 75. Up to 25 posts a day'],
        ['A scheduling tool', 'Facebook, Instagram and other platforms', 'A Facebook Page. For Instagram, a business or creator account', 'Depends on the tool'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [
        ['Schedule in Meta Business Suite (Meta)', 'https://www.facebook.com/business/help/942827662903020'],
        ['Scheduled posts and reels (Instagram)', 'https://help.instagram.com/439971288310029'],
        ['Scheduling with Meta One (Meta)', 'https://www.meta.com/en-gb/help/subscriptions/1978812524283985/'],
        ['Business Suite’s 75-day limit (OneUp)', 'https://www.oneupapp.io/blog/schedule-facebook-and-instagram-posts-more-than-29-days-into-future'],
        ['Schedule Facebook posts (Hootsuite)', 'https://blog.hootsuite.com/how-to-schedule-facebook-posts/'],
        ['Schedule Instagram posts (Hootsuite)', 'https://blog.hootsuite.com/how-to-schedule-instagram-posts/'],
      ])}. Guides disagree on Business Suite’s limit. Hootsuite says 29 days. OneUp says it used to be 29 and is now 75. Some of Meta’s paid Meta One plans can schedule further ahead. Your own account shows the exact limit when you pick a date.</p>
    </div>
  </section>

  <section id="business-suite">
    <div class="wrap">
      <div class="section-head">
        <h2>With Meta <span class="hl">Business Suite</span></h2>
        <p>Best on a computer, where you can see the whole preview. It’s free and covers your Page and Instagram in one go.</p>
      </div>
      ${steps(esc, [
        ['Open it from your Page', 'Go to business.facebook.com and sign in with the Facebook account that manages your Page. Check the right business is selected.'],
        ['Create the post', 'Choose Create post. Under Post to, tick your Page, your Instagram account or both. Add your pictures under Media and your words under Post details. Instagram takes up to 10 photos this way.'],
        ['Set the date and time', 'Under Scheduling options, turn on Set date and time, choose when it should go out, then select Schedule. Active times suggests when your followers were busiest over the past week. The post then appears in your Planner.'],
      ])}
      <p class="guide-link">To change or cancel it, open Content, find the Scheduled tab and use the three dots beside the post. If it isn’t there, see <a href="${BASICS_PATH}see-scheduled-posts/">how to find a scheduled post</a>.</p>
    </div>
  </section>

  <section id="instagram-app">
    <div class="wrap">
      <div class="section-head">
        <h2>In the <span class="hl">Instagram app</span></h2>
        <p>Handy when the photo is already on your phone. Your account has to be public.</p>
      </div>
      ${steps(esc, [
        ['Make the post', 'Tap the plus icon, choose Post or Reel, pick your picture or video and write the caption.'],
        ['Turn on scheduling', 'On the last screen, tap More options or Advanced settings, then turn on Schedule this post or Schedule this reel.'],
        ['Pick a time and confirm', 'Choose the date and time, tap Done, go back and tap Schedule. Find it later under Scheduled content in your profile menu.'],
      ])}
    </div>
  </section>

  <section id="facebook-app">
    <div class="wrap">
      <div class="section-head">
        <h2>In the <span class="hl">Facebook app</span></h2>
        <p>For a quick post to your Page from your phone. You can’t change it afterwards, only delete it and make it again.</p>
      </div>
      ${steps(esc, [
        ['Start a post on your Page', 'Switch to your Page, tap What’s on your mind, add your words and picture, then tap Next.'],
        ['Choose a time', 'Tap Scheduling options, then Schedule for later. Pick the date and time and save it.'],
        ['Schedule it', 'Tap Schedule. To see it again, open your Page and tap Manage posts.'],
      ])}
    </div>
  </section>

  <section id="check">
    <div class="wrap">
      <div class="section-head">
        <h2>Before you <span class="hl">schedule</span></h2>
        <p>A post you wrote two weeks ago can be wrong by the time it goes out.</p>
      </div>
      <ul class="helps">
        <li><b>Right account</b><span>Especially if you look after more than one Page or branch.</span></li>
        <li><b>Prices and dates still true</b><span>Say when an offer ends. Look again the day before.</span></li>
        <li><b>Someone around to reply</b><span>Don’t ask for bookings at a time when nobody can answer.</span></li>
        <li><b>A plan for bad news</b><span>Know how to cancel a cheerful post quickly if the day turns out differently.</span></li>
      </ul>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Do you need a scheduling tool?</h2>
      <div class="say">
      <p>Maybe not. If you only post to one Page and one Instagram account, Meta’s free tools may be all you need.${compared ? ` If they aren’t, we’ve <a href="${BASICS_PATH}free-social-media-schedulers/">compared six free schedulers</a>.` : ''}</p>
      <p>A separate calendar helps when you want to see the whole week in one place, use other platforms too, or plan with someone else. That’s what Kanosena is for.${photos ? ' It can also write the posts for you, from photos of your work.' : ''} ${esc(access)} Check <a href="${accountsPath}">which accounts you can connect</a> first. You can <a href="/#try">try the calendar demo</a> without signing up.</p>
      <p>Next, see the <a href="${TIMES_PATH}">best time to post in the UK</a> or fill your diary from the <a href="${CALENDAR_PATH}">UK social media calendar for 2027</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Can I schedule Instagram posts from Facebook?', 'Yes, with Meta Business Suite. Connect your Instagram business or creator account to your Facebook Page, choose Create post, tick Instagram under Post to, and pick a date and time.'],
    ['Can I schedule posts on a personal Facebook profile?', 'Not with Meta Business Suite, which works with Pages. The Facebook app can offer scheduling if you’ve turned on professional mode for your profile. For a business, use a Page.'],
    ['Can I schedule Instagram Stories?', 'Yes, in Meta Business Suite with a business or creator account connected to your Page. The free scheduler in the Instagram app covers posts and reels.'],
    ['Why can’t I see the schedule option on Instagram?', 'Check that your account is public and the app is up to date. Some posts can’t be scheduled in the app, such as posts shared with a collaborator or marked as a paid partnership.'],
  ])}`,
  };
}

// How many of the three studies pick each hour, worked out from their tables.
const clock = (time) => (parseInt(time) % 12) + (time.endsWith('pm') ? 12 : 0);
const hours = (cell) => cell.split(', ').flatMap((part) => {
  const [from, to = `${(clock(part) % 12) + 1}${clock(part) + 1 >= 12 ? 'pm' : 'am'}`] = part.split(' to ');
  return Array.from({ length: clock(to) - clock(from) }, (_, i) => clock(from) + i);
});
const spoken = (hour) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
// A square for each hour, darker where more studies agree.
const squares = (rows, from, length) => {
  const day = Array.from({ length }, (_, i) => i + from);
  return `<div aria-hidden="true">
        <span></span>${day.map((hour) => `<i>${hour % 3 ? '' : spoken(hour)}</i>`).join('')}
        ${rows.map(([weekday, ...studies]) => `<b>${weekday.slice(0, 3)}<span>${weekday.slice(3)}</span></b>${day.map((hour) => {
          const count = studies.filter((cell) => hours(cell).includes(hour)).length;
          return `<span class="n${count}" title="${weekday} ${spoken(hour)}: ${count} of 3">${count || ''}</span>`;
        }).join('')}`).join('\n          ')}
      </div>`;
};
// The hours most of the studies share on one day, in words, or the UK study's when it disagrees.
const agreed = ([, ...studies]) => {
  const votes = Array.from({ length: 24 }, (_, hour) => studies.filter((cell) => hours(cell).includes(hour)).length);
  const most = Math.max(...votes);
  if (most === 1) return `${studies[0]} | The UK study. No two agree`;
  const best = votes.flatMap((count, hour) => count === most ? [hour] : []);
  const spells = best.filter((hour) => !best.includes(hour - 1)).map((from) => {
    let to = from + 1;
    while (best.includes(to)) to += 1;
    return to - from > 1 ? `${spoken(from)} to ${spoken(to)}` : spoken(from);
  });
  const uk = best.some((hour) => hours(studies[0]).includes(hour));
  if (!uk) return `${studies[0]} | The UK study. The two worldwide ones share ${spells.join(' or ')}`;
  return `${spells.join(' or ')} | ${most === 3 ? 'All three studies agree' : 'Two of three, with the UK one'}`;
};
const chart = (esc, name, rows) => {
  return `<figure class="heat">
        <figcaption>How many of the three studies pick each hour for ${name}</figcaption>
        ${squares(rows, 5, 18)}
      </figure>
      <details class="numbers"><summary>See each study’s times</summary>
      ${table(esc, `Best times to post on ${name}, by study`, ['Day', 'Sprout Social (UK)', 'Buffer (worldwide)', 'Hootsuite (worldwide)'], rows, ' fit')}
      </details>`;
};

const INSTAGRAM = [
  ['Monday', '5pm to 11pm', '7pm, 6pm, 8pm', '3pm to 9pm'],
  ['Tuesday', '5pm to 11pm', '7pm, 3pm, 5pm', '5am to 8am, 3pm to 7pm'],
  ['Wednesday', '5pm to 10pm', '12pm, 6pm, 8am', '5pm'],
  ['Thursday', '5pm to 10pm', '9am, 8am, 7am', '4pm to 5pm'],
  ['Friday', '5pm to 6pm', '10pm, 9pm, 6am', '4pm'],
  ['Saturday', '3pm to 4pm, 5pm to 7pm', '9pm, 10pm, 8pm', '11am, 5pm'],
  ['Sunday', '6pm to 7pm', '9pm, 10pm, 8pm', '12pm to 3pm'],
];
const FACEBOOK = [
  ['Monday', '4pm to 8pm', '9pm, 10pm, 7pm', '5pm'],
  ['Tuesday', '3pm to 9pm', '8am, 7pm, 7am', '5am'],
  ['Wednesday', '4pm to 9pm', '8am, 9am, 6pm', '6am'],
  ['Thursday', '3pm to 9pm', '9am, 8am, 10am', '6am'],
  ['Friday', '4pm to 7pm', '8am, 7am, 6am', '6am'],
  ['Saturday', '5pm to 7pm', '10pm, 6am, 9pm', '6am'],
  ['Sunday', '5pm to 7pm', '10am, 9am, 8am', '8am'],
];

function timesPage(esc, { hubPath }) {
  return {
    path: TIMES_PATH,
    name: 'Best time to post in the UK',
    title: 'Best time to post on Instagram and Facebook in the UK',
    description: 'On Instagram, start with Monday to Wednesday, 5pm to 7pm. For Facebook, the big studies disagree. Compare them by day and find your own best time.',
    heroContent: `${hero(esc, {
      h1Html: 'Best time to post on <span class="hl">Instagram and Facebook</span> in the UK',
      lede: 'For Instagram, start with Monday to Wednesday between 5pm and 7pm. For Facebook, test 8am to 9am against 4pm to 7pm, because the big studies don’t agree. Then let your own customers settle it.',
      ctas: `<a class="btn btn-butter" href="#days">See the times by day</a>
        <a class="btn btn-ghost" href="#test">Find your own time</a>`,
      small: `Studies checked on ${TIMES_CHECKED}.`,
    })}`,
    panel: answers(esc, [
      ['Instagram', '5pm to 7pm', 'Monday to Wednesday', 'instagram'],
      ['Facebook', '8am to 9am, or 4pm to 7pm', 'The studies disagree, so test both', 'facebook'],
    ]) + `
      <figure class="heat">
        <figcaption>Instagram: how many of three studies pick each hour</figcaption>
        ${squares(INSTAGRAM.slice(0, 3), 14, 9)}
      </figure>`,
    body: `<section id="days">
    <div class="wrap">
      <div class="section-head">
        <h2>The best time <span class="hl">each day</span></h2>
        <p>The hours that most of three big studies share, in UK time. If those don’t include the one study that looks at the UK alone, we’ve given the UK times first.</p>
      </div>
      ${table(esc, 'Best time to post on Instagram and Facebook, by day of the week', ['Day', 'Instagram', 'Facebook'], INSTAGRAM.map((row, day) => [row[0], agreed(row), agreed(FACEBOOK[day])]), ' fit')}
    </div>
  </section>

  <section id="instagram">
    <div class="wrap">
      <div class="section-head">
        <h2>Instagram, <span class="hl">hour by hour</span></h2>
        <p>Early evening from Monday to Wednesday is where the studies overlap most. Later in the week they drift apart. Only Sprout Social’s figures are for the UK alone.</p>
      </div>
      ${chart(esc, 'Instagram', INSTAGRAM)}
    </div>
  </section>

  <section id="facebook">
    <div class="wrap">
      <div class="section-head">
        <h2>Facebook, <span class="hl">hour by hour</span></h2>
        <p>The UK study points to late afternoon and early evening. The two worldwide studies mostly favour mornings. That’s a good reason to test both.</p>
      </div>
      ${chart(esc, 'Facebook', FACEBOOK)}
      <p class="fine">Sources: ${sourceList(esc, [
        ['Sprout Social, UK times', 'https://sproutsocial.com/insights/best-times-to-post-on-social-media-uk/'],
        ['Buffer, Instagram', 'https://buffer.com/resources/when-is-the-best-time-to-post-on-instagram'],
        ['Buffer, Facebook', 'https://buffer.com/resources/best-time-to-post-on-facebook/'],
        ['Hootsuite, Instagram', 'https://blog.hootsuite.com/best-time-to-post-on-instagram'],
        ['Hootsuite, Facebook', 'https://blog.hootsuite.com/best-time-to-post-on-facebook/'],
      ])}. Buffer’s and Hootsuite’s figures are worldwide averages, adjusted so they apply in your local time. Sprout Social lists GMT and suggests BST in summer, so use the time on your clock. Each study has its own mix of businesses, so yours may differ.</p>
    </div>
  </section>

  <section id="reason" class="band butter">
    <div class="wrap">
      <div class="section-head">
        <h2>Start with <span class="hl">what you want</span></h2>
        <p>These studies measure engagement, such as likes, comments and shares. You probably want bookings and calls. These starting points are our suggestions, based on when people make each choice.</p>
      </div>
      <ul class="helps">
        <li><b>Today’s lunch or a free slot</b><span>Mid-morning, while people can still change their plans.</span></li>
        <li><b>A weekend table or appointment</b><span>Wednesday or Thursday, before the weekend fills up.</span></li>
        <li><b>A quote for work at home</b><span>Early evening, when people are home and can talk it over.</span></li>
        <li><b>Something for another business</b><span>During the working day, when the person who decides is at their desk.</span></li>
      </ul>
      <p class="guide-link">For more on your line of work, see our <a href="${hubPath}">guides by trade</a>.</p>
    </div>
  </section>

  <section id="test">
    <div class="wrap">
      <div class="section-head">
        <h2>Find your own <span class="hl">best time</span></h2>
        <p>Four weeks is enough to see whether timing makes a difference for you.</p>
      </div>
      ${steps(esc, [
        ['Look at your followers', 'On an Instagram business or creator account, open Insights, then your total followers, and look for the most active times. Newer accounts may not see this yet.'],
        ['Pick two times and stick to them', 'Try one morning slot and one in the late afternoon or early evening. Post similar things at each, such as a finished job, so you’re comparing the time and not the photo.'],
        ['Count what matters', 'After four weeks, compare reach, but also messages, calls and bookings. If there’s nothing in it, choose the time that suits your day.'],
      ])}
      <p class="guide-link">Whichever time wins, you don’t have to be holding your phone. See <a href="${SCHEDULE_PATH}">how to schedule Facebook and Instagram posts</a>.</p>
    </div>
  </section>

  ${faq(esc, [
    ['What is the best day to post on Instagram in the UK?', 'Studies differ. Sprout Social names Sunday as the best day for UK Instagram engagement and Saturday as the worst, while listing its best times from Monday to Thursday. Buffer’s strongest days are Wednesday and Thursday. Hootsuite’s is Monday.'],
    ['Does posting at the wrong time ruin a post?', 'Not on its own. A useful post with a clear picture matters more. Treat timing as a small improvement once you’re posting regularly.'],
    ['Do I need to change my times when the clocks change?', 'No. Keep to the time on your customers’ clocks. In 2027 they go forward on 28 March and back on 31 October.'],
  ])}`,
  };
}

export const basicsPages = (esc, paths) => [calendarPage(esc, paths), schedulePage(esc, paths), timesPage(esc, paths)];
