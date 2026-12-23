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
    art: 'A city bike beside the canal and the shop’s blue door',
    post: 'Collecting a repaired bike on Saturday? We’re fitting a new shopfront. Bring your repair slip round to the blue door on the towpath.',
    guide: 'Help customers find the right door',
    steps: [
      ['Pick the shop’s Page', 'Connect Facebook in Kanosena and choose the Page for this branch. If it’s missing, check which account you used and whether you can create Page content.'],
      ['Lead with the change', 'Choose Create Post and select your Page. Say who’s affected and when. Give a landmark someone can spot from the street. A regular Page post can be text only.'],
      ['Time the notice', 'Check the collection day and entrance with the shop. Pick a local time before customers set off. Check the Page, then choose Schedule.'],
    ],
  },
  instagram: {
    name: 'Instagram',
    title: 'Schedule your first Instagram feed post',
    metaTools: true,
    description: 'Pair a florist’s picture with a caption. Check the Facebook Page link for your Instagram professional account and plan a feed post in Kanosena.',
    heading: 'Schedule a post on <span class="hl">Instagram</span>',
    intro: 'You’ll need an Instagram business or creator account linked to a Facebook Page you manage. Bring a picture for your feed post.',
    business: 'Stem & Spool',
    art: 'Coral tulips tied with a blue ribbon',
    post: 'Coral tulips, a twist of blue ribbon and a knot you can undo with one hand. Which colour would you pair with coral?',
    guide: 'Start with the picture',
    steps: [
      ['Check the link', 'Connect Instagram through Facebook in Kanosena. Choose the professional account. If it’s missing, check the Page link and your access to that Page.'],
      ['Choose a feed post', 'Choose Create Post, select Instagram and attach your own picture. A caption alone won’t work. Here the knot gives people a reason to look closer.'],
      ['Read the pair together', 'Does the ribbon in the picture match the words? Check the crop, caption, Instagram account and local time before you choose Schedule.'],
    ],
  },
  bluesky: {
    name: 'Bluesky',
    title: 'Schedule your first Bluesky post',
    description: 'Turn a bookshop’s shelf find into a Bluesky post. Connect with an app password, keep to 300 characters and choose a time in Kanosena.',
    heading: 'Schedule a post for <span class="hl">Bluesky</span>',
    intro: 'You’ll need your Bluesky handle and an app password you make for Kanosena. Never use your main Bluesky password here.',
    business: 'Saltmarsh Books',
    art: 'Three books in a stack beside a rainy window',
    post: 'A reader asked for a book with weather in it. We pulled three off the shelf: one storm, one fog and one very long summer. What would you add to the pile?',
    guide: 'Start a conversation',
    steps: [
      ['Make an app password', 'In Bluesky, go to Settings, Privacy and security, App passwords, and add one. Connect Bluesky in Kanosena with your handle and that password. You can delete it in Bluesky at any time.'],
      ['Keep it short', 'Choose Create Post and select your Bluesky account. A post can hold up to 300 characters. If you add a picture, describe it for people who can’t see it.'],
      ['Be there for the replies', 'A question works best when someone can answer. Pick a local time when you can look in on Bluesky. Check the account, then choose Schedule.'],
    ],
  },
  discord: {
    name: 'Discord',
    title: 'Schedule your first Discord server post',
    description: 'Plan a games night message for a Discord text channel. Check server access, bot permissions and the exact destination in Kanosena.',
    heading: 'Schedule a post for <span class="hl">Discord</span>',
    intro: 'You need permission to manage the server. The Kanosena bot needs to see the text channel and send messages there.',
    business: 'Dice Cup Café',
    art: 'A playing card, a pawn and yellow dice on a café table',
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
    art: 'A blackbird print with white cuts in the wing',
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
    art: 'A tape measure stretched across a window with a blind',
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
    art: 'A kiln beside three mugs with a green glaze',
    subject: 'The green mugs are ready',
    post: 'Our winter glaze came out greener than we planned, and we like it. The new mugs go on the shelf on Saturday morning. Come early if you’d like first pick.',
    guide: 'Send news people asked for',
    steps: [
      ['Add an API user', 'In Listmonk, go to Admin, Users, and add a user of type API. Its role needs to read lists and templates, and to read, manage and send campaigns. Connect Listmonk in Kanosena with that username and token.'],
      ['Write the email', 'Choose Create Post and select your server. Open its own tab to add a Subject and a short Preview, and to pick a list and a template. Choose Edit content there to place pictures among the words. Attached pictures aren’t sent.'],
      ['Try it on yourself first', 'You can’t take an email back. Send one to a list with only you on it. Then check that everyone on your real list agreed to hear from you, check the local time and choose Schedule.'],
    ],
  },
};

export function channelPage(platform, esc, accountsPath, accessUrl) {
  const { icon } = platform;
  const example = examples[icon];
  if (!example) throw new Error('Missing first post guide for ' + icon);
  const { name, title, description, heading, intro, business, art, subject, post, tags, guide, steps, metaTools } = example;
  return {
    path: channelPath(platform),
    name,
    parents: [['Connected accounts', accountsPath]],
    title: title + ' | Kanosena',
    description,
    heroContent: `<div class="channel-intro">
        <div>
          <h1>${heading}</h1>
          <p class="lede">${esc(intro)}</p>
        </div>
        <figure class="post-example">
          <figcaption><img src="/platforms/${icon}.png" width="32" height="32" alt=""><span><b>${esc(business)}</b>Fictional example</span></figcaption>
          <img class="post-art" src="/channels/${icon}/example.svg" width="480" height="180" alt="${esc(art)}">
          <blockquote>${subject ? `
            <strong>${esc(subject)}</strong>` : ''}
            <p>${esc(post)}</p>${tags ? `
            <small>Tags · ${esc(tags)}</small>` : ''}
          </blockquote>
        </figure>
        <div class="ctas">
          <a class="btn btn-butter" href="/?example=${icon}#try">Plan this post in the demo</a>
          <a href="#steps">How to schedule</a>
        </div>
      </div>`,
    body: `<section id="steps" class="wrap">
    <div class="section-head">
      <h2>${esc(guide)}</h2>
      <p>Access is by invitation and varies by workspace. Already invited? <a href="https://app.kanosena.com/auth/login">Log in to Kanosena</a> and open Calendar. Look for ${esc(name)} under <b>Add Channel</b> in your workspace. <a href="${accountsPath}#${icon}">See what we access</a>.</p>
    </div>
    <ol class="ideas" role="list">
      ${steps.map(([label, text]) => `<li><h3>${esc(label)}</h3><p>${esc(text)}</p></li>`).join('\n      ')}
    </ol>
  </section>

  <section id="draft" class="wrap narrow prose">
    <h2>Before you schedule</h2>
    <p>Check the details, account and time zone before you confirm. You can edit or cancel before the post goes out.</p>
    <p><a href="/?example=${icon}#try">Try moving the example to another day</a> in the simulated calendar. No sign-in needed and nothing gets posted.</p>${metaTools ? `
    <p>Not invited yet? See <a href="${SCHEDULE_PATH}">how to schedule Facebook and Instagram posts</a> with Meta’s free tools.</p>` : ''}
  </section>`,
    pageClosing: `<section class="closing">
    <div class="wrap">
      <h2>Plan your own week</h2>
      <p>For an invitation, email support@kanosena.com. Check which accounts your workspace supports before you schedule.</p>
      <div class="ctas">
        <a class="btn btn-butter" href="${accessUrl}">Request early access</a>
        <a class="btn btn-ghost" href="/#pricing">How early access works</a>
      </div>
    </div>
  </section>`,
  };
}
