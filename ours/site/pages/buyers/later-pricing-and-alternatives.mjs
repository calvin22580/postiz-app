// OURS (2026-12-27): Later: UK prices and alternatives (/guides/later-pricing-and-alternatives/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, TELEGRAM, answers, faq, hero, sourceList, table } from '../basics.mjs';
import { FREE_PATH, PRICES_PATH, RATES, inPounds, prices } from '../compare.mjs';
import { ACCESS_PATH } from '../facebook.mjs';
import { paidCalendar } from '../company.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'later-pricing-and-alternatives/',
  name: 'Later pricing and alternatives',
  short: 'What each Later plan costs in pounds with VAT, where its limits bite, and six alternatives.',
};

// Later's pricing page shows the monthly price when you pay for a year and says that's
// 25% off. The prices for paying monthly are worked out from that. The extra person's
// monthly price ($5) is on the page as well, and Enrich Labs read the same five
// monthly prices on 22/12/2026 (SOURCES.monthly).
const YEARLY = 0.75;
const starter = prices.find(({ tool }) => tool === 'Later Starter');
const plans = {
  Starter: { sets: 1, people: 1, posts: 30, yearly: starter.yearly },
  Growth: { sets: 2, people: 2, posts: 180, yearly: 37.5 },
  Scale: { sets: 6, people: 4, posts: Infinity, yearly: 82.5 },
};
const EXTRA_SET = 11.25;
const EXTRA_PERSON = 3.75;
const FREE_POSTS = 12;
const NETWORKS = 8;
const monthly = (yearly) => yearly / YEARLY;

const quote = (plan) => (accounts, people) => {
  const { sets, people: included, yearly } = plans[plan];
  const extraSets = Math.max(0, Math.ceil(accounts / NETWORKS) - sets);
  const extraPeople = Math.max(0, people - included);
  if (plan === 'Starter' && (extraSets || extraPeople)) return null;
  const total = yearly + extraSets * EXTRA_SET + extraPeople * EXTRA_PERSON;
  return { monthly: monthly(total), yearly: total };
};
const note = 'Counts one account on each of 8 networks as one social set. A second account on the same network needs another set, so it can cost more. No X or Google Business Profile';

// What each paid plan costs before tax, for the price calculator: the monthly
// price and the monthly price when you pay for a year, or null when the plan
// doesn't stretch to that many accounts or people.
export const quotes = Object.keys(plans).map((plan) => ({ tool: 'Later', plan, currency: '$', addsVat: true, sets: NETWORKS, note, quote: quote(plan) }));

const list = (currency, amount) => currency + (Number.isInteger(amount) ? amount : amount.toFixed(2));
const listed = (amount, currency = '$', rest = '') => `${inPounds(currency, amount)} (${list(currency, amount)} before VAT${rest})`;
// Metricool doesn't add VAT for UK buyers (`vat: 1` in compare.mjs).
const metricool = prices.find(({ tool }) => tool === 'Metricool Starter');
const buffer = (accounts) => prices.find(({ tool, covers }) => tool === 'Buffer Essentials' && covers === `${accounts} accounts`).monthly;
const planPrice = (plan) => inPounds('$', monthly(plans[plan].yearly));

// Posts a month for a number of posts a week, and whether a plan's limit covers them.
const inMonth = (weekly) => Math.round((weekly * 52) / 12);
const fits = (limit, weekly) => {
  const posts = inMonth(weekly);
  if (limit === Infinity) return 'Fits | No limit';
  return posts <= limit ? `Fits | About ${posts} of ${limit} used` : `Too many | About ${posts} needed, and you get ${limit}`;
};

const SOURCES = {
  pricing: ['Later pricing', 'https://later.com/pricing/'],
  monthly: ['Later’s monthly prices, seen on 22/12/2026 (Enrich Labs)', 'https://www.enrichlabs.ai/blog/later-pricing'],
  sets: ['What a social set holds (Later)', 'https://help.later.com/hc/en-us/articles/360044369654-A-Guide-to-Social-Sets'],
  choose: ['Later’s plans explained', 'https://help.later.com/en/articles/14681473'],
  features: ['What each Later plan includes', 'https://help.later.com/en/articles/14691969'],
  posts: ['How Later counts posts', 'https://help.later.com/en/articles/14685313'],
  networks: ['Networks Later supports', 'https://help.later.com/en/articles/14681217'],
  vat: ['Later on VAT', 'https://help.later.com/en/articles/14689921'],
  trial: ['Later’s trial', 'https://help.later.com/en/articles/14687809'],
  scheduler: ['Later’s scheduler page', 'https://later.com/social-media-scheduler/'],
  cancel: ['Cancelling Later', 'https://help.later.com/en/articles/14687489'],
  refunds: ['Later’s refund policy', 'https://help.later.com/en/articles/14689025'],
  meta: ['Meta Business Suite (Meta)', 'https://en-gb.facebook.com/business/tools/meta-business-suite'],
  buffer: ['Buffer pricing', 'https://buffer.com/pricing'],
  bufferList: ['Buffer’s price list', 'https://buffer.com/pricing.md'],
  metricool: ['Metricool pricing', 'https://metricool.com/pricing/'],
  metricoolVat: ['Metricool on VAT', 'https://help.metricool.com/why-am-i-being-charged-vat-on-my-invoice-1t57v'],
  publer: ['Publer’s price list', 'https://publer.com/plans'],
  publerNetworks: ['Networks Publer supports', 'https://publer.com/help/en/article/what-social-networks-are-supported-npoun1'],
  publerPlans: ['Publer’s plans explained', 'https://publer.com/help/en/article/what-are-publers-plans-and-pricing-15h4yqh/'],
  planoly: ['Planoly pricing', 'https://www.planoly.com/pricing'],
  planolyPlans: ['Planoly’s monthly prices', 'https://www.planoly.com/help/account-and-workspace/choose-a-paid-plan'],
  planolyTerms: ['Planoly’s terms', 'https://www.planoly.com/terms-of-use'],
  hmrc: ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'],
};

export function page(esc, { accountsPath, price, trialShort, allPlans, tiers, photos }) {
  const [, teamAccounts, teamPrice] = tiers[1];
  return {
    ...guide,
    title: 'Later pricing in the UK and 6 alternatives | Kanosena',
    description: `Later costs from about ${planPrice('Starter')} a month with VAT, or ${inPounds('$', plans.Starter.yearly)} a month if you pay for a year. See every plan, the post limits, refunds and six alternatives.`,
    heroContent: hero(esc, {
      h1Html: 'Later pricing in pounds, and six <span class="hl">alternatives</span>',
      long: true,
      lede: `Later costs about ${planPrice('Starter')} a month with VAT for one person, or ${inPounds('$', plans.Starter.yearly)} a month if you pay for a year. A second person or a second Instagram account takes you to the ${planPrice('Growth')} plan.`,
      ctas: `<a class="btn btn-butter" href="#prices">See each plan</a>
        <a class="btn btn-ghost" href="#alternatives">See the alternatives</a>`,
      small: `Published prices and limits, checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['Later Starter', `${planPrice('Starter')} a month`, `One person, and ${plans.Starter.posts} posts a month on each account`],
      ['Later Growth', `${planPrice('Growth')} a month`, 'Two people, and two accounts on each network'],
      ['Later Scale', `${planPrice('Scale')} a month`, 'Four people, and six accounts on each network'],
    ], 'With 20% VAT, paying month by month.'),
    body: `<section id="prices">
    <div class="wrap">
      <div class="section-head">
        <h2>What each plan <span class="hl">costs</span></h2>
        <p>Later charges in US dollars and adds tax on top. These are the pounds you’d pay with 20% VAT.</p>
      </div>
      ${table(esc, 'Later’s plans in pounds a month, including VAT', ['Plan', 'What you get', 'Paying monthly', 'Paying for a year'], [
        ['Starter', `1 person and 1 social set. You can’t add more of either`, listed(monthly(plans.Starter.yearly)), listed(plans.Starter.yearly)],
        ['Growth', '2 people and 2 social sets', listed(monthly(plans.Growth.yearly)), listed(plans.Growth.yearly)],
        ['Scale', '4 people and 6 social sets', listed(monthly(plans.Scale.yearly)), listed(plans.Scale.yearly)],
        ['Each extra person', 'Growth and Scale only', listed(monthly(EXTRA_PERSON)), listed(EXTRA_PERSON)],
        ['Each extra social set', 'Growth and Scale only', listed(monthly(EXTRA_SET)), listed(EXTRA_SET)],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.pricing, SOURCES.features, SOURCES.monthly, SOURCES.hmrc])}. Later’s page gave us the yearly prices and says they’re 25% off, so we worked out the monthly ones. Enrich Labs, which sells a rival tool, lists the same prices. Paying for a year means one bill, about ${inPounds('$', plans.Starter.yearly * 12)} for Starter. We used HMRC’s January 2027 rate of $${RATES.$} to the pound. Your bank may add a fee.</p>
    </div>
  </section>

  <section id="social-set">
    <div class="wrap split">
      <h2>What a social set is</h2>
      <div class="say">
      <p>A social set is one account on each of the eight networks Later posts to: Instagram, Facebook, TikTok, Pinterest, LinkedIn, YouTube, Threads and Snapchat. Two Instagram accounts need two sets, even if you use nothing else.</p>
      <p>Later doesn’t post to Google Business Profile or Bluesky, and X isn’t on its list of networks. It can’t post to Facebook groups or Facebook Stories either, and on YouTube it only does Shorts.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.sets, SOURCES.networks])}.</p>
      </div>
    </div>
  </section>

  <section id="posts">
    <div class="wrap">
      <div class="section-head">
        <h2>Will you run out <span class="hl">of posts?</span></h2>
        <p>The limit is for each account, each month. Three posts a week is about ${inMonth(3)} a month, and five is about ${inMonth(5)}.</p>
      </div>
      ${table(esc, 'Later’s monthly post limits for each account', ['Plan', 'Posts a month', 'Three a week', 'Five a week'], [
        ['Free, if you’re offered it', String(FREE_POSTS), fits(FREE_POSTS, 3), fits(FREE_POSTS, 5)],
        ...Object.entries(plans).map(([plan, { posts }]) => [plan, posts === Infinity ? 'Unlimited' : String(posts), fits(posts, 3), fits(posts, 5)]),
      ], ' stacked')}
      <ul class="helps">
        <li><b>Stories and drafts count</b><span>Five posts and three Stories a week on Instagram is about ${inMonth(8)} a month, which is more than Starter’s ${plans.Starter.posts}.</span></li>
        <li><b>It counts when you schedule</b><span>A post uses up the month you schedule it in, not the month it goes out. Plan two months at five a week in one sitting and you’d need about ${inMonth(5) * 2} at once.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.features, SOURCES.posts])}.</p>
    </div>
  </section>

  <section id="free-plan">
    <div class="wrap split">
      <h2>Is there still a free plan?</h2>
      <div class="say">
      <p>Later’s own pages don’t agree. Its help pages describe a Free plan with one person, one social set and ${FREE_POSTS} posts a month on each account, without Instagram Stories or carousels. They also say cancelling a paid plan moves you to it. Its pricing page lists only the three paid plans and a trial.</p>
      <p>So check what you’re offered before you count on it. Our guide to <a href="${FREE_PATH}">free schedulers</a> covers others.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.features, SOURCES.cancel, SOURCES.pricing])}.</p>
      </div>
    </div>
  </section>

  <section id="small-print">
    <div class="wrap">
      <div class="section-head">
        <h2>Before you <span class="hl">pay</span></h2>
        <p>The trial, tax, leaving and refunds.</p>
      </div>
      <ul class="helps">
        <li><b>Trial</b><span>14 days on any paid plan, once per account. It turns into a paid plan unless you cancel first. Its help page asks for a card, though another page says you don’t need one.</span></li>
        <li><b>VAT</b><span>Tax is extra. Later has a UK VAT number but says it’s still rolling VAT out around the world, so check your first bill. Without it, Starter would be about ${inPounds('$', monthly(plans.Starter.yearly), 1)}. If you’re VAT registered, you can add your number.</span></li>
        <li><b>Cancelling</b><span>You keep the plan until the end of the month or year you’ve paid for. After that, waiting posts above the lower plan’s limit won’t go out.</span></li>
        <li><b>Refunds</b><span>Plans are non-refundable. Exceptions are looked at one by one, and Later says a fee for ending early may apply.</span></li>
        <li><b>The iPhone app</b><span>If you subscribe there, Apple bills you in pounds and handles refunds. You can’t add people or social sets, and you have to manage the plan in the app.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.trial, SOURCES.scheduler, SOURCES.vat, SOURCES.cancel, SOURCES.refunds, SOURCES.choose])}.</p>
    </div>
  </section>

  <section id="reasons">
    <div class="wrap">
      <div class="section-head">
        <h2>Start with why <span class="hl">you’re leaving</span></h2>
        <p>Four reasons, and where each one leads. Prices are for a month, paying monthly, with VAT where it’s added.</p>
      </div>
      <ul class="helps">
        <li><b>You run out of posts</b><span>Paid plans from Buffer, Publer and Metricool have no monthly limit. Each still has a fair use rule or a daily cap.</span></li>
        <li><b>You need a second person</b><span>Later Growth is ${planPrice('Growth')}. Buffer Team is ${inPounds('$', 12)} for each account with any number of people, so ${inPounds('$', 24)} for two. If you only use Facebook and Instagram, you can <a href="${ACCESS_PATH}">give someone access to your Page</a> and use Meta’s free tool.</span></li>
        <li><b>You need a second Instagram account</b><span>That means Growth on Later. On Buffer, two Instagram accounts and a Facebook Page cost ${inPounds('$', buffer(3))}. Metricool Starter is ${inPounds('€', metricool.monthly, metricool.vat)} and holds up to five Instagram accounts.</span></li>
        <li><b>You want to pay less</b><span>Try Meta Business Suite or a free plan first. After that, Metricool Starter costs less than Later Starter, and so does Buffer for up to four accounts.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.buffer, SOURCES.bufferList, SOURCES.metricool, SOURCES.metricoolVat, SOURCES.publer, SOURCES.meta])}.</p>
    </div>
  </section>

  <section id="alternatives">
    <div class="wrap">
      <div class="section-head">
        <h2>Six Later <span class="hl">alternatives</span></h2>
        <p>One reason to pick each, and one thing to check. We’ve read each company’s pages but haven’t tested the tools.</p>
      </div>
      ${table(esc, 'Later alternatives and their starting prices a month', ['Tool', 'Pick it if', 'Starts at', 'Check first'], [
        ['Meta Business Suite', 'You only post to Facebook and Instagram', 'Free', 'You’d need another tool for TikTok, Pinterest or LinkedIn'],
        ['Buffer Essentials', 'You have up to four accounts, or two on the same network', listed(6, '$', ', for 1 account'), 'You pay for every account. A second person needs the Team plan'],
        ['Metricool Starter', 'You run more than one business', `${inPounds('€', metricool.monthly, metricool.vat)} (€${metricool.monthly}, no VAT added)`, `X costs extra. Adding a second person needs Advanced, at ${inPounds('€', 54, metricool.vat)}`],
        ['Publer Professional', 'You need Google Business Profile or X as well', listed(5, '$', ', for 1 account'), 'The price goes up with each account and person. We couldn’t read by how much'],
        ['Planoly Starter', 'You like seeing your Instagram grid before you post, and want no cap on uploads', listed(29), 'It costs more than Later Starter, and is also for one person and one social set'],
        ['Kanosena Standard', photos ? 'You have photos of your work, no time to write and want a bill in pounds' : 'You write your own posts for Facebook and Instagram and want a bill in pounds', `${price} (no VAT added)`, '5 accounts. No TikTok, Pinterest, LinkedIn, YouTube or Threads for new accounts'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.meta, SOURCES.buffer, SOURCES.bufferList, SOURCES.metricool, SOURCES.metricoolVat, SOURCES.publer, SOURCES.publerPlans, SOURCES.publerNetworks, SOURCES.planoly, SOURCES.planolyPlans, SOURCES.planolyTerms, SOURCES.hmrc])}. Paying month by month, with 20% VAT where the company adds tax. Euros are at €${RATES['€']} to the pound. See also <a href="${BASICS_PATH}buffer-pricing-uk/">Buffer’s UK prices</a> and <a href="${BASICS_PATH}metricool-pricing-uk/">Metricool’s UK prices</a>. Our guide to <a href="${PRICES_PATH}">Hootsuite and Buffer alternatives</a> has steps for switching.</p>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>When to stay with Later</h2>
      <div class="say">
      <p>Stay with Later if you work alone, have one account on each network and post up to about six times a week on each. It costs less than we do, and it posts to TikTok, Pinterest, LinkedIn, YouTube, Threads and Snapchat, which new Kanosena accounts can’t connect.</p>
      <p>${paidCalendar(photos)}. New accounts can connect Facebook Pages, Instagram business or creator accounts linked to a Page, Bluesky, X,${TELEGRAM} Discord, Tumblr, and your own WordPress site or Listmonk server. You can send up to 100 posts a month to X, counting replies, without links for now. It has no inbox for comments and messages.</p>
      <p>${allPlans ? `If you need a second person, our Team plan is ${esc(teamPrice)} a month for up to ${teamAccounts} accounts. ` : ''}${esc(trialShort)} Check <a href="${accountsPath}">which accounts you can connect</a> first, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Can two people use Later?', `Not on Starter, which is for one person. Growth includes two people, and each extra person is ${inPounds('$', monthly(EXTRA_PERSON))} a month with VAT.`],
    ['Does Later post to X or Google Business Profile?', 'No. Its help pages list Google’s business profiles as unsupported, and X isn’t among the networks it says it posts to. Buffer and Publer both include them.'],
    ['Is there a discount for charities?', 'Yes. Later takes 50% off the yearly Growth plan for non-profit organisations that qualify.'],
  ])}`,
  };
}
