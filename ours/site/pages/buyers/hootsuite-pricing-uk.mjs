// OURS (2026-12-27): What Hootsuite costs in the UK (/guides/hootsuite-pricing-uk/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';
import { paidCalendar } from '../company.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'hootsuite-pricing-uk/',
  name: 'What Hootsuite costs in the UK',
  short: 'Each Hootsuite plan in pounds with VAT, what the first bill comes to, and how to cancel.',
};

// List prices for one person, before tax, per month. Hootsuite shows UK visitors
// pounds, but we could only open its dollar page. So `yearly` is in pounds, as
// Postra saw it from the UK (Standard's is from a UK review in August 2026), and
// `monthly` is Hootsuite's dollar price, as Skedlark read it.
export const plans = [
  { plan: 'Essentials', yearly: 59, monthly: 99, accounts: 5, people: 1, covers: '1 person and 5 accounts' },
  { plan: 'Standard', yearly: 89, monthly: 149, accounts: 10, people: Infinity, covers: '10 accounts, priced for each person. Adds one inbox for messages and comments' },
  { plan: 'Professional', yearly: 169, monthly: 299, accounts: Infinity, people: Infinity, covers: 'Unlimited accounts, priced for each person. Adds automatic replies and custom reports' },
  { plan: 'Advanced', yearly: 349, monthly: 499, accounts: Infinity, people: Infinity, covers: 'Unlimited accounts, priced for each person. Adds approving each other’s posts' },
];

// What each paid plan costs before tax, for the price calculator: the monthly
// price and the monthly price when you pay for a year, or null when the plan
// doesn't stretch to that many accounts or people.
export const quotes = plans.map((p) => ({
  tool: 'Hootsuite',
  plan: p.plan,
  currency: '£',
  addsVat: true,
  note: 'The yearly price is in pounds, as others saw it from the UK. The monthly price is converted from dollars.',
  quote: (accounts, people) => (accounts > p.accounts || people > p.people ? null : { monthly: (p.monthly / RATES.$) * people, yearly: p.yearly * people }),
}));

export const HOOTSUITE = {
  plans: ['Hootsuite plans', 'https://www.hootsuite.com/plans'],
  pounds: ['Hootsuite’s UK prices, seen on 27/12/2026 (Postra)', 'https://postra.co.uk/postra-vs-hootsuite/'],
  standard: ['Hootsuite Standard in pounds, 17/08/2026 (UK Business Software)', 'https://ukbusinesssoftware.co.uk/hootsuite-review-uk-2026-2/'],
  monthly: ['Hootsuite’s month-by-month prices, seen on 23/12/2026 (Skedlark)', 'https://skedlark.com/compare/hootsuite-pricing/'],
  billing: ['Hootsuite’s billing questions', 'https://help.hootsuite.com/s/article/billing-FAQ'],
};
const HMRC = ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'];

const withCommas = (pounds) => pounds.replace(/\B(?=(\d{3})+$)/, ',');
const forYear = (amount) => withCommas(inPounds('£', amount * 12));

export function page(esc, { accountsPath, price, trialShort, allPlans, tiers, photos }) {
  const [essentials, standard] = plans;
  const team = (who, accounts, people) => {
    const at = plans.findIndex((p) => accounts <= p.accounts && people <= p.people);
    const { yearly, monthly } = quotes[at].quote(accounts, people);
    return [who, plans[at].plan, `${inPounds('£', yearly)} (${inPounds('£', monthly)} paying monthly)`, forYear(yearly)];
  };
  return {
    ...guide,
    title: 'Hootsuite pricing UK: every plan in pounds | Kanosena',
    description: `What Hootsuite costs in the UK with VAT: from about ${inPounds('£', essentials.yearly)} a month for one person. Every plan, the trial, the yearly bill, refunds and how to cancel.`,
    heroContent: hero(esc, {
      h1Html: 'What Hootsuite <span class="hl">costs in the UK</span>',
      lede: `About ${inPounds('£', essentials.yearly)} a month with VAT for the smallest plan if you pay for a year, or about ${inPounds('$', essentials.monthly)} if you pay month by month. That covers one person and five accounts. There’s no free plan.`,
      ctas: `<a class="btn btn-butter" href="#prices">See every plan</a>
        <a class="btn btn-ghost" href="#cancel">Trial, renewal and refunds</a>`,
      small: `Prices checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['1 person, 5 accounts', `${inPounds('£', essentials.yearly)} a month`, 'Essentials, without an inbox'],
      ['1 person, 10 accounts', `${inPounds('£', standard.yearly)} a month`, 'Standard, with an inbox'],
      ['3 people, 10 accounts', `${inPounds('£', standard.yearly * 3)} a month`, 'Standard, priced for each person'],
    ], 'With VAT, paying for a year upfront.'),
    body: `<section id="prices">
    <div class="wrap">
      <div class="section-head">
        <h2>Every plan <span class="hl">in pounds</span></h2>
        <p>These are monthly prices with 20% VAT. From Standard up, multiply by the number of people who’ll sign in.</p>
      </div>
      ${table(esc, 'Hootsuite’s monthly prices in pounds, including VAT', ['Plan', 'Covers', 'Paying for a year', 'Paying monthly'], plans.map((p) => [
        p.plan, p.covers, `${inPounds('£', p.yearly)} (£${p.yearly} before VAT)`, `${inPounds('$', p.monthly)} ($${p.monthly} before VAT)`,
      ]), ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [HOOTSUITE.plans, HOOTSUITE.pounds, HOOTSUITE.standard, HOOTSUITE.monthly, HMRC])}.</p>
      <p class="fine">Hootsuite shows UK visitors pounds, but we could only open its dollar page. The yearly prices are the ones another UK tool, Postra, saw from the UK. It doesn’t give one for Standard. That £${standard.yearly} is from a UK review in August, which has the same prices as Postra for Professional and Advanced.</p>
      <p class="fine">Hootsuite’s page only shows what you’d pay on a yearly plan. The monthly prices are ones another tool, Skedlark, found in that page’s code, in dollars. We used HMRC’s January 2027 rate of $${RATES.$} to the pound. Check the price on Hootsuite’s site before you pay. Enterprise, for large organisations, has no published price.</p>
    </div>
  </section>

  <section id="bill">
    <div class="wrap">
      <div class="section-head">
        <h2>What the <span class="hl">first bill</span> comes to</h2>
        <p>The lower price means paying for the whole year in one go. Here’s the smallest plan that fits, and that first payment.</p>
      </div>
      ${table(esc, 'What a small business would pay Hootsuite, including VAT', ['You have', 'Smallest plan', 'A month, on a yearly plan', 'Paid upfront for the year'], [
        team('1 person, 5 accounts', 5, 1),
        team('1 person, 10 accounts', 10, 1),
        team('2 people, 5 accounts', 5, 2),
        team('3 people, 10 accounts', 10, 3),
        team('2 people, 15 accounts', 15, 2),
      ], ' stacked')}
      <p>Watch for the second person. Essentials only allows one, so adding a colleague takes you to two people on Standard. That’s from ${inPounds('£', essentials.yearly)} to ${inPounds('£', standard.yearly * 2)} a month, even with the same five accounts.</p>
      <p class="fine">Worked out from the prices above. Source for what each plan covers: ${sourceList(esc, [HOOTSUITE.plans])}.</p>
    </div>
  </section>

  <section id="cancel">
    <div class="wrap">
      <div class="section-head">
        <h2>The trial, renewal <span class="hl">and refunds</span></h2>
        <p>From Hootsuite’s own terms and help pages.</p>
      </div>
      <ul class="helps">
        <li><b>The trial</b><span>It lasts 14 days, then you’re charged unless you cancel first. During it you can publish 10 to 20 posts a day, depending on the plan, and can’t schedule in bulk.</span></li>
        <li><b>Renewal</b><span>Plans renew on their own. Put the date in your diary, because a yearly plan takes the full year’s payment again.</span></li>
        <li><b>Cancelling</b><span>Go to Account, Plan and billing, then Update subscription. Your plan carries on until the end of the time you’ve paid for.</span></li>
        <li><b>Cancel, don’t delete</b><span>Deleting your account closes it straight away and permanently removes your scheduled posts.</span></li>
        <li><b>Refunds</b><span>The terms say you aren’t entitled to one if you cancel early, and the help pages call a yearly payment non-refundable. Hootsuite says it will still review a request, but don’t count on it. If you paid in the phone app, ask Apple or Google.</span></li>
        <li><b>Charities</b><span>Registered charities can apply for up to 60% off, on a yearly plan.</span></li>
        <li><b>VAT</b><span>It’s added at the UK rate. If you’re VAT registered, enter your VAT number to have it left off future invoices.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [
        HOOTSUITE.plans,
        ['Hootsuite’s terms, changed on 04/12/2026', 'https://www.hootsuite.com/legal/terms'],
        HOOTSUITE.billing,
        ['Cancelling or changing plan (Hootsuite)', 'https://help.hootsuite.com/s/article/plan-account'],
        ['Refund policy (Hootsuite)', 'https://help.hootsuite.com/s/article/refunds'],
        ['Charity discount (Hootsuite)', 'https://www.hootsuite.com/en-gb/about/hootgiving'],
      ])}.</p>
    </div>
  </section>

  <section id="changed">
    <div class="wrap split">
      <h2>Why other articles give different prices</h2>
      <div class="say">
      <p>The plans have changed a lot. The free plan ended in March 2023. Standard, Professional and Advanced at today’s prices date from June 2026, and an older plan called Professional, at $99 a month, has gone.</p>
      <p>Essentials only appeared in the first week of December 2026, so many articles still say Hootsuite starts at Standard.</p>
      <p>If you’re on one of the old plans, Hootsuite says you’ll need a new account to move to a new one. Its support team can help move your data.</p>
      <p class="fine">Sources: ${sourceList(esc, [
        ['Hootsuite’s price history (UsagePricing)', 'https://www.usagepricing.com/blueprint/hootsuite'],
        ['The end of the free plan (Cloud Campaign, 08/02/2023)', 'https://www.cloudcampaign.com/blog/hootsuite-free-plan-sunsetting'],
        ['Essentials added (PricingSaaS)', 'https://pricingsaas.com/companies/hootsuite/diffs/2026W50'],
        ['Moving from an older plan (Hootsuite)', 'https://help.hootsuite.com/s/article/plan-account'],
      ])}.</p>
      </div>
    </div>
  </section>

  <section id="worth-it">
    <div class="wrap">
      <div class="section-head">
        <h2>Is it <span class="hl">worth it?</span></h2>
        <p>It depends on whether you’ll use more than the calendar.</p>
      </div>
      <ul class="helps">
        <li><b>Yes, if messages are the problem</b><span>Standard puts messages and comments from several platforms in one inbox. If customers write to you all day, that can earn its price.</span></li>
        <li><b>Yes, if you track your name</b><span>Standard also watches what people say about your brand and your competitors. On Standard, a search looks back 7 days.</span></li>
        <li><b>Probably not, if you only schedule</b><span>Essentials has no inbox. Buffer does the scheduling for five accounts for about ${inPounds('$', 30)} a month, paying monthly. See <a href="${BASICS_PATH}buffer-vs-hootsuite/">Buffer or Hootsuite</a>.</span></li>
        <li><b>No, if it’s just Facebook and Instagram</b><span>Meta Business Suite schedules posts to both for free. Here’s <a href="${BASICS_PATH}schedule-facebook-and-instagram-posts/">how to do it</a>.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [HOOTSUITE.plans, ['Buffer’s price list', 'https://buffer.com/pricing.md'], ['Meta Business Suite (Meta)', 'https://en-gb.facebook.com/business/tools/meta-business-suite']])}.</p>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>${paidCalendar(photos)}. It has no inbox and doesn’t watch for mentions of your business, so choose Hootsuite if you need those. New accounts can’t connect LinkedIn, TikTok, YouTube, Pinterest, Threads or Google Business Profile either. You can send up to 100 posts a month to X, counting replies, without links for now.</p>
      <p>Prices start from ${esc(price)} a month for ${tiers[0][1]} accounts, with no VAT added.${allPlans ? ` Team, at ${esc(tiers[1][2])} a month, covers ${tiers[1][1]} accounts and lets you add team members.` : ''} ${esc(trialShort)}</p>
      <p>On price alone, Buffer, Later and Metricool can all cost less than we do for up to five accounts, and for six if you work alone. Our guide to <a href="${PRICES_PATH}">Hootsuite and Buffer alternatives</a> compares them. Check <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#pricing">see our prices</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Is Hootsuite free?', 'No. You can try it for 14 days, and then you’re charged unless you cancel. If you need something free, look at Meta Business Suite or Buffer’s free plan for three accounts.'],
    ['How much is Hootsuite per month?', `Paying month by month, from about ${inPounds('$', essentials.monthly)} with VAT for one person on Essentials to about ${inPounds('$', plans[3].monthly)} for each person on Advanced. Paying for a year brings those down to about ${inPounds('£', essentials.yearly)} and ${inPounds('£', plans[3].yearly)}.`],
    ['Can I pay Hootsuite monthly?', 'Yes. It costs more for each month, but you can cancel and leave at the end of the month you’ve paid for.'],
  ])}`,
  };
}
