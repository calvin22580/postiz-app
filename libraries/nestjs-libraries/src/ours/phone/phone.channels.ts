// OURS (2026-12-27): what the phone apps' "new post" screen asks for on each
// kind of channel. It is sent to the apps as data, so a new platform or a
// changed limit needs no new version in the stores. Only what an ordinary
// post needs: everything else about a platform stays on the website, and a
// post written there keeps its settings when it is edited on a phone.
// A kind of channel that isn't listed is written for on the website.
export interface PhoneField {
  // the post setting it fills in
  setting: string;
  label: string;
  // "list" is the channel's own list, from POST /integrations/function
  type: 'choice' | 'switch' | 'text' | 'list';
  options?: readonly { value: string; label: string }[];
  list?: string;
  required?: boolean;
  maxLength?: number;
}

export interface PhoneChannelInfo {
  // the channel types (provider identifiers) it is about
  providers: readonly string[];
  maxMedia: number;
  needsMedia?: boolean;
  // may a video go with other pictures or videos ("mixed"), only by itself
  // ("alone"), not at all ("none"), or is one needed ("only")
  video: 'mixed' | 'alone' | 'none' | 'only';
  // the settings a new post starts with
  settings: Readonly<Record<string, string | boolean | readonly string[]>>;
  fields: readonly PhoneField[];
  // nothing sent there is a real post, and the apps say so
  test?: boolean;
}

const postOrStory: PhoneField = {
  setting: 'post_type',
  label: 'Share as',
  type: 'choice',
  options: [
    { value: 'post', label: 'Post' },
    { value: 'story', label: 'Story' },
  ],
};
const madeWithAi: PhoneField = { setting: 'made_with_ai', label: 'Made with AI', type: 'switch' };

export const PHONE_CHANNELS: readonly PhoneChannelInfo[] = [
  {
    providers: ['facebook'],
    maxMedia: 10,
    video: 'alone',
    settings: { post_type: 'post' },
    fields: [postOrStory, madeWithAi],
  },
  {
    providers: ['instagram', 'instagram-standalone'],
    maxMedia: 20,
    needsMedia: true,
    video: 'mixed',
    settings: { post_type: 'post', collaborators: [] },
    fields: [postOrStory, madeWithAi],
  },
  {
    providers: ['linkedin', 'linkedin-page'],
    maxMedia: 20,
    video: 'alone',
    settings: { post_as_images_carousel: false },
    fields: [],
  },
  {
    providers: ['x'],
    maxMedia: 4,
    video: 'mixed',
    settings: { who_can_reply_post: 'everyone' },
    fields: [
      {
        setting: 'who_can_reply_post',
        label: 'Who can reply',
        type: 'choice',
        options: [
          { value: 'everyone', label: 'Everyone' },
          { value: 'following', label: 'Accounts you follow' },
          { value: 'mentionedUsers', label: 'Accounts you mention' },
          { value: 'verified', label: 'Verified accounts' },
        ],
      },
      madeWithAi,
    ],
  },
  { providers: ['threads'], maxMedia: 20, video: 'mixed', settings: {}, fields: [madeWithAi] },
  { providers: ['bluesky'], maxMedia: 4, video: 'alone', settings: {}, fields: [] },
  { providers: ['mastodon', 'mastodon-custom'], maxMedia: 4, video: 'alone', settings: {}, fields: [] },
  { providers: ['telegram'], maxMedia: 10, video: 'mixed', settings: {}, fields: [] },
  {
    providers: ['discord'],
    maxMedia: 10,
    video: 'mixed',
    settings: {},
    fields: [{ setting: 'channel', label: 'Discord channel', type: 'list', list: 'channels', required: true }],
  },
  {
    providers: ['tumblr'],
    maxMedia: 30,
    video: 'alone',
    settings: {},
    fields: [{ setting: 'title', label: 'Title', type: 'text', maxLength: 4096 }],
  },
  {
    providers: ['pinterest'],
    maxMedia: 5,
    needsMedia: true,
    video: 'none',
    settings: {},
    fields: [
      { setting: 'board', label: 'Board', type: 'list', list: 'boards', required: true },
      { setting: 'title', label: 'Title', type: 'text', maxLength: 100 },
      { setting: 'link', label: 'Link', type: 'text', maxLength: 2048 },
    ],
  },
  { providers: ['gmb'], maxMedia: 1, video: 'none', settings: { topicType: 'STANDARD' }, fields: [] },
  { providers: ['sandbox'], maxMedia: 10, video: 'mixed', settings: {}, fields: [], test: true },
];

// What to call each kind of channel in a sentence ("View on Facebook"), also
// the ones written for on the website. The apps say "this channel" for a kind
// that isn't here.
export const PHONE_CHANNEL_NAMES: Readonly<Record<string, string>> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  'instagram-standalone': 'Instagram',
  linkedin: 'LinkedIn',
  'linkedin-page': 'LinkedIn',
  x: 'X',
  threads: 'Threads',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  'mastodon-custom': 'Mastodon',
  telegram: 'Telegram',
  discord: 'Discord',
  tumblr: 'Tumblr',
  pinterest: 'Pinterest',
  gmb: 'Google Business Profile',
  tiktok: 'TikTok',
  'tiktok-business': 'TikTok',
  youtube: 'YouTube',
  reddit: 'Reddit',
  slack: 'Slack',
  medium: 'Medium',
  wordpress: 'WordPress',
  sandbox: 'Test channel',
};

export const phoneChannel = (identifier: string) =>
  PHONE_CHANNELS.find(({ providers }) => providers.includes(identifier));
