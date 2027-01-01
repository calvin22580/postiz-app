// OURS (2026-12-27): Post to all your social media at once (/guides/post-to-all-social-media-at-once/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, SCHEDULE_PATH, TELEGRAM, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { FREE_PATH, PRICES_PATH, RATES, inPounds, prices } from '../compare.mjs';
import { SIZES_PATH } from '../howtos.mjs';
import { paidCalendar } from '../company.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'post-to-all-social-media-at-once/',
  name: 'Post to all your social media at once',
  short: 'Which tool posts to which network, what it costs in pounds, and what to change on each.',
};

const SOURCES = {
  meta: ['Posting to Facebook, Instagram and Threads (Meta)', 'https://www.facebook.com/business/help/914097058035853'],
  metaThreads: ['Threads in Business Suite (Lilach Bullock, December 2026)', 'https://www.lilachbullock.com/meta-business-suite-app/'],
  buffer: ['Networks Buffer supports', 'https://support.buffer.com/articles/connecting-your-channels-to-buffer-HvWLgAJvL9'],
  bufferPricing: ['Buffer pricing', 'https://buffer.com/pricing'],
  metricool: ['Networks Metricool connects', 'https://metricool.com/connect-social-networks-with-metricool/'],
  metricoolPricing: ['Metricool pricing', 'https://metricool.com/pricing/'],
  metricoolVat: ['Metricool on VAT', 'https://help.metricool.com/why-am-i-being-charged-vat-on-my-invoice-1t57v'],
  later: ['Networks Later supports', 'https://help.later.com/en/articles/14681217'],
  laterPricing: ['Later pricing', 'https://later.com/pricing/'],
  laterFree: ['Later’s plans, including Free', 'https://help.later.com/en/articles/14691969'],
  publer: ['Networks Publer supports', 'https://publer.com/help/en/article/what-social-networks-are-supported-npoun1/'],
  publerFree: ['Publer’s free plan', 'https://publer.com/help/en/article/what-is-included-in-publer-free-dliovh/'],
  publerPricing: ['Publer’s plans', 'https://publer.com/help/en/article/what-are-publers-plans-and-pricing-15h4yqh/'],
  publerVat: ['Publer’s price list', 'https://publer.com/plans'],
  hootsuite: ['Networks Hootsuite supports', 'https://help.hootsuite.com/s/article/connect-social'],
  hootsuitePricing: ['Hootsuite plans', 'https://www.hootsuite.com/en-gb/plans'],
  hmrc: ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'],
  instagram: ['Instagram’s limits for tools', 'https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media/'],
  hashtags: ['Instagram’s five hashtags (Social Media Today, December 2025)', 'https://www.socialmediatoday.com/news/instagram-implements-new-limits-on-hashtag-use/808309/'],
  facebookLinks: ['Facebook’s limit on links (Social Media Today, September 2026)', 'https://socialmediatoday.com/news/facebook-pages-get-charged-for-link-posts/830743'],
  google: ['Business Profile posts (Google)', 'https://support.google.com/business/answer/7342169?hl=en-GB'],
  tiktokVideo: ['TikTok video captions', 'https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post'],
  tiktokPhoto: ['TikTok photo posts', 'https://developers.tiktok.com/docs/en/content-posting-api-reference-photo-post'],
  x: ['How X counts characters', 'https://docs.x.com/fundamentals/counting-characters'],
  threads: ['Threads’ limits', 'https://developers.facebook.com/documentation/threads/posts'],
  pinterest: ['Pin sizes and limits (Pinterest)', 'https://help.pinterest.com/en/article/review-pin-specs'],
  pinterestShape: ['Pin shape (Pinterest)', 'https://help.pinterest.com/en/business/article/pinterest-product-specs'],
  youtube: ['Titles and descriptions (YouTube)', 'https://support.google.com/youtube/answer/57404?hl=en&co=GENIE.Platform%3DDesktop'],
  youtubeLinks: ['Links on YouTube (YouTube)', 'https://support.google.com/youtube/answer/13748639?hl=en'],
  bufferLimits: ['Limits on each network (Buffer)', 'https://support.buffer.com/articles/character-limits-for-each-social-network-mNDqsEV9Nf'],
  metricoolLimits: ['Limits on each network (Metricool)', 'https://help.metricool.com/character-limit-for-each-social-network-6e93w'],
};

// The monthly price in pounds, and the list price, of a plan in compare.mjs. VAT is in where the tool adds it.
const monthly = (tool, covers) => {
  const { currency, monthly: list, vat } = prices.find((p) => p.tool === tool && p.covers.startsWith(covers));
  return { pounds: inPounds(currency, list, vat), before: `${currency}${list}${vat === 1 ? ', no VAT added' : ' before VAT'}` };
};

export function page(esc, { accountsPath, price, trialShort, photos }) {
  const buffer = monthly('Buffer Essentials', '5');
  const metricool = monthly('Metricool Starter', 'Up to 5');
  const later = monthly('Later Starter', '1');
  const hootsuite = monthly('Hootsuite Essentials', '5');
  return {
    ...guide,
    title: 'Post to all social media at once: which tool covers what',
    description: 'Which app posts to Facebook, Instagram, Google, LinkedIn, TikTok and X at once. Buffer, Publer, Metricool and more compared, with prices in pounds.',
    heroContent: hero(esc, {
      h1Html: 'Post to all your social media <span class="hl">at once</span>',
      lede: 'Buffer and Publer can each post to all ten of the big networks from one place, and both have a free plan for 3 accounts (Publer’s leaves out X). If you only use Facebook and Instagram, Meta’s own tool does it for nothing.',
      ctas: `<a class="btn btn-butter" href="#tools">See who posts where</a>
        <a class="btn btn-ghost" href="#change">What to change on each</a>`,
      small: `Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['Facebook and Instagram only', 'Meta Business Suite', 'Free. On a computer it can copy a post to Threads too'],
      ['Google Business Profile as well', 'Buffer, Metricool or Publer', 'The other four here don’t post to it'],
      ['X as well', 'Buffer, even on its free plan', 'Publer and Metricool charge for it, and Later leaves it out'],
    ]),
    body: `<section id="tools">
    <div class="wrap">
      <div class="section-head">
        <h2>Which tool posts <span class="hl">where</span></h2>
        <p>We checked each tool’s own list for ten networks: Facebook Pages, Instagram, Google Business Profile, LinkedIn, TikTok, X, Threads, Bluesky, Pinterest and YouTube. We haven’t tested the tools.</p>
      </div>
      ${table(esc, 'Networks each tool posts to, and its starting price', ['Tool', 'Posts to', 'Doesn’t, or costs extra', 'Price a month'], [
        ['Meta Business Suite', 'Facebook Pages, Instagram and Threads', 'The other seven. Threads works only on a computer, as a copy of a Facebook or Instagram post', 'Free'],
        ['Buffer', 'All ten', 'YouTube Shorts only, not longer videos', `Free for 3 accounts | Then ${buffer.pounds} for 5 (${buffer.before})`],
        ['Publer', 'All ten', 'X needs a paid plan', `Free for 3 accounts | Then from ${inPounds('$', 5)} for 1 ($5 before VAT), and more for each you add`],
        ['Metricool', 'All ten, if you pay', `LinkedIn needs a paid plan. X does too, plus about ${inPounds('€', 10, 1)} a month for each X account (€10, no VAT added)`, `Free for 1 of each network | Then ${metricool.pounds} for up to 5 brands (${metricool.before})`],
        ['Later', 'Facebook Pages, Instagram, LinkedIn, TikTok, Threads, Pinterest and YouTube', 'Google Business Profile, X and Bluesky. YouTube Shorts only', `${later.pounds} for 1 of each network | ${later.before}. Its help pages list a free plan but its price page doesn’t`],
        ['Hootsuite', 'All but Google Business Profile', 'Google Business Profile connects for replying to customers, not for posts', `${hootsuite.pounds} for 5 accounts | ${hootsuite.before}. No free plan`],
        ['Kanosena', 'Facebook Pages, Instagram, Threads, Bluesky and X', `The other five. We limit X to 100 posts a month, without links. It also posts to${TELEGRAM} Discord, Tumblr, and your own WordPress site or Listmonk server`, `From ${price} for 5 accounts | No VAT added. No free plan`],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.meta, SOURCES.metaThreads, SOURCES.buffer, SOURCES.bufferPricing, SOURCES.publer, SOURCES.publerFree, SOURCES.publerPricing, SOURCES.publerVat, SOURCES.metricool, SOURCES.metricoolPricing, SOURCES.metricoolVat, SOURCES.later, SOURCES.laterPricing, SOURCES.laterFree, SOURCES.hootsuite, SOURCES.hootsuitePricing, SOURCES.hmrc])}. Prices are for paying month by month, at HMRC’s January 2027 rates of $${RATES.$} and €${RATES['€']} to the pound. They include 20% VAT, except at Metricool, which doesn’t charge it outside the EU (that may change on 01/04/2027), and Kanosena. Our guide to <a href="${PRICES_PATH}">Hootsuite and Buffer alternatives</a> has the yearly prices too.</p>
      <p class="guide-link">Most of these need an Instagram business or creator account and a Facebook Page, not your own profile. Want to pay nothing? See <a href="${FREE_PATH}">six free schedulers compared</a>.</p>
    </div>
  </section>

  <section id="change">
    <div class="wrap">
      <div class="section-head">
        <h2>Same idea, <span class="hl">different words</span></h2>
        <p>One post rarely fits everywhere. A 600-character Facebook post is twice what Bluesky allows, and a link that works on Facebook can’t normally be tapped in an Instagram caption.</p>
      </div>
      ${table(esc, 'What to change on each network', ['Network', 'Longest text', 'What to change'], [
        ['Facebook', 'At least 5,000 characters', 'Links can be tapped. Some Pages can now only post two links a month unless they pay Meta, so save them for posts that need one'],
        ['Instagram', '2,200 characters', 'Add a photo or video, as words alone won’t post. Put the link in your bio. Keep to five hashtags'],
        ['Google Business Profile', '1,500 characters', 'Leave your phone number out of the words, as Google may reject the post. Add a button to your website instead'],
        ['LinkedIn', '3,000 characters', 'Write for someone at work: what the job was, and who it would suit'],
        ['TikTok', '2,200 characters on a video', 'Upright video, 1080 × 1920. A photo post gets a 90-character title and 4,000 characters below it'],
        ['X', '280 characters on a free account', 'Cut it to one point. Any link counts as 23 characters, however long it is'],
        ['Threads', '500 characters', 'Only one topic tag on each post, so drop the row of hashtags'],
        ['Bluesky', '300 characters', 'Rewrite it shorter. Don’t let it end halfway through a sentence'],
        ['Pinterest', '100 for the title, 800 below', 'A tall picture, 1000 × 1500. Anything taller might get cut off'],
        ['YouTube', '100 for the title, 5,000 below', 'It has to be a video. Links under a Short can’t be tapped'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.instagram, SOURCES.hashtags, SOURCES.facebookLinks, SOURCES.google, SOURCES.tiktokVideo, SOURCES.tiktokPhoto, SOURCES.x, SOURCES.threads, SOURCES.pinterest, SOURCES.pinterestShape, SOURCES.youtube, SOURCES.youtubeLinks, SOURCES.bufferLimits, SOURCES.metricoolLimits])}. The lengths for Facebook, Google, LinkedIn and Bluesky come from Buffer and Metricool, because we couldn’t find or open the network’s own figure. They disagree about Facebook, so we’ve used the lowest.</p>
      <p class="guide-link">Short of time? Write to 280 characters, with the link counted, and the words fit everywhere but the titles on TikTok photos, Pinterest and YouTube. A picture at 1080 × 1350 suits both Facebook and Instagram. Our <a href="${SIZES_PATH}">guide to picture sizes</a> has the rest, with free templates.</p>
    </div>
  </section>

  <section id="yours">
    <div class="wrap">
      <div class="section-head">
        <h2>Jobs that stay <span class="hl">yours</span></h2>
        <p>A tool saves you the copying and pasting. These are still down to you.</p>
      </div>
      <ul class="helps">
        <li><b>Answering people</b><span>Buffer collects comments in one place, even on its free plan. Someone still has to reply.</span></li>
        <li><b>Checking it’s still true</b><span>If a price or opening time has changed since you wrote the post, the mistake goes out everywhere at once.</span></li>
        <li><b>Seeing that it went out</b><span>Tools can lose their connection to an account, for example when you change its password. Look once a week.</span></li>
      </ul>
      <p class="fine">Source: ${sourceList(esc, [SOURCES.bufferPricing])}.</p>
    </div>
  </section>

  <section id="pick">
    <div class="wrap">
      <div class="section-head">
        <h2>Pick one in <span class="hl">three steps</span></h2>
        <p>Start from your customers, not from the longest list of networks.</p>
      </div>
      ${steps(esc, [
        ['Find the accounts that bring customers', 'Ask your next 20 customers where they found you. Two accounts you keep up beat six you don’t.'],
        ['Cross out tools that miss one', 'Use the table above. Google Business Profile may decide it for you, because only three of these tools post to it.'],
        ['Price it for your number', `With two or three, a free plan may do. With five on different networks, compare ${metricool.pounds}, ${later.pounds} and ${buffer.pounds} a month at Metricool, Later and Buffer. Then run one ordinary week in it before you pay for a year.`],
      ])}
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>Kanosena covers fewer networks than the other paid tools here. New accounts can connect five of the ten: Facebook Pages, Instagram, Threads, Bluesky and X, with up to 100 X posts a month and no links in them for now. If you need Google Business Profile, LinkedIn, TikTok, Pinterest or YouTube, choose another tool. On price alone, Buffer, Later and Metricool can all cost less than we do for up to five accounts, and for six if you work alone.</p>
      <p>${paidCalendar(photos)}. It suits you if Facebook and Instagram are where your customers are and you want to see the month in one place. ${esc(trialShort)}</p>
      <p>Check <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up. For Meta’s free tool, see <a href="${SCHEDULE_PATH}">how to schedule Facebook and Instagram posts</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Can I post to all social media at once for free?', 'Yes, for a few accounts. Buffer and Publer each let you connect 3 for free, with up to 10 posts waiting on each. Metricool’s free plan takes one account per network and 20 posts a month, without LinkedIn or X.'],
    ['Which app posts to Facebook, Instagram and TikTok together?', 'Buffer, Publer, Metricool, Later and Hootsuite all post to the three of them. Meta Business Suite and Kanosena don’t post to TikTok.'],
    ['What is cross-posting?', 'Putting the same post on more than one network. It works best when you keep the photo and the message, and change the length, the link and the tags to suit each one.'],
  ])}`,
  };
}
