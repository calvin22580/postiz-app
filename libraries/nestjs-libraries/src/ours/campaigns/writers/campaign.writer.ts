// OURS: the adapter between the campaign service and whatever writes the
// words, like BlogWriter for blog posts. Claude is used when
// ANTHROPIC_API_KEY is set; otherwise a deterministic demo writer runs and
// the campaign is labelled as a demo. Whatever comes back goes through
// checkCampaign before the owner sees it.
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { CaptionPlatform } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  CampaignBrief,
  CampaignFact,
  CampaignMoment,
} from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';

export interface CampaignWriterInput {
  brief: CampaignBrief;
  // what the owner told us (field "campaign") and the profile's facts
  facts: CampaignFact[];
  tone: string;
  moments: CampaignMoment[];
  // each platform with the characters left once the small print is on
  platforms: { key: CaptionPlatform; room: number }[];
  // Content engine E4: what brand memory has learned about the owner's
  // style. A preference, never a fact.
  brandBrief?: string;
}

// What a writer returns before checking.
export interface RawCampaign {
  posts?: { moment?: number; theme?: string; captions?: { platform?: string; text?: string }[] }[];
  google?: { headlines?: string[]; descriptions?: string[]; paths?: string[] };
  meta?: { texts?: string[]; headline?: string; description?: string };
  email?: { subject?: string; preview?: string; paragraphs?: string[]; button?: string };
  website?: { headline?: string; text?: string };
  window?: { headline?: string; line?: string };
}

export interface CampaignWriterOutput {
  raw: RawCampaign;
  usages: AiCallUsage[];
}

export interface CampaignWriter {
  readonly name: 'anthropic' | 'demo';
  write(input: CampaignWriterInput): Promise<CampaignWriterOutput>;
}
