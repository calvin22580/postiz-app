// OURS (2026-12-24): the pages our adverts open, under /start/. Each advert
// has its own page, so the headline carries on from the advert and the trial
// button carries the advert's sign-up label (ours/docs/signup-source.md).
// build-pages.mjs turns this into static HTML. Edit the words here, then build.
//
// Rules for this file (FORK_RULES.md, product rules):
// - Only what a new account can do today. No AI writing, images or video, and
//   no account a new customer can't connect.
// - Example posts are for made-up businesses and say so. No customer numbers,
//   results or reviews until they are real.
// - OpenAI turns down an advert whose page links to Instagram or straight to a
//   chat or group (openai.com/policies/ad-policies, read 24/12/2026), so no
//   page here does.
// - The pages are not for search engines and nothing links to them.
// - `paste` puts a box for the visitor's own words at the top (public/start.js).
//   It stays on their device, and takes one post.
// - `withList` holds what changes once the app takes a whole list (LIVE_LIST).

import { faq, hero, onePost, steps } from './basics.mjs';
import { COMPANY, notYetLine, promises } from './company.mjs';
import { PHOTO_CHANNELS, PHOTO_LIMIT, advertJobs, storyPeek, storyStage, storySteps } from './photo-story.mjs';
import { businesses } from './showcase.mjs';

export const START_PATH = '/start/';

const PASTE = ['Write or paste your posts', 'Choose Create Post and tick the accounts it’s for. Type your words or paste them in, then add a photo.'];
const CONNECT = ['Connect your accounts', 'In Calendar, choose Add Channel. You sign in with Facebook itself, so we never see your password.'];
const TIME = ['Pick the times', 'Check the preview, choose a day and time, then Schedule (on a phone, press Post first). You can change or cancel a post until it goes out.'];
const CHECK = ['Check the words', 'Read each post as a customer would. Put right any price, date or claim before you use it.'];
const NO_WRITING = 'No. You bring the words and check them. Kanosena puts them on your accounts at the times you pick.';
const FREE = 'Yes. Meta’s own Business Suite is free, and may be all you need for one Page and one Instagram account. Kanosena is for when you want to plan months ahead, send one post to two or more Pages with different words on each, or set a post to repeat every week.';
// The same three steps once owners can turn photos into posts (LIVE_PHOTOS in build-pages.mjs).
const PILE = ['Choose your photos', 'Up to 20 at a time, from your phone or computer. Add a few words if you want to, then press Create and schedule. The first time, it may ask what your business does.'];
const LIST = ['See what’s going out', 'A post a day, from your next free day. Read them, change one in your calendar or undo them all. Nothing goes out before tomorrow.'];
const PHOTOS_FREE = 'Yes. Meta’s own Business Suite is free, and may be all you need for one Page and one Instagram account. Kanosena is for when you’d rather hand over your photos and have the posts written and scheduled, or you post in more places than those two.';

const NOT_OPENAI = 'Kanosena is a separate service, run by Steady Lamp Ltd. It isn’t part of ChatGPT or connected with OpenAI.';

export const adverts = [
  {
    slug: 'facebook',
    title: 'Get next week’s posts done today',
    description: 'Write a week of Facebook and Instagram posts in one go, and Kanosena puts them out at the times you pick. For UK small businesses.',
    h1Html: 'Get next week’s posts <span class="hl">done today</span>',
    lede: 'Pick a few photos off your phone and write a line for each. Kanosena puts them on your Facebook Page and Instagram through the week, at the times you choose.',
    steps: [CONNECT, PASTE, [TIME[0], `${TIME[1]} Something on every week? Set the post to repeat, and stop it whenever you like.`]],
    withPhotos: {
      lean: 'photos',
      title: 'Your photos, a week of posts',
      description: 'Choose photos of your work and press one button. Kanosena writes the posts and puts them on Facebook and Instagram, one a day. For UK small businesses.',
      h1Html: 'Your photos in. <span class="hl">A week of posts out</span>',
      lede: 'Pick photos of your work and press one button. Kanosena writes the posts and puts them on your Facebook Page and Instagram, one a day. Nothing goes out before tomorrow, so you can read them first.',
    },
    month: ['tradespeople', 'heating engineer'],
    examples: ['tradespeople', 'restaurants-and-cafes', 'hair-and-beauty-salons'],
  },
  {
    slug: 'google',
    title: 'Schedule Facebook and Instagram posts together',
    description: 'Write a post once, tick your Facebook Page and Instagram, and choose when it goes out. One calendar for UK small businesses.',
    h1Html: 'Schedule Facebook and Instagram posts <span class="hl">together</span>',
    lede: 'Write the post once, tick your Facebook Page and your Instagram account, and choose a time. It goes out on both, and you can see the whole month in one calendar.',
    steps: [CONNECT, PASTE, TIME],
    withPhotos: {
      lean: 'photos',
      description: 'Choose photos of your work and Kanosena writes the posts for your Facebook Page and Instagram. Or write your own once, for both.',
      lede: 'Choose photos of your work. Kanosena writes the posts and puts them on your Facebook Page and Instagram, one a day. Or write your own once, tick both and pick a time.',
    },
  },
  {
    slug: 'chatgpt',
    notYet: (path) => `New accounts can’t connect LinkedIn, TikTok or Google Business Profile. See <a href="${path}">every account you can connect</a>.`,
    title: 'Turn your post ideas into a planned week',
    description: 'Paste in the posts you’ve worked out, add your own photos and choose when each one goes out on Facebook and Instagram.',
    h1Html: 'You’ve got the ideas. <span class="hl">Now plan the week</span>',
    lede: 'Paste in the posts you’ve worked out, add your own photos and choose the days. Kanosena puts them on your Facebook Page and Instagram at the times you pick.',
    steps: [
      CHECK,
      ['Paste and add photos', 'Connect your accounts under Add Channel. Then choose Create Post, tick where it’s going, paste your words and add a photo.'],
      TIME,
    ],
    several: 'That looks like more than one post. You add them one at a time, so try the first. If it is one post, press the button again.',
    paste: true,
    need: 'To post to Facebook or Instagram, you need a Facebook Page, not only a personal profile. A Page is free to set up.',
    screens: [
      ['words', 'A new post in Kanosena with its words typed in, for Facebook and Instagram'],
      ['photos', 'Kanosena’s media library, with photos to choose from'],
      ['schedule', 'The post with its photo, set for 10 February at 09:00, and the Schedule button'],
    ],
    gets: [
      ['Plan months ahead', 'Schedule next week, or a date months from now. It all sits in one calendar.'],
      ['One post, different words', 'Send a post to up to 5 accounts at once, and change the words for any of them.'],
      ['An email if one fails', 'If a post fails, or we can’t confirm it went out, we normally email you and leave a note in Kanosena.'],
    ],
    free: 'Often, yes. With one Page, one Instagram account and plans under a month ahead, Meta’s free tools may be all you need. Kanosena is for planning months ahead, posting to more places in one go, or changing the words for each one.',
    words: ['Yes, if you’ve got the words', 'From ChatGPT, a notebook or your own head. You add the photos, and Kanosena gets each post out on time.'],
    questions: [
      ['Does Kanosena write the posts?', NO_WRITING],
      ['Can I paste the whole week in one go?', 'No, you add one post at a time. Each has its own words, photo, day and time.'],
    ],
    withList: {
      several: 'That looks like more than one post. Try the first one here. In Kanosena you can paste the whole list. If it is one post, press the button again.',
      steps: [
        CHECK,
        ['Paste and add photos', 'Connect your accounts under Add Channel. Then choose Create Post, paste your words and add a photo. Got a whole list? Choose Add them all at once.'],
        TIME,
      ],
      questions: [
        ['Does Kanosena write the posts?', NO_WRITING],
        ['Can I paste the whole week in one go?', 'Yes. Paste the list, check every post and add your photos, then schedule them all together. Kanosena suggests the times, and you can change them.'],
      ],
    },
    // The first answer once owners can turn photos into posts.
    photoAnswers: { 'Does Kanosena write the posts?': 'It can, from photos of your work. If you’ve already got the words, as on this page, you check them and Kanosena puts them on your accounts at the times you pick.' },
    note: NOT_OPENAI,
    withPhotos: {
      lean: 'paste',
      title: 'Paste your posts and schedule the lot',
      description: 'Paste a week of posts, from ChatGPT or your own notes. Kanosena gives each one a day and puts them on your Facebook Page and Instagram.',
      h1Html: 'Paste a week of posts. <span class="hl">Schedule the lot</span>',
      lede: 'From ChatGPT, or your own notes. Kanosena splits the list, gives each post a day and puts them out on your Facebook Page and Instagram.',
      heading: 'From a list to <span class="hl">a planned week</span>',
      steps: [
        ['Paste the list', 'Days, dates and numbers are fine. Kanosena works out where each post starts.'],
        ['Look through', 'Check the days and words, and add your photos. Kanosena asks about anything it isn’t sure of. Instagram needs a photo on every post.'],
        ['Press Schedule', 'Kanosena shows every day and time once more. Say yes, and they go out by themselves. Change or cancel any post until it does, or undo them all while the page is open.'],
      ],
      questions: [
        ['Does Kanosena write posts too?', 'Yes, from photos of your work. Choose them, press Create and schedule, and AI writes the posts and gives each one a day. We send every photo you choose to Anthropic, whose AI writes and checks the posts, so leave out any you wouldn’t want to share.'],
        ['Can I paste a table?', 'Yes, copied straight from ChatGPT or a spreadsheet. If a row has a date, the post keeps it.'],
      ],
    },
  },
  {
    // The second ChatGPT advert, to compare with the first. Only with photos on.
    slug: 'chatgpt-photos',
    label: 'ad-chatgpt-b',
    onlyWithPhotos: true,
    lean: 'photos',
    // a post under the headline on a phone. Facebook's and Google's longer openings leave no room for it.
    peek: true,
    // once anyone can try it with their own photos (LIVE_FREE_TRY), that comes before the trial
    tryFirst: true,
    title: 'Your photos, a week of posts',
    description: 'Choose photos of your work and press one button. Kanosena writes the posts and puts them on Facebook and Instagram, one a day.',
    h1Html: 'Your photos. <span class="hl">A week of posts</span>',
    lede: 'Pick photos of your work. Kanosena writes the posts and puts them on your Facebook Page and Instagram, one a day.',
    note: NOT_OPENAI,
  },
];

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const icon = (name) => `<img src="/platforms/large/${name.toLowerCase()}.png" width="18" height="18" alt="${name}">`;

// A week with two of a made-up café's posts in it, and a box to add your own.
// The box needs public/start.js. Without it, the week is a picture of the idea.
const pasteBox = (esc, several) => {
  const [buns, , evening] = businesses[0].posts;
  const planned = { 0: ['08:00', buns], 4: ['17:00', evening] };
  return `<div class="paste" id="try">
        <div class="words" hidden>
          <label for="words">Paste one of your posts</label>
          <textarea id="words" rows="3" autocomplete="off" placeholder="Paste it here, or type a few words" data-several="${esc(several)}" aria-describedby="said"></textarea>
          <fieldset><legend>Day</legend>${DAYS.map((day, i) => `<label><input type="radio" name="day" value="${i}"${i === 1 ? ' checked' : ''}><span aria-hidden="true">${day.slice(0, 3)}</span><span class="full">${day}</span></label>`).join('')}</fieldset>
          <div class="row"><label for="time">Time</label><input id="time" type="time" value="12:00" required><button class="btn" id="put">Add to week</button></div>
          <p class="cap" id="said" role="status"></p>
          <p class="cap" id="next" hidden><a href="#pricing">See the price and free trial</a></p>
        </div>
        <ol class="week" id="week" role="list" aria-label="The week">
          ${DAYS.map((day, i) => `<li><b>${day.slice(0, 3)}</b><ul role="list">${planned[i] ? `<li><img class="photo" src="/photos/${planned[i][1].photo}.webp" width="840" height="600" alt=""><p><span>${planned[i][0]} ${icon('Facebook')}${icon('Instagram')}</span> ${esc(planned[i][1].copy)}</p></li>` : ''}</ul></li>`).join('\n          ')}
        </ol>
        <p class="cap">Example posts for a made-up business. Simulation only. Nothing leaves this page.</p>
      </div>`;
};

// Each step above its screen in the app. README.md says where the screens come from.
const shown = (esc, items, screens) => `<ol class="ideas drawn shown" role="list">
        ${items.map(([h, p], i) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p><div><img src="/app-screens/${screens[i][0]}.webp" width="526" height="440" loading="lazy" alt="${esc(screens[i][1])}"></div></li>`).join('\n        ')}
      </ol>
      <p class="fine">Real app, on a phone. Example business.</p>`;

const example = (slug, esc) => {
  const { business, posts: [{ photo, alt, copy }] } = businesses.find((b) => b.slug === slug);
  return `<li><img class="photo" src="/photos/${photo}.webp" width="840" height="600" loading="lazy" alt="${esc(alt)}"><h3>${esc(business)}</h3><p>${esc(copy)}</p></li>`;
};

// The list a visitor sees in the box, for the trade they pick. public/start-list.js does theirs.
const WEEK = [['Mon', 'Monday'], ['Wed', 'Wednesday'], ['Fri', 'Friday']];
const listOf = ({ posts }) => posts.slice(0, 3).map(([photo, , words], i) => [...WEEK[i], photo, words]);
const upper = (word) => word[0].toUpperCase() + word.slice(1);
const listBox = (esc) => {
  const [first] = advertJobs;
  return `<div class="paste listed" id="try">
        <fieldset class="picks"><legend>Your work</legend>${advertJobs.map(({ word }, i) => `<label><input type="radio" name="job" value="${esc(word)}" autocomplete="off"${i ? '' : ' checked'}><span>${esc(upper(word))}</span></label>`).join('')}</fieldset>
        <div class="words">
          <label for="words">Paste your posts</label>
          <textarea id="words" rows="7" autocomplete="off" spellcheck="false" readonly aria-describedby="said">${listOf(first).map(([, day, , words]) => `${day}: ${esc(words)}`).join('\n\n')}</textarea>
          <button class="btn" id="put" hidden>Give each one a day</button>
        </div>
        <p class="found" id="said" role="status"><b>3 posts, ready to look through</b></p>
        <ol class="queue" id="queue" role="list">
          ${listOf(first).map(([day, , photo, words]) => `<li><img class="photo" src="/photos/${photo}.webp" width="840" height="600" alt=""><p><span><b>${day}</b> 09:20 ${icon('Facebook')}${icon('Instagram')}</span>${esc(words)}</p></li>`).join('\n          ')}
        </ol>
        <p class="cap" id="cap">An example for a made-up business. Simulation only.</p>
        <script type="application/json" id="lists">${JSON.stringify(advertJobs.map(listOf)).replaceAll('<', '\\u003c')}</script>
      </div>`;
};

// A short page: what it does, what it costs and when, then the questions people leave over.
const leanPage = (esc, advert, { accountsPath, price, trialDays, trialUrl, tryLink, tiers, list }) => {
  const tryFirst = tryLink && advert.tryFirst;
  const start = `Start a ${trialDays}-day trial for £0`;
  return {
    path: `${START_PATH}${advert.slug}/`,
    name: advert.title,
    title: `${advert.title} | Kanosena`,
    description: advert.description,
    look: ['photo-story', 'start'],
    scripts: [...(advert.lean === 'paste' ? ['start-list'] : []), 'start-trade'],
    heroContent: hero(esc, {
      h1Html: advert.h1Html,
      ...(advert.peek && { under: storyPeek(esc, advertJobs) }),
      lede: advert.lede,
      ctas: tryFirst ? tryLink.replace('<a ', '<a class="btn" ') : `<a class="btn" href="${trialUrl}">${start}</a>`,
      small: tryFirst ? 'See the posts it would write from up to 3 photos. Free, with no sign-up and no card.' : `${trialDays}-day free trial, then from ${price} a month unless you cancel. Card needed.`,
    }) + (tryFirst ? `
      <p class="small">Or <a href="${trialUrl}">start a ${trialDays}-day free trial</a>, then from ${price} a month unless you cancel. Card needed.</p>` : '') + `
      <p class="small">After the trial your card is charged automatically. Cancel any time on the Plan and usage page.</p>`,
    ...(advert.lean === 'photos' ? { stage: storyStage(esc, advertJobs, '. 1 photo needs you.') } : { panel: listBox(esc) }),
    body: `<section id="how">
    <div class="wrap">
      <div class="section-head">
        <h2>${advert.heading ?? 'Three taps, <span class="hl">then back to work</span>'}</h2>
      </div>
      <div class="fors">${advertJobs.map((job) => `<div class="for">${advert.lean === 'paste' ? listSteps(esc, advert.steps, job) : storySteps(esc, job)}</div>`).join('\n      ')}</div>
      <p class="fine">Drawings with a made-up business. It works in your web browser, on a phone or a computer.</p>
    </div>
  </section>
${advert.lean === 'paste' ? `
  <section id="photos">
    <div class="wrap">
      <div class="section-head">
        <h2>No words yet? <span class="hl">Your photos will do</span></h2>
        <p>Choose photos of your work and press Create and schedule. Kanosena writes the posts and gives each one a day. Tell it what the photo can’t show, such as an offer or the places you have left.</p>
      </div>
      <ul class="trio">
        ${[advertJobs[1].posts[0], advertJobs[2].posts[0], advertJobs[4].posts[0]].map(([photo, alt, words]) => `<li><img class="photo" src="/photos/${photo}.webp" width="840" height="600" loading="lazy" alt="${esc(alt)}"><p>${esc(words)}</p></li>`).join('\n        ')}
      </ul>
      <p class="fine">Examples for made-up businesses.</p>
    </div>
  </section>
` : ''}
  <section id="pricing" class="band butter">
    <div class="wrap split">
      <div>
        <h2>${price} a month, after ${trialDays} days free</h2>
        <p>That’s for up to 5 connected accounts. Need more? ${tiers.slice(1).map(([name, channels, month]) => `${name} is ${month} for ${channels}`).join(', ')}. We’re not registered for VAT, so none is added.</p>
      </div>
      <div class="say">
        <ol class="bill" role="list">
          <li><b>Today</b><span>£0. You add a card on Stripe’s secure page and see the date of your first payment before you start.</span></li>
          <li><b>In the ${trialDays} days</b><span>Use all of it. We email you a reminder before the first payment. Cancel on the Plan and usage page before then and you pay nothing. Posts already scheduled still go out unless you cancel them.</span></li>
          <li><b>After that</b><span>${price} a month, charged automatically until you cancel. Cancel within 14 days of your first payment and we refund it in full.</span></li>
        </ol>
        <p><b>Check your channels first.</b> ${notYetLine(accountsPath)}</p>
        <p class="guide-link"><a class="btn" href="${trialUrl}">${start}</a></p>
        <p class="fine">The ${trialDays}-day free trial becomes a paid plan by itself, on the plan you choose, unless you cancel. See our <a href="/terms/#fees">terms</a>. We’re opening a few trial places at a time. If sign-up is closed when you get there, <a href="mailto:${COMPANY.email}">email us</a>.</p>
      </div>
    </div>
  </section>

  <section id="fit">
    <div class="wrap">
      <h2>Check <span class="hl">before you start</span></h2>
      <ul class="helps">
        <li><b>You need a Facebook Page</b><span>Just a Page is fine. A personal profile or a group won’t work. A Page is free to set up.</span></li>
        <li><b>For Instagram too</b><span>You need a business or creator account, linked to that Page. Not sure which you have? Instagram’s settings show it, and switching is free.</span></li>
        <li><b>You can also connect</b><span>X, Bluesky, Telegram, Discord, Tumblr, and your own WordPress site.</span></li>
      </ul>
    </div>
  </section>

  ${faq(esc, [
    ...(tryFirst ? [['Can I see my own posts before I pay?', 'Yes. Press “Try it with your own photos”, choose up to three, and read the Facebook posts Kanosena writes from them. If it can’t write a good one from a photo, it tells you why. It’s free, with no sign-up and no card. The photos go to Anthropic, whose AI writes the posts. We can only give away so many, so if they’ve all gone, try again another day.']] : []),
    [`What does ${price} get me that free tools don’t?`, `Less of your time. ${advert.lean === 'paste' ? 'Paste the whole list once, or hand over photos and get the posts written, and every one has its day and time.' : 'You hand over the photos, and get posts that are written, each with its day and time.'} Free tools, Meta’s own included, schedule posts too, and some help with the words, but usually one post at a time.`],
    ...(advert.lean === 'paste' ? advert.questions : [['What if I’ve already got the words?', list ? 'Paste them in, one post or a whole list. Add your photos and pick the times.' : 'Paste them in, one post at a time. Add your photos and pick the times.'], ['Will the posts be any good?', `Read them and see. AI writes them from what it can see in the photo, so tell it what it can’t: the job, the offer, the places you have left. Change any post before it goes out. If they’re not for you, cancel in the ${trialDays} days and pay nothing.`],
      ['Can I use photos with people in them?', 'If they’ve said yes. We send every photo you choose to Anthropic, whose AI writes and checks the posts, so leave children out, and any photo you wouldn’t want to share. If it spots a face, a number plate or a house number, that post waits and asks you first. It can miss one, so look through them too.'],
      ['Does it have to be a post a day?', 'No. Choose every day, every other day or once a week.']]),
    ['Will anything go out without me?', `Only after you’ve pressed the button. After that posts go out by themselves, so read them first${advert.lean === 'photos' ? ', or tick “Ask me before every post” and each one waits for you' : ''}. You can change or cancel each one until it goes out.`],
    ...(advert.lean === 'paste' ? [] : [['How many photos can I send?', PHOTO_LIMIT]]),
    ['What if a post doesn’t go out?', 'If a post fails, or we can’t confirm it went out, we normally email you and leave a note in Kanosena.'],
    ['Who runs Kanosena?', `${COMPANY.legalName}, a company registered in England and Wales, number ${COMPANY.number}, founded by ${COMPANY.founder}. We’re small and new. Email ${COMPANY.email} and we’ll help. Our Facebook and Instagram connection passed Meta’s App Review on 09/12/2026.`],
  ])}
${advert.note ? `
  <section><div class="wrap"><p class="fine">${esc(advert.note)}</p></div></section>
` : ''}`,
  };
};

// The paste idea's three steps, drawn on the same phones as the photo ones.
const listSteps = (esc, items, job) => {
  const phone = (inside) => `<div class="handset" aria-hidden="true"><div>${inside}</div></div>`;
  const listed = listOf(job);
  const rows = `<ul>${listed.map(([day, , photo, words]) => `<li><img src="/photos/${photo}.webp" width="840" height="600" alt="" loading="lazy"><p><b>${day} 09:20</b>${esc(words)}</p></li>`).join('')}</ul>`;
  const views = [
    `<h4>Add many posts at once</h4><p class="box tall">${listed.map(([, day, , words]) => `<b>${day}:</b> ${esc(words)}`).join('<br><br>')}</p><span class="btn">Look through 3 posts</span>`,
    `<h4>Look through 3 posts</h4>${rows}<span class="btn">Schedule 3 posts</span>`,
    `<h4>3 posts are scheduled</h4><p class="on-both">On Facebook and Instagram</p>${rows}<p class="all">Undo all</p>`,
  ];
  return `<ol class="taps" role="list">
        ${items.map(([h, p], i) => `<li><div><h3>${esc(h)}</h3><p>${esc(p)}</p></div>${phone(views[i])}</li>`).join('\n        ')}
      </ol>`;
};

export const advertPages = (esc, { accountsPath, price, trialDays, trialShort, trialExpiry, trialUrl, tryLink, allPlans, tiers, photos, list, run }) => adverts.filter((advert) => photos || !advert.onlyWithPhotos).map((advert) => ({
  ...advert,
  ...(list && advert.withList),
  // the page about pasting a list waits for the list
  ...(photos && (list || advert.withPhotos?.lean !== 'paste') && advert.withPhotos),
})).map((advert) => advert.lean ? leanPage(esc, advert, { accountsPath, price, trialDays, trialUrl, tryLink, tiers, list }) : ({
  path: `${START_PATH}${advert.slug}/`,
  name: advert.title,
  title: `${advert.title} | Kanosena`,
  description: advert.description,
  heroContent: hero(esc, {
    h1Html: advert.h1Html,
    lede: advert.lede,
    ctas: advert.paste ? `<a class="btn" href="#pricing">Start a ${trialDays}-day trial for £0</a>` : `<a class="btn" href="#pricing">Start free trial</a>
        <a class="btn btn-ghost" href="#how">See how it works</a>`,
    small: `Free for ${trialDays} days, then ${allPlans ? 'from ' : ''}${price} a month unless you cancel. Card needed to start.`,
  }) + (advert.need ? `
      <p class="small">${esc(advert.need)}</p>` : ''),
  // The advert for two accounts at once shows that. The others show posts from a month.
  panel: advert.paste ? pasteBox(esc, advert.several) : advert.month ? `${run(advert.month[0])}
        <p class="note">Part of a month planned for a made-up ${esc(advert.month[1])}.</p>` : onePost,
  body: `<section id="how">
    <div class="wrap">
      <div class="section-head">
        <h2>Three steps, <span class="hl">one sitting</span></h2>
        <p>It works in your web browser, on a computer or a phone. Once a post is scheduled you can close it and get on with your day.</p>
      </div>
      ${advert.screens ? shown(esc, advert.steps, advert.screens) : steps(esc, advert.steps)}
    </div>
  </section>
${advert.gets ? `
  <section id="gets">
    <div class="wrap">
      <h2>What you get <span class="hl">for ${price} a month</span></h2>
      <ul class="helps">
        ${advert.gets.map(([h, p]) => `<li><b>${esc(h)}</b><span>${esc(p)}</span></li>`).join('\n        ')}
      </ul>
    </div>
  </section>
` : ''}${advert.screens ? `
  <section id="trust">
    <div class="wrap">
      <h2>Nothing goes out <span class="hl">without your say-so</span></h2>
      <ul class="helps">
        <li><b>Your accounts stay yours</b><span>${esc(promises.find(([name]) => name === 'Your accounts stay yours')[1])}</span></li>
        <li><b>Meta App Review</b><span>Our Facebook and Instagram connection passed on 09/12/2026.</span></li>
        <li><b>A UK company</b><span>Kanosena is a trading name of ${COMPANY.legalName}, founded by ${COMPANY.founder}. <a href="/about/#who">Who we are</a></span></li>
      </ul>${advert.note ? `
      <p class="fine">${esc(advert.note)}</p>` : ''}
    </div>
  </section>
` : ''}${advert.examples ? `
  <section id="examples">
    <div class="wrap">
      <div class="section-head">
        <h2>One photo, <span class="hl">a line or two</span></h2>
        <p>That’s all a post needs to be. These are examples for made-up businesses.</p>
      </div>
      <ul class="trio">
        ${advert.examples.map((slug) => example(slug, esc)).join('\n        ')}
      </ul>
    </div>
  </section>
` : ''}
  <section id="fit">
    <div class="wrap">
      <div class="section-head">
        <h2>Is it <span class="hl">right for you?</span></h2>
        <p>Check this first. It’s quicker than finding out after you’ve signed up.</p>
      </div>
      <ul class="helps">
        <li><b>Yes, if you have a Facebook Page</b><span>Instagram works too, with a business or creator account linked to that Page. You can also connect Bluesky, X, Telegram, Discord, Tumblr, and your own WordPress site or Listmonk server.</span></li>
        <li>${(([title, text]) => `<b>${esc(title)}</b><span>${esc(text)}</span>`)(advert.words ?? (photos ? ['Yes, if you have photos but no time', `Choose them and Kanosena writes the posts for ${PHOTO_CHANNELS}. You can write your own too.`] : ['Yes, if you write your own posts', 'You bring the words and the photos. Kanosena gets them out on time.']))}</li>
        <li><b>Not yet, if you need other accounts</b><span>${(advert.notYet ?? notYetLine)(accountsPath)}</span></li>
        <li><b>No, if you only have a personal profile</b><span>Kanosena can’t post to a personal Facebook profile or a group. A Page is free to set up.</span></li>
      </ul>
    </div>
  </section>

  <section id="pricing" class="band butter">
    <div class="wrap split">
      <div>
        <h2>${allPlans ? 'From ' : ''}${price} a month, after ${trialDays} days free</h2>
        <p>${allPlans ? 'Pick from four plans by how many channels you need, all priced in pounds.' : 'One price in pounds for up to 5 connected accounts.'} We’re not registered for VAT, so none is added.</p>${advert.paste && allPlans ? `
        <table class="tiers">
          <caption>Plans and prices</caption>
          <thead><tr><th scope="col">Plan</th><th scope="col">Connected channels</th><th scope="col">Paying monthly</th><th scope="col">Paying yearly</th></tr></thead>
          <tbody>
            ${tiers.map(([name, channels, month, year]) => `<tr><th scope="row">${name}</th><td>Up to ${channels}</td><td>${month}</td><td>${year}</td></tr>`).join('\n            ')}
          </tbody>
        </table>` : ''}
      </div>
      <div class="say">
        <p><b>Today:</b> verify your email, create your account and add a card on Stripe’s secure page. You pay nothing today, and you see the date of your first payment before you start.</p>
        <p><b>For ${trialDays} days:</b> ${photos ? 'turn your photos into posts, or write your own' : 'schedule your own posts to your own accounts'}. Every new business can start one free trial.${photos && !advert.paste ? ' If you cancel, posts already scheduled still go out unless you undo them.' : ''}</p>
        <p><b>After that:</b> ${esc(trialExpiry[0].toLowerCase() + trialExpiry.slice(1))}</p>
        <p><b>Not for you?</b> Cancel within 14 days of your first payment and we refund it in full. We email you a reminder before that payment${allPlans ? ', and an earlier one too if you pay by the year. Each yearly renewal gets the same 14 days' : ''}. It’s all in our <a href="/terms/#fees">terms</a>.</p>
${advert.need ? `        <p><b>Before you start:</b> ${esc(advert.need[0].toLowerCase() + advert.need.slice(1))} New accounts can’t connect LinkedIn, TikTok or Google Business Profile.</p>
` : `        <p><b>Check your channels first.</b> ${notYetLine(accountsPath)}</p>
`}        <p class="guide-link"><a class="btn" href="${trialUrl}">${advert.paste ? `Start a ${trialDays}-day trial for £0` : 'Start free trial'}</a></p>
        <p class="fine">${esc(trialShort)}</p>
        <p class="fine">Disabled channels still count towards ${allPlans ? 'your plan’s limit' : 'the 5'}. We’re opening a few trial places at a time. If sign-up is closed when you get there, <a href="mailto:${COMPANY.email}">email us</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ...(advert.questions ?? []).map(([q, a]) => [q, (photos && advert.photoAnswers?.[q]) || a]),
    ['Can’t I do this for free?', advert.free ?? (photos ? PHOTOS_FREE : FREE)],
    ['Will anything go out without me?', photos ? 'Only after you’ve pressed the button. Nothing is scheduled until then, and posts made from your photos never go out before the next day. After that they go out by themselves, so read them first, or tick “Ask me before every post” and each one waits for you. You can change or cancel a post until it goes out.' : 'No. Only the posts you schedule go out, at the times you picked. You can change or cancel each one until then.'],
    ...(photos ? [['How many photos can I send?', PHOTO_LIMIT]] : []),
    ['What if a post doesn’t go out?', 'If a post fails, or we can’t confirm it went out, we normally email you and leave a note in Kanosena.'],
    ...(advert.paste ? [['What happens when my trial ends?', `${trialExpiry} After a cancelled trial ends, you can’t schedule new posts. Queued posts may still go out unless you cancel them.`]] : []),
    ['Who runs Kanosena?', `${COMPANY.legalName}, a company registered in England and Wales, number ${COMPANY.number}. We’re small and new. Email ${COMPANY.email} and we’ll help.`],
  ])}
${advert.note && !advert.screens ? `
  <section><div class="wrap"><p class="fine">${esc(advert.note)}</p></div></section>
` : ''}`,
}));
