// OURS: draws the pictures of a hands-off month: a post's card, or one scene
// of a video. The words come from the month, the colours and logo from the
// business's brand kit, and the small drawing from simple shapes the AI
// describes as SVG, which we rebuild from an allowed list before drawing it.
// A card comes back in layers, so a video can bring them in one by one
// (month.video.ts) and a picture can be the same card laid flat.
import sharp from 'sharp';
import {
  accentOnPaper,
  DARK_TEXT,
  PAPER,
  textColourOn,
} from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { Block, rect, svg, textBlock, tiledLogo } from '@gitroom/nestjs-libraries/ours/graphics/graphic.renderer';
import { ART_COLOURS, ART_SIZE, MonthCard } from '@gitroom/nestjs-libraries/ours/month/month.plan';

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
}

// Room the video apps cover with their own buttons and captions.
export const VIDEO_SIZE = { width: 1080, height: 1920, top: 190, bottom: 430 };

const mix = (a: string, b: string, share: number) =>
  '#' +
  [1, 3, 5]
    .map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');

// One warm colour beside the brand's own; a cool one when the brand is warm.
const accentFor = (brand: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(brand.slice(i, i + 2), 16));
  return r > 170 && g > 110 && b < 120 ? '#2F7F86' : '#F2B544';
};

const artColours = (brand: string): Record<(typeof ART_COLOURS)[number], string> => ({
  ink: DARK_TEXT,
  brand,
  soft: mix(brand, PAPER, 0.28),
  white: '#FFFFFF',
  accent: accentFor(brand),
});

const ART_TAGS = ['g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'];
const ART_NUMBERS = [
  'd', 'points', 'transform', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'stroke-width', 'stroke-dasharray', 'opacity', 'fill-opacity',
];
const ART_WORDS: Record<string, string[]> = {
  'stroke-linecap': ['round', 'butt', 'square'],
  'stroke-linejoin': ['round', 'miter', 'bevel'],
};
const ART_MAX_LENGTH = 12_000;

// The drawing, rebuilt from the shapes, numbers and colour names we know.
// Everything else in it is left behind: no text, images, links or styles.
export const artSvg = (raw: string, brand: string) => {
  const colours = artColours(brand);
  const open: string[] = [];
  let body = '';
  for (const [, close, tag, attributes, self] of raw
    .slice(0, ART_MAX_LENGTH)
    .matchAll(/<(\/?)([a-z]+)((?:\s+[a-z0-9-]+\s*=\s*"[^"<>]*")*)\s*(\/?)>/gi)) {
    if (!ART_TAGS.includes(tag)) continue;
    if (close) {
      if (open[open.length - 1] === tag) body += `</${open.pop()}>`;
      continue;
    }
    const kept = [...attributes.matchAll(/([a-z0-9-]+)\s*=\s*"([^"]*)"/gi)].flatMap(([, name, value]) => {
      if (name === 'fill' || name === 'stroke') {
        const colour = value === 'none' ? 'none' : colours[value as keyof typeof colours];
        return colour ? [`${name}="${colour}"`] : [];
      }
      if (ART_NUMBERS.includes(name)) return /^[-+.,\d\sa-z()]*$/i.test(value) ? [`${name}="${value}"`] : [];
      return ART_WORDS[name]?.includes(value) ? [`${name}="${value}"`] : [];
    });
    const isShape = tag !== 'g';
    body += `<${tag} ${kept.join(' ')}${isShape || self ? '/' : ''}>`;
    if (!isShape && !self) open.push(tag);
  }
  while (open.length) body += `</${open.pop()}>`;
  return /<(?!g)[a-z]/.test(body) ? body : null;
};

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

const shape = async (width: number, height: number, body: string): Promise<Block> => ({
  input: await sharp(svg(Math.round(width), Math.round(height), body)).png().toBuffer(),
  width: Math.round(width),
  height: Math.round(height),
});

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

export const drawCard = async (o: CardOptions): Promise<DrawnCard> => {
  const { card, brand, width: W, height: H } = o;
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
    if (brand.logo) {
      const tile = await tiledLogo(brand.logo, Math.round(nameHeight), W * 0.32);
      parts.push({ block: await shape(tile.tileWidth, tile.tileHeight, rect(0, 0, tile.tileWidth, tile.tileHeight, '#FFFFFF', 14 * s)), left: 0, top: 0 });
      parts.push({ block: tile.inner, left: tile.pad, top: (tile.tileHeight - tile.inner.height) / 2 });
      left = tile.tileWidth + 22 * s;
    }
    const name = await textBlock({ text: brand.name, weight: 'medium', size: 34 * s, colour, width: inner - left, maxHeight: nameHeight });
    parts.push({ block: name, left, top: (nameHeight - name.height) / 2 });
    return together(left + name.width, nameHeight, parts);
  };

  if (o.photo) {
    // the owner's photo, whole, with the words on a solid panel under it
    const words = card.words
      ? await textBlock({ text: card.words, weight: 'bold', size: (tall ? 84 : 68) * s, colour: textColourOn(brand.colour), width: inner, maxHeight: H * 0.26 })
      : null;
    const name = await signature(textColourOn(brand.colour));
    const panel = words ? words.height + name.height + 150 * s : 0;
    const panelTop = bottom + (o.bottom ? 40 * s : pad) - panel;
    const photo = await sharp(o.photo)
      .rotate()
      .resize({ width: W, height: Math.round(words && !o.bottom ? panelTop : H), fit: 'cover', position: 'attention' })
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
  const words = await textBlock({
    // a card that lost its words still says whose it is
    text: card.words || brand.name,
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
  add('words', words, pad, y);
  y += words.height + (points.length ? 56 : 40) * s;

  if (points.length) {
    const artSize = o.art ? Math.min(W * 0.3, (footTop - y) * 0.36) : 0;
    const room = footTop - y - artSize - 30 * s;
    const row = Math.min(room / points.length, (tall ? 215 : 190) * s);
    for (const [i, point] of points.entries()) {
      const mark = Math.min((tall ? 76 : 62) * s, row * 0.6);
      const dot = await shape(mark, mark, rect(0, 0, mark, mark, onBrand ? text : brand.colour, mark / 2));
      const number = await textBlock({
        text: String(i + 1), weight: 'bold', size: mark * 0.52, colour: onBrand ? brand.colour : textColourOn(brand.colour), width: mark, maxHeight: mark, align: 'centre',
      });
      const line = await textBlock({ text: point, weight: 'medium', size: (tall ? 66 : 48) * s, colour: text, width: inner - mark - 34 * s, maxHeight: row * 0.82 });
      const height = Math.max(mark, line.height);
      add('point', await together(inner, height, [
        { block: dot, left: 0, top: (height - mark) / 2 },
        { block: number, left: (mark - number.width) / 2, top: (height - number.height) / 2 },
        { block: line, left: mark + 34 * s, top: (height - line.height) / 2 },
      ]), pad, y + (row - height) / 2);
      y += row;
    }
  }

  if (o.art) {
    // the drawing on a round of quiet colour, between the words and the name
    const space = footTop - y - 20 * s;
    const across = points.length ? Math.min(W * 0.34, space) : Math.min(space, W * 0.84);
    const size = across * 0.8;
    const art = across > 150 * s ? await artBlock(o.art, brand.colour, size) : null;
    if (art) {
      const middle = points.length ? W - pad - across / 2 : tall ? W / 2 : W * 0.58;
      const centre = points.length ? footTop - 20 * s - across / 2 : y + (footTop - 20 * s - y) / 2;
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
    .composite(card.layers.map((l) => ({ input: l.input, left: l.left, top: l.top })))
    .png()
    .toBuffer();
