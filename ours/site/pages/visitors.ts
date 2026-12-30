// OURS (2026-12-28): the cookie question on kanosena.com, and PostHog after a
// yes (ours/docs/visitors.md). The only script on the site that can store or
// send anything. build-pages.mjs bundles it into public/visitors/ and adds it
// to the pages only while something in it is switched on. The question, its
// answer and what PostHog may see are the app's own, imported from there.
import {
  clickInAddress, keepClick, mustAsk, readChoice, saveChoice, subscribeChoice, tellWithdrawal, toChange,
  type Purpose,
} from '@gitroom/helpers/ours/cookie.choice';
import { choiceWords as words } from '@gitroom/frontend/ours/analytics/choice.words';
import { startAnalytics, stopAnalytics } from '@gitroom/frontend/ours/analytics/posthog';

// Filled in by build-pages.mjs: PostHog's project key ('' for off), and whether
// adverts are measured.
declare const POSTHOG_KEY: string;
declare const ADVERTS: boolean;

const SETTINGS = '#cookie-settings';
const FORGET = 'https://app.kanosena.com/api/ours/ad-results/forget';
const click = clickInAddress(location.search);
const on = { analytics: !!POSTHOG_KEY, adverts: ADVERTS };

const style = document.createElement('style');
style.textContent = `
.cookies{width:480px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 40px);margin:auto;padding:24px;border:0;border-radius:20px;background:#fff;color:var(--k-ink);--muted:#5B5868;font-size:15px;line-height:1.5;overscroll-behavior:contain;box-shadow:0 40px 90px -30px rgba(18,18,18,.6)}
.cookies::backdrop{background:rgba(18,18,18,.55)}
.cookies>*+*{margin-top:14px}
.cookies h2{font-size:20px;line-height:1.35;letter-spacing:-.01em;outline:0}
.cookies .cap{font-size:14px}
.cookies ul{display:grid;gap:8px;padding-left:20px;list-style:disc}
.cookies b{font-weight:600}
.cookies label{display:flex;align-items:center;gap:12px;min-height:44px;cursor:pointer}
.cookies label+label{margin-top:0}
.cookies input{width:20px;height:20px;flex:none;accent-color:var(--k-violet)}
.cookies div{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:10px}
.cookies button{min-height:46px;padding:0 14px;border-radius:10px;box-shadow:inset 0 0 0 1px var(--muted);font-weight:600}
.cookies button:hover{box-shadow:inset 0 0 0 1px var(--k-ink)}
.cookies button:last-child{background:var(--k-violet);color:#fff;box-shadow:none}
.cookies button:last-child:hover{background:var(--k-violet-deep)}
.cookies a{color:var(--k-ink)}
footer .cookie-settings{text-align:left}
footer .cookie-settings:hover{text-decoration:underline;text-underline-offset:4px}
@media (max-width:640px){.cookies{margin-bottom:12px;padding:16px}}
@media (forced-colors:active){.cookies,.cookies button{border:1px solid}}
@media print{.cookies{display:none}}`;

const make = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, text = '', className = '') => {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
};

let box: HTMLDialogElement | null = null;
let settings = false;

const close = () => {
  const old = box;
  box = null;
  settings = false;
  old?.remove();
};

const answer = (shown: Purpose[], yes: Purpose[]) => {
  if (!yes.includes('analytics')) stopAnalytics();
  close();
  saveChoice(Object.fromEntries(shown.map((purpose) => [purpose, yes.includes(purpose) ? 'yes' : 'no'])));
  keepClick(click);
};

// Over everything, with the page behind it out of reach, until they answer.
const draw = () => {
  const choice = readChoice();
  const shown = toChange(on);
  const next = make('dialog', '', 'cookies ph-no-capture');
  next.setAttribute('aria-labelledby', 'cookies-title');
  // Escape, or Back on Android, isn't an answer
  next.oncancel = (event) => event.preventDefault();
  next.onclose = () => box === next && next.showModal();
  const title = make('h2', settings ? words.settings : words.title);
  title.id = 'cookies-title';
  title.tabIndex = -1; // where a keyboard or screen reader starts
  next.append(title);

  const boxes = new Map<Purpose, HTMLInputElement>();
  if (settings) {
    for (const purpose of shown) {
      const label = make('label');
      const input = make('input');
      input.type = 'checkbox';
      input.checked = choice[purpose] === 'yes';
      boxes.set(purpose, input);
      label.append(input, words.options[purpose]);
      next.append(label);
    }
  } else {
    const list = make('ul');
    const optional = shown.map((purpose) => words.optional.about[purpose]).join(' ');
    for (const { name, about } of [words.necessary, { ...words.optional, about: optional }]) {
      const item = make('li');
      item.append(make('b', name + ':'), ' ' + about);
      list.append(item);
    }
    next.append(make('p', words.intro), list);
  }

  const row = make('div');
  const press = (text: string, act: () => void) => {
    const button = make('button', text);
    button.type = 'button';
    button.onclick = act;
    row.append(button);
  };
  if (settings) {
    press(words.save, () => answer(shown, shown.filter((purpose) => boxes.get(purpose)!.checked)));
  } else {
    // side by side and the same size; only the colour differs
    press(words.refuse, () => answer(shown, []));
    press(words.accept, () => answer(shown, shown));
  }
  const privacy = make('a', words.privacy);
  privacy.href = '/privacy/#cookies';
  const change = make('p', settings ? '' : words.change + ' ', 'cap');
  change.append(privacy);
  next.append(change, row);

  const old = box;
  box = next;
  old?.remove();
  document.body.append(next);
  next.showModal();
};

const openSettings = () => {
  settings = true;
  draw();
};

// Whatever they said, here or in the app, takes effect at once. Someone signed
// in to the app may say no here: our server forgets the click it holds. If it
// can't tell whose no it is, the app asks once they sign in, in this browser.
let telling: (() => void) | null = null;
const follow = () => {
  const choice = readChoice();
  if (choice.adverts !== 'withdrawn') {
    telling?.();
    telling = null;
  } else if (!telling) {
    telling = tellWithdrawal(() => fetch(FORGET, { method: 'POST', credentials: 'include', keepalive: true }));
  }
  if (on.analytics && choice.analytics === 'yes') startAnalytics(POSTHOG_KEY, null);
  else stopAnalytics();
  if (settings) return;
  if (!mustAsk(choice, on)) close();
  else if (!box) draw();
};

document.head.append(style);
const link = make('button', words.settings, 'cookie-settings ph-no-capture');
link.type = 'button';
link.onclick = openSettings;
document.querySelector('footer nav:last-of-type')?.append(link);

// The adverts' pages promise that what someone pastes there stays on the page,
// so PostHog doesn't even see what they press in that box.
if (location.pathname.startsWith('/start/')) document.getElementById('try')?.classList.add('ph-no-capture');

// Now, not whenever they come back to this page: it is forgotten once they sign up.
if (on.adverts) keepClick(click);
subscribeChoice(follow);
follow();
// The privacy policy links here to change an answer.
const fromAddress = () => location.hash === SETTINGS && openSettings();
window.addEventListener('hashchange', fromAddress);
fromAddress();
