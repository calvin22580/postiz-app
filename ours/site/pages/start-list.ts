// OURS (2026-12-28): the box on the first ChatGPT advert's page. It reads a
// pasted list with the app's own reader, so the page never promises a split the
// app doesn't make. Nothing is stored or sent. public/start-list.js is built
// from this: node ours/site/build-start-list.mjs
import { isCells, readCells, readPieces, splitsOf } from '../../../apps/frontend/src/ours/many-posts/many.posts.read';

const get = (id: string) => document.getElementById(id)!;
const words = get('words') as HTMLTextAreaElement;
const [said, queue, put, cap] = ['said', 'queue', 'put', 'cap'].map(get);
// for each trade: "Mon", "Monday", its photo and its words
const lists: [string, string, string, string][][] = JSON.parse(get('lists').textContent!);
const oneRow = queue.children[0].cloneNode(true) as HTMLElement;
const exampleCap = `${cap.textContent} Try your own: nothing you paste leaves this page.`;
let example = words.value;
// still showing the example, not the visitor's own list
let untouched = true;
put.hidden = false;
words.readOnly = false;
cap.textContent = exampleCap;

const tell = (text: string) => {
  const b = document.createElement('b');
  b.textContent = text;
  said.replaceChildren(b);
};

const row = (day: string, time: string, text: string, photo?: string, channels = '') => {
  const li = oneRow.cloneNode(true) as HTMLElement;
  const picture = li.querySelector<HTMLImageElement>('.photo')!;
  if (photo) picture.src = `/photos/${photo}.webp`;
  else {
    const space = document.createElement('i');
    space.className = 'photo';
    space.textContent = 'Your photo';
    picture.replaceWith(space);
  }
  const p = li.querySelector('p')!;
  const span = p.querySelector('span')!;
  span.querySelector('b')!.textContent = day;
  // the time sits between the day and the channels' icons
  span.childNodes[1].textContent = ` ${time} `;
  // only where their list says it goes, or on both when it doesn't say
  if (channels) span.querySelectorAll('img').forEach((icon) => channels.toLowerCase().includes(icon.alt.toLowerCase()) || icon.remove());
  p.replaceChildren(span, text);
  return li;
};

document.querySelectorAll<HTMLInputElement>('[name=job]').forEach((pick, i) => {
  pick.onchange = () => {
    const theirs = !untouched || words.value !== example;
    example = lists[i].map(([, day, , text]) => `${day}: ${text}`).join('\n\n');
    if (theirs) return;
    words.value = example;
    tell('3 posts, ready to look through');
    cap.textContent = exampleCap;
    queue.replaceChildren(...lists[i].map(([day, , photo, text]) => row(day, '09:20', text, photo)));
  };
});

words.onfocus = () => {
  if (untouched && words.value === example) words.select();
};

const read = (text: string, today: string) => {
  try {
    const { posts } = isCells(text) ? readCells(text, false, today) : readPieces(text, splitsOf(text)[0], false, today);
    return posts.filter((post) => post.text.trim());
  } catch {
    return [];
  }
};

const ASKS = {
  post: 'is this one of your posts?',
  ending: 'is the last line part of this post?',
};

put.onclick = () => {
  const text = words.value.trim();
  if (!text) {
    tell('Paste a few posts first.');
    words.focus();
    return;
  }
  const show = () => said.scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (untouched && text === example.trim()) return show();
  const day = new Date();
  const today = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const posts = read(text, today);
  if (!posts.length) return tell('We couldn’t find any posts in that. Try pasting them one after another.');
  untouched = false;
  day.setHours(12, 0, 0, 0);
  const rows = posts.slice(0, 31).map((post) => {
    // what only its owner knows waits for them, as it does in the app
    if (post.ask) return { at: +day, li: row(post.ask === 'when' ? `${post.says}?` : `Kanosena asks: ${ASKS[post.ask]}`, '', post.text, undefined, post.channels) };
    // a date that can't be right waits for its owner, as it does in the app
    if (post.unread && !post.date) return { at: +day, li: row(`Check the date: ${post.unread}`, '', post.text, undefined, post.channels) };
    // one without a date takes the next day
    if (!post.date) day.setDate(day.getDate() + 1);
    const at = post.date ? new Date(`${post.date}T12:00`) : new Date(day);
    return { at: +at, li: row(at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }), post.time || '09:20', post.text, undefined, post.channels) };
  });
  queue.replaceChildren(...rows.sort((a, b) => a.at - b.at).map(({ li }) => li));
  tell(posts.length === 1 ? '1 post, ready to look through' : `${posts.length} posts, ready to look through`);
  const times = posts.some((post) => post.ask === 'when') ? 'Kanosena asks if those days are when your posts go out. ' : posts.some((post) => post.check) ? 'Kanosena asks you to check the days and words before anything is scheduled. ' : '';
  cap.textContent = times + 'Nothing you pasted left this page. In Kanosena, paste it once more, add your photos and press Schedule.';
  show();
};
