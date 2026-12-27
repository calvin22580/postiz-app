// OURS (2026-12-27): What Buffer costs in the UK (/guides/buffer-pricing-uk/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, table } from '../basics.mjs';
import { FREE_PATH, PRICES_PATH, RATES, inPounds } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'buffer-pricing-uk/',
  name: 'Buffer pricing in the UK',
  short: 'What you’d pay in pounds with VAT for 1 to 10 accounts, and when the free plan is enough.',
};

// Buffer's price for each channel in US dollars before tax, by the month and by
// the year. The rate drops after the 10th, 25th and 50th channel, and only the
// channels past each step get the lower one.
const STEPS = [
  { upTo: 10, Essentials: [6, 60], Team: [12, 120] },
  { upTo: 25, Essentials: [4, 40], Team: [4, 40] },
  { upTo: 50, Essentials: [3, 30], Team: [3, 30] },
  { upTo: Infinity, Essentials: [1, 20], Team: [2, 20] },
];
const total = (plan, accounts, column) => STEPS.reduce((sum, { upTo, [plan]: rate }, i) => {
  const from = i ? STEPS[i - 1].upTo : 0;
  return sum + Math.max(0, Math.min(accounts, upTo) - from) * rate[column];
}, 0);
const byMonth = (plan, accounts) => total(plan, accounts, 0);
const byYear = (plan, accounts) => total(plan, accounts, 1);

// What each paid plan costs before tax, for the price calculator: the monthly
// price and the monthly price when you pay for a year, or null when the plan
// doesn't stretch to that many accounts or people.
const quote = (plan) => (accounts) => ({ monthly: byMonth(plan, accounts), yearly: byYear(plan, accounts) / 12 });
export const quotes = [
  { tool: 'Buffer', plan: 'Essentials', currency: '$', addsVat: true, note: 'For one person', quote: (accounts, people) => (people > 1 ? null : quote('Essentials')(accounts)) },
  { tool: 'Buffer', plan: 'Team', currency: '$', addsVat: true, note: 'For any number of people', quote: quote('Team') },
];

const commas = (amount) => amount.toLocaleString('en-GB');
const pounds = (dollars) => '£' + commas(Number(inPounds('$', dollars).slice(1)));
const listed = (dollars) => `${pounds(dollars)} ($${commas(dollars)} before VAT)`;
const priceRows = (plan) => [1, 2, 3, 5, 8, 10].map((accounts) => [
  accounts === 1 ? '1 account' : `${accounts} accounts`,
  listed(byMonth(plan, accounts)),
  listed(byYear(plan, accounts) / 12),
  listed(byYear(plan, accounts)),
]);
const PRICE_HEAD = ['Accounts', 'Paying monthly', 'Paying yearly', 'Yearly bill'];

const SOURCES = {
  pricing: ['Buffer pricing', 'https://buffer.com/pricing'],
  steps: ['Buffer’s price for each channel', 'https://support.buffer.com/articles/buffer-pricing-and-features-6pJrOPuzIt'],
  free: ['What the Free plan includes', 'https://support.buffer.com/articles/what-happens-when-you-downgrade-to-the-free-plan-s6ayRdRtQ6'],
  channels: ['What counts as a channel', 'https://support.buffer.com/articles/adding-or-removing-a-channel-slot-from-buffer-eSVVNj3lui'],
  connect: ['Accounts Buffer can connect', 'https://support.buffer.com/articles/connecting-your-channels-to-buffer-HvWLgAJvL9'],
  bill: ['Buffer on bills, VAT and currency', 'https://support.buffer.com/articles/why-was-i-charged-that-your-bill-taxes-and-vat-explained-YMilE1mo8m'],
  cancel: ['How to cancel Buffer', 'https://support.buffer.com/articles/how-to-cancel-your-subscription-or-delete-your-account-r8sTTNZuVW'],
  phone: ['Buffer plans bought in the phone app', 'https://support.buffer.com/articles/managing-subscriptions-from-the-app-or-google-play-store-gblUuuMjGx'],
  refund: ['Buffer’s refund policy', 'https://support.buffer.com/articles/refund-policy-d1GbglDfJa'],
  charity: ['Buffer’s charity discount', 'https://support.buffer.com/articles/buffers-nonprofit-discount-5DWYhyusYn'],
  hmrc: ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'],
  reverse: ['VAT on services from abroad (GOV.UK)', 'https://www.gov.uk/vat-on-services-from-abroad'],
};

export function page(esc, { accountsPath, price, trialShort, allPlans, tiers }) {
  const ourTeam = tiers.find(([name]) => name === 'Team');
  return {
    ...guide,
    title: 'Buffer pricing UK: what it costs in pounds | Kanosena',
    description: 'Buffer pricing in pounds with VAT for 1 to 10 accounts, monthly and yearly, what the free plan gives you, and how cancelling and refunds work.',
    heroContent: hero(esc, {
      h1Html: 'Buffer pricing in the UK, <span class="hl">in pounds</span>',
      lede: `Buffer costs about ${pounds(byMonth('Essentials', 1))} a month with VAT for each account you connect, if you work alone. With two or more people it’s about ${pounds(byMonth('Team', 1))} an account. Up to three accounts can be free.`,
      ctas: `<a class="btn btn-butter" href="#prices">See the prices</a>
        <a class="btn btn-ghost" href="#free">Is free enough?</a>`,
      small: `Prices checked on ${CHECKED}. We make Kanosena, which also schedules posts, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['Free', '£0', 'One person, up to 3 accounts'],
      ['Essentials', `${pounds(byMonth('Essentials', 3))} a month`, 'One person, 3 accounts'],
      ['Team', `${pounds(byMonth('Team', 3))} a month`, 'Any number of people, 3 accounts'],
    ]),
    body: `<section id="prices">
    <div class="wrap">
      <div class="section-head">
        <h2>Essentials, for <span class="hl">one person</span></h2>
        <p>There’s no limit on accounts, and you pay for each one. These prices include 20% VAT. Paying yearly shows what it works out at a month, and the yearly bill is what you pay in one go.</p>
      </div>
      ${table(esc, 'Buffer Essentials in pounds, including VAT', PRICE_HEAD, priceRows('Essentials'), ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.steps, SOURCES.hmrc])}. Buffer lists its prices in US dollars. We used HMRC’s January 2027 rate of $${RATES.$} to the pound, added VAT and rounded each total to the nearest pound. Your bank’s rate will differ.</p>
    </div>
  </section>

  <section id="team">
    <div class="wrap">
      <div class="section-head">
        <h2>Team, for <span class="hl">two or more</span></h2>
        <p>Adding a second person doubles the bill for up to 10 accounts. After that you can add as many people as you like for the same price. You can also check posts before they go out and choose who uses which account.</p>
      </div>
      ${table(esc, 'Buffer Team in pounds, including VAT', PRICE_HEAD, priceRows('Team'), ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.steps, SOURCES.hmrc])}. Worked out the same way. Buffer says paying yearly saves 20%, but its own prices work out at two months free, which is about ${Math.round((1 - byYear('Team', 1) / (byMonth('Team', 1) * 12)) * 100)}%.</p>
    </div>
  </section>

  <section id="more">
    <div class="wrap split">
      <h2>More than 10 accounts</h2>
      <div class="say">
        <p>The price drops after the tenth. Accounts 11 to 25 are $4 a month each before VAT, and 26 to 50 are $3, on either plan. The first 10 stay at the full price.</p>
        <p>So 15 accounts cost ${pounds(byMonth('Essentials', 15))} a month on Essentials or ${pounds(byMonth('Team', 15))} on Team, with VAT. For 30, it’s ${pounds(byMonth('Essentials', 30))} or ${pounds(byMonth('Team', 30))}.</p>
        <p class="fine">Source: ${sourceList(esc, [SOURCES.steps])}.</p>
      </div>
    </div>
  </section>

  <section id="channel">
    <div class="wrap">
      <div class="section-head">
        <h2>What counts as <span class="hl">a channel</span></h2>
        <p>Buffer calls each account a channel. Count accounts, not networks, before you look at the price.</p>
      </div>
      <ul class="helps">
        <li><b>Facebook and Instagram</b><span>Your Page is one channel and your Instagram account is another, even if they’re linked. That’s two.</span></li>
        <li><b>LinkedIn</b><span>Your company page and your own profile count separately. That’s two more.</span></li>
        <li><b>A second shop</b><span>If it has its own Page and Instagram account, add another two.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.channels, SOURCES.connect])}. You can’t connect a personal Facebook profile.</p>
    </div>
  </section>

  <section id="free">
    <div class="wrap">
      <div class="section-head">
        <h2>Is the free plan <span class="hl">enough?</span></h2>
        <p>For one person with up to three accounts, often yes. It has no end date. Here’s what tends to run out.</p>
      </div>
      <ul class="helps">
        <li><b>Posts waiting</b><span>You can have 10 lined up on each account, and a space frees up when one goes out. At three posts a week, 10 lasts a little over three weeks.</span></li>
        <li><b>People</b><span>It’s for one person. If someone else needs to help, you’ll need Team, not Essentials.</span></li>
        <li><b>Statistics</b><span>You see the last 30 days. The paid plans go back two years, so pay if you want to compare this Christmas with last.</span></li>
        <li><b>A fourth account</b><span>You then pay for all four, not just the extra one. On Essentials that’s ${pounds(byMonth('Essentials', 4))} a month with VAT.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.free])}. See how it compares with <a href="${FREE_PATH}">five other free schedulers</a>.</p>
    </div>
  </section>

  <section id="vat">
    <div class="wrap split">
      <h2>VAT and paying in dollars</h2>
      <div class="say">
        <p>Buffer bills everyone in US dollars, so the amount in pounds moves a little each month. Your bank does the conversion and may charge a fee for it.</p>
        <p><b>Not registered for VAT?</b> Buffer adds 20% to the price on its site, and you can’t claim it back.</p>
        <p><b>Registered?</b> Enter your VAT number when you pay and Buffer leaves VAT off the bill. Five accounts on Essentials come to about £${Math.round(byMonth('Essentials', 5) / RATES.$)} a month instead of ${pounds(byMonth('Essentials', 5))}. You then put the VAT on your own VAT Return, under what’s called the reverse charge. It usually cancels out, unless some of what you sell is exempt from VAT.</p>
        <p class="fine">Sources: ${sourceList(esc, [SOURCES.bill, SOURCES.reverse])}. General information, not tax advice.</p>
      </div>
    </div>
  </section>

  <section id="leaving">
    <div class="wrap">
      <div class="section-head">
        <h2>Cancelling, refunds <span class="hl">and discounts</span></h2>
        <p>Try it for 14 days first. The trial gives you Team, so pick Essentials afterwards if you work alone. If you don’t enter a card, you move to the free plan.</p>
      </div>
      <ul class="helps">
        <li><b>Cancelling</b><span>Do it on the Billing page. The plan runs to the end of the time you’ve paid for, then you’re on the free plan and choose three accounts to keep. If you paid in the phone app, start with Apple or Google instead.</span></li>
        <li><b>Refunds</b><span>Ask within 7 days on a monthly plan, or 30 days on a yearly one, and Buffer refunds your latest payment in full.</span></li>
        <li><b>Dropping an account</b><span>The price only falls at your next bill. On a yearly plan that could be months away, so start with the accounts you’re sure of. You can add more at any time.</span></li>
        <li><b>Charities</b><span>Buffer takes 50% off its paid plans for charities. Three accounts on Essentials would be about ${pounds(byMonth('Essentials', 3) / 2)} a month with VAT. You apply with proof, and it aims to reply within 48 hours.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.cancel, SOURCES.phone, SOURCES.refund, SOURCES.bill, SOURCES.charity, SOURCES.steps])}.</p>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Buffer or Kanosena?</h2>
      <div class="say">
        <p><b>Choose Buffer</b> if you want a free plan, work alone with a few accounts, or need LinkedIn, TikTok, Google Business Profile, X, YouTube, Pinterest or Threads. It also lets you reply to comments, which Kanosena doesn’t. On price alone, Buffer, Later and Metricool can all cost less than we do for up to five accounts.</p>
        <p>Kanosena is a paid calendar for posts you write yourself, ${allPlans ? 'from' : 'at'} ${esc(price)} a month with no VAT added. New accounts can connect Facebook Pages, Instagram business or creator accounts linked to a Page, Bluesky, Discord, Tumblr, and your own WordPress site or Listmonk server.</p>
        ${allPlans ? `<p>If those cover you, we can cost less once more people or accounts are involved. For two people sharing ${ourTeam[1]} accounts, Buffer Team is ${pounds(byMonth('Team', ourTeam[1]))} a month with VAT and Kanosena Team is ${esc(ourTeam[2])}.</p>` : ''}
        <p>${esc(trialShort)} Check <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up.</p>
        <p>To compare more tools, see <a href="${PRICES_PATH}">Hootsuite and Buffer alternatives</a> or put your own numbers in the <a href="${BASICS_PATH}social-media-tool-price-calculator/">price calculator</a>.</p>
        <p class="fine">Source for Buffer’s networks, comments and prices: ${sourceList(esc, [SOURCES.pricing])}.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Is Buffer free?', 'Yes, for one person with up to three accounts, for as long as you like. You can have 10 posts waiting on each account at a time.'],
    ['Does Buffer charge per user?', 'No, it charges for each account you connect. Essentials covers one person, and Team covers any number of people at a higher price per account.'],
    ['Can I pay for Buffer in pounds?', 'No. Buffer says every subscription is billed in US dollars, wherever you are, and that you can’t change it.'],
    ['Do I keep my three free channels if I upgrade?', 'No. On a paid plan you pay for every channel, including the ones you had for free.'],
    ['Has Buffer put its prices up?', `Buffer’s pricing page says its prices were last updated in November 2025. We last checked them on ${CHECKED}.`],
  ])}`,
  };
}
