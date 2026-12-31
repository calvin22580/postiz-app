// OURS: a deterministic stand-in for the AI, used when no ANTHROPIC_API_KEY is
// set (local development, tests, demos). It only lifts sentences that are on
// the page, so they pass the same checks. What it learns is labelled as a
// demo in the app.
import { SitePage } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { FactCategory, FoundFact, RawFact, SettledFact, similarFacts } from '@gitroom/nestjs-libraries/ours/learning/business.facts';
import { RawLesson } from '@gitroom/nestjs-libraries/ours/learning/business.voice';
import { wordsOf } from '@gitroom/nestjs-libraries/ours/memory/brand.memory';
import {
  BusinessLearner,
  FactsOutput,
  LookOverOutput,
  VoiceInput,
  VoiceOutput,
} from '@gitroom/nestjs-libraries/ours/learning/learners/business.learner';

const KINDS: [FactCategory, RegExp][] = [
  ['price', /[£$€]\s?\d/],
  ['history', /\b(?:since|opened in|started|founded)\b/i],
  ['how-it-works', /\bwe (?:roast|bake|make|grind|weigh|build|grow|cook|prepare)\b/i],
  ['message', /\bwe'd rather|\bwe believe|\bworth\b/i],
  ['advice', /\bif you (?:only )?|\btry\b/i],
];

// Sentences of a page's own text, without headings, list items and links
const sentences = (text: string) =>
  text
    .split('\n')
    .filter((l) => !/^(?:##|-|\[|Page description:)/.test(l.trim()))
    // "£45.50" is no end of a sentence
    .flatMap((l) => l.match(/(?:[^.!?]|[.!?](?=\d))+[.!?]+(?!\d)/g) || [])
    .map((s) => s.trim())
    .filter((s) => s.length >= 20 && s.length <= 200);

export class DemoBusinessLearner implements BusinessLearner {
  readonly name = 'demo' as const;

  async readFacts(pages: SitePage[]): Promise<FactsOutput> {
    const facts: RawFact[] = [];
    for (const page of pages) {
      for (const sentence of sentences(page.text)) {
        const kind = KINDS.find(([, re]) => re.test(sentence.replace(/[‘’]/g, "'")));
        if (kind) facts.push({ category: kind[0], value: sentence, url: page.url, quote: sentence });
      }
    }
    return { facts, usages: [] };
  }

  async readVoice(input: VoiceInput): Promise<VoiceOutput> {
    const all = input.samples.flatMap((s) => sentences(s.text));
    const lesson = (text: string, quotes: string[]): RawLesson[] =>
      quotes.length >= 2 ? [{ folder: 'voice', lesson: text, quotes: quotes.slice(0, 3) }] : [];
    return {
      lessons: [
        ...lesson('Keep sentences short and plain.', all.filter((s) => s.split(' ').length <= 9)),
        ...lesson('Write the way people talk, with contractions.', all.filter((s) => /\w['’](?:s|re|ve|ll|t|d)\b/i.test(s))),
      ],
      facts: [],
      usages: [],
    };
  }

  // Much the same words: again, or with another number in them
  async lookOver(facts: FoundFact[], settled: SettledFact[]): Promise<LookOverOutput> {
    const words = (f: { value: string }) => [...wordsOf(f.value.replace(/\d+/g, ' '))].sort().join(' ');
    const all = [...facts, ...settled];
    const repeats = facts.flatMap((f, i) => {
      const at = all.findIndex((k, j) => (j < i || j >= facts.length) && (similarFacts(k, f) || words(k) === words(f)));
      return at < 0 ? [] : [{ fact: i + 1, keep: at + 1, disagree: !similarFacts(all[at], f) }];
    });
    return { found: { repeats }, usages: [] };
  }
}
