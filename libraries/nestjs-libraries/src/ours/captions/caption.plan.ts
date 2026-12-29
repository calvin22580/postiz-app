// OURS: what a week of captions looks like: which days, which platforms, what
// time each goes out, and the facts from the business profile a caption may
// use. Times are in the organisation's time zone (Europe/London by default,
// OURS_DEFAULT_TIMEZONE), so other regions can be added later.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import {
  PROFILE_FIELDS,
  ProfileFieldKey,
  ProfileFields,
} from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';

dayjs.extend(utc);
dayjs.extend(timezone);

// What each platform's captions look like and the rules they must keep. The
// writer is told the style and limits; groundCaptions() enforces the limits.
export interface CaptionPlatformInfo {
  key: string;
  label: string;
  // when its captions go out, in the organisation's time zone
  time: string;
  // the most characters a caption may have, counted the way the platform
  // counts them (countLength)
  maxLength: number;
  // the channel types (provider identifiers) that post to it
  providers: readonly string[];
  // how its captions are written, for the writer and the rewriter
  style: string;
  // the most hashtags a caption may have, when the platform sets one
  maxHashtags?: number;
  // no web addresses at all, even the profile's own (they cost extra, or
  // aren't clickable there)
  noLinks?: boolean;
  // no phone numbers or email addresses (the platform removes posts with them)
  noContactDetails?: boolean;
  // Approving onto a real channel (OURS_REAL_CHANNEL_POSTS): the post
  // settings a plain post needs there, checked by upstream's own settings
  // rules before anything is scheduled
  postSettings?: Readonly<Record<string, string | boolean>>;
  // its posts must carry a picture (the post's graphic)
  needsPicture?: boolean;
  // the most pictures one post takes there, where that is under four
  maxPictures?: number;
  // a video can't go there as it is (Google takes none; Pinterest wants a
  // cover picture with it)
  noVideo?: boolean;
  // something the owner picks for each channel before approving, from the
  // channel's own list (an upstream provider function), sent as this setting
  choose?: { setting: string; list: string; label: string };
}

// The order decides which platforms a week is written for when the plan
// allows more than the business has connected (see weekPlatforms).
const PLATFORM_LIST = [
  {
    key: 'facebook',
    label: 'Facebook',
    time: '12:30',
    maxLength: 2000,
    providers: ['facebook'],
    style: 'conversational, two to four short sentences, at most one or two emoji, no hashtags or at most one.',
    postSettings: { post_type: 'post' },
  },
  {
    key: 'instagram',
    label: 'Instagram',
    time: '18:30',
    maxLength: 2200,
    providers: ['instagram', 'instagram-standalone'],
    // Instagram allows five hashtags a post since December 2025
    style: 'a strong first line, short paragraphs, then three to five relevant hashtags on the last line.',
    maxHashtags: 5,
    postSettings: { post_type: 'post' },
    needsPicture: true,
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    time: '08:30',
    maxLength: 3000,
    providers: ['linkedin', 'linkedin-page'],
    style: 'professional and helpful, three to five sentences, no more than two hashtags.',
    postSettings: { post_as_images_carousel: false },
  },
  {
    key: 'x',
    label: 'X',
    time: '12:00',
    // the standard limit; an emoji counts as two
    maxLength: 280,
    providers: ['x'],
    // a post with a link costs US$0.20 to send instead of US$0.015
    style: 'one or two short sentences, at most one hashtag and no web addresses at all. Keep it under 260 characters: an emoji counts as two.',
    maxHashtags: 1,
    noLinks: true,
    postSettings: { who_can_reply_post: 'everyone' },
  },
  {
    key: 'threads',
    label: 'Threads',
    time: '19:00',
    maxLength: 500,
    providers: ['threads'],
    // Threads uses one topic tag a post
    style: 'casual and conversational, one to three short sentences, at most one hashtag. It may end with a light question to start a conversation.',
    maxHashtags: 1,
  },
  {
    key: 'bluesky',
    label: 'Bluesky',
    time: '17:30',
    maxLength: 300,
    providers: ['bluesky'],
    style: 'friendly and direct, one to three short sentences, at most two hashtags. Keep it under 280 characters.',
    maxHashtags: 2,
  },
  {
    key: 'gmb',
    label: 'Google Business Profile',
    time: '10:00',
    maxLength: 1500,
    providers: ['gmb'],
    // Google may remove posts with contact details; people use the profile's
    // Call and Website buttons instead
    style: 'a short local update for people who find the business on Google Search and Maps: two to four sentences about one service, product or detail. No hashtags, no emoji, and no phone numbers, email addresses or web addresses.',
    maxHashtags: 0,
    noLinks: true,
    noContactDetails: true,
    maxPictures: 1,
    postSettings: { topicType: 'STANDARD' },
    noVideo: true,
  },
  {
    key: 'pinterest',
    label: 'Pinterest',
    time: '20:00',
    maxLength: 500,
    providers: ['pinterest'],
    style: 'a helpful pin description: one to three sentences on what the picture is about and who it helps, using the words people would search for. No hashtags and no web addresses.',
    maxHashtags: 0,
    noLinks: true,
    needsPicture: true,
    noVideo: true,
    choose: { setting: 'board', list: 'boards', label: 'board' },
  },
  {
    key: 'tumblr',
    label: 'Tumblr',
    time: '19:30',
    // our own limit: Tumblr allows far more, but a caption stays short
    maxLength: 2000,
    providers: ['tumblr'],
    style: 'relaxed and personal, a short paragraph or two. No hashtags in the text: Tumblr has its own tags.',
    maxHashtags: 0,
  },
  {
    key: 'mastodon',
    label: 'Mastodon',
    time: '13:00',
    maxLength: 500,
    providers: ['mastodon', 'mastodon-custom'],
    style: 'warm and plain with no sales talk, two to four sentences, then two to four hashtags on the last line written in CamelCase (for example #LocalBakery), because people find posts there by hashtag.',
    maxHashtags: 4,
  },
  {
    key: 'telegram',
    label: 'Telegram',
    time: '10:30',
    // a picture's caption holds 1,024 characters, and posts carry a graphic
    maxLength: 1024,
    providers: ['telegram'],
    style: 'a short, clear update for people who follow the channel, two to four sentences, at most one emoji and no hashtags.',
    maxHashtags: 0,
  },
  {
    key: 'discord',
    label: 'Discord',
    time: '17:00',
    maxLength: 1980,
    providers: ['discord'],
    style: 'a friendly update for the community in the business’s Discord server, two to four sentences, no hashtags, and never @everyone or @here.',
    maxHashtags: 0,
    choose: { setting: 'channel', list: 'channels', label: 'Discord channel' },
  },
] as const satisfies readonly CaptionPlatformInfo[];

export type CaptionPlatform = (typeof PLATFORM_LIST)[number]['key'];

export const CAPTION_PLATFORMS: readonly (CaptionPlatformInfo & { key: CaptionPlatform })[] = PLATFORM_LIST;

export const isCaptionPlatform = (key: string): key is CaptionPlatform =>
  CAPTION_PLATFORMS.some((p) => p.key === key);

// The platform a channel type (provider identifier) posts to, if we write
// for it.
export const platformForProvider = (identifier: string) =>
  CAPTION_PLATFORMS.find((p) => p.providers.includes(identifier));

// The platforms a week is written for: as many as the plan includes, taking
// the ones the business has connected channels for first, then the rest in
// the order above. A one-platform plan with Instagram connected gets an
// Instagram week; with nothing connected yet it gets Facebook.
export const weekPlatforms = (count: number, connected: string[]): CaptionPlatform[] => {
  const has = (p: (typeof CAPTION_PLATFORMS)[number]) =>
    p.providers.some((id) => connected.includes(id));
  return [
    ...CAPTION_PLATFORMS.filter(has),
    ...CAPTION_PLATFORMS.filter((p) => !has(p)),
  ]
    .slice(0, Math.max(1, count))
    .map((p) => p.key);
};

// One post a weekday, written for each platform. Small businesses rarely keep
// up more than this, and LinkedIn is quiet at weekends.
export const POSTING_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
] as const;

export const DEFAULT_TONE = 'friendly, clear and professional';

// Approving AI posts onto real social media channels, not only Sandbox
// ones. Off unless OURS_REAL_CHANNEL_POSTS is "true".
export const isRealChannelPostsEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_REAL_CHANNEL_POSTS || '').trim().toLowerCase() === 'true';

export const captionTimezone = () =>
  process.env.OURS_DEFAULT_TIMEZONE || 'Europe/London';

// A calendar date (YYYY-MM-DD) in words, for example "Friday 27 November 2026".
export const longDate = (date: string) => dayjs(date).format('dddd D MMMM YYYY');

// The Monday after today, in the given time zone, as YYYY-MM-DD.
export const nextWeekStart = (tz: string, now: Date = new Date()) => {
  const local = dayjs(now).tz(tz);
  const daysToMonday = ((8 - local.day()) % 7) || 7;
  return local.add(daysToMonday, 'day').format('YYYY-MM-DD');
};

export const scheduledFor = (
  weekStart: string,
  dayIndex: number,
  platform: CaptionPlatform,
  tz: string
) => {
  const time = CAPTION_PLATFORMS.find((p) => p.key === platform)!.time;
  const date = dayjs(weekStart).add(dayIndex, 'day').format('YYYY-MM-DD');
  return dayjs.tz(`${date} ${time}`, 'YYYY-MM-DD HH:mm', tz).toDate();
};

// A profile claim a caption is allowed to use. Owner-entered values count too.
// Milestone 6: a UK date from our sourced calendar is a fact too, with the
// field "seasonal" and the page the date was checked against.
export const SEASONAL_FIELD = 'seasonal';
// Business learning: a fact from the owner's website or their own words, used
// only once they have confirmed it.
export const LEARNED_FIELD = 'learned';

export interface CaptionFact {
  id: string;
  field: ProfileFieldKey | typeof SEASONAL_FIELD | typeof LEARNED_FIELD;
  value: string;
  // seasonal facts only: the date's name, its day (YYYY-MM-DD) and where it
  // was checked
  label?: string;
  date?: string;
  source?: { name: string; url: string };
}

export const isSeasonalFact = (f: { field: string }) =>
  f.field === SEASONAL_FIELD;

export const isLearnedFact = (f: Pick<CaptionFact, 'field'>) =>
  f.field === LEARNED_FIELD;

// Contact and link fields are handy in captions; tone of voice is guidance,
// not a fact to state.
const NOT_A_FACT: ProfileFieldKey[] = ['toneOfVoice'];

export const factsFromProfile = (fields: ProfileFields): CaptionFact[] =>
  PROFILE_FIELDS.filter((f) => !NOT_A_FACT.includes(f.key)).flatMap((f) =>
    (fields[f.key]?.claims || []).map((c, i) => ({
      id: `${f.key}.${i}`,
      field: f.key,
      value: c.value,
    }))
  );

export const toneFromProfile = (fields: ProfileFields) =>
  fields.toneOfVoice?.claims?.[0]?.value || DEFAULT_TONE;

// Enough to write about: a name plus something the business does or offers,
// from the profile or in the owner's own answers.
export const hasEnoughToWrite = (facts: CaptionFact[]) =>
  facts.some((f) => f.field === 'businessName') &&
  facts.some((f) => f.field === 'whatTheyDo' || f.field === 'services' || isLearnedFact(f));
