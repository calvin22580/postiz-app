// OURS: photos into scheduled posts (27/12/2026). An owner sends a pile of
// photos of their work and presses one button: we group them, write a post for
// each, check it, and schedule it. Off unless OURS_PHOTO_POSTS is "true".
// Pressing the button is the owner's yes, so nothing goes out before the next
// day, everything can be undone in one go, and anything we aren't sure of (a
// face, a child, a number plate, a photo we can't make out) waits for them.
// What a batch looks like, its limits, and the rules no model decides.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import {
  CAPTION_PLATFORMS,
  CaptionFact,
  CaptionPlatform,
  platformForProvider,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { platformProblem, unsupportedDetails } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';
import type { PhotoPostsInput, PhotoPostsMaker } from '@gitroom/nestjs-libraries/ours/photo-posts/makers/photo.posts.maker';

dayjs.extend(utc);
dayjs.extend(timezone);

export const isPhotoPostsEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_PHOTO_POSTS || '').trim().toLowerCase() === 'true';

export const photoPostsModel = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_PHOTO_POSTS_MODEL || '').trim() || 'claude-opus-5-6';
export const photoPostsCheckModel = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_PHOTO_POSTS_CHECK_MODEL || '').trim() || 'claude-sonnet-5-6';

export const MAX_BATCH_PHOTOS = 20;
// before and after, and a detail or two: more is an album, not a post
export const MAX_POST_PHOTOS = 4;
export const NOTE_MAX = 500;
export const ABOUT_MAX = 300;
export const EVERY_DAYS = [1, 2, 7];

// The most the AI may cost one business in 28 days. 16 photos for two channels
// cost US$0.25 when measured (ours/docs/photo-posts.md), and a batch still
// being written counts as BATCH_USD, well above it.
export const SPEND_DAYS = 28;
export const BATCH_USD = 0.5;
export const customerMaxUsd = (env: NodeJS.ProcessEnv = process.env) => {
  const max = Number((env.OURS_PHOTO_POSTS_CUSTOMER_MAX_USD || '').trim() || 4);
  return Number.isFinite(max) && max >= 0 ? max : 4;
};

// A photo of the batch: the media library's file, and the copy its posts use
// where that had to be cropped or cleaned.
export interface BatchPhoto {
  id: string;
  path: string;
  copy?: { id: string; path: string };
  // of the file itself, as the same photo sent again is a new file to us
  sum?: string;
}

export interface BatchChannel {
  // the channel (Integration)
  id: string;
  platform: CaptionPlatform;
  // made before anything is saved, so a second try can never schedule the same
  // post twice (calendar.attempt.ts)
  saveId: string;
  // the calendar's post, once it is there
  postId: string | null;
  scheduled: boolean;
  // why the calendar refused it
  problem?: string;
}

export interface BatchPost {
  key: string;
  photos: string[];
  // by platform; emptied once scheduled, when the calendar has them
  texts: Partial<Record<CaptionPlatform, string>>;
  channels: BatchChannel[];
  // waits for the owner. question: it needs a few words from them first
  // unused: a photo we left out for a reason that needs no answer, such as a
  // near copy. The owner can still use it.
  held: { reason: string; question: boolean; unused?: boolean } | null;
  // the owner left it out, or sent its photos again
  left?: boolean;
}

export const PEOPLE = ['none', 'not-recognisable', 'face', 'child'] as const;
export const PRIVATE = ['none', 'date', 'number-plate', 'address', 'document'] as const;
export const PHOTO_USES = ['post', 'unclear', 'blurred', 'not-a-photo', 'awkward', 'duplicate'] as const;
export type PhotoPeople = (typeof PEOPLE)[number];
export type PhotoPrivate = (typeof PRIVATE)[number];
export type PhotoUse = (typeof PHOTO_USES)[number];

export interface SeenPhoto {
  photo: string;
  people: PhotoPeople;
  private: PhotoPrivate;
  // something in it could hurt somebody, such as bare wires
  unsafe?: boolean;
  // for the owner, about something wrong in the work it shows
  question?: string;
}
// What a maker returns, before any check. Photos are "1", "2" and so on, in
// the order the owner sent them.
export interface RawPhotoPosts {
  photos?: (SeenPhoto & { shows: string; use: PhotoUse; question: string })[];
  posts?: { photos?: string[]; texts?: { platform?: string; text?: string }[] }[];
}
export interface WrittenPost {
  key: string;
  photos: string[];
  texts: Partial<Record<CaptionPlatform, string>>;
}

const USE_REASONS: Record<Exclude<PhotoUse, 'post'>, string> = {
  unclear: 'What does this photo show?',
  blurred: 'This photo is too dark or blurred to post well.',
  'not-a-photo': 'This doesn’t look like a photo of your work.',
  awkward: 'This photo may not show your work at its best.',
  duplicate: 'This is nearly the same as another of your photos.',
};
const UNUSED: PhotoUse[] = ['blurred', 'not-a-photo', 'duplicate'];
const PRIVATE_REASONS: Record<Exclude<PhotoPrivate, 'none'>, string> = {
  date: 'A date or a phone’s name is printed on this photo. Are you happy to show it?',
  'number-plate': 'A number plate can be read in this photo. Are you happy to show it?',
  address: 'A house number or address can be read in this photo. Are you happy to show it?',
  document: 'Writing or a screen that may be private can be read in this photo. Are you happy to show it?',
};
export const UNSAFE_REASON = 'Something in this photo may look unsafe. Are you happy to show it?';
export const CHILD_REASON = 'A child can be seen. Only post this if their parent has said yes.';
export const FACE_REASON = 'Someone’s face can be seen. Have they said yes to being in your post?';
export const GUESS_REASON = 'We couldn’t write this one without guessing. What was the job?';
export const FILE_REASON = 'We couldn’t open this photo. Try sending it again.';
export const SMALL_REASON = 'This photo is too small to post. Send the original if you have it.';
export const ASKED_REASON = 'You asked to see each post first.';
export const USED_REASON = 'This photo is already in another of your posts.';
export const AGAIN_REASON = 'We couldn’t write this one. Please tell us again what it shows.';
export const UNSEEN_REASON = 'We couldn’t check this one for faces or private details. Are you happy to show it?';
const HAPPY = / Are you happy to show (?:it|them)\?$/;
const QUESTION_MAX = 140;
// a maker's question for the owner, or '' when it isn't one we can show
const asQuestion = (question: unknown) => {
  const q = String(question || '').trim();
  return q.endsWith('?') && q.length <= QUESTION_MAX ? q : '';
};

const mostCautious = <T extends string>(order: readonly T[], values: (T | undefined)[]) =>
  values.reduce<T>((most, v) => (v && order.indexOf(v) > order.indexOf(most) ? v : most), order[0]);

// "1", however the maker wrote it ("Photo 1")
const photoNumber = (photo: unknown) => String(photo ?? '').match(/\d+/)?.[0] || '';

// What the owner was asked about these photos before, and what they said.
export interface Answered {
  asked: string;
  note: string;
}
const SAYS_NO = /\b(?:no|not|never|nobody|don[’']?t|isn[’']?t|haven[’']?t|hasn[’']?t)\b/i;
const SAYS_YES = /^\W*(?:yes|yeah|yep|(?:it|that)[’']?s me|me\b)/i;
const SAYS_HAPPY = /\b(?:happy|fine|ok|okay) (?:to|for you to) (?:show|post|use|share)\b/i;

const withoutQuestions = (reason: string) =>
  reason.split(/(?<=[.?]) /).filter((sentence) => !sentence.endsWith('?')).join(' ');

// Has the owner already said yes to this? To what they were told about, to a
// face when they were asked whether it is them, and to all but a child when
// they say they are happy to show it.
const saidYes = (reason: string, { asked, note }: Answered) => {
  const person = reason === CHILD_REASON || reason === FACE_REASON;
  if (SAYS_NO.test(note) && person) return false;
  if (asked.includes(withoutQuestions(reason) || reason)) return true;
  if (SAYS_NO.test(note) || reason === CHILD_REASON) return false;
  return SAYS_HAPPY.test(note) || (reason === FACE_REASON && /\bis (?:this|that|it) you\b/i.test(asked) && SAYS_YES.test(note));
};

// Why a post waits for the owner, from what the writer and then the checker
// saw in its photos: the most cautious reading wins, everything they saw is
// named, and a photo that either of them said nothing about, or nothing we
// know, waits too.
export const holdFor = (photos: string[], looks: SeenPhoto[][], askPeople: boolean, answered?: Answered) => {
  const read = looks.map((seen) =>
    seen.filter((s) => photos.includes(photoNumber(s?.photo)) && PEOPLE.includes(s.people) && PRIVATE.includes(s.private))
  );
  const about = read.flat();
  const found: string[] = [];
  const people = mostCautious(PEOPLE, about.map((s) => s.people));
  if (people === 'child') found.push(CHILD_REASON);
  if (people === 'face' && askPeople) found.push(FACE_REASON);
  const secret = mostCautious(PRIVATE, about.map((s) => s.private));
  if (secret !== 'none') found.push(PRIVATE_REASONS[secret]);
  // what is unsafe comes before a torn finish
  const unsafe = about.filter((s) => s.unsafe === true);
  const doubt = [...unsafe, ...about].map((s) => asQuestion(s.question)).find(Boolean);
  if (doubt || unsafe.length) found.push(doubt || UNSAFE_REASON);
  const reasons = answered ? found.filter((r) => !saidYes(r, answered)) : found;
  // One yes covers all of it, so the owner reads all of it, and is asked once
  // whether they are happy to show it.
  if (reasons.length) return reasons.map((r, n) => (n < reasons.length - 1 ? r.replace(HAPPY, '') : r)).join(' ');
  return read.every((seen) => photos.every((p) => seen.some((s) => photoNumber(s.photo) === p))) ? null : UNSEEN_REASON;
};

// What an owner should know about a photo before they answer another question
// about it: "A number plate can be read in this photo."
export const alsoSeen = (photo: string, looks: SeenPhoto[][], askPeople: boolean) => {
  const noQuestions = looks.map((seen) => seen.map((s) => ({ ...s, question: '' })));
  const reason = holdFor([photo], noQuestions, askPeople);
  if (!reason || reason === UNSEEN_REASON) return '';
  return withoutQuestions(reason);
};

// The channels a post could go to. The Sandbox takes any platform's post.
export const platformOfChannel = (identifier: string) =>
  identifier === SANDBOX_IDENTIFIER ? CAPTION_PLATFORMS[0] : platformForProvider(identifier);

// Prices and claims in words, which the check of the weekly posts leaves to
// its model: these posts go out unread.
const WORDED_CLAIM =
  /\b(?:half[- ]price|per ?cent|pounds off|(?:hundred|thousand) pounds|warrant(?:y|ies)|lifetime|gas safe|registered|approved|(?:two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|hundred) years?)\b/g;

// What is wrong with a post's words, or '' when they can go out.
export const textProblem = (platform: CaptionPlatform, text: string, facts: Pick<CaptionFact, 'value'>[]) => {
  const broken = platformProblem(platform, text);
  const known = facts.map((f) => f.value).join('\n').toLowerCase();
  const worded = (text.toLowerCase().match(WORDED_CLAIM) || []).filter((claim) => !known.includes(claim));
  const unsupported = [...unsupportedDetails(text, facts), ...worded];
  return broken || (unsupported.length ? `not in the facts: ${unsupported.join(', ')}` : '');
};

// The maker's answer as posts: each photo in one post at most, none lost, and
// none that couldn't be opened.
export const readPosts = (raw: RawPhotoPosts, count: number, platforms: CaptionPlatform[], unopened: string[] = []) => {
  const names = Array.from({ length: count }, (_, i) => String(i + 1));
  const about = new Map((raw?.photos || []).map((p) => [photoNumber(p?.photo), p]));
  const used = new Set<string>();
  const written: WrittenPost[] = [];
  for (const post of raw?.posts || []) {
    const photos = (post?.photos || [])
      .map(photoNumber)
      .filter((p, i, all) => names.includes(p) && !unopened.includes(p) && all.indexOf(p) === i && !used.has(p))
      .filter((p) => (about.get(p)?.use || 'post') === 'post')
      .slice(0, MAX_POST_PHOTOS);
    if (!photos.length) continue;
    photos.forEach((p) => used.add(p));
    const texts: WrittenPost['texts'] = {};
    for (const t of post?.texts || []) {
      const platform = platforms.find((p) => p === t?.platform);
      if (platform && !texts[platform]) texts[platform] = String(t?.text || '').trim();
    }
    written.push({ key: `p${written.length + 1}`, photos, texts });
  }
  const left = names
    .filter((p) => !used.has(p))
    .map((p) => {
      const seen = about.get(p);
      const use = seen && seen.use !== 'post' && USE_REASONS[seen.use] ? seen.use : 'unclear';
      const question = use === 'unclear' || use === 'awkward' ? asQuestion(seen?.question) : '';
      return { photo: p, reason: question || USE_REASONS[use], unused: UNUSED.includes(use) };
    });
  return { written, left };
};

// The posts for some photos: written, checked by the second model, and passed
// by our own rules. Both the app and the free page before sign-up
// (ours/three-posts) come through here, so neither can show words or a photo
// the other would have stopped. problems: why a photo couldn't be opened, in
// the photos' order.
export const postsFromPhotos = async (
  maker: Pick<PhotoPostsMaker, 'write' | 'check'>,
  input: PhotoPostsInput,
  { askPeople, answered, problems = [], leftOut }: {
    askPeople: boolean;
    // photos sent again: what the owner was asked about them, and said
    answered?: Answered;
    problems?: (string | undefined)[];
    // a post our own rules took out, for the log
    leftOut?: (key: string, platform: CaptionPlatform, problem: string) => void;
  }
) => {
  const { photos, platforms, facts } = input;
  // with no photo it could open there is nothing to ask, or pay, for
  const raw = photos.some(Boolean) ? (await maker.write(input)).raw : {};
  const { written, left } = readPosts(
    raw, photos.length, platforms, photos.flatMap((photo, i) => (photo ? [] : [String(i + 1)]))
  );
  const problemsIn = (texts: typeof written) =>
    texts.flatMap((post) =>
      platforms.flatMap((platform) => {
        const problem = textProblem(platform, post.texts[platform] || '', facts);
        return problem ? [{ key: post.key, platform, problem }] : [];
      })
    );
  const looks: SeenPhoto[][] = [raw.photos || []];
  if (written.length) {
    const { checked } = await maker.check(input, written, problemsIn(written));
    looks.push(checked.photos || []);
    // only words the checker passed go out: one it left out isn't passed
    for (const post of written) {
      for (const platform of platforms) {
        const passed = (checked.texts || []).find((t) => t.key === post.key && t.platform === platform && t.ok);
        post.texts[platform] = String(passed?.text || '').trim();
      }
    }
    for (const { key, platform, problem } of problemsIn(written)) {
      delete written.find((p) => p.key === key)!.texts[platform];
      leftOut?.(key, platform, problem);
    }
  }
  return {
    // reason: why it waits for the owner. guess: there are no words to show
    posts: written.map((post) => {
      const guess = !Object.keys(post.texts).length;
      return { ...post, guess, reason: guess ? GUESS_REASON : holdFor(post.photos, looks, askPeople, answered) };
    }),
    left: left.map(({ photo, reason, unused }) => {
      const problem = problems[Number(photo) - 1];
      // photos sent again are ones the owner wants to use
      const quiet = unused && !problem && !input.again;
      const also = problem || quiet ? '' : alsoSeen(photo, looks, askPeople);
      return { photo, reason: problem || [also, reason].filter(Boolean).join(' '), unused: quiet };
    }),
  };
};

// The days, months and times in the owner's note that no post has, so that the
// screen can say so: "Tuesday" when none of them mentions the Tuesday quiz.
const TIME_WORDS =
  /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|april|june|july|august|september|october|november|december|christmas|boxing day|easter|halloween|bank holiday|new year['’]?s(?: eve| day)?|(?:mother|father|valentine)['’]?s day|\d{1,2}(?:[:.]\d{2})? ?(?:am|pm)|\d{1,2}:\d{2})\b/gi;
const squash = (s: string) => s.toLowerCase().replace(/[\s'’]+/g, '');
// "Tuesdays" is Tuesday too
export const unsaid = (note: string | null, texts: string[]) => {
  const found = (note || '').replace(/(day)s\b/gi, '$1').match(TIME_WORDS) || [];
  const said = squash(texts.join(' '));
  const missing = found.filter((word, i) => !said.includes(squash(word)) && found.findIndex((w) => squash(w) === squash(word)) === i);
  return missing.map((word) => (/^\d/.test(word) ? word : word.toLowerCase().replace(/(^| )[a-z]/g, (letter) => letter.toUpperCase())));
};

// The next free days for posts, a post a day at most and never before
// tomorrow, a day being one no chosen channel has anything waiting on yet.
// after: the last day a post from here is already on, so that these keep the
// pace the owner chose.
export const freeDays = (
  count: number, everyDays: number, busy: Set<string>, tz: string, now: Date = new Date(), after?: string
) => {
  const days: string[] = [];
  const today = dayjs(now).tz(tz).format('YYYY-MM-DD');
  let ahead = after && everyDays > 1 ? Math.max(1, dayjs(after).diff(today, 'day') + everyDays) : 1;
  while (days.length < count) {
    const day = dayjs(today).add(ahead, 'day').format('YYYY-MM-DD');
    // a year of busy days is a business that posts daily anyway
    const free = !busy.has(day) || ahead > 365 * everyDays;
    if (free) days.push(day);
    ahead += free ? everyDays : 1;
  }
  return days;
};

export const goesOutAt = (day: string, platform: CaptionPlatform, tz: string) =>
  dayjs.tz(`${day} ${CAPTION_PLATFORMS.find((p) => p.key === platform)!.time}`, 'YYYY-MM-DD HH:mm', tz).toDate();

export const dayIn = (date: Date, tz: string) => dayjs(date).tz(tz).format('YYYY-MM-DD');

export const isTimezone = (tz: string) => {
  try {
    return !!new Intl.DateTimeFormat('en-GB', { timeZone: tz });
  } catch {
    return false;
  }
};
