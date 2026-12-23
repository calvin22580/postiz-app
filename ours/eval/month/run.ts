// OURS: a hands-off month of posts, written for the fictional businesses in
// the unseen Checker set (or for businesses in a file of the same shape) by one
// of the month makers, or by today's weekly writer run four times as the
// baseline. Every month goes through the same checks. For each business it
// writes the month to read (<slug>.md), the month as data (<slug>.json) and the
// shape the blind judges mark (judge/<slug>.json), then a summary with cost,
// time and what the checks found.
// A run stops before a business that could take it over --cap US dollars, and
// no business may cost more than --each: our own steps and a Managed Agents
// session both stop there. A business that fails counts as the whole of --each.
// How to run, and what it costs: ours/eval/README.md.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import dayjs from 'dayjs';
import Anthropic from '@anthropic-ai/sdk';
import { CaptionFact, CaptionPlatform, isCaptionPlatform, longDate, POSTING_DAYS } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { groundCaptions } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { AnthropicCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/anthropic.caption.writer';
import { momentsForMonth, momentToFact } from '@gitroom/nestjs-libraries/ours/seasonal/seasonal.service';
import { UkNation } from '@gitroom/nestjs-libraries/ours/seasonal/uk.calendar';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import {
  dateOfDay,
  Month,
  MonthCard,
  MONTH_DAYS,
  MonthFact,
  monthPlatform,
  MonthPhoto,
  MonthPlatform,
} from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { MonthProblem, monthProblems, readMonth, undrawn, withoutPieces } from '@gitroom/nestjs-libraries/ours/month/month.check';
import {
  MonthMakerError,
  MonthMakerInput,
  MonthMakerOutput,
} from '@gitroom/nestjs-libraries/ours/month/makers/month.maker';
import { AnthropicMonthMaker } from '@gitroom/nestjs-libraries/ours/month/makers/anthropic.month.maker';
import { DemoMonthMaker } from '@gitroom/nestjs-libraries/ours/month/makers/demo.month.maker';
import {
  ManagedMonthMaker,
  producerAgent,
  producerEnvironment,
} from '@gitroom/nestjs-libraries/ours/month/makers/managed.month.maker';

// For the test only: ownYes marks something found on the website that the app
// would first ask the owner about. The judges mark months with and without the
// posts that use one.
type TestFact = MonthFact & { ownYes?: boolean };

interface Business {
  name: string;
  tone: string;
  facts: TestFact[];
  // its brand colour, for the drawings
  colour?: string;
  voice?: string[];
  pastPosts?: string[];
  photos?: MonthPhoto[];
  platforms?: MonthPlatform[];
  nation?: UkNation;
}

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const makerName = arg('maker', 'demo')!;
// the month's first Monday
const from = arg('from', '2027-01-04')!;
const platforms = arg('platforms', 'facebook,instagram,tiktok')!.split(',') as MonthPlatform[];
const file = arg('businesses', 'ours/eval/checker/sets/unseen/profiles.json')!;
const only = arg('only')?.split(',');
const dollars = (name: string, fallback: string) => {
  const amount = Number(arg(name, fallback));
  if (!Number.isFinite(amount)) throw new Error(`--${name} needs an amount in US dollars.`);
  return amount;
};
const capUsd = dollars('cap', '0');
// what one business may cost at most, for the cap and for a session's budget
const eachUsd = dollars('each', makerName === 'managed' ? '4' : '2');
const tally = path.resolve(arg('tally', 'ours/eval/month/runs/tally.csv')!);
// months about real companies are written outside the repository
const outDir = path.resolve(arg('out', path.join('ours/eval/month/runs', `${dayjs().format('YYYYMMDD-HHmmss')}-${makerName}`))!);
const paid = makerName !== 'demo' && makerName !== 'file';

if (dayjs(from).day() !== 1) throw new Error('--from must be a Monday.');
if (paid && !(capUsd > 0 && eachUsd > 0)) throw new Error('A run that uses the AI needs --cap and --each, in US dollars.');
for (const p of platforms) if (!monthPlatform(p)) throw new Error(`Unknown platform: ${p}`);

const tokensUsd = (usages: AiCallUsage[]) => usages.reduce((sum, u) => sum + (costUsd(u.model, u) || 0), 0);

// The app's makers, and two that only this test has.
type Maker = { readonly name: string; make(input: MonthMakerInput, slug: string): Promise<MonthMakerOutput> };

const costOf = (o: Pick<MonthMakerOutput, 'usages' | 'checkUsages' | 'extraCostUsd'>) =>
  tokensUsd([...o.usages, ...o.checkUsages]) + o.extraCostUsd;

// Today's product, four weeks in a row: the baseline every month is measured
// against. It writes five posts a week for text and picture channels only.
class WeeklyFourTimes implements Maker {
  readonly name = 'today';
  private _writer = new AnthropicCaptionWriter(new Anthropic());

  async make(input: MonthMakerInput): Promise<MonthMakerOutput> {
    const channels = input.platforms.filter(isCaptionPlatform) as CaptionPlatform[];
    const usages: AiCallUsage[] = [];
    const dropped: MonthProblem[] = [];
    const ideas: unknown[] = [];
    const started = Date.now();
    for (let week = 0; week < MONTH_DAYS / 7; week++) {
      const dates = POSTING_DAYS.map((_, d) => dateOfDay(input.from, week * 7 + d));
      const facts = input.facts.filter((f) => !f.date || (f.date >= dates[0] && f.date <= dayjs(dates[4]).add(2, 'day').format('YYYY-MM-DD')));
      const out = await this._writer.write({ facts: facts as CaptionFact[], tone: input.tone, days: [...POSTING_DAYS], dates, platforms: channels });
      usages.push(...out.usages);
      const { captions, reasons } = groundCaptions(out.raw, facts as CaptionFact[], POSTING_DAYS.length, channels);
      dropped.push(...reasons.map((problem) => ({ key: `week ${week + 1}`, problem, hard: true })));
      for (const [day] of POSTING_DAYS.entries()) {
        const posts = captions.filter((c) => c.day === day);
        if (!posts.length) continue;
        ideas.push({
          day: week * 7 + day,
          kind: 'service',
          title: posts[0].theme,
          format: 'picture',
          factIds: posts[0].facts.map((f) => f.id),
          // the weekly graphic: the theme on a card
          picture: { words: posts[0].theme },
          posts: posts.map((c) => ({ platform: c.platform, text: c.text, factIds: c.facts.map((f) => f.id) })),
        });
      }
    }
    const month = readMonth({ ideas }, input);
    return { month, doubts: [], dropped, usages, checkUsages: [], extraCostUsd: 0, steps: [{ name: 'write', seconds: Math.round((Date.now() - started) / 1000) }] };
  }
}

// A month somebody has already written, as <--months folder>/<slug>.json in the
// shape the makers hand in, so it can be checked and marked like the others.
class WrittenAlready implements Maker {
  readonly name = 'file';

  async make(input: MonthMakerInput, slug: string): Promise<MonthMakerOutput> {
    const month = readMonth(JSON.parse(readFileSync(path.resolve(arg('months')!, `${slug}.json`), 'utf8')), input);
    const dropped = monthProblems(month, input).filter((p) => p.hard);
    return { month: withoutPieces(month, new Set(dropped.map((p) => p.key))), doubts: [], dropped, usages: [], checkUsages: [], extraCostUsd: 0, steps: [] };
  }
}

const makerFor = async (): Promise<Maker> => {
  if (makerName === 'file') return new WrittenAlready();
  if (makerName === 'demo') return new DemoMonthMaker();
  if (makerName === 'today') return new WeeklyFourTimes();
  if (makerName === 'code') return new AnthropicMonthMaker(new Anthropic(), arg('model'), arg('check-model'), eachUsd);
  if (makerName !== 'managed') throw new Error(`Unknown maker: ${makerName}`);
  const client = new Anthropic();
  // made once and reused: pass the ids a first run prints
  const agent = arg('agent') || (await client.beta.agents.create(producerAgent(arg('model')))).id;
  const environmentId = arg('environment') || (await client.beta.environments.create(producerEnvironment)).id;
  console.log(`Managed Agents: --agent ${agent} --environment ${environmentId}`);
  return new ManagedMonthMaker(
    {
      agent: { id: agent },
      environmentId,
      checkScript: readFileSync(path.join(__dirname, 'check.cjs'), 'utf8'),
      budgetUsd: eachUsd,
      iterations: Number(arg('iterations', '3')),
      keepSession: process.argv.includes('--keep-sessions'),
      onEvents: (sessionId, events) => writeFileSync(path.join(outDir, `${sessionId}.events.json`), JSON.stringify(events, null, 1)),
    },
    client,
    arg('check-model')
  );
};

// A card in words, for reading and for the judges.
const described = (c: MonthCard) =>
  [
    c.words && `“${c.words}”`,
    c.points.length && `with the list: ${c.points.join(' / ')}`,
    c.photoId ? `(the owner’s photo ${c.photoId})` : c.art ? `(a drawing in the business’s colours: ${c.art})` : '(words on the business’s colour)',
  ]
    .filter(Boolean)
    .join(' ');

const kindOf = (format: string) => (format === 'picture' ? 'photo' : format);

// The shape the judges mark (project files, brand-test/scoring-sheet.md).
const judgeSet = (slug: string, month: Month, cost: number, ownYes: Set<string>) => ({
  company: slug,
  version: arg('version', makerName),
  costUsd: cost,
  // the month never depends on anything from the owner
  ownerMustSupply: [] as string[],
  posts: month.ideas.flatMap((idea) =>
    idea.posts.map((post) => ({
      id: `${idea.id}-${post.platform}`,
      date: dateOfDay(from, idea.day),
      time: monthPlatform(post.platform)!.time,
      channel: post.platform,
      kind: kindOf(idea.format),
      text: post.text,
      ...([...idea.factIds, ...post.factIds].some((id) => ownYes.has(id)) ? { ownYes: true } : {}),
      ...(idea.picture ? { picture: described(idea.picture) } : {}),
      ...(idea.format === 'video'
        ? {
            video: {
              seconds: idea.scenes.reduce((sum, s) => sum + s.seconds, 0),
              shots: idea.scenes.map(described),
              onScreenText: idea.scenes.map((s) => [s.words, ...s.points].join(' / ')),
            },
          }
        : {}),
    }))
  ),
});

const readable = (b: Business, month: Month, notes: string[]) =>
  [
    `# ${b.name}: four weeks from ${longDate(from)}`,
    '',
    ...notes.map((n) => `- ${n}`),
    '',
    '**How it sounds**',
    '',
    ...month.voice.map((v) => `- ${v}`),
    '',
    ...month.ideas.flatMap((idea) => [
      `## ${idea.id} · ${longDate(dateOfDay(from, idea.day))} · ${idea.title} (${idea.kind}, ${idea.shape}, ${idea.format})`,
      '',
      idea.angle && `*${idea.angle}*`,
      '',
      ...(idea.advice ? [`General advice: ${idea.advice}`, ''] : []),
      ...(idea.photoWish ? [`Photo that would help: ${idea.photoWish}`, ''] : []),
      ...(idea.picture ? [`Picture: ${described(idea.picture)}`, ''] : []),
      ...idea.scenes.map((s) => `- ${s.seconds}s ${described(s)}`),
      ...(idea.scenes.length ? [''] : []),
      ...idea.posts.flatMap((p) => [`**${monthPlatform(p.platform)!.label}**`, '', ...p.text.split('\n').map((l) => `> ${l}`), '']),
    ]),
    '## Questions for the owner',
    '',
    ...month.questions.map((q) => `- ${q}`),
    '',
  ].join('\n');

(async () => {
  mkdirSync(path.join(outDir, 'judge'), { recursive: true });
  mkdirSync(path.dirname(tally), { recursive: true });
  const maker = await makerFor();
  const { profiles }: { profiles: Record<string, Business> } = JSON.parse(readFileSync(path.resolve(file), 'utf8'));
  const rows: string[] = [];
  let spent = 0;
  for (const [slug, business] of Object.entries(profiles)) {
    if (only && !only.includes(slug)) continue;
    if (paid && spent + eachUsd > capUsd) {
      console.log(`${slug}: not started, $${spent.toFixed(2)} spent and it could take the run over $${capUsd}`);
      continue;
    }
    // a date is used on or before the day, so the month ends with its last post
    const dates = momentsForMonth(business.nation || 'england', from, dateOfDay(from, MONTH_DAYS - 1));
    const input: MonthMakerInput = {
      facts: [...business.facts, ...dates.map(momentToFact)],
      tone: business.tone,
      voice: business.voice || [],
      pastPosts: business.pastPosts,
      photos: business.photos,
      colour: business.colour,
      platforms: business.platforms || platforms,
      from,
    };
    const started = Date.now();
    let cost = 0;
    let counted = 0;
    let note: string;
    try {
      const out = await maker.make(input, slug);
      cost = costOf(out);
      counted = cost;
      const seconds = Math.round((Date.now() - started) / 1000);
      const left = monthProblems(out.month, input);
      const posts = out.month.ideas.reduce((n, i) => n + i.posts.length, 0);
      const videos = out.month.ideas.filter((i) => i.format === 'video').length;
      const notes = [
        `Made by: ${maker.name}. $${cost.toFixed(3)}, ${seconds} seconds (${out.steps.map((s) => `${s.name} ${s.seconds}s${s.note ? `: ${s.note}` : ''}`).join(', ')})`,
        `${out.month.ideas.length} ideas, ${posts} posts, ${videos} videos`,
        ...out.dropped.map((p) => `Left out: ${p.key}: ${p.problem}`),
        ...out.doubts.map((p) => `Doubt: ${p.key}: ${p.problem}`),
        ...left.map((p) => `Still there: ${p.key}: ${p.problem}`),
        ...undrawn(out.month).map((shows) => `Not drawn: ${shows}`),
      ];
      writeFileSync(path.join(outDir, `${slug}.md`), readable(business, out.month, notes));
      writeFileSync(path.join(outDir, `${slug}.json`), JSON.stringify({ input, output: out, costUsd: cost, seconds }, null, 2));
      writeFileSync(path.join(outDir, 'judge', `${slug}.json`), JSON.stringify(judgeSet(slug, out.month, Number(cost.toFixed(3)), new Set(business.facts.filter((f) => f.ownYes).map((f) => f.id))), null, 2));
      rows.push(`| ${slug} | ${out.month.ideas.length} | ${posts} | ${videos} | ${out.dropped.length} | ${out.doubts.length} | ${left.length} | ${seconds} | ${cost.toFixed(3)} |`);
      note = `${posts} posts, ${out.dropped.length} left out, ${out.doubts.length} doubts, ${seconds}s, $${cost.toFixed(3)}`;
    } catch (e) {
      if (e instanceof MonthMakerError) cost = costOf(e);
      // a call that broke off was billed without telling us how much
      counted = paid ? Math.max(cost, eachUsd) : 0;
      rows.push(`| ${slug} | failed: ${(e as Error).message} | | | | | | ${Math.round((Date.now() - started) / 1000)} | ${cost.toFixed(3)} |`);
      note = `failed: ${(e as Error).message}, $${cost.toFixed(3)}`;
    }
    spent += counted;
    // one line for every paid month, so the total over all runs can be added up
    if (paid) appendFileSync(tally, `${new Date().toISOString()},${maker.name},${slug},${counted.toFixed(4)}\n`);
    console.log(`${slug}: ${note}`);
  }
  const summary = [
    `# A month of posts, made by: ${maker.name}`,
    '',
    `Four weeks from ${longDate(from)}. Cost: at most $${spent.toFixed(2)}.`,
    '',
    '| Business | Ideas | Posts | Videos | Left out | Doubts | Still flagged | Seconds | US dollars |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
  writeFileSync(path.join(outDir, 'summary.md'), summary);
  console.log(`\n${summary}\nWritten to ${outDir}`);
})();
