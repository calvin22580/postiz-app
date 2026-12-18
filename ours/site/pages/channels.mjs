// OURS (2026-12-15): first posts for the current public channels. All examples are fictional.
export const CHANNELS_PATH = '/channels/';
export const channelPath = platform => CHANNELS_PATH + platform.icon + '/';

const examples = {
  facebook: {
    name: 'Facebook',
    title: 'Your first Facebook Page post',
    description: 'Write a local update for your Facebook Page. See a cycle shop example, check Page access and choose when to share it in Kanosena.',
    heading: 'Post to a <span class="hl">Facebook Page</span>',
    intro: 'Use a Facebook account that can publish on your business Page. You can’t post to a personal profile or group here.',
    business: 'Towpath Cycles',
    art: 'A city bike beside the canal and the shop’s blue door',
    post: 'Collecting a repaired bike on Saturday? We’re fitting a new shopfront. Bring your repair slip round to the blue door on the towpath.',
    guide: 'Help customers find the right door',
    steps: [
      ['Pick the shop’s Page', 'Connect Facebook in Kanosena and choose the Page for this branch. If it’s missing, check which account you used and whether you can create Page content.'],
      ['Lead with the change', 'Say who’s affected and when. Give a landmark someone can spot from the street. A regular Page post can be text only.'],
      ['Time the notice', 'Check the collection day and entrance with the shop. In Calendar, check the Page and schedule the post for a local time before customers set off.'],
    ],
    prompt: 'Ask me what’s changing at my shop, when and what customers should do. Use only my answers to write a short Facebook Page update.',
  },
  instagram: {
    name: 'Instagram',
    title: 'Your first Instagram feed post',
    description: 'Pair a florist’s picture with a caption. Check the Facebook Page link for your Instagram professional account and plan a feed post in Kanosena.',
    heading: 'Post on <span class="hl">Instagram</span>',
    intro: 'You’ll need an Instagram business or creator account linked to a Facebook Page you manage. Bring a picture for your feed post.',
    business: 'Stem & Spool',
    art: 'Coral tulips tied with a blue ribbon',
    post: 'Coral tulips, a twist of blue ribbon and a knot you can undo with one hand. Which colour would you pair with coral?',
    guide: 'Start with the picture',
    steps: [
      ['Check the link', 'Connect Instagram through Facebook in Kanosena. Choose the professional account. If it’s missing, check the Page link and your access to that Page.'],
      ['Choose a feed post', 'In Calendar, select Instagram and attach your own picture. A caption alone won’t work. Here the knot gives people a reason to look closer.'],
      ['Read the pair together', 'Does the ribbon in the picture match the words? Check the crop, caption, Instagram account and local time before you schedule.'],
    ],
    prompt: 'Ask me to describe one picture from work and a detail people might miss. Use only my answers to write an Instagram caption ending with a question.',
  },
  discord: {
    name: 'Discord',
    title: 'Your first Discord server post',
    description: 'Plan a games night message for a Discord text channel. Check server access, bot permissions and the exact destination in Kanosena.',
    heading: 'Post to <span class="hl">Discord</span>',
    intro: 'You need permission to manage the server. The Kanosena bot needs to see the text channel and send messages there.',
    business: 'Dice Cup Café',
    art: 'A playing card, a pawn and yellow dice on a café table',
    subject: '#games-night',
    post: 'Coming on your own this Thursday? Look for the yellow dice by the window. We’ll teach the game from scratch. Reply here if you’d like a seat.',
    guide: 'Invite the right players',
    steps: [
      ['Add the bot', 'Connect Discord in Kanosena. Choose the café’s server on Discord and review the permissions before you authorise the bot.'],
      ['Pick a text channel', 'In Calendar, choose the server, then the channel for this post. Seeing #games-night in a list doesn’t prove the bot can send there. Check its channel permissions.'],
      ['Check who can reply', 'Make sure newcomers can read and reply there. Check any mentions and the local time. Schedule the invitation while someone is around to answer.'],
    ],
    prompt: 'Ask me who a games night is for, when it starts, how to find the table and how to join. Write a short Discord invitation using only my answers. Leave out mentions.',
  },
  tumblr: {
    name: 'Tumblr',
    title: 'Your first Tumblr blog post',
    description: 'Turn a printmaker’s studio note into a Tumblr post. Pick the right blog, try a title and tags, and check your draft in Kanosena.',
    heading: 'Write a <span class="hl">Tumblr</span> post',
    intro: 'Use a Tumblr account that can publish on your chosen blog. You can start with text alone. The title is optional.',
    business: 'Orchard Press',
    art: 'A blackbird print with white cuts in the wing',
    subject: 'A lighter wing',
    post: 'In the first proof the blackbird looked like a pebble. I cut a few white lines into the wing and pulled another print. Now it looks ready to fly.',
    tags: 'linocut, printmaking',
    guide: 'Tell the story behind a print',
    steps: [
      ['Find the studio blog', 'Connect Tumblr in Kanosena and choose the blog you write for. If you also keep a personal blog, check the address as well as the title.'],
      ['Give the post a shape', 'In Calendar, try a short Title like “A lighter wing”. Put the story in the body. Leave Title empty if your opening line already does the job.'],
      ['Make it easy to find', 'In Tags, separate topics with commas, as in “linocut, printmaking”. Check the destination blog and local time before you schedule.'],
    ],
    prompt: 'Ask what I made, what surprised me and what I changed. Using only my answers, write a first-person Tumblr studio note. Suggest a separate title and relevant tags.',
  },
};

export function channelPage(platform, esc, accountsPath, aiPath, accessUrl) {
  const { icon } = platform;
  const example = examples[icon];
  if (!example) throw new Error('Missing first post guide for ' + icon);
  const { name, title, description, heading, intro, business, art, subject, post, tags, guide, steps, prompt } = example;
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
          <a class="btn btn-butter" href="#draft">Draft without a channel</a>
          <a href="#steps">How to post</a>
        </div>
      </div>`,
    body: `<section id="steps" class="wrap">
    <div class="section-head">
      <h2>${esc(guide)}</h2>
      <p>Already invited? <a href="https://app.kanosena.com/auth/login">Log in to Kanosena</a> and open Calendar. Look for ${esc(name)} under <b>Add Channel</b> in your workspace. <a href="${accountsPath}#${icon}">See what we access</a>.</p>
    </div>
    <ol class="ideas" role="list">
      ${steps.map(([label, text]) => `<li><h3>${esc(label)}</h3><p>${esc(text)}</p></li>`).join('\n      ')}
    </ol>
  </section>

  <section id="draft" class="wrap split">
    <div class="copy">
      <h2>Draft without a channel</h2>
      <p>Use a plain chat with tools off. Your assistant and its provider can see what you paste. Leave out personal details. No Kanosena connection needed.</p>
      <p>Prefer to try editing first? <a href="/sample-week/">Edit a roofer’s sample week</a> without signing in.</p>
    </div>
    <div class="first-request">
      <p id="first-request" tabindex="0">${esc(prompt)} Don’t use tools or connect to anything. Show the draft here. Don’t save, schedule or publish it.</p>
      <button class="btn btn-violet" id="copy-request" hidden>Copy chat prompt</button>
      <p role="status" id="copy-status"></p>
    </div>
  </section>`,
    pageClosing: `<section class="closing">
    <div class="wrap">
      <h2>Ready to save a draft?</h2>
      <p>Saving from chat needs assistant access, an active plan or trial, a connected channel and draft permission. Check permissions first and confirm the exact draft. The connection can’t publish or schedule. An authorised team member can schedule in the Calendar editor.</p>
      <p>For an invitation, email support@kanosena.com.</p>
      <div class="ctas">
        <a class="btn btn-butter" href="${accessUrl}">Request early access</a>
        <a class="btn btn-ghost" href="${aiPath}#connect">Choose your AI assistant</a>
      </div>
    </div>
  </section>`,
  };
}
