// OURS (2026-12-28): what a visitor said about cookies, asked once for
// kanosena.com and the app together (ours/docs/visitors.md). Two purposes,
// each with its own answer: seeing how people use our pages, and telling the
// place an advert ran what it led to. No answer means no. Shared by the app
// and the website's own script (ours/site/pages/visitors.ts).

export const CHOICE_COOKIE = 'ours_cookie_choice';
export const CLICK_COOKIE = 'ours_ad_click';
const CHOICE_EVENT = 'ours-cookie-choice';
const DAY = 24 * 60 * 60;
// Asked again after six months.
const CHOICE_KEPT = 182 * DAY;
const CLICK_KEPT = 30 * DAY;

// Change it when what we ask changes, so that everyone is asked again.
const VERSION = '1';

export type Purpose = 'analytics' | 'adverts';
// 'withdrawn' is a no that our server still has to hear about: it may hold the
// click reference from when they signed up, perhaps in another browser. With
// 'unmatched' it answered that nobody is signed in, or someone who owns no
// business, so the app asks again whenever someone signs in here.
export type Answer = 'yes' | 'no' | 'withdrawn' | 'unmatched' | null;
export type Choice = Record<Purpose, Answer>;

const MARKS: Record<string, Answer> = { y: 'yes', n: 'no', w: 'withdrawn', u: 'unmatched' };
const mark = (answer: Answer) => Object.keys(MARKS).find((key) => MARKS[key] === answer) ?? '-';

// app.kanosena.com and kanosena.com, with or without www, share their cookies.
// Any other host, such as localhost, keeps its own.
export const siteOf = (host: string) => host.replace(/^(app|www)\./, '');
const domain = (host: string) =>
  /[a-z]/i.test(host) && siteOf(host).includes('.') ? `; Domain=${siteOf(host)}` : '';

const readCookie = (name: string) => {
  const found = document.cookie.split('; ').find((cookie) => cookie.startsWith(name + '='));
  try {
    return found ? decodeURIComponent(found.slice(name.length + 1)) : '';
  } catch {
    return '';
  }
};

const writeCookie = (name: string, value: string, seconds: number) => {
  const { hostname, protocol } = window.location;
  document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${seconds}; Path=/; SameSite=Lax${domain(hostname)}${protocol === 'https:' ? '; Secure' : ''}`;
};

export const parseChoice = (value: string): Choice => {
  const [, analytics, adverts] = value.match(new RegExp(`^${VERSION}\\.([ynwu-])([ynwu-])$`)) ?? [];
  return { analytics: MARKS[analytics] ?? null, adverts: MARKS[adverts] ?? null };
};

// An answer this browser wouldn't keep because it blocks cookies, for as long
// as the page is open. Never a yes: nothing optional runs without the cookie.
let unkept = '';

// The cookie as it stands, a plain string so React can compare it.
export const savedChoice = () => unkept || readCookie(CHOICE_COOKIE);
export const readChoice = () => parseChoice(savedChoice());

const writeChoice = ({ analytics, adverts }: Choice) => {
  const value = `${VERSION}.${mark(analytics)}${mark(adverts)}`;
  writeCookie(CHOICE_COOKIE, value, CHOICE_KEPT);
  unkept = readCookie(CHOICE_COOKIE) === value ? '' : value.replace(/y/g, 'n');
  window.dispatchEvent(new Event(CHOICE_EVENT));
};

// How often this page was told yes or no to adverts. Our server's answer counts
// only for the no it was asked about, not for a newer one.
let given = 0;

export const saveChoice = (answers: Partial<Choice>) => {
  if (answers.adverts) given++;
  const next = { ...readChoice(), ...answers };
  if (answers.adverts === 'no') next.adverts = 'withdrawn';
  if (next.adverts !== 'yes') forgetClick();
  writeChoice(next);
};

// Asks our server to forget what it holds: now, and again a little later each
// time it can't be reached, until the page closes or the answer changes. A no it
// hasn't heard stays 'withdrawn', so the next page asks again.
const FIRST_WAIT = 5_000;
const LONGEST_WAIT = 5 * 60_000;
const DEADLINE = 10_000; // no answer by then counts as not reached
export const isWithdrawn = ({ adverts }: Choice) => adverts === 'withdrawn' || adverts === 'unmatched';
export const tellWithdrawal = (send: () => Promise<Response | undefined>) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = async (): Promise<Answer> => {
    try {
      const response = await send();
      if (response?.ok) return (await response.json()).forgotten ? 'no' : 'unmatched';
      return response?.status === 401 ? 'unmatched' : null;
    } catch {
      return null;
    }
  };
  const late = () => new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), DEADLINE)));
  const ask = async (wait: number): Promise<void> => {
    // Answered again in another tab, or heard from there: this page follows.
    if (!isWithdrawn(readChoice())) return void window.dispatchEvent(new Event(CHOICE_EVENT));
    const about = given;
    const adverts = await Promise.race([heard(), late()]);
    if (stopped) return;
    clearTimeout(timer);
    if (about !== given) return ask(FIRST_WAIT);
    const choice = readChoice();
    if (!adverts) timer = setTimeout(() => ask(Math.min(wait * 2, LONGEST_WAIT)), wait);
    else if (!isWithdrawn(choice)) window.dispatchEvent(new Event(CHOICE_EVENT));
    else if (choice.adverts !== adverts) writeChoice({ ...choice, adverts });
  };
  void ask(FIRST_WAIT);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};

// Also when they come back to this tab: they may have changed it on the other site.
export const subscribeChoice = (onChange: () => void) => {
  window.addEventListener(CHOICE_EVENT, onChange);
  window.addEventListener('focus', onChange);
  return () => {
    window.removeEventListener(CHOICE_EVENT, onChange);
    window.removeEventListener('focus', onChange);
  };
};

// The reference OpenAI adds to the address when someone clicks our advert in
// ChatGPT. Passed on exactly as it came, or not at all.
export const CLICK_PARAM = 'oppref';
export const CLICK_MAX = 512;
export const clickInAddress = (search: string) => {
  const found = new URLSearchParams(search).getAll(CLICK_PARAM);
  return found.length === 1 && found[0].trim() && found[0].length <= CLICK_MAX ? found[0] : '';
};

// Kept only after a yes. The newest click is the one that counts.
export const keepClick = (click: string) => {
  if (click && readChoice().adverts === 'yes') writeCookie(CLICK_COOKIE, click, CLICK_KEPT);
};
export const savedClick = () => (readChoice().adverts === 'yes' ? readCookie(CLICK_COOKIE) : '');
export const forgetClick = () => {
  if (readCookie(CLICK_COOKIE)) writeCookie(CLICK_COOKIE, '', 0);
};

// What "Cookie settings" shows: everything that is switched on, so that a yes
// given in another browser can be taken back in this one.
export const toChange = (on: Record<Purpose, boolean>) => (['analytics', 'adverts'] as const).filter((purpose) => on[purpose]);

// The pop-up asks about everything that is on, until each has an answer.
export const mustAsk = (choice: Choice, on: Record<Purpose, boolean>) => toChange(on).some((purpose) => !choice[purpose]);
