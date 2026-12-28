// OURS (2026-12-28): the cookie question on kanosena.com, and PostHog after a
// yes (ours/docs/visitors.md). The only script on the site that can store or
// send anything. build-pages.mjs bundles it into public/visitors/ and adds it
// to the pages only while something in it is switched on. The question, its
// answer and what PostHog may see are the app's own, imported from there.
import {
  CLICK_PARAM, clickInAddress, keepClick, readChoice, saveChoice, subscribeChoice, toAsk, toChange,
  type Purpose,
} from '@gitroom/helpers/ours/cookie.choice';
import { choiceWords as words } from '@gitroom/frontend/ours/analytics/choice.words';
import { startAnalytics, stopAnalytics } from '@gitroom/frontend/ours/analytics/posthog';

// Filled in by build-pages.mjs: PostHog's project key ('' for off), whether
// adverts are measured, and where each /go address leads.
declare const POSTHOG_KEY: string;
declare const ADVERTS: boolean;
declare const GO: Record<string, string>;

const SETTINGS = '#cookie-settings';
const FORGET = 'https://app.kanosena.com/api/ours/ad-results/forget';
const click = clickInAddress(location.search);
const on = { analytics: !!POSTHOG_KEY, adverts: ADVERTS };

const style = document.createElement('style');
style.textContent = `
.cookies{position:fixed;left:20px;bottom:20px;z-index:6;display:grid;gap:12px;width:400px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 40px);overflow-y:auto;padding:20px;border-radius:18px;background:#fff;color:var(--k-ink);font-size:15px;line-height:1.5;box-shadow:0 0 0 1px rgba(18,18,18,.1),0 12px 30px -10px rgba(0,0,0,.6)}
.cookies h2{font-size:18px;line-height:1.35;letter-spacing:-.01em}
.cookies .cap{font-size:14px}
.cookies label{display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer}
.cookies input{width:20px;height:20px;flex:none;accent-color:var(--k-violet)}
.cookies div{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.cookies button{min-height:44px;padding:0 18px;border-radius:10px;box-shadow:inset 0 0 0 1px var(--edge);font-weight:600}
.cookies button:hover{box-shadow:inset 0 0 0 1px var(--k-ink)}
.cookies a{color:var(--k-ink)}
footer .cookie-settings{text-align:left}
footer .cookie-settings:hover{text-decoration:underline;text-underline-offset:4px}
@media (max-width:640px){.cookies{left:12px;right:12px;bottom:12px;width:auto;padding:16px}}
@media (forced-colors:active){.cookies,.cookies button{border:1px solid}}
@media print{.cookies{display:none}}`;

const make = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, text = '', className = '') => {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
};

let box: HTMLElement | null = null;
let settings = false;

const close = () => {
  box?.remove();
  box = null;
  settings = false;
};

const answer = (shown: Purpose[], yes: Purpose[]) => {
  if (!yes.includes('analytics')) stopAnalytics();
  // Someone signed in to the app takes back their yes here: our server forgets
  // at once. Nothing can be read from the answer, so the app tells it again.
  if (settings && shown.includes('adverts') && !yes.includes('adverts')) {
    fetch(FORGET, { method: 'POST', mode: 'no-cors', credentials: 'include', keepalive: true }).catch(() => {});
  }
  close();
  saveChoice(Object.fromEntries(shown.map((purpose) => [purpose, yes.includes(purpose) ? 'yes' : 'no'])));
  keepClick(click);
};

const draw = (shown: Purpose[], ticked: Purpose[] | null) => {
  const next = make('section', '', 'cookies ph-no-capture');
  next.setAttribute('aria-labelledby', 'cookies-title');
  const title = make('h2', settings ? words.settings : words.title);
  title.id = 'cookies-title';
  title.tabIndex = -1;
  next.append(title, ...shown.map((purpose) => make('p', words.intro[purpose])));

  const boxes = new Map<Purpose, HTMLInputElement>();
  if (ticked) {
    for (const purpose of shown) {
      const label = make('label');
      const input = make('input');
      input.type = 'checkbox';
      input.checked = ticked.includes(purpose);
      boxes.set(purpose, input);
      label.append(input, words.options[purpose]);
      next.append(label);
    }
  }

  const row = make('div');
  const press = (text: string, act: () => void) => {
    const button = make('button', text);
    button.type = 'button';
    button.onclick = act;
    row.append(button);
  };
  if (ticked) {
    press(words.save, () => answer(shown, shown.filter((purpose) => boxes.get(purpose)!.checked)));
  } else {
    press(words.allow, () => answer(shown, shown));
    press(words.refuse, () => answer(shown, []));
    if (shown.length > 1) press(words.choose, () => { draw(shown, []); box!.querySelector('input')!.focus(); });
  }
  const privacy = make('a', words.privacy);
  privacy.href = '/privacy/#cookies';
  const change = make('p', words.change + ' ', 'cap');
  change.append(privacy);
  next.append(change, row);

  if (box) box.replaceWith(next);
  else document.body.append(next);
  box = next;
};

const openSettings = () => {
  const choice = readChoice();
  const shown = toChange(on);
  settings = true;
  draw(shown, shown.filter((purpose) => choice[purpose] === 'yes'));
  box!.querySelector('h2')!.focus();
};

// Whatever they said, here or in the app, takes effect at once.
const follow = () => {
  const choice = readChoice();
  if (on.analytics && choice.analytics === 'yes') startAnalytics(POSTHOG_KEY, null);
  else stopAnalytics();
  if (settings) return;
  const asked = toAsk(choice, on, click);
  if (!asked.length) close();
  else if (!box) draw(asked, null);
};

document.head.append(style);
const link = make('button', words.settings, 'cookie-settings ph-no-capture');
link.type = 'button';
link.onclick = openSettings;
document.querySelector('footer nav:last-of-type')?.append(link);

// They went to sign up without answering. The app asks them there, so the
// reference goes along in the address, and is still stored nowhere.
document.addEventListener('click', (event) => {
  const target = (event.target as Element | null)?.closest?.('a');
  if (!target || !on.adverts || !click || readChoice().adverts) return;
  const url = new URL(GO[new URL(target.href).pathname] ?? target.href);
  if (url.pathname !== '/auth/trial') return;
  url.searchParams.set(CLICK_PARAM, click);
  target.href = url.href;
}, true);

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
