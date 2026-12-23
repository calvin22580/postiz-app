// OURS: photo touch-ups without an AI service (no OURS_GEMINI_API_KEY), for
// tests, demos and local development. It only adjusts the picture with sharp
// and can't remove anything, so the app labels its results as a demo and
// says plainly what it did. Free and repeatable.
import sharp from 'sharp';
import {
  PhotoEditInput,
  PhotoEditor,
  PhotoEditOutput,
} from '@gitroom/nestjs-libraries/ours/photos/editors/photo.editor';

export const DEMO_PHOTO_MODEL = 'demo';

// How much of the frame the subject keeps in a demo "Plain background".
const FRAME_SCALE = 0.84;

// brighter and a little more colourful, like a light "auto fix"
const brighten = (jpeg: Buffer) => sharp(jpeg).normalise().modulate({ brightness: 1.04, saturation: 1.12 }).sharpen();

export class DemoPhotoEditor implements PhotoEditor {
  readonly name = 'demo' as const;

  async edit(input: PhotoEditInput): Promise<PhotoEditOutput> {
    const done = (image: Buffer): PhotoEditOutput => ({ image, cutout: false, model: DEMO_PHOTO_MODEL, usages: [] });
    switch (input.kind) {
      case 'light':
      // a demo can't remove anything or follow words: it brightens instead,
      // and says so
      case 'remove':
      case 'ask':
        return done(await brighten(input.jpeg).jpeg({ quality: 90 }).toBuffer());
      case 'background': {
        // no cut-out without AI: the whole photo, smaller, on the colour
        const width = Math.round(input.width * FRAME_SCALE);
        const height = Math.round(input.height * FRAME_SCALE);
        const inner = await sharp(input.jpeg).resize({ width, height, fit: 'inside' }).toBuffer();
        const image = await sharp({
          create: { width: input.width, height: input.height, channels: 3, background: input.background || '#FFFFFF' },
        })
          .composite([{ input: inner, gravity: 'centre' }])
          .jpeg({ quality: 90 })
          .toBuffer();
        return done(image);
      }
      case 'sharper': {
        const longest = Math.max(input.width, input.height);
        const scale = Math.min(2, 2048 / longest);
        const image = await sharp(input.jpeg)
          .resize({ width: Math.round(input.width * Math.max(1, scale)), kernel: 'lanczos3' })
          .sharpen({ sigma: 1.2 })
          .jpeg({ quality: 92 })
          .toBuffer();
        return done(image);
      }
    }
  }
}
