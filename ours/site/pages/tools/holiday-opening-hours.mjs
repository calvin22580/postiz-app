// OURS (2026-12-28): Holiday opening hours maker (/guides/holiday-opening-hours/).
// The bank holidays of 2027 come from the calendar in basics.mjs. The few days
// either side that the calendar doesn't hold are named here, from the same
// GOV.UK list. public/holiday-opening-hours.js makes the notice, the pictures and
// the words from the figures this page carries.
import { BASICS_PATH, CALENDAR_PATH, SCHEDULE_PATH, faq, hero, months, sourceList, table } from '../basics.mjs';
import { SAFE_PATH, SIZES_PATH } from '../howtos.mjs';

export const CHECKED = '28/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'holiday-opening-hours/',
  name: 'Holiday opening hours maker',
  short: 'Say when you’re open over a bank holiday, and get a notice for the door and pictures and words to post.',
};
export const files = { scripts: ['holiday-opening-hours'], styles: ['holiday-opening-hours'] };

const SOURCES = {
  holidays: ['UK bank holidays (GOV.UK)', 'https://www.gov.uk/bank-holidays'],
  scotland: ['Public and bank holidays (mygov.scot)', 'https://www.mygov.scot/scotland-bank-holidays'],
  shops: ['Trading hours for retailers (GOV.UK)', 'https://www.gov.uk/trading-hours-for-retailers-the-law'],
  scottishShops: ['Christmas Day and New Year’s Day Trading (Scotland) Act 2007', 'https://www.legislation.gov.uk/asp/2007/13'],
  northernShops: ['Easter Sunday and Christmas Day in Northern Ireland (nibusinessinfo.co.uk)', 'https://nibusinessinfo.co.uk/content/when-can-shops-open-easter-sunday-and-christmas-day-northern-ireland'],
  northernSundays: ['Sunday opening in Northern Ireland (nibusinessinfo.co.uk)', 'https://www.nibusinessinfo.co.uk/content/when-can-shops-open-sundays-northern-ireland'],
  google: ['How to set special hours (Google)', 'https://support.google.com/business/answer/6303076?hl=en-GB'],
  apple: ['Hours in Apple Business (Apple)', 'https://support.apple.com/en-ie/guide/business/abcbdc543423/web'],
};

export const NATIONS = [['ew', 'England and Wales'], ['sc', 'Scotland'], ['ni', 'Northern Ireland']];

const every = months.flatMap(({ dates }) => dates);
const holidaysOf = (nation) => every.filter(({ where = '' }) => where === 'Bank holiday'
  || where === `Bank holiday in ${nation}` || (where === 'Bank holiday except in Scotland' && nation !== 'Scotland'));
// The bank holidays that Christmas 2027 runs into, which the 2027 calendar stops short of.
const LAST_OF_NEW_YEAR = { ew: '2028-01-03', sc: '2028-01-04', ni: '2028-01-03' };
const AFTER = { ew: ['2028-01-03'], sc: ['2028-01-03', '2028-01-04'], ni: ['2028-01-03'] };
const BEFORE = ['2026-12-25', '2026-12-28'];

// What customers call the days around Christmas, whichever day the bank holiday falls on.
const DAYS = { '12-24': 'Christmas Eve', '12-25': 'Christmas Day', '12-26': 'Boxing Day', '12-31': 'New Year’s Eve', '01-01': 'New Year’s Day' };
const next = (iso) => new Date(Date.parse(iso) + 864e5).toISOString().slice(0, 10);
const span = (from, to) => (from > to ? [] : [from, ...span(next(from), to)]);

const PERIODS = [
  { id: 'christmas-2026', name: 'Christmas and New Year', from: () => '2026-12-24', to: (days) => days.find(({ iso }) => iso === '2027-01-04')?.iso ?? '2027-01-01' },
  { id: 'st-patricks-day', name: 'St Patrick’s Day', on: '2027-03-17' },
  { id: 'easter', name: 'Easter', from: () => '2027-03-26', to: () => '2027-03-29' },
  { id: 'early-may', name: 'Early May bank holiday', on: '2027-05-03' },
  { id: 'spring', name: 'Spring bank holiday', on: '2027-05-31' },
  { id: 'july', name: 'Battle of the Boyne', heading: '12 July', on: '2027-07-12' },
  { id: 'summer-scotland', name: 'Summer bank holiday', on: '2027-08-02' },
  { id: 'summer', name: 'Summer bank holiday', on: '2027-08-30' },
  { id: 'st-andrews-day', name: 'St Andrew’s Day', on: '2027-11-30' },
  { id: 'christmas-2027', name: 'Christmas and New Year', from: () => '2027-12-24', to: (days, id) => LAST_OF_NEW_YEAR[id] },
];

// Each holiday in a nation, with its days: [day, what it's called, whether to start it as closed].
const daysFor = ({ on, from, to }, [id, nation]) => {
  const bank = holidaysOf(nation);
  if (on && !bank.some(({ iso }) => iso === on)) return undefined;
  return (on ? [on] : span(from(), to(bank, id))).map((iso) => {
    const named = bank.find((day) => day.iso === iso)?.name ?? '';
    const holiday = Boolean(named) || BEFORE.includes(iso) || AFTER[id].includes(iso);
    const second = id === 'sc' && iso.endsWith('-01-02'); // a holiday of its own there, like Boxing Day
    const said = second ? '2nd January holiday' : DAYS[iso.slice(5)] ?? (iso === '2027-03-28' ? 'Easter Sunday' : iso === '2027-03-29' ? 'Easter Monday' : '');
    const known = said || (/Good Friday|^St /.test(named) ? named : holiday ? 'Bank holiday' : '');
    return [iso, known, holiday || second || ['12-25', '12-26', '01-01'].includes(iso.slice(5))];
  });
};
export const figures = () => ({
  periods: PERIODS.map((period) => ({
    id: period.id, name: period.name, heading: `${period.heading ?? period.name} opening hours`,
    days: Object.fromEntries(NATIONS.map((nation) => [nation[0], daysFor(period, nation)]).filter(([, days]) => days)),
  })),
});

const spell = (iso, weekday = 'long') => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday, day: 'numeric', month: 'long' }).format(new Date(iso)).replace(',', '');

// The bank holidays of 2027, a column for each nation.
const NAMES = [
  ['New Year’s Day', '2027-01-01'], ['2nd January (substitute day)', '2027-01-04'], ['St Patrick’s Day', '2027-03-17'],
  ['Good Friday', '2027-03-26'], ['Easter Monday', '2027-03-29'], ['Early May bank holiday', '2027-05-03'],
  ['Spring bank holiday', '2027-05-31'], ['Battle of the Boyne', '2027-07-12'], ['Summer bank holiday', '2027-08-02', '2027-08-30'],
  ['St Andrew’s Day', '2027-11-30'], ['Christmas Day (substitute day)', '2027-12-27'], ['Boxing Day (substitute day)', '2027-12-28'],
];
const holidayRows = NAMES.map(([name, ...isos]) => [name, ...NATIONS.map(([, nation]) => {
  const day = holidaysOf(nation).find(({ iso }) => isos.includes(iso));
  return day ? spell(day.iso, 'short') : 'Not a bank holiday';
})]);

// The example beside the heading, and the one to copy by hand: a made-up café at Easter.
const EXAMPLE = [
  ['Friday 26 March', 'Good Friday', 'Closed'],
  ['Saturday 27 March', '', '9am to 5pm'],
  ['Sunday 28 March', 'Easter Sunday', 'Closed'],
  ['Monday 29 March', 'Easter Monday', '10am to 3pm'],
];
const notice = (esc) => `<figure class="paper">
        <figcaption>An example for a made-up café</figcaption>
        <p class="who">Harbour Lane Café</p>
        <p class="what">Easter opening hours</p>
        <dl>${EXAMPLE.map(([day, name, hours]) => `<div><dt>${day}${name && `<small>${esc(name)}</small>`}</dt><dd>${hours}</dd></div>`).join('')}</dl>
        <p class="back">Normal hours from Tuesday 30 March</p>
      </figure>`;

const christmas = figures().periods.at(-1).days.ew;
const TEMPLATES = [
  ['christmas', 'Christmas opening hours template', 'For Christmas 2027 in England, Wales and Northern Ireland. Scotland has one more bank holiday, on Tuesday 4 January 2028.', [
    '[Business name]: Christmas and New Year opening hours',
    '',
    ...christmas.map(([iso, name, shut]) => `${spell(iso)}${name && ` (${name.replace('Bank', 'bank')})`}: [${shut ? 'closed' : 'opening time] to [closing time'}]`),
    '',
    'Normal hours from Tuesday 4 January.',
    'Urgent? Call [number].',
  ]],
  ['bank-holiday', 'Bank holiday opening hours template', 'For any single bank holiday. The wording works on a door, a website or a post.', [
    '[Business name]: [holiday] opening hours',
    '',
    'Saturday [date]: [opening time] to [closing time]',
    'Sunday [date]: [closed]',
    'Monday [date] (bank holiday): [closed]',
    '',
    'Normal hours from Tuesday [date].',
    'Urgent? Call [number].',
  ]],
];

const PLACES = [
  ['The door', 'Put the notice at eye level, where it can be read from outside when you’re shut. Take it down when you’re back.'],
  ['Your website', 'Change every page that shows your hours, not only the contact page. You can paste the website line from this page.'],
  ['Google Business Profile', `Open Edit profile, then Hours, then Special hours. Google suggests confirming your hours for official holidays even if they haven’t changed. Open past midnight? Add one set of hours up to midnight and another from midnight the next day. <a href="${SOURCES.google[1]}">Google’s steps for special hours</a>.`],
  ['Apple Maps', `Apple Business has holiday hours for a named holiday, and temporary hours for any other dates. <a href="${SOURCES.apple[1]}">Apple’s guide to hours</a>.`],
  ['Your Facebook Page', 'Change the hours in your Page’s details. Post the picture too, and pin it to the top until you’re back to normal.'],
  ['Voicemail', 'Record the script from this page, then ring your own number to check it. Set a reminder to change it back.'],
  ['Your booking system', 'Block the days you’re closed, so nobody can book them. Check any reminders that are due to go out.'],
  ['Email and messages', 'Set an automatic reply with your hours and who to contact if it can’t wait.'],
];

const choices = (name, items) => items.map(([value, label], i) => `<label><input type="radio" name="${name}" value="${value}"${i ? '' : ' checked'}> ${label}</label>`).join('');
const text = (id, label, max, example, hint = '') => `<p><label for="${id}">${label}</label><input id="${id}" type="text" maxlength="${max}" autocomplete="off"${example && ` placeholder="${example}"`}${hint && ` aria-describedby="${id}-hint"`}>${hint && `<small id="${id}-hint">${hint}</small>`}</p>`;

export function page(esc) {
  return {
    ...guide,
    title: 'Holiday opening hours template: free UK maker | Kanosena',
    description: 'Make a Christmas or bank holiday opening hours notice for your door, with pictures and words to post. Free, no sign-up, and right for your part of the UK.',
    heroContent: hero(esc, {
      h1Html: 'Holiday <span class="hl">opening hours</span> template',
      lede: 'Choose the holiday and say when you’re open. You’ll get a notice to print for the door, pictures for your posts, and words for your website and voicemail.',
      ctas: `<a class="btn btn-butter" href="#make">Make my notice</a>
        <a class="btn btn-ghost" href="#christmas">Copy a template</a>`,
      small: `Free for any business, with no email address needed. Dates checked on ${CHECKED}.`,
    }),
    panel: notice(esc),
    body: `<section id="make" class="band ph-no-capture">
    <div class="wrap">
      <div class="section-head">
        <h2>Make your notice</h2>
        <div>
          <p>The dates fill in for your part of the UK. Nothing you type is sent to us or saved, so download what you make before you close the page.</p>
          <noscript><p>The maker needs JavaScript. The <a href="#christmas">templates</a> and <a href="#dates">bank holiday dates</a> below work without it.</p></noscript>
        </div>
      </div>
      <div class="checker hours" id="maker" hidden>
        <div class="controls">
          ${text('business', 'Business name', 70, 'Harbour Lane Café')}
          <fieldset class="across"><legend>Where you are</legend>${choices('nation', NATIONS)}</fieldset>
          <p><label for="holiday">Holiday</label><select id="holiday"></select></p>
          <div class="pair" id="other" hidden>
            <p><label for="first">First day</label><input id="first" type="date" aria-describedby="other-problem"></p>
            <p><label for="last">Last day</label><input id="last" type="date" aria-describedby="other-problem"></p>
            <p class="wrong" id="other-problem" role="status"></p>
          </div>
          <p class="tip" id="council" hidden>Scottish councils set their own local public holidays as well. <a href="${SOURCES.scotland[1]}">Check your council’s dates</a>, then add a day here if you need it.</p>
          <fieldset><legend>Your usual week</legend>
            <div class="week">${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day, i) => `<label><input type="checkbox" name="usual" value="${(i + 1) % 7}" aria-label="Open on ${day}s"${i < 6 ? ' checked' : ''}> ${day.slice(0, 3)}</label>`).join('')}</div>
            <div class="pair">
              <p><label for="opens">Usually open at</label><input id="opens" type="time" value="09:00"></p>
              <p><label for="closes">Usually close at</label><input id="closes" type="time" value="17:00"></p>
            </div>
          </fieldset>
          <div>
            <h3 id="days-title">Your holiday hours</h3>
            <p id="guess"></p>
            <div id="days" role="group" aria-labelledby="days-title"></div>
            <p class="more-days"><button class="btn-line" type="button" id="before">Add the day before</button> <button class="btn-line" type="button" id="after">Add the day after</button> <button class="btn-line" type="button" id="restore" hidden>Put back the days I removed</button></p>
            <p class="tip" id="large" hidden></p>
          </div>
          <fieldset class="across"><legend>Show times as</legend>${choices('clock', [['12', '9am to 5:30pm'], ['24', '09:00 to 17:30']])}</fieldset>
          ${text('heading', 'Heading', 60, '')}
          ${text('message', 'A short message, if you want one', 100, 'Thank you for your custom this year.')}
          ${text('contact', 'Who to contact if it can’t wait', 100, 'Burst pipe? Call 01632 960123.', 'Leave it empty if there’s nobody to call.')}
          <p class="single-tick"><label><input id="normal" type="checkbox" checked> Say when normal hours start again</label></p>
        </div>
        <div class="made">
          <fieldset class="across"><legend>Show me</legend>${choices('kind', [['notice', 'Door notice'], ['post', 'Post'], ['story', 'Story']])}</fieldset>
          <canvas id="picture" role="img" aria-label="Your notice"></canvas>
          <fieldset class="across"><legend>Style</legend>${choices('style', [['plain', 'Plain'], ['bold', 'Bold'], ['friendly', 'Friendly']])}</fieldset>
          <fieldset class="across colours"><legend>Colour of the post and story</legend>${choices('colour', [['navy', 'Navy'], ['green', 'Green'], ['plum', 'Plum'], ['white', 'White']])}</fieldset>
          <p id="result" role="status"></p>
          <p class="ctas"><button class="btn" type="button" id="print">Print the door notice</button> <button class="btn-line" type="button" id="download">Download the door notice</button></p>
        </div>
      </div>
    </div>
    <script type="application/json" id="figures">${JSON.stringify(figures()).replace(/</g, '\\u003c')}</script>
  </section>

  <section id="words" class="ph-no-capture" hidden>
    <div class="wrap">
      <div class="section-head">
        <h2>Words <span class="hl">to copy</span></h2>
        <p>They say the same as your notice. Read them once before you use them.</p>
      </div>
      <div class="words" id="copies">
        ${[['post', 'For a post', 9], ['website', 'For your website', 5], ['voicemail', 'For your voicemail', 9], ['alt', 'Picture description', 5]].map(([id, label, rows]) => `<div><p><label for="${id}-words">${label}</label><textarea id="${id}-words" rows="${rows}" readonly></textarea></p><p class="copy-row"><button class="btn-line btn-sm" type="button" data-words="${id}-words" aria-label="Copy the words ${label.toLowerCase().replace(/^picture/, 'for the picture')}">Copy</button><span role="status"></span></p></div>`).join('\n        ')}
      </div>
      <p class="fine">Paste the picture description where the app asks for alt text. It lets people who use a screen reader get your hours from the picture. The pictures are 1080 × 1350 for a post and 1080 × 1920 for a story, from our guide to <a href="${SIZES_PATH}">picture sizes</a>. The story keeps its words inside the <a href="${SAFE_PATH}">safe zone</a>.</p>
    </div>
  </section>

  <section id="places" class="ph-no-capture">
    <div class="wrap">
      <div class="section-head">
        <h2>Where to <span class="hl">change your hours</span></h2>
        <p>People check in different places, so change them all on the same day. Tick them off as you go.</p>
      </div>
      <ul class="places">
        ${PLACES.map(([name, what], i) => `<li><input type="checkbox" id="place-${i}" aria-describedby="how-${i}"><div><label for="place-${i}">${name}</label><p id="how-${i}">${what}</p></div></li>`).join('\n        ')}
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.google, SOURCES.apple])}. Checked on ${CHECKED}. Facebook’s help pages wouldn’t open for us, so we haven’t linked to steps for your Page.</p>
    </div>
  </section>

  ${TEMPLATES.map(([id, name, what, lines]) => `<section id="${id}">
    <div class="wrap split">
      <div><h2>${name}</h2>
        <p>${what}</p></div>
      <p class="example-post words-only">${lines.map(esc).join('<br>')}</p>
    </div>
  </section>`).join('\n\n  ')}

  <section id="dates">
    <div class="wrap">
      <div class="section-head">
        <h2>Bank holidays <span class="hl">in 2027</span></h2>
        <p>They differ across the UK. When one falls at a weekend, a weekday takes its place, called a substitute day.</p>
      </div>
      ${table(esc, 'Bank holidays in 2027 by nation', ['Holiday', ...NATIONS.map(([, nation]) => nation)], holidayRows, ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.holidays, SOURCES.scotland])}. Checked on ${CHECKED}. For post ideas and other dates, see our <a href="${CALENDAR_PATH}">UK social media calendar</a>.</p>
    </div>
  </section>

  <section id="rules">
    <div class="wrap">
      <div class="section-head">
        <h2>Two things <span class="hl">to check</span></h2>
        <p>Read these before you settle your hours.</p>
      </div>
      <ul class="helps">
        <li><b>Shops over 280 square metres</b><span>In England, Wales and Northern Ireland they must close on Easter Sunday and Christmas Day. In Scotland they must close on Christmas Day. On other Sundays, large shops in England and Wales can open for only 6 hours in a row between 10am and 6pm, and must show those hours inside and outside the shop. In Northern Ireland they can open only between 1pm and 6pm. Some kinds of shop are exempt, so read the page for your nation.</span></li>
        <li><b>Local holidays in Scotland</b><span>Bank holidays are the same across Scotland, but each council can add local public holidays. Neighbouring towns may close on different days, so say your hours either way.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.shops, SOURCES.northernShops, SOURCES.northernSundays, SOURCES.scottishShops, SOURCES.scotland])}. Checked on ${CHECKED}. This is general information about the rules, so ask your council if you’re unsure. GOV.UK says there are no trading hours restrictions in Scotland, but the 2007 Act covers large shops on Christmas Day.</p>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>Then tell people early</h2>
      <div class="say">
        <p>Post your hours about a week before, and again the day before you close. You can <a href="${SCHEDULE_PATH}">schedule both on Facebook and Instagram</a> for free with Meta’s own tools.</p>
        <p>We make Kanosena, a paid calendar that can schedule a post to Facebook Pages, Instagram and other connected accounts. It can’t change your hours on Google.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Is it free, and can I share it?', 'Yes. Any business can use it, and what you make carries no mark from us. Councils, charities and business advisers are welcome to link to this page or share what they make with it.'],
    ['How do I show two sets of hours in one day?', 'Choose Add a break on that day. The notice then shows both, such as 9am to 1pm and 2pm to 5pm.'],
    ['What if we close after midnight?', 'Type the real closing time, such as 1am. If it’s earlier than your opening time, we take it as the next morning.'],
    ['Do I have to give staff the bank holiday off?', 'GOV.UK says workers have no automatic right to public holidays off, including Christmas Day and Easter Sunday, unless it’s in their contract. Check what your contracts say before you set your hours.'],
    ['Can I make the notice in Welsh?', 'Not fully. You can type your own heading and message in Welsh, but the days and hours are in English.'],
    ['How do I save the notice as a PDF?', 'Choose Print the door notice, then pick Save as PDF in place of a printer. The notice is drawn to fit A4.'],
  ])}`,
  };
}
