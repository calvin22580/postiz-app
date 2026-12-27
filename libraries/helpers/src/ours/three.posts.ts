// OURS (2026-12-27): the free "three posts" page's switch and limits, read by
// the page and the server alike so they can't disagree. A visitor gives their
// website's address and we write three posts from what it says
// (ours/docs/three-posts.md). Off unless OURS_THREE_POSTS says otherwise.
type Env = Record<string, string | undefined>;

export type ThreePostsMode = 'ai' | 'demo';

// demo: a stand-in writes the posts, costs nothing and says so on the page.
// ai: Claude writes them. It needs a key of its own, so the rest of the app's
// AI stays off, and the robot check. With any of them missing the page is off.
export const threePostsMode = (env: Env = process.env): ThreePostsMode | undefined => {
  if (env.OURS_THREE_POSTS === 'demo') return 'demo';
  return env.OURS_THREE_POSTS === 'ai' &&
    env.OURS_THREE_POSTS_ANTHROPIC_KEY?.trim() &&
    env.OURS_TURNSTILE_SITE_KEY?.trim() &&
    env.OURS_TURNSTILE_SECRET_KEY?.trim()
    ? 'ai'
    : undefined;
};

// The most previews we pay for. Whole numbers up to a ceiling, so a slip of
// the finger can't raise the bill tenfold; anything else keeps the default.
const cap = (value: string | undefined, fallback: number, most: number) =>
  value && /^\d{1,5}$/.test(value) && Number(value) <= most ? Number(value) : fallback;

export const threePostsCaps = (env: Env = process.env) => ({
  day: cap(env.OURS_THREE_POSTS_DAILY, 30, 100),
  month: cap(env.OURS_THREE_POSTS_MONTHLY, 300, 1000),
});

// How long posts wait for someone who doesn't sign up.
export const THREE_POSTS_DAYS = 7;

// 32 random bytes, base64url. It only ever travels after the # of an address
// or in the body of a request.
export const THREE_POSTS_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export type ThreePostsProblem =
  // the address isn't one we can open
  | 'address'
  // its robots.txt asks us not to
  | 'robots'
  // too little on it to write from, or nothing we could back up
  | 'thin'
  // today's or this month's are all used
  | 'full'
  | 'failed';

export interface ThreePost {
  // when we'd post it, as YYYY-MM-DD
  date: string;
  text: string;
  // what each thing it says rests on
  from: { value: string; url: string; quote: string }[];
}

export type ThreePosts =
  | { state: 'reading' | 'writing' }
  | { state: 'failed'; problem: ThreePostsProblem; website: string }
  // never existed, or gone after the week
  | { state: 'gone' }
  | { state: 'ready'; businessName: string; website: string; demo: boolean; posts: ThreePost[] };
