// OURS: adverts from the owner's photos. fal.ai is never called: the maker
// gets a stand-in that paints what each test needs. What starts, stores and
// counts an advert is tested in ../photos.spec.ts, with the photo service.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import {
  ADVERT_LOOKS,
  ADVERT_SHAPES,
  ADVERT_WORDS_SHARE,
  advertEstimateUsd,
  AdvertLook,
  CUTOUT_ESTIMATE_USD,
  CUTOUT_TIMEOUT_MS,
  isPhotoAdvertsEnabled,
  PLATE_ESTIMATE_USD,
  PLATE_TIMEOUT_MS,
  PRODUCT_FOOT,
  SCENE_TIMEOUT_MS,
} from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.config';
import {
  cropToShape,
  finishScene,
  ownProduct,
  placeProduct,
  PRODUCT_CHANGED,
  productBox,
  productDifference,
  sceneStart,
  withPlate,
} from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.image';
import { AdvertMakerError } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.maker';
import { CropAdvertMaker } from '@gitroom/nestjs-libraries/ours/photos/adverts/crop.advert.maker';
import { DemoAdvertMaker } from '@gitroom/nestjs-libraries/ours/photos/adverts/demo.advert.maker';
import { CUTOUT_MODEL, FalAdvertMaker, PLATE_MODEL, SCENE_MODEL, sceneInstruction } from '@gitroom/nestjs-libraries/ours/photos/adverts/fal.advert.maker';
import { createAdvertMaker } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.service';
import { FalCallError, FalFailure, FalRequest } from '@gitroom/nestjs-libraries/ours/fal/fal.client';
import { EDIT_STALE_AFTER_MS } from '@gitroom/nestjs-libraries/ours/photos/photo.config';

const RED = '#C02020';
const photo = (width: number, height: number, colour = RED) =>
  sharp({ create: { width, height, channels: 3, background: colour } }).jpeg().toBuffer();
// a product cut out of a photo: a block of colour, the rest transparent
const cutout = (width: number, height: number, box: { left: number; top: number; width: number; height: number }, colour = RED) =>
  sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: { create: { width: box.width, height: box.height, channels: 4, background: colour } }, left: box.left, top: box.top }])
    .png()
    .toBuffer();
const BOTTLE = () => cutout(1000, 1000, { left: 400, top: 200, width: 200, height: 600 });
// what comes back for "plate": white where each plate shows
const plateMask = (width: number, height: number, ...shapes: string[]) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%"/>${shapes.join('')}</svg>`))
    .removeAlpha()
    .png()
    .toBuffer();
const pixel = async (image: Buffer, left: number, top: number) => {
  const { data } = await sharp(image).removeAlpha().toColourspace('srgb').extract({ left, top, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  return [data[0], data[1], data[2]];
};
const near = (a: number[], b: number[], by = 8) => a.every((v, i) => Math.abs(v - b[i]) <= by);
const dataUrl = (png: Buffer) => 'data:image/png;base64,' + png.toString('base64');
const thrown = async (promise: Promise<unknown>) => promise.then(() => null, (e) => e) as Promise<AdvertMakerError>;

describe('advert settings', () => {
  it('needs photo touch-ups and words on, as well as its own switch', () => {
    const on = { OURS_PHOTO_EDITS: 'true', OURS_PHOTO_WORDS: 'true', OURS_PHOTO_ADVERTS: 'true' };
    expect(isPhotoAdvertsEnabled({})).toBe(false);
    expect(isPhotoAdvertsEnabled(on)).toBe(true);
    for (const key of Object.keys(on)) expect(isPhotoAdvertsEnabled({ ...on, [key]: '' })).toBe(false);
  });

  it('gives up on a try before the photo counts as lost', () => {
    expect(CUTOUT_TIMEOUT_MS + PLATE_TIMEOUT_MS + SCENE_TIMEOUT_MS + 30_000).toBeLessThan(EDIT_STALE_AFTER_MS);
  });

  it('expects a cost for every look that uses AI, and none for the rest', () => {
    for (const { key, ai } of ADVERT_LOOKS) expect(advertEstimateUsd(key) > 0).toBe(ai);
    expect(advertEstimateUsd('nope')).toBe(0);
  });
});

describe('placing the product', () => {
  it('uses the owner’s own pixels for it, and the cut-out’s only at its edge', async () => {
    // the model's copy came back a different colour, with a soft left edge
    const soft = { create: { width: 40, height: 600, channels: 4 as const, background: { r: 0, g: 0, b: 255, alpha: 0.5 } } };
    const copy = await sharp(await cutout(1000, 1000, { left: 400, top: 200, width: 200, height: 600 }, '#0000FF'))
      .composite([{ input: soft, left: 360, top: 200 }])
      .png()
      .toBuffer();
    const mixed = await ownProduct(await photo(1000, 1000), copy);
    const at = async (left: number, top: number) =>
      [...(await sharp(mixed).ensureAlpha().toColourspace('srgb').extract({ left, top, width: 1, height: 1 }).raw().toBuffer())];
    expect(near((await at(500, 500)).slice(0, 3), [0xc0, 0x20, 0x20])).toBe(true);
    expect((await at(500, 500))[3]).toBe(255);
    expect(near((await at(380, 500)).slice(0, 3), [0, 0, 255])).toBe(true);
    expect((await at(380, 500))[3]).toBeGreaterThan(100);
    expect((await at(380, 500))[3]).toBeLessThan(160);
    expect((await at(10, 10))[3]).toBe(0);
    // half the size is the same photo; another shape isn't
    await expect(ownProduct(await photo(2000, 2000), copy)).resolves.toBeInstanceOf(Buffer);
    await expect(ownProduct(await photo(2000, 1000), copy)).rejects.toThrow('cut-out is');
  });

  it('stands it in the middle, clear of the words, in its own proportions, in both shapes', async () => {
    for (const { key, width: W, height: H } of ADVERT_SHAPES) {
      const p = await placeProduct(await BOTTLE(), key);
      expect(Math.abs(p.left + p.width / 2 - W / 2)).toBeLessThanOrEqual(1);
      expect(p.width / p.height).toBeCloseTo(200 / 600, 1);
      expect(p.top).toBeGreaterThan(0);
      expect(p.top + p.height).toBeLessThanOrEqual(H * (1 - ADVERT_WORDS_SHARE));
      expect(PRODUCT_FOOT + ADVERT_WORDS_SHARE).toBeLessThan(1);
      // a small product is only enlarged so far
      expect(p.height).toBe(900);
    }
  });

  it('refuses a cut-out with no product, all of the photo, or a product that runs off the edge', async () => {
    const empty = await cutout(1000, 1000, { left: 500, top: 500, width: 10, height: 10 });
    const whole = await cutout(1000, 1000, { left: 0, top: 0, width: 1000, height: 1000 });
    const cutOff = await cutout(1000, 1000, { left: 600, top: 300, width: 400, height: 400 });
    expect((await thrown(placeProduct(empty, 'square'))).ownerMessage).toContain('one clear product');
    expect((await thrown(placeProduct(whole, 'square'))).ownerMessage).toContain('one clear product');
    expect((await thrown(placeProduct(cutOff, 'square'))).ownerMessage).toContain('cut off at the edge');
    // a sliver touching the edge is fine
    const alpha = Buffer.alloc(100 * 100);
    for (let y = 20; y < 60; y++) alpha.fill(255, y * 100 + 20, y * 100 + 60);
    alpha[50 * 100] = 255;
    expect(productBox(alpha, 100, 100)).toEqual({ left: 0, top: 20, width: 60, height: 40 });
  });

  it('sends a mask that keeps the product and paints the rest, the same size as the picture', async () => {
    for (const { key, width, height } of ADVERT_SHAPES) {
      // Google refuses anything bigger with a mask
      expect(width * height).toBeLessThanOrEqual(2048 * 2048);
      const p = await placeProduct(await BOTTLE(), key);
      const { image, mask } = await sceneStart(p);
      for (const file of [image, mask]) {
        const meta = await sharp(file).metadata();
        expect([meta.format, meta.width, meta.height]).toEqual(['png', width, height]);
      }
      const middle = [Math.round(width / 2), p.top + Math.round(p.height / 2)] as const;
      expect(near(await pixel(mask, ...middle), [0, 0, 0])).toBe(true);
      expect(near(await pixel(mask, 10, 10), [255, 255, 255])).toBe(true);
      expect(near(await pixel(image, ...middle), [0xc0, 0x20, 0x20])).toBe(true);
    }
  });

  it('puts the real product back over whatever was painted, and notices when it was changed', async () => {
    const p = await placeProduct(await BOTTLE(), 'square');
    const { image } = await sceneStart(p);
    expect(await productDifference(image, p)).toBeLessThan(3);
    // painted over, and smaller than asked for
    const painted = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#F0F0F0' } }).png().toBuffer();
    expect(await productDifference(painted, p)).toBeGreaterThan(PRODUCT_CHANGED);
    const done = await finishScene(painted, p);
    const meta = await sharp(done).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 2048, 2048]);
    expect(near(await pixel(done, 1024, p.top + 400), [0xc0, 0x20, 0x20])).toBe(true);
    expect(near(await pixel(done, 10, 10), [0xf0, 0xf0, 0xf0])).toBe(true);
  });

  it('crops a photo to the shape without stretching or enlarging it', async () => {
    const sized = async (width: number, height: number, shape: 'portrait' | 'square') => {
      const meta = await sharp(await cropToShape(await photo(width, height), shape)).metadata();
      return [meta.width, meta.height];
    };
    expect(await sized(1000, 1000, 'square')).toEqual([1000, 1000]);
    expect(await sized(1600, 900, 'square')).toEqual([900, 900]);
    const [w, h] = await sized(1000, 1000, 'portrait');
    expect(h).toBe(1000);
    expect(w! / h!).toBeCloseTo(4 / 5, 1);
  });
});

describe('keeping the plate', () => {
  const FOOD = { left: 400, top: 400, width: 200, height: 200 };
  // a plate round the food, with a fork across its right-hand side
  const PLATE =
    '<circle cx="500" cy="500" r="250" fill="#fff"/><rect x="400" y="400" width="200" height="200"/><rect x="620" y="490" width="200" height="16"/>';
  const alphaAt = async (image: Buffer, left: number, top: number) =>
    (await sharp(image).ensureAlpha().extractChannel(3).extract({ left, top, width: 1, height: 1 }).raw().toBuffer())[0];

  it('puts the plate back under food the cut-out took off it, with no gaps', async () => {
    const got = await withPlate(await photo(1000, 1000, '#2040C0'), await cutout(1000, 1000, FOOD), [await plateMask(1000, 1000, PLATE)]);
    // the plate and the fork on it are the owner's own; the food is on top
    for (const [x, y] of [[300, 500], [500, 700], [700, 498]]) expect(near(await pixel(got, x, y), [0x20, 0x40, 0xc0])).toBe(true);
    expect(near(await pixel(got, 500, 500), [0xc0, 0x20, 0x20])).toBe(true);
    for (const [x, y] of [[300, 500], [700, 498], [500, 500]]) expect(await alphaAt(got, x, y)).toBe(255);
    for (const [x, y] of [[230, 500], [800, 498], [300, 300]]) expect(await alphaAt(got, x, y)).toBe(0);
  });

  // the food with something else beside it, from `from` pixels in to `to`
  const withExtra = async (from: number, to: number, height: number) =>
    sharp(await cutout(1000, 1000, FOOD))
      .composite([{ input: { create: { width: to - from, height, channels: 4, background: RED } }, left: from, top: 480 }])
      .png()
      .toBuffer();

  it('leaves out cutlery that lies apart past its sides, but nothing bigger', async () => {
    const mask = await plateMask(1000, 1000, PLATE);
    // the plate's sides are at 250 and 750; 1,600 of 41,600 pixels, then 3,200
    // of 43,200, are past them
    for (const [from, to, height, shown] of [[780, 820, 40, 0], [780, 860, 40, 255], [180, 220, 40, 0], [140, 220, 40, 255]]) {
      const got = await withPlate(await photo(1000, 1000), await withExtra(from, to, height), [mask]);
      expect([from, to, await alphaAt(got, from + 20, 490)]).toEqual([from, to, shown]);
    }
  });

  it('keeps a thin handle or stick that is joined to the product', async () => {
    const mask = await plateMask(1000, 1000, PLATE);
    for (const [from, to, end] of [[600, 900, 890], [100, 400, 110]]) {
      const got = await withPlate(await photo(1000, 1000), await withExtra(from, to, 10), [mask]);
      expect([end, await alphaAt(got, end, 485)]).toEqual([end, 255]);
    }
    // so one that runs out of the photo is still refused as cut off
    const off = await withPlate(await photo(1000, 1000), await withExtra(600, 1000, 40), [mask]);
    await expect(placeProduct(off, 'portrait')).rejects.toThrow('runs off the edge');
  });

  it('keeps to the plate’s own side when the cut-out kept the plate too', async () => {
    const plated = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><circle cx="500" cy="500" r="255" fill="#c02020"/></svg>'))
      .png()
      .toBuffer();
    const got = await withPlate(await photo(1000, 1000), plated, [await plateMask(1000, 1000, PLATE)]);
    expect(await alphaAt(got, 745, 500)).toBe(255);
    expect(await alphaAt(got, 753, 500)).toBe(0);
  });

  it('finds the plate the product stands on, whichever it is, and at any size', async () => {
    const blue = await photo(1000, 1000, '#2040C0');
    const others = [
      await plateMask(1000, 1000, '<circle cx="150" cy="700" r="120" fill="#fff"/>'),
      await plateMask(1000, 1000, '<circle cx="850" cy="200" r="120" fill="#fff"/>'),
    ];
    const half = await plateMask(500, 500, '<circle cx="250" cy="250" r="125" fill="#fff"/>');
    const got = await withPlate(blue, await cutout(1000, 1000, FOOD), [...others, half]);
    expect(await alphaAt(got, 300, 500)).toBe(255);
    for (const [x, y] of [[150, 700], [850, 200]]) expect(await alphaAt(got, x, y)).toBe(0);
  });

  it('takes a plate only when at least half of the product’s foot is on it', async () => {
    const product = await cutout(1000, 1000, FOOD);
    // the foot is 560 to 600 down and 400 to 600 across
    for (const [across, taken] of [[90, false], [110, true]] as const) {
      const under = await plateMask(1000, 1000, `<rect x="100" y="380" width="${300 + across}" height="260" fill="#fff"/>`);
      expect([across, (await withPlate(await photo(1000, 1000), product, [under])) !== product]).toEqual([across, taken]);
    }
  });

  it('takes no notice of specks, or of a mask that is see-through', async () => {
    const specks = Array.from({ length: 8 }, (_, i) => `<rect x="${20 + i * 120}" y="${40 + (i % 2) * 900}" width="3" height="3" fill="#fff"/>`).join('');
    const mask = await sharp(await plateMask(1000, 1000, PLATE + specks)).ensureAlpha(0.5).png().toBuffer();
    const got = await withPlate(await photo(1000, 1000), await cutout(1000, 1000, FOOD), [mask]);
    for (const [x, y] of [[300, 45], [500, 940], [21, 500]]) expect(await alphaAt(got, x, y)).toBe(0);
    expect(await alphaAt(got, 300, 500)).toBe(255);
  });

  it('fills in what covers the plate’s side, whichever way it is open', async () => {
    const napkin = async (covered: string) =>
      withPlate(await photo(1000, 1000), await cutout(1000, 1000, FOOD), [await plateMask(1000, 1000, `<circle cx="500" cy="500" r="250" fill="#fff"/>${covered}`)]);
    expect(await alphaAt(await napkin('<rect x="650" y="450" width="200" height="100"/>'), 680, 500)).toBe(255);
    expect(await alphaAt(await napkin('<rect x="450" y="150" width="100" height="200"/>'), 500, 320)).toBe(255);
  });

  it('leaves the cut-out alone when there is no plate, or it isn’t under the product', async () => {
    const product = await BOTTLE();
    const behind = await plateMask(1000, 1000, '<circle cx="500" cy="300" r="250" fill="#fff"/>');
    const beside = await plateMask(1000, 1000, '<circle cx="150" cy="700" r="120" fill="#fff"/>');
    for (const found of [[], [behind], [beside, behind]]) expect(await withPlate(await photo(1000, 1000), product, found)).toBe(product);
    const empty = await sharp({ create: { width: 1000, height: 1000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    expect(await withPlate(await photo(1000, 1000), empty, [behind])).toBe(empty);
  });
});

describe('fal.ai advert maker', () => {
  const COST = (endpoint: string, costUsd: number) => ({ provider: 'fal' as const, endpoint, costUsd });
  let requests: FalRequest<any>[];
  beforeEach(() => {
    requests = [];
  });
  // answers each model in turn; `scene` paints from what it was sent
  const maker = (
    scene: (start: Buffer) => Promise<Buffer> = async (start) => start,
    cut: () => Promise<Buffer> = BOTTLE,
    plates: () => Promise<Buffer>[] = () => []
  ) =>
    new FalAdvertMaker({
      run: vi.fn(async (request: FalRequest<any>) => {
        requests.push(request);
        if (request.endpoint === CUTOUT_MODEL) {
          return { output: { image: { url: dataUrl(await cut()) } }, cost: COST(CUTOUT_MODEL, 0.002) };
        }
        if (request.endpoint === PLATE_MODEL) {
          return { output: { masks: (await Promise.all(plates())).map((mask) => ({ url: dataUrl(mask) })) }, cost: COST(PLATE_MODEL, 0.01) };
        }
        const sent = Buffer.from(String((request.input.image_urls as string[])[0]).split(',')[1], 'base64');
        return { output: { images: [{ url: dataUrl(await scene(sent)) }], usage: { cost: 0.0684 } }, cost: COST(SCENE_MODEL, 0.0684) };
      }) as never,
    });
  const input = async (look: AdvertLook) => ({ look, shape: 'portrait' as const, jpeg: await photo(1000, 1000), brandColour: '#1F5F5B' });

  const CUTTING_OUT = [COST(CUTOUT_MODEL, 0.002), COST(PLATE_MODEL, 0.01)];

  it('puts the product on the brand colour with two cheap calls and no scene', async () => {
    const out = await maker().make(await input('colour'));
    expect(requests.map((r) => r.endpoint)).toEqual([CUTOUT_MODEL, PLATE_MODEL]);
    expect(requests.map((r) => r.estimateUsd)).toEqual([CUTOUT_ESTIMATE_USD, PLATE_ESTIMATE_USD]);
    expect(requests[1].input).toMatchObject({ prompt: 'plate', apply_mask: false, return_multiple_masks: true, max_masks: 6, sync_mode: true });
    expect(out).toMatchObject({ model: CUTOUT_MODEL, calls: CUTTING_OUT });
    expect(near(await pixel(out.image, 10, 10), [0x1f, 0x5f, 0x5b])).toBe(true);
    expect(near(await pixel(out.image, 896, 1170), [0xc0, 0x20, 0x20])).toBe(true);
  });

  it('shows food with its plate', async () => {
    const food = () => cutout(1000, 1000, { left: 450, top: 450, width: 100, height: 100 });
    const plate = () => [plateMask(1000, 1000, '<circle cx="500" cy="500" r="200" fill="#fff"/><rect x="450" y="450" width="100" height="100"/>')];
    const without = await sceneStart(await placeProduct(await food(), 'portrait'));
    await maker(undefined, food, plate).make(await input('studio'));
    const mask = Buffer.from(String(requests[2].input.mask_url).split(',')[1], 'base64');
    // where the plate stands above the food is kept, not painted over
    expect(near(await pixel(without.mask, 896, 1200), [255, 255, 255])).toBe(true);
    expect(near(await pixel(mask, 896, 1200), [0, 0, 0])).toBe(true);
  });

  it('paints a scene around the product, keeps the product, and logs every call', async () => {
    const out = await maker(async (start) =>
      // the model repaints everything outside the product
      sharp(start).composite([{ input: { create: { width: 1792, height: 300, channels: 3, background: '#FFFFFF' } }, left: 0, top: 0 }]).png().toBuffer()
    ).make(await input('tabletop'));
    expect(requests.map((r) => r.endpoint)).toEqual([CUTOUT_MODEL, PLATE_MODEL, SCENE_MODEL]);
    expect(out.calls).toEqual([...CUTTING_OUT, COST(SCENE_MODEL, 0.0684)]);
    const { input: sent } = requests[2];
    expect(sent).toMatchObject({ num_images: 1, sync_mode: true });
    // a masked picture comes back at its own size
    expect(sent).not.toHaveProperty('aspect_ratio');
    expect(sent).not.toHaveProperty('resolution');
    expect(String(sent.mask_url)).toMatch(/^data:image\/png;base64,/);
    expect(requests[2].cost?.({ usage: { cost: 0.05 } })).toBe(0.05);
    expect(near(await pixel(out.image, 10, 10), [255, 255, 255])).toBe(true);
    expect(near(await pixel(out.image, 896, 1170), [0xc0, 0x20, 0x20])).toBe(true);
  });

  it('stops before the dear call when the advert has been deleted', async () => {
    const stillWanted = vi.fn(async () => false);
    const e = await thrown(maker().make({ ...(await input('studio')), stillWanted }));
    expect(requests.map((r) => r.endpoint)).toEqual([CUTOUT_MODEL, PLATE_MODEL]);
    expect(e.calls).toEqual(CUTTING_OUT);
    // nothing dear is left to stop on the brand colour
    stillWanted.mockClear();
    await maker().make({ ...(await input('colour')), stillWanted });
    expect(stillWanted).not.toHaveBeenCalled();
  });

  it('asks only for a plain setting, with no words and nothing added', async () => {
    for (const look of ['studio', 'tabletop'] as const) {
      requests = [];
      await maker().make(await input(look));
      const words = String(requests[2].input.prompt);
      expect(words).toBe(sceneInstruction(/looks like (.*)\n/.exec(words)![1]));
      expect(words).not.toContain('undefined');
      expect(words).toContain('Keep the product exactly as it is');
      expect(words).toContain('No words, letters, numbers, prices, logos');
      expect(words).toContain('no other products');
    }
  });

  it('refuses a scene that changed the product, and still says what it cost', async () => {
    const e = await thrown(maker(async () => photo(1792, 2240, '#FFFFFF')).make(await input('studio')));
    expect(e).toBeInstanceOf(AdvertMakerError);
    expect(e.ownerMessage).toContain('didn’t come out right');
    expect(e.calls).toHaveLength(3);
  });

  it('never pays for a scene when there is no product to put in it', async () => {
    const e = await thrown(maker(undefined, () => cutout(1000, 1000, { left: 0, top: 0, width: 1000, height: 1000 })).make(await input('studio')));
    expect(e.calls).toEqual(CUTTING_OUT);
  });

  it('says what went wrong in plain words, with what was charged', async () => {
    for (const [reason, words] of [
      ['refused', 'wouldn’t make an advert'],
      ['busy', 'busy right now'],
      ['timeout', 'took too long'],
      ['account', 'isn’t available right now'],
      ['failed', 'couldn’t finish this advert'],
    ] as const) {
      const failing = new FalAdvertMaker({
        run: (async () => {
          throw new FalCallError(`403 secret detail`, reason, COST(CUTOUT_MODEL, 0.01));
        }) as never,
      });
      const e = await thrown(failing.make(await input('studio')));
      expect(e.ownerMessage).toContain(words);
      expect(e.ownerMessage).not.toContain('secret');
      expect(e.calls).toEqual([COST(CUTOUT_MODEL, 0.01)]);
    }
  });

  it('carries on without a plate when it won’t look for one, and stops on anything else', async () => {
    const looking = (reason: FalFailure) => {
      const made = maker();
      const run = (made as any)._fal.run;
      (made as any)._fal = {
        run: async (request: FalRequest<any>) => {
          if (request.endpoint === PLATE_MODEL) throw new FalCallError('no', reason, COST(PLATE_MODEL, 0.01));
          return run(request);
        },
      };
      return made;
    };
    const out = await looking('refused').make(await input('studio'));
    expect(out.calls).toEqual([...CUTTING_OUT, COST(SCENE_MODEL, 0.0684)]);
    for (const reason of ['timeout', 'busy', 'account', 'failed'] as const) {
      const e = await thrown(looking(reason).make(await input('studio')));
      expect(e).toBeInstanceOf(AdvertMakerError);
      expect(e.calls).toEqual(CUTTING_OUT);
    }
  });

  it('doesn’t blame the photo service when our own work on the picture fails', async () => {
    const e = await thrown(maker(undefined, async () => Buffer.from('not a picture')).make(await input('studio')));
    expect(e.ownerMessage).toBe('Something went wrong with the advert. Please try again.');
    expect(e.calls).toEqual(CUTTING_OUT);
  });
});

describe('adverts without AI', () => {
  it('uses the demo without a key, and never AI for the photo as it is', async () => {
    delete process.env.OURS_FAL_API_KEY;
    expect(createAdvertMaker('studio').name).toBe('demo');
    process.env.OURS_FAL_API_KEY = 'k';
    expect(createAdvertMaker('studio').name).toBe('fal');
    expect(createAdvertMaker('photo').name).toBe('ours');
    delete process.env.OURS_FAL_API_KEY;
  });

  it('makes every look in both shapes, for nothing', async () => {
    for (const { key: shape, width, height } of ADVERT_SHAPES) {
      for (const look of ['colour', 'studio', 'tabletop'] as const) {
        const out = await new DemoAdvertMaker().make({ look, shape, jpeg: await photo(1600, 900), brandColour: '#1F5F5B' });
        const meta = await sharp(out.image).metadata();
        expect([meta.width, meta.height, out.calls]).toEqual([width, height, []]);
      }
      const crop = await new CropAdvertMaker().make({ look: 'photo', shape, jpeg: await photo(1600, 900), brandColour: '#1F5F5B' });
      const meta = await sharp(crop.image).metadata();
      expect(meta.height).toBe(900);
    }
  });
});
