// OURS: photo touch-ups (09/12/2026). The owner's own photos for their posts,
// each with at most one AI touch-up at a time: one of a short fixed list, or
// (22/12/2026) a change they ask for in their own words, checked first.
// We never make a picture up from nothing: every touch-up starts from a real
// photo the owner uploaded, and their words only ever fill a slot in our
// instructions. Words and a logo can also be drawn over a photo, without AI.
// Off unless OURS_PHOTO_EDITS is "true". Touch-ups use Google's Nano Banana 3
// (Gemini API) when OURS_GEMINI_API_KEY is set; otherwise a demo editor runs
// and everything it makes is labelled as a demo.
import { json, NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { AuthService } from '@gitroom/helpers/auth/auth.service';

export const isPhotoEditingEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_PHOTO_EDITS || '').trim().toLowerCase() === 'true';

// "Ask for a change": the owner types what they'd like done to a photo. Needs
// photo touch-ups on, and its own switch. Every request is checked by Claude
// before the real editor sees it, so with a Gemini key but no Claude key it
// stays off rather than sending unchecked words.
export const isPhotoAskEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  isPhotoEditingEnabled(env) &&
  (env.OURS_PHOTO_ASK || '').trim().toLowerCase() === 'true' &&
  (!geminiApiKey(env) || !!env.ANTHROPIC_API_KEY);

// "Words on your photo": drawn by us in our own font, no AI and no cost
export const isPhotoWordsEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  isPhotoEditingEnabled(env) && (env.OURS_PHOTO_WORDS || '').trim().toLowerCase() === 'true';

// Photo uploads arrive as data URLs (up to ~17 MB), past the app's 100 kB
// JSON limit. The larger limit applies only to an upload (POST
// /ours/photos), only while photo touch-ups are on, and only with a session
// token, read and checked as the auth middleware does (a reset, deletion or
// activation link is not a session). Anything else keeps the usual limit,
// so a large body is never read for a visitor.
const readCookies = cookieParser();
const signedIn = (req: Request) => {
  const token = req.cookies?.auth || req.headers.auth;
  if (typeof token !== 'string' || !token) return false;
  try {
    const payload = AuthService.verifyJWT(token) as { id?: unknown; type?: unknown; activated?: unknown } | null;
    return (
      typeof payload?.id === 'string' &&
      !!payload.id &&
      payload.type !== 'forgot' &&
      payload.type !== 'delete-account' &&
      payload.activated !== false
    );
  } catch {
    return false;
  }
};
// mounted at /ours/photos, so the upload itself is '/'
const isUpload = (req: Request) => req.method === 'POST' && (req.url || '').split('?')[0] === '/';
export const photoUploadBody = (env: NodeJS.ProcessEnv = process.env) => {
  const parse = json({ limit: '20mb' });
  return (req: Request, res: Response, next: NextFunction) => {
    if (!isPhotoEditingEnabled(env) || !isUpload(req)) return next();
    readCookies(req, res, () => (signedIn(req) ? parse(req, res, next) : next()));
  };
};

// A paid-tier Gemini API key (Google AI Studio). Backend only, never sent to
// the app. The Gemini API terms only allow paid services for apps used in the
// UK, and the paid tier is the one where Google doesn't use prompts or images
// to improve its products.
export const geminiApiKey = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_GEMINI_API_KEY || '').trim() || null;

// "Nano Banana 3". Model codes: aistudio.google.com/docs/models
export const DEFAULT_PHOTO_EDIT_MODEL = 'gemini-nano-banana-3';
export const photoEditModel = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_PHOTO_EDIT_MODEL || '').trim() || DEFAULT_PHOTO_EDIT_MODEL;

// Output size asked for: "1K" (about $0.034 of image tokens), "2K" (about
// $0.05) or "4K". 2K covers every platform's largest feed image.
const SIZES = ['1K', '2K', '4K'];
export const photoEditSize = (env: NodeJS.ProcessEnv = process.env) => {
  const size = (env.OURS_PHOTO_EDIT_SIZE || '').trim().toUpperCase();
  return SIZES.includes(size) ? size : '2K';
};

// The touch-ups an owner can ask for. Each keeps the photo truthful. Only
// "ask" (a change in their own words) and "remove" (what to take out) take
// words from the owner.
export const PHOTO_EDIT_KINDS = [
  {
    key: 'ask',
    label: 'Ask for a change',
    hint: 'Say what to change and where. We can change how your photo looks, but not the people in it or what you sell.',
  },
  {
    key: 'light',
    label: 'Better light and colour',
    hint: 'Brighter, truer colours and a straight horizon. Nothing added or taken away.',
  },
  {
    key: 'remove',
    label: 'Remove something',
    hint: 'Take out something that isn’t part of what you sell, like a bin, a cable or a passer-by.',
  },
  {
    key: 'background',
    label: 'Plain background',
    hint: 'Keeps the main thing in the photo and puts it on plain white or your brand colour.',
  },
  {
    key: 'sharper',
    label: 'Sharper and bigger',
    hint: 'For small or slightly soft photos. The picture itself doesn’t change.',
  },
] as const;

export type PhotoEditKind = (typeof PHOTO_EDIT_KINDS)[number]['key'];
export const PHOTO_EDIT_KEYS = PHOTO_EDIT_KINDS.map((k) => k.key) as PhotoEditKind[];
export const isPhotoEditKind = (value: string): value is PhotoEditKind =>
  (PHOTO_EDIT_KEYS as string[]).includes(value);

// "background": the colour behind the subject
export const PHOTO_BACKGROUNDS = ['white', 'brand'] as const;
export type PhotoBackground = (typeof PHOTO_BACKGROUNDS)[number];

// what to remove, in the owner's words
export const REMOVE_NOTE_MAX = 200;

// "ask": the change, in the owner's words, and examples to start from. They
// are ones the model does well: a blur often hardly shows (22/12/2026).
export const ASK_NOTE_MAX = 300;
export const ASK_EXAMPLES = [
  'Make it look like early evening light',
  'Put it on a plain pale pink background',
  'Clear the clutter behind the counter',
];

// what a touch-up starts from: the owner's photo, or the touch-up they have
export const PHOTO_VERSIONS = ['original', 'edited'] as const;
export type PhotoVersion = (typeof PHOTO_VERSIONS)[number];

// "Words on your photo": short, so they can be read on a phone
export const PHOTO_WORDS_MAX = 80;
export const PHOTO_WORDS_PLACES = [
  { key: 'bottom', label: 'Bottom' },
  { key: 'top', label: 'Top' },
] as const;
export const PHOTO_WORDS_STYLES = [
  { key: 'band', label: 'On a band in your brand colour' },
  { key: 'shade', label: 'White words on a soft shadow' },
] as const;
export type PhotoWordsPlace = (typeof PHOTO_WORDS_PLACES)[number]['key'];
export type PhotoWordsStyle = (typeof PHOTO_WORDS_STYLES)[number]['key'];
export const PHOTO_WORDS_PLACE_KEYS = PHOTO_WORDS_PLACES.map((p) => p.key) as PhotoWordsPlace[];
export const PHOTO_WORDS_STYLE_KEYS = PHOTO_WORDS_STYLES.map((s) => s.key) as PhotoWordsStyle[];

// Letters, numbers and signs our bundled font can draw (Plus Jakarta Sans).
// Anything else, such as an emoji, would come out as an empty box.
export const isDrawable = (character: string) =>
  /^[\u0020-\u007E\u00A0-\u00AC\u00AE-\u0148\u014A-\u017E\u0218-\u021B\u1E80-\u1E85\u1EF2\u1EF3\u2012-\u2015\u2018-\u201A\u201C-\u201E\u2020-\u2022\u2026\u2030\u2032\u2033\u2039\u203A\u20AC\u2122\u2190-\u2193\u2605\u2606]$/u.test(
    character
  );

// uploads: what phones and cameras make, and what sharp reads without extras
export const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
export const PHOTO_FORMATS = ['jpeg', 'png', 'webp'];
// a small, highly compressed file can still decode to a huge image
export const PHOTO_MAX_PIXELS = 60_000_000;
// too small to post well, even after "Sharper and bigger"
export const PHOTO_MIN_SIDE = 320;
// what we keep and send for editing: enough for any feed, small enough to
// send inline
export const PHOTO_MAX_SIDE = 2048;

// A photo can be touched up this many times (each one is billed); after that
// the owner keeps the version they like, or uploads it again.
export const MAX_EDITS_PER_PHOTO = 5;
// photos kept at once (all listed on the screen, newest first); the owner
// deletes one to add another
export const MAX_PHOTOS = 24;
// a touch-up still "in progress" after this (for example after a restart)
// is marked as failed so the owner can try again
export const EDIT_STALE_AFTER_MS = 5 * 60 * 1000;
// how long we wait for Google before giving up on a touch-up
export const EDIT_TIMEOUT_MS = 120 * 1000;
// and for Claude to check an "ask" request first: a few words take seconds.
// Together they stay well inside EDIT_STALE_AFTER_MS.
export const REQUEST_CHECK_TIMEOUT_MS = 45 * 1000;
// for Claude to say what one photo shows, for a hands-off month, and how many
// are read at once
export const PHOTO_READ_TIMEOUT_MS = 45 * 1000;
export const PHOTOS_READ_AT_ONCE = 4;
export const PHOTOS_COMPARED_AT_ONCE = 2;

// Why a photo is left out of a hands-off month, as the owner reads it after
// "We leave this photo out of your months, because".
export const PHOTO_LEFT_OUT = [
  { key: 'child', why: 'a child’s face can be seen in it.' },
  { key: 'private', why: 'something private can be read in it, such as a number plate, an address or a screen.' },
  { key: 'awkward', why: 'it could embarrass somebody.' },
  { key: 'not-a-photo', why: 'it looks like a screenshot, a leaflet or a logo.' },
  { key: 'unclear', why: 'it’s too dark or blurred to make out.' },
  { key: 'refused', why: 'our AI wouldn’t describe it.' },
] as const;
export type PhotoLeftOut = (typeof PHOTO_LEFT_OUT)[number]['key'];

// cost feature name in ours_ai_usage
export const PHOTO_EDIT_FEATURE = 'photo-edit';
// and for Claude's check of an "ask" request
export const PHOTO_REQUEST_CHECK_FEATURE = 'photo-request-check';
// and for Claude reading what a photo shows
export const PHOTO_READ_FEATURE = 'photo-read';

// The post setting upstream's Facebook, Instagram and Threads providers read
// to ask the platform for its "AI info" label (dtos/posts/providers-settings).
// A post carrying a touched-up photo sets it; platforms without such a
// setting (the Sandbox, LinkedIn) ignore it.
export const MADE_WITH_AI_SETTING = 'made_with_ai';
