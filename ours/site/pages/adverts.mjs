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

import { faq, hero, onePost, steps } from './basics.mjs';
import { COMPANY } from './company.mjs';
import { PHOTO_CHANNELS, PHOTO_LIMIT } from './photo-story.mjs';
import { businesses } from './showcase.mjs';

export const START_PATH = '/start/';

const PASTE = ['Write or paste your posts', 'Choose Create Post and tick the accounts it’s for. Type your words or paste them in, then add a photo.'];
const CONNECT = ['Connect your accounts', 'In Calendar, choose Add Channel. You sign in with Facebook itself, so we never see your password.'];
const TIME = ['Pick the times', 'Check the preview, choose a day and time, then Schedule (on a phone, press Post first). You can change or cancel a post until it goes out.'];
// The same three steps once owners can turn photos into posts (LIVE_PHOTOS in build-pages.mjs).
const PILE = ['Choose your photos', 'Up to 20 at a time, from your phone or computer. Add a few words if you want to, then press Create and schedule. The first time, it may ask what your business does.'];
const LIST = ['See what’s going out', 'A post a day, from your next free day. Read them, change one or undo them all. Nothing goes out before tomorrow.'];

export const adverts = [
  {
    slug: 'facebook',
    title: 'Get next week’s posts done today',
    description: 'Write a week of Facebook and Instagram posts in one go, and Kanosena puts them out at the times you pick. For UK small businesses.',
    h1Html: 'Get next week’s posts <span class="hl">done today</span>',
    lede: 'Pick a few photos off your phone and write a line for each. Kanosena puts them on your Facebook Page and Instagram through the week, at the times you choose.',
    steps: [CONNECT, PASTE, TIME],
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
    title: 'Turn your post ideas into a planned week',
    description: 'Paste in the posts you’ve worked out, add your own photos and choose when each one goes out on Facebook and Instagram.',
    h1Html: 'You’ve got the ideas. <span class="hl">Now plan the week</span>',
    lede: 'Paste in the posts you’ve worked out, add your own photos and choose the days. Kanosena puts them on your Facebook Page and Instagram at the times you pick.',
    steps: [
      ['Check the words', 'Read each post as a customer would. Put right any price, date or claim before you use it.'],
      ['Paste and add photos', 'Connect your accounts under Add Channel. Then choose Create Post, tick where it’s going, paste your words and add a photo.'],
      TIME,
    ],
    month: ['restaurants-and-cafes', 'café'],
    note: 'Kanosena is a separate service, run by Steady Lamp Ltd. It isn’t part of ChatGPT or connected with OpenAI.',
  },
];

const example = (slug, esc) => {
  const { business, posts: [{ photo, alt, copy }] } = businesses.find((b) => b.slug === slug);
  return `<li><img class="photo" src="/photos/${photo}.webp" width="840" height="600" loading="lazy" alt="${esc(alt)}"><h3>${esc(business)}</h3><p>${esc(copy)}</p></li>`;
};

export const advertPages = (esc, { accountsPath, price, trialDays, trialShort, trialExpiry, trialUrl, allPlans, photos, run }) => adverts.map((advert) => photos ? { ...advert, ...advert.withPhotos } : advert).map((advert) => ({
  path: `${START_PATH}${advert.slug}/`,
  name: advert.title,
  title: `${advert.title} | Kanosena`,
  description: advert.description,
  heroContent: hero(esc, {
    h1Html: advert.h1Html,
    lede: advert.lede,
    ctas: `<a class="btn" href="#pricing">Start free trial</a>
        <a class="btn btn-ghost" href="#how">See how it works</a>`,
    small: `Free for ${trialDays} days, then ${allPlans ? 'from ' : ''}${price} a month unless you cancel. Card needed to start.`,
  }),
  // The advert for two accounts at once shows that. The others show posts from a month.
  panel: advert.month ? `${run(advert.month[0])}
        <p class="note">Part of a month planned for a made-up ${esc(advert.month[1])}.</p>` : onePost,
  body: `<section id="how">
    <div class="wrap">
      <div class="section-head">
        <h2>Three steps, <span class="hl">one sitting</span></h2>
        <p>It works in your web browser, on a computer or a phone. Once a post is scheduled you can close it and get on with your day.</p>
      </div>
      ${steps(esc, advert.steps)}
    </div>
  </section>
${advert.examples ? `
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
        <li>${photos ? `<b>Yes, if you have photos but no time</b><span>Choose them and Kanosena writes the posts for ${PHOTO_CHANNELS}. You can write your own too.</span>` : '<b>Yes, if you write your own posts</b><span>You bring the words and the photos. Kanosena gets them out on time.</span>'}</li>
        <li><b>Not yet, if you need other accounts</b><span>New accounts can’t connect LinkedIn, TikTok or Google Business Profile. See <a href="${accountsPath}">every account you can connect</a>.</span></li>
        <li><b>No, if you only have a personal profile</b><span>Kanosena can’t post to a personal Facebook profile or a group. A Page is free to set up.</span></li>
      </ul>
    </div>
  </section>

  <section id="pricing" class="band butter">
    <div class="wrap split">
      <div>
        <h2>${allPlans ? 'From ' : ''}${price} a month, after ${trialDays} days free</h2>
        <p>${allPlans ? 'Pick from four plans by how many channels you need, all priced in pounds.' : 'One price in pounds for up to 5 connected accounts.'} We’re not registered for VAT, so none is added.</p>
      </div>
      <div class="say">
        <p><b>Today:</b> verify your email, create your account and add a card on Stripe’s secure page. You pay nothing today, and you see the date of your first payment before you start.</p>
        <p><b>For ${trialDays} days:</b> ${photos ? 'turn your photos into posts, or write your own' : 'schedule your own posts to your own accounts'}. Every new business can start one free trial.</p>
        <p><b>After that:</b> ${esc(trialExpiry[0].toLowerCase() + trialExpiry.slice(1))}</p>
        <p><b>Not for you?</b> Cancel within 14 days of your first payment and we refund it in full. We email you a reminder before that payment${allPlans ? ', and an earlier one too if you pay by the year. Each yearly renewal gets the same 14 days' : ''}. It’s all in our <a href="/terms/#fees">terms</a>.</p>
        <p class="guide-link"><a class="btn" href="${trialUrl}">Start free trial</a></p>
        <p class="fine">${esc(trialShort)}</p>
        <p class="fine">Disabled channels still count towards ${allPlans ? 'your plan’s limit' : 'the 5'}. We’re opening a few trial places at a time. If sign-up is closed when you get there, <a href="mailto:${COMPANY.email}">email us</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Can’t I do this for free?', `For Facebook and Instagram, yes, with Meta’s own Business Suite. Kanosena is for when you’d rather ${photos ? 'hand over your photos and have the posts written and scheduled' : 'have one simple calendar'}, or you post in more places than those two.`],
    ['Will anything go out without me?', photos ? 'No. Nothing is scheduled until you press the button, and posts made from your photos never go out before the next day. After that they go out by themselves, so read them first. You can change or cancel each one until it goes out.' : 'No. Only the posts you schedule go out, at the times you picked. You can change or cancel each one until then.'],
    ...(photos ? [['How many photos can I send?', PHOTO_LIMIT]] : []),
    ['What if a post doesn’t go out?', 'If a post fails, or we can’t confirm it went out, we normally email you and leave a note in Kanosena.'],
    ['Who runs Kanosena?', `${COMPANY.legalName}, a company registered in England and Wales, number ${COMPANY.number}. We’re small and new. Email ${COMPANY.email} and we’ll help.`],
  ])}
${advert.note ? `
  <section><div class="wrap"><p class="fine">${esc(advert.note)}</p></div></section>
` : ''}`,
}));
