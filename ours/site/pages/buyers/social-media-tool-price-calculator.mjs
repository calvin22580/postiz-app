// OURS (2026-12-27): Social media tool price calculator (/guides/social-media-tool-price-calculator/). The rules at the top of
// compare.mjs apply here too. Each tool's prices come from `quotes` in its own
// pricing guide, so change them there. public/tool-prices.js does the sums the
// visitor asks for, from the figures this page carries.
import { BASICS_PATH, TELEGRAM, answers, faq, hero, sourceList, table } from '../basics.mjs';
import { FREE_PATH, RATES, VAT, inPounds } from '../compare.mjs';
import * as buffer from './buffer-pricing-uk.mjs';
import * as hootsuite from './hootsuite-pricing-uk.mjs';
import * as later from './later-pricing-and-alternatives.mjs';
import * as metricool from './metricool-pricing-uk.mjs';
import * as sprout from './sprout-social-pricing-and-alternatives.mjs';
import { paidCalendar } from '../company.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'social-media-tool-price-calculator/',
  name: 'Social media tool price calculator',
  short: 'Say how many accounts and people you have, and see what each tool costs in pounds.',
};

const NETWORKS = ['Facebook Pages', 'Instagram', 'Google Business Profile', 'LinkedIn', 'TikTok', 'X', 'Threads', 'Bluesky', 'Pinterest', 'YouTube'];
const without = (...names) => NETWORKS.filter((name) => !names.includes(name));
const MOST_ACCOUNTS = 30;
const MOST_PEOPLE = 5;

const TOOLS = [
  { module: buffer, posts: NETWORKS },
  { module: metricool, posts: NETWORKS, note: 'Metricool doesn’t add VAT for UK customers today. That may change on 01/04/2027.' },
  { module: later, posts: without('Google Business Profile', 'X', 'Bluesky') },
  { module: hootsuite, posts: without('Google Business Profile') },
  { module: sprout, posts: NETWORKS },
];

const SOURCES = {
  buffer: ['Buffer pricing', 'https://buffer.com/pricing'],
  metricool: ['Metricool pricing', 'https://metricool.com/pricing/'],
  metricoolVat: ['Metricool on VAT', 'https://help.metricool.com/why-am-i-being-charged-vat-on-my-invoice-1t57v'],
  later: ['Later pricing', 'https://later.com/pricing/'],
  laterNetworks: ['Networks Later supports', 'https://help.later.com/en/articles/14681217'],
  hootsuiteNetworks: ['Networks Hootsuite supports', 'https://help.hootsuite.com/s/article/connect-social'],
  sprout: ['Sprout Social pricing', 'https://sproutsocial.com/pricing/'],
  sproutMonthly: ['Sprout Social’s month-by-month prices, seen on 02/12/2026 (ContentStudio)', 'https://contentstudio.io/blog/sprout-social-pricing'],
  sendible: ['Sendible’s price in pounds, seen on 19/12/2026 (Schedchie)', 'https://www.schedchie.com/prices/sendible'],
  publer: ['Publer’s prices, 30/10/2026 (Blotato)', 'https://www.blotato.com/blog/publer-pricing'],
  bufferCharity: ['Buffer’s charity discount', 'https://support.buffer.com/articles/buffers-nonprofit-discount-5DWYhyusYn'],
  bufferNetworks: ['Networks Buffer supports', 'https://support.buffer.com/articles/connecting-your-channels-to-buffer-HvWLgAJvL9'],
  metricoolNetworks: ['Networks Metricool supports', 'https://help.metricool.com/whats-a-brand-in-metricool-and-how-does-it-work-5l78b'],
  laterLimits: ['What each Later plan includes', 'https://help.later.com/en/articles/14691969'],
  sproutNetworks: ['What Sprout Social can post', 'https://support.sproutsocial.com/hc/en-us/articles/15632585403021-What-types-of-posts-can-I-publish-in-Sprout'],
  hmrc: ['HMRC exchange rates, January 2027', 'https://www.trade-tariff.service.gov.uk/exchange_rates/view/2027-1'],
};

// A tool's cheapest plan for every size, in pounds before VAT: [plan, paid monthly, paid yearly].
// Metricool and Later price by sets of accounts, one on each network, so their sizes count sets.
const cheapest = ({ quotes }, units, people) => {
  const found = quotes.flatMap(({ plan, currency, sets = 1, quote }) => {
    const price = quote(units * sets, people);
    return price ? [[plan, ...[price.monthly, price.yearly].map((amount) => Number((amount / RATES[currency]).toFixed(2)))]] : [];
  });
  return found.sort((a, b) => a[2] - b[2])[0] ?? null;
};
const sizes = (length, cell) => Array.from({ length }, (_, i) => cell(i + 1));

export const figures = (tiers) => ({
  networks: NETWORKS,
  vat: VAT,
  tools: [
    ...TOOLS.map(({ module, posts, note }) => {
      const [{ tool, currency, addsVat, sets, xEach }] = module.quotes;
      return {
        tool, posts, note, vat: addsVat, sets: Boolean(sets), guide: module.guide.path, x: xEach && Number((xEach / RATES[currency]).toFixed(2)),
        prices: sizes(MOST_PEOPLE, (people) => sizes(sets ? 10 : MOST_ACCOUNTS, (units) => cheapest(module, units, people))),
      };
    }),
    {
      tool: 'Kanosena', posts: ['Facebook Pages', 'Instagram', 'X', 'Bluesky'], xNote: 'Kanosena sends up to 100 posts a month to X, counting replies, without links for now.', vat: false, sets: false, guide: '/#pricing',
      prices: sizes(MOST_PEOPLE, (people) => sizes(MOST_ACCOUNTS, (accounts) => {
        const [name, , month, year] = tiers.find(([, channels], i) => channels >= accounts && (people === 1 || i > 0));
        return [name, Number(month.slice(1)), Number((year.slice(1) / 12).toFixed(2))];
      })),
    },
  ],
});

export function page(esc, { accountsPath, price, trialShort, tiers, photos }) {
  const data = figures(tiers);
  const cost = (name, accounts, people, sets = 1) => {
    const { vat, sets: bySet, prices } = data.tools.find(({ tool }) => tool === name);
    const [plan, monthly] = prices[people - 1][(bySet ? sets : accounts) - 1];
    return { plan, pounds: '£' + Math.round(monthly * (vat ? VAT : 1)).toLocaleString('en-GB') };
  };
  // The cheapest and dearest of the other tools, which post to far more networks than we do.
  const range = (accounts, people) => {
    const found = data.tools.slice(0, -1).map(({ tool }) => ({ tool, ...cost(tool, accounts, people) }));
    const amount = ({ pounds }) => Number(pounds.slice(1).replace(',', ''));
    found.sort((a, b) => amount(a) - amount(b));
    return [found[0], found[found.length - 1]];
  };
  const [least, most] = range(5, 1);
  const [leastForTwo, mostForTwo] = range(5, 2);
  const EXAMPLES = [
    ['3 accounts, 1 person', 3, 1],
    ['5 accounts, 1 person', 5, 1],
    ['5 accounts, 2 people', 5, 2],
  ];
  return {
    ...guide,
    title: 'Social media tool price calculator, in pounds | Kanosena',
    description: 'Work out what Buffer, Hootsuite, Later, Metricool, Sprout Social and Kanosena cost in pounds for your accounts and your team, with or without VAT.',
    heroContent: hero(esc, {
      h1Html: 'Social media tool <span class="hl">price calculator</span>',
      lede: 'Say how many accounts you have on each network and how many people post. You’ll see the cheapest paid plan that fits from six tools, in pounds, and which tools leave out a network you need.',
      ctas: `<a class="btn btn-butter" href="#calculator">Work out my price</a>
        <a class="btn btn-ghost" href="#how">How we work it out</a>`,
      small: `Prices checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['5 accounts, 1 person', `${least.pounds} to ${most.pounds} a month`, `${least.tool} costs least. Hootsuite and Sprout Social cost most`],
      ['5 accounts, 2 people', `${leastForTwo.pounds} to ${mostForTwo.pounds} a month`, `${leastForTwo.tool} to ${mostForTwo.tool}, not counting ours`],
      ['Facebook and Instagram only', 'Free', 'With Meta Business Suite. Try it before you pay for anything'],
    ]),
    body: `<section id="calculator" class="band butter ph-no-capture">
    <div class="wrap split">
      <div><h2>Your accounts</h2>
        <p>Count each Facebook Page, Instagram account and profile you want to post to. Nothing you choose is sent to us or saved.</p>
        <noscript><p>The calculator needs JavaScript. The table below shows the most common sizes without it.</p></noscript></div>
      <div class="checker prices">
        <div class="controls" hidden>
          <fieldset><legend>Accounts on each network</legend>
            <div class="counts">${NETWORKS.map((name, i) => `<label>${esc(name)}<select data-network="${esc(name)}">${[0, 1, 2, 3, 4, 5].map((n) => `<option${n === (i < 2 ? 1 : 0) ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div>
          </fieldset>
          <p><label for="people">People who’ll use it</label><select id="people">${sizes(MOST_PEOPLE, (n) => `<option>${n}</option>`).join('')}</select></p>
          <fieldset><legend>How you’d pay</legend>
            <label><input type="radio" name="pay" value="1" checked> Month by month</label>
            <label><input type="radio" name="pay" value="2"> A year at once</label>
          </fieldset>
          <fieldset><legend>VAT</legend>
            <label><input type="radio" name="vat" value="add" checked> I’m not VAT registered</label>
            <label><input type="radio" name="vat" value="leave"> I’m VAT registered, so show prices before VAT</label>
          </fieldset>
        </div>
        <figure class="bars" id="result" hidden><figcaption role="status"></figcaption><dl></dl><p id="left-out"></p><p id="also"></p></figure>
      </div>
    </div>
    <script type="application/json" id="figures">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
  </section>

  <section id="sizes">
    <div class="wrap">
      <div class="section-head">
        <h2>The most <span class="hl">common sizes</span></h2>
        <p>What you’d pay each month if you pay month by month and aren’t registered for VAT. Each has one account on each network.</p>
      </div>
      ${table(esc, 'Cheapest paid plan that fits, a month', ['Tool', ...EXAMPLES.map(([name]) => name)], data.tools.map(({ tool }) => [
        tool, ...EXAMPLES.map(([, accounts, people]) => {
          const { plan, pounds } = cost(tool, accounts, people);
          return `${pounds} | ${plan}`;
        }),
      ]), ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.buffer, SOURCES.metricool, SOURCES.metricoolVat, SOURCES.later, hootsuite.HOOTSUITE.plans, hootsuite.HOOTSUITE.pounds, hootsuite.HOOTSUITE.standard, hootsuite.HOOTSUITE.monthly, SOURCES.sprout, SOURCES.sproutMonthly, SOURCES.hmrc])}. VAT is included where the tool adds it. Metricool and Kanosena don’t add any today. Later has no Google Business Profile, X or Bluesky, and Kanosena only posts to Facebook, Instagram, Bluesky and X from this list, so check your networks above first.</p>
    </div>
  </section>

  <section id="how">
    <div class="wrap">
      <div class="section-head">
        <h2>How we <span class="hl">work it out</span></h2>
        <p>We start from each tool’s list price, then do the same sum for all of them.</p>
      </div>
      <ul class="helps">
        <li><b>The cheapest paid plan that fits</b><span>It’s the lowest paid price with room for your accounts and people. A dearer plan may add things you want, such as an inbox or approvals. Check post limits too: Later Starter allows 30 posts a month on each account.</span></li>
        <li><b>Dollars and euros into pounds</b><span>We use HMRC’s rates for January 2027: $${RATES.$} and €${RATES['€']} to the pound. Your bank’s rate will differ, and it may add a fee.</span></li>
        <li><b>VAT where it’s added</b><span>Buffer, Later, Hootsuite and Sprout Social all have VAT on top. Metricool says it doesn’t charge it outside the EU. Steady Lamp Ltd, which runs Kanosena, isn’t registered for VAT.</span></li>
        <li><b>One of each, or several</b><span>Metricool and Later sell sets with one account on each network. Two Facebook Pages means two sets, so the price can jump.</span></li>
      </ul>
      <p class="fine">Which networks each tool posts to: ${sourceList(esc, [SOURCES.bufferNetworks, SOURCES.metricoolNetworks, SOURCES.laterNetworks, SOURCES.hootsuiteNetworks, SOURCES.sproutNetworks, SOURCES.laterLimits])}. On Buffer and Later, YouTube means Shorts. Hootsuite’s yearly prices are the ones another UK tool saw from the UK, except Standard’s, which is from a UK review in August. Its monthly ones are converted from dollars. Sprout Social’s month-by-month prices come from ContentStudio, apart from Essentials. It doesn’t say how many people can share Essentials, so ask before you sign up. Later’s monthly prices are worked out from the 25% it takes off for paying yearly. We left out Publer because its price page didn’t show us its prices. Another tool’s review in October put its Professional plan at about $4 an account and $2 for each extra person, before VAT. That would cost less than our Team plan for two people. Source: ${sourceList(esc, [SOURCES.publer])}.</p>
      <p class="guide-link">More on each one: ${TOOLS.map(({ module }) => `<a href="${module.guide.path}">${esc(module.quotes[0].tool)}</a>`).join(', ')}. Want to pay nothing? See <a href="${FREE_PATH}">free schedulers compared</a>.</p>
    </div>
  </section>

  <section id="kanosena">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>${paidCalendar(photos)}, from ${price} a month. On price alone, Buffer, Later and Metricool can all cost less than we do for up to five accounts, and for six if you work alone.</p>
      <p>For two people sharing four to ten accounts on Facebook, Instagram, Bluesky and X, our Team plan costs least of the six here at ${tiers[1][2]} a month, if you pay monthly and aren’t VAT registered. Sendible isn’t in the calculator. For two or more people it costs less than our Team plan for up to six accounts, at about ${inPounds('£', 27)} a month with VAT. Publer isn’t in the calculator either, and probably costs less. Charities can get 50% off Buffer, which makes it cheaper than our Team plan for up to six accounts.</p>
      <p>We have no inbox, and new accounts can’t connect Google Business Profile, LinkedIn, TikTok, Threads, Pinterest or YouTube.</p>
      <p>Kanosena can also post to${TELEGRAM} Discord, Tumblr, and your own WordPress site or Listmonk server. You can send up to 100 posts a month to X, counting replies, without links for now. ${esc(trialShort)} Check <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.sendible, SOURCES.publer, SOURCES.bufferCharity])}. Sendible adds VAT for UK customers.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['What is the cheapest social media scheduling tool?', `Meta Business Suite is free if you only post to Facebook and Instagram. Buffer has a free plan for three accounts. Metricool has one for one account on each network, without LinkedIn or X. Of the paid plans here, Buffer costs least for one or two accounts, and Metricool usually does for five.`],
    ['Why do some tools cost so much more with a second person?', `Hootsuite and Sprout Social charge for each person. Hootsuite’s smallest plan is also for one person only, so a second one means a bigger plan as well as a second charge.`],
    ['Do these prices include VAT?', 'Yes, where the tool adds it, unless you choose the price before VAT. If you’re VAT registered you can usually claim it back or account for it yourself.'],
  ])}`,
  };
}
