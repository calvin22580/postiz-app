// OURS (2026-12-27): a post made for several channels keeps a copy for each,
// and the editor changes only the one in view. An owner who corrected a price
// for one shop was told "Updated successfully" while the other two still had
// the old one. When only one channel changed and others still match what it
// said before, the save now asks about them (use.matching.channels.ts), and the
// message afterwards names what was changed.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
dayjs.extend(utc);

type Media = { path?: string; alt?: string | null; thumbnail?: string | null; thumbnailTimestamp?: number | null };
type Value = { id?: string; content?: string | null; image?: Media[]; delay?: number | null };
// a channel as the editor opened it
export type Opened = {
  integration: string;
  posts: {
    id: string;
    content?: string | null;
    image?: unknown;
    delay?: number | null;
    state?: string;
    publishDate?: Date | string;
    intervalInDays?: number | null;
  }[];
};
// a channel as the editor is about to save it
export type Written = { integration: { id: string }; date?: string; value: Value[] };

// The writing box marks a paragraph's direction as soon as it is edited, and
// older posts were saved without paragraphs.
const words = (content?: string | null) =>
  (/<p[\s>]/i.test(content || '')
    ? content!
    : (content || '').split('\n').map((line) => `<p>${line}</p>`).join('')
  ).replace(/ dir="auto"/g, '');

type Said = { content?: string | null; image?: unknown; delay?: number | null }[];
const says = (values: Said) =>
  JSON.stringify(
    values.map(({ content, image }) => [
      words(content),
      (Array.isArray(image) ? (image as Media[]) : []).map(
        ({ path, alt, thumbnail, thumbnailTimestamp }) => [path, alt || '', thumbnail || '', thumbnailTimestamp ?? '']
      ),
    ])
  );
const delays = (values: Said) => values.map(({ delay }) => delay || 0).join();
// a picture inside the text, which only some kinds of post can show
const inline = (values: Said) => values.some(({ content }) => /<img\b/i.test(content || ''));

const minute = (date?: Date | string) => dayjs.utc(date).format('YYYY-MM-DDTHH:mm');

// How each channel is saved. "Just update" leaves a scheduled post at the time
// it already had, whatever the editor's date says (keepQueuedDates).
type SavedAs = (id: string) => string;

const compare = (opened: Opened[], written: Written[], date: string, savedAs: SavedAs) =>
  written.flatMap((post) => {
    const was = opened.find((channel) => channel.integration === post.integration.id);
    const first = was?.posts[0];
    if (!was || !first) return [];
    const said = says(was.posts);
    const time = minute(first.publishDate);
    const kept = first.state === 'QUEUE' && savedAs(was.integration) === 'update';
    return [
      {
        post,
        was,
        said,
        time,
        kept,
        text: says(post.value) !== said,
        // the wait before a comment, which the question has no words for: it
        // goes along with new text, but is never asked about by itself
        delay: delays(was.posts),
        delayed: delays(post.value) !== delays(was.posts),
        // the others could be posts that would leave the picture out
        pictured: inline(post.value) && !inline(was.posts),
        // a repeating post opens on one of its dates, not the one it began on
        moved: !first.intervalInDays && !kept && minute(post.date || date) !== time,
        // one that already went out, or failed, has nothing left to match,
        // unless it went out and repeats: then the next one goes out with
        // these words (a failed one has stopped)
        waits:
          first.state === 'DRAFT' ||
          (first.state === 'QUEUE' && dayjs.utc(first.publishDate).isAfter(dayjs())) ||
          (first.state === 'PUBLISHED' && !!first.intervalInDays),
      },
    ];
  });

// Someone tagged in the text is known by their account on that platform.
const tagged = (post: Written) => post.value.some(({ content }) => (content || '').includes('data-mention-id'));

export const isPast = (post: Written, date: string) => !dayjs.utc(post.date || date).isAfter(dayjs());

// The one channel that was changed, and those still as it was.
export const changedAlone = (
  opened: Opened[],
  written: Written[],
  date: string,
  platform: (id: string) => string | undefined,
  savedAs: SavedAs
) => {
  const channels = compare(opened, written, date, savedAs);
  const [one, ...more] = channels.filter((channel) => channel.text || channel.moved || channel.delayed);
  if (!one?.waits || more.length || !(one.text || one.moved) || (one.text && one.pictured)) return undefined;
  // a time that has passed would send the others straight away
  if (one.moved && isPast(one.post, date)) return undefined;
  const others = channels.filter(
    (channel) =>
      channel !== one &&
      channel.waits &&
      (!one.text || (channel.said === one.said && channel.delay === one.delay)) &&
      (!one.text || !tagged(one.post) || platform(channel.was.integration) === platform(one.was.integration)) &&
      (!one.moved || (channel.time === one.time && !channel.kept))
  );
  return others.length ? { one, others } : undefined;
};

// Gives the others the same change. Each keeps its own posts, so what was
// scheduled is changed, never added a second time.
export const matchOthers = ({ one, others }: NonNullable<ReturnType<typeof changedAlone>>, date: string) => {
  for (const { post, was } of others) {
    if (one.text) {
      post.value = one.post.value.map((value, index) => ({ ...value, id: was.posts[index]?.id }));
    }
    if (one.moved) post.date = one.post.date || date;
  }
};

// What a save changed, when it was the same for each channel it changed and it
// left others of the post alone.
export const changedOnly = (opened: Opened[], written: Written[], date: string, savedAs: SavedAs) => {
  const channels = compare(opened, written, date, savedAs);
  const changed = channels.filter((channel) => channel.text || channel.moved);
  const [one] = changed;
  if (!one || changed.length === channels.length) return undefined;
  if (changed.some((channel) => channel.text !== one.text || channel.moved !== one.moved)) return undefined;
  return { text: one.text, moved: one.moved, ids: changed.map((channel) => channel.was.integration) };
};
