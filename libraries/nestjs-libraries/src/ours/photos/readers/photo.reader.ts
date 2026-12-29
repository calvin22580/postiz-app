// OURS: says what one of the owner's photos shows, so the writer of a
// hands-off month can choose it and write about it: Claude when
// ANTHROPIC_API_KEY is set, otherwise a demo reader that only says there is a
// photo.
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { PhotoLeftOut } from '@gitroom/nestjs-libraries/ours/photos/photo.config';

export interface PhotoReaderOutput {
  // what can be seen in it, or nothing when it shouldn't be posted
  shows: string;
  leftOut: PhotoLeftOut | null;
  usages: AiCallUsage[];
}

export interface PhotoReader {
  readonly name: 'anthropic' | 'demo';
  // a JPEG, small enough to send
  read(photo: Buffer): Promise<PhotoReaderOutput>;
}

export class PhotoReaderError extends Error {
  constructor(message: string, public readonly usages: AiCallUsage[] = []) {
    super(message);
  }
}
