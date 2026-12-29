// OURS: draws the pictures of a hands-off month: a post's card, or one scene
// of a video. The words come from the month, the colours and logo from the
// business's brand kit, and the small drawing from simple shapes the AI
// describes as SVG, which we rebuild from an allowed list before drawing it.
// A card comes back in layers, so a video can bring them in one by one
// (month.video.ts) and a picture can be the same card laid flat.
import sharp from 'sharp';
import {
  accentFor,
  accentOnPaper,
  DARK_TEXT,
  PAPER,
  textColourOn,
} from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { Block, rect, svg, textBlock, tiledLogo } from '@gitroom/nestjs-libraries/ours/graphics/graphic.renderer';
import { ART_COLOURS, ART_SIZE, Month, MonthCard, MonthIdea } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { artShapes } from '@gitroom/nestjs-libraries/ours/month/month.check';

export interface CardBrand {
  name: string;
  colour: string;
  logo?: Buffer | null;
}

export interface CardLayer extends Block {
  role: 'art' | 'words' | 'point' | 'name';
  left: number;
  top: number;
}

export interface DrawnCard {
  width: number;
  height: number;
  background: Buffer;
  layers: CardLayer[];
  // the owner's photo in a video, which moves in the room under the words
  photo?: Block & { top: number; room: PhotoRoom };
}

// Where a photo or a clip can go in a video: from the words down, with the
// part the app covers with its own words at the foot of it.
export interface PhotoRoom {
  top: number;
  height: number;
  clear: number;
}

// Room the video apps cover with their own buttons and captions.
export const VIDEO_SIZE = { width: 1080, height: 1920, top: 190, bottom: 430 };

const mix = (a: string, b: string, share: number) =>
  '#' +
  [1, 3, 5]
    .map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');

const artColours = (brand: string): Record<(typeof ART_COLOURS)[number], string> => ({
  ink: DARK_TEXT,
  brand,
  soft: mix(brand, PAPER, 0.28),
  white: '#FFFFFF',
  accent: accentFor(brand),
});

export const artSvg = (raw: string, brand: string) => artShapes(raw, artColours(brand));

const artBlock = async (raw: string, brand: string, size: number): Promise<Block | null> => {
  const body = artSvg(raw, brand);
  if (!body) return null;
  const side = Math.round(size);
  const drawing = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 ${ART_SIZE} ${ART_SIZE}">${body}</svg>`
  );
  try {
    return { input: await sharp(drawing).png().toBuffer(), width: side, height: side };
  } catch {
    return null;
  }
};

// A drawing on its own, on the round it sits on: for whoever drew it to look at.
export const artPicture = async (raw: string, brand: string, size = 256) => {
  const art = await artBlock(raw, brand, size * 0.8);
  if (!art) return null;
  const round = svg(size, size, `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="${mix(brand, PAPER, 0.14)}"/>`);
  return sharp({ create: { width: size, height: size, channels: 3, background: PAPER } })
    .composite([{ input: round }, { input: art.input, left: Math.round(size * 0.1), top: Math.round(size * 0.1) }])
    .png()
    .toBuffer();
};

const shape = async (width: number, height: number, body: string): Promise<Block> => ({
  input: await sharp(svg(Math.round(width), Math.round(height), body)).png().toBuffer(),
  width: Math.round(width),
  height: Math.round(height),
});

// How much wider than the screen a photo may be before it is shown smaller
// instead of losing more of its sides.
export const PHOTO_SIDES = 1.5;

// Several blocks as one, so they move together.
const together = async (width: number, height: number, parts: { block: Block; left: number; top: number }[]): Promise<Block> => ({
  input: await sharp({
    create: { width: Math.round(width), height: Math.round(height), channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(parts.map((p) => ({ input: p.block.input, left: Math.round(p.left), top: Math.round(p.top) })))
    .png()
    .toBuffer(),
  width: Math.round(width),
  height: Math.round(height),
});

// Small enough for the widest word to fit on one line: an email address with
// a hyphen in the middle is a wrong address.
const fittedBlock = async (o: Parameters<typeof textBlock>[0]) => {
  const oneEach = await textBlock({ ...o, text: o.text.trim().split(/\s+/).join('\n'), width: 20_000, maxHeight: 20_000 });
  return textBlock({ ...o, size: Math.min(o.size, (o.size * o.width * 0.98) / oneEach.width) });
};

export interface CardOptions {
  card: MonthCard;
  brand: CardBrand;
  width: number;
  height: number;
  // space kept clear at the top and bottom (videos)
  top?: number;
  bottom?: number;
  // which of the looks to use, so cards in a row differ
  look?: number;
  // the drawing's SVG and the owner's photo, when the card has them
  art?: string | null;
  photo?: Buffer | null;
}

// A photo or logo we can't open is left out, rather than losing the picture.
const opened = async (image?: Buffer | null) => {
  if (!image) return null;
  try {
    return await sharp(image)
      .rotate()
      .resize({ width: 2160, height: 3840, fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 1 })
      .toBuffer();
  } catch {
    return null;
  }
};

export const drawCard = async (o: CardOptions): Promise<DrawnCard> => {
  const { card, brand, width: W, height: H } = o;
  // there is no room for a list beside a photo, and the list may hold what the
  // words depend on ("Selected boots only")
  const [ownPhoto, logo] = [await opened(card.points.length ? null : o.photo), await opened(brand.logo)];
  const s = W / 1080;
  const pad = Math.round(84 * s);
  const tall = H / W > 1.5;
  const top = o.top || pad;
  const bottom = H - (o.bottom || pad);
  const inner = W - pad * 2;
  const onBrand = (o.look || 0) % 2 === 1;
  const paper = (o.look || 0) % 4 === 2 ? mix(brand.colour, PAPER, 0.14) : PAPER;
  const ground = onBrand ? brand.colour : paper;
  const text = onBrand ? textColourOn(brand.colour) : DARK_TEXT;
  const quiet = onBrand ? text : accentOnPaper(brand.colour);
  const shapes: string[] = [];
  const layers: CardLayer[] = [];
  const add = (role: CardLayer['role'], block: Block, left: number, at: number) =>
    layers.push({ ...block, role, left: Math.round(left), top: Math.round(at) });

  // the business's name, with its logo when there is one, along the bottom
  const nameHeight = 72 * s;
  const signature = async (colour: string) => {
    let left = 0;
    const parts: { block: Block; left: number; top: number }[] = [];
    if (logo) {
      const tile = await tiledLogo(logo, Math.round(nameHeight), W * 0.32);
      parts.push({ block: await shape(tile.tileWidth, tile.tileHeight, rect(0, 0, tile.tileWidth, tile.tileHeight, '#FFFFFF', 14 * s)), left: 0, top: 0 });
      parts.push({ block: tile.inner, left: tile.pad, top: (tile.tileHeight - tile.inner.height) / 2 });
      left = tile.tileWidth + 22 * s;
    }
    if (brand.name) {
      const name = await textBlock({ text: brand.name, weight: 'medium', size: 34 * s, colour, width: inner - left, maxHeight: nameHeight });
      parts.push({ block: name, left, top: (nameHeight - name.height) / 2 });
      left += name.width;
    }
    return together(Math.max(1, left), nameHeight, parts);
  };

  if (ownPhoto && o.bottom) {
    // in a video the words stay at the top, where every other scene has them,
    // and nothing lies over the photo
    const colour = textColourOn(brand.colour);
    const words = card.words
      ? await fittedBlock({ text: card.words, weight: 'bold', size: 96 * s, colour, width: inner, maxHeight: H * 0.2 })
      : null;
    const name = await signature(colour);
    let y = 0;
    if (words) {
      add('words', words, pad, top);
      add('name', name, pad, top + words.height + 24 * s);
      // even, as a video needs, so the photo reaches the edge of the screen
      y = 2 * Math.round((top + words.height + nameHeight + 60 * s) / 2);
    }
    const room = { top: y, height: H - y, clear: bottom - y };
    const { width = W, height = H } = await sharp(ownPhoto).metadata();
    const shown = Math.min(room.height, Math.round((W * PHOTO_SIDES * height) / width));
    const photo = {
      input: await sharp(ownPhoto).resize({ width: W, height: shown, fit: 'cover', position: 'attention' }).png().toBuffer(),
      width: W,
      height: shown,
      top: y + Math.max(0, Math.round((room.clear - shown) / 2)),
      room,
    };
    const background = await sharp({ create: { width: W, height: H, channels: 3, background: brand.colour } }).png().toBuffer();
    return { width: W, height: H, background, layers, photo };
  }

  if (ownPhoto) {
    // the owner's photo, whole, with the words on a solid panel under it
    const words = card.words
      ? await fittedBlock({ text: card.words, weight: 'bold', size: 68 * s, colour: textColourOn(brand.colour), width: inner, maxHeight: H * 0.26 })
      : null;
    const name = await signature(textColourOn(brand.colour));
    const panel = words ? words.height + name.height + 150 * s : 0;
    const panelTop = H - panel;
    const photo = await sharp(ownPhoto)
      .resize({ width: W, height: Math.round(words ? panelTop : H), fit: 'cover', position: 'attention' })
      .toBuffer();
    const background = await sharp({ create: { width: W, height: H, channels: 3, background: brand.colour } })
      .composite([{ input: photo, left: 0, top: 0 }])
      .png()
      .toBuffer();
    if (words) {
      const block = await shape(W, panel, rect(0, 0, W, panel, brand.colour));
      add('words', await together(W, panel, [
        { block, left: 0, top: 0 },
        { block: words, left: pad, top: 56 * s },
        { block: name, left: pad, top: 56 * s + words.height + 44 * s },
      ]), 0, panelTop);
    }
    return { width: W, height: H, background, layers };
  }

  const footTop = bottom - nameHeight;
  const points = card.points.slice(0, 5);
  const wordsMax = points.length ? 0.26 : o.art ? 0.36 : 0.6;
  const words = await fittedBlock({
    // a card that lost its words still says whose it is
    text: card.words || brand.name || '…',
    weight: 'bold',
    size: (tall ? 122 : 104) * s,
    colour: text,
    width: inner,
    maxHeight: (footTop - top) * wordsMax,
  });

  let y = top;
  if (!points.length && !o.art) {
    // words alone: a short bar, then the line, a little above the middle
    const all = words.height + 60 * s;
    y = top + Math.max(0, (footTop - top - all) * 0.42);
    add('art', await shape(110 * s, 14 * s, rect(0, 0, 110 * s, 14 * s, onBrand ? text : brand.colour, 7 * s)), pad, y);
    y += 60 * s;
  }
  // one or two points leave the drawing nearly as much room as none
  const few = points.length < 3;
  const under = words.height + (points.length ? 56 : 40) * s;
  const listRoom = footTop - y - under - (o.art ? Math.min(W * 0.3, (footTop - y - under) * 0.36) : 0) - 30 * s;
  const row = points.length ? Math.min(listRoom / points.length, (tall ? 215 : 190) * s) : 0;
  // a short list on its own sits a little above the middle, like words do
  if (points.length && !o.art) y += (listRoom - row * points.length) * 0.35;
  add('words', words, pad, y);
  y += under;

  if (points.length) {
    for (const [i, point] of points.entries()) {
      const mark = Math.min((tall ? 76 : 62) * s, row * 0.6) * (card.ordered ? 1 : 0.36);
      const dot = await shape(mark, mark, rect(0, 0, mark, mark, onBrand ? text : brand.colour, mark / 2));
      const number = card.ordered && await textBlock({
        text: String(i + 1), weight: 'bold', size: mark * 0.52, colour: onBrand ? brand.colour : textColourOn(brand.colour), width: mark, maxHeight: mark, align: 'centre',
      });
      const line = await fittedBlock({ text: point, weight: 'medium', size: (tall ? 66 : 48) * s, colour: text, width: inner - mark - 34 * s, maxHeight: row * 0.82 });
      const height = Math.max(mark, line.height);
      add('point', await together(inner, height, [
        { block: dot, left: 0, top: (height - mark) / 2 },
        ...(number ? [{ block: number, left: (mark - number.width) / 2, top: (height - number.height) / 2 }] : []),
        { block: line, left: mark + 34 * s, top: (height - line.height) / 2 },
      ]), pad, y + (row - height) / 2);
      y += row;
    }
  }

  if (o.art) {
    // the drawing on a round of quiet colour, between the words and the name
    const space = footTop - y - 20 * s;
    const across = Math.min(space, W * (!few ? 0.34 : points.length ? 0.66 : 0.84));
    const size = across * 0.8;
    const art = across > 150 * s ? await artBlock(o.art, brand.colour, size) : null;
    if (art) {
      const middle = !few ? W - pad - across / 2 : tall ? W / 2 : W * 0.58;
      const centre = !few ? footTop - 20 * s - across / 2 : y + (footTop - 20 * s - y) / 2;
      shapes.push(`<circle cx="${Math.round(middle)}" cy="${Math.round(centre)}" r="${Math.round(across / 2)}" fill="${onBrand || paper !== PAPER ? PAPER : mix(brand.colour, PAPER, 0.16)}"/>`);
      add('art', art, middle - size / 2, centre - size / 2);
    }
  }

  if (card.words) add('name', await signature(quiet), pad, footTop);

  const background = await sharp({ create: { width: W, height: H, channels: 3, background: ground } })
    .composite([{ input: svg(W, H, shapes.join('')), left: 0, top: 0 }])
    .png()
    .toBuffer();
  return { width: W, height: H, background, layers };
};

// The card as one flat picture.
export const flatten = (card: DrawnCard) =>
  sharp(card.background)
    .composite([
      ...(card.photo ? [{ input: card.photo.input, left: 0, top: card.photo.top }] : []),
      ...card.layers.map((l) => ({ input: l.input, left: l.left, top: l.top })),
    ])
    .png()
    .toBuffer();

export interface MediaInput {
  month: Month;
  idea: MonthIdea;
  brand: CardBrand;
  // the owner's photos, by id
  photos?: Map<string, Buffer>;
  // short clips made from those photos, by the same id
  clips?: Map<string, Buffer>;
}

// The drawing and the photo a card asks for.
export const mediaOf = ({ month, photos }: MediaInput, card: MonthCard) => ({
  art: month.drawings.find((d) => d.shows === card.art)?.svg || null,
  photo: photos?.get(card.photoId) || null,
});

// The finished picture of one idea.
export const ideaPicture = async (input: MediaInput & { width: number; height: number }) => {
  const { month, idea, brand, width, height } = input;
  if (!idea.picture) return null;
  // cards next to each other in the feed look different
  const look = month.ideas.filter((i) => i.picture).indexOf(idea) % 4;
  return flatten(await drawCard({ card: idea.picture, brand, width, height, look, ...mediaOf(input, idea.picture) }));
};
