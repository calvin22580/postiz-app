// OURS (2026-12-21): make upstream's clickable divs and icons (channel circles,
// custom checkboxes, media buttons, calendar cards, settings tabs) reachable and
// operable from the keyboard.
// Spread the result on the element that already has the onClick: Space and
// Enter reuse that click, so mouse and touch behaviour stay exactly as they are.
// Spread it after the element's other props: it sets role, tabIndex, onKeyDown
// and onFocus, so only use it where nothing else needs those, and pass an
// existing onBlur (react-hook-form's, say) in the options to keep it.
// A disabled choice also drops the element's onClick: pointer-events-none
// stops the mouse, but a screen reader's click still arrives as a click.
import type { FocusEvent, KeyboardEvent } from 'react';

// a div, or an icon drawn as an SVG
type Target = HTMLElement | SVGElement;

type Options = {
  // the accessible name, when the element's own text doesn't give one
  label?: string;
  // a locked choice is skipped by Tab and ignores keys and clicks
  disabled?: boolean;
  // the element's own blur handler, called after the ring is removed
  onBlur?: (event: FocusEvent<Target>) => void;
  // draw the ring inside the element, where a parent with overflow hidden
  // would cut off a ring drawn outside it
  inset?: boolean;
  // for an action in a menu that its click closes (removing the focused
  // action): the menu's button, given focus back before the click, so focus
  // isn't lost with the action and a dialog the action opens returns it there
  returnTo?: () => Element | null | undefined;
  // the ring's colour, for an element on a coloured strip where the theme's
  // text colour wouldn't show (a calendar card's header)
  ringColor?: string;
};

// global.scss removes every outline with !important, so the ring is set inline
// with the same priority, in the theme's text colour like our captions page.
const ring = (el: Target, inset: boolean, color = 'var(--new-btn-text)') => {
  let visible = true;
  try {
    visible = el.matches(':focus-visible');
  } catch {
    // a browser without :focus-visible shows the ring on every focus
  }
  if (!visible) return;
  el.style.setProperty('outline', `2px solid ${color}`, 'important');
  el.style.setProperty('outline-offset', inset ? '-2px' : '2px', 'important');
};

const showRing = (inset: boolean, color?: string) => ({ currentTarget }: FocusEvent<Target>) =>
  ring(currentTarget, inset, color);

const hideRing = ({ currentTarget }: FocusEvent<Target>) => {
  currentTarget.style.removeProperty('outline');
  currentTarget.style.removeProperty('outline-offset');
};

const press =
  ({ inset, returnTo, ringColor }: Options) =>
  (event: KeyboardEvent<Target>) => {
    // keys pressed in a nested control belong to that control
    if (event.target !== event.currentTarget) return;
    if (event.key !== ' ' && event.key !== 'Enter') return;
    // also for a held key, so a held Space never scrolls the page or sheet
    event.preventDefault();
    const target = event.currentTarget;
    // focused by a click, then used from the keyboard: the browser now shows
    // where focus is, and so does the ring
    ring(target, !!inset, ringColor);
    if (event.repeat) return;
    const back = returnTo?.();
    if (back instanceof HTMLElement || back instanceof SVGElement) back.focus();
    // an SVG has no click(), so it gets the same click event a mouse would send
    if ('click' in target) target.click();
    else target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };

const control = (role: 'checkbox' | 'button', options: Options) => ({
  role,
  tabIndex: options.disabled ? -1 : 0,
  ...(options.label ? { 'aria-label': options.label } : {}),
  ...(options.disabled ? { 'aria-disabled': true, onClick: undefined } : {}),
  onKeyDown: options.disabled ? undefined : press(options),
  onFocus: showRing(!!options.inset, options.ringColor),
  onBlur: (event: FocusEvent<Target>) => {
    hideRing(event);
    options.onBlur?.(event);
  },
});

// a choice that is ticked or not, alongside others that can be ticked too: a
// channel, a checkbox, a media tile
export const keyboardChoice = (checked: boolean, options: Options = {}) => ({
  ...control('checkbox', options),
  'aria-checked': checked,
});

// an action drawn as a div or an icon
export const keyboardButton = (options: Options = {}) => control('button', options);

// one of a set where only one is on at a time (a view, a tab, a filter), or a
// switch: a button announced as pressed or not, rather than a checkbox
export const keyboardPressed = (pressed: boolean, options: Options = {}) => ({
  ...control('button', options),
  'aria-pressed': pressed,
});

// For the wrapper of a menu that opens below its button (the button is the
// wrapper's first child): Escape pressed in the open menu or on its button
// closes the menu before anything around it (the phone Channels sheet) sees
// the key, and gives focus back to the button.
export const keyboardDismiss =
  (open: boolean, close: () => void) => (event: KeyboardEvent<HTMLElement>) => {
    if (!open || event.key !== 'Escape' || event.defaultPrevented) return;
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation?.();
    const button = event.currentTarget.firstElementChild as HTMLElement | SVGElement | null;
    close();
    button?.focus?.();
  };
