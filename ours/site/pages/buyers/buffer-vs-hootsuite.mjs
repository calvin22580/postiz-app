// OURS (2026-12-27): Buffer or Hootsuite? (/guides/buffer-vs-hootsuite/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';
import { quotes as bufferQuotes } from './buffer-pricing-uk.mjs';
import { HOOTSUITE, guide as hootsuiteGuide, quotes as hootsuiteQuotes } from './hootsuite-pricing-uk.mjs';
import { paidCalendar } from '../company.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'buffer-vs-hootsuite/',
  name: 'Buffer or Hootsuite?',
  short: 'Which one suits you, with both prices in pounds for the same accounts and people.',
};

const BUFFER_GUIDE = BASICS_PATH + 'buffer-pricing-uk/';
const SOURCES = {
  buffer: ['Buffer’s price list', 'https://buffer.com/pricing.md'],
  bufferVat: ['Buffer on VAT and currency', 'https://support.buffer.com/articles/why-was-i-charged-that-your-bill-taxes-and-vat-explained-YMilE1mo8m'],
  bufferNetworks: ['What Buffer does on each network', 'https://support.buffer.com/articles/connecting-your-channels-to-buffer-HvWLgAJvL9'],
  bufferVs: ['Buffer’s comparison with Hootsuite, December 2026', 'https://buffer.com/resources/buffer-vs-hootsuite/'],
  networks: ['Accounts Hootsuite supports', 'https://help.hootsuite.com/s/article/connect-social'],
  google: ['Hootsuite’s Google app', 'https://help.hootsuite.com/s/article/gmb-app'],
  meta: ['Meta Business Suite (Meta)', 'https://en-gb.facebook.com/business/tools/meta-business-suite'],
  hmrc: ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'],
};

// Each tool's smallest paid plan that fits, in pounds with VAT.
const smallest = (quotes) => (accounts, people) => {
  const { plan, currency, quote } = quotes.find((q) => q.quote(accounts, people));
  const { monthly, yearly } = quote(accounts, people);
  return { plan, monthly: inPounds(currency, monthly), yearly: inPounds(currency, yearly) };
};
const buffer = smallest(bufferQuotes);
const hootsuite = smallest(hootsuiteQuotes);
const cost = ({ plan, monthly, yearly }) => `${yearly} (${plan}, ${monthly} monthly)`;
const row = (who, accounts, people) => [who, cost(buffer(accounts, people)), cost(hootsuite(accounts, people))];

export function page(esc, { accountsPath, price, trialShort, allPlans, tiers, photos }) {
  return {
    ...guide,
    title: 'Buffer vs Hootsuite: UK prices compared | Kanosena',
    description: 'Buffer vs Hootsuite for a small UK business: what each costs in pounds with VAT for 3, 5 and 10 accounts, what you get, and who should choose which.',
    heroContent: hero(esc, {
      h1Html: 'Buffer <span class="hl">or Hootsuite?</span>',
      lede: `If you run your business alone, choose Buffer. Five accounts cost about ${buffer(5, 1).yearly} a month, against ${hootsuite(5, 1).yearly} on Hootsuite. Hootsuite suits a team that answers a lot of messages: three people pay about ${hootsuite(5, 3).yearly} for those accounts, against ${buffer(5, 3).yearly} on Buffer.`,
      ctas: `<a class="btn btn-butter" href="#prices">Compare the prices</a>
        <a class="btn btn-ghost" href="#features">Compare what you get</a>`,
      small: `With VAT, paying for a year. Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['Working alone', 'Buffer', `${buffer(5, 1).yearly} a month for 5 accounts`],
      ['A team with a busy inbox', 'Hootsuite', `${hootsuite(5, 3).yearly} a month for 3 people`],
    ]),
    body: `<section id="prices">
    <div class="wrap">
      <div class="section-head">
        <h2>The same accounts, <span class="hl">both prices</span></h2>
        <p>Buffer charges for each account. Hootsuite charges for each person. The big figure is a month’s cost when you pay for a year. The small one is paying month by month.</p>
      </div>
      ${table(esc, 'Buffer and Hootsuite a month in pounds, including VAT, paying for a year', ['You have', 'Buffer', 'Hootsuite'], [
        row('1 person, 3 accounts', 3, 1),
        row('1 person, 5 accounts', 5, 1),
        row('1 person, 10 accounts', 10, 1),
        row('3 people, 5 accounts', 5, 3),
        row('3 people, 10 accounts', 10, 3),
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.buffer, SOURCES.bufferVat, HOOTSUITE.plans, HOOTSUITE.pounds, HOOTSUITE.standard, HOOTSUITE.monthly, HOOTSUITE.billing, SOURCES.hmrc])}. Each is the smallest paid plan that fits. Buffer bills in dollars, so we used HMRC’s January 2027 rate of $${RATES.$} to the pound. Hootsuite shows UK visitors pounds, but we could only open its dollar page. Its yearly price for Essentials is the one another UK tool, Postra, saw this month. For Standard it’s from a UK review in August. The monthly ones are converted from dollars. See <a href="${BUFFER_GUIDE}">what Buffer costs</a> and <a href="${hootsuiteGuide.path}">what Hootsuite costs</a> for every plan.</p>
    </div>
  </section>

  <section id="features">
    <div class="wrap">
      <div class="section-head">
        <h2>What you get <span class="hl">for it</span></h2>
        <p>Taken from each company’s own pages. We haven’t tested the two against each other.</p>
      </div>
      ${table(esc, 'Buffer and Hootsuite side by side', ['What', 'Buffer', 'Hootsuite'], [
        ['Free plan', 'Yes. 3 accounts, with 10 posts waiting on each', 'No'],
        ['Free trial', '14 days. If you don’t add payment details, you move to the free plan', '14 days. You’re charged at the end unless you cancel'],
        ['People', '1 on Free and Essentials. Unlimited on Team', '1 on Essentials. On other plans you pay for each one'],
        ['Posts to', 'Facebook, Instagram, LinkedIn, TikTok, X, YouTube Shorts, Pinterest, Threads, Bluesky, Mastodon, Substack Notes and Google Business Profile', 'Facebook, Instagram, LinkedIn, TikTok, X, YouTube, Pinterest, Threads and Bluesky. Google Business Profile needs a separate free app, which can’t schedule'],
        ['Inbox', 'Comments, on every plan including Free, but not for every network', 'Comments and private messages, from Standard up. None on Essentials'],
        ['Statistics', '30 days on Free. Two years, with reports to download, on paid plans. Not every network has statistics, so check yours first', 'Ready-made reports and comparisons with competitors on every plan. Download reports or build your own from Professional'],
        ['Checking posts before they go out', 'On Team', 'On Advanced'],
        ['Adverts, and searching for mentions of you', 'Neither', 'Adverts on every plan. Searching from Standard, where a search looks back 7 days'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.buffer, SOURCES.bufferNetworks, SOURCES.bufferVs, HOOTSUITE.plans, SOURCES.networks, SOURCES.google])}.</p>
    </div>
  </section>

  <section id="buffer">
    <div class="wrap">
      <div class="section-head">
        <h2>Choose <span class="hl">Buffer</span> if</h2>
      </div>
      <ul class="helps">
        <li><b>You have a handful of accounts</b><span>You only pay for the ones you connect, and the free plan may be enough for three.</span></li>
        <li><b>Someone helps you now and then</b><span>Team costs more for each account, but there’s no limit on people. A colleague or a Saturday helper won’t add to the bill.</span></li>
        <li><b>You post to your Google profile</b><span>Buffer schedules posts to Google Business Profile along with your other accounts.</span></li>
      </ul>
    </div>
  </section>

  <section id="hootsuite">
    <div class="wrap">
      <div class="section-head">
        <h2>Choose <span class="hl">Hootsuite</span> if</h2>
      </div>
      <ul class="helps">
        <li><b>Private messages pile up</b><span>From Standard, messages and comments arrive in one place, with saved replies. Buffer’s inbox is for comments.</span></li>
        <li><b>You run adverts too</b><span>You can publish and measure adverts on Facebook, Instagram, LinkedIn and X next to your ordinary posts.</span></li>
        <li><b>You need to know what’s being said</b><span>Standard and above search for mentions of your business and your competitors.</span></li>
      </ul>
    </div>
  </section>

  <section id="neither" class="band butter">
    <div class="wrap split">
      <h2>Or neither</h2>
      <div class="say">
      <p>If you only use Facebook and Instagram, start with Meta Business Suite. It schedules posts to both and it’s free. Our guide shows <a href="${BASICS_PATH}schedule-facebook-and-instagram-posts/">how to schedule posts with it</a>.</p>
      <p>${paidCalendar(photos)}, from ${esc(price)} a month with no VAT added.${allPlans ? ` Team, at ${esc(tiers[1][2])} a month, covers ${tiers[1][1]} accounts and lets you add team members.` : ''} ${esc(trialShort)}</p>
      <p>Kanosena has no inbox, and new accounts can’t connect LinkedIn, TikTok, YouTube, Pinterest, Threads or Google Business Profile. You can send up to 100 posts a month to X, counting replies, without links for now. If you need any of those, or more from X, Buffer or Hootsuite is the better choice. For Google Business Profile, choose Buffer.</p>
      <p>On price alone, Buffer, Later and Metricool can all cost less than we do for up to five accounts, and for six if you work alone. See <a href="${PRICES_PATH}">all of them side by side</a>, check <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      <p class="fine">Source: ${sourceList(esc, [SOURCES.meta])}.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Is Buffer cheaper than Hootsuite?', `Yes, for every size of business in our table. The gap is widest for teams: three people with five accounts pay about ${buffer(5, 3).yearly} a month on Buffer and ${hootsuite(5, 3).yearly} on Hootsuite, with VAT, paying for a year.`],
    ['Is Hootsuite better than Buffer?', 'It does more: private messages, adverts and watching for mentions. If you wouldn’t use those, you’d be paying for them anyway.'],
    ['Do Buffer and Hootsuite charge VAT in the UK?', 'Yes, both add it to the listed price. Both should leave it off if you give them a UK VAT number.'],
    ['Can I move my scheduled posts from Hootsuite to Buffer?', 'We didn’t find a way to on the pages we read. Copy out the words, pictures and times first, then take each post out of the old tool as you add it to the new one, so nothing goes out twice.'],
  ])}`,
  };
}
