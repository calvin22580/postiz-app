// OURS: business learning. How the business already sounds, as starting
// lessons for brand memory. A lesson is about the writing, never about the
// business, and is kept only when at least two passages we really read show
// it. The owner sees each one with those passages and can switch it off.
import { looksLikeInstruction } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';
import { SitePage } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import {
  lessonProblems,
  MemoryFolder,
  similarLessons,
  StartingLesson,
} from '@gitroom/nestjs-libraries/ours/memory/brand.memory';
import { normaliseForMatch } from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';

// The folders of brand memory a website can tell us about. What an owner
// likes, avoids or wants to post about, only their own actions can show.
export const VOICE_FOLDERS: MemoryFolder[] = ['voice', 'phrases'];
export const MAX_STARTING_LESSONS = 10;
const MIN_EXAMPLES = 2;
const MAX_EXAMPLES = 4;

// How many posts an owner can paste in
export const MAX_SAMPLES = 10;

// The most of each passage and how many of each kind the learner reads
const SAMPLE_CHARS = 4000;
const MAX_MAIN_PAGES = 7;
const MAX_POSTS = 12;

// Something the business wrote. No address for a post the owner pasted in.
export interface VoiceSample {
  from: 'website' | 'blog' | 'pasted';
  url?: string;
  title: string;
  publishedOn?: string;
  text: string;
}

export interface RawLesson {
  folder?: string;
  lesson?: string;
  quotes?: string[];
}

const TELLING = /about|story|who-we-are|what-we-do|service|values|mission|why/i;

// The passages that show the voice best: posts the owner pasted in, the
// homepage, the pages about the business, and its newest posts.
export const voiceSamples = (pages: SitePage[], pasted: string[]): VoiceSample[] => {
  const cut = (text: string) => text.slice(0, SAMPLE_CHARS);
  const [home, ...rest] = pages.filter((p) => p.kind === 'page');
  const main = [...rest].sort((a, b) => Number(TELLING.test(b.url)) - Number(TELLING.test(a.url)));
  const posts = pages
    .filter((p) => p.kind === 'post')
    .sort((a, b) => (b.publishedOn || '').localeCompare(a.publishedOn || ''));
  return [
    ...pasted.slice(0, MAX_SAMPLES).map((text) => ({ from: 'pasted' as const, title: 'A post the owner likes', text: cut(text) })),
    ...[home, ...main]
      .filter((p) => !!p)
      .slice(0, MAX_MAIN_PAGES)
      .map((p) => ({ from: 'website' as const, url: p.url, title: p.title, text: cut(p.text) })),
    ...posts
      .slice(0, MAX_POSTS)
      .map((p) => ({ from: 'blog' as const, url: p.url, title: p.title, publishedOn: p.publishedOn, text: cut(p.text) })),
  ];
};

export const groundLessons = (found: RawLesson[], samples: VoiceSample[]) => {
  const texts = samples.map((s) => ({ url: s.url, text: normaliseForMatch(s.text) }));
  const lessons: StartingLesson[] = [];
  const dropped: string[] = [];
  for (const raw of found) {
    const lesson = String(raw?.lesson || '').replace(/\s+/g, ' ').trim();
    const folder = raw?.folder as MemoryFolder;
    const examples: StartingLesson['examples'] = [];
    for (const quote of Array.isArray(raw?.quotes) ? raw.quotes : []) {
      const q = normaliseForMatch(String(quote || ''));
      const at = q.length >= 4 && q.length <= 300 && !looksLikeInstruction(q) ? texts.find((t) => t.text.includes(q)) : undefined;
      if (at && !examples.some((e) => normaliseForMatch(e.quote) === q)) {
        examples.push({ quote: String(quote).trim(), ...(at.url ? { url: at.url } : {}) });
      }
    }
    const problems = !lesson || !VOICE_FOLDERS.includes(folder) ? ['no such lesson'] : lessonProblems(lesson, folder);
    const reason =
      problems[0] ||
      (looksLikeInstruction(lesson)
        ? 'reads like an instruction to an AI'
        : examples.length < MIN_EXAMPLES
        ? 'not shown by two passages'
        : lessons.length >= MAX_STARTING_LESSONS || lessons.some((l) => similarLessons(l.lesson, lesson))
        ? 'already have it, or enough'
        : '');
    if (reason) {
      dropped.push(reason);
      continue;
    }
    lessons.push({ folder, lesson, examples: examples.slice(0, MAX_EXAMPLES) });
  }
  return { lessons, dropped };
};
