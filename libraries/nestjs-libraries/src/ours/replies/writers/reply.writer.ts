// OURS: the adapter between the reply service and whatever writes the words,
// like CampaignWriter for campaigns. Claude is used when ANTHROPIC_API_KEY is
// set; otherwise a deterministic demo writer runs and the screen says so.
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { ReplyAsk, ReplyFact } from '@gitroom/nestjs-libraries/ours/replies/reply.plan';

export interface ReplyWriterInput {
  ask: ReplyAsk;
  // the owner's note (field "note") and the profile's facts
  facts: ReplyFact[];
  tone: string;
  // what brand memory has learned about the owner's style. A preference,
  // never a fact.
  brandBrief?: string;
  // what was wrong with the last try, which nobody has seen
  rejected?: { reply: string; problems: string[] };
}

export interface ReplyWriterOutput {
  raw: { reply?: unknown; missing?: unknown; cares?: unknown };
  usages: AiCallUsage[];
}

export interface ReplyWriter {
  readonly name: 'anthropic' | 'demo';
  write(input: ReplyWriterInput): Promise<ReplyWriterOutput>;
}
