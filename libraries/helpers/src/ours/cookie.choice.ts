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
// click reference from when they signed up, perhaps in another browser.
export type Answer = 'yes' | 'no' | 'withdrawn' | null;
export type Choice = Record<Purpose, Answer>;

const MARKS: Record<string, Answer> = { y: 'yes', n: 'no', w: 'withdrawn' };
const mark = (answer: Answer) => Object.keys(MARKS).find((key) => MARKS[key] === answer) ?? '-';

// app.kanosena.com and kanosena.com share their cookies. Any other host, such
// as localhost, keeps its own.
export const siteOf = (host: string) => host.replace(/^app\./, '');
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
  const [, analytics, adverts] = value.match(new RegExp(`^${VERSION}\\.([ynw-])([ynw-])$`)) ?? [];
  return { analytics: MARKS[analytics] ?? null, adverts: MARKS[adverts] ?? null };
};

// The cookie as it stands, a plain string so React can compare it.
export const savedChoice = () => readCookie(CHOICE_COOKIE);
export const readChoice = () => parseChoice(savedChoice());

export const saveChoice = (answers: Partial<Choice>) => {
  const next = { ...readChoice(), ...answers };
  if (answers.adverts === 'no') next.adverts = 'withdrawn';
  if (next.adverts !== 'yes') forgetClick();
  writeCookie(CHOICE_COOKIE, `${VERSION}.${mark(next.analytics)}${mark(next.adverts)}`, CHOICE_KEPT);
  window.dispatchEvent(new Event(CHOICE_EVENT));
};

// The server has forgotten what it held.
export const withdrawalTold = () => {
  if (readChoice().adverts !== 'withdrawn') return;
  writeCookie(CHOICE_COOKIE, `${VERSION}.${mark(readChoice().analytics)}n`, CHOICE_KEPT);
  window.dispatchEvent(new Event(CHOICE_EVENT));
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

// Which questions to ask: only for what is switched on, and about adverts only
// someone who came from one.
export const toAsk = (choice: Choice, on: Record<Purpose, boolean>, click: string): Purpose[] => [
  ...(on.analytics && !choice.analytics ? (['analytics'] as const) : []),
  ...(on.adverts && click && !choice.adverts ? (['adverts'] as const) : []),
];
