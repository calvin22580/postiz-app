// OURS (2026-12-27): Post to Facebook and Instagram together (/guides/post-to-facebook-and-instagram-together/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, SCHEDULE_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { FREE_PATH } from '../compare.mjs';
import { ACCESS_PATH, LINK_PATH } from '../facebook.mjs';
import { SIZES_PATH } from '../howtos.mjs';
import { paidCalendar } from '../company.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'post-to-facebook-and-instagram-together/',
  name: 'Post to Facebook and Instagram together',
  short: 'Three ways to put one post on both, two of them free, and what to change between them.',
};

const SOURCES = {
  instagram: ['Sharing Instagram posts to a Page (Instagram)', 'https://help.instagram.com/356902681064399/?cms_platform=iphone-app'],
  steps: ['Meta’s steps for posting to both (TrackMedia, December 2026)', 'https://www.trackmedia.app/blog/how-to-post-to-instagram-and-facebook-at-the-same-time'],
  suite: ['Posting in Meta Business Suite (Meta)', 'https://www.facebook.com/business/help/942827662903020'],
  crossPost: ['What can be cross-posted (Meta)', 'https://www.facebook.com/business/help/914097058035853'],
  socialBee: ['Sharing Facebook posts to Instagram (SocialBee, December 2026)', 'https://socialbee.com/blog/how-to-share-facebook-posts-to-instagram'],
  metricool: ['Posting to both (Metricool, December 2026)', 'https://metricool.com/crossposting-instagram-facebook/'],
  mentions: ['Tagging on each network (Buffer)', 'https://support.buffer.com/articles/adding-mentions-tags-in-posts-ulm0tGb2Ej'],
  hashtags: ['Instagram’s five hashtags (Social Media Today, December 2025)', 'https://www.socialmediatoday.com/news/instagram-implements-new-limits-on-hashtag-use/808309/'],
  links: ['Facebook’s limit on links (Social Media Today, September 2026)', 'https://socialmediatoday.com/news/facebook-pages-get-charged-for-link-posts/830743'],
};

export function page(esc, { accountsPath, price, trialShort, photos }) {
  return {
    ...guide,
    title: 'Post to Facebook and Instagram at the same time, free',
    description: 'How to post to Facebook and Instagram at the same time: in the Instagram app, in Meta Business Suite or in a scheduler, and what to change between them.',
    heroContent: hero(esc, {
      h1Html: 'Post to Facebook and Instagram <span class="hl">at the same time</span>',
      lede: 'Yes, you can, and it’s free. Turn on your Page under Also share on in the Instagram app, or tick both accounts in Meta Business Suite. You need a business or creator Instagram account linked to your Facebook Page.',
      ctas: `<a class="btn btn-butter" href="#instagram-app">Show me the steps</a>
        <a class="btn btn-ghost" href="#wrong">What goes wrong</a>`,
      small: `Steps checked on ${CHECKED}. Meta moves its buttons often, so yours may differ a little. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.`,
    }),
    panel: answers(esc, [
      ['On your phone', 'The Instagram app', 'Free. The Page gets the same words'],
      ['On a computer', 'Meta Business Suite', 'Free. You can change the words for each'],
      ['With other accounts too', 'A scheduling tool', 'Some are free, some you pay for'],
    ]),
    body: `<section id="ways">
    <div class="wrap">
      <div class="section-head">
        <h2>Three ways to <span class="hl">do it</span></h2>
        <p>These are for a Facebook Page, not your own profile. Link the accounts first: here’s <a href="${LINK_PATH}">how to link Instagram to a Facebook Page</a>.</p>
      </div>
      ${table(esc, 'Ways to post to Facebook and Instagram together', ['Way', 'Best for', 'You need', 'Different words on each?'], [
        ['Instagram app', 'A photo that’s already on your phone', 'A business or creator account linked to the Page, and full control of the Page', 'No, the Page gets the same words'],
        ['Meta Business Suite', 'Planning on a computer, for free', 'The two linked, and full control or permission to post content on both', 'Yes'],
        ['A scheduling tool', 'Seeing other accounts on the same calendar', 'A Page, and usually a business or creator account', 'Check first. Kanosena and Buffer both let you'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.instagram, SOURCES.steps, SOURCES.suite, SOURCES.mentions])}. If you can post but can’t share, see <a href="${ACCESS_PATH}">who can do what on a Page</a>.</p>
    </div>
  </section>

  <section id="instagram-app">
    <div class="wrap">
      <div class="section-head">
        <h2>In the <span class="hl">Instagram app</span></h2>
        <p>This works in the app on an iPhone or Android phone, not on a computer.</p>
      </div>
      ${steps(esc, [
        ['Make the post', 'Tap Create, choose your photo or video, then tap Next. Make any edits and tap Next again.'],
        ['Turn on your Page', 'Scroll down and tap Also share on, then tap the switch beside your Page. Check it’s the Page and not your own profile.'],
        ['Go back and share', 'Tap the arrow to go back, then tap Share. It goes to Instagram and your Page together.'],
      ])}
      <p class="guide-link">To do it every time, open your profile, tap the menu and look for Crossposting.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.instagram, SOURCES.steps, SOURCES.metricool])}.</p>
    </div>
  </section>

  <section id="business-suite">
    <div class="wrap split">
      <h2>In Meta Business Suite</h2>
      <div class="say">
      <p>Go to business.facebook.com, choose Create post, and tick your Page and your Instagram account under Post to. Under Post details, you can write different words for each one. It’s the free way we’d pick for a business, because you can fix the link and the tags before anything goes out.</p>
      <p>It also puts stories and reels on both. For every step, and for setting a time, see <a href="${SCHEDULE_PATH}">how to schedule Facebook and Instagram posts</a>.</p>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.suite, SOURCES.crossPost, SOURCES.steps])}.</p>
      </div>
    </div>
  </section>

  <section id="kanosena">
    <div class="wrap">
      <div class="section-head">
        <h2>In a scheduler such as <span class="hl">Kanosena</span></h2>
        <p>That’s ours, so we can tell you exactly what to press. Connect your Page and your Instagram account first.</p>
      </div>
      ${steps(esc, [
        ['Choose both accounts', 'In Calendar, choose Create Post. Pick your Facebook Page and your Instagram account.'],
        ['Write it once', 'Add your photo and your words. They go to both accounts.'],
        ['Change one, then schedule', 'Select one account’s own tab, the one with its picture, and choose Edit content. What you change there stays on that account. Pick the day and time, then choose Schedule. On a phone, Schedule is in the Post menu.'],
      ])}
      <p class="guide-link">Get the shared version right first. Once you’ve chosen Edit content for an account, later changes to the shared version don’t reach it.</p>
    </div>
  </section>

  <section id="wrong">
    <div class="wrap">
      <div class="section-head">
        <h2>What goes <span class="hl">wrong</span></h2>
        <p>These are the parts that don’t carry over well.</p>
      </div>
      <ul class="helps">
        <li><b>Links</b><span>A web address in an Instagram caption can’t normally be tapped, so put it in your bio. On Facebook, use the real link, as “link in bio” makes no sense there. Some Pages can now only post two links a month unless they pay Meta, so save them for posts that need one.</span></li>
        <li><b>@names</b><span>An Instagram name isn’t the same as a Facebook Page’s. Tag the right one in each version, or just write the business’s name.</span></li>
        <li><b>Hashtags</b><span>Instagram said in December 2025 that it was cutting the limit to five on each post. You can leave them off Facebook.</span></li>
        <li><b>Picture shape</b><span>A wide photo looks small on Instagram, and a very tall or wide one can be cropped. 1080 × 1350 works on both. See our <a href="${SIZES_PATH}">picture sizes and free templates</a>.</span></li>
        <li><b>Words with no picture</b><span>Fine on Facebook, but Instagram needs a photo or video.</span></li>
        <li><b>Personal accounts</b><span>A personal Instagram account can’t share to a Page any more. Switch it to a business or creator account, which is free but makes it public.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [SOURCES.socialBee, SOURCES.metricool, SOURCES.links, SOURCES.mentions, SOURCES.hashtags, SOURCES.steps])}.</p>
    </div>
  </section>

  <section id="change">
    <div class="wrap">
      <div class="section-head">
        <h2>The one change <span class="hl">worth making</span></h2>
        <p>Keep the photo and change the last line. Here’s a made-up bakery.</p>
      </div>
      <ul class="helps">
        <li><b>On Facebook</b><span>Hot cross buns are back from Friday. We bake 60 a day and they go early. Order yours by Thursday noon: bakery.example/order</span></li>
        <li><b>On Instagram</b><span>Hot cross buns are back from Friday. We bake 60 a day and they go early. Order by Thursday noon with the link in our bio. #hotcrossbuns #leedsbakery</span></li>
      </ul>
    </div>
  </section>

  <section id="fit" class="band butter">
    <div class="wrap split">
      <h2>Do you need to pay?</h2>
      <div class="say">
      <p>For one Page and one Instagram account, probably not. If you use other networks, start with our <a href="${FREE_PATH}">comparison of free schedulers</a>.</p>
      <p>${paidCalendar(photos)}, from ${esc(price)} a month, with no free plan. It’s worth a look if you’d like Facebook, Instagram, Bluesky and X on one calendar. It doesn’t read or answer comments, and new accounts can’t connect LinkedIn, Google Business Profile or TikTok. ${esc(trialShort)}</p>
      <p>Check <a href="${accountsPath}">which accounts you can connect</a>, or <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Why can’t I share my Instagram post to my Facebook Page?', 'The usual reasons are that your Instagram is still a personal account, it isn’t linked to that Page, the two aren’t in the same Accounts Center, or you don’t have full control of the Page.'],
    ['Can I post a story to both at once?', 'Yes. In the Instagram app, make the story, tap Next, then Sharing options under Your story, and choose to share it to Facebook too. Meta Business Suite can do it as well.'],
    ['Can I send a Facebook post to Instagram after it’s published?', 'No, according to SocialBee’s guide to Meta’s tools. Choose both before you publish, or make the post again on Instagram.'],
  ])}`,
  };
}
