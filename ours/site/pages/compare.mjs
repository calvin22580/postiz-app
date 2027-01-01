// OURS (2026-12-22): the comparison guides under /guides/: free schedulers, the
// Hootsuite and Buffer alternatives with UK prices, what social media management
// costs in the UK, and what the AI tools that write posts cost. build-pages.mjs turns this into static HTML. Edit
// the words here, then run the build.
//
// Rules for this file (FORK_RULES.md, product rules):
// - Every claim about another company comes from its own published page, or a
//   named source, linked under the table and checked on COMPARE_CHECKED. Say so
//   when a page doesn't give an answer. We haven't tested the other tools, so
//   never imply that we have.
// - Say what Kanosena can't do and who should choose something else. Our price
//   and trial come from PRICE and TRIAL_SHORT in build-pages.mjs.
// - Prices in pounds are worked out below from the list price, so change the
//   list price or the rate and run the build.
// - British English, DD/MM/YYYY. Field text is plain (escaped by the build).
import { BASICS_PATH, CALENDAR_PATH, SCHEDULE_PATH, answers, faq, hero, sourceList, steps, table } from './basics.mjs';
import { list, notYet } from './company.mjs';
import { PHOTO_CHANNELS } from './photo-story.mjs';

export const COMPARE_CHECKED = '27/12/2026';
export const FREE_PATH = BASICS_PATH + 'free-social-media-schedulers/';
export const PRICES_PATH = BASICS_PATH + 'hootsuite-and-buffer-alternatives/';
export const AI_TOOLS_PATH = BASICS_PATH + 'ai-social-media-tools-uk/';
export const COST_PATH = BASICS_PATH + 'social-media-management-cost-uk/';

// Cards on the guides hub, in this order.
export const comparisons = [
  { path: FREE_PATH, name: 'Free social media schedulers compared', short: 'What six free plans really give you, and where each one stops.' },
  { path: PRICES_PATH, name: 'Hootsuite and Buffer alternatives', short: 'What each tool costs a small UK business, in pounds with VAT.' },
  { path: AI_TOOLS_PATH, name: 'AI social media tools with UK prices', short: 'What tools that write your posts cost, who runs them and what to check before you pay.' },
  { path: COST_PATH, name: 'What social media management costs', short: 'UK prices for doing it yourself, a tool, a freelancer, an agency or a new hire.' },
];

// HMRC's monthly rates for January 2027, to £1.
export const RATES = { $: 1.2757, '€': 1.1944, '£': 1 };
export const VAT = 1.2;
export const inPounds = (currency, amount, vat = VAT) => '£' + Math.round((amount / RATES[currency]) * vat);

// List prices before tax, per month. `yearly` is the monthly price when you pay for a year.
// `vat: 1` is a tool that doesn't add VAT for customers outside the EU.
// Hootsuite shows UK visitors pounds. We could only open its dollar page, so its yearly
// price is the one a UK comparison read there, and the monthly one is still in dollars.
export const prices = [
  { tool: 'Buffer Essentials', covers: '2 accounts', currency: '$', monthly: 12, yearly: 10 },
  { tool: 'Buffer Essentials', covers: '3 accounts', currency: '$', monthly: 18, yearly: 15 },
  { tool: 'Buffer Essentials', covers: '5 accounts', currency: '$', monthly: 30, yearly: 25 },
  { tool: 'Later Starter', covers: '1 account on each of 8 networks, without X or Google Business Profile', currency: '$', monthly: 25, yearly: 18.75 },
  { tool: 'Metricool Starter', covers: 'Up to 5 brands, with 1 account per network in each. X costs extra', currency: '€', monthly: 20, yearly: 16, vat: 1 },
  { tool: 'Hootsuite Essentials', covers: '5 accounts', currency: '$', monthly: 99, yearly: 59, yearlyCurrency: '£' },
];
const listed = ({ currency, vat }, amount) => `${inPounds(currency, amount, vat)} (${currency}${Number.isInteger(amount) ? amount : amount.toFixed(2)}${vat === 1 ? ', no VAT added' : ' before VAT'})`;

const SOURCES = {
  buffer: ['Buffer and Hootsuite plans (Buffer, December 2026)', 'https://buffer.com/resources/buffer-vs-hootsuite/'],
  bufferPricing: ['Buffer pricing', 'https://buffer.com/pricing'],
  bufferVat: ['Buffer on VAT and currency', 'https://support.buffer.com/articles/why-was-i-charged-that-your-bill-taxes-and-vat-explained-YMilE1mo8m'],
  hootsuite: ['Hootsuite plans', 'https://www.hootsuite.com/en-gb/plans'],
  metaThreads: ['Threads in Meta Business Suite (Lilach Bullock)', 'https://www.lilachbullock.com/meta-business-suite-app/'],
  hootsuiteMonthly: ['Hootsuite’s month-by-month prices (Skedlark, December 2026)', 'https://skedlark.com/compare/hootsuite-pricing/'],
  hootsuiteUk: ['Hootsuite’s UK price, seen on 27/12/2026 (Postra)', 'https://postra.co.uk/postra-vs-hootsuite/'],
  later: ['Later pricing', 'https://later.com/pricing/'],
  laterFree: ['Later’s plans, including Free', 'https://help.later.com/en/articles/14691969'],
  metricool: ['Metricool pricing', 'https://metricool.com/pricing/'],
  metricoolVat: ['Metricool on VAT', 'https://help.metricool.com/why-am-i-being-charged-vat-on-my-invoice-1t57v'],
  hmrcVat: ['VAT on services from abroad (HMRC, December 2026)', 'https://www.gov.uk/government/publications/revenue-and-customs-brief-17-2026-vat-reverse-charge-on-services-received-from-abroad/vat-reverse-charge-on-services-received-from-abroad'],
  metricoolFree: ['Metricool’s free plan', 'https://help.metricool.com/main-differences-between-free-and-paid-plans-bl0v9'],
  publer: ['Publer’s free plan', 'https://publer.com/help/en/article/what-is-included-in-publer-free-dliovh/'],
  publerVat: ['Publer’s price list', 'https://publer.com/plans'],
  publerPricing: ['Publer’s plans', 'https://publer.com/help/en/article/what-are-publers-plans-and-pricing-15h4yqh/'],
  adobe: ['Adobe Express free plan', 'https://helpx.adobe.com/express/web/adobe-express-subscription/free.html'],
  adobeLimits: ['Adobe Express scheduler questions', 'https://helpx.adobe.com/au/express/using/content-scheduler-faq.html'],
  publerNetworks: ['Networks Publer supports', 'https://publer.com/help/en/article/what-social-networks-are-supported-npoun1'],
  meta: ['Schedule in Meta Business Suite (Meta)', 'https://www.facebook.com/business/help/942827662903020'],
  canva: ['Canva’s scheduler', 'https://www.canva.com/help/content-planner/'],
  canvaPricing: ['Canva pricing', 'https://www.canva.com/en_gb/pricing/'],
  hmrc: ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'],
};

// The AI tools, each read on its own site on this date.
export const AI_TOOLS_CHECKED = '27/12/2026';
const AI_SOURCES = {
  readyPip: ['Ready Pip pricing', 'https://readypip.com/pricing'],
  readyPipTerms: ['Ready Pip terms', 'https://readypip.com/terms-of-service'],
  venuesmith: ['Venuesmith pricing', 'https://venuesmith.com/pricing'],
  venuesmithTerms: ['Venuesmith terms', 'https://venuesmith.com/terms'],
  pip: ['Pip Social pricing', 'https://go-pip.com/pricing'],
  pipTerms: ['Pip Social terms', 'https://go-pip.com/terms'],
  mitch: ['Mitch pricing', 'https://www.getmitch.ai/uk/pricing'],
  mitchTerms: ['Mitch terms', 'https://www.getmitch.ai/uk/legal/terms'],
  meg: ['Meet Meg pricing', 'https://meetmeg.ai/pricing'],
  megHow: ['How Meet Meg works', 'https://meetmeg.ai/how-it-works'],
  megTerms: ['Meet Meg terms', 'https://meetmeg.ai/terms'],
  postra: ['Postra pricing', 'https://postra.co.uk/pricing/'],
  postraPlans: ['Postra’s plans compared', 'https://postra.co.uk/compare/'],
  postraTerms: ['Postra terms', 'https://postra.co.uk/terms/'],
  bufferAi: ['Buffer’s AI Assistant', 'https://buffer.com/ai-assistant'],
  asa: ['Using AI in adverts (Advertising Standards Authority)', 'https://www.asa.org.uk/advice-online/use-of-generative-artificial-intelligence-ai.html'],
};

const COMPANIES_HOUSE = 'https://find-and-update.company-information.service.gov.uk/company/';

const OWN_SITE = 'We make Kanosena, one of the tools on this page, so weigh our view with that in mind.';

function freePage(esc, { accountsPath, trialShort, photos }) {
  return {
    path: FREE_PATH,
    name: 'Free social media schedulers compared',
    title: 'Free social media schedulers compared | Kanosena',
    description: 'Meta Business Suite, Buffer, Metricool, Publer, Adobe Express and Later: how many accounts and posts each free plan gives you, and what’s missing.',
    heroContent: hero(esc, {
      h1Html: 'Free social media <span class="hl">schedulers</span> compared',
      lede: 'If you only use Facebook and Instagram, start with Meta Business Suite. If you need other platforms too, compare Buffer, Publer and Adobe Express first.',
      ctas: `<a class="btn btn-butter" href="#compare">Compare the free plans</a>
        <a class="btn btn-ghost" href="#enough">Will free be enough?</a>`,
      small: `Published plan details, checked on ${COMPARE_CHECKED}. ${OWN_SITE}`,
    }),
    panel: answers(esc, [
      ['Facebook and Instagram only', 'Meta Business Suite', 'Free, and made for both'],
      ['Other platforms too', 'Buffer, Publer or Adobe Express', 'Free plans, with 3 accounts each on Buffer and Publer'],
    ]),
    body: `<section id="compare">
    <div class="wrap">
      <div class="section-head">
        <h2>Six free plans, <span class="hl">side by side</span></h2>
        <p>These are free plans, not trials. We read each company’s own pages. We haven’t tested the tools against each other.</p>
      </div>
      ${table(esc, 'Free social media scheduling plans', ['Tool', 'Accounts', 'Posts', 'Know before you start'], [
        ['Meta Business Suite', 'Facebook Pages and Instagram business or creator accounts', 'Schedule from 20 minutes to at least 29 days ahead', 'Built for Facebook and Instagram. On a computer it can copy a post to Threads too. Other platforms need another tool'],
        ['Buffer', '3 accounts', '10 waiting to go out per account. The space frees up as each one is posted', 'One user, and 30 days of statistics'],
        ['Metricool', '1 brand, with 1 account per network', '20 a month', 'No LinkedIn or X'],
        ['Publer', '3 accounts, not including X', '10 waiting to go out per account', 'Published posts disappear from Publer after 24 hours'],
        ['Adobe Express', '1 account per network', 'Up to 1,000 a month across all your accounts', 'It’s mainly a design tool, with scheduling built in'],
        ['Later', '1 account per network', '12 a month per account, and drafts count. 1 a month on YouTube', 'No statistics, Instagram Stories, or Instagram and Facebook carousels. It’s in Later’s help pages but not on its pricing page, so new customers may only be offered a 14-day trial. Check before you plan around it'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.meta, SOURCES.metaThreads, SOURCES.buffer, SOURCES.bufferPricing, SOURCES.metricoolFree, SOURCES.publer, SOURCES.publerNetworks, SOURCES.adobe, SOURCES.adobeLimits, SOURCES.laterFree])}. Meta’s limits are explained in <a href="${SCHEDULE_PATH}">our scheduling guide</a>. Free plans change often, so check the page before you move everything across.</p>
    </div>
  </section>

  <section id="not-free">
    <div class="wrap">
      <div class="section-head">
        <h2>Not <span class="hl">free</span></h2>
        <p>These come up in the same searches, but you’ll need to pay to keep scheduling.</p>
      </div>
      <ul class="helps">
        <li><b>Hootsuite</b><span>A 14-day trial, then a paid plan. There’s no free plan.</span></li>
        <li><b>Canva</b><span>You can design for free, but scheduling needs a paid plan such as Pro, at £13 a month for one person. Its education and nonprofit plans include it too.</span></li>
        <li><b>Kanosena</b><span>That’s us. We don’t have a free plan. ${esc(trialShort)}</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.hootsuite, SOURCES.buffer, SOURCES.canva, SOURCES.canvaPricing])}.</p>
    </div>
  </section>

  <section id="enough">
    <div class="wrap">
      <div class="section-head">
        <h2>Will free <span class="hl">be enough?</span></h2>
        <p>Often, yes. Work it out from what you’ll really post, not what you hope to.</p>
      </div>
      ${steps(esc, [
        ['Count your accounts', 'List the ones that bring you customers. A Facebook Page and an Instagram account make two. If that’s the whole list, Meta’s free tool covers it.'],
        ['Count your posts', 'Three posts a week is about 13 a month on each account. That’s just over Later’s 12. In Buffer or Publer, 10 waiting posts would last you a little over three weeks before a top-up.'],
        ['Check what you’d miss', 'Look at the last column of the table. Losing old posts after a day, or having no statistics, may matter more to you than the number of posts.'],
      ])}
    </div>
  </section>

  <section id="pay" class="band butter">
    <div class="wrap split">
      <h2>When it’s worth paying</h2>
      <div class="say">
      <p>Pay when a limit costs you time every week. That might be topping up a queue, swapping between tools or having no one else able to help. Our guide to <a href="${PRICES_PATH}">Hootsuite and Buffer alternatives</a> shows what the paid plans cost in pounds.</p>
      <p>Kanosena is a paid calendar ${photos ? 'that writes posts from your photos, or sends the ones you write' : 'for posts you write yourself'}. New accounts can only connect Facebook Pages, Instagram business or creator accounts linked to a Page, Threads, Bluesky, X, Telegram, Discord, Tumblr, and your own WordPress site or Listmonk server. ${list([...notYet, 'the rest'], 'conjunction')} aren’t open to new accounts yet, so choose another tool if you need one now. See <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      <p>Whichever you pick, the <a href="${CALENDAR_PATH}">UK social media calendar for 2027</a> is free to download and works alongside all of them.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Is Buffer free?', 'Yes, there’s a free plan for up to 3 accounts, with 10 posts waiting on each at a time and one user. Paid plans charge for each account you connect.'],
    ['Is Meta Business Suite free?', 'Yes. It’s Meta’s own tool for Facebook Pages and Instagram business or creator accounts. You only pay if you choose to run ads or buy one of Meta’s paid subscriptions.'],
    ['Is Hootsuite free?', 'No. It offers a 14-day trial and then paid plans.'],
    ['Which free scheduler works with LinkedIn?', 'Buffer, Publer, Adobe Express and Later all include it on their free plans. Metricool’s free plan leaves it out.'],
  ])}`,
  };
}

// Each tool's price for up to five accounts when paying monthly, with VAT, dearest first.
const bars = (esc, price) => {
  const least = (tool, covers) => {
    const { currency, monthly, vat } = prices.find((p) => p.tool === tool && p.covers.startsWith(covers));
    return [tool, Number(inPounds(currency, monthly, vat).slice(1))];
  };
  const rows = [
    least('Hootsuite Essentials', '5'), least('Buffer Essentials', '5'), least('Later Starter', '1'), least('Metricool Starter', 'Up to 5'),
    ['Kanosena Standard', Number(price.slice(1))],
  ].sort(([, a], [, b]) => b - a);
  return `<figure class="bars"><figcaption>A month, for up to five accounts</figcaption>
        <dl>${rows.map(([tool, pounds]) => `<div${tool.startsWith('Kanosena') ? ' class="ours"' : ''} style="--share:${Math.round((pounds / rows[0][1]) * 100)}%"><dt>${esc(tool)}</dt><dd>£${pounds}</dd></div>`).join('')}</dl>
        <p>With VAT where the tool adds it, paying month by month. Later covers one account on each network.</p>
      </figure>`;
};

function pricesPage(esc, { accountsPath, price, trialShort, allPlans, photos, tiers }) {
  return {
    path: PRICES_PATH,
    name: 'Hootsuite and Buffer alternatives',
    title: 'Hootsuite and Buffer alternatives: UK prices | Kanosena',
    description: 'What Buffer, Hootsuite, Later, Metricool and Kanosena cost a small UK business, in pounds with VAT, and who each one suits.',
    heroContent: hero(esc, {
      h1Html: 'Hootsuite and Buffer <span class="hl">alternatives</span>, with UK prices',
      lede: 'Here they are in pounds, with VAT. For two accounts, Buffer costs least of the ones we priced. With five, Later and Metricool can cost less. Hootsuite costs the most.',
      ctas: `<a class="btn btn-butter" href="#prices">See the prices</a>
        <a class="btn btn-ghost" href="#choose">Who each one suits</a>`,
      small: `Prices checked on ${COMPARE_CHECKED}. ${OWN_SITE}`,
    }),
    panel: bars(esc, price),
    body: `<section id="prices">
    <div class="wrap">
      <div class="section-head">
        <h2>What you’d <span class="hl">really pay</span></h2>
        <p>The smallest paid plan from each, for one person, per month. The pound prices include 20% VAT where the tool adds tax.</p>
      </div>
      ${table(esc, 'Monthly prices in pounds, including VAT', ['Tool and plan', 'Covers', 'Paying monthly', 'Paying for a year'], [
        ...prices.map((p) => [p.tool, p.covers, listed(p, p.monthly), listed({ ...p, currency: p.yearlyCurrency || p.currency }, p.yearly)]),
        ['Kanosena Standard', '5 accounts, on Facebook, Instagram, Threads, Bluesky, X, Telegram, Discord, Tumblr, WordPress and Listmonk only', `${price} (no VAT added)`, allPlans ? `About £${Math.round(tiers[0][3].slice(1) / 12)} (${tiers[0][3]} once a year, no VAT added)` : 'No yearly plan'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.bufferPricing, SOURCES.buffer, SOURCES.later, SOURCES.metricool, SOURCES.hootsuite, SOURCES.hootsuiteUk, SOURCES.hootsuiteMonthly, SOURCES.hmrc])}. We used HMRC’s January 2027 rates of $${RATES.$} and €${RATES['€']} to the pound, and rounded to the nearest pound. Later’s monthly price is worked out from the 25% it takes off for paying yearly. Hootsuite shows UK visitors its prices in pounds, but we could only open the dollar page. Its yearly price here is the one another UK tool, Postra, saw in December. Its monthly price is converted from dollars, so check it on Hootsuite’s site. Metricool lists euros and dollars, and doesn’t say which a UK card is charged in. In dollars, Starter is $25, or about £${Math.round(25 / RATES.$)}. Your bank’s rate will differ and it may add a fee.</p>
      <p class="fine">Publer is worth a look too. Its Professional plan starts at $5 a month before VAT for one account. The price for more is set by a selector on its site that we couldn’t read, so it isn’t in the table. Source: ${sourceList(esc, [SOURCES.publerPricing, SOURCES.publerVat])}.</p>
    </div>
  </section>

  <section id="vat">
    <div class="wrap split">
      <h2>Why VAT matters here</h2>
      <div class="say">
      <p>If you’re registered for VAT, you can usually claim it back or account for it yourself, so compare the prices before VAT. If you’re not registered, the VAT is part of what you pay.</p>
      <p>Buffer, for example, bills everyone in US dollars and adds UK VAT unless you give it a VAT number. Metricool says it doesn’t charge VAT to customers outside the EU. HMRC expects overseas suppliers like that to start adding it for businesses that aren’t registered from 01/04/2027, if the law passes. Steady Lamp Ltd, which runs Kanosena, isn’t registered for VAT, so we don’t add any and you can’t claim any back from us.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.bufferVat, SOURCES.metricoolVat, SOURCES.hmrcVat])}.</p>
      </div>
    </div>
  </section>

  <section id="choose">
    <div class="wrap">
      <div class="section-head">
        <h2>Who each <span class="hl">one suits</span></h2>
        <p>Price is only part of it. Check that a tool supports every account you need before anything else.</p>
      </div>
      <ul class="helps">
        <li><b>Meta Business Suite</b><span>You only post to Facebook and Instagram. It’s free, so try it before you pay for anything.</span></li>
        <li><b>Buffer</b><span>You have a few accounts on different platforms. You pay for each account, so it’s cheap for two and adds up as you grow. There’s a free plan for three.</span></li>
        <li><b>Metricool</b><span>You run more than one brand. Its Starter price covers up to five, and there’s a free plan for one.</span></li>
        <li><b>Later</b><span>You have one account on each network. Starter allows 30 posts a month on each.</span></li>
        <li><b>Hootsuite</b><span>You have a team and many accounts. Its larger plans charge per person, and accounts are unlimited from Professional up. That’s a lot to pay for if you work alone.</span></li>
        <li><b>Kanosena</b><span>${photos ? 'You have photos of your work and no time to write. It writes the Facebook and Instagram posts and schedules them, and you pay' : `You write your own posts for Facebook and Instagram and want a simple calendar ${allPlans ? 'with prices' : 'at one price'}`} in pounds. New accounts can also connect Threads, Bluesky, X, Telegram, Discord, Tumblr and your own WordPress site.</span></li>
      </ul>
      <p class="guide-link">Know how many accounts you have? <a href="${BASICS_PATH}social-media-tool-price-calculator/">Work out what each tool would cost you</a>. Or see every plan from <a href="${BASICS_PATH}buffer-pricing-uk/">Buffer</a>, <a href="${BASICS_PATH}hootsuite-pricing-uk/">Hootsuite</a>, <a href="${BASICS_PATH}metricool-pricing-uk/">Metricool</a>, <a href="${BASICS_PATH}later-pricing-and-alternatives/">Later</a> and <a href="${BASICS_PATH}sprout-social-pricing-and-alternatives/">Sprout Social</a>.</p>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>When not to choose Kanosena</h2>
      <div class="say">
      <p>We’re new and we do less than the bigger names. New Kanosena accounts can only connect Facebook Pages, Instagram, Threads, Bluesky, X, Telegram, Discord, Tumblr, WordPress and Listmonk. Pick another tool if you need ${list(notYet)} today. On price alone, Buffer, Later and Metricool can all cost less than we do for up to five accounts, and for six if you work alone.</p>
      <p>If we do sound right, ${allPlans ? 'pick from four plans by how many channels you need.' : 'there’s one plan.'} ${esc(trialShort)} Check <a href="${accountsPath}">which accounts you can connect</a> first, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  <section id="switch">
    <div class="wrap">
      <div class="section-head">
        <h2>Before you <span class="hl">switch</span></h2>
        <p>Do it in this order so nothing gets lost or posted twice.</p>
      </div>
      ${steps(esc, [
        ['Find your renewal date', 'If you paid for a year, look up when it ends and whether you’d get anything back. Set a reminder a week before.'],
        ['Copy out what’s waiting', 'Don’t expect scheduled posts to move with you. Save the words, pictures and times, and any statistics you want to keep.'],
        ['Run one week in the new tool', 'Connect one account and schedule a few posts there. Take the same posts out of the old queue first, so nothing is posted twice. Once those have gone out properly, move the rest across, and take each post out of the old queue as you move it.'],
      ])}
    </div>
  </section>

  ${faq(esc, [
    ['What is the cheapest alternative to Hootsuite?', 'Free, if Meta Business Suite or a free plan from Buffer or Metricool covers your accounts. Of the paid plans we priced, Buffer Essentials costs least for two accounts.'],
    ['How much does Hootsuite cost in the UK?', `Its smallest plan, Essentials, was £59 a month before VAT for UK visitors on 27/12/2026, if you pay for a year. That’s about ${inPounds('£', 59)} with VAT. Paying month by month costs more: the list price is $99, or about ${inPounds('$', 99)} with VAT at January 2027 rates.`],
    ['Does Buffer charge VAT in the UK?', 'Yes, unless you enter a VAT number at checkout. It bills in US dollars, so the amount in pounds changes with the exchange rate.'],
  ])}`,
  };
}

function costPage(esc, { hubPath, price, allPlans, photos }) {
  return {
    path: COST_PATH,
    name: 'Social media management costs',
    title: 'Social media management costs in the UK | Kanosena',
    description: 'What small UK businesses pay for social media: your own time, a scheduling tool, a freelancer, an agency or a new hire, with published prices.',
    heroContent: hero(esc, {
      h1Html: 'What social media management <span class="hl">costs in the UK</span>',
      long: true,
      lede: `Two UK companies we compared charge £350 to £1,500 a month, before any VAT, to write and post for you. The smallest plan of a scheduling tool costs from nothing to roughly £90 to £100 a month, and you do ${photos ? 'most of ' : ''}the writing.`,
      ctas: `<a class="btn btn-butter" href="#compare">Compare the options</a>
        <a class="btn btn-ghost" href="#questions-to-ask">Questions to ask first</a>`,
      small: `Published prices, checked on ${COMPARE_CHECKED}. We make a scheduling tool, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['Do it yourself', 'Free', 'Plus your own time'],
      ['A scheduling tool', `Free to ${inPounds('$', 99)} a month`, `For the smallest plan. You do ${photos ? 'most of ' : ''}the writing`],
      ['A freelancer', '£326 a day', 'On average'],
      ['A monthly package', '£350 to £1,500 a month', 'Some start at £99'],
      ['A full-time employee', '£25,000 a year or more', 'Plus National Insurance and pension'],
    ]),
    body: `<section id="compare">
    <div class="wrap">
      <div class="section-head">
        <h2>Five ways to <span class="hl">get it done</span></h2>
        <p>The real difference is who does the work. The less you pay, the more of it is yours.</p>
      </div>
      ${table(esc, 'Ways to manage social media and what they cost', ['Option', 'Cost', 'What you get', 'What you still do'], [
        ['Do it yourself', 'Free | Plus your time. Two hours a week is about £110 a month at the National Living Wage', 'Full control, with free tools such as Meta Business Suite', 'Everything'],
        ['A scheduling tool', `Free, or up to about ${inPounds('$', 99)} a month | With VAT, for the smallest paid plans we compared`, 'A calendar that posts for you at the times you choose', photos ? 'Pictures, replies and most of the words' : 'Ideas, words, pictures and replies'],
        ['A freelancer by the day', '£326 a day | On average', 'Someone experienced for a set piece of work, such as a month of posts', 'Brief them, check the work and usually reply to customers'],
        ['A monthly package', '£350 to £1,500 a month | Before any VAT, in the examples below. Some start at £99', 'Posts written and scheduled for you', 'Approve posts, send photos and answer enquiries unless it’s included'],
        ['A full-time employee', '£25,000 to £50,000 a year | Plus National Insurance and pension', 'Someone who knows your business and can react the same day', 'Manage them, and cover holidays'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [
        ['National Living Wage and employer rates, 2026 to 2027 (GOV.UK)', 'https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027'],
        ['National Living Wage from April 2027 (GOV.UK)', 'https://www.gov.uk/government/news/lpc-recommendations-take-the-national-living-wage-to-1321'],
        ['Social media manager day rates, 2026 (YunoJuno)', 'https://www.yunojuno.com/freelancer-rates-job-role/social-media-manager'],
        ['Social media manager salaries (National Careers Service)', 'https://nationalcareers.service.gov.uk/job-profiles/social-media-manager'],
      ])}. YunoJuno’s average comes from bookings on its own site, which covers more than the UK. The top figure is Hootsuite’s US price of $99, converted with VAT. We couldn’t see its monthly price in pounds. Tool prices are worked out in our guide to <a href="${PRICES_PATH}">Hootsuite and Buffer alternatives</a>.</p>
    </div>
  </section>

  <section id="packages">
    <div class="wrap">
      <div class="section-head">
        <h2>Real package <span class="hl">prices</span></h2>
        <p>These two UK companies publish their prices, and they show how much the number of posts can vary for similar money. We’re not recommending either.</p>
      </div>
      ${table(esc, 'Published UK social media packages', ['Company', 'Smallest package', 'Largest package', 'VAT'], [
        ['Made Simple Media', '£350 a month for 3 posts a week', '£550 a month for 7 posts a week', 'Added on top'],
        ['Infoserve', 'From £550 a month for 4 posts a month on 2 platforms', 'From £1,500 a month for 12 posts a month on 4 platforms, with community management included. Ask whether that covers replies', 'Not stated'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [
        ['Made Simple Media', 'https://madesimplemedia.co.uk/social-media'],
        ['Infoserve', 'https://infoserve.com/social-media'],
        ['Social media marketing price guide (Bark)', 'https://bark.com/en/gb/social-media-marketing/social-media-marketing-price-guide'],
      ])}. Bark’s guide, which refers to 2024, gives a UK average of £300 to £500 a month. Cheaper packages exist, from £99 a month at ${sourceList(esc, [['Accotax', 'https://accotax.co.uk/social-media-marketing-packages/']])}, though its packages include a set number of new page likes. Always check who writes the posts and what else is in the price.</p>
    </div>
  </section>

  <section id="hiring">
    <div class="wrap split">
      <h2>What an employee really costs</h2>
      <div class="say">
      <p>On a starting salary of £25,000, employer National Insurance is 15% of everything above £5,000. That adds £3,000 and brings the total to £28,000 a year, or about £2,333 a month, before pension, equipment and holiday cover.</p>
      <p>Many small employers can claim the Employment Allowance, which takes up to £10,500 a year off their National Insurance bill. The starting salary only just clears the legal minimum for a 37.5 hour week, and it won’t from April 2027. The National Living Wage goes up to £13.21 an hour then, which is £25,760 a year for the same week. If there isn’t a full week of work, compare a part-time role with a freelancer.</p>
      </div>
    </div>
  </section>

  <section id="choose">
    <div class="wrap">
      <div class="section-head">
        <h2>Which one <span class="hl">fits you</span></h2>
        <p>Start with the thing that stops you posting now.</p>
      </div>
      <ul class="helps">
        <li><b>You forget, or you’re busy at posting time</b><span>A scheduling tool is enough. Write a week of posts in one sitting. Try a <a href="${FREE_PATH}">free one</a> first.</span></li>
        <li><b>You don’t know what to say</b><span>Try our <a href="${hubPath}">guides by trade</a> and the <a href="${CALENDAR_PATH}">UK calendar for 2027</a> before you pay anyone.</span></li>
        <li><b>You have ideas but no time to write</b><span>A freelancer, a small package or one of the <a href="${AI_TOOLS_PATH}">AI tools that write posts</a>${photos ? ', ours included' : ''}. You’ll still need to send photos and facts, because nobody else is on the job with you.</span></li>
        <li><b>Messages go unanswered all day</b><span>Ask for replies to be included, or give the job to someone on your team. More posts won’t fix it.</span></li>
      </ul>
    </div>
  </section>

  <section id="questions-to-ask">
    <div class="wrap">
      <div class="section-head">
        <h2>Before you <span class="hl">sign anything</span></h2>
        <p>Two quotes for the same price can cover very different work.</p>
      </div>
      <ul class="helps">
        <li><b>How many posts, and on which platforms?</b><span>Ask whether one post shared to two platforms counts once or twice.</span></li>
        <li><b>Who approves them?</b><span>You should see every post before it goes out, especially prices and claims.</span></li>
        <li><b>Who owns the accounts?</b><span>Keep them in your name. Give access through the platform’s own settings and don’t share your password.</span></li>
        <li><b>How do I leave?</b><span>Get the notice period in writing, and check that you keep the posts and pictures.</span></li>
        <li><b>How will we know it’s working?</b><span>Agree on enquiries or bookings. Be wary of anyone who promises a number of followers.</span></li>
        <li><b>Does the price include VAT?</b><span>If you’re not VAT registered, £350 plus VAT costs you £420.</span></li>
      </ul>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>Kanosena is a scheduling tool ${allPlans ? 'that costs from' : 'at'} ${esc(price)} a month. ${photos ? 'Choose photos of your work and it writes the posts and schedules them, or write your own.' : 'You write your own posts and we send them out when you’ve told us to.'} We don’t manage your accounts or reply to customers for you, so if that’s what you need, a person is the better choice.</p>
      <p>You can <a href="/#try">try the calendar demo</a> without signing up, or see <a href="/#pricing">what’s included and how the trial works</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['How much does a social media manager cost in the UK?', 'The National Careers Service gives £25,000 a year for a starter and £50,000 with experience. Freelancers on YunoJuno average £326 a day, a figure that covers more than the UK.'],
    ['How much should a small business spend on social media?', 'There’s no right figure. Start with what one new customer is worth to you, then ask how many the spending would need to bring in each month to pay for itself.'],
    ['Is it cheaper to do it myself?', 'In cash, yes. Count your hours too. If two hours a week of posting stops you doing paid work, a tool or some help may cost you less.'],
  ])}`,
  };
}

function aiToolsPage(esc, { hubPath, price, allPlans, photos }) {
  return {
    path: AI_TOOLS_PATH,
    name: 'AI social media tools with UK prices',
    title: 'AI social media tools for UK businesses: prices compared',
    description: 'What AI tools that write your social posts cost in the UK, from free to about £95 a month, who runs each one and what to check before you pay.',
    heroContent: hero(esc, {
      h1Html: 'AI social media tools, with <span class="hl">UK prices</span>',
      lede: `Tools that plan and write posts for a UK business cost from £19 to about £95 a month on their smallest plans. You can also get help with the words for free. ${photos ? 'We make one too: Kanosena writes posts from your photos, and we say below who it suits.' : 'Kanosena isn’t one of these: with us, you write your own posts.'}`,
      ctas: `<a class="btn btn-butter" href="#prices">See the prices</a>
        <a class="btn btn-ghost" href="#before">Check before you pay</a>`,
      small: `Each company’s own pages, read on ${AI_TOOLS_CHECKED}. We haven’t tested these tools. We make Kanosena, a scheduling tool, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['Help with the words', 'Free', 'Buffer’s assistant, or any chatbot'],
      ['Writes for any business', '£19 to £50 a month', 'Postra and Meet Meg'],
      ['Made for your line of work', '£49 to £95 a month', 'Pubs, restaurants and trades'],
    ]),
    body: `<section id="prices">
    <div class="wrap">
      <div class="section-head">
        <h2>What they <span class="hl">cost</span></h2>
        <p>The smallest paid plan on each price list. All of them plan or write posts for you, then send them out.</p>
      </div>
      ${table(esc, 'AI social media tools and their UK prices', ['Tool', 'Made for', 'Price a month', 'What you get', 'Free trial'], [
        ['Postra', 'Any business', '£19. No VAT added', '4 accounts and unlimited posts, with AI for words, pictures and video. Facebook, Instagram, TikTok, LinkedIn, Pinterest, Threads, Bluesky, Mastodon and Telegram. X, YouTube and Google Business Profile need a bigger plan', '5 days, card not needed'],
        ['Venuesmith', 'Pubs, bars, restaurants and cafés', '£49', '1 location and 60 posts on Instagram and Facebook', '14 days, card not needed'],
        ['Meet Meg', 'Any business', '£50', 'Up to 8 posts on LinkedIn, Facebook and X. No Instagram. It reads your website first. There’s a small free plan after the trial', '14 days of the bigger Pro plan, card not needed'],
        ['Ready Pip', 'Hospitality', '£59', 'Up to 20 posts on Instagram and Facebook, with one picture each. It’s early access. The pricing page lists Google Business and review alerts too, but its terms don’t', '14 days, card not needed'],
        ['Mitch', 'Trades', '£79', 'Facebook and Instagram posts from photos your team sends in, for 3 people. Its terms, dated 06/08/2026, say there’s no paid product yet, only a waiting list, though the pricing page offers a trial. Check it’s open', '14 days, card not needed'],
        ['Pip Social', 'Pubs and restaurants', '£79 plus VAT, so about £95', '1 venue, paid three months at a time. Includes £20 a month of adverts on Facebook and Instagram', '45 days. Doesn’t say if you need a card'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [AI_SOURCES.postra, AI_SOURCES.postraPlans, AI_SOURCES.venuesmith, AI_SOURCES.meg, AI_SOURCES.megHow, AI_SOURCES.readyPip, AI_SOURCES.readyPipTerms, AI_SOURCES.mitch, AI_SOURCES.mitchTerms, AI_SOURCES.pip])}. Where we don’t mention VAT, the tool’s pricing page doesn’t either, so ask. We left out tools that don’t publish a price or don’t say they can post for you.</p>
    </div>
  </section>

  <section id="free">
    <div class="wrap">
      <div class="section-head">
        <h2>Try the free way <span class="hl">first</span></h2>
        <p>If you only get stuck on the words, you may not need to pay for a new tool.</p>
      </div>
      ${steps(esc, [
        ['Give it real facts', 'Open any chatbot. Paste in what you did this week, where, what it cost and how to book. Ask for three short Facebook posts in plain British English.'],
        ['Cut what isn’t true', 'Take out anything you didn’t tell it. Watch for made-up awards, prices, years in business and customer quotes.'],
        ['Schedule them for nothing', 'Meta Business Suite is free for Facebook and Instagram. Buffer’s free plan covers three accounts and has an AI assistant built in.'],
      ])}
      <p class="guide-link">See the <a href="${FREE_PATH}">free schedulers compared</a>, and example posts for your line of work in our <a href="${hubPath}">guides by trade</a>.</p>
      <p class="fine">Sources: ${sourceList(esc, [AI_SOURCES.bufferAi, SOURCES.bufferPricing, SOURCES.meta])}.</p>
    </div>
  </section>

  <section id="who">
    <div class="wrap">
      <div class="section-head">
        <h2>Who’s behind <span class="hl">each one</span></h2>
        <p>You’ll be giving a tool access to your accounts, so look up who runs it. Several of these companies are new. So is ours, set up in October 2026.</p>
      </div>
      ${table(esc, 'Who runs each tool and whether you approve posts', ['Tool', 'Run by', 'Do you approve each post?'], [
        ['Postra', 'B K Company, a UK partnership in London', 'You can send a link for someone to see and approve a post. Its terms say you must check what the AI writes. We didn’t find whether a post can go out without a yes'],
        ['Venuesmith', 'Rivoro Studio Ltd, company 17226090, set up in May 2026', 'Yes, unless you switch on auto-approve'],
        ['Meet Meg', 'Its terms, privacy and pricing pages don’t name a company', 'Yes'],
        ['Ready Pip', 'Ready Pip Ltd, company 17265908, set up in June 2026', 'Yes'],
        ['Mitch', 'Getmitch.ai LLC, under the law of Colorado in the US', 'Yes'],
        ['Pip Social', 'FortitudeOS Ltd, company 17347903, set up in July 2026', 'Yes'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [AI_SOURCES.postraPlans, AI_SOURCES.postraTerms, AI_SOURCES.venuesmith, AI_SOURCES.venuesmithTerms, AI_SOURCES.megHow, AI_SOURCES.megTerms, AI_SOURCES.readyPipTerms, AI_SOURCES.mitchTerms, AI_SOURCES.mitch, AI_SOURCES.pipTerms])}. The dates come from Companies House: ${sourceList(esc, [['Rivoro Studio', COMPANIES_HOUSE + '17226090'], ['Ready Pip', COMPANIES_HOUSE + '17265908'], ['FortitudeOS', COMPANIES_HOUSE + '17347903']])}. You can look up any UK company there by its number.</p>
    </div>
  </section>

  <section id="before">
    <div class="wrap">
      <div class="section-head">
        <h2>Before you <span class="hl">pay</span></h2>
        <p>Use the trial to answer these. Bring a real week of your own work, not a test post.</p>
      </div>
      <ul class="helps">
        <li><b>Does it invent things?</b><span>Read ten posts and underline every fact. If you didn’t supply it, where did it come from?</span></li>
        <li><b>Can anything go out without you?</b><span>Look for a setting that approves posts by itself, and make sure it’s off.</span></li>
        <li><b>Does it use your photos?</b><span>Customers want to see your food, your team and your work. A made-up picture of a job you didn’t do can mislead them.</span></li>
        <li><b>Does it post where you need?</b><span>Check every account by name. Some leave out Instagram, others LinkedIn or Google.</span></li>
        <li><b>What will you really pay?</b><span>Ask about VAT, the shortest time you can sign up for and what happens when you run out of posts.</span></li>
        <li><b>How do you leave?</b><span>Find the cancel button during the trial. Then remove the tool’s access in Facebook’s settings too.</span></li>
      </ul>
    </div>
  </section>

  <section id="rules">
    <div class="wrap split">
      <h2>You’re still responsible</h2>
      <div class="say">
        <p>The UK’s advertising rules don’t change because a computer wrote the words. You need to be able to prove what your post claims, and reviews have to come from real customers.</p>
        <p>You don’t usually have to say that you used AI. The test is whether people would be misled. In one case, the regulator ruled against a shoe seller whose adverts used AI pictures and claims about a handmade product that it gave no evidence for. A small note wouldn’t normally fix that.</p>
        <p class="fine">Source: ${sourceList(esc, [AI_SOURCES.asa])}, dated 07/12/2026. General information, not legal advice.</p>
      </div>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
        <p>${photos
          ? `Kanosena is a scheduling tool ${allPlans ? 'that costs from' : 'at'} ${esc(price)} a month. Choose photos of your work and it writes the posts and schedules them, or write your own. One press schedules the posts from your photos, and any it isn’t sure about wait for you. None goes out before the next day. After that they go out by themselves, so read them in the calendar first, or tick “Ask me before every post”. Posts from photos can go to ${PHOTO_CHANNELS}. It starts from your photos, so if you want a tool to come up with posts without them, one of the others here is a better choice.`
          : `Kanosena is a calendar for posts you write yourself, ${allPlans ? 'from' : 'at'} ${esc(price)} a month. It doesn’t write posts for new accounts. If you want a tool to come up with the words, one of the others here is a better choice.`}</p>
        <p>${photos ? 'It suits you if you take photos as you work and have no time to write about them' : 'It suits you if you already know what to say, or draft it with a chatbot, and want it to go out on time'}. You can <a href="/#try">try the calendar demo</a> without signing up, or see <a href="/#pricing">what’s included and how the trial works</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['What is the best AI tool for social media for a small UK business?', 'We can’t name a best one, because we haven’t tested them side by side. If you run a pub or restaurant, look at Venuesmith, Ready Pip or Pip Social. If you’re in the trades, look at Mitch, once you’ve checked it’s open. For any other business, compare Postra and Meet Meg. Try the free way first.'],
    ['Can AI run my social media for me?', 'It can suggest ideas, write drafts and send them out. It can’t know what happened in your business this week, take the photo or answer a customer properly. Somebody still has to check each post.'],
    ['Is there a free AI tool for social media posts?', 'Yes. Buffer’s AI Assistant works on its free plan, and most chatbots have a free version. Both can help with the words, and you’ll need to check them.'],
    ['Do I have to say a post was written by AI?', 'Not usually, in the UK. The Advertising Standards Authority looks at whether people would be misled. Each platform can have its own rules on top, so check there too.'],
  ])}`,
  };
}

export const comparePages = (esc, paths) => [freePage(esc, paths), pricesPage(esc, paths), aiToolsPage(esc, paths), costPage(esc, paths)];
