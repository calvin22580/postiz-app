// OURS: used with no ANTHROPIC_API_KEY (local development, tests, demos). It
// can't see a photo, so it says nothing about one.
import { PhotoReader, PhotoReaderOutput } from '@gitroom/nestjs-libraries/ours/photos/readers/photo.reader';

export class DemoPhotoReader implements PhotoReader {
  readonly name = 'demo' as const;

  async read(photos: Buffer[]): Promise<PhotoReaderOutput> {
    return { shows: photos.map(() => 'One of the owner’s own photos.'), usages: [] };
  }
}
