// OURS (2026-12-27): Sprout Social: UK prices and alternatives (/guides/sprout-social-pricing-and-alternatives/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, table } from '../basics.mjs';
import { FREE_PATH, PRICES_PATH, RATES, inPounds, prices } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'sprout-social-pricing-and-alternatives/',
  name: 'Sprout Social: UK prices and alternatives',
  short: 'What Sprout Social costs in pounds for one, two or three people, and smaller tools for each job.',
};

// List prices in dollars before tax, for each person each month. `yearly` is the
// monthly price when you pay for a year. `accounts` and `people` are the most
// the plan covers. Sprout Social sells extra accounts but doesn't publish the price.
const plans = [
  { plan: 'Essentials', monthly: 99, yearly: 79, accounts: 5, people: 1, gets: '5 accounts | Scheduling and basic reports. No inbox and no approvals' },
  { plan: 'Standard', monthly: 249, yearly: 199, accounts: 5, people: Infinity, gets: '5 accounts | Adds one inbox for comments and messages, reviews and keyword tracking' },
  { plan: 'Professional', monthly: 399, yearly: 299, accounts: Infinity, people: Infinity, gets: 'Unlimited accounts | Adds approvals, competitor reports and paid ad reports' },
  { plan: 'Advanced', monthly: 499, yearly: 399, accounts: Infinity, people: Infinity, gets: 'Unlimited accounts | Adds message alerts, helpdesk links and customer care reports' },
];

// What each paid plan costs before tax, for the price calculator: the monthly
// price and the monthly price when you pay for a year, or null when the plan
// doesn't stretch to that many accounts or people.
export const quotes = plans.map(({ plan, monthly, yearly, ...most }) => ({
  tool: 'Sprout Social',
  plan,
  currency: '$',
  addsVat: true,
  note: most.people === 1 ? 'Scheduling and reports only, with no inbox.' : 'Charged for each person.',
  quote: (accounts, people) => (accounts > most.accounts || people > most.people ? null : { monthly: monthly * people, yearly: yearly * people }),
}));

const SOURCES = {
  pricing: ['Sprout Social pricing', 'https://sproutsocial.com/pricing/'],
  essentials: ['Sprout Social Essentials', 'https://sproutsocial.com/essentials-trial/'],
  essentialsLimits: ['What Essentials leaves out (Sprout Social)', 'https://support.sproutsocial.com/hc/en-us/articles/44592630251533-Essentials-Plan'],
  standard: ['What Standard includes (Sprout Social)', 'https://support.sproutsocial.com/hc/en-us/articles/360051650231-Standard-Plan'],
  choosing: ['Sprout Social’s guide to its plans', 'https://sproutsocial.com/insights/which-sprout-social-plan-is-right-for-you/'],
  billing: ['How Sprout Social’s bill is made up', 'https://support.sproutsocial.com/hc/en-us/articles/17987871033869-Understanding-Sprout-Social-Pricing-Costs-Plans-and-Billing-Explained'],
  terms: ['Sprout Social’s terms', 'https://sproutsocial.com/legal/terms/'],
  ukAgreement: ['Sprout Social’s UK agreement', 'https://sproutsocial.com/legal/service-subscription-agreement/uk/'],
  cancel: ['How to cancel (Sprout Social)', 'https://support.sproutsocial.com/hc/en-us/articles/360049522772-How-do-I-cancel-my-account'],
  hmrc: ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'],
  buffer: ['Buffer pricing', 'https://buffer.com/pricing'],
  bufferPlans: ['Buffer’s monthly prices', 'https://buffer.com/resources/buffer-vs-hootsuite/'],
  metricool: ['Metricool pricing', 'https://metricool.com/pricing/'],
  sendible: ['Sendible pricing', 'https://www.sendible.com/pricing'],
  agorapulse: ['Agorapulse pricing', 'https://www.agorapulse.com/pricing/'],
  agorapulseVat: ['Agorapulse on VAT', 'https://support.agorapulse.com/en/articles/12097076-billing-frequently-asked-questions-faq'],
};

const pounds = (amount, currency = '$') => '£' + Number(inPounds(currency, amount).slice(1)).toLocaleString('en-GB');
const listed = (amount) => `${pounds(amount)} ($${amount} before VAT)`;
const [essentials, standard] = plans;
const forPeople = ({ monthly, yearly, people: most }, people) =>
  people > most ? 'One person only' : `${pounds(monthly * people)} a month | or ${pounds(yearly * 12 * people)} for a year, up front`;

// The other tools. Buffer and Metricool match `prices` in compare.mjs.
const list = (tool, covers) => prices.find((p) => p.tool === tool && p.covers.startsWith(covers));
const bufferSolo = list('Buffer Essentials', '5').monthly;
const metricool = list('Metricool Starter', 'Up to 5').monthly;
const bufferTeam = 12 * 5;
const sendible = 27;
const agorapulse = 99;

export function page(esc, { accountsPath, trialShort, allPlans, tiers }) {
  return {
    ...guide,
    title: 'Sprout Social pricing in the UK, and alternatives | Kanosena',
    description: 'What Sprout Social costs in pounds with VAT for one, two or three people, how to cancel, and smaller tools for scheduling, inboxes and reports.',
    heroContent: hero(esc, {
      h1Html: 'Sprout Social pricing in pounds, and <span class="hl">smaller alternatives</span>',
      long: true,
      lede: `Sprout Social costs about ${pounds(essentials.monthly)} a month with VAT for one person who only needs scheduling. With a shared inbox it’s about ${pounds(standard.monthly)} a month for each person.`,
      ctas: `<a class="btn btn-butter" href="#prices">See every plan</a>
        <a class="btn btn-ghost" href="#alternatives">Find a smaller tool</a>`,
      small: `Prices checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['One person, scheduling only', `${pounds(essentials.monthly)} a month`, 'Essentials, up to 5 accounts'],
      ['One person, with an inbox', `${pounds(standard.monthly)} a month`, 'Standard, up to 5 accounts'],
      ['Two people, with an inbox', `${pounds(standard.monthly * 2)} a month`, 'Standard'],
      ['Three people, with an inbox', `${pounds(standard.monthly * 3)} a month`, 'Standard'],
    ], 'With 20% VAT, paying month by month.'),
    body: `<section id="prices">
    <div class="wrap">
      <div class="section-head">
        <h2>What each plan costs <span class="hl">per person</span></h2>
        <p>You pay for every person who logs in, so the second person doubles the bill. These are monthly prices.</p>
      </div>
      ${table(esc, 'Sprout Social plans in pounds, for each person each month', ['Plan', 'What you get', 'Paying monthly', 'Paying for a year'], plans.map((p) => [p.plan, p.gets, listed(p.monthly), listed(p.yearly)]), ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.essentialsLimits, SOURCES.standard, SOURCES.choosing, SOURCES.hmrc])}. The page we opened shows dollars only. We used HMRC’s January 2027 rate of $${RATES.$} to the pound, added 20% VAT and rounded to the nearest pound. Your bank’s rate will differ and it may add a fee. There’s also an Enterprise plan with no published price.</p>
    </div>
  </section>

  <section id="people">
    <div class="wrap">
      <div class="section-head">
        <h2>The bill for one, two or <span class="hl">three people</span></h2>
        <p>Paying yearly costs less overall, but that price needs the whole year up front.</p>
      </div>
      ${table(esc, 'Sprout Social totals in pounds, including VAT', ['Plan', '1 person', '2 people', '3 people'], plans.map((p) => [p.plan, ...[1, 2, 3].map((n) => forPeople(p, n))]), ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.essentials, SOURCES.hmrc])}. Essentials is priced per person, but its own page says it comes with one user, so we’ve counted it for one. Ask Sprout Social if you want two.</p>
    </div>
  </section>

  <section id="extras">
    <div class="wrap">
      <div class="section-head">
        <h2>What else to <span class="hl">check</span></h2>
      </div>
      <ul class="helps">
        <li><b>The trial</b><span>30 days, with no card. When it ends you’re asked to pick a plan and pay, so it doesn’t turn into a bill by itself.</span></li>
        <li><b>VAT</b><span>The pricing page doesn’t mention it. The terms say you pay any tax on top, including value-added tax. If you’re registered for VAT, compare the prices before VAT.</span></li>
        <li><b>Dollars</b><span>Its agreement for UK customers who sign an order bills in US dollars unless the order says otherwise, so the cost in pounds can move.</span></li>
        <li><b>A sixth account</b><span>Essentials and Standard stop at 5. You can buy more, but we couldn’t find a published price. Ask before you sign up.</span></li>
        <li><b>Extra AI credits</b><span>Each person gets 100 credits a month for Trellis, its AI assistant. A bigger allowance costs ${pounds(35)} a month each ($35 before VAT), or ${pounds(28)} ($28) if you pay yearly.</span></li>
        <li><b>Other add-ons</b><span>Premium Analytics, Listening and Employee Advocacy cost extra and need Standard or above. Their prices aren’t published.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.essentials, SOURCES.terms, SOURCES.ukAgreement, SOURCES.billing])}.</p>
    </div>
  </section>

  <section id="cancel">
    <div class="wrap">
      <div class="section-head">
        <h2>Renewing and <span class="hl">cancelling</span></h2>
        <p>Every plan renews by itself, and only the account owner can cancel. The rules depend on how you pay.</p>
      </div>
      <ul class="helps">
        <li><b>Paying month by month</b><span>Cancel on the billing page before your next payment date. You keep access until then. Prices can go up from the next payment after they tell you.</span></li>
        <li><b>Paying for a year at once</b><span>Cancel on the billing page before the renewal date, or you’re charged for another year. There’s no refund for the months left if you stop early.</span></li>
        <li><b>A yearly plan paid monthly</b><span>Email them at least 30 days before the year ends. If you leave early, you still owe the remaining months.</span></li>
      </ul>
      <p class="fine">On yearly plans, a renewal can’t go up by more than 7% unless they give you 60 days’ notice. Scheduled posts won’t go out once the account closes, so save anything you want to keep first. Sources: ${sourceList(esc, [SOURCES.terms, SOURCES.cancel])}. If you sign an order form instead of paying online, read that too.</p>
    </div>
  </section>

  <section id="alternatives">
    <div class="wrap">
      <div class="section-head">
        <h2>Alternatives, by <span class="hl">the job you need done</span></h2>
        <p>You may only need one or two of these jobs. Prices are a month with VAT, paying monthly.</p>
      </div>
      ${table(esc, 'Smaller tools for each job, in pounds including VAT', ['The job', 'One to look at', 'Another'], [
        ['Only scheduling, one person', `Buffer Essentials, ${pounds(bufferSolo)} | For 5 accounts ($${bufferSolo} before VAT). You pay for each account, so fewer cost less`, `Metricool Starter, ${pounds(metricool, '€')} | For up to 5 brands (€${metricool} before VAT), with one account per network in each. X costs extra`],
        ['Scheduling for a small team', `Buffer Team, ${pounds(bufferTeam)} | For 5 accounts ($${bufferTeam} before VAT) and unlimited people, with approvals`, `Sendible Core, ${pounds(sendible, '£')} | For 6 accounts (£${sendible} before VAT) and unlimited people. Approvals need the next plan up`],
        ['A shared inbox for comments and messages', `Agorapulse Standard, ${pounds(agorapulse)} per person | For 10 accounts ($${agorapulse} before VAT). Comments, messages and reviews in one place`, `Sendible Core, ${pounds(sendible, '£')} | For 6 accounts (£${sendible} before VAT). Instagram comments and messages, but only comments on Facebook`],
        ['Reports for clients', `Metricool Starter, ${pounds(metricool, '€')} | PDF and PowerPoint reports (€${metricool} before VAT). Your own templates need Advanced`, `Buffer Team, ${pounds(bufferTeam)} | Reports with your branding, for 5 accounts ($${bufferTeam} before VAT)`],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.buffer, SOURCES.bufferPlans, SOURCES.metricool, SOURCES.sendible, SOURCES.agorapulse, SOURCES.agorapulseVat, SOURCES.hmrc])}. Sendible sets its own prices in pounds. We converted the others at $${RATES.$} and €${RATES['€']} to the pound. We’ve read these companies’ pages but haven’t tested the tools.</p>
      <p class="fine">If you have three accounts or fewer, start with our guide to <a href="${FREE_PATH}">free schedulers</a>. For Hootsuite and Later too, see <a href="${PRICES_PATH}">Hootsuite and Buffer alternatives</a>.</p>
    </div>
  </section>

  <section id="stay">
    <div class="wrap split">
      <h2>Who should stay with Sprout Social</h2>
      <div class="say">
      <p>Stay if several people answer customers from the same inbox every day, and you use the reports that go with it. Professional and Advanced also make more sense once you have a lot of accounts, because the number is unlimited.</p>
      <p>Look elsewhere if you mostly schedule posts for a handful of accounts. If you’re on Standard but don’t use the inbox, reviews or keyword tracking, moving down to Essentials would save about ${pounds(standard.monthly - essentials.monthly)} a month for one person.</p>
      </div>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>Only under scheduling. Kanosena is a paid calendar for posts you write yourself. It has no inbox for comments, messages or reviews, so it can’t replace that part of Sprout Social.</p>
      <p>${allPlans ? `Our smallest plan covers ${tiers[0][1]} accounts. To add team members you need ${tiers[1][0]} or above, which starts at ${tiers[1][2]} a month for ${tiers[1][1]} accounts. We don’t add VAT.` : 'We don’t add VAT.'} ${esc(trialShort)} On price alone, Buffer, Later and Metricool can all cost less than we do for up to five accounts.</p>
      <p>New accounts can’t connect LinkedIn, Google Business Profile, TikTok, X, YouTube, Pinterest or Threads, so choose another tool if you need one of those. Check <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['How much is Sprout Social per month in the UK?', `From about ${pounds(essentials.monthly)} with VAT for one person paying monthly, or ${pounds(essentials.yearly)} a month if you pay for the year. The top published plan, Advanced, is about ${pounds(plans[3].monthly)} per person.`],
    ['Does Sprout Social have a free plan?', 'Its pricing page doesn’t list one. There’s a 30-day free trial, and it doesn’t ask for a card.'],
    ['Does Sprout Social charge per user or per account?', 'Per user. The number of accounts depends on the plan: 5 on Essentials and Standard, unlimited on Professional and Advanced.'],
    ['Does Sprout Social Essentials include the inbox?', 'No. The Smart Inbox, reviews and approvals are left out. The inbox starts with Standard.'],
    ['What is the cheapest alternative to Sprout Social with an inbox?', `If you only need to answer comments, Buffer’s free plan includes a comments inbox for up to 3 accounts. For Instagram messages too, Sendible Core is about ${pounds(sendible, '£')} a month with VAT, and it doesn’t charge per person.`],
  ])}`,
  };
}
