// OURS: how the signed-in app is dressed, layered over upstream's screens like
// brand.style.tsx, which renders it. Shape and spacing only: every colour is a
// token, so light and dark both follow.
//
// Upstream's Tailwind classes are the hooks, so its components stay as they are.
// The one class we add is on the calendar's post card (k-card, calendar.tsx).
// A selector that stops matching after an upstream release leaves upstream's own
// look in place, never a broken one.

// Upstream's own breakpoints (tailwind.config.cjs: mobile, tablet).
const WIDE = '@media (min-width: 1026px)';
const PHONE = '@media (max-width: 1025px)';
const TABLET = '@media (max-width: 1300px)';
// A mouse and no touch screen: only here can something appear under the pointer
// without a tap landing on it.
const MOUSE = '@media (hover: hover) and (not (any-pointer: coarse))';
// A phone or a tablet, where nothing ever hovers.
const TOUCH = '@media (hover: none), (pointer: coarse)';

const LINE = 'var(--new-table-border)';
const PANEL = 'var(--new-bgColorInner)';
const MUTED = 'var(--new-textItemBlur)';

// The left menu: names large enough to read, and closer together, so Settings
// stays inside the panel instead of hanging over its edge.
const menu = `
div:has(> #left-menu) { width: 92px; }
#left-menu { width: 76px; }
${WIDE} {
  #left-menu { height: calc(100% - 38px); }
  #left-menu .blurMe { gap: 4px; }
}
#left-menu .blurMe > * { border-radius: 10px; font-weight: 500; }
#left-menu .blurMe .truncate { font-size: 11px; }`;

// The calendar's Add Channel and Create Post: centred names, the same corner.
const controls = `
button.pt-\\[12px\\].pb-\\[14px\\] { border-radius: 10px; font-weight: 600; padding-block: 0; }
button.pt-\\[12px\\].pb-\\[14px\\] > .text-start { flex: none; }`;

// Month: a slim row of day names. Everywhere: hours and days gone by in a flat
// tint instead of stripes.
const calendar = `
${WIDE} {
  .grid-rows-\\[62px_auto\\] { grid-template-rows: 40px auto; }
  .grid-rows-\\[62px_auto\\] > .bg-newTableHeader { height: 40px; color: ${MUTED}; font-size: 13px; font-weight: 600; }
}
.repeated-strip { background: var(--new-big-strips); border-radius: 8px; }
html:root .light .bg-newTableTextFocused.text-black { color: #fff; }`;

// A post: one quiet card. A tag keeps its coloured header, and what happened to
// the post is a small mark on the channel's picture instead of a thick outline.
// Without a tag, the actions wait along the bottom until the mouse or the
// keyboard is on the card. On a computer with a touch screen they keep upstream's
// place in the header, in a pale tint, so a tap on the post's text always opens
// the post. On a phone or tablet they always show, along the bottom, large enough
// to press; Month keeps them out, its cards have no room. The header is also there
// while the card says "Saving…" or "Deleting…".
const ACTIONS = '.k-card > .bg-btnPrimary:not([style]):not([role="status"])';
const BODY = '.k-card > .bg-newColColor';
const ROOMY = '.k-card:not(.k-card-month)';
const BAR = `${ROOMY} > .bg-btnPrimary:not([role="status"])`;
// The time beside the picture, then up to two lines of the post.
const stacked = (at: string) => `${at} > .bg-newColColor { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 5px 7px; align-content: start; align-items: center; }
${at} .min-h-\\[40px\\] { grid-area: 2 / 1 / auto / -1; min-height: 36px; font-size: 13px; line-height: 18px; }
${at} .min-h-\\[40px\\] .line-clamp-1 { position: static; -webkit-line-clamp: 2; }
${at} > .bg-newColColor > .whitespace-nowrap:last-child { grid-area: 1 / 2; color: inherit; font-weight: 600; }`;
const card = `
.k-card { border: 1px solid ${LINE}; border-radius: 10px; background: ${PANEL}; transition: border-color .15s, box-shadow .15s; }
.k-card:hover { border-color: var(--new-btn-primary); }
.k-card.ring-green-500 { box-shadow: none; }
.k-card.ring-red-500 { border-color: #ef4444; box-shadow: 0 0 0 1px #ef4444; }
${BODY} { background: none; }
.k-card > :is(.bg-green-500, .bg-red-500) { top: 27px; inset-inline-start: 3px; width: 14px; height: 14px; font-size: 9px; box-shadow: 0 0 0 1.5px ${PANEL}; }
.k-card > .bg-btnPrimary { border-radius: 9px 9px 0 0; }
.k-card .text-shadow-tags { text-shadow: 0 0 2px #000, 0 0 2px #000, 0 0 3px rgba(0, 0, 0, .7); }
${ACTIONS} > .text-red-500 { color: #FFD0D6; }
${ACTIONS}:not(.k-card:hover > *, .k-card:has(:focus-visible) > *) { background: var(--new-col-color); }
.k-card-day > .bg-newColColor { align-items: center; }
.k-card-day .min-h-\\[40px\\] { justify-content: center; }
.k-card-day .line-clamp-1 { position: static; }
${MOUSE} {
  .k-card:not(:has(> .bg-btnPrimary:is([style], [role="status"]))) > :is(.bg-green-500, .bg-red-500) { top: 3px; }
  ${ACTIONS} { position: absolute; inset: auto 0 0; z-index: 17; border-radius: 0 0 9px 9px; opacity: 0; pointer-events: none; transition: opacity .15s; }
  ${ACTIONS}:is(.k-card:hover > *, .k-card:has(:focus-visible) > *) { opacity: 1; }
  ${ACTIONS} > * { pointer-events: auto; }
  .k-card-day > .bg-btnPrimary:not([style]):not([role="status"]) { inset-block: 0; inset-inline: auto 76px; margin-block: auto; width: auto; height: 28px; max-height: none; padding-inline: 10px; border-radius: 8px; }
  .k-card > [role="status"] ~ .bg-btnPrimary:not([style]) { position: static; width: 100%; height: 24px; margin: 0; }
}
${TOUCH} {
  ${BAR} { order: 1; flex-wrap: wrap; gap: 0; height: auto; min-height: 36px; max-height: none; border-radius: 0 0 9px 9px; }
  ${BAR} > .sr-only { position: static; display: flex; flex: 1 1 26px; align-items: center; justify-content: center; max-width: 64px; height: 36px; margin: 0; overflow: visible; clip: auto; }
  ${BAR} > .sr-only > svg { width: 18px; height: 18px; }
  ${BAR} > :first-child:not(.sr-only) { display: block; flex: 0 0 100%; padding-top: 6px; overflow: hidden; text-align: center; text-overflow: ellipsis; white-space: nowrap; }
  ${BAR} > :first-child:empty { display: none; }
  ${BAR}:not([style]):not(.k-card:has(:focus-visible) > *) { background: var(--new-col-color); color: var(--new-btn-text); }
  ${BAR}:not([style]):not(.k-card:has(:focus-visible) > *) > .text-red-500 { color: #DC2626; }
  ${BAR}[style] > .text-red-500 { color: #fff; }
  ${ROOMY} > :is(.bg-green-500, .bg-red-500) { top: 3px; }
  ${ROOMY} > [role="status"] { position: static; order: 1; height: 36px; border-radius: 0 0 9px 9px; }
  ${ROOMY} > [role="status"] ~ .bg-btnPrimary { display: none; }
}
${stacked('.k-card-week')}
${WIDE} {
${stacked('.k-card-month')}
}
${TABLET} {
  .k-card-week [data-testid="sandbox-calendar-marker"] > * { padding-inline: 5px; }
  .k-card-week [data-testid="sandbox-calendar-marker"] span { letter-spacing: 0; }
  .k-card:not(.k-card-day) > .bg-newColColor { column-gap: 4px; }
  .k-card:not(.k-card-day) > .bg-newColColor > .whitespace-nowrap:last-child { font-size: 11px; letter-spacing: -.02em; }
}
${PHONE} {
  .k-card-month { border-color: transparent; background: none; }
  .k-card-month > .bg-newColColor { background: var(--new-col-color); }
  .k-card-month.ring-green-500 { box-shadow: 0 0 0 1.5px #22c55e; }
  .k-card-month > .bg-newColColor > .whitespace-nowrap:last-child { display: none; }
}`;

// Settings: its boxes become the same outlined cards.
const settings = `
.bg-sixth.border-fifth.rounded-\\[4px\\] { border-radius: 14px; background: ${PANEL}; border-color: ${LINE}; }
.bg-sixth.border-fifth.rounded-\\[4px\\] > .mt-\\[4px\\], form h3.text-\\[20px\\] { font-weight: 600; }`;

// Media: the file's name on a plain dark edge rather than a grey bar, and no
// edge for a file without one.
const media = `
.truncate.absolute.bg-black\\/60 { inset-inline: 0; bottom: 0; padding: 5px 10px; border-radius: 0 0 6px 6px; font-size: 12px; text-align: start; }
.truncate.absolute.bg-black\\/60:empty { display: none; }`;

// The post editor (27/12/2026): the app's own font while writing, as on phones.
// The general preview draws a "verified" tick beside every name, whether the
// account has one or not, so it is left out.
const editor = `
html:root .ProseMirror { font-family: inherit; }
[data-testid="icon-verified"] { display: none; }`;

// Sign In, Forgot Password and the like: headings as on our own sign-up screens.
const signIn = `
h1.-tracking-\\[0\\.8px\\] { font-weight: 700; letter-spacing: -0.035em; }`;

// Upstream's second button (Add comment, Post now): white on a pale tint could
// not be read and looked switched off.
const second = `
html:root .bg-\\[\\#D82D7E\\] { background-color: ${PANEL} !important; box-shadow: inset 0 0 0 1px ${LINE}; }
html:root .bg-\\[\\#D82D7E\\], html:root .bg-\\[\\#D82D7E\\] .\\!text-white { color: var(--new-btn-text) !important; }
.bg-\\[\\#D82D7E\\] [stroke="white"] { stroke: currentColor; }
.bg-\\[\\#D82D7E\\] [fill="white"] { fill: currentColor; }`;

// Choosing a Page after connecting (integrations/social/layout.tsx): upstream
// draws it dark whatever the app's mode, over two coloured glows.
const connect = `
.k-connect { background: var(--new-bgColor); }
.k-connect > .text-white { color: var(--new-btn-text); }
.k-connect .bg-\\[\\#1A1919\\] { background: ${PANEL}; border: 1px solid ${LINE}; }
.k-connect .bg-seventh, .k-connect .hover\\:bg-seventh:hover { background: ${LINE}; }
.k-connect .bg-seventh { box-shadow: 0 0 0 2px var(--new-btn-primary); }
.k-connect button { border-radius: 10px; }
.k-connect .text-gray-400 { color: ${MUTED}; }
.k-connect .blur-\\[120px\\] { display: none; }`;

// No channels yet: upstream's picture shows a platform we don't offer.
const empty = `
img[src^="/no-channels"] { display: none; }`;

export const appLookCss = () =>
  [menu, controls, calendar, card, settings, media, editor, signIn, second, connect, empty].join('\n');
