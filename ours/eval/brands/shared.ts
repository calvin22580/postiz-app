// OURS: brand test. The files a round works on, the spending log with its cap,
// and one way to put questions to a judge model (straight away, or as a
// half-price batch). Everything a round reads or writes lives in the folder
// given with --data, which stays outside the repository: it holds real
// companies' names and posts written in their names.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { CrawledPage } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';

export interface Company {
  slug: string;
  name: string;
  website: string;
  bluesky?: string;
  industry: string;
  // "known": a famous brand Claude already knows. Always reported apart
  size: 'known' | 'small';
}

export interface OwnPost {
  uri: string;
  date: string;
  time: string;
  // web links taken out, as from ours
  text: string;
  media?: string;
}

export interface OwnPosts {
  handle: string;
  about?: string;
  followers?: number;
  readAt: string;
  // older posts: a writer may learn the voice from these
  past: OwnPost[];
  // the weeks being compared: never shown to a writer
  heldOut: OwnPost[];
}

export interface Pages {
  website: string;
  readAt: string;
  pages: Pick<CrawledPage, 'url' | 'title' | 'text'>[];
}

export interface SetPost {
  id: string;
  date: string;
  time: string;
  channel: string;
  kind?: string;
  text: string;
  picture?: string;
  video?: { seconds?: number; shots?: string[]; onScreenText?: string[]; voiceover?: string };
  needsFromOwner?: string;
}

// One version of our system's posts for one company
export interface PostSet {
  company: string;
  version: string;
  costUsd: number;
  ownerMustSupply?: string[];
  dropped?: string[];
  posts: SetPost[];
}

export const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
export const flag = (name: string) => process.argv.includes(`--${name}`);

const dataDir = path.resolve(arg('data', 'ours/eval/brands/runs/sample')!);
export const file = (...parts: string[]) => path.join(dataDir, ...parts);
export const has = (...parts: string[]) => existsSync(file(...parts));
export const read = <T>(...parts: string[]): T => JSON.parse(readFileSync(file(...parts), 'utf8'));
export const write = (value: unknown, ...parts: string[]) => {
  mkdirSync(path.dirname(file(...parts)), { recursive: true });
  writeFileSync(file(...parts), typeof value === 'string' ? value : JSON.stringify(value, null, 1));
};

export const companies = () => {
  const only = arg('only')?.split(',');
  const limit = Number(arg('limit', '0'));
  const list = read<Company[]>('companies.json').filter((c) => !only || only.includes(c.slug));
  return limit ? list.slice(0, limit) : list;
};

// Web links and spare space out: both sides are compared on their words
export const withoutLinks = (text: string) =>
  text
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/(?<![@\w.-])(?:www\.)?[\w-]+(?:\.[\w-]+)*\.(?:com|co\.uk|uk|org|net|shop|scot|wales|cymru|io|beer|coffee|info)(?:\/\S*)?/gi, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[\s:👉➡️⬇️🔗]+$/u, '')
    .trim();

// The same seed always gives the same order, so a round can be repeated
export const shuffled = <T>(list: T[], seed: string): T[] => {
  const key = (i: number) => createHash('sha256').update(`${seed}:${i}`).digest('hex');
  return list
    .map((item, i) => ({ item, k: key(i) }))
    .sort((a, b) => a.k.localeCompare(b.k))
    .map((x) => x.item);
};

// Spending: every paid call is logged, and nothing starts once the cap would
// be passed.
export const spentUsd = () =>
  has('spend.jsonl')
    ? readFileSync(file('spend.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .reduce((sum, line) => sum + JSON.parse(line).usd, 0)
    : 0;

const capUsd = Number(arg('cap', '5'));
export const assertBudget = (nextUsd: number, what: string) => {
  const spent = spentUsd();
  if (spent + nextUsd > capUsd) {
    throw new Error(`Stopped before ${what}: $${spent.toFixed(2)} spent, about $${nextUsd.toFixed(2)} more needed, cap $${capUsd}.`);
  }
};

export const logSpend = (what: string, usages: AiCallUsage[], share = 1) => {
  let total = 0;
  for (const u of usages) {
    const usd = costUsd(u.model, u);
    if (usd === null) throw new Error(`No price for ${u.model}: add it to ai.pricing.ts before spending on it.`);
    total += usd * share;
    mkdirSync(dataDir, { recursive: true });
    appendFileSync(
      file('spend.jsonl'),
      JSON.stringify({ at: new Date().toISOString(), what, model: u.model, in: u.inputTokens, out: u.outputTokens, usd: usd * share }) + '\n'
    );
  }
  return total;
};

export interface Question {
  // readable and unique within the round, for example "marks/pennywhistle-bakes/P1/sonnet"
  id: string;
  model: string;
  system: string;
  user: string;
  schema: Record<string, unknown>;
  // a made-up answer for the free check of the plumbing
  demo: () => unknown;
}

export interface Answer<T = any> {
  id: string;
  model: string;
  // unscored: the judge declined, ran out of room or broke the shape. Kept
  // apart from real marks, never counted as a bad one
  status: 'ok' | 'unscored';
  reason?: string;
  value?: T;
  question?: { system: string; user: string };
}

const EFFORT = arg('effort', 'medium') as 'low' | 'medium' | 'high';
const MAX_TOKENS = 24000;
const paramsFor = (q: Question): Anthropic.MessageCreateParamsNonStreaming => ({
  model: q.model,
  max_tokens: MAX_TOKENS,
  // no fallback model on purpose: a different judge would mix two scales
  output_config: { effort: EFFORT, format: { type: 'json_schema', schema: q.schema } },
  system: q.system,
  messages: [{ role: 'user', content: q.user }],
});

const key = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 40);

const toAnswer = (q: Question, m: Anthropic.Message, share: number): Answer => {
  logSpend(
    q.id,
    [
      {
        provider: 'anthropic',
        model: m.model,
        inputTokens: m.usage.input_tokens || 0,
        outputTokens: m.usage.output_tokens || 0,
        cacheReadTokens: m.usage.cache_read_input_tokens || 0,
        cacheWriteTokens: m.usage.cache_creation_input_tokens || 0,
      },
    ],
    share
  );
  const base = { id: q.id, model: m.model, question: { system: q.system, user: q.user } };
  if (m.model !== q.model) return { ...base, status: 'unscored', reason: `answered by ${m.model}` };
  if (m.stop_reason !== 'end_turn') return { ...base, status: 'unscored', reason: String(m.stop_reason) };
  try {
    const text = m.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    return { ...base, status: 'ok', value: JSON.parse(text) };
  } catch {
    return { ...base, status: 'unscored', reason: 'not readable' };
  }
};

// Puts every question to its judge and keeps each answer on disk, so a round
// that stops part way carries on without paying twice.
export const askAll = async (round: string, questions: Question[], demo: boolean): Promise<Answer[]> => {
  const answers = new Map<string, Answer>();
  const keep = (a: Answer) => {
    answers.set(a.id, a);
    write(a, 'rounds', round, 'answers', `${key(a.id)}.json`);
  };
  for (const q of questions) {
    if (has('rounds', round, 'answers', `${key(q.id)}.json`)) {
      answers.set(q.id, read('rounds', round, 'answers', `${key(q.id)}.json`));
    }
  }
  const todo = questions.filter((q) => !answers.has(q.id));
  console.log(`${questions.length} questions, ${todo.length} still to ask`);
  if (demo) {
    todo.forEach((q) => keep({ id: q.id, model: q.model, status: 'ok', value: q.demo(), question: { system: q.system, user: q.user } }));
    return questions.map((q) => answers.get(q.id)!);
  }
  if (!todo.length) return questions.map((q) => answers.get(q.id)!);

  const share = flag('batch') ? 0.5 : 1;
  // about 3.5 characters a token in, and a generous 3,000 tokens out
  const estimate = todo.reduce(
    (sum, q) =>
      sum +
      share *
        (costUsd(q.model, {
          inputTokens: Math.ceil((q.system.length + q.user.length) / 3.5),
          outputTokens: 3000,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        }) || 0),
    0
  );
  assertBudget(estimate, `${todo.length} questions`);
  console.log(`About $${estimate.toFixed(2)} for these, $${spentUsd().toFixed(2)} spent so far`);

  const client = new Anthropic({ maxRetries: 4 });
  if (flag('batch')) {
    const state = ['rounds', round, 'batch.json'] as const;
    let batchId = has(...state) ? read<{ id: string }>(...state).id : '';
    if (!batchId) {
      const batch = await client.messages.batches.create({
        requests: todo.map((q) => ({ custom_id: key(q.id), params: paramsFor(q) })),
      });
      batchId = batch.id;
      write({ id: batchId }, ...state);
    }
    for (;;) {
      const batch = await client.messages.batches.retrieve(batchId);
      console.log(`${new Date().toISOString().slice(11, 19)} ${batch.processing_status} ${JSON.stringify(batch.request_counts)}`);
      if (batch.processing_status === 'ended') break;
      await new Promise((r) => setTimeout(r, 30000));
    }
    const byKey = new Map(todo.map((q) => [key(q.id), q]));
    for await (const r of await client.messages.batches.results(batchId)) {
      const q = byKey.get(r.custom_id);
      if (q && r.result.type === 'succeeded') keep(toAnswer(q, r.result.message, share));
      else if (r.result.type !== 'succeeded') console.log(`${q?.id}: ${r.result.type} ${JSON.stringify(r.result).slice(0, 300)}`);
    }
    // collected: a later run asks only what is missing, as a new batch
    write('', 'rounds', round, `batch-${batchId}.done`);
    write({ id: '' }, ...state);
  } else {
    const queue = [...todo];
    let done = 0;
    await Promise.all(
      Array.from({ length: Number(arg('at-once', '6')) }, async () => {
        for (let q = queue.shift(); q; q = queue.shift()) {
          try {
            assertBudget(0.2, q.id);
            keep(toAnswer(q, await client.messages.stream(paramsFor(q)).finalMessage(), share));
          } catch (e) {
            // a fault on the line isn't a mark: it is asked again next run
            console.log(`${q.id}: not answered: ${(e as Error).message.slice(0, 200)}`);
          }
          if (++done % 10 === 0) console.log(`${done}/${todo.length}, $${spentUsd().toFixed(2)} spent`);
        }
      })
    );
  }
  const missing = questions.filter((q) => !answers.has(q.id));
  if (missing.length) console.log(`${missing.length} questions got no answer. Run the same command again to ask only those.`);
  return questions.filter((q) => answers.has(q.id)).map((q) => answers.get(q.id)!);
};
