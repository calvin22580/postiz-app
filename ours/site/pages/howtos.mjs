// OURS (2026-12-24): five more free guides under /guides/: when people search
// for each trade, how to find a scheduled post, picture sizes and safe zones
// (templates drawn by ours/site/render-size-templates.mjs) and setting up a
// Facebook Page.
// The rules at the top of basics.mjs apply here too. Checked on 24/12/2026.
import { CALENDAR_PATH, SCHEDULE_PATH, TIMES_PATH, BASICS_PATH, answers, faq, hero, sourceList, steps, table } from './basics.mjs';
import { SEARCHES_CHECKED, searches } from './searches.mjs';

export const HOWTOS_CHECKED = '24/12/2026';
export const SEARCHES_PATH = BASICS_PATH + 'when-uk-customers-search/';
export const FIND_PATH = BASICS_PATH + 'see-scheduled-posts/';
export const SIZES_PATH = BASICS_PATH + 'instagram-and-facebook-image-sizes/';
export const SAFE_PATH = BASICS_PATH + 'instagram-safe-zones/';
export const PAGE_PATH = BASICS_PATH + 'set-up-a-facebook-page/';

// Cards on the guides hub, after the ones in basics.mjs.
export const howtos = [
  { path: SEARCHES_PATH, name: 'When UK customers search for each trade', short: `The busy and quiet months for ${searches.flatMap((group) => group.rows).length} trades and services, from four years of Google searches.` },
  { path: FIND_PATH, name: 'How to see your scheduled posts', short: 'Find, change or cancel a post waiting on Instagram or Facebook, and what to do if it’s missing.' },
  { path: SIZES_PATH, name: 'Instagram and Facebook picture sizes', short: 'The sizes that work, and free templates that show what gets covered or cropped.' },
  { path: SAFE_PATH, name: 'Instagram safe zones for stories and reels', short: 'Which parts get covered, free templates, and a checker for your own picture.' },
  { path: PAGE_PATH, name: 'How to set up a Facebook Page', short: 'Step by step for a UK business, with the company details to add and who to give access.' },
];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const short = (month) => MONTHS[month].slice(0, 3);
const all = searches.flatMap((group) => group.rows);

// Months next to each other become one stretch, December and January included.
const stretches = (months) => {
  const runs = [];
  for (const month of months) {
    if (runs.at(-1)?.at(-1) === month - 1) runs.at(-1).push(month);
    else runs.push([month]);
  }
  if (runs.length > 1 && runs[0][0] === 0 && runs.at(-1).at(-1) === 11) runs[0] = [...runs.pop(), ...runs[0]];
  return runs;
};
const spoken = (months, none) =>
  stretches(months).map((run) => (run.length > 2 ? `${short(run[0])} to ${short(run.at(-1))}` : run.map(short).join(' and '))).join(', ') || none;
const monthBefore = (months) => stretches(months).map(([first]) => short((first + 11) % 12)).join(', ') || 'Any time';

// Every row has the same scale, so a tall bar means the same in each.
const bars = (name, values, busy) => {
  const top = 48;
  const height = (value) => Math.round((value / 240) * top * 10) / 10;
  return `<svg class="spark" viewBox="0 0 166 ${top}" width="166" height="${top}" role="img" aria-label="${name}: ${values.map((value, month) => `${MONTHS[month]} ${value}`).join(', ')}"><path d="M0 ${top - height(100)}H166"/>${values.map((value, month) => `<rect${busy.includes(month) ? ' class="busy"' : ''} x="${month * 14}" y="${top - height(value)}" width="12" height="${height(value)}"><title>${MONTHS[month]}: ${value}</title></rect>`).join('')}</svg>`;
};

const count = (month, column) => all.filter((row) => row[column].includes(month)).length;
const flat = all.filter(([, , , , busy]) => !busy.length);

function searchesPage(esc, { hubPath }) {
  const id = (name) => name.toLowerCase().replace(/[^a-z]+/g, '-');
  const head = ['Trade', 'January to December', 'Busy', 'Quiet', 'Start posting'];
  return {
    path: SEARCHES_PATH,
    name: 'When UK customers search for each trade',
    title: 'When UK customers search for each trade, by month',
    description: `The busy and quiet months for ${all.length} UK trades and services, from four years of Google searches. See when to start posting for yours.`,
    heroContent: `${hero(esc, {
      h1Html: 'When UK customers <span class="hl">search for each trade</span>',
      lede: `We looked at four years of UK Google searches for ${all.length} trades and services. ${count(0, 4)} of them are busy in January and ${count(11, 5)} are quiet in December. Find yours and start posting before the rush.`,
      ctas: `<a class="btn btn-butter" href="#trades">Find your trade</a>
        <a class="btn btn-ghost" href="#how">How we worked it out</a>`,
      small: `Searches from 2022 to 2025, checked on ${SEARCHES_CHECKED}.`,
    })}`,
    panel: answers(esc, [
      ['Busy in January', `${count(0, 4)} of ${all.length}`, 'Gyms, dentists, builders and more'],
      ['Quiet in December', `${count(11, 5)} of ${all.length}`, 'A good month to write for January'],
      ['No clear peak', `${flat.length} of ${all.length}`, 'No month stands out as busy, though many dip in December'],
    ]),
    body: `<nav class="jump" aria-label="Kinds of business"><div class="wrap">
    ${searches.map(({ name }) => `<a href="#${id(name)}">${esc(name)}</a>`).join('')}
  </div></nav>

  <section id="found">
    <div class="wrap">
      <div class="section-head">
        <h2>What <span class="hl">stood out</span></h2>
        <p>An average month is 100, so 200 means twice as many searches as usual.</p>
      </div>
      <ul class="helps">
        <li><b>January is the month to be ready for</b><span>${count(0, 4)} of the ${all.length} are busy then, from gyms and dentists to loft conversions, mortgage advisers and wedding venues.</span></li>
        <li><b>December is the time to prepare</b><span>${count(11, 5)} of the ${all.length} are quiet. It’s a good month to write your January posts.</span></li>
        <li><b>Gardening wakes up in March</b><span>Searches for gardeners go from 25 in December to 150 in April and 210 in May. Landscapers peak a month earlier.</span></li>
        <li><b>Autumn is for chimneys, boilers and gutters</b><span>Chimney sweeps go from 40 in May to 225 in September. Boiler servicing and gutter cleaning both peak in October.</span></li>
      </ul>
    </div>
  </section>

  <section id="trades">
    <div class="wrap">
      <div class="section-head">
        <h2>Month by month, <span class="hl">trade by trade</span></h2>
        <p>Purple bars are the busy months. The line is an average month. “Start posting” is the month before a busy spell begins, which is our suggestion. The small words in quotes are the search we looked at.</p>
      </div>
      <div class="kinds">
      ${searches.map(({ name, rows }) => `<div id="${id(name)}">
        <h3>${esc(name)}</h3>
        <div class="table-wrap stacked searches" tabindex="0" role="region" aria-label="${esc(name)}: busy and quiet months">
        <table role="table">
          <caption>${esc(name)}: busy and quiet months</caption>
          <thead role="rowgroup"><tr role="row">${head.map((h) => `<th role="columnheader" scope="col">${h}</th>`).join('')}</tr></thead>
          <tbody role="rowgroup">
            ${rows.map(([trade, phrase, slug, values, busy, quiet]) => `<tr role="row"><th role="rowheader" scope="row">${slug ? `<a href="${hubPath}${slug}/">${esc(trade)}</a>` : esc(trade)}<small>“${esc(phrase)}”</small></th><td role="cell" data-label="Jan to Dec">${bars(esc(trade), values, busy)}</td><td role="cell" data-label="Busy">${spoken(busy, 'No clear peak')}</td><td role="cell" data-label="Quiet">${spoken(quiet, 'None')}</td><td role="cell" data-label="Start posting">${monthBefore(busy)}</td></tr>`).join('\n            ')}
          </tbody>
        </table>
        </div>
      </div>`).join('\n      ')}
      </div>
    </div>
  </section>

  <section id="use">
    <div class="wrap">
      <div class="section-head">
        <h2>How to <span class="hl">use it</span></h2>
        <p>Searches show when people start looking. Your own diary shows when they book.</p>
      </div>
      ${steps(esc, [
        ['Post before the busy month', 'By the time searches jump, some people have already chosen. Show recent work and say how to book a few weeks ahead.'],
        ['Say how far ahead you’re booked', 'In a busy spell, the most useful post is an honest one: your next free date, and what to do if they can’t wait.'],
        ['Use the quiet months', 'Take photos, ask happy customers if you can show their job, and write the next busy month’s posts while you have time.'],
      ])}
      <p class="guide-link">Mothering Sunday and Easter move each year. In 2027 they’re early, on 7 and 28 March, so start sooner.</p>
      <p class="guide-link">Put the dates that matter around it from our <a href="${CALENDAR_PATH}">UK social media calendar for 2027</a>, then see the <a href="${TIMES_PATH}">best time of day to post</a>.</p>
    </div>
  </section>

  <section id="how">
    <div class="wrap split">
      <h2>How we worked it out</h2>
      <div class="say">
        <p>We used Google Ads’ estimates of how often people in the UK searched for each term every month from January 2022 to December 2025. Most are the words people type when they want someone local, such as “${esc(all.find(([trade]) => trade === 'Plumbers')[1])}”.</p>
        <p>Searches have grown over those years. To stop that looking like a season, we compared each month with the twelve months around it, which takes in six months either side of those years, then averaged the four years and rounded to the nearest 5.</p>
        <p>We call a month busy when it’s at least 15% above average overall and was at least 10% above in three or more of the four years. Quiet works the same way in reverse. ${flat.length} of the ${all.length} have no busy month by that test, so we say they have no clear peak. A tall grey bar is a month that was high on average, but not in at least three of the four years. We also test the figures before rounding them.</p>
        <p>There are limits. Google <a href="https://support.google.com/google-ads/answer/3022575?hl=en-GB">rounds its figures and counts close variations</a> of a search together. The figures cover the whole UK, so a seaside town will look different. And a search isn’t a booking. We left out some big ones, such as restaurants, hotels and hairdressers, because their figures jump suddenly in a way that customers don’t. We left out others, such as physiotherapists, because the figures have gaps.</p>
        <p>You’re welcome to quote these findings. Please link to this page so people can see how we got them.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['When is the busiest month for tradespeople in the UK?', 'It depends on the trade. By Google searches, builders and roofers are busiest in January, electricians in January, October and November, plumbers and gutter cleaners in October, and gardeners in May.'],
    ['When do people search least for small businesses?', `December, for ${count(11, 5)} of the ${all.length} searches we checked. That doesn’t include restaurants, hotels or hairdressers. Some go the other way, such as butchers, jewellers, gift shops, bookshops and boiler repairs.`],
    ['How far ahead should I post?', 'We suggest starting about a month before your busy spell. Allow longer for things people plan well ahead, such as a wedding or a loft conversion.'],
  ])}`,
  };
}

function findPage(esc) {
  return {
    path: FIND_PATH,
    name: 'How to see your scheduled posts',
    title: 'How to see scheduled posts on Instagram and Facebook',
    description: 'Find, edit or cancel a scheduled post in the Instagram app, the Facebook app or Meta Business Suite, and what to check when one is missing.',
    heroContent: `${hero(esc, {
      h1Html: 'How to <span class="hl">see scheduled posts</span> on Instagram and Facebook',
      lede: 'Look in the place where you scheduled it. In the Instagram app, open your profile, tap the menu, then Scheduled content. In Meta Business Suite, open Content, then Scheduled. For the Facebook app, open your Page and tap Manage posts.',
      ctas: `<a class="btn btn-butter" href="#instagram">Show me the steps</a>
        <a class="btn btn-ghost" href="#missing">My post is missing</a>`,
      small: `Checked on ${HOWTOS_CHECKED}. Meta moves its menus often.`,
    })}`,
    panel: answers(esc, [
      ['Instagram app', 'Scheduled content', 'In your profile menu', 'instagram'],
      ['Facebook app', 'Manage posts', 'On your Page', 'facebook'],
      ['Meta Business Suite', 'Content, then Scheduled', 'For Facebook and Instagram'],
    ]),
    body: `<section id="where">
    <div class="wrap">
      <div class="section-head">
        <h2>Where to <span class="hl">look</span></h2>
        <p>Each tool keeps its own list. Don’t count on a post you scheduled in one showing up in another.</p>
      </div>
      ${table(esc, 'Where to find a scheduled post', ['Scheduled in', 'Look in', 'What you can do there'], [
        ['Instagram app', 'Profile, menu, Scheduled content', 'Edit, reschedule, share now or delete'],
        ['Meta Business Suite', 'Content, then Scheduled. Or Planner for a calendar', 'Edit, reschedule, move to drafts or delete'],
        ['Facebook app', 'Your Page, then Manage posts', 'View or delete. To change it, delete it and make it again'],
        ['Another scheduling tool', 'That tool’s own calendar', 'Change it there. Instagram and Facebook may not show it'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [
        ['Scheduled posts and reels (Instagram)', 'https://help.instagram.com/439971288310029'],
        ['Manage posts in Meta Business Suite (Meta’s own page)', 'https://www.facebook.com/business/help/942827662903020'],
        ['Scheduling with Meta One (Meta)', 'https://www.meta.com/en-gb/help/subscriptions/1978812524283985/'],
        ['Scheduled Facebook posts (bundle.social)', 'https://bundle.social/blog/find-edit-scheduled-facebook-posts'],
        ['Finding scheduled Facebook posts (PostSyncer)', 'https://postsyncer.com/blog/how-to-find-scheduled-posts-on-facebook'],
        ['Scheduled Instagram posts (SchedPilot)', 'https://schedpilot.com/how-to-see-scheduled-posts-on-instagram/'],
      ])}.</p>
    </div>
  </section>

  <section id="instagram">
    <div class="wrap">
      <div class="section-head">
        <h2>In the <span class="hl">Instagram app</span></h2>
        <p>This shows posts and reels you scheduled in the app itself.</p>
      </div>
      ${steps(esc, [
        ['Open your profile', 'Tap your picture at the bottom right. If you run more than one account, check you’re in the right one.'],
        ['Tap the menu', 'It’s the three lines at the top right. Under Your insights and tools, tap Scheduled content.'],
        ['Tap the options beside the post', 'Choose Edit post, Reschedule, Share now or Delete.'],
      ])}
      <p class="guide-link">There’s a second way in: tap the plus icon, choose Post or Reel, then Scheduled.</p>
    </div>
  </section>

  <section id="business-suite">
    <div class="wrap">
      <div class="section-head">
        <h2>In Meta <span class="hl">Business Suite</span></h2>
        <p>This is where to look for a Facebook Page, or for Instagram posts you scheduled on a computer.</p>
      </div>
      ${steps(esc, [
        ['Pick the right business', 'Go to business.facebook.com and check the name at the top left. Posts for another Page won’t show.'],
        ['Open Content, then Scheduled', 'It often opens on Published, so the list can look empty at first. Planner shows the same posts on a calendar.'],
        ['Use the three dots', 'Choose Manage post, then Edit, Reschedule, Move to drafts or Delete.'],
      ])}
      <p class="guide-link">On a phone, open the Meta Business Suite app, go to your posts and look for Scheduled or Calendar.</p>
    </div>
  </section>

  <section id="missing">
    <div class="wrap">
      <div class="section-head">
        <h2>If it isn’t <span class="hl">there</span></h2>
        <p>Before you write it again, check these. Otherwise the same post can go out twice.</p>
      </div>
      <ul class="helps">
        <li><b>It has already gone out</b><span>Look at your Page or profile. Published posts leave the scheduled list.</span></li>
        <li><b>It’s a draft</b><span>Drafts sit in their own list and never publish by themselves.</span></li>
        <li><b>You’re in the wrong tool</b><span>Ask whoever helps you which one they used. Check Instagram, Business Suite and any other calendar.</span></li>
        <li><b>You’re on the wrong account</b><span>Easy to do if you look after more than one Page or branch.</span></li>
        <li><b>Your Instagram is private</b><span>The app’s own scheduler needs a public account.</span></li>
        <li><b>It failed</b><span>Business Suite shows an error beside the post. Open it to try again.</span></li>
        <li><b>Your access has changed</b><span>You need permission to create content on the Page. The person with full control can check yours.</span></li>
      </ul>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>Keep one list</h2>
      <div class="say">
        <p>Using two tools for the same account is an easy way to lose a post. Choose one and make it the only place you schedule. Our guide to <a href="${SCHEDULE_PATH}">scheduling Facebook and Instagram posts</a> compares the free ones.</p>
        <p>Kanosena puts the posts for every account you connect on one calendar. You can <a href="/#try">try the calendar demo</a> without signing up.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['Can other people see my scheduled posts?', 'Your followers can’t. Anyone with access to create content on your Page can usually see them in Meta Business Suite.'],
    ['Can I edit a scheduled post on Instagram?', 'Yes, before it goes out. Open Scheduled content, tap the options beside the post and choose Edit post. To change the time, choose Reschedule. To change the photo or video, delete it and schedule a new one. Save your caption first, because you can’t undo a delete.'],
    ['How do I stop a scheduled post quickly?', 'Open the list where you scheduled it and delete it, or move it to drafts in Business Suite if you may want it later. Then check nothing is waiting in another tool.'],
  ])}`,
  };
}

// The templates are drawn by ours/site/render-size-templates.mjs.
export const templates = [
  { file: 'story-and-reel-1080x1920.png', width: 1080, height: 1920, name: 'Story and reel', text: 'Keep words and faces out of the top 250 pixels and the bottom 340. Instagram puts your name and buttons there.' },
  { file: 'portrait-post-1080x1350.png', width: 1080, height: 1350, name: 'Portrait post', text: 'The post shows in full in the feed. On your profile grid, a strip of 34 pixels goes from each side.' },
  { file: 'profile-picture-320x320.png', width: 320, height: 320, name: 'Profile picture', text: 'It’s cropped to a circle. Keep your logo well inside it, and leave out small words.' },
];

// Meta's ads guide asks for the top 14%, bottom 35% and 6% at each side, rounded up here to whole pixels.
export const advert = { file: 'story-and-reel-advert-1080x1920.png', width: 1080, height: 1920, top: 269, bottom: 672, side: 65 };

function sizesPage(esc) {
  return {
    path: SIZES_PATH,
    name: 'Instagram and Facebook picture sizes',
    title: 'Instagram and Facebook image sizes, with free templates',
    description: 'The post, story, reel, profile and cover sizes to use on Instagram and Facebook, with free templates that show what gets covered or cropped.',
    heroContent: `${hero(esc, {
      h1Html: 'Instagram and Facebook <span class="hl">picture sizes</span>',
      lede: 'One size does most of the work: 1080 × 1350 pixels, for posts on both. Use 1080 × 1920 for stories and reels. A Facebook cover photo is 851 × 315.',
      ctas: `<a class="btn btn-butter" href="#templates">Get the free templates</a>
        <a class="btn btn-ghost" href="#sizes">See every size</a>`,
      small: `Checked on ${HOWTOS_CHECKED}. All sizes are in pixels, width first.`,
    })}`,
    panel: answers(esc, [
      ['Post', '1080 × 1350', 'Instagram and Facebook'],
      ['Story or reel', '1080 × 1920', 'Keep the top and bottom clear'],
      ['Facebook cover', '851 × 315', 'Check it on a phone too'],
    ]),
    body: `<section id="sizes">
    <div class="wrap">
      <div class="section-head">
        <h2>The sizes <span class="hl">to use</span></h2>
        <p>Your phone’s photos are bigger than this, which is fine. What matters is the shape.</p>
      </div>
      ${table(esc, 'Instagram and Facebook picture sizes', ['Picture', 'Instagram', 'Facebook'], [
        ['Portrait post', '1080 × 1350', '1080 × 1350'],
        ['Tall post', '1080 × 1440', 'Use 1080 × 1350'],
        ['Square post', '1080 × 1080', '1080 × 1080'],
        ['Wide post', '1080 × 566', '1200 × 630 for a link picture'],
        ['Story or reel', '1080 × 1920', '1080 × 1920'],
        ['Profile picture', '320 × 320', '320 × 320'],
        ['Cover photo', 'None', '851 × 315'],
      ], ' fit')}
      <p class="fine">Sources: ${sourceList(esc, [
        ['Photo sizes (Instagram)', 'https://help.instagram.com/1631821640426723'],
        ['Page picture and cover sizes (Meta’s own page)', 'https://www.facebook.com/help/125379114252045'],
        ['Instagram sizes (Buffer)', 'https://buffer.com/resources/instagram-image-size/'],
        ['Social media sizes (Buffer)', 'https://buffer.com/resources/social-media-image-sizes/'],
        ['Facebook cover photos (Buffer)', 'https://buffer.com/library/facebook-cover-photo/'],
        ['Social media sizes (Sprout Social)', 'https://sproutsocial.com/insights/social-media-image-sizes-guide/'],
        ['Social media sizes (Hootsuite)', 'https://blog.hootsuite.com/social-media-image-sizes-guide/'],
      ])}.</p>
    </div>
  </section>

  <section id="templates">
    <div class="wrap">
      <div class="section-head">
        <h2>Free <span class="hl">templates</span></h2>
        <p>See-through pictures to lay over your design. The shaded parts get covered or cropped. Delete the template before you save.</p>
      </div>
      <ul class="sizes">
        ${templates.map(({ file, width, height, name, text }) => `<li><img src="${SIZES_PATH}${file}" width="${width}" height="${height}" alt="Template for a ${name.toLowerCase()}, ${width} by ${height} pixels, with the parts to avoid shaded" loading="lazy"><h3>${esc(name)}</h3><p>${width} × ${height}. ${esc(text)}</p><p><a href="${SIZES_PATH}${file}" download>Download the ${esc(name.toLowerCase())} template</a></p></li>`).join('\n        ')}
      </ul>
      <p class="fine">The guides we read don’t agree on how much of a story or reel gets covered. We left 250 pixels clear at the top and 340 at the bottom. Paid adverts need more room, so there’s a separate template in our guide to <a href="${SAFE_PATH}">Instagram safe zones</a>. You can check your own picture there too. All free to use, with no email address needed.</p>
    </div>
  </section>

  <section id="cropping">
    <div class="wrap">
      <div class="section-head">
        <h2>What goes <span class="hl">wrong</span></h2>
        <p>Most bad crops come from four things.</p>
      </div>
      <ul class="helps">
        <li><b>Words at the edge of a post</b><span>Your profile grid shows a narrower shape than the feed. Keep prices and dates away from the sides.</span></li>
        <li><b>A cover photo that only works on a computer</b><span>The shape can differ between a phone and a computer. Facebook lines the picture up from the left, so the right side can be cut off, and your profile picture can cover part of the left. Keep the important part near the middle, away from both ends, and check both.</span></li>
        <li><b>A small picture made bigger</b><span>Instagram stretches anything under 320 wide, and it looks soft. Ask your web designer for the original logo file.</span></li>
        <li><b>A logo saved as a photo</b><span>Facebook suggests PNG for pictures with a logo or words. Use JPG for photos.</span></li>
      </ul>
    </div>
  </section>

  <section id="others">
    <div class="wrap">
      <div class="section-head">
        <h2>Other <span class="hl">platforms</span></h2>
        <p>If you use them too, these are the sizes worth knowing.</p>
      </div>
      ${table(esc, 'Picture sizes on other platforms', ['Platform', 'Profile picture', 'Cover or banner', 'Post or photo'], [
        ['Google Business Profile', 'No separate size. 720 × 720 works', 'No set size', 'Photo: 720 × 720, between 10 KB and 5 MB'],
        ['LinkedIn company page', '400 × 400', '1512 × 256', '1200 × 627 for a link picture'],
        ['Bluesky', '400 × 400 or larger', '1500 × 500 or larger', 'Up to 4 pictures'],
        ['TikTok', '200 × 200 or larger', 'None', '1080 × 1920'],
        ['X', '400 × 400', '1500 × 500', '1600 × 900'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [
        ['Business Profile photos (Google)', 'https://support.google.com/business/answer/6103862?hl=en-GB'],
        ['Social media sizes (Buffer)', 'https://buffer.com/resources/social-media-image-sizes/'],
        ['LinkedIn banner (Sprout Social, 03/12/2026)', 'https://sproutsocial.com/insights/social-media-image-sizes-guide/'],
      ])}.</p>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>Then get it posted</h2>
      <div class="say">
        <p>See how to <a href="${SCHEDULE_PATH}">schedule Facebook and Instagram posts</a> for free, and the <a href="${TIMES_PATH}">best time to post in the UK</a>. New to Facebook for business? Start with <a href="${PAGE_PATH}">setting up a Page</a>.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['What size should an Instagram post be?', 'Use 1080 × 1350 pixels for most posts. It fills more of the screen than a square and works on Facebook too. Instagram accepts shapes from 1.91:1, which is wide, to 3:4, which is tall.'],
    ['What size is an Instagram story?', '1080 × 1920 pixels, the shape of a phone screen. Keep words away from the top 250 and the bottom 340, where Instagram puts your name and the reply box.'],
    ['What size is a Facebook cover photo?', '851 × 315 pixels loads fastest, saved as a JPG under 100 KB. The smallest Facebook accepts is 400 × 150.'],
  ])}`,
  };
}

function safePage(esc) {
  const story = templates[0];
  const layers = [
    ['ordinary', 'An ordinary story or reel', story.file],
    ['advert', 'A paid advert', advert.file],
  ];
  return {
    path: SAFE_PATH,
    name: 'Instagram safe zones for stories and reels',
    title: 'Instagram safe zones for stories and reels, with templates',
    description: 'How much of an Instagram story or reel gets covered, in pixels, with free templates and a checker that lays them over your own picture.',
    heroContent: `${hero(esc, {
      h1Html: 'Instagram <span class="hl">safe zones</span> for stories and reels',
      lede: 'On a 1080 × 1920 picture, keep words, faces and logos out of the top 250 pixels and the bottom 340. For a paid advert, leave 269 at the top, 672 at the bottom and 65 at each side.',
      ctas: `<a class="btn btn-butter" href="#check">Check your picture</a>
        <a class="btn btn-ghost" href="#templates">Get the templates</a>`,
      small: `Checked on ${HOWTOS_CHECKED}. Free, with no email address needed.`,
    })}`,
    panel: `<ul class="zones">
        <li><img src="${SIZES_PATH}${story.file}" width="1080" height="1920" alt=""><p><b>Ordinary</b>Top 250, bottom 340</p></li>
        <li><img src="${SIZES_PATH}${advert.file}" width="1080" height="1920" alt=""><p><b>Advert</b>Top 269, bottom 672, sides 65</p></li>
      </ul>`,
    body: `<section id="zones">
    <div class="wrap">
      <div class="section-head">
        <h2>The numbers <span class="hl">to use</span></h2>
        <p>Instagram lays your name, the caption and the buttons over your picture. The safe zone is what’s left.</p>
      </div>
      ${table(esc, 'Instagram safe zones on a 1080 by 1920 picture', ['What you’re making', 'Top', 'Bottom', 'Each side', 'What covers it'], [
        ['Story or reel', '250 pixels', '340 pixels', 'None set. Keep words off the edge', 'Your name at the top. The reply box, caption and buttons at the bottom'],
        ['Paid story or reel', '14%, or 269 pixels', '35%, or 672 pixels', '6%, or 65 pixels', 'Your name and the word Ad at the top. The advert’s text and its button at the bottom'],
        ['Reel on your profile grid', '240 pixels cropped', '240 pixels cropped', 'None', 'The grid shows the middle of the cover, 1080 × 1440'],
      ], ' stacked')}
      <p class="fine">Sources: ${sourceList(esc, [
        ['Story adverts (Meta’s ads guide)', 'https://www.facebook.com/business/ads-guide/update/image/instagram-story'],
        ['Safe zones in pixels (AdSap, November 2026)', 'https://adsap.ai/blog/instagram-reels-stories-safe-zones'],
        ['Meta’s pages compared (Primores, November 2026)', 'https://primores.org/blog/meta-ads-safe-zones/'],
        ['Instagram sizes (Buffer)', 'https://buffer.com/resources/instagram-image-size/'],
        ['Social media sizes (Buffer, May 2026)', 'https://buffer.com/resources/social-media-image-sizes/'],
      ])}. Meta only gives figures for adverts. For ordinary stories and reels the guides disagree. They leave from 250 to 310 pixels at the top, and from 250 to 672 at the bottom. We use 250 and 340. For more room, leave 310 at the top.</p>
    </div>
  </section>

  <section id="check" class="band butter ph-no-capture">
    <div class="wrap split">
      <div><h2>Check your own picture</h2>
        <p>See what would be covered on a story or a reel cover. Your picture stays on your device: nothing is uploaded or saved.</p>
        <noscript><p>The checker needs JavaScript. The templates below work without it.</p></noscript></div>
      <div class="checker">
        <div class="controls" hidden>
          <p><label for="picture">Your picture</label><input id="picture" type="file" accept="image/*"></p>
          <fieldset><legend>Show the safe zone for</legend>
            ${layers.map(([id, label], i) => `<label><input type="radio" name="zone" value="${id}"${i ? '' : ' checked'}> ${esc(label)}</label>`).join('\n            ')}
          </fieldset>
          <p id="shape" role="status"></p>
        </div>
        <div class="stage"><img id="yours" alt="" hidden>${layers.map(([id, label, file], i) => `<img data-zone="${id}" src="${SIZES_PATH}${file}" width="1080" height="1920" alt="Safe zone template for ${esc(label.toLowerCase())}"${i ? ' hidden' : ''}>`).join('')}</div>
      </div>
    </div>
  </section>

  <section id="templates">
    <div class="wrap">
      <div class="section-head">
        <h2>Free <span class="hl">templates</span></h2>
        <p>See-through pictures, 1080 × 1920. They work in any design tool that lets you put one picture on top of another.</p>
      </div>
      ${steps(esc, [
        ['Start with the right size', 'Make your design 1080 × 1920 pixels, then add the template and stretch it to fill the page.'],
        ['Keep the template on top', 'Move words, faces, prices and logos into the clear part. A plain background can go right to the edges.'],
        ['Delete it before you save', 'It’s only a guide. Then look at the finished story on your phone before you share it.'],
      ])}
      <p class="ctas">${layers.map(([id, , file], i) => `<a class="btn-line" href="${SIZES_PATH}${file}" download>${i ? 'Advert template' : 'Story and reel template'}</a>`).join(' ')}</p>
      <p class="guide-link">Making a post for the feed? Get the template for that and every other size in our <a href="${SIZES_PATH}">guide to picture sizes</a>.</p>
    </div>
  </section>

  <section id="mistakes">
    <div class="wrap">
      <div class="section-head">
        <h2>What gets <span class="hl">lost most often</span></h2>
        <p>Usually the one thing you wanted people to read.</p>
      </div>
      <ul class="helps">
        <li><b>The date or price at the bottom</b><span>It sits under the caption or the reply box. Put it in the middle third.</span></li>
        <li><b>Your logo in the top corner</b><span>Instagram already shows your name and picture there, so you can leave it out.</span></li>
        <li><b>Words down the right side of a reel</b><span>The like, comment and share buttons run up that side near the bottom.</span></li>
        <li><b>A title that’s cut off on your profile</b><span>The grid crops the cover. Keep the title inside the middle 1080 × 1440.</span></li>
      </ul>
    </div>
  </section>

  ${faq(esc, [
    ['What is the safe zone for an Instagram story?', 'On a 1080 × 1920 picture, we suggest keeping words and faces out of the top 250 pixels and the bottom 340. That leaves 1330 in the middle. Instagram doesn’t publish a figure for ordinary stories.'],
    ['Is the safe zone different for reels?', 'We use the same one for both. If your reel has a long caption, use the advert template instead, because it leaves more room at the bottom. Keep words away from the right side near the bottom too, where the buttons sit.'],
    ['What is the safe zone for an Instagram advert?', 'Meta’s ads guide says to leave about 14% at the top, 35% at the bottom and 6% at each side. On 1080 × 1920 that’s 269, 672 and 65 pixels. If a reel advert carries a disclaimer, Meta says to leave 40% at the bottom, which is 768 pixels. Meta recommends 1440 × 2560 for adverts. It’s the same shape, so stretch the template to fit.'],
    ['Do these work for Facebook stories and reels?', 'They’re a reasonable guide. For an ordinary Facebook story or reel, use the story and reel template. For a paid advert, use the advert one, and check the preview in Ads Manager.'],
  ])}`,
  };
}

function pagePage(esc, { hubPath }) {
  return {
    path: PAGE_PATH,
    name: 'How to set up a Facebook Page',
    title: 'How to set up a Facebook Page for a UK business',
    description: 'Create a Facebook Page for your business step by step, with the UK company details to add, who to give access and what to post first.',
    heroContent: `${hero(esc, {
      h1Html: 'How to set up a <span class="hl">Facebook Page</span> for your business',
      lede: 'Sign in to your own Facebook account, open Pages, choose Create Page, then Public Page. Add your name, category, contact details and pictures. It’s free, and you can fill in the rest later.',
      ctas: `<a class="btn btn-butter" href="#steps">Show me the steps</a>
        <a class="btn btn-ghost" href="#details">UK details to add</a>`,
      small: `Steps checked against recent guides on ${HOWTOS_CHECKED}. Meta moves its menus often.`,
    })}`,
    panel: answers(esc, [
      ['Cost', 'Free', 'You can ignore the adverts', 'facebook'],
      ['You’ll need', 'Your own profile', 'Customers follow the Page, not you'],
      ['To hand', 'Logo, photo, hours', 'You can add the rest later'],
    ]),
    body: `<section id="which">
    <div class="wrap">
      <div class="section-head">
        <h2>Use a Page, <span class="hl">not a profile</span></h2>
        <p>Facebook’s rules don’t let you run a business from a personal profile. You need one to sign in, but customers follow the Page.</p>
      </div>
      ${table(esc, 'Facebook Page, profile and group compared', ['Kind', 'Who it’s for', 'Good to know'], [
        ['Page', 'A business, charity or organisation', 'Several people can run it, and scheduling tools can post to it'],
        ['Personal profile', 'You', 'You need one to create a Page'],
        ['Group', 'People talking to each other', 'Useful alongside a Page for regulars or members'],
      ], ' stacked')}
      <p class="guide-link">Somebody may have made one already. Search Facebook for your business name and postcode first, and ask anyone who used to help you.</p>
    </div>
  </section>

  <section id="steps">
    <div class="wrap">
      <div class="section-head">
        <h2>Create <span class="hl">the Page</span></h2>
        <p>Have your logo, one good photo and your opening hours to hand.</p>
      </div>
      ${steps(esc, [
        ['Start a new Page', 'On a computer, sign in, open Pages from the menu and choose Create Page, then Public Page.'],
        ['Name and category', 'Use the name on your sign. Leave out slogans, and don’t write it all in capitals. Facebook can also refuse a place name on its own. Pick the category closest to what you do.'],
        ['Contact details and hours', 'Add your phone number, email, website, address and hours. If you work from home, you can leave the street address out.'],
        ['Pictures', 'Your logo goes in the profile picture and a photo of your work in the cover. Check how both look on a phone.'],
        ['A button', 'Choose what you want people to do, such as call, message or book. Test it from your phone.'],
        ['WhatsApp and invitations', 'You can skip both. Invite friends once there are a few posts to look at.'],
      ])}
      <p class="guide-link">For the pictures, see the <a href="${SIZES_PATH}">right sizes and free templates</a>.</p>
      <p class="fine">Sources: ${sourceList(esc, [
        ['Create a Page (Meta’s own page)', 'https://www.facebook.com/help/104002523024878'],
        ['Create a Facebook business page (Hootsuite)', 'https://blog.hootsuite.com/steps-to-create-a-facebook-business-page/'],
        ['Set up a business page (nibusinessinfo.co.uk)', 'https://nibusinessinfo.co.uk/content/set-and-run-facebook-business-page'],
        ['Page name rules (Relevant Audience)', 'https://www.relevantaudience.com/facebook-ads/how-to-change-facebook-page-name/'],
      ])}.</p>
    </div>
  </section>

  <section id="details">
    <div class="wrap">
      <div class="section-head">
        <h2>UK details <span class="hl">to add</span></h2>
        <p>People check who they’re dealing with before they pay a deposit. The About section is the place to tell them.</p>
      </div>
      <ul class="helps">
        <li><b>Limited company</b><span>Your company name has to be on your publicity. On your website you also need the full name with Limited or Ltd, the company number, the registered office and where it’s registered. The rule doesn’t mention Facebook by name, so we suggest putting the same line in About.</span></li>
        <li><b>Sole trader</b><span>Your own name has to be on official paperwork such as invoices, beside your business name if you have one. You can’t use Limited or Ltd in it. Adding your name to About helps people trust you.</span></li>
        <li><b>Regulated work</b><span>If your trade has a register, such as Gas Safe, give your number so people can check it.</span></li>
        <li><b>The area you cover</b><span>Name the towns you’ll travel to. It saves you and them a wasted message.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, [
        ['Company details to show (GOV.UK)', 'https://www.gov.uk/running-a-limited-company/signs-stationery-and-promotional-material'],
        ['Sole trader names (GOV.UK)', 'https://www.gov.uk/become-sole-trader/choose-your-business-name'],
      ])}. General information, not legal advice.</p>
    </div>
  </section>

  <section id="access">
    <div class="wrap">
      <div class="section-head">
        <h2>Give someone <span class="hl">access</span></h2>
        <p>Never share your password. Each person signs in as themselves, and you can take their access away.</p>
      </div>
      ${steps(esc, [
        ['Open Page access', 'Switch to your Page, then open Settings, Page setup and Page access.'],
        ['Choose how much', 'Facebook access lets someone run the Page. Task access limits them to jobs you pick, such as posts or messages.'],
        ['Be careful with full control', 'Someone with full control can remove you or delete the Page. Give it to one other person you trust, so you’re never locked out.'],
      ])}
      <p class="guide-link">There’s more on <a href="${BASICS_PATH}facebook-page-access/">who can do what, removing someone and handing a Page over</a>. Using Instagram as well? <a href="${BASICS_PATH}link-instagram-to-a-facebook-page/">Link it to your Page</a>.</p>
      <p class="fine">Sources: ${sourceList(esc, [
        ['Page access (Leadsie)', 'https://www.leadsie.com/blog/give-facebook-page-access'],
        ['Create a Facebook business page (Hootsuite)', 'https://blog.hootsuite.com/steps-to-create-a-facebook-business-page/'],
      ])}.</p>
    </div>
  </section>

  <section id="first-posts">
    <div class="wrap">
      <div class="section-head">
        <h2>Your first <span class="hl">three posts</span></h2>
        <p>Put these up before you invite anyone, so the Page doesn’t look empty.</p>
      </div>
      ${steps(esc, [
        ['Who you are', 'A photo of you or the team, what you do and where. Two or three sentences is plenty.'],
        ['A recent job or product', 'One clear photo, what it was and how someone can ask for the same. Get the customer’s permission first.'],
        ['How to reach you', 'Your hours, the best way to get in touch and how soon you normally reply. Pin this one to the top.'],
      ])}
      <p class="guide-link">For more, pick your trade in our <a href="${hubPath}">guides by trade</a>, or see <a href="${SEARCHES_PATH}">when customers search for it</a>. To send people to the Page, <a href="${BASICS_PATH}facebook-and-instagram-qr-codes/">print a QR code for it</a>.</p>
    </div>
  </section>

  ${faq(esc, [
    ['Is a Facebook business Page free?', 'Yes. Creating a Page and posting on it costs nothing. Facebook will offer you paid adverts, and you can ignore them.'],
    ['How do I change my Facebook Page name?', 'Switch to the Page, open Settings, then Page setup and Name, and ask for the change. You need Facebook access to the Page. Facebook reviews it and doesn’t say how long that takes. You may not be able to change it again soon after, so check the spelling.'],
    ['Can I add a Page to Kanosena?', 'Yes. You connect the Page from the calendar with the Facebook account that manages it, and you can disconnect it at any time.'],
  ])}`,
  };
}

export const howtosPages = (esc, paths) => [searchesPage(esc, paths), findPage(esc), sizesPage(esc), safePage(esc), pagePage(esc, paths)];
