// OURS: brand colour tokens, layered over upstream's colours without editing
// upstream styles. Rendered once in the root layout <head>.
//
// 1. Upstream's CSS variables (colors.scss) are redefined with higher specificity.
// 2. Upstream also hard-codes its purple (#612BD3) and pinks (#FC69FF, #D82D7E)
//    in Tailwind arbitrary-value classes such as bg-[#612BD3]. We restyle those
//    generated classes here, so no upstream component has to change.
//
// 3. Story Mode (ours/design-language): our fonts for the whole app, and a few
//    classes our own screens use for headings and status stickers.
// 4. Story Mode's light palette (cloud background, lavender lines) for light
//    mode, which is our default.
// 5. A visible ring on the button, link, tick box or list the keyboard is on.
// 6. The app's cards, menu and spacing (app.look.ts).
// 7. A tick box that is off looks off.
import { brand, shade } from '@gitroom/frontend/ours/brand/brand';
import { appLookCss } from '@gitroom/frontend/ours/brand/app.look';
import { jakartaSans } from '@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font';
import {
  caveat,
  delaGothic,
  instrumentSans,
} from '@gitroom/frontend/ours/brand/brand.fonts';

const PURPLES = ['612BD3', '612bd3', '7B3FF2'];
const DARK_PURPLES = ['5520CB'];
const PINKS = ['FC69FF', 'fc69ff', 'D82D7E', 'd82d7e', 'AA0FA4', 'B69DEC'];
// gradient stops of upstream's primary call-to-action buttons
const GRADIENT_STOPS = ['622aff', '8b5cf6', '7c3aff', '9d6eff'];

// Tailwind escapes "[#612BD3]" as "\[\#612BD3\]" in the class selector.
const cls = (prefix: string, hex: string) => `.${prefix}-\\[\\#${hex}\\]`;
const variant = (v: string, prefix: string, hex: string) =>
  `.${v}\\:${prefix}-\\[\\#${hex}\\]:${v}`;

export const brandCss = (c: string) => {
  const accent = shade(c, 0.55);
  const rules: string[] = [
    `html:root .dark {
  --new-btn-primary: ${c};
  --new-table-text-focused: ${accent};
  --color-forth: ${c};
}`,
    `html:root .light {
  --new-btn-primary: ${c};
  --new-table-text-focused: ${c};
  --new-textItemFocused: ${c};
  --new-boxFocused: ${shade(c, 0.88)};
  --new-back-drop: ${shade(c, -0.6)};
  --color-forth: ${c};
}`,
  ];
  for (const hex of PURPLES) {
    rules.push(`${cls('bg', hex)} { background-color: ${c} !important; }`);
    rules.push(`${cls('border', hex)} { border-color: ${c} !important; }`);
    rules.push(`${cls('text', hex)} { color: ${c} !important; }`);
    rules.push(`${variant('hover', 'bg', hex)} { background-color: ${c} !important; }`);
    rules.push(`${variant('hover', 'border', hex)} { border-color: ${c} !important; }`);
    rules.push(`${variant('focus', 'border', hex)} { border-color: ${c} !important; }`);
  }
  const dark = shade(c, -0.2);
  for (const hex of DARK_PURPLES) {
    rules.push(`${cls('bg', hex)} { background-color: ${dark} !important; }`);
    rules.push(`${variant('hover', 'bg', hex)} { background-color: ${dark} !important; }`);
  }
  for (const hex of GRADIENT_STOPS) {
    for (const p of ['from', 'to']) {
      rules.push(
        `${cls(p, hex)}, ${variant('hover', p, hex)} { --tw-gradient-from: ${c} !important; --tw-gradient-to: ${c} !important; --tw-gradient-stops: ${c}, ${c} !important; }`
      );
    }
  }
  for (const hex of PINKS) {
    rules.push(`${cls('bg', hex)} { background-color: ${accent} !important; }`);
    rules.push(`${cls('border', hex)} { border-color: ${accent} !important; }`);
    rules.push(`${cls('text', hex)} { color: ${accent} !important; }`);
  }
  return rules.join('\n');
};

// Story Mode's light palette (ours/design-language/tokens.css): the cloud
// background and lavender lines of kanosena.com in place of upstream's light
// greys. Cards and panels stay white. Light is our default mode (brand.mode).
const STORY_LIGHT: Record<string, string> = {
  '--color-primary': '#F4F2FF', // cloud: the page behind everything
  '--new-bgColor': '#F4F2FF',
  '--new-settings': '#EEEBFB',
  '--new-btn-simple': '#EEEBFB',
  '--new-sep': '#D9D2F2',
  '--new-border': '#E3DEF7', // line
  '--new-bgLineColor': '#E9E5FA',
  '--new-table-border': '#E3DEF7',
  '--new-blockSeparator': '#F2EFFC',
  '--new-col-color': '#F1EEFD',
  '--new-box-hover': '#F8F6FF',
  '--new-table-header': '#F8F6FF',
  '--new-big-strips': '#F8F6FF',
  '--new-textItemBlur': '#5B5670', // muted
};

export const storyLightCss = () =>
  `html:root .light {\n${Object.entries(STORY_LIGHT)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join('\n')}\n}`;

// Upstream's checkbox (form/checkbox.tsx) is a solid box whether it's on or off,
// so every one looked ticked. Off, it's now hollow with an outline that shows on
// every panel, in light and dark. Ticked, it's as before.
export const checkboxCss = () =>
  `[role="checkbox"][aria-checked="false"]:is(.bg-forth, .border-customColor1) { background: none; border: 2px solid var(--new-textItemBlur); }`;

// global.scss removes every outline with !important, so someone using Tab
// couldn't see where they were. Same ring as keyboard.choice.ts, only where the
// browser would show one (never on a mouse click). :where() keeps it weaker than
// any ring a screen sets itself, and a control with a ring class keeps its own.
export const focusRingCss = () =>
  `body :where(button, a[href], summary, select, input[type="checkbox"], input[type="radio"]):where(:not([class*="focus-visible:"])):focus-visible { outline: 2px solid var(--new-btn-text) !important; outline-offset: 2px !important; }`;

// An iPhone zooms the page in when a field with letters under 16px is tapped,
// and leaves it that way, with the buttons off the screen. Only iPhones and
// iPads know -webkit-touch-callout, so nothing changes anywhere else. The design
// tool's text box has the size of the letters in the design, so it keeps it.
export const phoneFieldsCss = () =>
  `@supports (-webkit-touch-callout: none) { body :is(input, select, textarea:not(.polotno-input), .ProseMirror) { font-size: 16px !important; } }`;

// Fonts and status stickers. Stickers are statuses only, never decoration, and
// never go on a customer's post or graphic.
// Upstream also puts its font class on the app shell, so we override that too.
export const storyCss = (fonts: {
  ui: string;
  display: string;
  hand: string;
  fallback: string;
  fallbackClass: string;
}) =>
  [
    `html:root body, html:root .${fonts.fallbackClass} { font-family: ${fonts.ui}, ${fonts.fallback}, system-ui, sans-serif; }`,
    // headings as on kanosena.com since 27/12/2026; the heavy face is left for the name beside the logo
    `.k-display { font-weight: 700; letter-spacing: -0.035em; }`,
    `.k-name { font-family: ${fonts.display}, 'Arial Black', sans-serif; font-weight: 400; letter-spacing: -0.01em; }`,
    `.k-hand { font-family: ${fonts.hand}, cursive; font-weight: 700; }`,
    `.k-sticker { display: inline-block; font-family: ${fonts.display}, 'Arial Black', sans-serif; font-weight: 400; font-size: 12px; line-height: 1.2; padding: 5px 10px; border-radius: 11px; border: 2.5px solid #121212; color: #121212; background: #fff; white-space: nowrap; }`,
    `.k-sticker-wait { transform: rotate(-3deg); }`,
    `.k-sticker-ok { background: #FFE15A; transform: rotate(3deg); }`,
    `.k-sticker-off { background: transparent; border-color: currentColor; color: inherit; opacity: .75; }`,
    `@media (prefers-reduced-motion: no-preference) { .k-sticker-slap { animation: k-slap 380ms cubic-bezier(.2, 1.4, .4, 1); } }`,
    `@keyframes k-slap { from { transform: scale(1.5) rotate(0deg); opacity: 0; } to { transform: rotate(3deg); opacity: 1; } }`,
  ].join('\n');

export const BrandStyle = () => (
  <style
    id="brand-tokens"
    dangerouslySetInnerHTML={{
      __html: [
        brandCss(brand.colour),
        storyLightCss(),
        checkboxCss(),
        appLookCss(),
        focusRingCss(),
        phoneFieldsCss(),
        storyCss({
          ui: instrumentSans.style.fontFamily,
          display: delaGothic.style.fontFamily,
          hand: caveat.style.fontFamily,
          fallback: jakartaSans.style.fontFamily,
          fallbackClass: jakartaSans.className,
        }),
      ].join('\n'),
    }}
  />
);
