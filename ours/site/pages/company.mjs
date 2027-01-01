// OURS (2026-12-16): content for the kanosena.com company pages: About us, Connected
// accounts and Updates. build-pages.mjs turns this into static HTML under
// public/about/, public/connected-accounts/ and public/updates/. Edit the
// words here, then run the build.
//
// Rules for this file (FORK_RULES.md, product rules):
// - Only facts we can show. No invented customers, numbers, testimonials or
//   team members. Company facts match Companies House and the legal pages
//   (apps/frontend/src/ours/legal/legal.defaults.json).
// - What each platform gives us, and what we do with it, matches the privacy
//   policy (apps/frontend/src/ours/legal/privacy.policy.tsx) and the review
//   packs in ours/docs/platform-review/. Change them together.
// - A platform moves from 'next' to 'now' only once customers can connect it
//   on the live app.
// - British English, DD/MM/YYYY. Text fields are plain text (escaped by the
//   build); fields ending in Html may contain inline HTML.

export const COMPANY = {
  legalName: 'Steady Lamp Ltd',
  number: '17533499',
  companiesHouse: 'https://find-and-update.company-information.service.gov.uk/company/17533499',
  office: '128 City Road, London, EC1V 2NX',
  incorporated: '21/10/2026',
  incorporatedIso: '2026-10-21',
  email: 'support@kanosena.com',
  // The company's own Page on LinkedIn (tidied 25-26/11/2026).
  linkedin: 'https://www.linkedin.com/company/147004963/',
  // Shown on the About page only when set. Calvin agreed to be named on
  // 10/12/2026 (he is the director listed at Companies House).
  founder: 'Calvin Holloway',
};

// Our four promises appear on the homepage, About and Connected accounts.
export const promises = [
  ['Review before scheduling', 'Check each post, account and time before scheduling. You can change or cancel a scheduled post before it goes out.'],
  ['Your words, your call', 'Bring the copy you’ve written. Check prices, dates and any offers against your own records before sharing.'],
  ['Your accounts stay yours', 'You connect your accounts yourself, through each platform’s own sign-in where it has one, and you can disconnect them at any time. We never see your Facebook or Instagram password.'],
  ['Your data isn’t for sale', 'We never send private messages for you, and never use your platform data for advertising or to train AI models.'],
];

// Platforms. 'now' includes workspace-specific channels (limitedAccess). 'next' = built or
// being built, waiting for the platform's approval or our own testing.
// OURS (2026-12-20): review: true marks a platform that some workspaces can
// connect while its platform review still limits it. Each one is also in
// OURS_RESTRICTED_PROVIDERS (ours/deploy/cloudflare/wrangler.jsonc). That list
// also holds LinkedIn Page, which the app shows but nobody can connect until
// LinkedIn approves us, so it stays 'next' here.
// wall: true names a platform we have applied to, or are about to, under the
// homepage's logos while new customers can't connect it. Once its status opens
// it joins the logos. The README lists the platforms whose logo we can't use:
// they need a tile with their name first.
export const platforms = [
  {
    name: 'Facebook Pages',
    icon: 'facebook',
    status: 'now',
    sees: 'Your Facebook name and ID, and the name, ID and picture of the Pages you manage and choose to connect.',
    does: 'Show the Pages you manage so you can pick one, publish the posts you approve, add a first comment if you wrote one, and show you reach and engagement for those posts.',
  },
  {
    name: 'Instagram professional accounts',
    icon: 'instagram',
    note: 'Business or creator accounts linked to a Facebook Page.',
    status: 'now',
    sees: 'The username, ID and picture of the Instagram account linked to the Page you connect.',
    does: 'Publish the posts you approve, add a first comment if you wrote one, and show you reach and engagement for those posts.',
  },
  {
    name: 'LinkedIn Pages',
    wall: true,
    status: 'next',
    sees: 'Your LinkedIn member ID, name and picture, and the name, ID and logo of the Pages you administer and choose to connect.',
    does: 'Show the Pages you administer so you can pick one, publish the posts you approve, and show you how those posts performed.',
  },
  {
    name: 'Google Business Profile',
    wall: true,
    status: 'next',
    sees: 'Your Google account ID, name, email address and picture, and the Business Profiles you manage, with the name, address, ID and photos of each location.',
    does: 'Show your profiles so you can pick one, publish the updates you approve, and show you how the profile performed, such as website clicks, calls, direction requests and map views.',
  },
  {
    name: 'YouTube',
    wall: true,
    status: 'next',
    sees: 'Your Google account ID, name and picture, and the name, ID, picture, web address and subscriber count of your channels.',
    does: 'Upload the videos you approve with the title, description, privacy setting and thumbnail you chose, check YouTube has finished processing them, and show you their views, likes and comments. We never edit or delete your other videos.',
  },
  {
    name: 'TikTok',
    wall: true,
    limitedAccess: true,
    review: true,
    note: 'Shown in some workspaces while TikTok audits our posting access. Until the audit passes, every video we publish for you is private (“Only me”), and new workspaces can’t connect TikTok.',
    status: 'now',
    sees: 'Your TikTok user ID, display name, username and picture, and your account’s posting settings: who can see your posts, whether comments, Duet and Stitch are allowed, and the longest video you can post.',
    does: 'Publish the videos you approve with the settings you choose, and check that they were published.',
  },
  {
    name: 'Pinterest',
    wall: true,
    status: 'next',
    sees: 'Your Pinterest username, ID and picture, and the names and IDs of your boards.',
    does: 'Publish the pins you approve to the board you pick, and show you impressions, saves and clicks.',
  },
  {
    name: 'Threads',
    icon: 'threads',
    note: 'Up to 500 characters a post. Replies you add go out under it. From 22/03/2027, Threads lets apps post only for public profiles of people aged 18 or over.',
    status: 'now',
    sees: 'Your Threads profile’s ID, username and picture.',
    does: 'Publish the posts you approve, add the follow-up replies you wrote under them, and show you views, likes, replies, reposts and quotes for those posts. We don’t read, hide or answer other people’s replies.',
  },
  {
    name: 'Bluesky',
    icon: 'bluesky',
    note: 'Use an app password, not your main Bluesky password.',
    status: 'now',
    sees: 'Your Bluesky handle, display name, picture and account ID, and an app password you create for us, which we store encrypted.',
    does: 'Publish the posts you approve and show you their likes, reposts, replies and quotes. We never ask for your main Bluesky password.',
  },
  {
    name: 'X',
    icon: 'x',
    // X_POSTS_A_MONTH and the link rule: libraries/nestjs-libraries/src/ours/x/.
    note: 'Up to 100 X posts a month, without links for now. Each reply you add counts as a post.',
    status: 'now',
    sees: 'Your X user ID, name, username and picture, and whether your account is verified.',
    does: 'Publish the posts you approve, with any replies you wrote under them. We don’t read your timeline, your followers, the posts you’ve liked or statistics.',
  },
  {
    name: 'Telegram channels and groups',
    icon: 'telegram',
    note: 'You add our bot, @KanosenaBot, to a channel or group you run.',
    status: 'now',
    sees: 'The name, ID, public username and picture of the channel or group you add our bot to. In a group, also the Telegram ID of whoever posts the code, for up to an hour.',
    does: 'Publish the posts you approve there. While you connect, our bot looks for the code you post in the chat; we don’t keep other messages.',
  },
  {
    name: 'Discord servers',
    icon: 'discord',
    status: 'now',
    sees: 'Your Discord user ID and username, and the name, ID, icon and text channels of the server you add our bot to.',
    does: 'Publish the posts you approve to the channel you choose. Our bot doesn’t read the messages in your server.',
  },
  {
    name: 'Mastodon',
    note: 'Accounts on mastodon.social.',
    status: 'next',
    sees: 'Your account ID, display name, username and picture on mastodon.social.',
    does: 'Publish the posts you approve, with their pictures, and show you their favourites, boosts, replies and quotes.',
  },
  {
    name: 'Tumblr',
    note: 'Choose the blog you want to post to.',
    icon: 'tumblr',
    status: 'now',
    sees: 'Your Tumblr username, and the name, title, web address and picture of your blogs.',
    does: 'Publish the posts you approve to the blog you pick, and show you their likes, reblogs and notes.',
  },
  {
    name: 'Twitch',
    note: 'Messages in your own channel’s chat.',
    status: 'next',
    sees: 'Your Twitch user ID, display name, login name and picture.',
    does: 'Publish the messages you approve to your channel’s chat, as a message or an announcement. We don’t read or keep your chat.',
  },
  {
    name: 'Kick',
    note: 'Messages in your own channel’s chat.',
    status: 'next',
    sees: 'Your Kick user ID, name and picture, and your channel’s details.',
    does: 'Publish the messages you approve to your channel’s chat. We don’t read or keep your chat.',
  },
  {
    name: 'Dribbble',
    status: 'next',
    sees: 'Your Dribbble user ID, name, username and picture, and the teams you belong to.',
    does: 'Publish the shots (images) you approve.',
  },
  {
    name: 'MeWe',
    status: 'next',
    sees: 'Your MeWe user ID, name and handle, and the names of your groups.',
    does: 'Publish the posts you approve to your timeline or the group you pick.',
  },
  {
    name: 'Whop',
    note: 'Forums in the communities you run on Whop.',
    status: 'next',
    sees: 'Your Whop user ID, name, username and picture, and the names of your companies and their forums. Whop also shares your email address; we don’t store it.',
    does: 'Publish the posts you approve, with any replies you wrote, to the forum you pick.',
  },
  {
    name: 'DEV',
    note: 'Articles on dev.to.',
    status: 'next',
    sees: 'An API key you create for us, which we store encrypted, and your DEV user ID, name, username and picture.',
    does: 'Publish the articles you approve and show you their views, reactions and comments.',
  },
  {
    name: 'WordPress',
    icon: 'wordpress',
    note: 'Your own WordPress site.',
    status: 'now',
    sees: 'Your site’s address, your username and an application password you create for us (never your main password), stored encrypted, your user ID, name and picture on that site, and its post types, categories and tags.',
    does: 'Upload your cover picture and publish the posts you approve on your site.',
  },
  {
    name: 'Listmonk',
    icon: 'listmonk',
    note: 'Email campaigns from your own Listmonk server.',
    status: 'now',
    sees: 'Your server’s address and an API user and token you create for us, stored encrypted, and the names of your mailing lists and templates. We don’t read your subscribers’ details.',
    does: 'Create and send the email campaigns you approve, and show you how many were sent, viewed, clicked and bounced.',
  },
];

// The accounts a new customer can connect today.
export const connectable = platforms.filter((p) => p.status === 'now' && !p.limitedAccess);

// The names people look for before they sign up. Each leaves these sentences by
// itself once new customers can connect it.
export const LOOKED_FOR = ['LinkedIn Pages', 'TikTok', 'YouTube', 'Pinterest', 'X', 'Google Business Profile'];
export const notYet = LOOKED_FOR.filter((name) => !connectable.some((p) => p.name === name)).map((name) => name.replace(' Pages', ''));
export const list = (names, type = 'disjunction') => new Intl.ListFormat('en-GB', { type }).format(names);
export const notYetLine = (accountsPath) => `New accounts can’t connect ${list(notYet)}. See <a href="${accountsPath}">every account you can connect</a>.`;

// Updates, newest first. Only things that have happened. date is DD/MM/YYYY,
// iso the same date as YYYY-MM-DD.
export const updates = [
  {
    date: '02/01/2027',
    iso: '2027-01-02',
    anchor: 'threads',
    title: 'Threads is open to new accounts',
    icons: ['threads'],
    bodyHtml:
      'Meta has approved our Threads access, so new accounts can now connect a Threads profile. You sign in on Threads’ own screen. A post can hold up to 500 characters, and replies you add go out under it.',
  },
  {
    date: '29/12/2026',
    iso: '2026-12-29',
    anchor: 'telegram',
    title: 'Telegram is open to new accounts',
    icons: ['telegram'],
    bodyHtml:
      'New accounts can now connect a Telegram channel or group they run. You add our bot as an admin and post a one-time code there. Kanosena then publishes the posts you approve. You write Telegram posts yourself and schedule them in your calendar.',
  },
  {
    date: '29/12/2026',
    iso: '2026-12-29',
    anchor: 'x-new-accounts',
    title: 'X is open to new accounts',
    icons: ['x'],
    bodyHtml:
      'New accounts can now connect X. Every plan includes up to 100 X posts a month, and each reply you add counts as one. Links in X posts aren’t available yet, because X charges extra for them.',
  },
  {
    date: '26/12/2026',
    iso: '2026-12-26',
    title: 'Bigger plans, and room for your team',
    bodyHtml:
      'You can now pick from four plans, for up to 5, 10, 30 or 100 connected channels, and pay by the month or by the year. On Team, Pro and Ultimate you can invite the people you work with to share your calendar. <a href="/#pricing">See the plans and prices</a>.',
  },
  {
    date: '23/12/2026',
    iso: '2026-12-23',
    title: 'Guides for 49 trades and professions',
    photos: ['tools', 'chambers', 'evening'],
    bodyHtml:
      'Our free <a href="/social-media-for/">social media guides</a> now cover 49 kinds of work, from pubs and garages to law firms and banks. You’ll find posts to copy, times of year to plan for and advertising rules to know. The website has a new look too, and you can <a href="/#try">try the calendar</a> with example posts for 18 kinds of business.',
  },
  {
    date: '23/12/2026',
    iso: '2026-12-23',
    anchor: 'channels',
    title: 'Bluesky, WordPress and Listmonk are open',
    icons: ['bluesky', 'wordpress', 'listmonk'],
    bodyHtml:
      'You can now connect your Bluesky account, your own WordPress site or your own Listmonk email server, and Kanosena publishes the posts, articles and email campaigns you approve. WordPress articles and Listmonk emails are ones you write yourself: our weekly drafts don’t include them.',
  },
  {
    date: '12/12/2026',
    iso: '2026-12-12',
    title: 'Weekly drafts for X, Tumblr and Discord',
    bodyHtml:
      'Kanosena can now draft posts for X, Tumblr and Discord as part of your week. Approving a weekly draft doesn’t schedule it. You can copy the words you like into your calendar and choose a time to share them. New accounts don’t include weekly drafts.',
  },
  {
    date: '11/12/2026',
    iso: '2026-12-11',
    title: 'Discord is open',
    icons: ['discord'],
    bodyHtml:
      'You can now add the Kanosena bot to your Discord server, and Kanosena publishes the posts you approve to the channel you choose. The bot doesn’t read the messages in your server. You write Discord posts yourself and schedule them in your calendar.',
  },
  {
    date: '11/12/2026',
    iso: '2026-12-11',
    anchor: 'tumblr',
    title: 'Tumblr is open',
    icons: ['tumblr'],
    bodyHtml:
      'You can now connect your Tumblr blog, and Kanosena publishes the posts you approve there. You write Tumblr posts yourself and schedule them in your calendar. Kanosena uses the Tumblr API, but was not built or endorsed by Tumblr.',
  },
  {
    date: '11/12/2026',
    iso: '2026-12-11',
    anchor: 'x',
    title: 'X is open',
    bodyHtml:
      'From today, businesses we work with can connect their X account, and Kanosena publishes the posts they approve there. You write X posts yourself and schedule them in your calendar.',
  },
  {
    date: '10/12/2026',
    iso: '2026-12-10',
    title: 'Facebook and Instagram are open',
    icons: ['facebook', 'instagram'],
    bodyHtml:
      'Meta approved Kanosena’s app in its App Review on 09/12/2026, and from today every business we work with can connect its Facebook Page and Instagram professional account. Kanosena publishes the posts you approve and shows you how they did.',
  },
  {
    date: '27/11/2026',
    iso: '2026-11-27',
    title: 'Free guides for six trades',
    bodyHtml:
      'We have published <a href="/social-media-for/">guides for restaurants and cafés, hair and beauty salons, tradespeople, estate agents, accountants and dental practices</a>: what to post, the UK dates worth planning around, and the advertising rules that apply, each with a link to its source.',
  },
  {
    date: '20/11/2026',
    iso: '2026-11-20',
    title: 'Our website is live',
    bodyHtml:
      'kanosena.com now explains how Kanosena works, what we plan to charge after early access, and the promises we make about your posts and your data.',
  },
];

// How the guides describe us. `photos` is on once Kanosena writes posts from photos.
export const paidCalendar = (photos) =>
  `Kanosena is a paid calendar ${photos ? 'that writes posts from your photos, or sends the ones you write' : 'for posts you write yourself'}`;
