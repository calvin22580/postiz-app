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
// Every paid run adds what it spent to --tally, and none starts that could take
// all of them together over --total.
// How to run, and what it costs: ours/eval/README.md.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import dayjs from 'dayjs';
import Anthropic from '@anthropic-ai/sdk';
import { CaptionFact, CaptionPlatform, isCaptionPlatform, longDate, POSTING_DAYS } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { groundCaptions } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { CaptionWriterWithUsageError } from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { AnthropicCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/anthropic.caption.writer';
import { momentsForMonth, momentToFact } from '@gitroom/nestjs-libraries/ours/seasonal/seasonal.service';
import { UkNation } from '@gitroom/nestjs-libraries/ours/seasonal/uk.calendar';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import {
  dateOfDay,
  datesFor,
  Month,
  MonthCard,
  MONTH_DAYS,
  MONTH_MAX_PLATFORMS,
  MONTH_TIMES,
  MonthFact,
  monthPlatform,
  MonthPastPost,
  MonthPhoto,
  MonthPlatform,
  MonthRefusal,
  timeOfPost,
} from '@gitroom/nestjs-libraries/ours/month/month.plan';
import { MonthProblem, monthProblems, readMonth, undrawn, withoutPieces } from '@gitroom/nestjs-libraries/ours/month/month.check';
import {
  MonthMakerError,
  MonthMakerInput,
  MonthMakerOutput,
  monthDrawModel,
} from '@gitroom/nestjs-libraries/ours/month/makers/month.maker';
import { priced } from '@gitroom/nestjs-libraries/ours/month/checkers/anthropic.month.checker';
import { AnthropicMonthMaker, MonthDrawing } from '@gitroom/nestjs-libraries/ours/month/makers/anthropic.month.maker';
import { DemoMonthMaker } from '@gitroom/nestjs-libraries/ours/month/makers/demo.month.maker';
import {
  ManagedMonthMaker,
  producerAgent,
  producerEnvironment,
} from '@gitroom/nestjs-libraries/ours/month/makers/managed.month.maker';

// For the test only: ownYes marks something found on the website that the app
// would first ask the owner about. The judges mark months with and without the
// posts that use one. News the owner sent (trueFrom) is marked for them too.
type TestFact = MonthFact & { ownYes?: boolean };

interface Business {
  name: string;
  tone: string;
  facts: TestFact[];
  // its brand colour, for the drawings
  colour?: string;
  voice?: string[];
  pastPosts?: MonthPastPost[];
  refused?: MonthRefusal[];
  liked?: string[];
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
// every paid run together: the £80 agreed for this test, in dollars
const totalUsd = dollars('total', '100');
const tally = path.resolve(arg('tally', 'ours/eval/month/runs/tally.csv')!);
// months about real companies are written outside the repository
const outDir = path.resolve(arg('out', path.join('ours/eval/month/runs', `${dayjs().format('YYYYMMDD-HHmmss')}-${makerName}`))!);
const paid = makerName !== 'demo' && makerName !== 'file';
const spentBefore = () =>
  existsSync(tally) ? readFileSync(tally, 'utf8').split('\n').reduce((sum, row) => sum + (Number(row.split(',').pop()) || 0), 0) : 0;

if (dayjs(from).day() !== 1) throw new Error('--from must be a Monday.');
if (paid && !(capUsd > 0 && eachUsd > 0)) throw new Error('A run that uses the AI needs --cap and --each, in US dollars.');
for (const name of ['model', 'check-model', 'draw-model']) {
  const model = arg(name);
  if (model && costUsd(model, { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }) === null) {
    throw new Error(`There is no price for ${model} in ours/ai/ai.pricing.ts, so its cost can't be held to a limit.`);
  }
}
for (const p of platforms) if (!monthPlatform(p)) throw new Error(`Unknown platform: ${p}`);
if (['file', 'draw', 'news'].includes(makerName) && !arg('months')) throw new Error(`--maker ${makerName} needs --months, the folder the months are in.`);
if (platforms.length > MONTH_MAX_PLATFORMS) throw new Error(`A month has at most ${MONTH_MAX_PLATFORMS} channels.`);

// who draws the small drawings, and how hard it thinks about them
const drawing: MonthDrawing = {
  model: arg('draw-model') || monthDrawModel(),
  effort: arg('draw-effort', 'medium') as MonthDrawing['effort'],
};

const tokensUsd = (usages: AiCallUsage[]) => usages.reduce((sum, u) => sum + priced(u.model, u), 0);

// The app's makers, and two that only this test has.
type Maker = {
  readonly name: string;
  make(input: MonthMakerInput, slug: string): Promise<MonthMakerOutput>;
  abandon?(): Promise<void>;
};

const costOf = (o: Pick<MonthMakerOutput, 'usages' | 'checkUsages' | 'extraCostUsd'>) =>
  tokensUsd([...o.usages, ...o.checkUsages]) + o.extraCostUsd;

// The API, keeping every answer as it came (answers.jsonl in the run's folder),
// so one we couldn't use can be looked into without paying for it again.
const recordedClient = () => {
  const client = new Anthropic();
  const { messages } = client.beta;
  const stream = messages.stream.bind(messages);
  messages.stream = ((...asked: Parameters<typeof stream>) =>
    stream(...asked).on('finalMessage', ({ model, stop_reason, usage, content }: Anthropic.Beta.BetaMessage) => {
      const text = content.map((b) => (b.type === 'text' ? b.text : '')).join('');
      appendFileSync(path.join(outDir, 'answers.jsonl'), `${JSON.stringify({ model, stop_reason, usage, text })}\n`);
    })) as typeof messages.stream;
  return client;
};

// Today's product, four weeks in a row: the baseline every month is measured
// against. It writes five posts a week for text and picture channels only.
class WeeklyFourTimes implements Maker {
  readonly name = 'today';
  private _writer = new AnthropicCaptionWriter(new Anthropic());
  // the most one week can cost: the longest answer its writer may give, after
  // reading more facts than any business has
  private _weekUsd = priced(this._writer.model, { inputTokens: 30_000, outputTokens: 16_000, cacheReadTokens: 0, cacheWriteTokens: 0 });

  async make(input: MonthMakerInput): Promise<MonthMakerOutput> {
    const channels = input.platforms.filter(isCaptionPlatform) as CaptionPlatform[];
    const usages: AiCallUsage[] = [];
    const dropped: MonthProblem[] = [];
    const ideas: unknown[] = [];
    const started = Date.now();
    let extraCostUsd = 0;
    for (let week = 0; week < MONTH_DAYS / 7; week++) {
      if (tokensUsd(usages) + extraCostUsd + this._weekUsd > eachUsd) {
        dropped.push({ key: `week ${week + 1}`, problem: 'not started: it could pass --each', hard: true });
        continue;
      }
      const dates = POSTING_DAYS.map((_, d) => dateOfDay(input.from, week * 7 + d));
      const facts = input.facts.filter((f) => !f.date || (f.date >= dates[0] && f.date <= dayjs(dates[4]).add(2, 'day').format('YYYY-MM-DD')));
      const out = await this._writer
        .write({ facts: facts as CaptionFact[], tone: input.tone, days: [...POSTING_DAYS], dates, platforms: channels })
        .catch((e) => {
          // the weeks already written are kept, and one that broke off counts
          // as much as it can have cost
          if (!(e instanceof CaptionWriterWithUsageError)) extraCostUsd += this._weekUsd;
          dropped.push({ key: `week ${week + 1}`, problem: `failed: ${e.message}`, hard: true });
          return { raw: {}, usages: e instanceof CaptionWriterWithUsageError ? e.usages : [] };
        });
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
    if (!month.ideas.length) throw new MonthMakerError(dropped.map((p) => p.problem).join('; '), usages, [], extraCostUsd);
    return { month, doubts: [], dropped, usages, checkUsages: [], extraCostUsd, steps: [{ name: 'write', seconds: Math.round((Date.now() - started) / 1000) }] };
  }
}

// <--months folder>/<slug>.json: a month in the shape the makers hand in, or
// the file an earlier run saved.
const savedFile = (slug: string) => JSON.parse(readFileSync(path.resolve(arg('months')!, `${slug}.json`), 'utf8'));
const savedMonth = (input: MonthMakerInput, slug: string) => {
  const saved = savedFile(slug);
  const written: Month = saved.output?.month || saved;
  const month = readMonth(written, saved.input || input);
  // what we added is our own note beside the month, so it isn't read with it
  return { ...month, ideas: month.ideas.map((i) => ({ ...i, added: written.ideas.find((x) => x.id === i.id)?.added })) };
};

// A month somebody has already written, so it can be checked and marked like
// the others.
class WrittenAlready implements Maker {
  readonly name = 'file';

  async make(input: MonthMakerInput, slug: string): Promise<MonthMakerOutput> {
    const month = savedMonth(input, slug);
    const dropped = monthProblems(month, input).filter((p) => p.hard);
    return { month: withoutPieces(month, new Set(dropped.map((p) => p.key)), input), doubts: [], dropped, usages: [], checkUsages: [], extraCostUsd: 0, steps: [] };
  }
}

// A month an earlier run wrote, with its small drawings made (again), so its
// words aren't paid for twice.
class DrawnAgain implements Maker {
  readonly name = 'draw';
  private _maker = new AnthropicMonthMaker(recordedClient(), arg('model'), undefined, eachUsd, drawing);

  make(input: MonthMakerInput, slug: string): Promise<MonthMakerOutput> {
    return this._maker.draw(savedMonth(input, slug), input);
  }
}

// What an owner says once their month is written (--news: for each business, a
// list of { on, text }), one note at a time in date order, against the month an
// earlier run saved and what the notes before it became. Its posts are the ones the notes became, and its doubts the posts to
// come that each note makes wrong.
class NewsAfterwards implements Maker {
  readonly name = 'news';
  private _client = recordedClient();

  async make(input: MonthMakerInput, slug: string): Promise<MonthMakerOutput> {
    const month = savedMonth(input, slug);
    const notes: { on: string; text: string }[] = JSON.parse(readFileSync(path.resolve(arg('news', 'ours/eval/month/news.json')!), 'utf8'))[slug] || [];
    const out: MonthMakerOutput = { month: { ...month, ideas: [], held: [], questions: [] }, doubts: [], dropped: [], usages: [], checkUsages: [], extraCostUsd: 0, steps: [] };
    for (const [n, { on, text }] of [...notes].sort((a, b) => a.on.localeCompare(b.on)).entries()) {
      const id = `n${String(n + 1).padStart(2, '0')}`;
      // worded as the app words it, with posts possible from the next morning
      const news: MonthFact = { id, field: 'news', label: 'Your news', value: `Written by the owner on ${longDate(on)}: ${text}`, trueFrom: on };
      // the writer knows every note so far, and so do the last checks
      input.facts = [...input.facts, news];
      const day = Math.max(0, dayjs(on).diff(dayjs(input.from), 'day') + 1);
      const told = {
        ...input,
        id,
        news,
        // and with the posts its earlier notes became
        month: { ...month, ideas: [...month.ideas, ...out.month.ideas].filter((i) => i.day >= day) },
        recentTitles: [...month.ideas, ...out.month.ideas].filter((i) => i.day < day).map((i) => i.title),
        earliest: { day, time: MONTH_TIMES[0].key },
      };
      const started = Date.now();
      try {
        // all of a business's notes share --each
        const maker = new AnthropicMonthMaker(this._client, arg('model'), arg('check-model'), eachUsd - costOf(out));
        const { idea, needs, forUs, trueUntil, clashes, doubts, usages, checkUsages } = await maker.addNews(told);
        // later notes know when this one ends, as in the app
        if (trueUntil) news.trueUntil = trueUntil;
        if (idea) out.month.ideas.push(idea);
        else out.month.questions.push(`${id} (“${text}”) became no post${forUs ? ', only for us' : ''}. ${needs}`);
        out.doubts.push(...doubts, ...clashes.map((c) => ({ key: `${id} makes ${c.key} wrong`, problem: c.why, hard: false })));
        out.usages.push(...usages);
        out.checkUsages.push(...checkUsages);
      } catch (e) {
        if (!(e instanceof MonthMakerError)) throw e;
        out.dropped.push({ key: id, problem: `failed: ${e.message}`, hard: true });
        out.usages.push(...e.usages);
        out.checkUsages.push(...e.checkUsages);
        out.extraCostUsd += e.extraCostUsd;
      }
      out.steps.push({ name: id, seconds: Math.round((Date.now() - started) / 1000) });
    }
    return out;
  }
}

const makerFor = async (): Promise<Maker> => {
  if (makerName === 'file') return new WrittenAlready();
  if (makerName === 'demo') return new DemoMonthMaker();
  if (makerName === 'today') return new WeeklyFourTimes();
  if (makerName === 'draw') return new DrawnAgain();
  if (makerName === 'news') return new NewsAfterwards();
  if (makerName === 'code') return new AnthropicMonthMaker(recordedClient(), arg('model'), arg('check-model'), eachUsd, drawing);
  if (makerName !== 'managed') throw new Error(`Unknown maker: ${makerName}`);
  const client = new Anthropic();
  // made once and reused: pass the ids a first run prints
  const agent = arg('agent') || (await client.beta.agents.create(producerAgent(arg('model')))).id;
  const environmentId = arg('environment') || (await client.beta.environments.create(producerEnvironment)).id;
  console.log(`Managed Agents: --agent ${agent} --environment ${environmentId}`);
  return new ManagedMonthMaker(
    {
      agentId: agent,
      environmentId,
      checkScript: readFileSync(path.join(__dirname, 'check.cjs'), 'utf8'),
      budgetUsd: eachUsd,
      iterations: Number(arg('iterations', '3')),
      keepSession: process.argv.includes('--keep-sessions'),
      onEvents: (sessionId, events) => writeFileSync(path.join(outDir, `${sessionId}.events.json`), JSON.stringify(events, null, 1)),
      onResult: (sessionId, text) => writeFileSync(path.join(outDir, `${sessionId}.month.json`), text),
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
const judgeSet = (slug: string, month: Month, cost: number, ownYes: Set<string>, news: Set<string>) => ({
  company: slug,
  version: arg('version', makerName),
  costUsd: cost,
  // the month works without the answers; they say what it left out, and why
  ownerMustSupply: [...month.held.map((h) => `Held back: ${h.what}. ${h.needs}`), ...month.questions],
  posts: month.ideas.flatMap((idea) =>
    idea.posts.map((post) => ({
      id: `${idea.id}-${post.platform}`,
      date: dateOfDay(from, idea.day),
      // today's weekly posts go out at each channel's own time
      time: makerName === 'today' ? monthPlatform(post.platform)!.time : timeOfPost(idea, post.platform, slug),
      channel: post.platform,
      kind: kindOf(idea.format),
      text: post.text,
      ...([...idea.factIds, ...post.factIds].some((id) => ownYes.has(id)) ? { ownYes: true } : {}),
      ...([...idea.factIds, ...post.factIds].some((id) => news.has(id)) ? { answer: true } : {}),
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
    `People follow it for ${month.followedFor}.`,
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
      ...(idea.gives ? [`The reader gets: ${idea.gives}`, ''] : []),
      ...(idea.advice ? [`General advice: ${idea.advice}`, ''] : []),
      ...(idea.added?.length ? [`Added by us, for the owner to check: ${idea.added.join(' ')}`, ''] : []),
      ...(idea.photoWish ? [`Photo that would help: ${idea.photoWish}`, ''] : []),
      ...(idea.picture ? [`Picture: ${described(idea.picture)}`, ''] : []),
      ...idea.scenes.map((s) => `- ${s.seconds}s ${described(s)}`),
      ...(idea.scenes.length ? [''] : []),
      ...idea.posts.flatMap((p) => [`**${monthPlatform(p.platform)!.label}**`, '', ...p.text.split('\n').map((l) => `> ${l}`), '']),
    ]),
    '## Held back until the owner answers',
    '',
    ...month.held.map((h) => `- ${h.what}: ${h.needs}`),
    '',
    '## Questions for the owner',
    '',
    ...month.questions.map((q) => `- ${q}`),
    '',
  ].join('\n');

(async () => {
  mkdirSync(path.join(outDir, 'judge'), { recursive: true });
  mkdirSync(path.dirname(tally), { recursive: true });
  const maker = await makerFor();
  // stopped by hand or by a time limit: end what is still spending first
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, async () => {
      console.log('Stopping. The business being written counts as the whole of --each.');
      await maker.abandon?.();
      process.exit(1);
    });
  }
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
    const dates = datesFor(slug, momentsForMonth(business.nation || 'england', from, dateOfDay(from, MONTH_DAYS - 1)), business.facts);
    const input: MonthMakerInput = {
      business: slug,
      // a business's own file may bring some of the dates already
      facts: [...business.facts, ...dates.map(momentToFact).filter((d) => !business.facts.some((f) => f.id === d.id))],
      tone: business.tone,
      voice: business.voice || [],
      pastPosts: business.pastPosts,
      refused: business.refused,
      liked: business.liked,
      photos: business.photos,
      colour: business.colour,
      platforms: business.platforms || platforms,
      from,
    };
    // a month is read again with the days and channels it was written for, and
    // would lose its posts to any others. One we can't use never stops the rest
    try {
      const was: MonthMakerInput | undefined = arg('months') && savedFile(slug).input;
      if (was && (was.from !== from || String(was.platforms) !== String(input.platforms))) {
        throw new Error(`it was written for other days or channels: add --from ${was.from} --platforms ${was.platforms.join(',')}`);
      }
    } catch (e) {
      rows.push(`| ${slug} | failed: ${(e as Error).message} | | | | | | 0 | 0.000 |`);
      console.log(`${slug}: failed: ${(e as Error).message}`);
      continue;
    }
    const started = Date.now();
    // counted in full before it starts and put right afterwards, so that a run
    // that is cut off is never left out of the total. The total is read after
    // that, so two runs at once each count what the other may spend
    const count = (usd: number) => paid && appendFileSync(tally, `${new Date().toISOString()},${maker.name},${slug},${usd.toFixed(4)}\n`);
    count(eachUsd);
    if (paid && spentBefore() > totalUsd) {
      count(-eachUsd);
      console.log(`${slug}: not started, $${spentBefore().toFixed(2)} spent over all runs and it could take them over $${totalUsd}`);
      continue;
    }
    let cost = 0;
    let counted = 0;
    let note: string;
    try {
      const out = await maker.make(input, slug);
      cost = costOf(out);
      counted = cost;
      const seconds = Math.round((Date.now() - started) / 1000);
      // the month itself first: nothing after this can lose it
      writeFileSync(path.join(outDir, `${slug}.json`), JSON.stringify({ input, output: out, costUsd: cost, seconds }, null, 2));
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
      writeFileSync(path.join(outDir, 'judge', `${slug}.json`), JSON.stringify(judgeSet(slug, out.month, Number(cost.toFixed(3)), new Set(business.facts.filter((f) => f.ownYes).map((f) => f.id)), new Set(business.facts.filter((f) => f.trueFrom).map((f) => f.id))), null, 2));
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
    count(counted - eachUsd);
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
