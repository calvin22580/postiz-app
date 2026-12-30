// OURS (2026-12-27): What Metricool costs in the UK (/guides/metricool-pricing-uk/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, table } from '../basics.mjs';
import { FREE_PATH, PRICES_PATH, RATES, inPounds, prices } from '../compare.mjs';
import { paidCalendar } from '../company.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'metricool-pricing-uk/',
  name: 'What Metricool costs in the UK',
  short: 'Metricool’s plans in pounds, what the extras cost, and what the free plan leaves out.',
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
const APRIL = '01/04/2027';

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

// Metricool doesn't add VAT for UK buyers today, so its prices go into pounds without it
// (`vat: 1` in compare.mjs). WITH_VAT is what Starter would cost if the law changes.
const inEuros = (amount) => inPounds('€', amount, starter.vat);
const listed = (amount) => `${inEuros(amount)} (€${amount})`;
const WITH_VAT = inPounds('€', starter.monthly);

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
  meta: ['Meta Business Suite (Meta)', 'https://en-gb.facebook.com/business/tools/meta-business-suite'],
  buffer: ['Buffer pricing', 'https://buffer.com/pricing'],
  bufferVat: ['Buffer on VAT and currency', 'https://support.buffer.com/articles/why-was-i-charged-that-your-bill-taxes-and-vat-explained-YMilE1mo8m'],
  hmrcRates: ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'],
  hmrcBrief: ['VAT on services from abroad (HMRC, December 2026)', 'https://www.gov.uk/government/publications/revenue-and-customs-brief-17-2026-vat-reverse-charge-on-services-received-from-abroad/vat-reverse-charge-on-services-received-from-abroad'],
};

export function page(esc, { accountsPath, price, trialShort, allPlans, photos }) {
  const planRows = (name, people, options) => options.map(({ brands, monthly, yearly }) => [`${name}, up to ${brands} brands`, people, listed(monthly), listed(yearly)]);
  const buffer = (accounts) => priceOf('Buffer Essentials', `${accounts} accounts`);
  const versus = (accounts) => [['monthly', 'paying monthly'], ['yearly', 'paying for a year']].map(([when, words]) => [`${accounts} accounts, ${words}`, `${inPounds('$', buffer(accounts)[when])} ($${buffer(accounts)[when]} before VAT)`, listed(starter[when])]);

  return {
    ...guide,
    title: 'Metricool pricing in the UK: every plan in pounds',
    description: `Metricool’s Starter plan costs about ${inEuros(starter.monthly)} a month in the UK, with no VAT added. See every plan in pounds, what X adds and what the free plan leaves out.`,
    heroContent: hero(esc, {
      h1Html: 'Metricool pricing <span class="hl">in pounds</span>',
      lede: `Metricool’s smallest paid plan costs a UK buyer about ${inEuros(starter.monthly)} a month, or ${inEuros(starter.yearly)} a month if you pay for a year. No VAT is added today. It covers one person and up to five brands, and there’s a free plan for one brand.`,
      ctas: `<a class="btn btn-butter" href="#prices">See every plan</a>
        <a class="btn btn-ghost" href="#free">Will free be enough?</a>`,
      small: `Prices checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['One business, few posts', 'Free', `1 brand and ${FREE_POSTS} posts a month, without LinkedIn or X`],
      ['One person, more posts', `${inEuros(starter.monthly)} a month`, 'Starter, for up to 5 brands'],
      ['A team', `${inEuros(ADVANCED[0].monthly)} a month`, 'Advanced, for up to 15 brands'],
      ['Each X account', `${inEuros(X)} a month more`, 'On top of a paid plan'],
    ], 'Paying month by month, with no VAT added.'),
    body: `<section id="prices">
    <div class="wrap">
      <div class="section-head">
        <h2>Every plan, <span class="hl">in pounds</span></h2>
        <p>The price goes up with the number of brands, not the number of accounts. Both price columns are for one month.</p>
      </div>
      ${table(esc, 'Metricool’s plans in pounds, with no VAT added', ['Plan', 'People', 'Paying monthly', 'Paying for a year'], [
        ['Free, 1 brand', '1', '£0', '£0'],
        ...planRows('Starter', '1', STARTER),
        ...planRows('Advanced', 'Unlimited', ADVANCED),
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.people, SOURCES.vat, SOURCES.hmrcRates])}. We used HMRC’s January 2027 rate of €${RATES['€']} to the pound. Metricool lists euros and dollars, not pounds, and doesn’t say which a UK card is charged in. Dollars cost more: Starter is $${STARTER_DOLLARS}, or about ${inPounds('$', STARTER_DOLLARS, starter.vat)}. Check before you pay, as your bank may add a fee too.</p>
    </div>
  </section>

  <section id="brand">
    <div class="wrap split">
      <h2>What counts as a brand</h2>
      <div class="say">
      <p>A brand is one business, with up to one account on each network. A café with a Facebook Page, an Instagram account and a Google profile has three accounts but only one brand. It could add TikTok and still have one.</p>
      <p>A second branch with its own Google profile is a second brand, and so is a second Instagram account. Free stops at one brand, so the café would then need Starter.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.brand, SOURCES.pricing])}.</p>
      </div>
    </div>
  </section>

  <section id="free">
    <div class="wrap">
      <div class="section-head">
        <h2>What the free plan <span class="hl">leaves out</span></h2>
        <p>There’s no time limit. For most small businesses, the ${FREE_POSTS} posts will probably run out first.</p>
      </div>
      <ul class="helps">
        <li><b>${FREE_POSTS} posts a month</b><span>A post counts once for each network it goes to. If the café sends everything to all three accounts, that’s ${Math.floor(FREE_POSTS / 3)} posts a month. Paid plans have no monthly limit, within a fair use policy.</span></li>
        <li><b>No LinkedIn or X</b><span>LinkedIn comes with any paid plan. X needs a paid plan and, if you buy on the website, an extra payment.</span></li>
        <li><b>30 days of statistics</b><span>You can’t look back further or download a report. You can do both on Starter.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.free, SOURCES.pricing])}. See how it compares with <a href="${FREE_PATH}">five other free plans</a>.</p>
    </div>
  </section>

  <section id="extras">
    <div class="wrap">
      <div class="section-head">
        <h2>What the <span class="hl">extras</span> cost</h2>
        <p>Most small businesses will only need to think about X. You can’t buy extras on the free plan.</p>
      </div>
      ${table(esc, 'Metricool’s extras in pounds, with no VAT added', ['Extra', 'What it’s for', 'A month'], [
        ['X (Twitter)', 'Each X account you connect', listed(X)],
        ['Advanced Analytics', 'More detailed reports, for all your brands', `From ${listed(10)} on Starter, or ${listed(30)} on Advanced`],
        ['Flows', 'Automatic replies and messages, up to 2,500 runs a month', listed(10)],
      ], ' stacked')}
      <p>The monthly plan sold in Metricool’s phone app includes X, but you can’t add other extras to it. Metricool’s help page doesn’t give its price, so compare it in the app.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.extras, SOURCES.app, SOURCES.pricing])}. X isn’t cheaper if you pay for a year.</p>
    </div>
  </section>

  <section id="vat">
    <div class="wrap split">
      <h2>Will you pay VAT?</h2>
      <div class="say">
      <p>Not today. Metricool says it doesn’t charge VAT to customers outside the EU, and that includes the UK.</p>
      <p>That’s likely to change on ${APRIL}, if Parliament passes the law. HMRC says overseas suppliers will then have to charge UK VAT to businesses that aren’t registered for it. With 20% added, Starter would be about ${WITH_VAT} a month instead of ${inEuros(starter.monthly)}.</p>
      <p>If you’re registered for VAT, you normally account for it yourself on your VAT return. Ask your accountant if you’re not sure.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.vat, SOURCES.hmrcBrief])}.</p>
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
        <li><b>In the first 15 days</b><span>You can get your first payment back in full. Cancel the plan, then contact Metricool and say you want to withdraw.</span></li>
        <li><b>After that</b><span>Cancel under Plan and Billing on the website. You keep the plan until the end of the month or year you’ve paid for, then move to Free. Free keeps only your oldest brand. To keep a different one, delete the others before you finish cancelling. Renewals are automatic and aren’t refunded.</span></li>
        <li><b>Before you delete your account</b><span>Cancel the plan first. Metricool warns that deleting the account doesn’t stop the payments.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.terms, SOURCES.refunds, SOURCES.manage, SOURCES.app])}. If you bought the plan in the phone app, you cancel and ask for refunds through Apple or Google.</p>
    </div>
  </section>

  <section id="buffer">
    <div class="wrap">
      <div class="section-head">
        <h2>Metricool <span class="hl">or Buffer?</span></h2>
        <p>They cost about the same for three accounts. Buffer costs less for one or two, and Metricool costs less for four or more.</p>
      </div>
      ${table(esc, 'What you’d pay a month today, in pounds', ['Your business', 'Buffer Essentials', 'Metricool Starter'], [...versus(3), ...versus(5)], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.buffer, SOURCES.bufferVat, SOURCES.pricing, SOURCES.vat, SOURCES.hmrcRates])}. For one person, with one account on each network and no X. Buffer’s prices include 20% VAT, which it adds unless you give it a VAT number. Dollars are at $${RATES.$} to the pound.</p>
      <p class="fine">X changes the sums, because Buffer doesn’t charge more for it. If X is one of your accounts, Metricool is ${inEuros(starter.monthly + X)} a month. Buffer is still ${inPounds('$', buffer(3).monthly)} for three accounts or ${inPounds('$', buffer(5).monthly)} for five.</p>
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
        <li><b>Look at Buffer</b><span>You have one or two accounts, or three or four with X among them. Its free plan covers three.</span></li>
        <li><b>Look at Meta Business Suite</b><span>You only use Facebook and Instagram. It’s free and made by Meta.</span></li>
        <li><b>Think twice about Advanced</b><span>You only want to add one colleague. You’d go from ${inEuros(starter.monthly)} to ${inEuros(ADVANCED[0].monthly)} a month, and pay for room for ${ADVANCED[0].brands} brands.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.buffer, SOURCES.meta])}. Our guide to <a href="${PRICES_PATH}">Hootsuite and Buffer alternatives</a> has more tools with UK prices.</p>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>${paidCalendar(photos)}. On price alone, Buffer, Later and Metricool can all cost less than we do for up to five accounts, and for six if you work alone. Our plans start ${allPlans ? 'from' : 'at'} ${esc(price)} a month, with no VAT added.</p>
      <p>New accounts can’t connect Google Business Profile, LinkedIn or TikTok, so the café on this page would be better off with Metricool or Buffer. You can send up to 100 posts a month to X, counting replies, without links for now. We don’t have a free plan or an inbox for replies either.</p>
      <p>We could suit you if you post to Facebook and Instagram and want prices in pounds. ${esc(trialShort)} Check <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Is Metricool free?', `Yes, there’s a free plan with no time limit. It covers one brand and publishes up to ${FREE_POSTS} posts a month, but not to LinkedIn or X.`],
    ['How much is Metricool for a year?', `Starter for five brands is €${starter.yearly * 12} for the year, or about ${inEuros(starter.yearly * 12)}. That’s ${inEuros((starter.monthly - starter.yearly) * 12)} less than paying each month.`],
    ['Can two people use one Metricool account?', 'Only Advanced and Custom let you add team members. Free and Starter are for one person.'],
    ['Does Metricool work with Google Business Profile?', 'Yes, on every plan, including the free one. Each location needs its own brand.'],
  ])}`,
  };
}
