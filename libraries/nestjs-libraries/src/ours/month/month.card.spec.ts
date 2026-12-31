// OURS: a month's cards say only what they should, and always come out.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { artPicture, artSvg, drawCard, flatten, VIDEO_SIZE } from './month.card';

const brand = { name: 'Ninepenny Glass Rounds', colour: '#1F6F8B' };
const card = { words: 'Three signs of a blocked gutter', points: [] as string[], ordered: false, art: 'a gutter', photoId: '' };
const art = '<g><rect x="40" y="90" width="320" height="50" rx="10" fill="brand"/><circle cx="200" cy="220" r="30" fill="ink"/></g>';

describe('drawings', () => {
  it('uses the business’s own colour and keeps the shapes', () => {
    const out = artSvg(art, brand.colour)!;
    expect(out).toContain('fill="#1F6F8B"');
    expect(out).toMatch(/<g ><rect [^>]*\/><circle [^>]*\/><\/g>/);
  });

  it('reads either kind of quotes, and a shape with something odd on it', () => {
    expect(artSvg(art.replace(/"/g, "'"), brand.colour)).toBe(artSvg(art, brand.colour));
    expect(artSvg('<circle r="9" fill="ink" xlink:href="#a" data-n=1 />', brand.colour)).toMatch(/<circle r="9" fill="#\w+"\/>/);
  });

  it('leaves out anything that isn’t a plain shape', () => {
    const nasty =
      '<script>alert(1)</script><image href="https://example.test/x.png"/><rect width="9" height="9" fill="url(#a)" style="x" onload="y" transform="rotate(3)"/>' +
      '<text>Free!</text><foreignObject><rect width="1"/></foreignObject><g><circle r="4" fill="#ff0000"/>';
    const out = artSvg(nasty, brand.colour)!;
    expect(out).not.toMatch(/script|href|url|style|onload|text|foreign|Free|ff0000/);
    expect(out).toContain('transform="rotate(3)"');
    // an unfinished group is closed
    expect(out.match(/<g /g)?.length).toBe(out.match(/<\/g>/g)?.length);
  });

  it('is nothing when there is no shape in it', () => {
    expect(artSvg('<text>hello</text>', brand.colour)).toBeNull();
    expect(artSvg('a gutter', brand.colour)).toBeNull();
  });
});

describe('cards', () => {
  const size = { width: 1080, height: 1350 };

  it('draws the words, then the drawing, then the name', async () => {
    const drawn = await drawCard({ card, brand, ...size, art });
    expect(drawn.layers.map((l) => l.role)).toEqual(['words', 'art', 'name']);
    const { width, height, format } = await sharp(await flatten(drawn)).metadata();
    expect([width, height, format]).toEqual([1080, 1350, 'png']);
  });

  it('keeps every part inside the picture and off its neighbours', async () => {
    const points = ['Green streaks down the wall under it', 'Drips where there is no joint at all', 'Plants growing along the edge', 'A damp patch indoors', 'A gutter that sags'];
    for (const look of [0, 1, 2]) {
      const { layers } = await drawCard({ card: { ...card, points }, brand, ...size, look, art });
      for (const [i, l] of layers.entries()) {
        expect(l.left).toBeGreaterThanOrEqual(0);
        expect(l.left + l.width).toBeLessThanOrEqual(size.width);
        expect(l.top + l.height).toBeLessThanOrEqual(size.height);
        if (i && l.role !== 'art') expect(l.top).toBeGreaterThanOrEqual(layers[i - 1].role === 'art' ? 0 : layers[i - 1].top + layers[i - 1].height);
      }
    }
  });

  it('numbers a list only when it is in order', async () => {
    const points = ['House or shop', 'How many floors'];
    const [dots, numbers] = await Promise.all(
      [false, true].map(async (ordered) => flatten(await drawCard({ card: { ...card, points, ordered }, brand, ...size })))
    );
    expect(dots.equals(numbers)).toBe(false);
  });

  it('leaves out shapes far outside the canvas, and names that only JavaScript knows', () => {
    const colour = brand.colour;
    expect(artSvg('<line x2="8000000" y2="40" stroke="ink"/>', colour)).not.toMatch(/8000000/);
    expect(artSvg('<line x2="8e6" y2="40" stroke="ink"/>', colour)).not.toMatch(/8e6/);
    expect(artSvg('<rect constructor="x" toString="y" fill="constructor" width="9" height="9"/>', colour)).toBe('<rect width="9" height="9"/>');
  });

  it('never spends minutes on thousands of tiny dashes, or on shapes blown up', async () => {
    const dashed = `<path d="M0 0${'l400 400l-400 -400'.repeat(600)}" fill="none" stroke="ink" stroke-width="20" stroke-linecap="round" stroke-dasharray="1 1"/>`;
    expect(artSvg(dashed, brand.colour)).not.toMatch(/dasharray/);
    expect(await artPicture(dashed, brand.colour)).not.toBeNull();
    const kept = (transform: string) => /transform/.test(artSvg(`<g transform="${transform}"><circle r="9" fill="ink"/></g>`, brand.colour)!);
    expect(['scale(2000)', 'rotate(9) scale(1 1.5)', 'matrix(9 0 0 9 0 0)', 'skewX(89)'].filter(kept)).toEqual([]);
    expect(['scale(0.85)', 'scale(-1 1)', 'translate(200 40) rotate(30 9 9) scale(.5)'].filter(kept)).toHaveLength(3);
  }, 5000);

  it('shows a drawing on its own to whoever drew it', async () => {
    const { width, height, format } = await sharp((await artPicture(art, brand.colour))!).metadata();
    expect([width, height, format]).toEqual([256, 256, 'png']);
    expect(await artPicture('a gutter', brand.colour)).toBeNull();
  });

  it('puts the words on a panel under the owner’s photo', async () => {
    const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#88AA66' } }).jpeg().toBuffer();
    const drawn = await drawCard({ card: { ...card, photoId: 'p1' }, brand, ...size, photo });
    expect(drawn.layers.map((l) => l.role)).toEqual(['words']);
  });

  it('shows a list rather than the photo when a card has both', async () => {
    const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#88AA66' } }).jpeg().toBuffer();
    for (const shape of [size, VIDEO_SIZE]) {
      const drawn = await drawCard({ card: { ...card, points: ['Selected boots only'], photoId: 'p1' }, brand, ...shape, photo });
      expect(drawn.layers.map((l) => l.role)).toEqual(['words', 'point', 'name']);
      expect(drawn.photo).toBeUndefined();
    }
  });

  it('keeps the words off the owner’s photo in a video, and shows more of a wide one', async () => {
    const shown = async (width: number, height: number) => {
      const photo = await sharp({ create: { width, height, channels: 3, background: '#88AA66' } }).jpeg().toBuffer();
      const drawn = await drawCard({ card: { ...card, photoId: 'p1' }, brand, ...VIDEO_SIZE, photo });
      const words = drawn.layers.map((l) => l.top + l.height);
      expect(drawn.photo!.top).toBeGreaterThanOrEqual(Math.max(...words));
      return drawn.photo!;
    };
    const tall = await shown(900, 1600);
    expect(tall.top + tall.height).toBe(VIDEO_SIZE.height);
    // no more than a third of its width is lost
    expect((await shown(1600, 900)).height).toBe(Math.round((1080 * 1.5 * 9) / 16));
  });

  it('never breaks a long address in two', async () => {
    // capitals and round letters are wider than the rest
    for (const address of ['info@a-very-long-business-name.example', 'handmade@woolcompany.example', 'WWW.MEMORIALMARQUEES.EXAMPLE']) {
      const [words, point] = await Promise.all([
        drawCard({ card: { ...card, words: address, art: '' }, brand, ...size }),
        drawCard({ card: { ...card, points: [address], art: '' }, brand, ...size }),
      ]);
      const height = (drawn: typeof words, role: string) => drawn.layers.find((l) => l.role === role)!.height;
      // one line of small letters, not two or three of large ones
      expect(height(words, 'words')).toBeLessThan(80);
      expect(height(point, 'point')).toBeLessThan(80);
    }
  });

  it('says whose it is when it has no words left', async () => {
    const drawn = await drawCard({ card: { ...card, words: '' }, brand, ...size });
    expect(drawn.layers.map((l) => l.role)).toEqual(['art', 'words']);
  });

  it('still makes a card when a drawing can’t be used', async () => {
    const drawn = await drawCard({ card, brand, ...size, art: '<path d="nonsense"/>' });
    expect(drawn.layers.map((l) => l.role)).toContain('words');
  });
});
