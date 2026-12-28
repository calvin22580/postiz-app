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

export const USE_REASONS: Record<Exclude<PhotoUse, 'post'>, string> = {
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
const NAMED = [...Object.values(PRIVATE_REASONS), UNSAFE_REASON];
export const CHILD_REASON = 'A child can be seen. Only post this if their parent has said yes.';
export const FACE_REASON = 'Someone’s face can be seen. Have they said yes to being in your post?';
export const GUESS_REASON = 'We couldn’t write this one without guessing. What was the job?';
export const FILE_REASON = 'We couldn’t open this photo. Try sending it again.';
export const SMALL_REASON = 'This photo is too small to post. Send the original if you have it.';
export const ASKED_REASON = 'You asked to see each post first.';
export const USED_REASON = 'This photo is already in another of your posts.';
export const UNSURE_REASON = 'We weren’t sure you want this one posted, so it waits for you.';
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
  // the last question first
  asked: string[];
  note: string;
}
// Any "no", any "yes, but", or anything they still wait for, is a no: we can't
// cover up part of a photo, and one press too many is better than one photo
// too many.
const SAYS_NO = new RegExp(
  [
    /\b(?:no|nope|nah|not|never|nobody|none|cannot|without|until|unless|waiting|wait|wish|hope|think|unsure|refus\w*|declin\w*|blur\w*|hid(?:e|den)|prefer|but|if|once|maybe|ask|asking)\b/,
    /\b(?:as|so) long as\b|\bcheck with\b|\b(?:when|after) (?:i|we|you|he|she|they|that|asking)\b|\b(?:me|him|her|them|it|that) first\b|\?/,
    /\b(?:do|does|did|ca|wo|is|are|was|were|has|have|had|should|could|would|must)n[’']?t\b/,
    /[’']d rather\b|\b(?:need|have|got|going) to ask\b|[’']s private\b/,
    /\b(?:cut|take|leave|keep|black(?:ed)?) (?:[a-z’' ]{1,25} )?(?:up|out|off)\b|\b(?:cover|crop|mask|pixel|obscur|remov)\w*/,
  ].map((r) => r.source).join('|'),
  'i'
);
const NO_PROBLEM = /\bno (?:problem|worries)\b/gi;
const saysNo = (note: string) => SAYS_NO.test(note.replace(NO_PROBLEM, ''));
// The answer to "What does this photo show?" is a description, where many of
// those words mean something else: "removed the old boiler", "covered decking".
// Any "no" still keeps the post waiting, as one press too many is better, but
// not "No-dig driveway" or "no mess".
const LEAVE_IT = new RegExp(
  [
    /\b(?:no+|nope|nah|not|never|none|nothing|nevermind|cannot|until|unless|mistake|refus\w*|exclude)\b(?!-)|n[’']t\b|\b(?:do|does|did|ca|wo|is|are|was|has|have|should|would)nt\b|\?/,
    /^(?:please |sorry |just |oh |ok |yes |lets? |actually )*(?:private|personal|bin|skip|delete|remove|ignore|leave|forget|cancel|stop|wait|later|wrong|pass|dunno|idk|unsure|maybe)(?: (?:it|this|that|these|them|the|one|ones|photo|picture|post|out|off|please|thanks|thank|you|sorry|for|now))*$/,
    /\b(?:leave|take|keep|skip|bin|delete|remove|ignore|forget) (?:it|this|that)(?: (?:one|photo|picture))?(?: (?:out|off|private|back)\b.*)?$/,
    /\bwrong (?:one|photo|picture)\b|[’']d rather\b|[’']s private\b|\b(?:blur|pixelate|crop|hide|cover) (?:it|out|him|her|them|his|the (?:face|plate|number))\b/,
    /^ask [a-z’' ]+$|\b(?:ask|check with) (?:me|him|her|them|the|his|my|our)\b/,
  ].map((r) => r.source).join('|'),
  'i'
);
const saysLeaveIt = (note: string) =>
  note.replace(/\bno (?:problem|worries|mess|fuss|gaps|leaks)\b/gi, '').split(/[,.;!\n]/).some((part) => LEAVE_IT.test(part.replace(/\s+/g, ' ').trim()));
const SAYS_HAPPY = /\b(?:happy|fine|ok|okay) (?:to|for (?:you|us) to) (?:show|post|use|share)\b/i;
// A person or something private takes a plain yes and nothing else, as there is
// no end to the ways of saying "yes, but hide it".
const YES = /^(?:(?:yes |yeah )?(?:go ahead|go for it|post it|(?:that|it)[’']?s (?:fine|ok|okay))|yes|yeah|yep|yes please|sure|of course|ok|okay|fine|all good|👍|no (?:problem|worries))$/u;
const HAPPY_TO = /^(?:(?:yes|yeah) )?(?:(?:i|we)(?:[’']m|[’']re| am| are) )?(?:very |quite |all )?(?:happy|fine|ok|okay) (?:to|for (?:you|us) to) (?:show|post|use|share)(?: (?:it|this|that|them|these|him|her|me|us|(?:the|this|that) (?:photo|picture|post)))?$/;
// Who said so is a closed list too: "neither parent agreed" is no yes.
const saidSo = (who: string) =>
  new RegExp(
    `^(?:(?:yes|yeah) )?(?:${who})(?: (?:has|have)|[’']s|[’']ve)?(?: (?:both|all))? (?:sa(?:id|ys?) (?:yes|ok|okay|(?:it|that)[’']?s (?:ok|okay|fine))|agreed(?: to (?:it|this|that|(?:be|being) in (?:it|the (?:photo|picture|post))))?|(?:gave|given) (?:us |me )?(?:their |his |her )?permission)$|^(?:(?:yes|yeah) )?(?:${who})(?:[’']s|[’']re| is| are)(?: (?:both|all|very|quite))? (?:happy|fine|ok|okay) to be in (?:it|the (?:photo|picture|post))$`
  );
const PARENTS = '(?:(?:her|his|their|the|both) )?(?:mum|mom|mam|dad|mother|father|parents?|guardian)';
const PARENT_SAID = saidSo(PARENTS);
const THEY_SAID = saidSo(`${PARENTS}|they|he|she|(?:(?:the|my|our|her|his|their) )?(?:customers?|clients?|owners?|homeowners?|couple|family|team|staff)|(?:mr|mrs|ms|miss|dr) [a-z’'-]+`);
const OUR_VAN = /^(?:(?:yes|yeah) )?(?:it|that)[’']?s (?:my|our)(?: own)? (?:van|car|truck|lorry)$/;
const MY_CHILD = /^(?:(?:yes|yeah) )?(?:(?:it|that|she|he)[’']?s )?my (?:own )?(?:son|daughter|child|kid|boy|girl)$/;
const ITS_ME = /^(?:(?:yes|yeah) )?(?:(?:it|that)[’']?s )?me(?: at work)?$/;
const saysOnly = (note: string, ways: RegExp[]) => {
  const parts = note.toLowerCase().split(/[,.;!\n]| and /).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return parts.length > 0 && parts.every((p) => ways.some((way) => way.test(p)));
};

const withoutQuestions = (reason: string) =>
  reason.split(/(?<=[.?]) /).filter((sentence) => !sentence.endsWith('?')).join(' ');

// Has the owner already said yes to this? Never from words that say nothing
// about it: their post waits, finished, for one press. A question they were
// asked in the same words is answered. A person or something private needs a
// yes from an owner we had told about it, and for a person one that is about
// them: "yes" answers "Is this a cake?" too.
const saidYes = (reason: string, { asked: [asked = ''], note }: Answered) => {
  if (saysNo(note)) return false;
  const told = asked.includes(withoutQuestions(reason) || reason);
  if (reason === CHILD_REASON || reason === FACE_REASON) {
    const isIt = reason === FACE_REASON && /\bis (?:this|that|it) you\b/i.test(asked);
    if (isIt && saysOnly(note, [YES, ITS_ME])) return true;
    const ways = reason === CHILD_REASON ? [PARENT_SAID, MY_CHILD] : [THEY_SAID, ITS_ME];
    return told && !saysOnly(note, [YES, MY_CHILD]) && saysOnly(note, [YES, HAPPY_TO, ...ways]);
  }
  if (NAMED.includes(reason) || HAPPY.test(reason)) {
    const ways = reason === PRIVATE_REASONS['number-plate'] ? [THEY_SAID, OUR_VAN] : [THEY_SAID];
    return told && saysOnly(note, [YES, HAPPY_TO, ...ways]);
  }
  return told || SAYS_HAPPY.test(note);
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
  for (const secret of [...PRIVATE].reverse()) {
    if (secret !== 'none' && about.some((s) => s.private === secret)) found.push(PRIVATE_REASONS[secret]);
  }
  // in each photo what is unsafe, and then what is wrong with the work
  const doubts = photos.flatMap((photo) => {
    const own = about.filter((s) => photoNumber(s.photo) === photo);
    const asks = (of: SeenPhoto[]) => of.map((s) => asQuestion(s.question)).find(Boolean) || '';
    const unsafe = own.filter((s) => s.unsafe === true);
    return [unsafe.length ? asks(unsafe) || UNSAFE_REASON : '', asks(own.filter((s) => s.unsafe !== true))];
  });
  found.push(...new Set(doubts.filter(Boolean)));
  // What they were asked about stays until they say yes, even when nobody sees
  // it this time.
  if (answered) {
    const named = [CHILD_REASON, ...(askPeople ? [FACE_REASON] : []), ...NAMED];
    const before = answered.asked.flatMap((asked) => {
      const these = named.filter((r) => asked.includes(withoutQuestions(r)));
      return these.length || !HAPPY.test(asked) ? these : [asked];
    });
    found.unshift(...new Set(before.filter((r) => !found.includes(r))));
  }
  const reasons = answered ? found.filter((r) => !saidYes(r, answered)) : found;
  // One yes covers all of it, so the owner reads all of it, and is asked once
  // whether they are happy to show it.
  if (reasons.length) return reasons.map((r, n) => (n < reasons.length - 1 ? r.replace(HAPPY, '') : r)).join(' ');
  if (!read.every((seen) => photos.every((p) => seen.some((s) => photoNumber(s.photo) === p)))) return UNSEEN_REASON;
  return answered && saysLeaveIt(answered.note) ? UNSURE_REASON : null;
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

// The check of the weekly posts takes any three digits of a phone number for a
// number we know, and one price for all of them. These posts need the very
// price, percentage or number.
const PHONE = /(?:\+|\b0)\d[\d ().-]{6,}\d/g;
const CLOCK = /\b\d{1,2}[:.]\d{2}(?= ?(?:am|pm)\b)|\b\d{1,2}:\d{2}\b/gi;
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const PRICE = /([£$€]) ?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?) ?(%|per ?cent\b|pounds\b|quid\b)/gi;
// "£20-30" is £20 to £30
const RANGE = /([£$€]) ?(\d[\d,.]*) ?(?:-|–|to) ?(?=\d)/g;
const valueOf = (n: string) => Number(n.replace(/,/g, ''));
const pricesIn = (s: string) =>
  [...s.replace(RANGE, '$1$2 to $1').matchAll(PRICE)].map(([said, sign, price, amount, unit]) => ({
    said, value: `${sign || (/^(?:%|per)/i.test(unit) ? '%' : '£')}${valueOf(price || amount)}`,
  }));
const numbersIn = (s: string) => (s.replace(PHONE, ' ').replace(CLOCK, ' ').match(NUMBER) || []).map(valueOf);
const inventedNumbers = (text: string, known: string) => {
  const prices = pricesIn(known).map((p) => p.value);
  const numbers = numbersIn(known);
  return [
    ...pricesIn(text).filter((p) => !prices.includes(p.value)).map((p) => p.said),
    ...numbersIn(text).filter((n) => n >= 100 && !numbers.includes(n)).map(String),
  ];
};

// What is wrong with a post's words, or '' when they can go out.
export const textProblem = (platform: CaptionPlatform, text: string, facts: Pick<CaptionFact, 'value'>[]) => {
  const broken = platformProblem(platform, text);
  const known = facts.map((f) => f.value).join('\n').toLowerCase();
  const worded = (text.toLowerCase().match(WORDED_CLAIM) || []).filter((claim) => !known.includes(claim));
  const unsupported = [...new Set([...unsupportedDetails(text, facts), ...inventedNumbers(text, known), ...worded])];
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
        const answers = (checked.texts || []).filter((t) => t.key === post.key && t.platform === platform);
        post.texts[platform] = answers.every((t) => t.ok) ? String(answers[0]?.text || '').trim() : '';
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
// "8pm", "8.00pm" and "20:00" are the same time
const TIME = /\b(\d{1,2})(?:[:.](\d{2}))? ?(am|pm)\b|\b(\d{1,2}):(\d{2})\b/gi;
const squash = (s: string) =>
  s
    .replace(TIME, (_, hour, minutes, half, hour24, minutes24) =>
      half ? `@${(Number(hour) % 12) + (/pm/i.test(half) ? 12 : 0)}:${minutes || '00'}@` : `@${Number(hour24)}:${minutes24}@`
    )
    .toLowerCase()
    .replace(/[\s'’]+/g, '');
// "Tuesdays" is Tuesday too
export const unsaid = (note: string | null, texts: string[]) => {
  const found = (note || '').replace(/(day)s\b/gi, '$1').match(TIME_WORDS) || [];
  const said = squash(texts.join(' '));
  const missing = found.filter((word, i) => !said.includes(squash(word)) && found.findIndex((w) => squash(w) === squash(word)) === i);
  return missing.map((word) => (/^\d/.test(word) ? word : word.toLowerCase().replace(/(^| )[a-z]/g, (letter) => letter.toUpperCase())));
};

// The next free days for posts, a post a day at most and never before
// tomorrow, a day being one no chosen channel has anything waiting on yet.
// taken: the days that already have a post from here, so that these keep the
// pace the owner chose.
export const freeDays = (
  count: number, everyDays: number, busy: Set<string>, tz: string, now: Date = new Date(), taken: string[] = []
) => {
  const days: string[] = [];
  const today = dayjs(now).tz(tz).format('YYYY-MM-DD');
  for (let ahead = 1; days.length < count; ahead++) {
    const day = dayjs(today).add(ahead, 'day').format('YYYY-MM-DD');
    const near = (other: string) => Math.abs(dayjs(day).diff(other, 'day')) < everyDays;
    // a year of busy days is a business that posts daily anyway
    const free = !busy.has(day) && !(everyDays > 1 && taken.some(near));
    if (!days.some(near) && (free || ahead > 365 * everyDays)) days.push(day);
  }
  return days;
};

export const goesOutAt = (day: string, platform: CaptionPlatform, tz: string) =>
  dayjs.tz(`${day} ${CAPTION_PLATFORMS.find((p) => p.key === platform)!.time}`, 'YYYY-MM-DD HH:mm', tz).toDate();

export const dayIn = (date: Date, tz: string) => dayjs(date).tz(tz).format('YYYY-MM-DD');

// The days a post goes out: one, or for the next year again and again.
export const outDays = (date: Date, everyDays: number | null, tz: string) => {
  const first = dayjs(date).tz(tz);
  const ends = Date.now() + 366 * 24 * 60 * 60 * 1000;
  const days = [first.format('YYYY-MM-DD')];
  for (let day = first; everyDays && day.valueOf() < ends; ) {
    day = day.add(everyDays, 'day');
    days.push(day.format('YYYY-MM-DD'));
  }
  return days;
};

export const isTimezone = (tz: string) => {
  try {
    return !!new Intl.DateTimeFormat('en-GB', { timeZone: tz });
  } catch {
    return false;
  }
};
