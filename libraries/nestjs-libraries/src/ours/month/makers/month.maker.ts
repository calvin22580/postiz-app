// OURS: the adapter between the hands-off month and whatever writes it. Three
// makers follow it: our own steps on the Messages API
// (anthropic.month.maker.ts), one Managed Agents session
// (managed.month.maker.ts), and a labelled demo that needs no key
// (demo.month.maker.ts). All three get the same facts and rules, and
// monthProblems() checks whatever comes back.
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { Month, MonthClash, MonthFact, MonthIdea, MonthPastPost, MonthPhoto, MonthPlatform, MonthRefusal } from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { MonthProblem } from '@gitroom/nestjs-libraries/ours/month/month.check';

export interface MonthMakerInput {
  // whose month it is: its id, never sent to a model. Its times of day, and
  // which dates it gets, are picked by it
  business: string;
  // everything the business has said about itself that the owner confirmed,
  // and the UK dates that fall in the month
  facts: MonthFact[];
  tone: string;
  // lessons on how the business sounds (brand memory). Never facts
  voice: string[];
  // its own earlier posts, for the voice only. Never facts
  pastPosts?: MonthPastPost[];
  // posts of ours the owner turned down, which never come back
  refused?: MonthRefusal[];
  // posts of ours the owner changed: our words, and theirs
  edits?: { before: string; after: string }[];
  // posts of ours that went down well with the owner or their followers: more
  // like these, never the same again
  liked?: string[];
  // what earlier months were about, so this one doesn't repeat them
  recentTitles?: string[];
  // what last month's posts said and the day each goes out (YYYY-MM-DD), so
  // this month doesn't contradict them. Never facts
  recentPosts?: { on: string; text: string }[];
  // its own colour (#RRGGBB), which its drawings will use
  colour?: string;
  // the owner's own photos, which the month may use
  photos?: MonthPhoto[];
  platforms: MonthPlatform[];
  // the month's first Monday, YYYY-MM-DD
  from: string;
  // told of each call as it is billed, so its cost is known even when a
  // restart cuts the month off
  onCall?: (usage: AiCallUsage, checking: boolean) => void;
}

export interface MonthMakerOutput {
  month: Month;
  // what the checks still doubt, for the owner to look at
  doubts: MonthProblem[];
  // pieces left out because they broke a hard rule twice, and why
  dropped: MonthProblem[];
  // the writer's calls and the Checker's, which are logged as two features
  usages: AiCallUsage[];
  checkUsages: AiCallUsage[];
  // cost not priced by tokens (a Managed Agents session's running time), in USD
  extraCostUsd: number;
  steps: { name: string; seconds: number; note?: string }[];
}

export interface MonthMaker {
  readonly name: 'anthropic' | 'managed' | 'demo';
  make(input: MonthMakerInput): Promise<MonthMakerOutput>;
}

// One piece of news, for a month that is already written.
export interface MonthNewsInput extends MonthMakerInput {
  // its id, which the idea written from it gets
  id: string;
  // the owner's own words, as a fact of the month (it is in `facts` too)
  news: MonthFact;
  // the posts still to come, worded as they are now
  month: Month;
  // the first day and time a post can still go out
  earliest: Pick<MonthIdea, 'day' | 'time'>;
}

export interface MonthNewsOutput {
  idea: MonthIdea | null;
  needs: string;
  forUs: boolean;
  // the last day the note holds (YYYY-MM-DD), or empty
  trueUntil: string;
  clashes: MonthClash[];
  doubts: MonthProblem[];
  usages: AiCallUsage[];
  checkUsages: AiCallUsage[];
}

// What takes the owner's news: our own steps, or the demo.
export interface MonthNewsWriter {
  addNews(input: MonthNewsInput): Promise<MonthNewsOutput>;
}

// For the owner, when what went wrong is for us.
export const NOT_WRITTEN = 'This month couldn’t be written. Please try again.';

// A call that was billed but failed still carries its usage, so it is logged.
// ownerMessage is what the owner may see, when the message itself is for us.
export class MonthMakerError extends Error {
  constructor(
    message: string,
    public usages: AiCallUsage[] = [],
    public checkUsages: AiCallUsage[] = [],
    public extraCostUsd = 0,
    public readonly ownerMessage = message
  ) {
    super(message);
  }
}

export const monthModel = () => process.env.OURS_AI_MONTH_MODEL || 'claude-opus-5-6';
export const monthCheckModel = () => process.env.OURS_AI_MONTH_CHECK_MODEL || 'claude-sonnet-5-6';
export const monthDrawModel = () => process.env.OURS_AI_MONTH_DRAW_MODEL || 'claude-sonnet-5-6';
