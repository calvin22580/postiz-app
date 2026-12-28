// OURS: whether one post being written is really several, pasted in one go.
// Strict, as the owner may only be writing: a missed list is better than a
// wrong guess. It takes something only a plan of posts has: a caption or
// hashtags under each, "Post 1", a column of posts, an assistant's "Here are 7
// posts", or its marks around each day. Days alone don't do: a pub's week, a
// timetable, market dates and a diary have those too. Loaded by the editor
// only once there is enough to read (many.posts.offer.tsx).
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

const NUMBERED = /^\W*(?:post|caption)\s*#?\s*\d{1,3}\b/i;
// what an assistant writes beside a post, and nobody writes in one
const LABEL = /^\W*(?:(?:facebook |instagram )?caption|hashtags|(?:image|photo|visual) (?:idea|suggestion))\W*:/i;
// "Here are 7 posts for the week", never "Would you like more posts?"
const SAID = /\b(?:here(?:[’']s| is| are)|below (?:is|are)|(?:week|month|days)(?:[’']s worth)? of)\b.*\b(?:posts|captions)\b/i;
const COLUMN = /^\W*(?:posts?|captions?|copy|content)(?: (?:text|copy|caption))?\W*$/i;
// "**Monday:** Fresh bread today", "## Monday – Meet the team"
const MARKED = /^\s*(?:\d{1,3}[.)]\s+)?(?:#{1,6}\s\W*|[^\w*]*\*\*\W*)(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/i;
const WEEK = /^\W*week\s+(\d{1,2})\b/i;
// "9am to 5pm", "at 8", "7.30pm", "£5": opening hours, a pub's week and a
// timetable say when and how much, day after day
const EVENT = /£\s?\d|\b\d{1,2}(?:[:.]\d{2})?\s*[ap]\.?m\b|\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s*(?:[-–—]|to|till?|until)\s*\d{1,2}\b|\b(?:at|from|until|till?|by) \d{1,2}\b|\bclosed\b/i;
const areEvents = (posts: ReadPost[]) => posts.filter((p) => EVENT.test(p.text)).length * 2 >= posts.length;

// How many posts the "Add many posts" page would find, or 0 when this may well
// be one post.
export const severalIn = (text: string): number => {
  const today = newDayjs().format('YYYY-MM-DD');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < FEWEST) return 0;
  const count = (test: RegExp) => lines.filter((l) => test.test(l)).length;
  try {
    if (isCells(text)) {
      const names = lines.find((l) => /[\t|]/.test(l)) || '';
      if (!names.split(/[\t|]/).some((name) => COLUMN.test(name))) return 0;
      const { posts } = readCells(text, isUSCitizen(), today);
      const placed = posts.filter((p) => p.date || p.unread || p.channels).length;
      return placed >= FEWEST && areWordy(posts, 6) ? posts.length : 0;
    }
    const [split] = splitsOf(text);
    if (!split || split === 'one' || split === 'lines') return 0;
    const { posts, said = [] } = readPieces(text, split, isUSCitizen(), today);
    const sure = count(LABEL) >= FEWEST || count(NUMBERED) >= FEWEST || said.some((s) => SAID.test(s));
    if (sure) return areWordy(posts, 7) ? posts.length : 0;
    // each day a paragraph of its own
    const apart = text.trim().split(/\n[ \t]*\r?\n/).length >= posts.length;
    if (split !== 'days' || !apart || areEvents(posts)) return 0;
    // "**Monday 6pm:** beginners’ yoga" can be a class
    if (count(MARKED) >= posts.length) return areWordy(posts, posts.some((p) => p.time) ? 12 : 7) ? posts.length : 0;
    // weeks of days that each say when the post goes out, with the week named
    // once or beside every day. One for each week can be a course: "Week 1:
    // 5 January, 7pm: breathing and balance"
    const weeks = new Set(lines.map((l) => Number(WEEK.exec(l)?.[1])).filter(Boolean)).size;
    const planned = weeks > 1 && posts.length > weeks && posts.every((p) => (p.date || p.meant) && p.time);
    return planned && areWordy(posts, 12) ? posts.length : 0;
  } catch {
    return 0;
  }
};
