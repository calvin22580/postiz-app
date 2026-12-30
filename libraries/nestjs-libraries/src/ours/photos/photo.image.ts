// OURS: photo touch-ups. The image work we do ourselves with sharp: checking
// and cleaning uploads, putting a cut-out on a plain background, and fitting
// a photo to the shapes feeds accept. None of it calls an AI service.
import sharp from 'sharp';
import {
  PHOTO_FORMATS,
  PHOTO_MAX_PIXELS,
  PHOTO_MAX_SIDE,
  PHOTO_MIN_SIDE,
} from '@gitroom/nestjs-libraries/ours/photos/photo.config';

export class PhotoImageError extends Error {}

export interface CleanPhoto {
  jpeg: Buffer;
  width: number;
  height: number;
}

const JPEG_QUALITY = 90;
const READ_SIDE = 1024;

const read = (input: Buffer) => sharp(input, { limitInputPixels: PHOTO_MAX_PIXELS });

// An upload becomes a JPEG of at most PHOTO_MAX_SIDE, turned the right way up.
// Re-encoding drops everything else in the file: location, camera details
// and anything hidden in it never reach storage or Google.
export const cleanUpload = async (input: Buffer): Promise<CleanPhoto> => {
  const meta = await read(input)
    .metadata()
    .catch(() => {
      throw new PhotoImageError('not an image');
    });
  if (!meta.format || !PHOTO_FORMATS.includes(meta.format)) {
    throw new PhotoImageError(`format ${meta.format}`);
  }
  const width = meta.width || 0;
  const height = meta.height || 0;
  if (width * height > PHOTO_MAX_PIXELS) {
    throw new PhotoImageError(`${width}x${height} pixels`);
  }
  if (Math.min(width, height) < PHOTO_MIN_SIDE) {
    throw new PhotoImageError(`too small: ${width}x${height}`);
  }
  const { data, info } = await read(input)
    .rotate()
    .resize({ width: PHOTO_MAX_SIDE, height: PHOTO_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#FFFFFF' })
    .jpeg({ quality: JPEG_QUALITY })
    .toBuffer({ resolveWithObject: true });
  return { jpeg: data, width: info.width, height: info.height };
};

// Whatever an editor returns is decoded and saved again by us as a JPEG, so
// only a real image of a sensible size is kept. A transparent result is laid
// on `background` (white unless given).
export const cleanResult = async (input: Buffer, background = '#FFFFFF'): Promise<CleanPhoto> => {
  try {
    const { data, info } = await read(input)
      .resize({ width: 4096, height: 4096, fit: 'inside', withoutEnlargement: true })
      .flatten({ background })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer({ resolveWithObject: true });
    return { jpeg: data, width: info.width, height: info.height };
  } catch {
    throw new PhotoImageError('the edited image could not be read');
  }
};

// Small enough to send cheaply, and big enough to see what it shows.
export const forReading = (jpeg: Buffer) =>
  read(jpeg).resize({ width: READ_SIDE, height: READ_SIDE, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();

// An editor that won't make a change, or sees nothing to change, sends the
// photo back as it was. Compared small and in overlapping blocks, because
// taking one thing out changes only a few of them. In 42 touch-ups of real
// photos (22/12/2026) the block that changed most differed by 1 or 2 levels of
// 255 in the two that came back as they were, and by 5 or more in the rest. A
// faint change is kept, for the owner to judge: a thin cable taken out, or a
// photo made sharper, hardly shows at this size.
const COMPARE_SIDE = 256;
const COMPARE_BLOCK = 16;
const CHANGED_LEVELS = 3;

export const looksUnchanged = async (before: Buffer, after: Buffer) => {
  const [a, b] = await Promise.all(
    [before, after].map((image) =>
      read(image).resize({ width: COMPARE_SIDE, height: COMPARE_SIDE, fit: 'fill' }).toColourspace('srgb').raw().toBuffer()
    )
  );
  let most = 0;
  for (let top = 0; top <= COMPARE_SIDE - COMPARE_BLOCK; top += COMPARE_BLOCK / 2) {
    for (let left = 0; left <= COMPARE_SIDE - COMPARE_BLOCK; left += COMPARE_BLOCK / 2) {
      let sum = 0;
      for (let y = top; y < top + COMPARE_BLOCK; y++) {
        const row = (y * COMPARE_SIDE + left) * 3;
        for (let i = row; i < row + COMPARE_BLOCK * 3; i++) sum += Math.abs(a[i] - b[i]);
      }
      most = Math.max(most, sum);
    }
  }
  return most / (COMPARE_BLOCK * COMPARE_BLOCK * 3) < CHANGED_LEVELS;
};

// A photo added in two places is saved twice, made smaller and compressed
// another way each time, so its files differ. It is told by the average colour
// of small squares of it: in 144 photos (29/12/2026) the same one differed by
// at most 11 levels of 255 in any square, whichever way it was saved, and two
// different ones by at least 120 in some square. A patch a twenty-fifth of the
// width, as between two photos from one spot, changed one by 13 or more.
const TINY_SIDE = 32;
const SAME_LEVELS = 12;

export const tinyCopy = async (image: Buffer) => {
  const dots = await read(image)
    .rotate()
    .resize({ width: COMPARE_SIDE, height: COMPARE_SIDE, fit: 'fill' })
    .flatten({ background: '#FFFFFF' })
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const square = COMPARE_SIDE / TINY_SIDE;
  const levels = new Float32Array(TINY_SIDE * TINY_SIDE * 3);
  dots.forEach((level: number, i: number) => {
    const dot = Math.floor(i / 3);
    const row = Math.floor(dot / COMPARE_SIDE / square);
    const column = Math.floor((dot % COMPARE_SIDE) / square);
    levels[(row * TINY_SIDE + column) * 3 + (i % 3)] += level / (square * square);
  });
  return levels;
};

export const isSamePhoto = (a: Float32Array, b: Float32Array) => a.every((level, i) => Math.abs(level - b[i]) <= SAME_LEVELS);

// Feeds take photos between 4:5 (portrait) and 1.91:1 (landscape); Instagram
// refuses anything outside that. A photo outside the range is cropped evenly
// from both sides, never squashed.
export const POST_MIN_RATIO = 4 / 5;
export const POST_MAX_RATIO = 1.91;

export const postCrop = (width: number, height: number) => {
  const ratio = width / height;
  if (ratio < POST_MIN_RATIO) {
    const h = Math.floor(width / POST_MIN_RATIO);
    return { left: 0, top: Math.floor((height - h) / 2), width, height: h };
  }
  if (ratio > POST_MAX_RATIO) {
    const w = Math.floor(height * POST_MAX_RATIO);
    return { left: Math.floor((width - w) / 2), top: 0, width: w, height };
  }
  return null;
};

export const fitForPost = async (jpeg: Buffer): Promise<CleanPhoto> => {
  const meta = await read(jpeg).metadata();
  const crop = postCrop(meta.width || 0, meta.height || 0);
  if (!crop) {
    return { jpeg, width: meta.width || 0, height: meta.height || 0 };
  }
  const data = await read(jpeg).extract(crop).jpeg({ quality: JPEG_QUALITY }).toBuffer();
  return { jpeg: data, width: crop.width, height: crop.height };
};
