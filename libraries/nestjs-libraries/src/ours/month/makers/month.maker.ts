// OURS: the adapter between the hands-off month and whatever writes it. Three
// makers follow it: our own steps on the Messages API
// (anthropic.month.maker.ts), one Managed Agents session
// (managed.month.maker.ts), and a labelled demo that needs no key
// (demo.month.maker.ts). All three get the same facts and rules, and
// monthProblems() checks whatever comes back.
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { Month, MonthFact, MonthPhoto, MonthPlatform } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { MonthProblem } from '@gitroom/nestjs-libraries/ours/month/month.check';

export interface MonthMakerInput {
  // everything the business has said about itself that the owner confirmed,
  // and the UK dates that fall in the month
  facts: MonthFact[];
  tone: string;
  // lessons on how the business sounds (brand memory). Never facts
  voice: string[];
  // its own earlier posts, for the voice only. Never facts
  pastPosts?: string[];
  // what earlier months were about, so this one doesn't repeat them
  recentTitles?: string[];
  // its own colour (#RRGGBB), which its drawings will use
  colour?: string;
  // the owner's own photos, which the month may use
  photos?: MonthPhoto[];
  platforms: MonthPlatform[];
  // the month's first Monday, YYYY-MM-DD
  from: string;
}

export interface MonthMakerOutput {
  month: Month;
  // what the checks still doubt, for the owner to look at
  doubts: MonthProblem[];
  // pieces left out because they broke a hard rule twice, and why
  dropped: MonthProblem[];
  usages: AiCallUsage[];
  // charges that aren't tokens (a Managed Agents session's running time)
  otherCostUsd: number;
  steps: { name: string; seconds: number; note?: string }[];
}

export interface MonthMaker {
  readonly name: string;
  make(input: MonthMakerInput): Promise<MonthMakerOutput>;
}

// A call that was billed but failed still carries its usage, so it is logged.
export class MonthMakerError extends Error {
  constructor(message: string, public usages: AiCallUsage[] = [], public otherCostUsd = 0) {
    super(message);
  }
}
