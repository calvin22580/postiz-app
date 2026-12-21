'use client';
// OURS (2026-12-21): keyboard focus for upstream's modals (QA R01-015).
// Rendered once by upstream's ModalManagerInner (components/layout/new-modal.tsx),
// directly before its list of open modals, so the next `count` element
// siblings of our hidden marker are the modal roots, topmost last.
//
// When a modal opens, focus moves to its root (a tabIndex -1 dialog) unless
// something inside it already took focus. Tab and Shift+Tab wrap inside the
// topmost modal, and focus that lands on the page behind it (or on a modal
// underneath) is sent back. When a modal closes, focus returns to the element
// that had it when the modal opened. Escape is left to upstream: its modal
// asks "Are you sure?" first wherever closing could lose work.
//
// Anything outside the modal manager's wrapper, such as pickers and menus
// that third-party libraries render at the end of <body>, is left alone.
import { useLayoutEffect, useRef } from 'react';

const focusable = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]',
].join(',');

// Older browsers without checkVisibility count every match as visible; the
// focusin guard below still keeps focus out of the page behind.
const visible = (el: Element) => {
  const check = (el as any).checkVisibility;
  return typeof check === 'function'
    ? check.call(el, { checkVisibilityCSS: true, visibilityProperty: true })
    : true;
};

// The elements Tab can reach inside a modal, in document order.
export const tabbable = (root: Element): HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>(focusable)).filter(
    (el) => el.tabIndex >= 0 && !el.closest('[hidden], [inert]') && visible(el)
  );

// Where Tab or Shift+Tab should go instead of the browser's default, or null
// to let the browser move focus itself (it is between the first and last).
export const wrapTarget = (
  items: HTMLElement[],
  root: HTMLElement,
  active: Element | null,
  backwards: boolean
): HTMLElement | null => {
  if (!items.length) return root;
  const first = items[0];
  const last = items[items.length - 1];
  if (!active || active === root || !root.contains(active)) {
    return backwards ? last : first;
  }
  if (backwards && active === first) return last;
  if (!backwards && active === last) return first;
  return null;
};

// The open modal roots: the `count` element siblings after the marker.
export const modalRoots = (marker: Element, count: number): HTMLElement[] => {
  const roots: HTMLElement[] = [];
  let next = marker.nextElementSibling;
  while (next && roots.length < count) {
    roots.push(next as HTMLElement);
    next = next.nextElementSibling;
  }
  return roots;
};

// True when focus on `target` belongs to the page behind the topmost modal:
// inside the modal manager's wrapper but outside the topmost modal.
export const behindModal = (
  wrapper: Element | null,
  top: Element,
  target: Node | null
) => !!wrapper && !!target && wrapper.contains(target) && !top.contains(target);

const focusOn = (el: HTMLElement | null | undefined) => {
  if (!el?.isConnected) return false;
  el.focus({ preventScroll: true });
  return el.ownerDocument.activeElement === el;
};

type Open = { root: HTMLElement; opener: HTMLElement | null };

export const OursModalFocus = ({ count }: { count: number }) => {
  const marker = useRef<HTMLSpanElement>(null);
  const open = useRef<Open[]>([]);
  const lastInside = useRef(new WeakMap<HTMLElement, HTMLElement>());

  const top = () => open.current[open.current.length - 1]?.root;
  const wrapper = () => marker.current?.parentElement ?? null;

  const focusTop = () => {
    const root = top();
    if (!root) return;
    focusOn(lastInside.current.get(root)) || focusOn(root);
  };

  // Track the open modals after every render of the list.
  useLayoutEffect(() => {
    if (!marker.current) return;
    const doc = marker.current.ownerDocument;
    const roots = modalRoots(marker.current, count);
    const gone = open.current.filter((m) => !roots.includes(m.root));
    const kept = open.current.filter((m) => roots.includes(m.root));
    const added = roots.filter((r) => !kept.some((m) => m.root === r));
    const active = doc.activeElement as HTMLElement | null;

    for (const root of added) {
      if (!root.hasAttribute('tabindex')) root.tabIndex = -1;
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.style.outline = 'none';
      kept.push({ root, opener: active === doc.body ? null : active });
    }
    // keep the list in on-screen order (the order upstream renders them)
    open.current = roots
      .map((r) => kept.find((m) => m.root === r))
      .filter((m): m is Open => !!m);

    const root = top();
    if (!root) return;
    const current = doc.activeElement;
    if (added.length) {
      if (!root.contains(current)) focusOn(root);
    } else if (gone.length) {
      // the earliest closed modal's opener, when it is in the new topmost one
      const back = gone[0].opener;
      if (!(back && root.contains(back) && focusOn(back)) && !root.contains(current)) {
        focusTop();
      }
    }
  });

  // On unmount (the last modal closed) give focus back to the first opener.
  useLayoutEffect(() => {
    return () => {
      const first = open.current[0];
      const doc = first?.root.ownerDocument;
      const current = doc?.activeElement;
      const lost =
        !current ||
        current === doc.body ||
        !current.isConnected ||
        open.current.some((m) => m.root.contains(current));
      // clear first, so the focusin guard does not pull focus back
      open.current = [];
      if (first && lost) focusOn(first.opener);
    };
  }, []);

  useLayoutEffect(() => {
    if (!count || !marker.current) return;
    const doc = marker.current.ownerDocument;

    const onFocusIn = (event: FocusEvent) => {
      const root = top();
      const target = event.target as HTMLElement;
      if (!root) return;
      if (root.contains(target)) {
        lastInside.current.set(root, target);
      } else if (behindModal(wrapper(), root, target)) {
        focusTop();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const root = top();
      if (event.key !== 'Tab' || event.defaultPrevented || !root) return;
      const active = doc.activeElement;
      // a picker or menu outside the modal manager handles its own Tab
      if (active && active !== doc.body && !root.contains(active) && !behindModal(wrapper(), root, active)) {
        return;
      }
      const target = wrapTarget(tabbable(root), root, active, event.shiftKey);
      if (target) {
        event.preventDefault();
        focusOn(target);
      }
    };

    doc.addEventListener('focusin', onFocusIn);
    doc.addEventListener('keydown', onKeyDown);
    return () => {
      doc.removeEventListener('focusin', onFocusIn);
      doc.removeEventListener('keydown', onKeyDown);
    };
  }, [count]);

  return <span hidden ref={marker} />;
};
