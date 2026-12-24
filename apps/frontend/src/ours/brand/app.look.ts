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

// Month and week: a slim row of day names, and days gone by in a flat tint
// instead of stripes.
const calendar = `
${WIDE} {
  .grid-rows-\\[62px_auto\\] { grid-template-rows: 40px auto; }
  .grid-rows-\\[62px_auto\\] > .bg-newTableHeader { height: 40px; color: ${MUTED}; font-size: 13px; font-weight: 600; }
}
.repeated-strip { background: var(--new-big-strips); border-radius: 8px; }
html:root .light .bg-newTableTextFocused.text-black { color: #fff; }`;

// A post: one quiet card. Its actions wait along the bottom until the pointer or
// the keyboard is on it, a tag keeps its coloured header, and what happened to
// the post is a small mark on the channel's picture instead of a thick outline.
const ACTIONS = '.k-card > .bg-btnPrimary:not([style]):not([role="status"])';
const BODY = '.k-card > .bg-newColColor';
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
.k-card > .bg-green-500, .k-card > .bg-red-500 { top: 3px; inset-inline-start: 3px; width: 14px; height: 14px; font-size: 9px; box-shadow: 0 0 0 1.5px ${PANEL}; }
.k-card:has(> .bg-btnPrimary[style]) > :is(.bg-green-500, .bg-red-500) { top: 27px; }
.k-card > .bg-btnPrimary[style] { border-radius: 9px 9px 0 0; }
${ACTIONS} { position: absolute; inset: auto 0 0; z-index: 17; border-radius: 0 0 9px 9px; opacity: 0; pointer-events: none; transition: opacity .15s; }
${ACTIONS}:is(.k-card:hover > *, .k-card:has(:focus-visible) > *) { opacity: 1; }
.k-card .text-shadow-tags { text-shadow: 0 1px 2px rgba(0, 0, 0, .55); }
${ACTIONS} > * { pointer-events: auto; }
${ACTIONS} > .text-red-500 { color: #FFD0D6; }
.k-card-day > .bg-newColColor { align-items: center; }
.k-card-day .min-h-\\[40px\\] { justify-content: center; }
.k-card-day .line-clamp-1 { position: static; }
.k-card-day > .bg-btnPrimary:not([style]):not([role="status"]) { inset: 0 60px 0 auto; margin-block: auto; width: auto; height: 28px; max-height: none; padding-inline: 10px; border-radius: 8px; }
${stacked('.k-card-week')}
${WIDE} {
${stacked('.k-card-month')}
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

// Media: the file's name on a plain dark edge rather than a grey bar.
const media = `
.truncate.absolute.bg-black\\/60 { inset-inline: 0; bottom: 0; padding: 5px 10px; border-radius: 0 0 6px 6px; font-size: 12px; text-align: start; }`;

export const appLookCss = () =>
  [menu, controls, calendar, card, settings, media].join('\n');
