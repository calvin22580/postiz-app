// OURS (2026-12-27): Free social media planner template (/guides/social-media-planner-template/). The rules at the top of
// compare.mjs apply here too. The files are made by ours/site/render-planner-template.py, run by hand.
import { AWARENESS_PATH, BASICS_PATH, CALENDAR_PATH, SCHEDULE_PATH, TIMES_PATH, faq, hero, months, sourceList, steps, table } from '../basics.mjs';
import { FREE_PATH } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'social-media-planner-template/',
  name: 'Free social media planner template',
  short: 'A 2027 spreadsheet for a small UK business, with the dates and 30 post ideas in it. No email address needed.',
};

const FILE = `${guide.path}uk-social-media-planner-2027`;
const BANK_HOLIDAYS = ['UK bank holidays (GOV.UK)', 'https://www.gov.uk/bank-holidays'];
const FREQUENCY = ['Buffer’s study of posting frequency (2025)', 'https://buffer.com/resources/how-often-to-post-on-instagram/'];

// The planner has a row for each Monday, Wednesday and Friday of the year.
const weekday = (month, day) => new Date(Date.UTC(2027, month, day)).getUTCDay();
const slot = (month, day) => [1, 3, 5].includes(weekday(month, day));
const slots = Array.from({ length: 365 }, (_, i) => i + 1).filter((day) => slot(0, day)).length;
const aMonth = Math.round(slots / 12);
const dates = months.flatMap((m) => m.dates).length;

// OURS_MANY_POSTS reads this file. Set to true once it's on in ours/deploy/cloudflare/wrangler.jsonc.
const READS_IT = false;

// March 2027 as the planner has it, drawn with the calendar guide's own classes.
const march = `<div class="single" aria-hidden="true"><div class="month"><p>March<span>2027</span></p><ol>${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day) => `<li>${day}</li>`).join('')}${Array.from({ length: 31 }, (_, i) => i + 1).map((day) => `<li${[26, 29].includes(day) ? ' class="holiday"' : slot(2, day) ? ' class="date"' : ''}>${day}</li>`).join('')}</ol></div><p class="key"><span class="date">A post to plan</span><span class="holiday">And it’s a bank holiday</span></p></div>`;

export function page(esc, { accountsPath, trialShort }) {
  return {
    ...guide,
    title: 'Social media planner template 2027, free | Kanosena',
    description: `A free social media planner for UK small businesses: ${slots} posts to fill in, ${dates} dates for 2027 and 30 ideas. For Excel or Google Sheets, no email needed.`,
    heroContent: hero(esc, {
      h1Html: 'Free social media <span class="hl">planner template</span> for 2027',
      lede: `A spreadsheet with ${slots} posts to fill in, three a week for the whole of 2027. The UK’s bank holidays and big days are in it, with 30 post ideas. Download it now, with no email address needed.`,
      ctas: `<a class="btn btn-butter" href="${FILE}.xlsx" download>Download the planner</a>
        <a class="btn btn-ghost" href="${FILE}.csv" download>Get the .csv</a>`,
      small: `For Excel, Google Sheets and Numbers. No macros. Checked on ${CHECKED}. We make Kanosena, a paid calendar for social media posts.`,
    }),
    panel: march,
    body: `<section id="inside">
    <div class="wrap">
      <div class="section-head">
        <h2>What’s <span class="hl">in it</span></h2>
        <p>Four sheets. You’ll spend nearly all your time in the first.</p>
      </div>
      <ul class="helps">
        <li><b>Plan</b><span>A row for every Monday, Wednesday and Friday. Each has room for the time, account, words, picture and link. Choose a status from a list: Idea, Written, Scheduled or Posted.</span></li>
        <li><b>Dates 2027</b><span>${dates} dates with a post idea for each. They match our <a href="${CALENDAR_PATH}">UK social media calendar</a>, and bank holidays are picked out in yellow.</span></li>
        <li><b>Ideas</b><span>30 posts with gaps to fill, such as “We have [number] spaces left on [day]. To book, [how].” Only you know what goes in the brackets.</span></li>
        <li><b>How to use it</b><span>One short page. The plan prints on A4 and starts each month on a new page. A month with longer posts can run to two.</span></li>
      </ul>
    </div>
  </section>

  <section id="week">
    <div class="wrap">
      <div class="section-head">
        <h2>One week, <span class="hl">filled in</span></h2>
        <p>A made-up café in the week before Easter. The file has columns for the picture and the link too.</p>
      </div>
      ${table(esc, 'An example week in the planner', ['Date and time', 'Account', 'Post', 'Status'], [
        ['Mon 22/03/2027, 08:00', 'Facebook and Instagram', 'Easter opening hours: Good Friday 9am to 3pm, Saturday as normal, closed Sunday and Monday.', 'Scheduled'],
        ['Wed 24/03/2027, 12:00', 'Instagram', 'Hot cross buns, out of the oven at 7am until Saturday. Order by 2pm to collect the next day.', 'Written'],
        ['Fri 26/03/2027, 08:30', 'Facebook', 'We’re open until 3pm today. The garden tables are out if it stays dry.', 'Idea'],
      ], ' stacked')}
      <p class="fine">Good Friday and Easter Monday: ${sourceList(esc, [BANK_HOLIDAYS])}. Easter Monday isn’t a bank holiday in Scotland.</p>
    </div>
  </section>

  <section id="hour">
    <div class="wrap">
      <div class="section-head">
        <h2>Fill in a month <span class="hl">in an hour</span></h2>
        <p>That’s about ${aMonth} posts. The minutes are a rough guide, so stop when the hour’s up and post what you have.</p>
      </div>
      ${steps(esc, [
        ['Dates and ideas: 20 minutes', 'Start with your own dates, such as days you’re closed and offers. Add two or three from the Dates sheet. Fill the gaps from the Ideas sheet, a few words in each row, and set the status to Idea.'],
        ['Write them: 30 minutes', 'Do all the words in one go. Two or three plain sentences are enough. Check every price, date and opening time, then set the status to Written.'],
        ['Find the pictures: 10 minutes', 'Look through your phone. Write the file name in the Picture column, or “take one” if you haven’t got it yet.'],
      ])}
      <p class="guide-link">Need more dates? Our guide to <a href="${AWARENESS_PATH}">UK awareness days</a> has a list to download too. For the Time column, see the <a href="${TIMES_PATH}">best time to post in the UK</a>.</p>
    </div>
  </section>

  <section id="how-often">
    <div class="wrap split">
      <h2>How often should you post?</h2>
      <div class="say">
      <p>Three times a week is a sensible place to start, and it’s how the planner is set out. If that’s too much, post once a week and keep it up. Delete the rows you don’t need. A quiet, up-to-date page beats a busy month followed by nothing.</p>
      <p>Buffer, which sells a scheduling tool, looked at 2.1 million Instagram posts. It suggests three to five a week. Each post reached about 12% more people at that pace than at one or two a week. The study covers all sorts of accounts, so your own results matter more.</p>
      <p>Only count posts you can stand behind. If a week has nothing to say, your opening hours or a photo of today’s work will do.</p>
      <p class="fine">Source: ${sourceList(esc, [FREQUENCY])}. It counted posts, carousels and reels, not stories.</p>
      </div>
    </div>
  </section>

  <section id="enough" class="band butter">
    <div class="wrap split">
      <h2>When a spreadsheet stops being enough</h2>
      <div class="say">
      <p>A spreadsheet can’t post anything. ${aMonth} posts a month on two accounts means putting up ${aMonth * 2} by hand, on the right day, at the right time. When you start missing them, it’s time for something that does the posting.</p>
      <p>Try a free tool first. Meta Business Suite <a href="${SCHEDULE_PATH}">schedules Facebook and Instagram posts</a> at no cost, and we’ve <a href="${FREE_PATH}">compared six free schedulers</a>. You can keep planning in the spreadsheet and copy each post across.</p>
      <p>Kanosena is a paid calendar that sends your posts at the times you pick. Write a post once, choose the accounts it goes to, pick the time, and Kanosena publishes it. ${READS_IT ? 'It can read this planner too, as an Excel or .csv file. Delete the rows that aren’t ready, add the file and your photos, check each post, then schedule them together.' : 'It can’t read this spreadsheet, so you’d copy your posts in.'} ${esc(trialShort)} Check <a href="${accountsPath}">which accounts you can connect</a> first, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['How do I open it in Google Sheets?', 'On a computer, download the file and start a blank sheet. Choose File, Import, Upload, pick the file and choose Replace spreadsheet. It’s then in the Google Sheets app on your phone too.'],
    ['Can I change the days?', 'Yes. Type over any date and the day beside it changes. To add a post, copy a row, insert it below and change the date.'],
    ['What should a social media planner include?', 'The date, time, account, words and picture for each post, and where it’s up to. A link column helps if you send people to a booking page.'],
    ['Is it really free?', 'Yes. There’s no account to make and nothing to pay. You can share it with your team, too.'],
    ['Which file should I choose?', 'The .xlsx has all four sheets, the colours and the status list. The .csv is only the empty plan, for people who want to load it into something else.'],
  ])}`,
  };
}
