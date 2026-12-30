// OURS: photos into posts. Puts piles of real photos through the app's own
// look, write, check and hold steps (PhotoPostsService.write, with the same
// prompts, models and rules), and keeps every post with its photos, time and
// cost, for a person to read. Nothing is saved or scheduled: there is no
// database and no channel here. How to run, and what it costs:
// ours/eval/README.md.
import 'reflect-metadata';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { AnthropicPhotoPostsMaker } from '@gitroom/nestjs-libraries/ours/photo-posts/makers/anthropic.photo.posts.maker';
import { BATCH_USD, BatchPost } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';
import { photoPostsMakerName, PhotoPostsService } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.service';

interface Pile {
  name: string;
  // by profile field, as a business's profile keeps them
  facts?: Record<string, string[]>;
  // what the owner answers when we know nothing about them
  about?: string;
  note?: string;
  // the channels' providers, such as "facebook"
  channels: string[];
  // files in the pile's folder, in the order the owner chose them
  photos: string[];
  // what a reader should look for
  watch?: string;
}

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const root = path.resolve(arg('piles', ''));
const only = arg('only', '').split(',').filter(Boolean);
const reps = Math.max(1, Number.parseInt(arg('reps', '1'), 10) || 1);
// a pile only starts when what twenty photos should cost at most still fits.
// One long answer can still go over it: the limit on the key is the hard one
const maxUsd = Number(arg('max-usd', '1'));
if (!process.argv.includes('--piles') || !(maxUsd > 0)) {
  console.error('Say where the piles are, and what to spend at most: --piles <folder> --max-usd 1');
  process.exit(1);
}

const all: Pile[] = JSON.parse(readFileSync(path.join(root, 'piles.json'), 'utf8'));
const piles = all.filter((p) => !only.length || only.includes(p.name));
const runDir = path.join(root, 'runs', new Date().toISOString().replace(/[:.]/g, '-'));
mkdirSync(runDir, { recursive: true });

const make = (pile: Pile) => {
  const calls: { feature: string; usd: number; usage: AiCallUsage }[] = [];
  const integrations = {
    getIntegrationsList: async () =>
      pile.channels.map((identifier) => ({ id: identifier, name: identifier, providerIdentifier: identifier, type: 'social', picture: null })),
  };
  const fields = Object.fromEntries(
    Object.entries(pile.facts || {}).map(([field, values]) => [field, { claims: values.map((value) => ({ value })) }])
  );
  const profiles = { getProfile: async () => ({ profile: { fields } }) };
  const memory = { brief: async () => '' };
  const usage = {
    logCall: async (_org: string, feature: string, u: AiCallUsage) => {
      calls.push({ feature, usd: costUsd(u.model, u) || 0, usage: u });
    },
  };
  const storage = { read: async (file: string) => readFileSync(path.join(root, pile.name, file)) };
  const service = new PhotoPostsService(
    // no photo here has been posted before
    {
      withFiles: async (): Promise<never[]> => [], queued: async (): Promise<never[]> => [], calendarPosts: async (): Promise<never[]> => [],
      savedAlready: async (): Promise<never[]> => [], beat: async () => true,
    } as never,
    integrations as never, profiles as never, memory as never, {} as never, usage as never,
    storage as never, {} as never, {} as never, {} as never, {} as never,
    // and the business has no month of posts
    { dueOn: async (): Promise<never[]> => [], wordsWith: async (_org: string, looks: unknown[]) => looks.map((): string[] => []) } as never
  );
  const batch = {
    id: pile.name, organizationId: 'eval', media: pile.photos.map((file) => ({ id: file, path: file })),
    channels: pile.channels, about: pile.about || null, note: pile.note || null, askPeople: true, askAll: false, replaces: null as string | null,
    timezone: 'Europe/London', everyDays: 1,
  };
  // private in the app, where only a run the owner started calls it
  const write = () => (service as unknown as { write(b: unknown): Promise<{ posts: BatchPost[] }> }).write(batch);
  return { write, calls };
};

// what the writer and the checker each said, before the rules decide
let answers: { from: 'writer' | 'checker'; answer: unknown }[] = [];
const { write: writes, check: checks } = AnthropicPhotoPostsMaker.prototype;
AnthropicPhotoPostsMaker.prototype.write = async function (...args) {
  const done = await writes.apply(this, args);
  answers.push({ from: 'writer', answer: done.raw });
  return done;
};
AnthropicPhotoPostsMaker.prototype.check = async function (...args) {
  const done = await checks.apply(this, args);
  answers.push({ from: 'checker', answer: done.checked });
  return done;
};

const asText = (post: BatchPost) =>
  `### ${post.photos.join(', ')}\n\n` +
  (post.held ? `**${post.held.unused ? 'Not used' : 'Waits for the owner'}:** ${post.held.reason}\n\n` : '') +
  Object.entries(post.texts).map(([platform, text]) => `*${platform}*\n\n${text}\n`).join('\n');

(async () => {
  console.log(`Writer: ${photoPostsMakerName()}, ${piles.length} piles, ${reps} time(s) each, at most $${maxUsd}`);
  let spent = 0;
  let failed = 0;
  const rows: string[] = [];
  let report = '';
  for (let rep = 1; rep <= reps; rep++) {
    for (const pile of piles) {
      if (spent + BATCH_USD > maxUsd) {
        console.log(`Stopped before ${pile.name}: $${spent.toFixed(3)} is spent.`);
        continue;
      }
      const { write, calls } = make(pile);
      answers = [];
      const from = Date.now();
      let posts: BatchPost[] = [];
      let error = '';
      try {
        posts = (await write()).posts;
      } catch (e) {
        error = (e as Error)?.message || 'failed';
        failed++;
      }
      const seconds = Math.round((Date.now() - from) / 1000);
      const usd = calls.reduce((sum, c) => sum + c.usd, 0);
      // a call that failed may have cost something it didn't tell us
      spent += error ? Math.max(usd, BATCH_USD) : usd;
      const ready = posts.filter((p) => !p.held).length;
      const unused = posts.filter((p) => p.held?.unused).length;
      const row = `| ${pile.name} ${rep} | ${pile.photos.length} | ${ready} | ${posts.length - ready - unused} | ${unused} | ${seconds} s | $${usd.toFixed(3)} | ${error} |`;
      console.log(row);
      rows.push(row);
      report += `\n## ${pile.name} ${rep}\n\n${pile.watch ? `Look for: ${pile.watch}\n\n` : ''}${posts.map(asText).join('\n')}`;
      writeFileSync(path.join(runDir, `${pile.name}-${rep}.json`), JSON.stringify({ pile, seconds, usd, error, calls, posts, answers }, null, 2));
    }
  }
  writeFileSync(
    path.join(runDir, 'summary.md'),
    `# Photos into posts\n\n| Pile | Photos | Ready | Waiting | Not used | Time | Cost | Error |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n` +
      `${rows.join('\n')}\n\nSpent: $${spent.toFixed(3)}\n${report}`
  );
  console.log(`Spent $${spent.toFixed(3)}. Read ${path.join(runDir, 'summary.md')}`);
  // the app's modules keep timers and connections open
  process.exit(failed ? 1 : 0);
})();
