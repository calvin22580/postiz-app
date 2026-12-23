// OURS: photo touch-ups, "Ask for a change". Before the photo editor sees the
// owner's words, a checker decides whether the change keeps the photo
// truthful: Claude when ANTHROPIC_API_KEY is set, otherwise a demo checker
// with a few plain rules (the demo editor can't follow words anyway). A
// refused request costs the owner nothing and says why.
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';

// why a request can't be done
export const REFUSAL_REASONS = ['person', 'adds', 'hides', 'sale', 'place', 'words', 'unclear', 'other'] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

export interface PhotoRequestCheckOutput {
  // null: the change can go ahead
  refused: RefusalReason | null;
  usages: AiCallUsage[];
}

export interface PhotoRequestChecker {
  readonly name: 'anthropic' | 'demo';
  check(request: string): Promise<PhotoRequestCheckOutput>;
}

export class PhotoRequestCheckerError extends Error {
  constructor(message: string, public readonly usages: AiCallUsage[] = []) {
    super(message);
  }
}

// What the owner reads. Always our own words, never the model's.
export const REFUSAL_MESSAGES: Record<RefusalReason, string> = {
  person: 'We can’t change how people look. Try the light, the background or something in the way instead.',
  adds: 'We can’t add something that wasn’t there. Take a photo with it in and upload that instead.',
  hides: 'We can’t hide damage or wear, because customers would see something that isn’t true.',
  sale: 'We can’t change what you sell or the work you’ve done, such as its size, colour or how much there is.',
  place: 'We can’t change the building, room or place in your photo. Try the light or taking away clutter instead.',
  words: 'We can’t ask AI to write on your photo, because it often gets words wrong.',
  unclear: 'We’re not sure what to change. Say what and where, for example “make it look like early evening light”.',
  other: 'We can’t make this change. Try the light, the background or something in the way instead.',
};
