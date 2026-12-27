// OURS (2026-12-27): How to schedule Instagram Stories (/guides/schedule-instagram-stories/). The rules at the top of
// compare.mjs apply here too. What our own story posts hold comes from instagram.provider.ts and its settings screen.
import { BASICS_PATH, SCHEDULE_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { FREE_PATH, PRICES_PATH } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'schedule-instagram-stories/',
  name: 'How to schedule Instagram Stories',
  short: 'What you can schedule for free, what gets left out, and how to put a link in.',
};

const SOURCES = {
  suite: ['Stories in Meta Business Suite (Meta)', 'https://www.facebook.com/business/help/972600925713914'],
  app: ['Scheduled posts and reels (Instagram)', 'https://help.instagram.com/439971288310029'],
  metaOne: ['Scheduling a story with Meta One (Meta)', 'https://www.meta.com/en-gb/help/subscriptions/1066097999375427/'],
  metaOnePrice: ['Meta One prices (Meta, September 2026)', 'https://about.fb.com/news/2026/09/introducing-meta-one-subscription-service-more-features-ai/'],
  metaOneUk: ['Meta One in the UK (Black Fire Marketing, October 2026)', 'https://blackfiremarketing.co.uk/blog/meta-one-business-uk'],
  developers: ['Story rules for scheduling tools (Meta)', 'https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media'],
  linkSticker: ['Links in stories (Instagram)', 'https://about.instagram.com/blog/announcements/expanding-sharing-links-in-stories-to-everyone'],
  socialPilot: ['What survives scheduling (SocialPilot, December 2026)', 'https://www.socialpilot.co/strategy/schedule-instagram-stories'],
  posteady: ['Scheduling stories (Posteady, December 2026)', 'https://www.posteady.com/blog/can-you-schedule-instagram-stories'],
  buffer: ['Instagram in Buffer', 'https://support.buffer.com/articles/scheduling-instagram-posts-reels-stories-and-notifications-3XA98S9Q5p'],
  bufferGuide: ['Buffer’s guide to scheduling stories (November 2026)', 'https://buffer.com/resources/how-to-schedule-instagram-stories/'],
  later: ['Stories in Later', 'https://help.later.com/en/articles/14684545'],
  metricool: ['Instagram in Metricool', 'https://help.metricool.com/schedule-and-post-on-instagram-6b6q5'],
  hootsuite: ['Instagram in Hootsuite', 'https://help.hootsuite.com/s/article/create-ig?language=en_US'],
};

export function page(esc, { accountsPath, trialShort }) {
  return {
    ...guide,
    title: 'How to schedule Instagram Stories for free | Kanosena',
    description: 'Schedule Instagram Stories for free in Meta Business Suite. The steps, how to add a link, and what gets left out: polls, quizzes and music.',
    heroContent: hero(esc, {
      h1Html: 'How to <span class="hl">schedule Instagram Stories</span>',
      lede: 'Yes, you can schedule them for free, in Meta Business Suite. You can add text and a link there. Polls, quizzes and music have to be added by hand in the Instagram app when you post.',
      ctas: `<a class="btn btn-butter" href="#business-suite">Show me the steps</a>
        <a class="btn btn-ghost" href="#link">Add a link</a>`,
      small: `Checked on ${CHECKED}. Meta moves its menus often. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['For free', 'Meta Business Suite', 'Needs a business or creator account'],
      ['In the Instagram app', 'Only if you pay', 'With Meta One Advanced or a bigger plan'],
      ['Polls, quizzes and music', 'Not when it’s scheduled', 'Add them by hand as you post'],
    ]),
    body: `<section id="ways">
    <div class="wrap">
      <div class="section-head">
        <h2>Three ways <span class="hl">to do it</span></h2>
        <p>Guides disagree about the Instagram app. Its free scheduler covers posts and reels only. Since September 2026, some of Meta’s paid plans can schedule stories there too.</p>
      </div>
      ${table(esc, 'Ways to schedule an Instagram story', ['Where', 'Cost', 'Account', 'What to know'], [
        ['Meta Business Suite', 'Free', 'A business or creator account you manage there', 'Works on a computer or in its own app. Takes text, mentions, some stickers and a link'],
        ['Instagram app', 'From $49.99 a month | Meta’s list price for Meta One Advanced', 'An eligible account with Meta One Advanced, Expert or Max', 'Up to 30 days ahead. Meta’s page doesn’t say which stickers you can use'],
        ['A scheduling tool', 'Depends on the tool | Some have a free plan', 'A business or creator account, if you want it to post by itself', 'A picture or a video. Links, polls and music need you to finish the story on your phone'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.suite, SOURCES.app, SOURCES.metaOne, SOURCES.metaOnePrice, SOURCES.metaOneUk, SOURCES.developers, SOURCES.posteady, SOURCES.socialPilot, SOURCES.bufferGuide])}. Meta’s announcement doesn’t give Meta One prices in pounds. One UK agency’s guide lists two it found for Advanced, £33.99 and £41.99 a month, so look in your own app.</p>
    </div>
  </section>

  <section id="business-suite">
    <div class="wrap">
      <div class="section-head">
        <h2>With Meta <span class="hl">Business Suite</span></h2>
        <p>Use a computer if you can. That’s where Meta’s instructions show the link button.</p>
      </div>
      ${steps(esc, [
        ['Choose Create story', 'Go to business.facebook.com and sign in. Create story is on the home page and under Content. Under Post to, pick Instagram, your Facebook Page or both.'],
        ['Add your pictures or videos', 'You can add up to 10. Choose Edit beside each one to crop it, trim it, or add text, mentions or stickers. Add link is there too.'],
        ['Pick the time', 'Under Scheduling options, choose Schedule, set the date and time, then choose Schedule again.'],
      ])}
      <p class="guide-link">On a phone, open the Meta Business Suite app, add a story, then choose Schedule for later. Meta’s page doesn’t say how far ahead you can go. SocialPilot says from 20 minutes to 29 days.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.suite, SOURCES.bufferGuide, SOURCES.socialPilot])}. Scheduling an ordinary post instead? See <a href="${SCHEDULE_PATH}">how to schedule Facebook and Instagram posts</a>.</p>
    </div>
  </section>

  <section id="link">
    <div class="wrap">
      <div class="section-head">
        <h2>How to put <span class="hl">a link in</span></h2>
        <p>Pick one of these before you design the story, because it changes where you schedule it.</p>
      </div>
      <ul class="helps">
        <li><b>Schedule it with the link</b><span>Use Add link in Meta Business Suite on a computer. Schedule one test story first, then tap the link once it’s live.</span></li>
        <li><b>Get a reminder and finish it</b><span>Some tools send the story to your phone at the time you chose. Open it in Instagram, tap the stickers button, choose Link, paste your address and share.</span></li>
        <li><b>Do without one</b><span>Write “Link in our bio” or your phone number in the picture. It isn’t tappable, but nobody has to be at their phone when it goes out.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.suite, SOURCES.linkSticker, SOURCES.socialPilot])}.</p>
    </div>
  </section>

  <section id="size">
    <div class="wrap split">
      <h2>Get the size right</h2>
      <div class="say">
      <p>Make it 1080 × 1920 pixels, the tall shape of a phone. A video can run from 3 to 60 seconds if a scheduling tool is posting it.</p>
      <p>Keep words, faces and prices out of the top 250 pixels and the bottom 340, where Instagram puts your name and the reply box. Our <a href="${BASICS_PATH}instagram-safe-zones/">safe zones guide</a> has a free template and lets you check your own picture. Leave a clear space if you’re adding a link by hand.</p>
      <p class="fine">Source: ${sourceList(esc, [SOURCES.developers])}. The safe zone is our suggestion. Instagram doesn’t publish one for ordinary stories.</p>
      </div>
    </div>
  </section>

  <section id="tools">
    <div class="wrap">
      <div class="section-head">
        <h2>Which tools <span class="hl">post it for you</span></h2>
        <p>Some publish the story. Some only remind you to. Many do both, depending on what’s in it. This is what each company’s help pages say. We haven’t tested the other tools.</p>
      </div>
      ${table(esc, 'How scheduling tools handle Instagram Stories', ['Tool', 'Posts by itself', 'Reminds you instead', 'Worth knowing'], [
        ['Buffer', 'Yes, on business and creator accounts', 'Personal accounts, and any story with text, music, a link or stickers added in Buffer', 'Its free plan includes stories'],
        ['Later', 'Yes, on business accounts', 'Creator accounts, and any story that needs a link, poll, music or tag', 'Paid plans only, and you schedule them on a computer'],
        ['Metricool', 'Yes, on business and creator accounts', 'Any story with a link, mention or interactive sticker', 'The reminder can come by email or on your phone'],
        ['Hootsuite', 'On business accounts', 'Creator accounts, and stories with more than one picture or video', 'Its page also says a story with a single picture needs the reminder, so ask before you pay'],
        ['Kanosena', 'Yes: one picture or one video', 'No reminders', 'No links, polls, music or other stickers'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.buffer, SOURCES.bufferGuide, SOURCES.later, SOURCES.metricool, SOURCES.hootsuite])}. The limit is Meta’s: it <a href="${SOURCES.developers[1]}">doesn’t let other tools publish link, poll or location stickers</a>. With a reminder, nothing goes out until you open it and share it.</p>
      <p class="fine">Have a creator account? Buffer and Metricool say its stories can go out by themselves. Later and Hootsuite say they can’t. Try one before you rely on any tool, including ours.</p>
    </div>
  </section>

  <section id="find">
    <div class="wrap">
      <div class="section-head">
        <h2>Find a story <span class="hl">you’ve scheduled</span></h2>
        <p>Look where you scheduled it. Stories have their own list, apart from your posts.</p>
      </div>
      <ul class="helps">
        <li><b>Meta Business Suite</b><span>Open Content, then Stories, then Scheduled. Use the three dots to publish it now, change the time or delete it.</span></li>
        <li><b>Instagram app, with Meta One</b><span>Start a new story, tap Add to story, then the Schedule tab. Open the story and tap the three dots.</span></li>
        <li><b>Another tool</b><span>Look in that tool’s calendar. Our guide to <a href="${BASICS_PATH}see-scheduled-posts/">finding scheduled posts</a> covers what to check if something’s missing.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.suite, SOURCES.metaOne])}.</p>
    </div>
  </section>

  <section id="kanosena" class="band butter">
    <div class="wrap split">
      <h2>Where Kanosena fits</h2>
      <div class="say">
      <p>Kanosena is a paid calendar for posts you write yourself. When you add a post for Instagram, you can set its type to Story, add one picture or one video and choose the time. Put your words in the picture itself.</p>
      <p>Choose something else if stories are your main reason to pay. Meta Business Suite does more with them, for free. If you need polls or music, pick a tool that sends reminders. Our <a href="${FREE_PATH}">free schedulers</a> and <a href="${PRICES_PATH}">UK prices</a> guides compare them.</p>
      <p>Kanosena makes more sense if you want stories and posts for several accounts on one calendar. Check <a href="${accountsPath}">which accounts you can connect</a>, then <a href="/#pricing">see the plans</a>. ${esc(trialShort)}</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Why can’t I schedule a story in the Instagram app?', 'The free scheduler in the app only covers posts and reels. Scheduling a story there needs Meta One Advanced or a bigger plan. Meta Business Suite does it for free.'],
    ['Can I schedule a story with a poll or music?', 'Not so that it posts by itself. Use a tool that sends a reminder, then add the poll or the song in Instagram before you share it.'],
    ['Can I schedule a story from a personal account?', 'Not in Meta Business Suite, which needs a business or creator account. Buffer can send a personal account a reminder. You can switch to a professional account in Instagram’s settings.'],
    ['Do scheduled stories still disappear after 24 hours?', 'Yes. The 24 hours start when the story goes out, not when you schedule it.'],
    ['Can I post the same story to Facebook?', 'Yes. In Meta Business Suite, tick your Facebook Page and your Instagram account under Post to.'],
  ])}`,
  };
}
