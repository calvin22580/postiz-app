// OURS (2026-12-27): Canva’s Content Planner (/guides/canva-content-planner/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, SCHEDULE_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { FREE_PATH, PRICES_PATH } from '../compare.mjs';
import { SIZES_PATH } from '../howtos.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'canva-content-planner/',
  name: 'Canva’s Content Planner',
  short: 'What it can schedule, what it costs in the UK and when you’d want something else.',
};

// Pounds a month, one person, paying monthly, as Canva’s page shows them to UK visitors.
const PRO = 13;
const BUSINESS = 18;
// Canva’s UK page doesn’t say whether VAT is in the price, so this is only the most it could add.
const withVat = (pounds) => '£' + (pounds * 1.2).toFixed(2);

const SOURCES = {
  pricing: ['Canva’s UK pricing', 'https://www.canva.com/en_gb/pricing/?countryCode=gb'],
  tax: ['Canva on tax in each country', 'https://www.canva.com/help/canva-sales-tax-per-country/'],
  whito: ['Canva’s yearly price (Whito, 19/12/2026)', 'https://whito.co.uk/tools/canva/'],
  planner: ['Scheduling with Content Planner (Canva)', 'https://www.canva.com/help/content-planner/'],
  product: ['Content Planner (Canva)', 'https://www.canva.com/pro/content-planner/'],
  instagram: ['Scheduling to Instagram (Canva)', 'https://www.canva.com/help/scheduling-posts-on-instagram/'],
  facebook: ['Scheduling to Facebook (Canva)', 'https://www.canva.com/help/scheduling-posts-on-facebook/'],
  limits: ['Limits for each network (Canva)', 'https://www.canva.com/help/sharing-social-media-limitations/'],
  sharing: ['Sharing to social media (Canva)', 'https://www.canva.com/help/share-on-socials-and-messaging/'],
  change: ['Changing a scheduled post (Canva)', 'https://www.canva.com/help/reschedule-delete-edit-scheduled-posts/'],
  download: ['Downloading a design (Canva)', 'https://www.canva.com/help/download-or-purchase/'],
  failed: ['When a post doesn’t go out (Canva)', 'https://www.canva.com/help/scheduled-post-fail/'],
  team: ['Sharing your Content Planner (Canva)', 'https://www.canva.com/help/content-planner-sharing/'],
};

export function page(esc, { accountsPath, trialShort }) {
  return {
    ...guide,
    title: 'Canva Content Planner: UK price, limits and how to use it',
    description: `Canva’s Content Planner comes with Canva Pro, £${PRO} a month in the UK. See which networks it posts to, how to schedule a post and what it can’t do.`,
    heroContent: hero(esc, {
      h1Html: 'Canva’s <span class="hl">Content Planner</span>: what it does and what it costs',
      long: true,
      lede: `Canva’s Content Planner comes with Canva Pro, which is £${PRO} a month for one person in the UK. If you already pay for Pro, you can schedule posts to Facebook, Instagram, LinkedIn and more without buying anything else.`,
      ctas: `<a class="btn btn-butter" href="#schedule">How to schedule a post</a>
        <a class="btn btn-ghost" href="#enough">Is Canva enough?</a>`,
      small: `Prices and steps checked on ${CHECKED}. We make Kanosena, a scheduling tool, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['Canva Pro', `£${PRO} a month`, 'For one person'],
      ['Canva Business', `£${BUSINESS} a month each`, 'For teams'],
      ['Social accounts', 'Up to 80', 'For each person, per team'],
      ['Change a post later', 'Yes', 'Move it, edit it or delete it'],
    ]),
    body: `<section id="price">
    <div class="wrap">
      <div class="section-head">
        <h2>Which plans <span class="hl">include it</span></h2>
        <p>Content Planner is the calendar inside Canva. You can design for free, but scheduling needs a paid plan.</p>
      </div>
      ${table(esc, 'Canva plans and scheduling, UK prices paying monthly', ['Plan', 'Who it’s for', 'Price a month', 'Scheduling'], [
        ['Free', 'One person', '£0', 'No. You can still post a design straight away'],
        ['Pro', 'One person only', `£${PRO}`, 'Yes'],
        ['Business', 'One person or a team', `£${BUSINESS} each | £${BUSINESS * 2} for two people, £${BUSINESS * 3} for three`, 'Yes'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.planner, SOURCES.instagram, SOURCES.tax, SOURCES.whito])}. Canva’s UK page doesn’t say whether VAT is in these prices. Its help pages say UK plans are subject to VAT, so check the total before you pay. If it’s added on top, Pro comes to ${withVat(PRO)} and Business to ${withVat(BUSINESS)}. Paying by the year costs less. We couldn’t open Canva’s yearly UK price, but another UK site, Whito, puts Pro at around £100 a year.</p>
      <p class="guide-link">Canva Teams is closed to new customers, and Business has taken its place. Canva’s nonprofit plan includes scheduling too.</p>
    </div>
  </section>

  <section id="networks">
    <div class="wrap">
      <div class="section-head">
        <h2>Where it <span class="hl">can post</span></h2>
        <p>Canva lists seven networks. One person can connect up to 80 accounts in a team, in any mix, so you’re unlikely to run out.</p>
      </div>
      ${table(esc, 'Networks Canva’s Content Planner lists', ['Network', 'What you need', 'Limits to know about'], [
        ['Facebook', 'A Page. Personal profiles won’t work', 'Pictures up to 4 MB and video up to 250 MB'],
        ['Instagram', 'A business account. Creator accounts won’t work', '25 posts in 24 hours. Video from 3 to 60 seconds'],
        ['LinkedIn', 'Your LinkedIn login', 'Up to 1,300 characters'],
        ['X', 'Your X login', 'Up to 280 characters. Canva says web links can cause errors'],
        ['Pinterest', 'Your Pinterest login', 'One picture for each pin'],
        ['TikTok', 'Your TikTok login', 'Video only'],
        ['YouTube', 'Your YouTube channel', 'Canva’s pages disagree. One lists scheduling and two say videos can only go out straight away'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.planner, SOURCES.facebook, SOURCES.instagram, SOURCES.limits, SOURCES.sharing])}. To see what your own account offers, open a design and choose Share.</p>
    </div>
  </section>

  <section id="schedule">
    <div class="wrap">
      <div class="section-head">
        <h2>How to <span class="hl">schedule a post</span></h2>
        <p>These are Canva’s own steps, starting from a finished design. Use a computer for Instagram, because Canva says you can’t start those on a phone.</p>
      </div>
      ${steps(esc, [
        ['Open the design and choose Share', 'Select See all. Under Socials, choose Schedule. Pick the date and time, then Next.'],
        ['Choose the account', 'The first time, Canva asks you to connect it and log in.'],
        ['Write the caption', 'Pick the format too, such as a post or a story. Check the date once more and select Schedule.'],
      ])}
      <p class="guide-link">You can also start from the calendar. On Canva’s homepage, open Content Planner, find the day, select the Create button and then Create post.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.planner, SOURCES.product])}. Canva says you can plan “days, weeks, or months ahead”. We couldn’t find an exact limit on the pages we read.</p>
    </div>
  </section>

  <section id="change">
    <div class="wrap">
      <div class="section-head">
        <h2>See or change a <span class="hl">scheduled post</span></h2>
        <p>Open Content Planner from Canva’s homepage. Everything waiting to go out is on the calendar.</p>
      </div>
      <ul class="helps">
        <li><b>Move it</b><span>Drag it to another day on a computer. Or open the post, change the date and time, and save.</span></li>
        <li><b>Change the picture</b><span>Open the post and choose Edit design. Save it, and schedule it again if Canva asks.</span></li>
        <li><b>Stop it</b><span>Open the post, then the three dots. Save as draft keeps it for later. Delete post removes it.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.change, SOURCES.failed])}. If a post doesn’t go out, Canva emails you the reason.</p>
    </div>
  </section>

  <section id="limits">
    <div class="wrap">
      <div class="section-head">
        <h2>What it <span class="hl">can’t do</span></h2>
        <p>Canva’s help pages say it can schedule carousels, stories and reels. These are the limits we found.</p>
      </div>
      <ul class="helps">
        <li><b>Every post starts with a design</b><span>Canva schedules designs, so even a quick photo goes into a design first.</span></li>
        <li><b>Some networks are missing</b><span>Google Business Profile, Threads and Bluesky aren’t on Canva’s scheduling list.</span></li>
        <li><b>Creator accounts</b><span>Instagram has to be a business account. You can switch in Instagram’s settings.</span></li>
        <li><b>Longer Instagram videos</b><span>Canva’s limit is 60 seconds and 100 MB.</span></li>
        <li><b>One design, several posts</b><span>In the older version of the planner, you need to copy a design to use it in a second post. The updated one doesn’t need that.</span></li>
        <li><b>Tagging and replies</b><span>The help pages we read don’t mention tagging people or answering comments. Check in Canva if you rely on either.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.planner, SOURCES.instagram, SOURCES.limits])}.</p>
    </div>
  </section>

  <section id="enough">
    <div class="wrap">
      <div class="section-head">
        <h2>Canva is <span class="hl">enough if</span></h2>
        <p>If you already pay for Pro, try it for a month before you buy anything else.</p>
      </div>
      <ul class="helps">
        <li><b>You make most posts in Canva</b><span>The picture, the caption and the date stay in one place.</span></li>
        <li><b>You work alone</b><span>One Pro plan covers one person and up to 80 accounts.</span></li>
        <li><b>Your networks are on its list</b><span>It covers LinkedIn, TikTok, Pinterest and X, as well as Facebook and Instagram.</span></li>
      </ul>
    </div>
  </section>

  <section id="separate">
    <div class="wrap">
      <div class="section-head">
        <h2>You’d want a separate <span class="hl">calendar if</span></h2>
        <p>Not every business posts designs. If yours are mostly photos and a few words, you may not want to make a design each time.</p>
      </div>
      <ul class="helps">
        <li><b>You post photos from your phone</b><span>In a scheduling tool, you add the photo and write the words.</span></li>
        <li><b>You use a network Canva leaves out</b><span>Compare which <a href="${FREE_PATH}">free schedulers</a> cover it before you pay for one.</span></li>
        <li><b>Several people need to help</b><span>Pro is for one person, so a team needs Business. Three people come to £${BUSINESS * 3} a month. Compare that with <a href="${PRICES_PATH}">other tools’ UK prices</a>.</span></li>
        <li><b>You only use Facebook and Instagram</b><span>Meta’s own tool is free. See <a href="${SCHEDULE_PATH}">how to schedule with it</a>.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.team])}.</p>
    </div>
  </section>

  <section id="both">
    <div class="wrap">
      <div class="section-head">
        <h2>How to <span class="hl">use both</span></h2>
        <p>Make the picture in Canva and schedule it somewhere else. This works with the free plan too.</p>
      </div>
      ${steps(esc, [
        ['Start with the right size', 'For most Instagram and Facebook posts, that’s 1080 × 1350 pixels.'],
        ['Download the finished design', 'In Canva, choose Share, then Download. Pick JPG for photos, or PNG for pictures with a logo or words.'],
        ['Upload it to your calendar', 'Add the picture to a new post, write the words, choose the accounts and set the time.'],
      ])}
      <p class="guide-link">The calendar has its own copy, so if you change the design later, download it again and swap the picture. Other shapes are in our guide to <a href="${SIZES_PATH}">Instagram and Facebook picture sizes</a>.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.download, SOURCES.pricing])}.</p>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>Kanosena is a paid calendar for posts you write yourself. It isn’t a design tool and it doesn’t connect to Canva. You can upload a picture you’ve finished in Canva, keep it in the media library and use it in a post.</p>
      <p>Choose Canva if you work alone and already pay for Pro. It costs less than we do and posts to networks we can’t offer new accounts, including LinkedIn, TikTok, Pinterest and X. We may suit you if you want a calendar that starts with your words, or you have an Instagram creator account linked to a Page.</p>
      <p>${esc(trialShort)} Check <a href="${accountsPath}">which accounts you can connect</a> first, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Is Canva’s Content Planner free?', `No. You need Pro, Business or one of Canva’s education or nonprofit plans. On the free plan you can post a design straight away, but you can’t set a time for later.`],
    ['Can Canva post to Instagram automatically?', 'Yes, to an Instagram business account. Set it up on a computer and Canva publishes it at the time you chose. Creator and personal accounts can’t be used.'],
    ['Can you schedule carousels in Canva?', 'Yes. If the option doesn’t show, Canva suggests updating the app and trying again.'],
    ['Can I see how my posts did?', 'Yes. Select a published post in Content Planner to see its impressions, clicks, likes and comments.'],
    ['Can I use Content Planner on my phone?', 'You can look at the calendar on a phone. To schedule, open the design and use Share. Instagram posts have to be started on a computer.'],
  ])}`,
  };
}
