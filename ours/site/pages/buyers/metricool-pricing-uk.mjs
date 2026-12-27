// OURS (2026-12-27): What Metricool costs in the UK (/guides/metricool-pricing-uk/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, table } from '../basics.mjs';
import { FREE_PATH, PRICES_PATH, RATES, inPounds, prices } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'metricool-pricing-uk/',
  name: 'What Metricool costs in the UK',
  short: 'Metricool’s plans in pounds, what the extras add, and what the free plan leaves out.',
};

const priceOf = (tool, covers) => prices.find((p) => p.tool === tool && p.covers.startsWith(covers));

// List prices in euros before tax, a month. `yearly` is the monthly price when you pay for a year.
const starter = priceOf('Metricool Starter', 'Up to 5');
const STARTER = [
  { brands: 5, monthly: starter.monthly, yearly: starter.yearly },
  { brands: 10, monthly: 37, yearly: 29 },
];
const ADVANCED = [
  { brands: 15, monthly: 54, yearly: 43 },
  { brands: 25, monthly: 87, yearly: 69 },
  { brands: 50, monthly: 172, yearly: 130 },
];
// Metricool shows dollar prices too. This is Starter for 5 brands, paid monthly.
const STARTER_DOLLARS = 25;
const X = 10;
const FREE_POSTS = 20;
const APRIL = '1 April 2027';

// A brand holds one account on each of these. X isn't here because it costs extra.
const NETWORKS = ['Facebook', 'Instagram', 'Threads', 'Bluesky', 'LinkedIn', 'Pinterest', 'TikTok', 'YouTube', 'Google Business Profile'];
const smallest = (options, accounts) => {
  const found = options.find(({ brands }) => brands * NETWORKS.length >= accounts);
  return found ? { monthly: found.monthly, yearly: found.yearly } : null;
};
const NOTE = 'Counts one account on each network as one brand. More than one account on a network needs more brands, and X costs extra.';

// What each paid plan costs before tax, for the price calculator: the monthly
// price and the monthly price when you pay for a year, or null when the plan
// doesn't stretch to that many accounts or people.
export const quotes = [
  { tool: 'Metricool', plan: 'Starter', currency: '€', addsVat: false, sets: NETWORKS.length, xEach: X, note: NOTE, quote: (accounts, people) => (people > 1 ? null : smallest(STARTER, accounts)) },
  { tool: 'Metricool', plan: 'Advanced', currency: '€', addsVat: false, sets: NETWORKS.length, xEach: X, note: NOTE, quote: (accounts) => smallest(ADVANCED, accounts) },
];

const listed = (currency, amount) => `${inPounds(currency, amount)} (${currency}${amount} before VAT)`;
const from = (amount) => `${inPounds('€', amount)} (from €${amount} before VAT)`;
const withoutVat = (currency, amount) => '£' + Math.round(amount / RATES[currency]);

const HELP = 'https://help.metricool.com/';
const SOURCES = {
  pricing: ['Metricool pricing', 'https://metricool.com/pricing/'],
  free: ['Metricool’s free plan', HELP + 'main-differences-between-free-and-paid-plans-bl0v9'],
  brand: ['What a brand is (Metricool)', HELP + 'whats-a-brand-in-metricool-and-how-does-it-work-5l78b'],
  people: ['Who can have team members (Metricool)', HELP + 'user-management-organizations-in-metricool-xe1p1'],
  extras: ['Metricool’s add-ons', HELP + 'metricool-add-ons-whats-available-and-how-theyre-billed-jscss'],
  app: ['The plan sold in Metricool’s app', HELP + 'starter-mobile-5-subscribing-from-the-app-wd7w8'],
  vat: ['Metricool on VAT', HELP + 'why-am-i-being-charged-vat-on-my-invoice-1t57v'],
  refunds: ['Metricool’s refund policy', HELP + 'metricool-refund-policy-0lrpo'],
  manage: ['Changing or cancelling a plan (Metricool)', HELP + 'how-to-manage-my-plan-in-metricool-uhija'],
  terms: ['Metricool’s terms', 'https://metricool.com/legal-terms/'],
  buffer: ['Buffer pricing', 'https://buffer.com/pricing'],
  bufferVat: ['Buffer on VAT and currency', 'https://support.buffer.com/articles/why-was-i-charged-that-your-bill-taxes-and-vat-explained-YMilE1mo8m'],
  hmrcRates: ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'],
  hmrcBrief: ['VAT on services from abroad (HMRC, December 2026)', 'https://www.gov.uk/government/publications/revenue-and-customs-brief-17-2026-vat-reverse-charge-on-services-received-from-abroad/vat-reverse-charge-on-services-received-from-abroad'],
};

export function page(esc, { accountsPath, price, trialShort, allPlans }) {
  const planRows = (name, people, options) => options.map(({ brands, monthly, yearly }) => [`${name}, up to ${brands} brands`, people, listed('€', monthly), listed('€', yearly)]);
  const buffer = (accounts) => priceOf('Buffer Essentials', `${accounts} accounts`);
  const versus = (accounts) => [['monthly', 'paying monthly'], ['yearly', 'paying for a year']].map(([when, words]) => [`${accounts} accounts, ${words}`, listed('$', buffer(accounts)[when]), listed('€', starter[when])]);

  return {
    ...guide,
    title: 'Metricool pricing in the UK: every plan in pounds',
    description: `Metricool pricing in pounds with VAT: Starter from ${inPounds('€', starter.monthly)} a month, Advanced for teams, what X costs extra and what the free plan leaves out.`,
    heroContent: hero(esc, {
      h1Html: 'Metricool pricing <span class="hl">in pounds</span>',
      lede: `Metricool’s smallest paid plan costs about ${inPounds('€', starter.monthly)} a month with VAT, or ${inPounds('€', starter.yearly)} a month if you pay for a year. It covers one person and up to five brands. There’s a free plan for one brand.`,
      ctas: `<a class="btn btn-butter" href="#prices">See every plan</a>
        <a class="btn btn-ghost" href="#free">Will free be enough?</a>`,
      small: `Prices checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['One business, few posts', 'Free', `1 brand and ${FREE_POSTS} posts a month, without LinkedIn or X`],
      ['One person, more posts', `${inPounds('€', starter.monthly)} a month`, 'Starter, for up to 5 brands'],
      ['A team', `${inPounds('€', ADVANCED[0].monthly)} a month`, 'Advanced, for up to 15 brands'],
      ['Each X account', `${inPounds('€', X)} a month more`, 'On top of a paid plan'],
    ], 'With 20% VAT, paying month by month. You may not be charged VAT before April.'),
    body: `<section id="prices">
    <div class="wrap">
      <div class="section-head">
        <h2>Every plan, <span class="hl">with VAT</span></h2>
        <p>The price goes up with the number of brands, not the number of accounts. Both price columns are for one month.</p>
      </div>
      ${table(esc, 'Metricool’s plans in pounds, including VAT', ['Plan', 'People', 'Paying monthly', 'Paying for a year'], [
        ['Free, 1 brand', '1', '£0', '£0'],
        ...planRows('Starter', '1', STARTER),
        ...planRows('Advanced', 'Unlimited', ADVANCED),
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.people, SOURCES.hmrcRates])}. Bigger Custom plans are priced on request. We used HMRC’s January 2027 rate of €${RATES['€']} to the pound, added 20% VAT and rounded to the nearest pound.</p>
      <p class="fine">Metricool lists euros and dollars, not pounds, and the dollar prices are higher. Starter is $${STARTER_DOLLARS} a month, or about ${inPounds('$', STARTER_DOLLARS)} with VAT. The pricing page doesn’t say which currency a UK card is charged in, so check before you pay. Your bank may add a fee.</p>
    </div>
  </section>

  <section id="brand">
    <div class="wrap split">
      <h2>What counts as a brand</h2>
      <div class="say">
      <p>A brand is one business, with up to one account on each network. Take a café with one Facebook Page, one Instagram account and one Google profile. That’s three accounts but only one brand, so it could use the free plan. It could add TikTok or Pinterest and still have one brand.</p>
      <p>If the café opens a second branch with its own Google profile, that’s a second brand. A second Instagram account would be too. Free stops at one brand, so the café would then need Starter, which has room for five.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.brand, SOURCES.pricing])}.</p>
      </div>
    </div>
  </section>

  <section id="free">
    <div class="wrap">
      <div class="section-head">
        <h2>What the free plan <span class="hl">leaves out</span></h2>
        <p>You can stay on it for as long as you like. For most small businesses, the ${FREE_POSTS} posts will probably run out first.</p>
      </div>
      <ul class="helps">
        <li><b>${FREE_POSTS} posts a month</b><span>A post counts once for each network it goes to. If the café sends everything to all three accounts, that’s ${Math.floor(FREE_POSTS / 3)} posts a month. Paid plans have no monthly limit, within a fair use policy.</span></li>
        <li><b>No LinkedIn or X</b><span>LinkedIn comes with any paid plan. X needs a paid plan and an extra payment.</span></li>
        <li><b>30 days of statistics</b><span>You can’t look back at last summer, or download a report. Starter has no limit on how far back you can see.</span></li>
        <li><b>One person</b><span>Starter is for one person too. You need Advanced to add your team.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.free, SOURCES.pricing, SOURCES.people])}. See how it compares with <a href="${FREE_PATH}">five other free plans</a>.</p>
    </div>
  </section>

  <section id="extras">
    <div class="wrap">
      <div class="section-head">
        <h2>What the <span class="hl">extras</span> cost</h2>
        <p>Most small businesses will only need to think about X. You can’t buy extras on the free plan.</p>
      </div>
      ${table(esc, 'Metricool’s extras in pounds, including VAT', ['Extra', 'What it’s for', 'A month'], [
        ['X (Twitter)', 'Each X account you connect', listed('€', X)],
        ['Advanced Analytics on Starter', 'More detailed reports, for all your brands', from(10)],
        ['Advanced Analytics on Advanced', 'The same, on the bigger plan', from(30)],
        ['Flows', 'Automatic replies and messages, up to 2,500 runs a month', listed('€', 10)],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.extras, SOURCES.pricing, SOURCES.app])}. X isn’t cheaper if you pay for a year. There’s also a monthly plan sold only inside Metricool’s phone app. It covers five brands and includes X, but you’ll need to open the app to see its price.</p>
    </div>
  </section>

  <section id="vat">
    <div class="wrap split">
      <h2>Will you pay VAT?</h2>
      <div class="say">
      <p>Perhaps not until April. Metricool’s prices leave out VAT, and its help page says it doesn’t charge VAT to customers outside the EU. That includes the UK. On that basis, Starter would be about ${withoutVat('€', starter.monthly)} a month today, not ${inPounds('€', starter.monthly)}.</p>
      <p>HMRC plans to change the rules from ${APRIL}, if Parliament passes the law. It tells businesses that aren’t registered for VAT to expect overseas suppliers to charge it from then. That’s why our prices include it.</p>
      <p>If you’re registered for VAT, you normally account for it yourself on your VAT return, so compare the prices before VAT. Ask your accountant if you’re not sure. Metricool shows the tax before you pay.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.vat, SOURCES.pricing, SOURCES.hmrcBrief])}.</p>
      </div>
    </div>
  </section>

  <section id="cancel">
    <div class="wrap">
      <div class="section-head">
        <h2>Cancelling and <span class="hl">refunds</span></h2>
        <p>You can cancel at any time, but you only get money back in the first 15 days.</p>
      </div>
      <ul class="helps">
        <li><b>In the first 15 days</b><span>You can ask for a full refund within 15 calendar days of your first payment. Cancel the plan, then contact Metricool and say you want to withdraw. Extras count too, the first time you buy them.</span></li>
        <li><b>After that</b><span>Cancel under Plan and Billing on the website. You keep the plan until the end of the month or year you’ve paid for, then move to Free. There’s no refund for the time left, even on a yearly plan.</span></li>
        <li><b>When it renews</b><span>Plans renew automatically and renewals aren’t refunded, so put the date in your diary. If the price is going up, Metricool’s terms promise at least 15 days’ notice.</span></li>
        <li><b>Before you delete your account</b><span>Cancel the plan first. Metricool warns that deleting the account doesn’t stop the payments.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.terms, SOURCES.refunds, SOURCES.manage])}. If you bought the plan in the phone app, you cancel and ask for refunds through Apple or Google.</p>
    </div>
  </section>

  <section id="buffer">
    <div class="wrap">
      <div class="section-head">
        <h2>Metricool <span class="hl">or Buffer?</span></h2>
        <p>Buffer charges for each account. Metricool charges for brands. With VAT, Buffer costs less for three accounts and Metricool costs less for five.</p>
      </div>
      ${table(esc, 'Buffer and Metricool a month in pounds, including VAT', ['Your business', 'Buffer Essentials', 'Metricool Starter'], [...versus(3), ...versus(5)], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.buffer, SOURCES.bufferVat, SOURCES.pricing, SOURCES.hmrcRates])}. For one person, with one account on each network and no X. Dollars are converted at $${RATES.$} to the pound. Buffer adds UK VAT now unless you give it a VAT number. If Metricool doesn’t charge you VAT yet, the two cost about the same for three accounts.</p>
      <p class="fine">Buffer’s free plan also covers three accounts. It has no monthly limit, but only 10 posts can be waiting on each account at a time. If X is one of your five, Metricool comes to ${inPounds('€', starter.monthly + X)} a month and Buffer stays at ${inPounds('$', buffer(5).monthly)}.</p>
    </div>
  </section>

  <section id="choose">
    <div class="wrap">
      <div class="section-head">
        <h2>Who it <span class="hl">suits</span></h2>
        <p>We haven’t tested Metricool. This is based on its published prices and limits.</p>
      </div>
      <ul class="helps">
        <li><b>Choose Metricool</b><span>You’re on four or more networks, or you run two to five small businesses or branches on your own. The price stays the same as you fill them up.</span></li>
        <li><b>Look at Buffer</b><span>You have one to three accounts, or X matters to you. Start with its free plan.</span></li>
        <li><b>Look at Meta Business Suite</b><span>You only use Facebook and Instagram. It’s free and made by Meta.</span></li>
        <li><b>Think twice about Advanced</b><span>You’re a single business that only wants to add one colleague. The step from Starter is ${inPounds('€', starter.monthly)} to ${inPounds('€', ADVANCED[0].monthly)} a month, and you’d be paying for room for ${ADVANCED[0].brands} brands.</span></li>
      </ul>
      <p class="fine">Our guide to <a href="${PRICES_PATH}">Hootsuite and Buffer alternatives</a> has more tools with UK prices, and our <a href="${FREE_PATH}">free schedulers guide</a> covers Meta Business Suite.</p>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>Kanosena is a paid calendar for posts you write yourself. On price alone, Buffer, Later and Metricool can all cost less than we do for up to five accounts. Our plans start ${allPlans ? 'from' : 'at'} ${esc(price)} a month, with no VAT added.</p>
      <p>New accounts can’t connect Google Business Profile, LinkedIn, TikTok or X, so the café on this page would be better off with Metricool or Buffer. We don’t have a free plan or an inbox for replies either.</p>
      <p>We could suit you if you post to Facebook and Instagram and want prices in pounds. ${esc(trialShort)} Check <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Is Metricool free?', `Yes, there’s a free plan with no time limit. It covers one brand and publishes up to ${FREE_POSTS} posts a month, but not to LinkedIn or X.`],
    ['How much is Metricool for a year?', `Starter for five brands is €${starter.yearly * 12} for the year before VAT, or about ${inPounds('€', starter.yearly * 12)} with it. That’s ${inPounds('€', (starter.monthly - starter.yearly) * 12)} less than paying each month.`],
    ['Can two people use one Metricool account?', 'Only Advanced and Custom let you add team members. Free and Starter are for one person.'],
    ['What is a good alternative to Metricool?', 'Buffer, if you have up to three accounts or need X. Meta Business Suite is free if you only use Facebook and Instagram.'],
    ['Does Metricool work with Google Business Profile?', 'Yes, on every plan, including the free one. Each location needs its own brand.'],
  ])}`,
  };
}
