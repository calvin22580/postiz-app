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
// what the owner is asked at the end of it, at most, and what is shown as
// waiting for them
export const MONTH_QUESTIONS = 5;
export const MONTH_HELD = 8;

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
    style: 'one line under the video that somebody would really say, and that makes the video’s own point to people who haven’t played it: what it is about and why it matters. Never a title for it, and never a fact about something else. Then up to three hashtags.',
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

// How a post is built. People tire of a page where every post is built the same
// way, so the plan sets a mix and the checks count it.
export const MONTH_SHAPES = [
  { key: 'line', hint: 'one line and nothing after it, except hashtags where the channel uses them' },
  { key: 'plain', hint: 'a plain statement or two, said flat, the way you would tell a customer' },
  { key: 'tip', hint: 'one named problem and what to do about it' },
  { key: 'list', hint: 'a short list with no wrapping round it' },
  { key: 'steps', hint: 'how something is done, in order' },
  { key: 'notice', hint: 'news or a date, like a note in the window' },
  { key: 'opinion', hint: 'something small in the trade or in daily life that people like to argue about, with both sides; the business takes one only when the facts say which' },
  { key: 'question', hint: 'a question people really want to answer, with little else' },
  { key: 'closer', hint: 'a close look at one thing here: an object, a place, a part of the job' },
] as const;

export type MonthShape = (typeof MONTH_SHAPES)[number]['key'];

// When an idea goes out. The planner picks one that suits it: a post that asks
// people to ring goes out while somebody is there to answer.
export const MONTH_TIMES = [
  { key: 'morning', time: '08:10', hint: 'people on their way out' },
  { key: 'midday', time: '12:15', hint: 'a quick look at lunch' },
  { key: 'teatime', time: '17:20', hint: 'home, or nearly' },
  { key: 'evening', time: '19:40', hint: 'on the sofa' },
] as const;

export type MonthTime = (typeof MONTH_TIMES)[number]['key'];

// Why people follow a business, which settles how much its posts say. The
// planner decides from its facts and its earlier posts.
export const MONTH_FOLLOWED = [
  { key: 'help', hint: 'they want a thing done, made, fixed, taught, booked or bought, so they stop for what to do, what it costs, what is on and how to get it. Most small businesses are this' },
  { key: 'company', hint: 'they would follow it if they never bought a thing, for the joke, the thought or the odd fact, or because they love the brand for itself. Its own posts are mostly that already, even the ones that name a product' },
] as const;

export type MonthFollowed = (typeof MONTH_FOLLOWED)[number]['key'];

// text: words only. picture: one card, or the owner's own photo. video:
// scenes, each a card or a photo (month.card.ts draws both).
export const MONTH_FORMATS = ['text', 'picture', 'video'] as const;
export type MonthFormat = (typeof MONTH_FORMATS)[number];

// One of the owner's own photos, and what someone looking at it can see. It
// supports nothing beyond that.
export interface MonthPhoto {
  id: string;
  shows: string;
  // the first day a post may use it, when it came with the owner's news
  trueFrom?: string;
}

// One of the business's own earlier posts, for how it sounds and never as a
// fact, with the channel it came from when that is known.
export interface MonthPastPost {
  text: string;
  platform?: MonthPlatform;
}

// A post the owner turned down before, and what was wrong with it.
export interface MonthRefusal {
  text: string;
  why: string;
}

// What was left out of a month because something is missing, and what the owner
// has to say or send before it can go out.
export interface MonthHeld {
  what: string;
  needs: string;
}

// Something the business has said about itself, or a UK date. The same shape
// as a caption's fact, but the field may also be one of the categories the
// website reader uses.
export interface MonthFact extends Omit<CaptionFact, 'field'> {
  field: string;
  // the last day it is true (an offer, an event), YYYY-MM-DD
  trueUntil?: string;
  // the first day a post may use it (news the owner sends during the month)
  trueFrom?: string;
}

// A drawing's canvas, and the colours it may name: the business's own colour
// is only known when a card is drawn.
export const ART_SIZE = 400;
export const ART_COLOURS = ['ink', 'brand', 'soft', 'white', 'accent'] as const;

// One drawn card: a post's picture, or a scene of a video.
export interface MonthCard {
  // the line people read first
  words: string;
  // a short list under it, when it needs one
  points: string[];
  // the list is in order, so its lines are numbered
  ordered: boolean;
  // what the small drawing on it shows; empty for words alone
  art: string;
  // the owner's photo to use instead of a drawing; empty for none
  photoId: string;
}

export interface MonthScene extends MonthCard {
  seconds: number;
}

export interface MonthPost {
  platform: MonthPlatform;
  text: string;
  factIds: string[];
  // when it goes out, for a post the owner may have moved in the calendar;
  // otherwise that is its idea's day and time
  goesOut?: string;
}

export interface MonthIdea {
  // stable within a month: i01, i02…
  id: string;
  // days after the month's first Monday, from 0
  day: number;
  kind: MonthKind;
  shape: MonthShape;
  time: MonthTime;
  // which of the business's earlier posts it is typed like, from 1; 0 for none
  like: number;
  title: string;
  // what the idea says and why this customer would care
  angle: string;
  // what a reader can use, answer, book or look forward to, in a few words;
  // empty when it is only good company
  gives: string;
  format: MonthFormat;
  // the channels it goes to: all that take its format and where it is good in
  // its own right, or one for something small that is told once
  platforms: MonthPlatform[];
  factIds: string[];
  // general advice the idea gives, for the owner to check; empty when none
  advice: string;
  // what its posts say that came from neither the business nor that advice,
  // for the owner to check (withOutside); none until the Checker has read it
  added?: string[];
  // a photo that would make it better. Never needed: the post works without
  photoWish: string;
  // a picture idea's card; null for the other formats
  picture: MonthCard | null;
  scenes: MonthScene[];
  posts: MonthPost[];
}

export interface Month {
  followedFor: MonthFollowed;
  // how the business sounds, worked out once and used for every post
  voice: string[];
  ideas: MonthIdea[];
  // the drawings its cards name, as SVG (month.card.ts rebuilds it safely)
  drawings: { shows: string; svg: string }[];
  // what is waiting for the owner, shown next to the month
  held: MonthHeld[];
  // things only the owner knows that would make the next month better
  questions: string[];
}

// Something the owner tells us once the month is written: one line, and what
// it changed. The idea written from it, if any, has the same id.
export interface MonthNews {
  id: string;
  text: string;
  // when they told us (an ISO time)
  at: string;
  status: 'WRITING' | 'READY' | 'FAILED';
  errorMessage: string | null;
  // what is missing before it can be a post, for the owner to answer
  needs: string;
  // it was for us alone (a bad week, a customer's business), so whoever writes
  // the next month never hears of it
  forUs?: boolean;
  // the last day it holds (YYYY-MM-DD), so a later month doesn't use it after
  // that; empty when it has none, or nobody could say
  trueUntil?: string;
  // the posts it makes wrong, by piece, as they stood when we checked them
  clashes: MonthClash[];
  checkedAt?: string;
  // for a closure told under "What we've learned": which one, and its last day
  closure?: string;
}

export interface MonthClash {
  key: string;
  why: string;
  // the month the post is in, when it isn't the one the news was told in
  monthStart?: string;
  // for a post that was approved: whether we took it off the calendar
  off?: boolean;
  // and when it was going out then: moved since, the owner has dealt with it
  goesOut?: string;
  // its words then, when they were already the owner's own from the calendar:
  // only other words since are about this
  words?: string;
  // the owner changed it while we were checking, without knowing this, so it
  // is still on the calendar
  kept?: boolean;
  // it had gone out before we could
  gone?: boolean;
}

// how long one piece of news may be, and how many one month takes: each is
// paid for
export const MONTH_NEWS_LENGTH = 600;
export const MONTH_NEWS = 12;

export const dateOfDay = (from: string, day: number) =>
  dayjs(from).add(day, 'day').format('YYYY-MM-DD');
// The other way round. Two plain dates, so a change of the clocks between them
// doesn't cost a day.
export const dayOfDate = (from: string, date: string) => dayjs(date).diff(dayjs(from), 'day');

// In a free trial that comes with a month, the owner can approve its first
// week. The rest is written and waits for the paid plan.
export const trialApprovesTo = (monthStart: string) => dateOfDay(monthStart, 6);
// Also just after the trial: its first payment is taken up to an hour later,
// and the plan reads as paid until one fails (ours/docs/autumn-billing.md).
const FIRST_PAYMENT_HOURS = 2;
export const firstWeekOnly = ({ status, row }: { status: string; row?: { trialEndsAt?: Date | null } }, now: Date = new Date()) =>
  status === 'trial' ||
  (status === 'active' && !!row?.trialEndsAt && row.trialEndsAt <= now && dayjs(now).diff(row.trialEndsAt, 'hour', true) < FIRST_PAYMENT_HOURS);
// Whether the plan was last read before that payment, so it can't say that one
// failed.
export const readBeforePayment = (row?: { trialEndsAt: Date | null; syncedAt: Date | null } | null) =>
  !!row?.trialEndsAt && !!row.syncedAt && dayjs(row.syncedAt).diff(row.trialEndsAt, 'hour', true) < FIRST_PAYMENT_HOURS;

// A number for one business and one choice, the same every time it is asked.
// Pages written by the same hand give themselves away side by side, so what
// can differ from one business to the next is picked by this.
const pick = (business: string, choice: string, below: number) => {
  let seed = 2166136261;
  for (const c of `${business}:${choice}`) {
    seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  }
  seed = Math.imul(seed ^ (seed >>> 15), 2246822507);
  return ((seed ^ (seed >>> 13)) >>> 0) % below;
};

const later = (time: string, minutes: number) => dayjs(`2027-01-01T${time}`).add(minutes, 'minute').format('HH:mm');

// The four times of day, as this business keeps them: each up to 40 minutes
// before or after the time above.
export const timesFor = (business: string) =>
  MONTH_TIMES.map((t) => ({ ...t, time: later(t.time, pick(business, t.key, 81) - 40) }));

// The minute a post goes out: a little different every day and on every
// channel, because nobody posts at 17:30 sharp every time.
export const timeOfPost = (idea: Pick<MonthIdea, 'day' | 'time'>, platform: MonthPlatform, business: string) =>
  later(
    timesFor(business).find((t) => t.key === idea.time)!.time,
    (idea.day * 7 + MONTH_PLATFORMS.findIndex((p) => p.key === platform) * 3) % 20
  );

const typed = (s: string) => s.toLowerCase().replace(/’/g, "'");

// The UK dates a business is given. Every page says the same thing on a
// shopping day or a national day, so each business gets about a third of
// those, and any that its own facts name.
export const datesFor = <T extends { id: string; name: string; kind: string }>(business: string, dates: T[], facts: Pick<MonthFact, 'value'>[]) =>
  dates.filter(
    (d) =>
      !['shopping', 'national-day'].includes(d.kind) ||
      facts.some((f) => typed(f.value).includes(typed(d.name))) ||
      !pick(business, d.id, 3)
  );

// The channels an idea is posted to: a video-only channel takes only videos,
// some take none, and a post of words alone can't go where a picture is needed.
export const platformsFor = (format: MonthFormat, platforms: readonly MonthPlatform[]) =>
  platforms.filter((p) => {
    const info = monthPlatform(p);
    if (format === 'video') return !info?.noVideo;
    return !info?.videoOnly && !(format === 'text' && info?.needsPicture);
  });

// All of them when nothing else could go out.
export const videosFor = (platforms: readonly MonthPlatform[]) => {
  if (!platformsFor('video', platforms).length) return 0;
  const videoOnly = platforms.filter((p) => monthPlatform(p)?.videoOnly).length;
  return !videoOnly ? MONTH_VIDEOS : videoOnly < platforms.length ? MONTH_VIDEOS_WITH_VIDEO_CHANNEL : MONTH_IDEAS;
};

// The cards of an idea, and every drawing the month's cards name.
export const cardsOf = (idea: MonthIdea): MonthCard[] => [...(idea.picture ? [idea.picture] : []), ...idea.scenes];
export const drawingsNamed = (month: Pick<Month, 'ideas'>) => [
  ...new Set(month.ideas.flatMap(cardsOf).filter((c) => c.art && !c.photoId).map((c) => c.art)),
];

// "i03:facebook", "i03:picture" or "i03:video": one piece of wording, the way
// the checks, the editor and the owner's screen all point at it.
export const PICTURE_KEY = 'picture';
export const VIDEO_KEY = 'video';
export const pieceKey = (idea: Pick<MonthIdea, 'id'>, part: string) => `${idea.id}:${part}`;
