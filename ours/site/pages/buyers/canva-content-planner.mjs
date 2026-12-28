// OURS (2026-12-27): Canva’s Content Planner (/guides/canva-content-planner/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, SCHEDULE_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { FREE_PATH, PRICES_PATH } from '../compare.mjs';
import { SIZES_PATH } from '../howtos.mjs';
import { paidCalendar } from '../company.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'canva-content-planner/',
  name: 'Canva’s Content Planner',
  short: 'What it can schedule, what it costs in the UK and when you’d want something else.',
};

// Pounds a month for each person, paying monthly, and pounds a year, as Canva shows UK visitors.
const PRO = 13;
const BUSINESS = 18;
const PRO_YEAR = 100;
const BUSINESS_YEAR = 180;

const SOURCES = {
  pricing: ['Canva’s UK monthly prices', 'https://www.canva.com/pricing/?countryCode=gb'],
  yearly: ['Canva’s UK yearly prices', 'https://www.canva.com/en_gb/pricing/?countryCode=gb'],
  business: ['About Canva Business', 'https://www.canva.com/help/about-canva-business/'],
  tax: ['Canva on tax in each country', 'https://www.canva.com/help/canva-sales-tax-per-country/'],
  planner: ['Scheduling with Content Planner (Canva)', 'https://www.canva.com/en_gb/help/content-planner/'],
  insights: ['Content Planner (Canva)', 'https://www.canva.com/pro/content-planner/'],
  instagram: ['Scheduling to Instagram (Canva)', 'https://www.canva.com/help/scheduling-posts-on-instagram/'],
  facebook: ['Scheduling to Facebook (Canva)', 'https://www.canva.com/help/scheduling-posts-on-facebook/'],
  limits: ['Limits for each network (Canva)', 'https://www.canva.com/help/sharing-social-media-limitations/'],
  sharing: ['Sharing to social media (Canva)', 'https://www.canva.com/help/share-on-socials-and-messaging/'],
  change: ['Changing a scheduled post (Canva)', 'https://www.canva.com/en_gb/help/reschedule-delete-edit-scheduled-posts/'],
  download: ['Downloading a design (Canva)', 'https://www.canva.com/help/download-or-purchase/'],
  failed: ['When a post doesn’t go out (Canva)', 'https://www.canva.com/help/scheduled-post-fail/'],
};

export function page(esc, { accountsPath, trialShort, photos }) {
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
      ['Canva Pro', `£${PRO} a month`, `For one person, or £${PRO_YEAR} a year`],
      ['Canva Business', `£${BUSINESS} a month each`, `For one person or a team, or £${BUSINESS_YEAR} a year each`],
      ['Social accounts', 'Up to 80', 'For each person in a team'],
      ['Change a post later', 'Yes', 'Move it, edit it or delete it'],
    ]),
    body: `<section id="price">
    <div class="wrap">
      <div class="section-head">
        <h2>Which plans <span class="hl">include it</span></h2>
        <p>Content Planner is the calendar inside Canva. You can design for free, but scheduling needs a paid plan.</p>
      </div>
      ${table(esc, 'Canva plans and scheduling, UK prices', ['Plan', 'Paying monthly', 'Paying for a year', 'Scheduling'], [
        ['Free', '£0', '£0', 'No. You can still post a design straight away'],
        ['Pro, for one person', `£${PRO}`, `£${PRO_YEAR}, about £${(PRO_YEAR / 12).toFixed(2)} a month`, 'Yes'],
        ['Business, for one person or a team', `£${BUSINESS} each | £${BUSINESS * 2} for two people, £${BUSINESS * 3} for three`, `£${BUSINESS_YEAR} each, £${BUSINESS_YEAR / 12} a month`, 'Yes'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.yearly, SOURCES.planner, SOURCES.tax, SOURCES.business])}. Canva says UK plans are subject to VAT, but its price page doesn’t say whether these prices include it. Check the total before you pay. Canva Teams is closed to new customers. Canva’s nonprofit plan includes scheduling too, though Canva may limit it to administrators and brand designers.</p>
    </div>
  </section>

  <section id="networks">
    <div class="wrap">
      <div class="section-head">
        <h2>Where it <span class="hl">can post</span></h2>
        <p>Canva lists seven networks. Each person can connect up to 80 accounts in a team. Instagram and TikTok aren’t on Canva’s list of networks that take more than one account, so check first if you have two.</p>
      </div>
      ${table(esc, 'Networks Canva’s Content Planner lists', ['Network', 'What you need', 'Limits to know about'], [
        ['Facebook', 'A Page. Personal profiles won’t work', 'Pictures up to 4 MB and video up to 250 MB'],
        ['Instagram', 'A business account. Creator accounts won’t work', '25 posts in 24 hours. Video from 3 to 60 seconds'],
        ['LinkedIn', 'Your LinkedIn login', 'JPG pictures only, and up to 1,300 characters'],
        ['X', 'Your X login', 'Up to 280 characters. Canva says web links can cause errors'],
        ['Pinterest', 'Your Pinterest login', 'One picture for each pin'],
        ['TikTok', 'Your TikTok login', 'Canva says it may need an upright video, and limits the length'],
        ['YouTube', 'Your YouTube channel', 'Canva lists it for scheduling, but also says some apps only publish straight away. Check that Schedule appears for yours'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.planner, SOURCES.facebook, SOURCES.instagram, SOURCES.limits, SOURCES.sharing])}. To see what your own account offers, open a design and choose Share.</p>
    </div>
  </section>

  <section id="schedule">
    <div class="wrap">
      <div class="section-head">
        <h2>How to <span class="hl">schedule a post</span></h2>
        <p>Start from a finished design. For Instagram, use a computer, because Canva says you can’t start those on a phone.</p>
      </div>
      ${steps(esc, [
        ['Open the design and choose Share', 'Select See all. Under Socials, choose Schedule. Pick the date and time, then Next.'],
        ['Choose the account', 'The first time, Canva asks you to connect it and log in.'],
        ['Write the caption', 'Check the date once more and select Schedule.'],
      ])}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.planner, SOURCES.instagram])}. You can also start from Content Planner on Canva’s homepage: pick the day, then Create, then Create post.</p>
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
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.change, SOURCES.failed])}. If a post doesn’t go out, Canva emails you the reason. The planner also shows how published posts did: ${sourceList(esc, [SOURCES.insights])}.</p>
    </div>
  </section>

  <section id="limits">
    <div class="wrap">
      <div class="section-head">
        <h2>What it <span class="hl">can’t do</span></h2>
        <p>It can schedule Instagram carousels, stories and reels. These are the limits we found.</p>
      </div>
      <ul class="helps">
        <li><b>Every post starts with a design</b><span>Even a quick photo goes into a design first.</span></li>
        <li><b>One post at a time</b><span>Each post is set up on its own, so the same picture on Facebook and Instagram is two posts. In the older planner you copy the design first. The updated one doesn’t need that.</span></li>
        <li><b>Some networks are missing</b><span>Google Business Profile, Threads and Bluesky aren’t on its scheduling list.</span></li>
        <li><b>Instagram creator accounts</b><span>They won’t work. You can switch to a business account in Instagram’s settings.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.planner, SOURCES.sharing, SOURCES.instagram])}.</p>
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
        <li><b>You work alone</b><span>Pro covers one person.</span></li>
        <li><b>Your networks are on its list</b><span>It covers LinkedIn, TikTok, Pinterest and X, as well as Facebook and Instagram.</span></li>
      </ul>
    </div>
  </section>

  <section id="separate">
    <div class="wrap">
      <div class="section-head">
        <h2>You’d want a separate <span class="hl">calendar if</span></h2>
        <p>Not every business posts designs.</p>
      </div>
      <ul class="helps">
        <li><b>You mostly post photos and a few words</b><span>In a scheduling tool, you add the photo and write the words, with no design to make.</span></li>
        <li><b>You use a network Canva leaves out</b><span>Compare which <a href="${FREE_PATH}">free schedulers</a> cover it before you pay for one.</span></li>
        <li><b>Several people need to help</b><span>Pro is for one person, so a team needs Business. Compare that with <a href="${PRICES_PATH}">other tools’ UK prices</a>.</span></li>
        <li><b>You only use Facebook and Instagram</b><span>Meta’s own tool is free. See <a href="${SCHEDULE_PATH}">how to schedule with it</a>.</span></li>
      </ul>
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
      <p class="guide-link">If you change the design later, download it again and swap the picture. Other sizes are in our guide to <a href="${SIZES_PATH}">Instagram and Facebook picture sizes</a>.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.download])}.</p>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>${paidCalendar(photos)}. It isn’t a design tool and it doesn’t connect to Canva. You can upload a picture you’ve finished in Canva, keep it in the media library and use it in a post.</p>
      <p>Choose Canva if you work alone and already pay for Pro. It costs less than we do and posts to networks we can’t offer new accounts, including LinkedIn, TikTok and Pinterest. We do post to X, up to 100 times a month and without links for now. We may suit you if you want a calendar that starts with your words, or you have an Instagram creator account linked to a Page.</p>
      <p>${esc(trialShort)} Check <a href="${accountsPath}">which accounts you can connect</a> first, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Is Canva’s Content Planner free?', `No. You need Pro, Business or one of Canva’s education or nonprofit plans. On the free plan you can post a design straight away, but you can’t set a time for later.`],
    ['Can Canva post to Instagram automatically?', 'Yes, to an Instagram business account, and that includes carousels, stories and reels. Schedule it on a computer. Creator and personal accounts can’t be used.'],
    ['Can I see how my Canva posts did?', 'Yes. Select a published post in Content Planner, then Insights, to see its impressions, clicks, likes and comments.'],
    ['Can I use Content Planner on my phone?', 'You can look at the calendar on a phone. To schedule, open the design and use Share. Instagram posts have to be started on a computer.'],
  ])}`,
  };
}
