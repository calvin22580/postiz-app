// OURS: photo touch-ups (09/12/2026). The owner's own photos for their posts,
// each with at most one AI touch-up at a time, chosen from a short fixed list.
// We never make a picture up from nothing: every touch-up starts from a real
// photo the owner uploaded, and the instructions are ours, not free text.
// Off unless OURS_PHOTO_EDITS is "true". Touch-ups use Google's Nano Banana 3
// (Gemini API) when OURS_GEMINI_API_KEY is set; otherwise a demo editor runs
// and everything it makes is labelled as a demo.
import { json, NextFunction, Request, Response } from 'express';

export const isPhotoEditingEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_PHOTO_EDITS || '').trim().toLowerCase() === 'true';

// Photo uploads arrive as data URLs (up to ~17 MB), past the app's 100 kB
// JSON limit. The larger limit applies to /ours/photos only while photo
// touch-ups are on; switched off, those requests keep the usual limit.
export const photoUploadBody = (env: NodeJS.ProcessEnv = process.env) => {
  const parse = json({ limit: '20mb' });
  return (req: Request, res: Response, next: NextFunction) =>
    isPhotoEditingEnabled(env) ? parse(req, res, next) : next();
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

// The touch-ups an owner can ask for. Each keeps the photo truthful: nothing
// is added, and only "remove" takes words from the owner (what to remove).
export const PHOTO_EDIT_KINDS = [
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

// cost feature name in ours_ai_usage
export const PHOTO_EDIT_FEATURE = 'photo-edit';

// The post setting upstream's Facebook, Instagram and Threads providers read
// to ask the platform for its "AI info" label (dtos/posts/providers-settings).
// A post carrying a touched-up photo sets it; platforms without such a
// setting (the Sandbox, LinkedIn) ignore it.
export const MADE_WITH_AI_SETTING = 'made_with_ai';
