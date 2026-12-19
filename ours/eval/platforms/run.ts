// OURS: weekly posts for every channel. The real caption writer (the app's
// prompt and model) writes one week for each fictional business in the
// unseen Checker set, three platforms at a time as a plan allows, and the
// app's hard rules check each caption. The run reports, per platform, how many
// captions were kept, why any were dropped, and how close they came to the
// platform's limits, and lists every kept caption for reading.
// Writes runs/<time>/summary.md and runs/<time>/captions.md.
// How to run, and what it costs: ours/eval/README.md.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import dayjs from 'dayjs';
import Anthropic from '@anthropic-ai/sdk';
import { countLength } from '@gitroom/helpers/utils/count.length';
import { CAPTION_PLATFORMS, CaptionFact, CaptionPlatform, POSTING_DAYS } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { groundCaptions } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { CaptionWriter, CaptionWriterWithUsageError } from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { AnthropicCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/anthropic.caption.writer';
import { DemoCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/demo.caption.writer';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';

interface Profile {
  name: string;
  tone: string;
  facts: CaptionFact[];
}

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const writerName = arg('writer', 'demo')!;
const model = arg('model', 'claude-opus-5-5')!;
// the Monday of the week written
const weekStart = arg('from', '2026-12-14')!;
// platforms are written three at a time, as on a three-platform plan; the
// default is every platform added after Facebook, Instagram and LinkedIn
const groups = (arg('groups', 'x,threads,bluesky;gmb,pinterest,tumblr;mastodon,telegram,discord')!)
  .split(';')
  .map((g) => g.split(',').map((p) => p.trim()) as CaptionPlatform[]);

const { profiles }: { profiles: Record<string, Profile> } = JSON.parse(
  readFileSync(path.join(process.cwd(), 'ours/eval/checker/sets/unseen/profiles.json'), 'utf8')
);
const writer: CaptionWriter =
  writerName === 'anthropic' ? new AnthropicCaptionWriter(new Anthropic(), model) : new DemoCaptionWriter();

const HASHTAG = /(?:^|[^\p{L}\p{N}_])#[\p{L}\p{N}_]+/gu;

interface Row {
  written: number;
  kept: number;
  dropped: string[];
  lengths: number[];
  hashtags: number[];
}

(async () => {
  const rows = {} as Record<CaptionPlatform, Row>;
  const kept: { profile: string; platform: CaptionPlatform; day: string; length: number; text: string }[] = [];
  const usages: AiCallUsage[] = [];
  const notes: string[] = [];
  const dates = POSTING_DAYS.map((_, i) => dayjs(weekStart).add(i, 'day').format('YYYY-MM-DD'));
  for (const platforms of groups) {
    for (const platform of platforms) {
      rows[platform] = rows[platform] || { written: 0, kept: 0, dropped: [], lengths: [], hashtags: [] };
    }
    for (const [id, profile] of Object.entries(profiles)) {
      try {
        const out = await writer.write({ facts: profile.facts, tone: profile.tone, days: [...POSTING_DAYS], dates, platforms });
        usages.push(...out.usages);
        for (const post of out.raw.posts || []) {
          for (const c of post.captions || []) {
            if (rows[c.platform as CaptionPlatform]) rows[c.platform as CaptionPlatform].written++;
          }
        }
        const { captions, reasons } = groundCaptions(out.raw, profile.facts, POSTING_DAYS.length, platforms);
        for (const reason of reasons) {
          const platform = platforms.find((p) => reason.includes(` ${p}: `));
          if (platform) rows[platform].dropped.push(`${id} ${reason}`);
        }
        for (const c of captions) {
          const platform = c.platform as CaptionPlatform;
          const length = countLength(platform, c.text);
          rows[platform].kept++;
          rows[platform].lengths.push(length);
          rows[platform].hashtags.push((c.text.match(HASHTAG) || []).length);
          kept.push({ profile: profile.name, platform, day: POSTING_DAYS[c.day], length, text: c.text });
        }
        notes.push(`${id} (${platforms.join(', ')}): kept ${captions.length}${reasons.length ? `, dropped: ${reasons.join('; ')}` : ''}`);
      } catch (e) {
        if (e instanceof CaptionWriterWithUsageError) usages.push(...e.usages);
        notes.push(`${id} (${platforms.join(', ')}): failed: ${(e as Error).message}`);
      }
      console.log(notes[notes.length - 1]);
    }
  }

  const cost = Math.round(usages.reduce((sum, u) => sum + (costUsd(u.model, u) || 0), 0) * 10000) / 10000;
  const max = (list: number[]) => (list.length ? Math.max(...list) : 0);
  const summary = [
    `# Weekly posts for every channel: ${writerName === 'anthropic' ? model : 'demo writer'}`,
    '',
    `${Object.keys(profiles).length} fictional businesses, week of ${weekStart}, platforms in groups of three. Cost: $${cost}.`,
    '',
    '| Platform | Written | Kept | Longest (limit) | Most hashtags (limit) |',
    '|---|---|---|---|---|',
    ...(Object.entries(rows) as [CaptionPlatform, Row][]).map(([key, r]) => {
      const p = CAPTION_PLATFORMS.find((x) => x.key === key)!;
      return `| ${p.label} | ${r.written} | ${r.kept} | ${max(r.lengths)} (${p.maxLength}) | ${max(r.hashtags)} (${p.maxHashtags ?? 'none'}) |`;
    }),
    '',
    '## Dropped',
    '',
    ...((Object.values(rows).flatMap((r) => r.dropped).map((d) => `- ${d}`)) as string[]),
    '',
    '## Notes',
    '',
    ...notes.map((n) => `- ${n}`),
    '',
  ].join('\n');
  const captions = kept
    .map((c) => `### ${c.platform} · ${c.profile} · ${c.day} (${c.length} characters)\n\n${c.text}\n`)
    .join('\n');

  const dir = path.join(process.cwd(), 'ours/eval/platforms/runs', dayjs().format('YYYYMMDD-HHmmss'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'summary.md'), summary);
  writeFileSync(path.join(dir, 'captions.md'), captions);
  // the captions go to the log too, where the results files can't be downloaded
  console.log(`\n${captions}\n${summary}\nWritten to ${path.relative(process.cwd(), dir)}`);
})();
