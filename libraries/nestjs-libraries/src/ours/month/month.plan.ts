// OURS: what a hands-off month looks like: how long it is, the kinds of idea
// it mixes, the channels it can be written for (the weekly captions'
// platforms, plus the ones that only take video), and the shape every month
// maker returns. ours/docs/hands-off-month.md describes the whole feature.
import dayjs from 'dayjs';
import {
  CAPTION_PLATFORMS,
  CaptionFact,
  CaptionPlatform,
  CaptionPlatformInfo,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';

// Four whole weeks, from a Monday, so months follow each other without gaps.
export const MONTH_DAYS = 28;
export const MONTH_IDEAS = 14;
// how many of them are videos: more when a channel takes nothing else
export const MONTH_VIDEOS = 3;
export const MONTH_VIDEOS_WITH_VIDEO_CHANNEL = 6;
export const MONTH_MAX_PLATFORMS = 3;

// Off unless OURS_MONTH is "true".
export const isMonthEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_MONTH || '').trim().toLowerCase() === 'true';

// Channels that take only video. Their entries follow the weekly captions'
// platform list, so the same length, hashtag and link rules apply.
const VIDEO_PLATFORM_LIST = [
  {
    key: 'tiktok',
    label: 'TikTok',
    time: '18:00',
    maxLength: 2200,
    providers: ['tiktok'],
    style: 'the words under the video: one or two short sentences that add something the video doesn’t say, then up to three hashtags.',
    maxHashtags: 5,
    noLinks: true,
  },
  {
    key: 'youtube',
    label: 'YouTube Shorts',
    time: '17:00',
    // the title of the Short
    maxLength: 100,
    providers: ['youtube'],
    style: 'the title of the Short: one plain line that says what the viewer will see or learn, at most 90 characters, no hashtags.',
    maxHashtags: 0,
    noLinks: true,
  },
] as const satisfies readonly CaptionPlatformInfo[];

export type MonthPlatform = CaptionPlatform | (typeof VIDEO_PLATFORM_LIST)[number]['key'];

export const MONTH_PLATFORMS: readonly (CaptionPlatformInfo & {
  key: MonthPlatform;
  videoOnly: boolean;
})[] = [
  ...CAPTION_PLATFORMS.map((p) => ({ ...p, videoOnly: false })),
  ...VIDEO_PLATFORM_LIST.map((p) => ({ ...p, videoOnly: true })),
];

export const monthPlatform = (key: string) => MONTH_PLATFORMS.find((p) => p.key === key);

// What an idea is for. The planner mixes them; the hint is all it is told.
export const MONTH_KINDS = [
  { key: 'useful', label: 'Useful', hint: 'advice the customer can use today, whether or not they ever buy' },
  { key: 'service', label: 'What we do', hint: 'one thing the business does or sells, from the customer’s side of it' },
  { key: 'how', label: 'How it works', hint: 'what happens, how to order or book, what to expect' },
  { key: 'answer', label: 'Answers', hint: 'a question customers really ask, or something people get wrong' },
  { key: 'people', label: 'People and place', hint: 'who is behind it, or the place it belongs to, as far as the facts go' },
  { key: 'chat', label: 'Conversation', hint: 'something light that is easy and fun to reply to' },
  { key: 'date', label: 'Dates', hint: 'a UK date or the time of year, where it fits naturally' },
  { key: 'invite', label: 'Invitation', hint: 'a plain reason to visit, book, call or order now' },
] as const;

export type MonthKind = (typeof MONTH_KINDS)[number]['key'];

// text: words only. picture: one picture, which is a drawn card with
// pictureWords on it unless the owner has a photo. video: the scenes, made
// from the owner's photos or drawn cards.
export const MONTH_FORMATS = ['text', 'picture', 'video'] as const;
export type MonthFormat = (typeof MONTH_FORMATS)[number];

// Something the business has said about itself, or a UK date. The same shape
// as a caption's fact, but the field may also be one of the categories the
// website reader uses.
export interface MonthFact extends Omit<CaptionFact, 'field'> {
  field: string;
}

export interface MonthScene {
  seconds: number;
  // what is on screen
  shows: string;
  // the words over it, readable with the sound off
  words: string;
}

export interface MonthPost {
  platform: MonthPlatform;
  text: string;
  factIds: string[];
}

export interface MonthIdea {
  // stable within a month: i01, i02…
  id: string;
  // days after the month's first Monday, from 0
  day: number;
  kind: MonthKind;
  title: string;
  // what the idea says and why this customer would care
  angle: string;
  format: MonthFormat;
  factIds: string[];
  // general advice the idea gives, for the owner to check; empty when none
  advice: string;
  // a photo that would make it better. Never needed: the post works without
  photoWish: string;
  // what the picture shows, and the words drawn on it
  picture: string;
  pictureWords: string;
  scenes: MonthScene[];
  posts: MonthPost[];
}

export interface Month {
  // how the business sounds, worked out once and used for every post
  voice: string[];
  ideas: MonthIdea[];
  // things only the owner knows that would make the next month better
  questions: string[];
}

export const dateOfDay = (from: string, day: number) =>
  dayjs(from).add(day, 'day').format('YYYY-MM-DD');

// The channels an idea is posted to: a video-only channel takes only videos.
export const platformsFor = (format: MonthFormat, platforms: readonly MonthPlatform[]) =>
  platforms.filter((p) => format === 'video' || !monthPlatform(p)?.videoOnly);

export const videosFor = (platforms: readonly MonthPlatform[]) =>
  platforms.some((p) => monthPlatform(p)?.videoOnly) ? MONTH_VIDEOS_WITH_VIDEO_CHANNEL : MONTH_VIDEOS;

// "i03:facebook", "i03:picture" or "i03:video": one piece of wording, the way
// the checks, the editor and the owner's screen all point at it.
export const PICTURE_KEY = 'picture';
export const VIDEO_KEY = 'video';
export const pieceKey = (idea: Pick<MonthIdea, 'id'>, part: string) => `${idea.id}:${part}`;
