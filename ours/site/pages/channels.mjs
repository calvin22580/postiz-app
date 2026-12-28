// OURS (2026-12-23): first posts for the current public channels. All examples are fictional.
import { SCHEDULE_PATH } from './basics.mjs';

export const CHANNELS_PATH = '/channels/';
export const channelPath = platform => CHANNELS_PATH + platform.icon + '/';

export const examples = {
  facebook: {
    name: 'Facebook',
    title: 'Schedule your first Facebook Page post',
    metaTools: true,
    description: 'Write a local update for your Facebook Page. See a cycle shop example, check Page access and choose when to share it in Kanosena.',
    heading: 'Schedule a post for a <span class="hl">Facebook Page</span>',
    intro: 'Use a Facebook account that can publish on your business Page. You can’t post to a personal profile or group here.',
    business: 'Towpath Cycles',
    photo: 'tools',
    alt: 'Spanners laid out on a workbench',
    post: 'Collecting a repaired bike on Saturday? We’re fitting a new shopfront. Bring your repair slip round to the blue door on the towpath.',
    guide: 'Help customers find the right door',
    steps: [
      ['Pick the shop’s Page', 'Connect Facebook in Kanosena and choose your Page, or each branch’s Page if you have more than one. If one’s missing, check which account you used and whether you can create Page content.'],
      ['Lead with the change', 'Choose Create Post and select your Page. Say who’s affected and when. Give a landmark someone can spot from the street. A regular Page post can be text only.'],
      ['Time the notice', 'Check the collection day and entrance with the shop. Pick a local time before customers set off. Check the Page, then choose Schedule.'],
    ],
    tip: ['Two branches, two Pages?', 'Write the post once and tick both. Then press one Page’s picture above the post, choose Edit content and change the words for that branch, such as its phone number.'],
  },
  instagram: {
    name: 'Instagram',
    title: 'Schedule your first Instagram feed post',
    metaTools: true,
    description: 'Pair a potter’s picture with a caption. Check the Facebook Page link for your Instagram professional account and plan a feed post in Kanosena.',
    heading: 'Schedule a post on <span class="hl">Instagram</span>',
    intro: 'You’ll need an Instagram business or creator account linked to a Facebook Page you manage. Bring a picture for your feed post.',
    business: 'Kiln Lane Pottery',
    photo: 'mugs',
    alt: 'Stoneware mugs on a shelf',
    post: 'All thrown on the same wheel and glazed on the same day. Which one would you reach for first?',
    guide: 'Start with the picture',
    steps: [
      ['Check the link', 'Connect Instagram through Facebook in Kanosena. Choose the professional account. If it’s missing, check the Page link and your access to that Page.'],
      ['Choose a feed post', 'Choose Create Post, select Instagram and attach your own picture. A caption alone won’t work. Here the question gives people a reason to look closer.'],
      ['Read the pair together', 'Do the mugs in the picture match the words? Check the crop, caption, Instagram account and local time before you choose Schedule.'],
    ],
  },
  bluesky: {
    name: 'Bluesky',
    title: 'Schedule your first Bluesky post',
    description: 'Turn a bookshop’s shelf find into a Bluesky post. Connect with an app password, keep to 300 characters and choose a time in Kanosena.',
    heading: 'Schedule a post for <span class="hl">Bluesky</span>',
    intro: 'You’ll need your Bluesky handle and an app password you make for Kanosena. Never use your main Bluesky password here.',
    business: 'Saltmarsh Books',
    photo: 'chambers',
    alt: 'Tall shelves of books beside a window',
    post: 'A reader asked for a book with weather in it. We pulled three off the shelf: one storm, one fog and one very long summer. What would you add to the pile?',
    guide: 'Start a conversation',
    steps: [
      ['Make an app password', 'In Bluesky, go to Settings, Privacy and security, App passwords, and add one. Connect Bluesky in Kanosena with your handle and that password. You can delete it in Bluesky at any time.'],
      ['Keep it short', 'Choose Create Post and select your Bluesky account. A post can hold up to 300 characters. If you add a picture, describe it for people who can’t see it.'],
      ['Be there for the replies', 'A question works best when someone can answer. Pick a local time when you can look in on Bluesky. Check the account, then choose Schedule.'],
    ],
  },
  x: {
    name: 'X',
    title: 'Schedule your first X post',
    description: 'Write a short X post for your business. See a café’s example, keep to 280 characters, leave links out and choose a time in Kanosena.',
    heading: 'Schedule a post for <span class="hl">X</span>',
    intro: 'Use the X account your business posts from. Kanosena includes up to 100 X posts a month, without links for now.',
    business: 'Station Yard Café',
    photo: 'coffee',
    alt: 'Two people with coffees at a table',
    post: 'It’s raining sideways and both window tables are free. Come and sit it out with us. The kettle’s on until five.',
    guide: 'Say one thing, and keep it short',
    steps: [
      ['Check which account you’re using', 'Connect X in Kanosena and sign in on X. If you have more than one X account, make sure it’s the business one before you allow the connection.'],
      ['Keep it short', 'Choose Create Post and select your X account. A post can hold up to 280 characters on an ordinary X account. Leave links out: X charges extra for them, so they aren’t available yet. Each reply you add counts as one of your 100 posts.'],
      ['Post while it’s useful', 'An offer of a dry table is only good while it’s raining. Pick a local time when people can still act on your post. Check the account, then choose Schedule.'],
    ],
  },
  telegram: {
    name: 'Telegram',
    title: 'Schedule your first Telegram channel post',
    description: 'Plan a Telegram post for the people who follow your channel or group. See a veg grower’s example, add our bot safely and choose a time in Kanosena.',
    heading: 'Schedule a post for <span class="hl">Telegram</span>',
    intro: 'You need to be an admin of the Telegram channel or group. Kanosena posts through its own bot, @KanosenaBot, so your posts in a group appear under the bot’s name.',
    business: 'Reed Lane Veg',
    photo: 'butchers-and-farm-shops-1',
    alt: 'Wooden crates of carrots, beetroot, radishes and leafy greens',
    post: 'This week’s boxes: rainbow chard, beetroot, two kinds of carrot and a bunch of radishes. Collect yours from the barn on Friday between three and six. If you still have last week’s box, bring it back with you.',
    guide: 'Give regulars the news first',
    steps: [
      ['Add the bot', 'Connect Telegram in Kanosena and choose Channel or Group. Add @KanosenaBot as an admin. In a channel, let it post messages. Check the name letter by letter, as another bot could be a copy. Then copy the whole line Kanosena shows you, starting with /connect, and post it there.'],
      ['Put the news first', 'Choose Create Post and select your channel or group. A post can hold up to 4,096 characters, or 1,024 with a picture or video. Keep a video under 20 MB. People may only see the first line in a notification, so start with what’s new.'],
      ['Pick a time to buzz', 'A Telegram post can make every follower’s phone buzz. Pick a local time when they’d want to hear from you. Check the channel or group, then choose Schedule.'],
    ],
  },
  discord: {
    name: 'Discord',
    title: 'Schedule your first Discord server post',
    description: 'Plan a games night message for a Discord text channel. Check server access, bot permissions and the exact destination in Kanosena.',
    heading: 'Schedule a post for <span class="hl">Discord</span>',
    intro: 'You need permission to manage the server. The Kanosena bot needs to see the text channel and send messages there.',
    business: 'Dice Cup Café',
    photo: 'evening',
    alt: 'Café windows lit up in the evening',
    subject: '#games-night',
    post: 'Coming on your own this Thursday? Look for the yellow dice by the window. We’ll teach the game from scratch. Reply here if you’d like a seat.',
    guide: 'Invite the right players',
    steps: [
      ['Add the bot', 'Connect Discord in Kanosena. Choose the café’s server on Discord and review the permissions before you authorise the bot.'],
      ['Pick a text channel', 'Choose Create Post, then select the server and text channel. Seeing #games-night in a list doesn’t prove the bot can send there. Check its channel permissions.'],
      ['Check who can reply', 'Make sure newcomers can read and reply there. Check any mentions and pick a local time when someone can answer questions. Then choose Schedule.'],
    ],
  },
  tumblr: {
    name: 'Tumblr',
    title: 'Schedule your first Tumblr blog post',
    description: 'Turn a printmaker’s studio note into a Tumblr post. Pick the right blog, try a title and tags, and schedule your post in Kanosena.',
    heading: 'Schedule a <span class="hl">Tumblr</span> post',
    intro: 'Use a Tumblr account that can publish on your chosen blog. You can start with text alone. The title is optional.',
    business: 'Orchard Press',
    subject: 'A lighter wing',
    post: 'In the first proof the blackbird looked like a pebble. I cut a few white lines into the wing and pulled another print. Now it looks ready to fly.',
    tags: 'linocut, printmaking',
    guide: 'Tell the story behind a print',
    steps: [
      ['Find the studio blog', 'Connect Tumblr in Kanosena and choose the blog you write for. If you also keep a personal blog, check the address as well as the title.'],
      ['Give the post a shape', 'Choose Create Post and select your blog. Try a short Title like “A lighter wing”. Put the story in the body. Leave Title empty if your opening line already does the job.'],
      ['Make it easy to find', 'In Tags, separate topics with commas, as in “linocut, printmaking”. Check the destination blog and local time before you choose Schedule.'],
    ],
  },
  wordpress: {
    name: 'WordPress',
    title: 'Schedule your first WordPress article',
    description: 'Plan a helpful article for your own WordPress site. See a blind maker’s example, connect safely and choose a publishing time in Kanosena.',
    heading: 'Schedule an article for <span class="hl">WordPress</span>',
    intro: 'You’ll need your own WordPress site with an https:// address, and a WordPress username that can publish posts.',
    business: 'Latch & Sill Blinds',
    photo: 'room',
    alt: 'A living room with two tall windows',
    // Placed among the words, so the drawing doesn't show it attached.
    attached: false,
    subject: 'Measure this before you order a blind',
    post: 'For a blind that sits inside the window recess, measure the width at the top, the middle and the bottom. Write down the smallest. Older walls are rarely straight.',
    guide: 'Answer a question customers ask',
    steps: [
      ['Make an application password', 'In WordPress, go to Users, Profile, Application Passwords, and add one. Connect WordPress in Kanosena with your site’s address, your username and that password, not the one you sign in with.'],
      ['Write the article', 'Choose Create Post and select your site. Open the site’s own tab to add a Title and a type, usually Posts. Choose Edit content there to place pictures among the words. Attached pictures aren’t published.'],
      ['Check what goes live', 'The Status setting starts on Publish. Choose Draft if you’d like to finish the article in WordPress. Check the site and local time before you choose Schedule.'],
    ],
  },
  listmonk: {
    name: 'Listmonk',
    title: 'Schedule your first Listmonk email',
    description: 'Plan an email campaign for your own Listmonk server. See a potter’s example, set up a limited API user and choose a sending time in Kanosena.',
    heading: 'Schedule an email with <span class="hl">Listmonk</span>',
    intro: 'This one is for businesses that already run their own Listmonk newsletter server. You’ll need its https:// address and an API user.',
    business: 'Fen Street Pottery',
    subject: 'The green mugs are ready',
    post: 'Our winter glaze came out greener than we planned, and we like it. The new mugs go on the shelf on Saturday morning. Come early if you’d like first pick.',
    guide: 'Send news people asked for',
    steps: [
      ['Add an API user', 'In Listmonk, go to Admin, Users, and add a user of type API. Its role needs to read lists and templates, and to read, manage and send campaigns. Connect Listmonk in Kanosena with that username and token.'],
      ['Write the email', 'Choose Create Post and select your server. Open its own tab to add a Subject and a short Preview, and to pick a list and a template. Choose Edit content there to place pictures among the words. Attached pictures aren’t sent.'],
      ['Try it on yourself first', 'You can’t take an email back. Send one to a list with only you on it, and see that it has an unsubscribe link. Then check that everyone on your real list agreed to hear from you, check the local time and choose Schedule.'],
    ],
  },
};

const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function channelPage(platform, esc, accountsPath, more, available) {
  const { icon } = platform;
  const example = examples[icon];
  if (!example) throw new Error('Missing first post guide for ' + icon);
  const { name, title, description, heading, intro, business, photo, alt, subject, post, tags, guide, steps, tip, metaTools, attached = true } = example;
  const others = available.filter(other => other !== platform);
  const mark = (of, size) => `<img src="/platforms/large/${of}.png" width="${size}" height="${size}" loading="lazy" alt="">`;
  // One drawing of the app for each step, with this page's example in it.
  const drawings = [
    `<div class="connect">${[platform, ...others.slice(0, 2)].map((p, i) => `<p>${mark(p.icon, 32)}<span>${esc(examples[p.icon].name)}</span><b${i ? '' : ' class="on"'}>${i ? 'Connect' : 'Connected'}</b></p>`).join('')}</div>`,
    `<div class="compose"><p>${mark(icon, 24)}<b>${esc(business)}</b></p>${photo && attached ? `<img src="/photos/${photo}.webp" width="840" height="600" loading="lazy" alt="">` : ''}<p>${esc(post)}</p></div>`,
    `<div class="pick"><p><b>February 2027</b></p><div>${DAY.map((day, i) => `<span${i === 2 ? ' class="on"' : ''}><small>${day}</small>${i + 1}</span>`).join('')}</div><p><span class="time">12:00</span><b class="go">Schedule</b></p></div>`,
  ];
  return {
    path: channelPath(platform),
    name,
    parents: [['Connected accounts', accountsPath]],
    title: title + ' | Kanosena',
    description,
    heroContent: `<h1>${heading}</h1>
      <p class="lede">${esc(intro)}</p>
      <div class="ctas">
        <a class="btn btn-butter" href="/?example=${icon}#try">Plan this post in the demo</a>
        <a href="#steps">How to schedule</a>
      </div>`,
    panel: `<figure class="single post-example">
        <figcaption><img src="/platforms/large/${icon}.png" width="40" height="40" alt=""><span><b>${esc(business)}</b>Fictional example</span></figcaption>${photo ? `
        <img class="post-art" src="/photos/${photo}.webp" width="840" height="600" alt="${esc(alt)}">` : ''}
        <blockquote>${subject ? `
          <strong>${esc(subject)}</strong>` : ''}
          <p>${esc(post)}</p>${tags ? `
          <small>Tags · ${esc(tags)}</small>` : ''}
        </blockquote>
      </figure>`,
    body: `<section id="steps">
    <div class="wrap">
      <div class="section-head">
        <h2>${esc(guide)}</h2>
        <p>New to Kanosena? <a href="/#pricing">${more}</a>. Already have an account? <a href="https://app.kanosena.com/auth/login">Log in to Kanosena</a> and open Calendar. Look for ${esc(name)} under <b>Add Channel</b>. <a href="${accountsPath}#${icon}">See what we access</a>.</p>
      </div>
      <ol class="ideas drawn" role="list">
        ${steps.map(([label, text], i) => `<li><h3>${esc(label)}</h3><p>${esc(text)}</p><div aria-hidden="true">${drawings[i]}</div></li>`).join('\n        ')}
      </ol>${tip ? `
      <p class="guide-link"><b>${esc(tip[0])}</b> ${esc(tip[1])}</p>` : ''}
      <p class="fine">Simplified drawings of Kanosena, with a made-up business.</p>
    </div>
  </section>

  <section id="draft" class="band butter">
    <div class="wrap split">
      <h2>Before you schedule</h2>
      <div class="say">
        <p>Check the details, account and time zone before you confirm. You can edit or cancel before the post goes out.</p>
        <p><a href="/?example=${icon}#try">Try moving the example to another day</a> in the simulated calendar. No sign-in needed and nothing gets posted.</p>${metaTools ? `
        <p>With Kanosena you can plan months ahead, repeat a post every week and send one post to two Pages with different words on each. Only have one Page and one Instagram account? Meta’s free tools may be all you need: see <a href="${SCHEDULE_PATH}">how to schedule your posts</a>.</p>` : ''}
      </div>
    </div>
  </section>

  <section id="others">
    <div class="wrap">
      <h2>Other accounts you can connect</h2>
      <ul class="logos plain">${others.map(p => `<li><a href="${channelPath(p)}">${mark(p.icon, 56)}<span>${esc(examples[p.icon].name)}</span></a></li>`).join('')}</ul>
    </div>
  </section>`,
  };
}
