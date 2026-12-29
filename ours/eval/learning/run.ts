// OURS: business learning. Reads one website with the app's own reader and
// learner, through the same checks, and writes what it learned as JSON.
// Nobody has confirmed any of it, so every fact is marked "suggested".
// How to run, and what it costs: ours/eval/README.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { costUsd } from '@gitroom/nestjs-libraries/ours/ai/ai.pricing';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { firecrawlSource } from '@gitroom/nestjs-libraries/ours/crawler/firecrawl.page.source';
import { MAX_SITE_PAGES } from '@gitroom/nestjs-libraries/ours/crawler/site.pages';
import { normaliseWebsiteUrl } from '@gitroom/nestjs-libraries/ours/crawler/url.safety';
import { MAX_EXTRA_PAGES, SitePage, WebsiteCrawler } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { enough, groundFacts, lookedOver, needsOwnYes } from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import { groundLessons, MAX_SAMPLES, voiceSamples } from '@gitroom/nestjs-libraries/ours/learning/business.voice';
import { AnthropicBusinessLearner } from '@gitroom/nestjs-libraries/ours/learning/learners/anthropic.business.learner';
import { DemoBusinessLearner } from '@gitroom/nestjs-libraries/ours/learning/learners/demo.business.learner';
import { AnthropicProfileExtractor } from '@gitroom/nestjs-libraries/ours/profile/extractors/anthropic.profile.extractor';
import { DemoProfileExtractor } from '@gitroom/nestjs-libraries/ours/profile/extractors/demo.profile.extractor';
import { groundExtraction } from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const url = arg('url');
// pages from an earlier run (its JSON, or a plain list of pages), so the
// website isn't read twice
const pagesFile = arg('pages');
// posts the business wrote before, as an owner would paste them in: a JSON list
// of texts, or of objects with a text (also under "past"), the newest first
const samplesFile = arg('samples');
const out = arg('out');
// "none" reads the website only
const learnerName = arg('learner', process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'demo')!;
const LEARNERS = ['anthropic', 'demo', 'none'];
// only the facts, to compare models for them without paying for the rest again
const factsOnly = process.argv.includes('--facts-only');
const maxPages = Math.min(MAX_SITE_PAGES, Number.parseInt(arg('max-pages', String(MAX_SITE_PAGES))!, 10));
// Firecrawl, with OURS_FIRECRAWL_API_KEY set: when-empty or all
const firecrawlFor = arg('firecrawl');

const spent = (usages: AiCallUsage[]) => usages.reduce((sum, u) => sum + (costUsd(u.model, u) || 0), 0);
const counts = (reasons: string[]) =>
  Object.entries(
    reasons.reduce<Record<string, number>>((all, r) => ({ ...all, [r.split(':')[0]]: (all[r.split(':')[0]] || 0) + 1 }), {})
  )
    .map(([r, n]) => `${n} ${r}`)
    .join(', ') || 'none';

const read = async () => {
  if (pagesFile) {
    const saved = JSON.parse(readFileSync(pagesFile, 'utf8'));
    const pages = (Array.isArray(saved) ? saved : saved.pages) as SitePage[];
    return { pages: pages.map((p) => ({ ...p, kind: p.kind || ('page' as const) })), skipped: [], reader: 'saved', cost: 0 };
  }
  if (!url) throw new Error('Give a website with --url, or pages from an earlier run with --pages');
  const firecrawl = firecrawlFor ? firecrawlSource({ ...process.env, OURS_FIRECRAWL: firecrawlFor }) : null;
  if (firecrawlFor && !firecrawl) throw new Error('--firecrawl needs OURS_FIRECRAWL_API_KEY, and is when-empty or all');
  // "#/our-shop" is a page of its own, as in BusinessLearningService.start
  const start = normaliseWebsiteUrl(url);
  start.hash = url.match(/#!?\/.*/)?.[0].trim() || '';
  const { pages, skipped } = await new WebsiteCrawler().crawlSite(start, {
    maxPages,
    ...firecrawl,
    onProgress: (p) => {
      if (p.title) process.stderr.write(`  ${p.done}/${p.total} ${p.title.slice(0, 80)}\n`);
    },
  });
  return { pages, skipped, reader: firecrawl ? `firecrawl (${firecrawlFor})` : 'own', cost: firecrawl?.source.costUsd() || 0 };
};

// As many as the app takes, or fewer with --max-samples, each long enough to
// learn from.
const pastPosts = () => {
  if (!samplesFile) return [];
  const saved = JSON.parse(readFileSync(samplesFile, 'utf8'));
  return ((Array.isArray(saved) ? saved : saved.past) as (string | { text: string })[])
    .map((p) => (typeof p === 'string' ? p : p.text || '').trim())
    .filter((text) => text.length >= 20)
    .slice(0, Math.min(MAX_SAMPLES, Number.parseInt(arg('max-samples', String(MAX_SAMPLES))!, 10)));
};

// The business profile the app fills in from the same read: contact details and
// opening hours are only there.
const readProfile = async (pages: SitePage[]) => {
  const extractor = learnerName === 'anthropic' ? new AnthropicProfileExtractor() : new DemoProfileExtractor();
  const main = pages.filter((p) => p.kind === 'page').slice(0, 1 + MAX_EXTRA_PAGES);
  const { raw, usages } = await extractor.extract(main);
  const { fields } = groundExtraction(raw, main);
  return {
    profile: Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.claims.map((c) => c.value)])),
    cost: spent(usages),
  };
};

const main = async () => {
  if (!LEARNERS.includes(learnerName)) throw new Error(`--learner is one of ${LEARNERS.join(', ')}`);
  const from = Date.now();
  const { pages, skipped, reader, cost: readingCost } = await read();
  const readIn = Date.now() - from;
  const posts = pages.filter((p) => p.kind === 'post');
  console.log(
    `Read ${pages.length - posts.length} pages and ${posts.length} posts (${posts.filter((p) => p.publishedOn).length} dated), ${pages.reduce((n, p) => n + p.text.length, 0).toLocaleString('en-GB')} characters, in ${Math.round(readIn / 1000)}s with ${reader}${readingCost ? `, for $${readingCost.toFixed(4)}` : ''}. Skipped ${skipped.length}: ${counts(skipped.map((s) => s.reason))}`
  );

  let facts: object[] = [];
  let voice: object[] = [];
  let profile: object = {};
  let learningCost = 0;
  if (learnerName !== 'none') {
    const learner = learnerName === 'anthropic' ? new AnthropicBusinessLearner() : new DemoBusinessLearner();
    const past = pastPosts();
    const samples = voiceSamples(pages, past);
    if (samplesFile) console.log(`Learning the voice from ${past.length} earlier posts too`);
    const [listed, heard, filled] = await Promise.all([
      learner.readFacts(pages),
      factsOnly ? { lessons: [], facts: [], usages: [] } : learner.readVoice({ samples, settled: [] }),
      factsOnly ? { profile: {}, cost: 0 } : readProfile(pages),
    ]);
    profile = filled.profile;
    const grounded = groundFacts([...heard.facts, ...listed.facts], pages);
    const { found, usages } = await learner.lookOver(grounded.facts, []);
    const looked = lookedOver(grounded.facts, found);
    const toCheck = enough(looked);
    learningCost = spent(listed.usages) + spent(heard.usages) + spent(usages) + filled.cost;
    const lessons = groundLessons(heard.lessons, samples);
    facts = toCheck.map(({ matchKey, ...f }) => ({
      id: matchKey,
      ...f,
      needsOwnYes: needsOwnYes(f),
      status: 'suggested',
    }));
    voice = lessons.lessons.map((l) => ({
      category: l.folder,
      lesson: l.lesson,
      examples: l.examples.map((e) => e.quote),
    }));
    console.log(
      `Facts: kept ${facts.length} of ${heard.facts.length + listed.facts.length}. Dropped: ${counts(grounded.dropped)}, ${grounded.facts.length - looked.length} on a second look, ${looked.length - toCheck.length} more than an owner will check\n` +
        `Voice: kept ${voice.length} of ${heard.lessons.length}. Dropped: ${counts(lessons.dropped)}\n` +
        `Learning took ${Math.round((Date.now() - from - readIn) / 1000)}s and cost $${learningCost.toFixed(4)} (facts $${spent(listed.usages).toFixed(4)}, voice $${spent(heard.usages).toFixed(4)}, second look $${spent(usages).toFixed(4)}, profile $${filled.cost.toFixed(4)})`
    );
  }

  const result = {
    website: url || pages[0]?.url,
    readAt: new Date().toISOString(),
    reader,
    learner: learnerName,
    costUsd: Math.round((readingCost + learningCost) * 1e6) / 1e6,
    pages: pages.map(({ url: at, title, kind, publishedOn, text }) => ({ url: at, title, kind, publishedOn, text })),
    skipped,
    profile,
    facts,
    voice,
  };
  if (out) {
    writeFileSync(out, JSON.stringify(result, null, 2));
    console.log(`Written to ${out}`);
  } else {
    console.log(JSON.stringify({ profile, facts, voice }, null, 2));
  }
};

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
