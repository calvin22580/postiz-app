// OURS: photo touch-ups, "Ask for a change". Used with no ANTHROPIC_API_KEY,
// when the demo editor runs too: a few plain word rules, so the app and tests
// show what a refused request looks like. Never used with the real editor
// (isPhotoAskEnabled).
import {
  PhotoRequestChecker,
  PhotoRequestCheckOutput,
  RefusalReason,
} from '@gitroom/nestjs-libraries/ours/photos/checkers/photo.request.checker';

const RULES: [RefusalReason, RegExp][] = [
  ['hides', /\b(crack|damage|dent|stain|mould|mold|rust|scratch|defect|damp)/i],
  ['person', /\b(thinner|slimmer|younger|older|wrinkles?|teeth|smile|skin|face|hair|muscles?)\b/i],
  ['words', /\b(write|text|words?|caption|price|says?|saying)\b/i],
  ['adds', /\b(add|insert|include|put in|more people|crowd|award)\b/i],
];

export class DemoPhotoRequestChecker implements PhotoRequestChecker {
  readonly name = 'demo' as const;

  async check(request: string): Promise<PhotoRequestCheckOutput> {
    return { refused: RULES.find(([, rule]) => rule.test(request))?.[0] ?? null, usages: [] };
  }
}
