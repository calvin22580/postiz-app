// OURS (2026-12-28): Make your own UK dates calendar (/guides/make-a-dates-calendar/).
// The days come from basics.mjs and awareness.mjs. What is added here is the
// kind of day each one is, where a date with no organiser comes from, the
// calendars people subscribe to and the small page other sites can embed.
//
// - A new date needs a kind in KINDS. The spec names any that has none.
// - Phones and websites hold on to the .ics addresses, the kinds in the embed's
//   address and each day's `id`, so none of those can change once it's live.
import { AWARENESS_CHECKED, awarenessDays, waiting } from '../awareness.mjs';
import { AWARENESS_PATH, BASICS_CHECKED, BASICS_PATH, CALENDAR_PATH, answers, calendarCsv, calendarIcs, calendarSources, faq, hero, months, printed, sourceList } from '../basics.mjs';

export const CHECKED = '28/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'make-a-dates-calendar/',
  name: 'Make your own UK dates calendar',
  short: 'Pick your nation and the days you care about, then download them, add them to your phone or show them on your website.',
};
export const files = { scripts: ['make-a-dates-calendar'], styles: ['make-a-dates-calendar'] };
export const EMBED_PATH = guide.path + 'embed';

export const NATIONS = [['england', 'England'], ['scotland', 'Scotland'], ['wales', 'Wales'], ['northern-ireland', 'Northern Ireland']];

// A day can be more than one kind. Bank holidays add themselves.
export const KINDS = [
  ['bank-holidays', 'Bank holidays', []],
  ['health-and-wellbeing', 'Health and wellbeing', [
    'Dry January', 'Cervical Cancer Prevention Week', 'Children’s Mental Health Week', 'World Cancer Day', 'Time to Talk Day', 'No Smoking Day',
    'International Day of Happiness', 'World Down Syndrome Day', 'Stress Awareness Month', 'World Autism Awareness Day', 'World Health Day',
    'World Day for Safety and Health at Work', 'National Walking Month', 'Deaf Awareness Week', 'Mental Health Awareness Week', 'Sun Awareness Week',
    'World Bicycle Day', 'Carers Week', 'Bike Week', 'World Blood Donor Day', 'International Day of Yoga', 'Eating Disorders Awareness Week', 'International Nurses Day',
    'World Suicide Prevention Day', 'Breast Cancer Awareness Month', 'World Mental Health Day', 'World Menopause Day', 'Movember',
    'World Diabetes Day', 'International Men’s Day', 'World AIDS Day',
  ]],
  ['equality-and-history', 'Equality and history', [
    'World Braille Day', 'Holocaust Memorial Day', 'LGBT+ History Month', 'International Women’s Day', 'Neurodiversity Celebration Week',
    'World Down Syndrome Day', 'World Autism Awareness Day', 'Deaf Awareness Week', 'Pride Month', 'Windrush Day', 'Armed Forces Day',
    'South Asian Heritage Month', 'Heritage Open Days', 'International Day of Sign Languages', 'Black History Month',
    'International Day of Older Persons', 'Remembrance Sunday', 'International Men’s Day', 'International Day of Persons with Disabilities',
    'Stephen Lawrence Day', 'Global Accessibility Awareness Day', 'Learning Disability Week', 'Trans Day of Remembrance',
  ]],
  ['environment', 'Environment and nature', [
    'Big Garden Birdwatch', 'Great British Spring Clean', 'Earth Hour', 'World Water Day', 'Earth Day', 'World Bee Day', 'World Bicycle Day',
    'World Environment Day', 'Bike Week', 'Plastic Free July', 'World Animal Day', 'Organic September', 'World Cleanup Day',
  ]],
  ['food-and-drink', 'Food and drink', [
    'Dry January', 'Veganuary', 'Pancake Day', 'Real Bread Week', 'British Pie Week', 'International Tea Day', 'Organic September',
    'International Coffee Day', 'National Curry Week', 'World Food Day', 'World Vegan Day',
  ]],
  ['children-and-learning', 'Children and learning', [
    'Children’s Mental Health Week', 'National Apprenticeship Week', 'Safer Internet Day', 'Scottish Apprenticeship Week', 'National Careers Week',
    'World Book Day', 'British Science Week', 'Neurodiversity Celebration Week', 'Learning at Work Week', 'International Youth Day',
    'A level results day', 'GCSE results day', 'World Teachers’ Day',
  ]],
  ['charity-and-community', 'Charity and community', [
    'Red Nose Day', 'The Big Lunch', 'Volunteers’ Week', 'Carers Week', 'World Blood Donor Day', 'Armed Forces Day', 'International Day of Friendship',
    'International Day of Charity', 'Heritage Open Days', 'World Cleanup Day', 'Foster Care Fortnight', 'International Nurses Day', 'Learning Disability Week', 'Inter Faith Week', 'World Kindness Day', 'GivingTuesday',
    'International Volunteer Day',
  ]],
  ['business-and-tax', 'Business and tax', [
    'Self Assessment deadline', 'National Apprenticeship Week', 'Scottish Apprenticeship Week', 'English Tourism Week', 'New tax year',
    'World Day for Safety and Health at Work', 'Learning at Work Week', 'Independent Bookshop Week', 'Micro-, Small and Medium-sized Enterprises Day',
    'Second Self Assessment payment', 'World Tourism Day', 'Register for Self Assessment', 'Black Friday', 'Cyber Monday', 'Small Business Saturday',
  ]],
  ['faith-and-culture', 'Faith and culture', [
    'Burns Night', 'Lunar New Year', 'Ramadan begins', 'St David’s Day', 'Eid al-Fitr', 'St Patrick’s Day', 'Holi', 'Good Friday',
    'Easter Sunday, and the clocks go forward', 'Vaisakhi', 'Passover begins (evening)', 'St George’s Day', 'Eid al-Adha', 'South Asian Heritage Month',
    'Rosh Hashanah begins (evening)', 'Diwali', 'St Andrew’s Day', 'Christmas Eve, and Hanukkah begins (evening)', 'Christmas Day',
    'Wesak', 'Yom Kippur', 'Guru Nanak’s birthday', 'Inter Faith Week',
  ]],
  ['seasonal-and-sport', 'Seasonal and sport', [
    'New Year’s Day', 'Burns Night', 'Men’s Six Nations', 'Pancake Day', 'Valentine’s Day', 'Mothering Sunday', 'Easter Sunday, and the clocks go forward',
    'Father’s Day', 'Women’s World Cup', 'Wimbledon', 'Tour de France in Britain', 'Tour de France Femmes in Britain', 'World Photography Day',
    'National Dog Day', 'Men’s Rugby World Cup', 'Halloween, and the clocks go back', 'Bonfire Night', 'Christmas Eve, and Hanukkah begins (evening)',
    'Christmas Day', 'New Year’s Eve',
  ]],
];

// Calendars others publish, which we opened to check the faith dates.
const FESTIVALS = ['School attendance and religious festivals guidance 2026 and 2027 (Welsh Government)', 'https://www.gov.wales/sites/default/files/publications/2026-08/school-attendance-and-religious-observance-guidance-2026-2027.pdf'];
const DIWALI = ['School term and holiday dates 2027 to 2028 (Newham Council)', 'https://www.newham.gov.uk/downloads/file/11253/school-term-and-holiday-dates-2027-to-2028-'];
const JEWISH = ['Calendar of Jewish festivals and fasts 2023 to 2028 (Board of Deputies of British Jews)', 'https://www.telford.gov.uk/media/xh4fc1g0/calendar_of_jewish_festivals_and_fasts_2023_2028.pdf'];
const source = (label) => calendarSources.find(([name]) => name.startsWith(label))[1];

// Where a day in basics.mjs comes from: a page, or the rule that sets it.
const SAME = 'Same date every year';
const FROM = {
  'Burns Night': SAME, 'Valentine’s Day': SAME, 'St David’s Day': SAME, 'New tax year': SAME, 'St George’s Day': SAME, 'Bonfire Night': SAME, 'Christmas Day': SAME, 'New Year’s Eve': SAME,
  'Pancake Day': '47 days before Easter Sunday',
  'Mothering Sunday': 'Three weeks before Easter Sunday',
  'Father’s Day': 'Third Sunday in June',
  'Remembrance Sunday': 'Second Sunday in November',
  'Black Friday': 'Day after the fourth Thursday in November',
  'Cyber Monday': 'Monday after Black Friday',
  ...Object.fromEntries(['Lunar New Year', 'Ramadan begins', 'Eid al-Fitr', 'Holi', 'Vaisakhi', 'Eid al-Adha'].map((name) => [name, FESTIVALS[1]])),
  Diwali: DIWALI[1],
  ...Object.fromEntries(['Passover begins (evening)', 'Rosh Hashanah begins (evening)', 'Christmas Eve, and Hanukkah begins (evening)'].map((name) => [name, JEWISH[1]])),
  ...Object.fromEntries(['Self Assessment deadline', 'Second Self Assessment payment', 'Register for Self Assessment'].map((name) => [name, source('Self Assessment')])),
  // Good Friday and Easter Monday are on it. The page about the clocks doesn't mention Easter.
  'Easter Sunday, and the clocks go forward': source('UK bank holidays'),
  'Halloween, and the clocks go back': source('When the clocks'),
  ...Object.fromEntries(['A level results day', 'GCSE results day'].map((name) => [name, source('Results days')])),
  'Men’s Six Nations': source('Six Nations'),
  'Women’s World Cup': source('Women’s World Cup'),
  Wimbledon: source('Wimbledon'),
  ...Object.fromEntries(['Tour de France in Britain', 'Tour de France Femmes in Britain'].map((name) => [name, source('Tour de France')])),
  'Men’s Rugby World Cup': source('Rugby World Cup'),
};
// The organiser hasn't fixed these yet, though there is a date to plan around.
const PROVISIONAL = ['Wimbledon'];
const QUIET = ['Remembrance Sunday'];

const isBankHoliday = ({ where = '' }) => where.startsWith('Bank holiday');
const slug = (text) => text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// The nations a day belongs to, from the words the two lists use for it.
export function nationsOf({ where }) {
  const all = NATIONS.map(([key]) => key);
  if (!where || where === 'Bank holiday') return all;
  const named = NATIONS.filter(([, name]) => where.includes(name)).map(([key]) => key);
  return where.includes(' except in ') ? all.filter((key) => !named.includes(key)) : named;
}

const kindsOf = (day) => KINDS.filter(([key, , names]) => names.includes(day.name) || (key === 'bank-holidays' && isBankHoliday(day))).map(([key]) => key);

// Two days with one name in a year are told apart by where they are.
const idOf = (day, list) => {
  const alone = list.filter(({ name, iso }) => name === day.name && iso.slice(0, 4) === day.iso.slice(0, 4)).length < 2;
  return `${day.iso.slice(0, 4)}-${slug(alone ? day.name : `${day.name} ${day.where}`)}`;
};

// Every day once a year. One that's in both lists keeps its organiser's page.
const inYear = ({ name, iso }) => `${iso.slice(0, 4)} ${name}`;
export const onceEach = (organisers, others) => [...organisers, ...others.filter((day) => !organisers.some((found) => inYear(found) === inYear(day)))];
const both = onceEach(awarenessDays, months.flatMap(({ dates }) => dates))
  .sort((a, b) => a.iso.localeCompare(b.iso) || (b.end ?? b.iso).localeCompare(a.end ?? a.iso));
export const days = both.map((day) => {
  const from = day.url ?? FROM[day.name] ?? (isBankHoliday(day) ? source('UK bank holidays') : undefined);
  return {
    ...day,
    id: idOf(day, both),
    name: PROVISIONAL.includes(day.name) ? `${day.name} (provisional)` : day.name,
    kinds: kindsOf(day),
    nations: nationsOf(day),
    quiet: day.quiet || QUIET.includes(day.name),
    from,
    url: from?.startsWith('https://') ? from : undefined,
    starts: day.from,
  };
});

const YEARS = [...new Set(days.map(({ iso }) => iso.slice(0, 4)))].join(' and ');
const STAMP = CHECKED.split('/').reverse().join('');
const host = (url) => new URL(url).hostname.replace(/^www\./, '');
const kindName = (key) => KINDS.find(([kind]) => kind === key)[1];

// A day as calendarIcs and calendarCsv read it, saying where its date comes from.
const forFile = (day) => ({ ...day, from: day.starts });
const forCalendar = (day) => ({
  ...forFile(day),
  idea: [
    day.day && 'Expected date. It depends on the sighting of the moon and can move by a day or two.',
    day.name.endsWith('(provisional)') && 'The organiser may still change these dates.',
    day.quiet && 'Not a day for sales posts.',
    day.starts && 'The organiser has only given the first day.',
    `${day.url ? 'Date from' : 'How it’s set:'} ${day.from}`,
  ].filter(Boolean).join(' '),
});
const icsOptions = { stamp: STAMP, prefix: 'uk-dates-' };
const SOURCE_COLUMN = ['Where the date comes from', ({ url, id }) => url ?? days.find((day) => day.id === id).from];
const csv = (list) => calendarCsv(list.map(forFile), 'Bank holiday or nation', SOURCE_COLUMN);

// The calendars to subscribe to: everything and the bank holidays for each
// nation, and one of each other kind. An app that reads the hint looks once a day.
const inNation = (key) => (day) => !key || day.nations.includes(key);
export const feeds = [
  ...[['', 'the whole UK'], ...NATIONS].map(([key, name]) => ({ file: `${key || 'uk'}-dates.ics`, name: `All dates for ${name}`, calendar: key ? `UK dates (${name})` : 'UK dates', list: days.filter(inNation(key)) })),
  ...[['', 'the whole UK'], ...NATIONS].map(([key, name]) => ({ file: `bank-holidays${key && `-${key}`}.ics`, name: `Bank holidays in ${name}`, calendar: `Bank holidays (${key ? name : 'UK'})`, list: days.filter((day) => day.kinds.includes('bank-holidays') && inNation(key)(day)) })),
  ...KINDS.slice(1).map(([key, name]) => ({ file: `${key}.ics`, name, calendar: `${name} (UK dates)`, list: days.filter(({ kinds }) => kinds.includes(key)) })),
];
const feedIcs = ({ calendar, list }) => calendarIcs(list.map(forCalendar), { ...icsOptions, name: calendar })
  .replace('X-WR-CALNAME', 'REFRESH-INTERVAL;VALUE=DURATION:P1D\r\nX-PUBLISHED-TTL:P1D\r\nX-WR-CALNAME');

// What the page's script joins into a visitor's own files: a top, one part for
// each day in the order of the list, and an end.
const event = (day) => calendarIcs([forCalendar(day)], icsOptions).match(/BEGIN:VEVENT[^]*END:VEVENT\r\n/)[0];
const [icsTop, icsEnd] = calendarIcs([], { ...icsOptions, name: `UK dates ${YEARS}` }).split(/(?=END:VCALENDAR)/);
const parts = {
  name: `uk-dates-${slug(YEARS)}`,
  ics: { top: icsTop, days: days.map(event), end: icsEnd },
  csv: { top: csv([]), days: days.map((day) => csv([day]).split('\r\n')[1] + '\r\n') },
};

const monthName = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long' }).format(new Date(iso));
// "Mon 10 to Sun 16 May", with both months when they differ.
const range = ({ iso, end }) => {
  const [first, last] = [printed({ iso }), printed({ iso: end })];
  return `${iso.slice(0, 7) === end.slice(0, 7) ? first.replace(/ \S+$/, '') : first} to ${last}`;
};
const when = (day) => day.allMonth ? `All of ${monthName(day.iso)}` : day.end ? range(day) : (day.starts ? 'From ' : '') + printed(day);
// The one-page year has the month above it: "Mon 10", "10 to 16", "5 to 13 Mar".
const short = ({ iso, end, day, allMonth, starts }) => allMonth ? 'All month'
  : end ? `${+iso.slice(8)} to ${+end.slice(8)}${end.slice(0, 7) === iso.slice(0, 7) ? '' : ` ${monthName(end).slice(0, 3)}`}`
  : day || starts ? `${day ? 'About' : 'From'} ${+iso.slice(8)}`
  : printed({ iso }).replace(/ \S+$/, '');

// What both scripts read to choose the days to show.
const data = ({ iso, end, kinds, nations }) => `data-on="${iso}" data-end="${end ?? iso}" data-kinds="${kinds.join(' ')}" data-nations="${nations.join(' ')}"`;
const tags = (esc, day) => [
  day.where && `<span class="where${isBankHoliday(day) ? ' holiday' : ''}">${esc(day.where)}</span>`,
  day.quiet && '<span class="where quiet">No sales posts</span>',
  day.day && '<span class="where">Expected, set by the moon</span>',
].filter(Boolean).map((tag) => ' ' + tag).join('');

const byMonth = days.reduce((found, day) => {
  const key = day.iso.slice(0, 7);
  return found.set(key, [...(found.get(key) ?? []), day]);
}, new Map());

const row = (esc, day) => `<li ${data(day)} data-short="${esc(short(day))}"><label><input type="checkbox" checked hidden><span class="day">${esc(when(day))}</span> <b>${esc(day.name)}</b></label><span class="more-on">${tags(esc, day)} ${day.url ? `<a href="${day.url}" aria-label="${esc(`Source for ${day.name}: ${host(day.url)}`)}">${esc(host(day.url))}</a>` : `<span>${esc(day.from)}</span>`}</span></li>`;

// Room for five dates. The script works out the same for another number.
const EMBED_HEIGHT = 90 + 5 * 88;
const ORIGIN = 'https://kanosena.com';
const address = (file) => ORIGIN + guide.path + file;

const embedCode = `<iframe src="${ORIGIN}${EMBED_PATH}" title="Upcoming UK dates" width="100%" height="${EMBED_HEIGHT}" style="border:0" loading="lazy"></iframe>
<p>Dates from <a href="${ORIGIN}${guide.path}" rel="nofollow">Kanosena</a></p>`;

export function page(esc) {
  const checked = days.filter(({ url }) => url).length;
  return {
    ...guide,
    title: `Make your own UK awareness days calendar ${YEARS} | Kanosena`,
    description: 'Pick your nation and the kinds of day you need, then download, print or subscribe to your calendar, or show the next dates on your website. Sources linked.',
    heroContent: hero(esc, {
      h1Html: 'Make your own <span class="hl">UK dates calendar</span>',
      lede: 'Pick your nation and the kinds of day you care about. Then download the dates, print them, add them to your phone or show the next few on your website.',
      ctas: `<a class="btn btn-butter" href="#pick">Pick your dates</a>
        <a class="btn btn-ghost" href="#subscribe">Subscribe instead</a>`,
      small: `Free for any organisation, with no sign-up. Checked on ${CHECKED}. We make Kanosena, a tool for scheduling posts.`,
    }),
    panel: answers(esc, [
      [`Dates in ${YEARS}`, String(days.length), 'Bank holidays, awareness days, festivals, sport and tax'],
      ['With a source to check', String(checked), 'The rest follow a simple rule, such as the second Sunday in November'],
      ['Calendars to subscribe to', String(feeds.length), 'One for each nation and each kind of day'],
    ]),
    body: `<section id="pick" class="band butter ph-no-capture">
    <div class="wrap split">
      <div><h2>What should be in it?</h2>
        <p>Start with everything, or untick what you don’t need. What you pick here stays in your browser: it isn’t sent to us or saved.</p>
        <noscript><p>Picking needs JavaScript. Without it you can still <a href="#subscribe">subscribe to a ready-made calendar</a>, read or print <a href="#dates">the full list</a> and download everything for <a href="${guide.path}uk-dates.ics" download>your calendar</a>.</p></noscript></div>
      <div class="checker picker">
        <div class="controls" id="choices" hidden>
          <p><label for="nation">Where you are</label><select id="nation" aria-describedby="nation-note"><option value="">All of the UK</option>${NATIONS.map(([key, name]) => `<option value="${key}">${name}</option>`).join('')}</select>
            <span class="hint" id="nation-note">Choosing one nation leaves out dates marked for the others, such as St Patrick’s Day if you pick England.</span></p>
          <fieldset><legend>Kinds of day</legend>
            <div class="kinds-list">${KINDS.map(([key, name]) => `<label><input type="checkbox" name="kind" value="${key}" checked> <span>${esc(name)} <small data-count="${key}"></small></span></label>`).join('')}</div>
            <p class="both"><button type="button" id="all">Tick all</button> <button type="button" id="none">Untick all</button></p>
          </fieldset>
          <div class="result">
            <p id="picked" role="status"></p>
            <p class="ctas"><button class="btn" type="button" data-make="ics">Download for a calendar</button> <button class="btn-line" type="button" data-make="csv">Download a spreadsheet</button> <button class="btn-line" type="button" data-make="list">Print a list</button> <button class="btn-line" type="button" data-make="year">Print the year on a page</button></p>
            <p class="hint">Look through <a href="#dates">your dates</a> first and untick any you don’t want. The spreadsheet has a post idea for a small business beside each one.</p>
          </div>
        </div>
      </div>
    </div>
    <script type="application/json" id="parts">${JSON.stringify(parts).replace(/</g, '\\u003c')}</script>
  </section>

  <section id="dates" class="ph-no-capture">
    <div class="wrap">
      <div class="section-head">
        <h2>Your <span class="hl">dates</span></h2>
        <p>Each one links to the page its date comes from, or says how it’s set. “No sales posts” marks days about loss or remembrance.</p>
      </div>
      <div class="paper-head" aria-hidden="true"><p id="paper-title">UK dates ${YEARS}</p><p id="paper-kinds"></p></div>
      <p class="past" id="past" hidden><label><input type="checkbox" id="show-past"> <span></span></label></p>
      <p class="empty" id="empty" hidden>Nothing to show yet. <a href="#pick">Tick at least one kind of day</a>.</p>
      <div class="list" id="list">
        ${[...byMonth].map(([key, list]) => `<div class="in-month"><h3>${monthName(list[0].iso)} <span>${key.slice(0, 4)}</span></h3>
          <ul>
            ${list.map((day) => row(esc, day)).join('\n            ')}
          </ul></div>`).join('\n        ')}
      </div>
      <div id="year-page" aria-hidden="true"></div>
      <p class="fine">Dates checked between ${BASICS_CHECKED} and ${CHECKED}. Festivals set by the moon can move by a day or two.</p>
    </div>
  </section>

  <section id="subscribe" class="band ph-no-capture">
    <div class="wrap">
      <div class="section-head">
        <h2>Subscribe, and <span class="hl">get our changes</span></h2>
        <p>A download is a copy that never changes. A subscription checks our file again, so you get any dates we add or correct. Its address stays the same.</p>
      </div>
      <div class="checker feed" id="feed" hidden>
        <p><label for="which">Which calendar</label><select id="which">${feeds.map(({ file, name, list }) => `<option value="${file}">${esc(name)} (${list.length})</option>`).join('')}</select></p>
        <p><label for="address">Its address</label><input id="address" type="text" readonly value="${address('uk-dates.ics')}"></p>
        <p class="ctas"><a class="btn" id="open" href="${address('uk-dates.ics').replace('https:', 'webcal:')}">Open in my calendar app</a> <button class="btn-line" type="button" id="copy-address">Copy the address</button></p>
        <p id="copied-address" role="status"></p>
      </div>
      <ul class="helps">
        <li><b>iPhone, iPad and Mac</b><span>Use the open button, or paste the address. On an iPhone or iPad, open Calendar, tap Calendars, then Add Calendar, then Add Subscription Calendar. On a Mac, choose File, then New Calendar Subscription.</span></li>
        <li><b>Google Calendar</b><span>Use a computer, because Google’s phone app can’t add one. Beside Other calendars, choose Add other calendars, then From URL. Paste the address and choose Add calendar.</span></li>
        <li><b>Outlook</b><span>In Outlook.com, open the calendar and choose Add calendar, then Subscribe from web. Paste the address and choose Import.</span></li>
      </ul>
      <details class="all-feeds"><summary>All ${feeds.length} addresses</summary>
        <ul>${feeds.map(({ file, name }) => `<li><b>${esc(name)}</b> <a href="${guide.path}${file}">${address(file).replace('https://', '')}</a></li>`).join('')}</ul></details>
      <p class="fine">Your calendar app decides how often it looks for changes. Microsoft says Outlook should check about every 3 hours, but it can take more than 24. On a Mac you can set it under Auto-refresh. Google’s help page doesn’t say how often it checks, so don’t rely on a same-day change. We add a date when its organiser announces it. Bank holidays come by nation. The other kinds cover the whole UK, with the nation in the name where a day belongs to one. Steps from: ${sourceList(esc, [
        ['Apple', 'https://support.apple.com/en-us/102301'],
        ['Apple, on refreshing', 'https://support.apple.com/guide/calendar/refresh-calendars-icl1024/mac'],
        ['Google', 'https://support.google.com/calendar/answer/37100'],
        ['Microsoft', 'https://support.microsoft.com/en-us/outlook/import-or-subscribe-to-a-calendar-in-outlook-com-or-outlook-on-the-web'],
      ])}.</p>
    </div>
  </section>

  <section id="embed" class="ph-no-capture">
    <div class="wrap split">
      <div><h2>Show the next few on your website</h2>
        <p>Paste this where you want the list to appear. It moves on by itself as days pass, and it has no adverts or tracking. We don’t set any cookies.</p>
        <p>Your visitors’ browsers load it from our website, so our hosting company, Cloudflare, receives their IP address.</p></div>
      <div class="embed">
        <div class="checker" id="embed-choices" hidden>
          <p><label for="show">How many dates</label><select id="show">${[3, 5, 8, 12].map((n) => `<option${n === 5 ? ' selected' : ''}>${n}</option>`).join('')}</select>
            <span class="hint">It uses the nation and kinds of day you ticked above. <a href="#pick">Change them</a>. Days you untick one by one still show here.</span></p>
        </div>
        <iframe id="preview" src="${EMBED_PATH}" title="What your visitors will see" height="${EMBED_HEIGHT}" loading="lazy"></iframe>
        <p><label for="snippet">Code for your page</label><textarea id="snippet" rows="6" readonly spellcheck="false">${esc(embedCode)}</textarea></p>
        <p id="embed-copy" hidden><button class="btn" type="button" id="copy-code">Copy the code</button></p>
        <p id="copied-code" role="status"></p>
        <p class="fine">The last line says where the dates come from. Keep it if you’d like to, or delete it: the list works without it. Its link is marked nofollow, so it isn’t there to lift us in search results. <a href="https://developers.google.com/search/docs/essentials/spam-policies">Google’s spam policies</a> warn about links in widgets.</p>
      </div>
    </div>
  </section>

  <section id="checked" class="band">
    <div class="wrap">
      <div class="section-head">
        <h2>How we <span class="hl">check each date</span></h2>
        <p>We don’t copy dates from other lists of awareness days, because some of them are wrong.</p>
      </div>
      <ul class="helps">
        <li><b>Awareness days</b><span>From the organiser’s own page, the United Nations list or another named source, opened on ${AWARENESS_CHECKED}. A day with no date for ${YEARS} yet isn’t in the calendar.</span></li>
        <li><b>Bank holidays, tax and results days</b><span>Bank holidays, clock changes and tax dates are from GOV.UK. Results days are from the exam board AQA. We checked the bank holidays again on ${CHECKED}.</span></li>
        <li><b>Faith and culture</b><span>Compared on ${CHECKED} with calendars from the Welsh Government, councils and universities, which don’t always agree. Each date links to the one we used. Ramadan and both Eids depend on the sighting of the moon, so they’re marked as expected. Passover, Rosh Hashanah and Hanukkah are shown on the evening they begin, and Yom Kippur on both its days. Some temples may keep Diwali on 28 October, so check locally.</span></li>
        <li><b>Found a mistake?</b><span>Email <a href="mailto:support@kanosena.com">support@kanosena.com</a> with the day and a link to the organiser’s page. Organisers can use the same address to tell us about a new date.</span></li>
      </ul>
      <p class="fine">Still waiting for ${waiting.length} organisers to announce a date we can use: ${sourceList(esc, waiting.map(([name, , , url]) => [name, url]))}. Also used: ${sourceList(esc, [FESTIVALS, DIWALI, JEWISH, ...calendarSources.filter(([, url]) => days.some((day) => day.url === url))])}.</p>
    </div>
  </section>

  <section id="next">
    <div class="wrap split">
      <h2>Share it, or go further</h2>
      <div class="say">
      <p>Councils, health services, universities, charities and advisers are welcome to link to this page, print from it or pass on the files. Our name doesn’t show on the dates you download, and we leave it off printouts. Your browser may add this page’s title and address to a printout: turn off headers and footers to remove them.</p>
      <p>Want a post idea for each day? See our <a href="${AWARENESS_PATH}">UK awareness days</a> and <a href="${CALENDAR_PATH}">UK social media calendar</a>. If you’d like to write posts ahead of time, Kanosena is our paid tool for scheduling them to Facebook Pages, Instagram and other connected accounts.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Will a subscription fill my own calendar?', 'No. It shows as a separate calendar that you can hide, recolour or remove. The days are marked as free, so they don’t make you look busy.'],
    ['Do I need to come back next year?', 'Not if you subscribe. We plan to add next year’s dates to the same address as organisers announce them. Check here if none have arrived by December.'],
    ['What if I only want two or three kinds of day?', 'For a download or the website list, tick just those. To subscribe, add one calendar for each kind. You can then give each its own colour.'],
    ['Why isn’t a day I know about here?', 'Either its organiser hasn’t given a date yet, or we haven’t come across it. Email us a link to the organiser’s page and we’ll look at it.'],
  ])}`,
  };
}

// The page other sites show in a frame. It has every day in it, so it still
// reads as a list without its script. No link leads into Kanosena, and _headers
// lets this one page be framed and keeps it out of search.
// It isn't an index.html, because the site's specs hold those to be full pages.
const embedPage = (esc) => `<!doctype html>
<!-- OURS: generated by ours/site/build-pages.mjs from ours/site/pages/tools/make-a-dates-calendar.mjs. Edit that, not this file. -->
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Upcoming UK dates</title>
<style>
:root{color-scheme:light}
body{margin:0;padding:4px;background:#fff;color:#121212;font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
h1{margin:0 0 6px;font-size:20px;line-height:1.3}
ul{margin:0;padding:0;list-style:none}
li{padding:11px 0;border-top:1px solid #D5D1E0}
time,small{display:block;font-size:14px;color:#5B5868}
a{color:inherit;font-weight:600;text-underline-offset:3px}
a:focus-visible{outline:3px solid #4F23D9;outline-offset:2px}
b{font-weight:600}
[hidden],.wait li{display:none}
</style>
<script src="${guide.path}embed.js"></script>
</head>
<body>
<h1>UK dates ${YEARS}</h1>
<ul>
${days.map((day) => `<li ${data(day)}><time datetime="${day.iso}">${esc(when(day))}</time>${day.url ? `<a href="${day.url}" target="_blank" rel="noopener">${esc(day.name)}</a>` : `<b>${esc(day.name)}</b>`}${day.where || day.day ? `<small>${esc([day.where, day.day && 'Expected, set by the moon'].filter(Boolean).join('. '))}</small>` : ''}</li>`).join('\n')}
</ul>
<p hidden>No more dates to show at the moment.</p>
</body>
</html>
`;

export const extras = (esc) => [
  [EMBED_PATH.slice(1) + '.html', embedPage(esc)],
  ...feeds.map((feed) => [guide.path.slice(1) + feed.file, feedIcs(feed)]),
];
