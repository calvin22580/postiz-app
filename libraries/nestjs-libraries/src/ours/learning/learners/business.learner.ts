// OURS: business learning. The adapter between the learning service and
// whatever reads the pages. Claude reads them when ANTHROPIC_API_KEY is set;
// otherwise a deterministic demo learner runs, and its results are labelled.
// Whatever a learner returns is checked by groundFacts, groundLessons and lookedOver.
import { SitePage } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { FoundFact, LookOver, RawFact, SettledFact } from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import { RawLesson, VoiceSample } from '@gitroom/nestjs-libraries/ours/learning/business.voice';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';

export interface FactsOutput {
  facts: RawFact[];
  usages: AiCallUsage[];
}

export interface VoiceInput {
  samples: VoiceSample[];
  // lessons the owner wrote, changed or switched off: theirs win
  settled: { lesson: string; off: boolean }[];
}

export interface VoiceOutput {
  lessons: RawLesson[];
  // what the business stands for and who it is for
  facts: RawFact[];
  usages: AiCallUsage[];
}

export interface LookOverOutput {
  found: LookOver;
  usages: AiCallUsage[];
}

export interface BusinessLearner {
  readonly name: 'anthropic' | 'demo';
  // onCall: after every paid call, so that what it cost is logged and the read
  // counts as moving. When it throws, no more calls are made. When it says
  // false, no more are made either, and what was read so far is kept.
  readFacts(pages: SitePage[], onCall?: (usages: AiCallUsage[]) => Promise<boolean>): Promise<FactsOutput>;
  readVoice(input: VoiceInput): Promise<VoiceOutput>;
  // which facts say again, or against, what another one or a settled one says,
  // and which have a quote that doesn't show them. The settled ones are
  // numbered after the facts.
  lookOver(facts: FoundFact[], settled: SettledFact[]): Promise<LookOverOutput>;
}

// Carries the usage of calls that were billed but failed, so it is still logged.
// "stopped": Claude answered but didn't finish, so asking for less may work.
export class LearnerError extends Error {
  constructor(message: string, public usages: AiCallUsage[] = [], public stopped = false) {
    super(message);
  }
}
