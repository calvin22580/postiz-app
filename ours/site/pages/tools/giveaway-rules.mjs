// OURS (2026-12-28): Giveaway rules maker (/guides/giveaway-rules/). The rules at
// the top of basics.mjs apply here too. The terms, the posts and what each one is
// based on live in public/giveaway-rules.js, which writes them again in the
// visitor's browser. This page carries the same words as a template to fill in.
import { createRequire } from 'node:module';
import { BASICS_PATH, answers, faq, hero, sourceList, steps } from '../basics.mjs';

const { CAP, CHECKED, SOURCES, START, make, views } = createRequire(import.meta.url)('../../public/giveaway-rules.js');
export { CHECKED };

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'giveaway-rules/',
  name: 'Giveaway rules maker',
  short: 'Answer a few questions and get terms, a post and a winner’s record for a free prize draw.',
};
export const files = { scripts: ['giveaway-rules'], styles: ['giveaway-rules'] };

const KINDS = [
  ['free', 'It’s free to enter and we pick at random'],
  ['paid', 'People pay, donate or buy something to enter'],
  ['raffle', 'People buy a ticket, like a raffle'],
  ['skill', 'The best entry or the right answer wins'],
];
const days = (list) => list.map((n) => [String(n), n === 1 ? '1 day' : `${n} days`]);

export function page(esc) {
  const template = make({});
  const html = (node) => {
    if (typeof node === 'string') return esc(node);
    const [tag, attributes, ...inside] = node;
    return `<${tag}${Object.entries(attributes).map(([key, value]) => ` ${key}="${esc(value)}"`).join('')}>${inside.map(html).join('')}</${tag}>`;
  };
  const made = (id) => views[id](template).map(html).join('\n          ');

  const row = (label, id, control, { hint = '', wrong = false, when = '', short = false, long = false } = {}) => `<p${long || (/type="text"/.test(control) && !short) ? ' class="long"' : ''}${when ? ` data-when="${when}" hidden` : ''}><label for="${id}">${esc(label)}</label>${control}${hint ? `<small id="${id}-hint">${esc(hint)}</small>` : ''}${wrong ? `<small class="wrong" id="${id}-wrong"></small>` : ''}</p>`;
  const described = (id, { hint, wrong }) => (hint || wrong ? ` aria-describedby="${[hint && id + '-hint', wrong && id + '-wrong'].filter(Boolean).join(' ')}"` : '');
  const text = (label, id, more = {}) => row(label, id, `<input id="${id}" name="${id}" type="${more.type || 'text'}" maxlength="${more.most || 120}" value="${esc(START[id])}" autocomplete="${more.fill || 'off'}"${more.mode ? ` inputmode="${more.mode}"` : ''}${described(id, more)}>`, more);
  const pick = (label, id, options, more = {}) => row(label, id, `<select id="${id}" name="${id}"${described(id, more)}>${options.map(([value, words]) => `<option value="${value}"${value === START[id] ? ' selected' : ''}>${esc(words)}</option>`).join('')}</select>`, more);
  const moment = (label, id) => `<div class="moment" role="group" aria-label="${esc(label)}">
              <p><label for="${id}">${esc(label)} on</label><input id="${id}" name="${id}" type="date" aria-describedby="${id}-wrong"></p>
              <p><label for="${id}At">at</label><input id="${id}At" name="${id}At" type="time" value="${START[id + 'At']}"></p>
              <small class="wrong" id="${id}-wrong"></small>
            </div>`;
  const tick = (label, id) => `<label><input type="checkbox" id="${id}" name="${id}"${START[id] ? ' checked' : ''}> ${esc(label)}</label>`;
  const actions = (id, label, print) => `<div class="act working" hidden><button class="btn btn-sm" type="button" data-copy="${id}">Copy ${esc(label)}</button>${print ? `<button class="btn-line btn-sm" type="button" data-print="${id}">Print ${esc(label)}</button>` : ''}<span role="status"></span></div>`;

  return {
    ...guide,
    title: 'Giveaway rules maker: free UK terms template | Kanosena',
    description: 'Running a free prize draw on social media? Answer a few questions to get UK terms, the post, a message to the winner and a record sheet to print.',
    heroContent: hero(esc, {
      h1Html: 'Giveaway <span class="hl">rules maker</span>',
      lede: 'For UK small businesses running a free prize draw on social media. Answer a few questions and get full terms, the post, a story, a message to the winner and a record sheet to print.',
      ctas: `<a class="btn btn-butter" href="#make">Write my rules</a>
        <a class="btn btn-ghost" href="#made">See the template</a>`,
      small: `Rules checked on ${CHECKED}. This helps you follow the UK advertising rules. It’s a starting point, not legal advice.`,
    }),
    panel: answers(esc, [
      ['Free to enter, picked at random', 'A free prize draw', 'This page writes the terms'],
      ['People pay, donate or buy', 'It could be a lottery', 'Read the Gambling Commission’s page first'],
      ['The best entry wins', 'A competition', 'It needs judging rules, so it isn’t covered here'],
    ]),
    body: `<section id="make" class="band butter ph-no-capture">
    <div class="wrap">
      <div class="section-head">
        <h2>About your giveaway</h2>
        <p>Nothing you type is sent to us or saved. It stays on this page until you close it.</p>
      </div>
      <noscript><p class="say">The questions need JavaScript. The template below works without it. Swap the words in [brackets] for your own.</p></noscript>
      <div class="maker checker working" hidden>
        <form class="controls" id="questions-to-answer" autocomplete="off">
          <fieldset class="kinds-of"><legend>What sort of giveaway is it?</legend>
            ${KINDS.map(([value, label]) => `<label><input type="radio" name="kind" value="${value}"${value === START.kind ? ' checked' : ''}> ${esc(label)}</label>`).join('\n            ')}
          </fieldset>
          <fieldset><legend>Who’s running it?</legend>
            ${text('Business name', 'name', { fill: 'organization' })}
            ${text('Postal address', 'address', { most: 200, fill: 'street-address', hint: 'People must be able to write to you.' })}
            ${text('Email or phone for questions', 'contact')}
          </fieldset>
          <fieldset><legend>What can people win?</legend>
            ${text('The prize', 'prize', { hint: 'For example: a £50 voucher for our café' })}
            ${text('What’s it worth, in pounds?', 'value', { most: 14, mode: 'decimal', wrong: true, short: true, hint: 'You can leave this out.' })}
            ${text('How many winners?', 'winners', { most: 3, mode: 'numeric', wrong: true, short: true, hint: 'Each one gets a prize.' })}
            ${text('Anything they should know first?', 'details', { most: 240, hint: 'An expiry date, days it can’t be used, sizes, or what isn’t included. You can leave this out.' })}
            ${pick('Is there an age limit on the prize?', 'limit', [['none', 'No'], ['alcohol', 'Yes, it includes alcohol'], ['other', 'Yes, it’s something else for over-18s']])}
            ${pick('How will the winner get it?', 'delivery', [['post', 'We’ll post it'], ['collect', 'They’ll collect it'], ['email', 'We’ll email it']])}
            ${pick('They’ll have it within', 'arrives', days([7, 14, 21, 28, 30, 45, 60, 90]), { hint: 'Counted from the closing date. 30 days is normally the longest.' })}
          </fieldset>
          <fieldset><legend>When does it run?</legend>
            ${moment('Opens', 'opens')}
            ${moment('Closes', 'closes')}
          </fieldset>
          <fieldset><legend>Who can enter?</legend>
            ${pick('Age', 'age', [['18', '18 or over'], ['16', '16 or over'], ['any', 'Any age, with permission if under 18']], { long: true })}
            ${pick('Where they live', 'place', [['uk', 'The whole UK'], ['gb', 'Great Britain, not Northern Ireland'], ['england', 'England'], ['scotland', 'Scotland'], ['wales', 'Wales'], ['ni', 'Northern Ireland'], ['local', 'Only near us'], ['other', 'Outside the UK too']], { long: true })}
            ${text('Which places?', 'area', { when: 'place=local other', hint: 'For example: Leeds and Bradford' })}
          </fieldset>
          <fieldset><legend>How do people enter?</legend>
            ${pick('Where’s the post?', 'platform', [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['meta', 'Instagram and Facebook'], ['tiktok', 'TikTok'], ['other', 'Somewhere else']])}
            ${text('Which app or site?', 'app', { most: 40, when: 'platform=other' })}
            <div role="group" aria-label="What they have to do">
              ${[['Like the post', 'like'], ['Comment on the post', 'comment'], ['Follow your account', 'follow'], ['Tag a friend', 'tag'], ['Share it to their story', 'share']].map(([label, id]) => tick(label, id)).join('\n              ')}
            </div>
            ${text('What should they comment?', 'says', { when: 'comment', hint: 'For example: tell us your favourite cake. You can leave this out.' })}
            ${text('Anything else they have to do?', 'step', { wrong: true, hint: 'You can leave this out.' })}
            ${pick('How many times can each person enter?', 'entries', [['one', 'Once'], ['many', 'As often as they like, by commenting again']], { when: 'comment', long: true })}
            ${tick('Give extra entries for doing more', 'bonus')}
            ${text('What earns an extra entry?', 'bonusFor', { when: 'bonus', wrong: true })}
          </fieldset>
          <fieldset><legend>How do you pick and tell the winner?</legend>
            ${pick('Who picks?', 'pick', [['computer', 'A computer, at random'], ['person', 'An independent person picks or watches']], { hint: 'Someone on your team scrolling through the comments isn’t enough.' })}
            ${pick('How will you tell them?', 'tells', [['both', 'Direct message and a reply to their comment'], ['message', 'Direct message'], ['email', 'Email'], ['phone', 'Phone']], { long: true })}
            ${pick('You’ll tell them within', 'told', days([1, 2, 3, 7, 14]), { hint: 'Counted from the closing date.' })}
            ${pick('They have this long to reply', 'reply', days([2, 3, 7, 14, 21, 28]))}
            ${pick('Who’ll see the winner’s surname and county?', 'who', [['ask', 'Anyone who asks us'], ['publish', 'Everyone, we’ll post it']], { hint: 'You have to do one of these, unless the winner says no.' })}
          </fieldset>
          <fieldset><legend>Where are your terms and privacy notice?</legend>
            ${text('Where people can read the full terms', 'full', { hint: 'For example: yourwebsite.co.uk/draw, or the link in our bio' })}
            ${text('Where your privacy notice is', 'privacy')}
            ${pick('When will you delete people’s details?', 'keep', [['1', '1 month after closing'], ['3', '3 months after closing'], ['6', '6 months after closing'], ['12', '12 months after closing']], { hint: 'Keep them long enough to show the draw was fair, and no longer.' })}
          </fieldset>
        </form>
        <div class="verdict">
          <p id="summary" role="status"></p>
          <div id="stop" hidden></div>
          <div class="made" id="to-fill"><h3>Still to fill in</h3><ul id="blanks"></ul></div>
          <div class="made" id="to-think"><h3>Think about these</h3><ul id="checks"></ul></div>
          <p class="made"><a class="btn" href="#made">See what we’ve written</a></p>
        </div>
      </div>
    </div>
  </section>

  <section id="made" class="made ph-no-capture">
    <div class="wrap">
      <div class="section-head">
        <h2>Your <span class="hl">giveaway</span></h2>
        <p>Words in <mark>[brackets]</mark> are still to fill in. Read it all through, and change anything that isn’t true for you before you post.</p>
      </div>
      <article class="sheet">
        <h3>Terms for our free prize draw</h3>
        ${actions('terms', 'the terms', true)}
        <ol class="terms" id="terms" tabindex="-1">
          ${made('terms')}
        </ol>
      </article>
      <div class="words">
        <article><h3>The post</h3>
          <p class="cap">The main conditions have to be in the post itself, so please don’t cut them.</p>
          <div class="example-post" id="post" tabindex="-1">
          ${made('post')}
          </div>
          ${actions('post', 'the post')}
        </article>
        <article><h3>The story</h3>
          <p class="cap">Three short ones. Add a link to the post, where the rest of the conditions are.</p>
          <ol class="example-post" id="story" tabindex="-1">
          ${made('story')}
          </ol>
          ${actions('story', 'the story')}
        </article>
        <article><h3>The winner’s message</h3>
          <p class="cap">Send it from your own account, and keep a copy. If you’ve had to pick someone else, change the delivery date first.</p>
          <div class="example-post" id="message" tabindex="-1">
          ${made('message')}
          </div>
          ${actions('message', 'the message')}
        </article>
      </div>
      <article class="record sheet">
        <h3>Record of our prize draw</h3>
        <p class="cap">Fill this in on the day and keep it with your list of entries. If anyone asks, it helps you show the draw was fair and the prize was given.</p>
        <div class="act working" hidden><button class="btn btn-sm" type="button" data-print="record">Print the record sheet</button></div>
        <div id="record">
          ${made('record')}
        </div>
      </article>
    </div>
  </section>

  <section id="run">
    <div class="wrap">
      <div class="section-head">
        <h2>Once it’s <span class="hl">live</span></h2>
        <p>The advertising rules cover the whole draw, right up to the prize arriving.</p>
      </div>
      ${steps(esc, [
        ['Leave the closing date alone', 'You can only change it if something outside your control forces you to, and it’s fair to people who’ve entered. Hoping for more entries isn’t enough.'],
        ['Save every entry', 'List them all as soon as it closes. If you can’t see an entry, you can’t show that it had a fair chance.'],
        ['Pick at random and keep proof', 'Save a screenshot of the random pick, or have someone independent there and write down who.'],
        ['Tell the winner more than once', 'One call or one public comment isn’t enough. Try again before the time to reply runs out.'],
        ['Give the prize you promised', 'Send what you advertised, or something of the same value, normally within 30 days of closing.'],
        ['Say who won', 'Post the surname and county or give them to people who ask, unless the winner has said no.'],
      ])}
      <p class="fine">Sources: ${sourceList(esc, [['CAP Code section 8, rules 8.14 to 8.28', CAP], SOURCES.social, SOURCES.draws, SOURCES.conditions])}. All opened on ${CHECKED}. The CAP Code is the UK’s rulebook for adverts and promotions, including social media posts. The Advertising Standards Authority (ASA) enforces it.</p>
    </div>
  </section>

  <section id="solicitor" class="band">
    <div class="wrap split">
      <h2>When to ask a solicitor</h2>
      <div class="say">
        <p>This page is a starting point, not legal advice. Ask a solicitor before you start if the prize is worth a lot, if anyone has to pay or buy something, or if people outside the UK can enter.</p>
        <p>You don’t need a licence for a free draw that keeps to the Gambling Act 2005, which covers Great Britain. Northern Ireland has its own law. Since 27 April 2022 its ban on prize competitions hasn’t covered ones that are free to enter. The Gambling Commission doesn’t approve draws, so don’t say that it has.</p>
        <p class="fine">Sources: ${sourceList(esc, [SOURCES.free, SOURCES.raffles, SOURCES.ni])}. Opened on ${CHECKED}.</p>
      </div>
    </div>
  </section>

  <section id="use">
    <div class="wrap split">
      <h2>Use it and share it</h2>
      <div class="say">
        <p>It’s free for any business, and what you make is yours. Councils, charities and business advisers are welcome to link to this page or share what it makes.</p>
        <p>When your post is ready, you can put it up yourself for free. We make Kanosena, a paid calendar that can schedule it to a Facebook Page or Instagram. It doesn’t run draws or pick winners.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Do I need terms for a small giveaway?', 'Yes. The advertising rules cover a free draw of any size. People need the main conditions in the post, and the full terms before or when they enter.'],
    ['Is it legal to ask people to like and comment to win?', 'It can be. Entry must be free, you must be able to see and list everyone who entered, and the pick must be random.'],
    ['Can I just pick a comment I like?', 'Not for a prize draw. If you choose the best one, it’s a competition, so you need to say how you’ll judge it.'],
    ['Do I have to publish the winner’s name?', 'You have to publish it or give it to people who ask, usually as surname and county. Tell people before they enter, and let them say no.'],
  ])}`,
  };
}
