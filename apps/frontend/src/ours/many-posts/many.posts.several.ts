// OURS: whether one post being written is really several, pasted in one go.
// Strict, as the owner may only be writing: it counts days, numbered posts and
// tables, and only with a post's worth of words under each. Opening hours,
// prices, tips and paragraphs aren't posts. Loaded by the editor only once
// there is enough to read (many.posts.offer.tsx).
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { isUSCitizen } from '@gitroom/frontend/components/launches/helpers/isuscitizen.utils';
import { isCells, ReadPost, readCells, readPieces, splitsOf } from '@gitroom/frontend/ours/many-posts/many.posts.read';

const FEWEST = 3;

const wordsIn = ({ text }: ReadPost) => (text.match(/[\p{L}][\p{L}\p{N}’'-]*/gu) || []).length;
// as many words as a short post has, in most of them
const areWordy = (posts: ReadPost[], usual: number) => {
  const sizes = posts.map(wordsIn).sort((a, b) => a - b);
  return posts.length >= FEWEST && sizes[Math.floor((sizes.length - 1) / 2)] >= usual;
};

const DAY = /^\W*(?:post\s*\d{1,3}\W+|week\s*\d{1,3}\W+)?(?:\d{1,3}[.)]\W+)?(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/i;
const NUMBERED = /^\W*(?:post|caption)\s*#?\s*\d{1,3}\b/i;
// what an assistant writes beside a post, and nobody writes in one
const LABEL = /^\W*(?:(?:facebook |instagram )?caption|hashtags|(?:image|photo|visual) (?:idea|suggestion))\W*:/i;
const SAID = /\b(?:posts|captions)\b/i;

// How many posts the "Add many posts" page would find, or 0 when this may well
// be one post.
export const severalIn = (text: string): number => {
  const today = newDayjs().format('YYYY-MM-DD');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < FEWEST) return 0;
  const count = (test: RegExp) => lines.filter((l) => test.test(l)).length;
  try {
    if (isCells(text)) {
      const { posts } = readCells(text, isUSCitizen(), today);
      const placed = posts.filter((p) => p.date || p.unread || p.channels).length;
      return placed >= FEWEST && areWordy(posts, 6) ? posts.length : 0;
    }
    const [split] = splitsOf(text);
    if (!split || split === 'one' || split === 'lines') return 0;
    const { posts, said = [] } = readPieces(text, split, isUSCitizen(), today);
    const labelled = count(LABEL) >= FEWEST || said.some((s) => SAID.test(s));
    // a diary of events has its days line under line, or the event on the day's
    // own line. A week of posts has the day alone, and room between
    const apart =
      text.trim().split(/\n[ \t]*\r?\n/).length >= posts.length &&
      (split === 'gaps' || lines.filter((l) => DAY.test(l) && l.trim().length < 45).length >= FEWEST);
    const sure = labelled || count(NUMBERED) >= FEWEST;
    const dated = split === 'gaps' ? posts.every((p) => p.date) : count(DAY) >= FEWEST;
    if (!sure && !dated) return 0;
    return areWordy(posts, sure || apart ? 7 : 14) ? posts.length : 0;
  } catch {
    return 0;
  }
};
