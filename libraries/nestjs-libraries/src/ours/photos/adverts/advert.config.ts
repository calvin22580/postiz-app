// OURS: "Turn this photo into an advert" (22/12/2026). The owner picks a look
// and a shape for one of their own photos, and types a headline, a smaller
// line and their logo if they like. The product in the advert is always the
// one in their photo, pixel for pixel: AI only cuts it out and paints a plain
// setting around it, and we put the real one back on top. The words are the
// owner's own, drawn by us, so they can change them later for nothing.
// Off unless OURS_PHOTO_ADVERTS is "true"; it builds on photo touch-ups and
// "Words on your photo", so both of those must be on too. Runs on fal.ai when
// OURS_FAL_API_KEY is set; otherwise a demo that is labelled as one.
import { isPhotoWordsEnabled } from '@gitroom/nestjs-libraries/ours/photos/photo.config';

export const isPhotoAdvertsEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  isPhotoWordsEnabled(env) && (env.OURS_PHOTO_ADVERTS || '').trim().toLowerCase() === 'true';

// `ai` looks cut the product out and stand it in the frame, for the `credits`
// given (agreed with Calvin, 25/12/2026). The others are made by us, for
// nothing. `scene` looks have their setting painted by AI, which is most of
// what an advert costs us. `ground` is roughly what stands behind the product,
// for the picker and the demo; null is the business's own brand colour.
export const ADVERT_LOOKS = [
  {
    key: 'colour',
    label: 'On your brand colour',
    hint: 'Your product on its own, on a plain background in your brand colour.',
    ai: true,
    scene: false,
    credits: 5,
    ground: null as string | null,
  },
  {
    key: 'studio',
    label: 'Studio backdrop',
    hint: 'Your product as if photographed in a studio, on a plain, softly lit backdrop.',
    ai: true,
    scene: true,
    credits: 20,
    ground: '#E4E2DD',
  },
  {
    key: 'tabletop',
    label: 'On a table in daylight',
    hint: 'Your product on a plain wooden table by a window.',
    ai: true,
    scene: true,
    credits: 20,
    ground: '#C9A57C',
  },
  {
    key: 'photo',
    label: 'Your photo as it is',
    hint: 'Your photo cropped to the shape you choose, without AI. Best for finished work, rooms, places and people.',
    ai: false,
    scene: false,
    credits: 0,
    ground: null as string | null,
  },
] as const;

// The shapes feeds show best. Google refuses to paint around a masked picture
// of more than 2048 x 2048 pixels in all, without saying why, so none of these
// may be bigger. (A scene that comes back at another size is fitted to these.)
export const ADVERT_SHAPES = [
  { key: 'portrait', label: 'Portrait (4:5)', width: 1792, height: 2240 },
  { key: 'square', label: 'Square (1:1)', width: 2048, height: 2048 },
] as const;

export type AdvertLook = (typeof ADVERT_LOOKS)[number]['key'];
export type AdvertShape = (typeof ADVERT_SHAPES)[number]['key'];
// what they cost, for the price list (ours/credits): nothing while they're off
export const advertCreditUses = (env: NodeJS.ProcessEnv = process.env) =>
  (isPhotoAdvertsEnabled(env) ? ADVERT_LOOKS.filter((look) => look.credits) : [])
    .map(({ label, credits }) => ({ name: `Photo advert: ${label[0].toLowerCase()}${label.slice(1)}`, credits: credits as number }));
export const ADVERT_LOOK_KEYS = ADVERT_LOOKS.map((l) => l.key) as AdvertLook[];
export const ADVERT_SHAPE_KEYS = ADVERT_SHAPES.map((s) => s.key) as AdvertShape[];
export const lookOf = (key: string) => ADVERT_LOOKS.find((l) => l.key === key);
export const shapeOf = (key: string) => ADVERT_SHAPES.find((s) => s.key === key) || ADVERT_SHAPES[0];

// the kind an advert's row carries where a touch-up has its own
export const ADVERT_KIND = 'advert';

// cost feature name in ours_ai_usage, and the credit tool's key
export const PHOTO_ADVERT_FEATURE = 'photo-advert';

// How far down the frame a cut-out product stands, and the share of the height
// that leaves for the words under it, with a little room between them.
export const PRODUCT_FOOT = 0.72;
export const ADVERT_WORDS_SHARE = 0.27;

// What a try should cost us at most, in US dollars, at fal's list prices
// (22/12/2026): the cut-out is about $0.002 (compute time), looking for a plate
// $0.01, the scene $0.0684 for a 2K image. Rounded up, as the daily limit and
// the cost log use these when fal doesn't say.
export const CUTOUT_ESTIMATE_USD = 0.01;
export const PLATE_ESTIMATE_USD = 0.01;
export const SCENE_ESTIMATE_USD = 0.08;
export const advertEstimateUsd = (look: string) => {
  const { ai, scene } = lookOf(look) || {};
  return ai ? CUTOUT_ESTIMATE_USD + PLATE_ESTIMATE_USD + (scene ? SCENE_ESTIMATE_USD : 0) : 0;
};

// together inside EDIT_STALE_AFTER_MS (five minutes)
export const CUTOUT_TIMEOUT_MS = 60 * 1000;
export const PLATE_TIMEOUT_MS = 30 * 1000;
export const SCENE_TIMEOUT_MS = 150 * 1000;
