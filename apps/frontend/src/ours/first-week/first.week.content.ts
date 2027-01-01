// OURS (2026-12-22): the words of the guided first week: what each channel
// needs before you connect it, and starter posts with gaps for the owner to
// fill in. Nothing here claims anything about a business: every fact in these
// starter posts is typed by its owner. A trade's posts (trade.posts.ts) can say
// how such a business usually works, and what to check before posting.

export interface ChannelNeeds {
  // the name owners know, where Add Channel's own is longer
  name?: string;
  // what to have ready, one line each
  before: string[];
  // what signing in lets us do, for a platform that asks for a long list
  // OURS (2026-12-27): shown under Before you connect
  allows?: string[];
  // our help page about it, where there is one
  help?: string;
  // what the editor will ask for, said beside the starter posts
  editor?: string;
  // its posts need something no other channel's do (a title, a list, a place
  // to go), so it isn't ticked for the owner beside other channels
  apart?: boolean;
  // for someone who signed in and had nothing there to post to
  none?: { title: string; lines: string[] };
}

// OURS (2026-12-27): Facebook and Instagram share one sign-in and one list of
// permissions. In step with the privacy policy, the help pages' table and the
// scopes the two providers ask for.
const META_ALLOWS = [
  'You type your password on Facebook’s own page. We never see it.',
  'Facebook’s list looks long. We use it to find your Page or Instagram account, publish the posts and comments you schedule, and show you how they did.',
  'You can remove us whenever you like, from your calendar or in your Facebook settings. Your Page or account stays, and so do its posts unless you choose to delete them.',
];

// By provider identifier. A channel without an entry can still be connected,
// just without this advice.
export const CHANNEL_NEEDS: Record<string, ChannelNeeds> = {
  facebook: {
    before: [
      'A Facebook Page for your business. Personal profiles and groups can’t be connected.',
      'The Facebook login that manages that Page, with permission to post on it.',
      'When Facebook asks, tick your Page and leave every permission on.',
    ],
    allows: META_ALLOWS,
    help: '/help-facebook.html',
    none: {
      title: 'We didn’t find a Facebook Page',
      lines: [
        'Posts go to a Facebook Page, not a personal profile. If you don’t have one, make it on Facebook first. It’s free.',
        'If you have one already, choose Edit settings if Facebook offers it when you sign in again, then tick your Page.',
      ],
    },
  },
  instagram: {
    name: 'Instagram',
    before: [
      'An Instagram business or creator account. A personal account can’t be connected.',
      'That account linked to a Facebook Page you manage. You sign in through Facebook.',
      'A photo or video for every post. Instagram doesn’t take words on their own.',
    ],
    allows: META_ALLOWS,
    help: '/help-instagram.html',
    none: {
      title: 'We didn’t find an Instagram account',
      lines: [
        'It needs to be a business or creator account, linked to a Facebook Page you manage.',
        'Once it is, sign in again. Choose Edit settings if Facebook offers it, then tick your Page and your Instagram account.',
      ],
    },
    editor: 'Instagram needs a photo or video. Add one in the editor before you schedule.',
  },
  threads: {
    before: [
      'A Threads profile for your business. You sign in on Threads’ own screen.',
      'If you use more than one profile, check it’s the business one before you allow the connection.',
      'From 22/03/2027, Threads lets apps post only for public profiles of people aged 18 or over.',
    ],
  },
  tumblr: {
    before: ['A Tumblr blog you can post on.', 'The Tumblr login for that blog.'],
    help: '/help-tumblr-discord.html',
  },
  discord: {
    before: [
      'A Discord server where you’re allowed to add a bot (the Manage Server permission).',
      'A text channel in that server where the bot may post.',
    ],
    help: '/help-tumblr-discord.html',
    apart: true,
  },
  // these three open a form instead of a sign-in page
  bluesky: {
    before: [
      'Your Bluesky handle, such as yourbusiness.bsky.social.',
      'An app password, not the one you sign in with. In Bluesky, go to Settings, Privacy and security, App passwords.',
    ],
    help: '/help-bluesky-wordpress.html',
  },
  wordpress: {
    before: [
      'A website that runs on WordPress, and your username for it.',
      'An application password, not the one you sign in with. In WordPress, go to Users, Profile, Application Passwords.',
    ],
    help: '/help-bluesky-wordpress.html',
    apart: true,
    editor: 'WordPress publishes your post as an article on your website. Give it a title in the editor before you schedule.',
  },
  listmonk: {
    before: [
      'Your own Listmonk server, which sends email newsletters. If you haven’t got one, choose another channel.',
      'An API user and its token. Whoever looks after the server can make them.',
    ],
    apart: true,
    editor: 'Listmonk emails your post to a mailing list. Choose the list and write a subject in the editor before you schedule.',
  },
};

export interface StarterField {
  key: string;
  label: string;
  // always shown as "For example, …", so nobody takes it for their own words
  example?: string;
  // filled with the business name from sign-up, which the owner typed
  business?: boolean;
}

export interface Starter {
  key: string;
  title: string;
  hint: string;
  fields: StarterField[];
  lines: (value: Record<string, string>) => string[];
  // a trade's post (trade.posts.ts): its gaps are filled in where they stand
  sentences?: string[][];
  photo?: string;
  check?: string;
}

export const STARTERS: Starter[] = [
  {
    key: 'hello',
    title: 'Say hello',
    hint: 'Who you are and what you do. A good first post.',
    fields: [
      { key: 'name', label: 'Your business name', example: 'Towpath Cycles', business: true },
      { key: 'what', label: 'Finish the sentence: We…', example: 'fix and service bikes' },
      { key: 'where', label: 'Where you are', example: 'Ely' },
    ],
    lines: (v) => [`Hello from ${v.name}.`, `We ${v.what} in ${v.where}.`, 'Got a question? Just ask.'],
  },
  {
    key: 'work',
    title: 'Show your work',
    hint: 'Something you’ve made, fixed or finished. Best with a photo.',
    fields: [
      { key: 'thing', label: 'What did you finish?', example: 'a 1970s racing bike, back on the road' },
      { key: 'detail', label: 'One detail people might like', example: 'The original bell still works' },
    ],
    lines: (v) => [`Just finished: ${v.thing}.`, `${v.detail}.`, 'What would you like to see next?'],
  },
  {
    key: 'question',
    title: 'Answer a question',
    hint: 'One that customers often ask you.',
    fields: [
      { key: 'question', label: 'The question', example: 'Do I need to book a repair?' },
      { key: 'answer', label: 'Your answer', example: 'No, drop your bike in any morning' },
    ],
    lines: (v) => ['A question we often get:', `${v.question}`, `${v.answer}.`, 'Got another one? Ask us here.'],
  },
  {
    key: 'reach',
    title: 'Say when you’re open',
    hint: 'Your hours this week and how to get in touch.',
    fields: [
      { key: 'hours', label: 'When are you open?', example: 'Tuesday to Saturday, 9am to 5pm' },
      { key: 'contact', label: 'How should people reach you?', example: 'Call 01632 960123 or come to the shop' },
    ],
    lines: (v) => ['Need us this week?', `We’re open ${v.hours}.`, `${v.contact}.`],
  },
];

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// One space between words, and no full stop where the post adds its own.
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/\.+$/, '');

// The post so far. A gap that isn't filled in yet shows as "…".
export const starterLines = (starter: Starter, values: Record<string, string>) =>
  starter.lines(Object.fromEntries(starter.fields.map(({ key }) => [key, tidy(values[key] || '') || '…'])))
    // "Do I need to book?.", "Come and see us!." and “Which song??” end once
    .map((line) => line.replace(/([!?…])\.(?=[ ”]|$)/g, '$1').replace(/\?\?(?=[ ”]|$)/g, '?'));

export const missingFields = (starter: Starter, values: Record<string, string>) =>
  starter.fields.filter(({ key }) => !tidy(values[key] || '')).map(({ key }) => key);

// What the post editor opens with. The editor reads HTML, so the owner's own
// words are escaped.
export const starterContent = (starter: Starter, values: Record<string, string>) =>
  starterLines(starter, values).map((line) => `<p>${escapeHtml(line)}</p>`).join('');
