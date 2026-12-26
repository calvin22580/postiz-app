// OURS: adverts from the owner's photos, on fal.ai. BiRefNet cuts the product
// out of the photo; SAM 3.1 looks for a plate under it, which the cut-out often
// loses; Google's Nano Banana 3 paints a plain setting around it, with a mask
// that keeps the product as it is; then the owner's own product goes back on
// top. No words from the owner reach any of them.
import { Logger } from '@nestjs/common';
import { FalCallError, FalClient, falImage, FalRequest } from '@gitroom/nestjs-libraries/ours/fal/fal.client';
import {
  AdvertLook,
  CUTOUT_ESTIMATE_USD,
  CUTOUT_TIMEOUT_MS,
  PLATE_ESTIMATE_USD,
  PLATE_TIMEOUT_MS,
  SCENE_ESTIMATE_USD,
  SCENE_TIMEOUT_MS,
} from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.config';
import {
  finishScene,
  onColour,
  ownProduct,
  placeProduct,
  PRODUCT_CHANGED,
  productDifference,
  sceneStart,
  withPlate,
} from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.image';
import {
  AdvertCall,
  AdvertInput,
  AdvertMaker,
  AdvertMakerError,
  AdvertOutput,
} from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.maker';

// Model ids and inputs: fal.ai/models/<id>/api
export const CUTOUT_MODEL = 'fal-ai/birefnet/v2';
export const PLATE_MODEL = 'fal-ai/sam-3-1/image';
export const SCENE_MODEL = 'google/nano-banana-3/edit';

// what is painted around the product, in the looks with a scene
const SETTINGS: Partial<Record<AdvertLook, string>> = {
  studio:
    'a professional studio product photograph: a plain, seamless backdrop in one soft neutral colour, gentle even light from the upper left, and a soft natural shadow where the product stands.',
  tabletop:
    'the product standing on a plain, clean wooden table beside a window, in soft natural morning light, with a plain, softly out-of-focus wall behind it and a natural shadow on the table.',
};

export const sceneInstruction = (setting: string) =>
  `This is a small business's real product, cut out of a photo they took, on a grey placeholder background. The finished picture advertises that product, so it must show it truthfully.

Task: replace only the grey background, so the picture looks like ${setting}

Rules:
- Keep the product exactly as it is: the same shape, size, position, colours, texture, labels, wording and condition. Do not redraw, retouch, relight, move, turn, crop or duplicate it.
- Show nothing else: no other products, objects, food, plants, packaging, props, people, hands or animals.
- Show the setting from the same angle as the product. If the product was photographed from above, such as a dish, it lies flat on the surface and the picture looks straight down on both, with no wall or horizon.
- No words, letters, numbers, prices, logos, badges, borders or watermarks anywhere outside the product.
- Keep the bottom quarter and the top of the picture plain and uncluttered.
- It must look like a real photograph, not an illustration or a render.`;

interface CutoutOutput {
  image?: { url?: string };
}
interface PlatesOutput {
  // one for each plate found, white where it shows
  masks?: { url?: string }[];
}
interface SceneOutput {
  images?: { url?: string }[];
  usage?: { cost?: number };
}

const png = (image: Buffer) => `data:image/png;base64,${image.toString('base64')}`;

const OWNER_MESSAGES = {
  refused: 'Our photo service wouldn’t make an advert from this photo. Try another photo or another look.',
  busy: 'Our photo service is busy right now. Please try again in a few minutes.',
  timeout: 'The advert took too long to make. Please try again.',
  account: 'Our photo service isn’t available right now. Please try again later.',
  failed: 'Our photo service couldn’t finish this advert. Please try again.',
};
const SOMETHING_ELSE = 'Something went wrong with the advert. Please try again.';

export class FalAdvertMaker implements AdvertMaker {
  readonly name = 'fal' as const;
  private _logger = new Logger(FalAdvertMaker.name);

  constructor(private _fal: Pick<FalClient, 'run'>) {}

  async make(input: AdvertInput): Promise<AdvertOutput> {
    const calls: AdvertCall[] = [];
    const image_url = `data:image/jpeg;base64,${input.jpeg.toString('base64')}`;
    try {
      const cut = await this.call<CutoutOutput>(calls, {
        endpoint: CUTOUT_MODEL,
        input: {
          image_url,
          // the one made for any size, at the size uploads are kept
          model: 'General Use (Dynamic)',
          operating_resolution: '2048x2048',
          refine_foreground: true,
          output_format: 'png',
          sync_mode: true,
        },
        timeoutMs: CUTOUT_TIMEOUT_MS,
        estimateUsd: CUTOUT_ESTIMATE_USD,
      });
      const plates = await this.plates(calls, image_url);
      const found = await Promise.all(plates.map((mask) => falImage(mask.url)));
      const cutout = await withPlate(input.jpeg, await falImage(cut.image?.url), found);
      const product = await placeProduct(await ownProduct(input.jpeg, cutout), input.shape);
      const setting = SETTINGS[input.look];
      if (!setting) {
        return { image: await onColour(product, input.brandColour), model: CUTOUT_MODEL, calls };
      }
      const start = await sceneStart(product);
      if (input.stillWanted && !(await input.stillWanted())) {
        throw new AdvertMakerError('no longer wanted', SOMETHING_ELSE);
      }
      const painted = await this.call<SceneOutput>(calls, {
        endpoint: SCENE_MODEL,
        input: {
          prompt: sceneInstruction(setting),
          image_urls: [png(start.image)],
          // it comes back the size it was sent, so no shape or size is asked for
          mask_url: png(start.mask),
          num_images: 1,
          output_format: 'png',
          sync_mode: true,
        },
        timeoutMs: SCENE_TIMEOUT_MS,
        estimateUsd: SCENE_ESTIMATE_USD,
        cost: (output) => output.usage?.cost,
      });
      const scene = await falImage(painted.images?.[0]?.url);
      const difference = await productDifference(scene, product);
      if (difference > PRODUCT_CHANGED) {
        throw new AdvertMakerError(
          `the scene changed the product (difference ${difference.toFixed(1)})`,
          'The setting didn’t come out right around your product. Please try again, or choose another look.'
        );
      }
      return { image: await finishScene(scene, product), model: SCENE_MODEL, calls };
    } catch (e) {
      if (e instanceof FalCallError) {
        // our key or our fal.ai balance: every advert fails until it is fixed
        if (e.reason === 'account') this._logger.error(`fal.ai refused our account: ${e.message}`);
        throw new AdvertMakerError(e.message, OWNER_MESSAGES[e.reason], calls);
      }
      if (e instanceof AdvertMakerError) throw new AdvertMakerError(e.message, e.ownerMessage, calls);
      throw new AdvertMakerError((e as Error)?.message, SOMETHING_ELSE, calls);
    }
  }

  private async plates(calls: AdvertCall[], image_url: string) {
    try {
      const { masks } = await this.call<PlatesOutput>(calls, {
        endpoint: PLATE_MODEL,
        input: {
          image_url,
          // of 22 real photos it found one in all seven with a plate, and in no other
          prompt: 'plate',
          apply_mask: false,
          return_multiple_masks: true,
          // a table for two can hold more than the usual three
          max_masks: 6,
          output_format: 'png',
          sync_mode: true,
        },
        timeoutMs: PLATE_TIMEOUT_MS,
        estimateUsd: PLATE_ESTIMATE_USD,
      });
      return masks || [];
    } catch (e) {
      // most products have no plate, so a photo it won't look at isn't lost
      if (e instanceof FalCallError && e.reason === 'refused') return [];
      throw e;
    }
  }

  private async call<Output>(calls: AdvertCall[], request: FalRequest<Output>) {
    try {
      const { output, cost } = await this._fal.run<Output>(request);
      calls.push(cost);
      return output;
    } catch (e) {
      if (e instanceof FalCallError) calls.push(e.cost);
      throw e;
    }
  }
}
