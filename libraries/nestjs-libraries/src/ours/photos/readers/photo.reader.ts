// OURS: says what the owner's photos show, so the writer of a hands-off month
// can choose them and write about them: Claude when ANTHROPIC_API_KEY is set,
// otherwise a demo reader that only says there is a photo.
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';

export interface PhotoReaderOutput {
  // what can be seen in each photo, in the order they were given: empty for
  // one that shouldn't be posted, null for one that wasn't answered
  shows: (string | null)[];
  usages: AiCallUsage[];
}

export interface PhotoReader {
  readonly name: 'anthropic' | 'demo';
  // JPEGs, small enough to send
  read(photos: Buffer[]): Promise<PhotoReaderOutput>;
}

export class PhotoReaderError extends Error {
  constructor(message: string, public readonly usages: AiCallUsage[] = []) {
    super(message);
  }
}
