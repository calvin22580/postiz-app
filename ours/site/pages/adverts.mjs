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
//   It stays on their device, and one post goes in at a time, as in the app.

import { faq, hero, onePost, steps } from './basics.mjs';
import { COMPANY, notYetLine, promises } from './company.mjs';
import { PHOTO_CHANNELS, PHOTO_LIMIT } from './photo-story.mjs';
import { businesses } from './showcase.mjs';

export const START_PATH = '/start/';

const PASTE = ['Write or paste your posts', 'Choose Create Post and tick the accounts it’s for. Type your words or paste them in, then add a photo.'];
const CONNECT = ['Connect your accounts', 'In Calendar, choose Add Channel. You sign in with Facebook itself, so we never see your password.'];
const TIME = ['Pick the times', 'Check the preview, choose a day and time, then Schedule (on a phone, press Post first). You can change or cancel a post until it goes out.'];
const FREE = 'Yes. Meta’s own Business Suite is free, and may be all you need for one Page and one Instagram account. Kanosena is for when you want to plan months ahead, send one post to two or more Pages with different words on each, or set a post to repeat every week.';
// The same three steps once owners can turn photos into posts (LIVE_PHOTOS in build-pages.mjs).
const PILE = ['Choose your photos', 'Up to 20 at a time, from your phone or computer. Add a few words if you want to, then press Create and schedule. The first time, it may ask what your business does.'];
const LIST = ['See what’s going out', 'A post a day, from your next free day. Read them, change one in your calendar or undo them all. Nothing goes out before tomorrow.'];
const PHOTOS_FREE = 'Yes. Meta’s own Business Suite is free, and may be all you need for one Page and one Instagram account. Kanosena is for when you’d rather hand over your photos and have the posts written and scheduled, or you post in more places than those two.';

export const adverts = [
  {
    slug: 'facebook',
    title: 'Get next week’s posts done today',
    description: 'Write a week of Facebook and Instagram posts in one go, and Kanosena puts them out at the times you pick. For UK small businesses.',
    h1Html: 'Get next week’s posts <span class="hl">done today</span>',
    lede: 'Pick a few photos off your phone and write a line for each. Kanosena puts them on your Facebook Page and Instagram through the week, at the times you choose.',
    steps: [CONNECT, PASTE, [TIME[0], `${TIME[1]} Something on every week? Set the post to repeat, and stop it whenever you like.`]],
    withPhotos: {
      description: 'Choose photos of your work and press one button. Kanosena writes the posts and puts them on Facebook and Instagram, one a day. For UK small businesses.',
      lede: 'Pick a few photos off your phone and press one button. Kanosena writes the posts and puts them on your Facebook Page and Instagram, one a day. Change or undo them any time before they go out.',
      steps: [CONNECT, PILE, LIST],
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
  },
  {
    slug: 'chatgpt',
    // Its own words, kept apart from the shared ones while this page is rebuilt.
    free: 'For Facebook and Instagram, yes, with Meta’s own Business Suite. Kanosena is for when you’d rather have one simple calendar, or you post in more places than those two.',
    notYet: (path) => `New accounts can’t connect LinkedIn, TikTok or Google Business Profile. See <a href="${path}">every account you can connect</a>.`,
    title: 'Turn your post ideas into a planned week',
    description: 'Paste in the posts you’ve worked out, add your own photos and choose when each one goes out on Facebook and Instagram.',
    h1Html: 'You’ve got the ideas. <span class="hl">Now plan the week</span>',
    lede: 'Paste in the posts you’ve worked out, add your own photos and choose the days. Kanosena puts them on your Facebook Page and Instagram at the times you pick.',
    steps: [
      ['Check the words', 'Read each post as a customer would. Put right any price, date or claim before you use it.'],
      ['Paste and add photos', 'Connect your accounts under Add Channel. Then choose Create Post, tick where it’s going, paste your words and add a photo.'],
      TIME,
    ],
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
      ['Does Kanosena write the posts?', 'No. You bring the words and check them. Kanosena puts them on your accounts at the times you pick.'],
      ['Can I paste the whole week in one go?', 'No, you add one post at a time. Each has its own words, photo, day and time.'],
    ],
    // The first answer once owners can turn photos into posts.
    photoAnswers: { 'Does Kanosena write the posts?': 'It can, from photos of your work. If you’ve already got the words, as on this page, you check them and Kanosena puts them on your accounts at the times you pick.' },
    note: 'Kanosena is a separate service, run by Steady Lamp Ltd. It isn’t part of ChatGPT or connected with OpenAI.',
  },
];

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const icon = (name) => `<img src="/platforms/large/${name.toLowerCase()}.png" width="18" height="18" alt="${name}">`;

// A week with two of a made-up café's posts in it, and a box to add your own.
// The box needs public/start.js. Without it, the week is a picture of the idea.
const pasteBox = (esc) => {
  const [buns, , evening] = businesses[0].posts;
  const planned = { 0: ['08:00', buns], 4: ['17:00', evening] };
  return `<div class="paste" id="try">
        <div class="words" hidden>
          <label for="words">Paste one of your posts</label>
          <textarea id="words" rows="3" autocomplete="off" placeholder="Paste it here, or type a few words" aria-describedby="said"></textarea>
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

export const advertPages = (esc, { accountsPath, price, trialDays, trialShort, trialExpiry, trialUrl, allPlans, tiers, photos, run }) => adverts.map((advert) => photos ? { ...advert, ...advert.withPhotos } : advert).map((advert) => ({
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
  panel: advert.paste ? pasteBox(esc) : advert.month ? `${run(advert.month[0])}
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
