// OURS: adverts from the owner's photos. The image work we do ourselves with
// sharp: placing the cut-out product, telling the model which part is ours to
// keep, and putting the real product back on top of what it painted. None of
// it calls an AI service.
import sharp from 'sharp';
import { read } from '@gitroom/nestjs-libraries/ours/photos/photo.image';
import { AdvertShape, PRODUCT_FOOT, shapeOf } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.config';
import { AdvertMakerError } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.maker';

// The product stands in the middle of the frame, its foot at PRODUCT_FOOT,
// and never bigger than this share of it.
const MAX_WIDTH = 0.8;
const MAX_HEIGHT = 0.6;
// a small product in a big photo is only enlarged this much, or it goes soft
const MAX_ENLARGE = 1.5;

// a pixel that is definitely the product, from 0 to 255
const SOLID = 200;
// the neutral ground a scene is painted over
const PLACEHOLDER = '#D8D5CF';
const QUALITY = 92;

export interface PlacedProduct {
  // the owner's own product, cut out, at the size it is shown
  png: Buffer;
  left: number;
  top: number;
  width: number;
  height: number;
  shape: AdvertShape;
}

const NO_PRODUCT =
  'We couldn’t find one clear product in this photo. Use a photo of one thing, with some space around it, or choose “Your photo as it is”.';
const CUT_OFF =
  'Part of the product is cut off at the edge of the photo. Use a photo with some space all the way around it, or choose “Your photo as it is”.';

// The product's box in a cut-out. Refuses a cut-out with nothing much in it,
// or one that took the whole photo, or one that runs off the edge: none of
// them can stand in an advert, and the scene is the part that costs money.
export const productBox = (alpha: Buffer, width: number, height: number) => {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  let solid = 0;
  const edges = { left: 0, right: 0, top: 0, bottom: 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] < 128) continue;
      solid++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (x === 0) edges.left++;
      if (x === width - 1) edges.right++;
      if (y === 0) edges.top++;
      if (y === height - 1) edges.bottom++;
    }
  }
  const share = solid / (width * height);
  if (share < 0.01 || share > 0.95) {
    throw new AdvertMakerError(`cut-out covers ${(share * 100).toFixed(1)}% of the photo`, NO_PRODUCT);
  }
  if (Math.max(edges.left, edges.right) > height * 0.03 || Math.max(edges.top, edges.bottom) > width * 0.03) {
    throw new AdvertMakerError(`cut-out runs off the edge ${JSON.stringify(edges)}`, CUT_OFF);
  }
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
};

// a plate from edge to edge, with no gaps where food or a fork covers it
const filledIn = (shown: Buffer, width: number, height: number) => {
  const plate = Buffer.alloc(shown.length);
  const fill = (start: number, step: number, count: number) => {
    let first = 0;
    let last = count - 1;
    while (first <= last && shown[start + first * step] < 128) first++;
    while (last > first && shown[start + last * step] < 128) last--;
    for (let i = first; i <= last; i++) plate[start + i * step] = 255;
  };
  for (let y = 0; y < height; y++) fill(y * width, 1, width);
  for (let x = 0; x < width; x++) fill(x, width, height);
  return plate;
};

// the share of a cut-out's solid pixels, from one place on, that a test picks
const shareOf = (alpha: Buffer, from: number, picked: (i: number) => boolean) => {
  let solid = 0;
  let count = 0;
  for (let i = from; i < alpha.length; i++) {
    if (alpha[i] < 128) continue;
    solid++;
    if (picked(i)) count++;
  }
  return solid ? count / solid : 0;
};

// a plate is the product's own when its foot, the lowest fifth, is mostly on it
const STANDS_ON = 0.5;
// less than this past the sides of the plate is cutlery, and is left out unless
// it is joined on, as a handle or a stick is
const STICKS_OUT = 0.05;
// the product reaching past the plate's side by less than this is only the soft
// edge of its own copy of the plate
const SOFT_EDGE = 0.01;

// The cut-out model often keeps the food and loses the plate under it. `found`
// are the plates in the photo, white where a plate shows and black where food
// or a fork covers it. The one the product stands on goes back under it.
export const withPlate = async (photo: Buffer, cutout: Buffer, found: Buffer[]) => {
  const { width = 0, height = 0 } = await read(cutout).metadata();
  const alpha = await read(cutout).ensureAlpha().extractChannel(3).raw().toBuffer();
  const top = Math.floor(alpha.findIndex((a: number) => a >= 128) / width);
  const bottom = Math.floor(alpha.findLastIndex((a: number) => a >= 128) / width);
  const foot = Math.max(0, Math.round(bottom - (bottom - top) / 5)) * width;
  for (const mask of found) {
    // the filter takes off specks, which would be filled out to
    const shown = await read(mask)
      .resize({ width, height, fit: 'fill' })
      .greyscale()
      .median(7)
      .toColourspace('b-w')
      .raw()
      .toBuffer();
    const plate = filledIn(shown, width, height);
    if (shareOf(alpha, foot, (i) => plate[i] > 0) < STANDS_ON) continue;

    const shows = (pixels: Buffer, x: number) => {
      for (let i = x; i < pixels.length; i += width) if (pixels[i] >= 128) return true;
      return false;
    };
    // how far the product goes on past a side without a break
    const joined = (side: number, step: 1 | -1) => {
      let x = side;
      while (x + step >= 0 && x + step < width && shows(alpha, x + step)) x += step;
      return Math.abs(x - side) > width * SOFT_EDGE ? x : side;
    };
    let left = 0;
    let right = width - 1;
    while (!shows(plate, left)) left++;
    while (!shows(plate, right)) right--;
    left = joined(left, -1);
    right = joined(right, 1);
    const past = shareOf(alpha, 0, (i) => i % width < left || i % width > right);
    const kept = past < STICKS_OUT ? { left, width: right - left + 1 } : { left: 0, width };

    // drawn in a pixel, so none of the old table shows round it
    const soft = await sharp(plate, { raw: { width, height, channels: 1 } })
      .blur(1)
      .linear(2, -255)
      .toColourspace('b-w')
      .png()
      .toBuffer();
    const under = await sharp(photo).resize({ width, height, fit: 'fill' }).toColourspace('srgb').joinChannel(soft).png().toBuffer();
    const food = await read(cutout).ensureAlpha().extract({ ...kept, top: 0, height }).png().toBuffer();
    return sharp(under).composite([{ input: food, left: kept.left, top: 0 }]).png().toBuffer();
  }
  return cutout;
};

// What the cut-out model sends back is its own copy of the photo. Everywhere
// the product is solid we put the owner's own pixels in its place, so what
// they sell is shown exactly as they photographed it. Only the soft edge is
// the model's, as it takes the old background's colour out of it.
export const ownProduct = async (photo: Buffer, cutout: Buffer) => {
  const { width = 0, height = 0 } = await read(cutout).metadata();
  const taken = await sharp(photo).metadata();
  if (!height || Math.abs(width / height - (taken.width || 0) / (taken.height || 1)) > 0.01) {
    throw new Error(`cut-out is ${width}x${height} for a ${taken.width}x${taken.height} photo`);
  }
  const solid = await read(cutout).ensureAlpha().extractChannel(3).threshold(SOLID).toColourspace('b-w').png().toBuffer();
  const own = await sharp(photo)
    .resize({ width, height, fit: 'fill' })
    .toColourspace('srgb')
    .joinChannel(solid)
    .png()
    .toBuffer();
  return read(cutout).ensureAlpha().composite([{ input: own }]).png().toBuffer();
};

export const placeProduct = async (cutout: Buffer, shape: AdvertShape): Promise<PlacedProduct> => {
  const { width: W, height: H } = shapeOf(shape);
  const { data, info } = await sharp(cutout).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const box = productBox(data, info.width, info.height);
  const scale = Math.min((W * MAX_WIDTH) / box.width, (H * MAX_HEIGHT) / box.height, MAX_ENLARGE);
  const width = Math.max(1, Math.round(box.width * scale));
  const height = Math.max(1, Math.round(box.height * scale));
  const png = await sharp(cutout).ensureAlpha().extract(box).resize({ width, height, fit: 'fill' }).png().toBuffer();
  return { png, left: Math.round((W - width) / 2), top: Math.round(H * PRODUCT_FOOT - height), width, height, shape };
};

const canvas = (shape: AdvertShape, background: string) => {
  const { width, height } = shapeOf(shape);
  return sharp({ create: { width, height, channels: 3, background } });
};

const layer = (p: PlacedProduct, input = p.png) => ({ input, left: p.left, top: p.top });

// "On your brand colour": the product on a flat colour, with a soft shadow at
// its foot so it stands on something.
export const onColour = async (p: PlacedProduct, colour: string) => {
  const { width: W, height: H } = shapeOf(p.shape);
  const blur = Math.round(H * 0.008);
  const shadow = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<defs><filter id="soft" x="-50%" y="-300%" width="200%" height="700%"><feGaussianBlur stdDeviation="${blur}"/></filter></defs>` +
      `<ellipse cx="${W / 2}" cy="${p.top + p.height - blur / 2}" rx="${Math.round(p.width * 0.44)}" ry="${Math.round(H * 0.01)}" fill="#000" fill-opacity="0.35" filter="url(#soft)"/></svg>`
  );
  return canvas(p.shape, colour)
    .composite([{ input: shadow, left: 0, top: 0 }, layer(p)])
    .jpeg({ quality: QUALITY })
    .toBuffer();
};

// The picture a scene is painted around, and the mask that says which part is
// ours: black (kept) where the product is solid, white (painted) elsewhere,
// its soft edges included so the scene meets them.
export const sceneStart = async (p: PlacedProduct) => {
  const kept = await sharp(p.png).extractChannel(3).threshold(SOLID).negate().toColourspace('b-w').png().toBuffer();
  const [image, mask] = await Promise.all([
    canvas(p.shape, PLACEHOLDER).composite([layer(p)]).png().toBuffer(),
    canvas(p.shape, '#FFFFFF').composite([layer(p, kept)]).toColourspace('b-w').png().toBuffer(),
  ]);
  return { image, mask };
};

// How far the product may differ, on average and from 0 to 255, between what
// we sent and what came back. The mask should keep it the same, so a big
// difference means the model moved it, changed it or painted over it. Eleven
// real scenes differed by 4 or less (22/12/2026), and two asked for without a
// mask, where the model drew the product again, by 6 and 10.
export const PRODUCT_CHANGED = 12;

export const productDifference = async (scene: Buffer, p: PlacedProduct) => {
  const { width: W, height: H } = shapeOf(p.shape);
  const small = { width: Math.max(1, Math.round(p.width / 8)), height: Math.max(1, Math.round(p.height / 8)), fit: 'fill' as const };
  const area = { left: p.left, top: p.top, width: p.width, height: p.height };
  const painted = await read(scene).resize({ width: W, height: H, fit: 'cover' }).toBuffer();
  const [before, after, alpha] = await Promise.all([
    sharp(p.png).resize(small).removeAlpha().greyscale().raw().toBuffer(),
    sharp(painted).extract(area).resize(small).removeAlpha().greyscale().raw().toBuffer(),
    sharp(p.png).extractChannel(3).resize(small).raw().toBuffer(),
  ]);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] < 250) continue;
    sum += Math.abs(before[i] - after[i]);
    count++;
  }
  return count ? sum / count : 0;
};

// The finished scene with the owner's own product back on top of it, so what
// customers see is the real thing whatever the model did to its copy.
export const finishScene = async (scene: Buffer, p: PlacedProduct) => {
  const { width, height } = shapeOf(p.shape);
  const painted = await read(scene).resize({ width, height, fit: 'cover' }).toBuffer();
  return sharp(painted).composite([layer(p)]).jpeg({ quality: QUALITY }).toBuffer();
};

// "Your photo as it is": cut to the shape evenly from both sides, never
// stretched or enlarged.
export const cropToShape = async (jpeg: Buffer, shape: AdvertShape) => {
  const { width: w, height: h } = shapeOf(shape);
  const meta = await sharp(jpeg).metadata();
  const scale = Math.min((meta.width || 0) / w, (meta.height || 0) / h, 1);
  return sharp(jpeg)
    .resize({ width: Math.round(w * scale), height: Math.round(h * scale), fit: 'cover' })
    .jpeg({ quality: QUALITY })
    .toBuffer();
};

// Without AI there is no cut-out: the demo shows the whole photo where the
// product would stand.
export const framedPhoto = async (jpeg: Buffer, shape: AdvertShape, background: string) => {
  const { width: W, height: H } = shapeOf(shape);
  const { data, info } = await sharp(jpeg)
    .resize({ width: Math.round(W * MAX_WIDTH), height: Math.round(H * MAX_HEIGHT), fit: 'inside' })
    .toBuffer({ resolveWithObject: true });
  return canvas(shape, background)
    .composite([{ input: data, left: Math.round((W - info.width) / 2), top: Math.round(H * PRODUCT_FOOT - info.height) }])
    .jpeg({ quality: QUALITY })
    .toBuffer();
};
