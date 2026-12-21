// OURS (2026-12-21): make upstream's clickable divs (channel circles, custom
// checkboxes, media buttons) reachable and operable from the keyboard.
// Spread the result on the element that already has the onClick: Space and
// Enter reuse that click, so mouse and touch behaviour stay exactly as they are.
// Spread it after the element's other props: it sets role, tabIndex, onKeyDown
// and onFocus, so only use it where nothing else needs those, and pass an
// existing onBlur (react-hook-form's, say) in the options to keep it.
// A disabled choice also drops the element's onClick: pointer-events-none
// stops the mouse, but a screen reader's click still arrives as a click.
import type { FocusEvent, KeyboardEvent } from 'react';

type Options = {
  // the accessible name, when the element's own text doesn't give one
  label?: string;
  // a locked choice is skipped by Tab and ignores keys and clicks
  disabled?: boolean;
  // the element's own blur handler, called after the ring is removed
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
};

const press = (event: KeyboardEvent<HTMLElement>) => {
  // keys pressed in a nested control belong to that control
  if (event.target !== event.currentTarget || event.repeat) return;
  if (event.key !== ' ' && event.key !== 'Enter') return;
  event.preventDefault();
  event.currentTarget.click();
};

// global.scss removes every outline with !important, so the ring is set inline
// with the same priority, in the theme's text colour like our captions page.
const showRing = ({ currentTarget }: FocusEvent<HTMLElement>) => {
  let visible = true;
  try {
    visible = currentTarget.matches(':focus-visible');
  } catch {
    // a browser without :focus-visible shows the ring on every focus
  }
  if (!visible) return;
  currentTarget.style.setProperty('outline', '2px solid var(--new-btn-text)', 'important');
  currentTarget.style.setProperty('outline-offset', '2px', 'important');
};

const hideRing = ({ currentTarget }: FocusEvent<HTMLElement>) => {
  currentTarget.style.removeProperty('outline');
  currentTarget.style.removeProperty('outline-offset');
};

const control = (role: 'checkbox' | 'button', { label, disabled, onBlur }: Options) => ({
  role,
  tabIndex: disabled ? -1 : 0,
  ...(label ? { 'aria-label': label } : {}),
  ...(disabled ? { 'aria-disabled': true, onClick: undefined } : {}),
  onKeyDown: disabled ? undefined : press,
  onFocus: showRing,
  onBlur: (event: FocusEvent<HTMLElement>) => {
    hideRing(event);
    onBlur?.(event);
  },
});

// a choice that is ticked or not: a channel, a checkbox, a media tile
export const keyboardChoice = (checked: boolean, options: Options = {}) => ({
  ...control('checkbox', options),
  'aria-checked': checked,
});

// an action drawn as a div
export const keyboardButton = (options: Options = {}) => control('button', options);
