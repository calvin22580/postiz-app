'use client';
// OURS (2026-12-21): keyboard focus for upstream's modals (QA R01-015).
// Rendered once by upstream's ModalManagerInner (components/layout/new-modal.tsx),
// directly before its list of open modals, so the next `count` element
// siblings of our hidden marker are the modal roots, topmost last.
//
// When a modal opens, focus moves to its root (a tabIndex -1 dialog) unless
// something inside it already took focus. Tab and Shift+Tab wrap inside the
// topmost modal. When a modal closes, focus returns to the element that had
// it when the modal opened. Escape is left to upstream: its modal asks
// "Are you sure?" first wherever closing could lose work.
//
// Focus is only ever pulled back from places we know are behind the topmost
// modal: a modal underneath it, or the page upstream blurs while a modal is
// open (its `.blurMe` areas, which upstream also makes unclickable). Anything
// else (pickers and menus rendered at the end of <body>, upstream's own
// overlays such as the LinkedIn company picker or media settings, toasts) is
// left alone, and so is any focus that a mouse or touch press caused, so
// mouse behaviour is the same as upstream's.
import { useLayoutEffect, useRef } from 'react';

const focusable = [
  'a[href]',
  'area[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]',
].join(',');

// :disabled also matches controls inside a <fieldset disabled>.
const disabled = (el: HTMLElement) => el.matches(':disabled');

// Browsers with checkVisibility answer directly. Older ones (Safari before
// 17.4) get the same answer from computed styles: no ancestor with display
// none, and the element itself not visibility hidden or collapse.
const visibility = () => {
  const shown = new Map<Element, boolean>();
  const displayed = (el: Element | null): boolean => {
    if (!el) return true;
    if (shown.has(el)) return shown.get(el)!;
    const view = el.ownerDocument.defaultView;
    const result =
      (!view || view.getComputedStyle(el).display !== 'none') &&
      displayed(el.parentElement);
    shown.set(el, result);
    return result;
  };
  return (el: Element) => {
    const check = (el as any).checkVisibility;
    if (typeof check === 'function') {
      return check.call(el, { checkVisibilityCSS: true, visibilityProperty: true });
    }
    const view = el.ownerDocument.defaultView;
    const style = view?.getComputedStyle(el);
    return (
      displayed(el) &&
      style?.visibility !== 'hidden' &&
      style?.visibility !== 'collapse'
    );
  };
};

// Like the browser, Tab reaches one radio per named group: the checked one,
// or the first when none is checked.
const isRadio = (el: HTMLElement): el is HTMLInputElement =>
  el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'radio' && !!(el as HTMLInputElement).name;

const oneRadioPerGroup = (items: HTMLElement[]) => {
  const groups = new Map<string, HTMLInputElement[]>();
  for (const el of items) {
    if (isRadio(el)) {
      groups.set(el.name, [...(groups.get(el.name) ?? []), el]);
    }
  }
  return items.filter((el) => {
    if (!isRadio(el)) return true;
    const group = (groups.get(el.name) ?? []).filter((r) => r.form === el.form);
    const checked = group.find((r) => r.checked);
    return checked ? checked === el : group[0] === el;
  });
};

// The elements Tab can reach inside a modal, in document order.
export const tabbable = (root: Element): HTMLElement[] => {
  const visible = visibility();
  return oneRadioPerGroup(
    Array.from(root.querySelectorAll<HTMLElement>(focusable)).filter(
      (el) =>
        el.tabIndex >= 0 &&
        !disabled(el) &&
        !el.closest('[hidden], [inert]') &&
        visible(el)
    )
  );
};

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

// True only when `target` is known to be behind the topmost modal: inside a
// modal underneath it, or inside the page upstream blurs (`.blurMe`) within
// the modal manager's wrapper. Anything else is not ours to move.
export const behindModal = (
  wrapper: Element | null,
  lower: Element[],
  top: Element,
  target: Node | null
) => {
  if (!wrapper || !target || !wrapper.contains(target) || top.contains(target)) {
    return false;
  }
  if (lower.some((root) => root.contains(target))) return true;
  const el = target instanceof Element ? target : target.parentElement;
  const page = el?.closest('.blurMe');
  return !!page && wrapper.contains(page);
};

const focusOn = (el: HTMLElement | null | undefined) => {
  if (!el?.isConnected) return false;
  el.focus({ preventScroll: true });
  return el.ownerDocument.activeElement === el;
};

// Focus `target` or, when it cannot take focus, the next item after it in
// the direction of travel, and the modal root as a last resort.
export const moveFocus = (
  items: HTMLElement[],
  root: HTMLElement,
  target: HTMLElement,
  backwards: boolean
) => {
  const list = backwards ? [...items].reverse() : items;
  for (let i = Math.max(0, list.indexOf(target)); i < list.length; i++) {
    if (focusOn(list[i])) return true;
  }
  return focusOn(root);
};

type Open = { root: HTMLElement; opener: HTMLElement | null };

export const OursModalFocus = ({ count }: { count: number }) => {
  const marker = useRef<HTMLSpanElement>(null);
  const open = useRef<Open[]>([]);
  const lastInside = useRef(new WeakMap<HTMLElement, HTMLElement>());
  // What had focus when this render started, before a newly opened modal's
  // children (an autoFocus field, say) can take it.
  const before = useRef<Element | null>(null);
  before.current = typeof document === 'undefined' ? null : document.activeElement;

  const top = () => open.current[open.current.length - 1]?.root;
  const lower = () => open.current.slice(0, -1).map((m) => m.root);
  const wrapper = () => marker.current?.parentElement ?? null;
  const behind = (target: Node | null) => {
    const root = top();
    return !!root && behindModal(wrapper(), lower(), root, target);
  };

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
    const prevTop = kept[kept.length - 1]?.root;

    // An opener inside a modal that closed: use that modal's own opener
    // (topmost first, so a chain of closed modals resolves to the page).
    const inherit = (el: HTMLElement | null) => {
      for (const g of [...gone].reverse()) {
        if (el && g.root.contains(el)) el = g.opener;
      }
      return el;
    };
    for (const m of kept) m.opener = inherit(m.opener);

    const opener = (): HTMLElement | null => {
      let el = (before.current ?? doc.activeElement) as HTMLElement | null;
      if (el && added.some((r) => r.contains(el))) el = null;
      if (el && gone.some((g) => g.root.contains(el))) return inherit(el);
      if (!el || el === doc.body || !el.isConnected) {
        // nothing had focus: the modal that just closed in its place, if any,
        // or the modal below
        if (gone.length) return gone[gone.length - 1].opener;
        el = prevTop ?? null;
      }
      // focus sat on the modal below itself (a click on plain text in it):
      // the last thing focused inside it
      if (el && el === prevTop) return lastInside.current.get(prevTop) ?? prevTop;
      return el;
    };

    for (const root of added) {
      if (!root.hasAttribute('tabindex')) root.tabIndex = -1;
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.style.outline = 'none';
      kept.push({ root, opener: opener() });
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
      // Only when focus was lost with the closed modal: something that took
      // focus itself (the editor, after inserting a signature) keeps it.
      const lost =
        !current ||
        current === doc.body ||
        !current.isConnected ||
        gone.some((g) => g.root.contains(current)) ||
        behind(current);
      if (!lost) return;
      const back = gone[0].opener;
      if (!(back && root.contains(back) && focusOn(back))) focusTop();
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
    const view = doc.defaultView;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (fn: () => void) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      });
      timers.add(id);
    };

    // A mouse or touch press, until the click it causes has been handled.
    let pressing = false;
    const onPress = () => {
      pressing = true;
    };
    const onRelease = () => later(() => (pressing = false));
    // The direction of a Tab press the browser is moving focus for.
    let tabbing: boolean | null = null;

    const onFocusIn = (event: FocusEvent) => {
      const root = top();
      const target = event.target as HTMLElement;
      if (!root) return;
      if (root.contains(target)) {
        // the last control used, not the dialog itself (a click on plain text)
        if (target !== root) lastInside.current.set(root, target);
        return;
      }
      if (pressing || !behind(target)) return;
      const backwards = tabbing;
      // Checked after the current event, so a modal that focuses the one
      // below and then closes (inserting a signature) is not fought over.
      later(() => {
        const now = top();
        if (!now || doc.activeElement !== target || !behind(target)) return;
        if (backwards === null) return focusTop();
        const items = tabbable(now);
        const start = wrapTarget(items, now, null, backwards);
        if (start) moveFocus(items, now, start, backwards);
      });
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const root = top();
      if (event.key !== 'Tab' || event.defaultPrevented || !root) return;
      const active = doc.activeElement;
      // only from the modal itself, from nowhere, or from behind it; a picker,
      // menu or overlay elsewhere handles its own Tab
      if (active && active !== doc.body && !root.contains(active) && !behind(active)) {
        return;
      }
      const items = tabbable(root);
      const target = wrapTarget(items, root, active, event.shiftKey);
      if (!target) {
        tabbing = event.shiftKey;
        later(() => (tabbing = null));
        return;
      }
      if (moveFocus(items, root, target, event.shiftKey)) event.preventDefault();
    };

    doc.addEventListener('focusin', onFocusIn);
    doc.addEventListener('keydown', onKeyDown);
    doc.addEventListener('mousedown', onPress, true);
    doc.addEventListener('touchstart', onPress, true);
    doc.addEventListener('mouseup', onRelease, true);
    doc.addEventListener('touchend', onRelease, true);
    if (view && 'PointerEvent' in view) {
      doc.addEventListener('pointerdown', onPress, true);
      doc.addEventListener('pointerup', onRelease, true);
    }
    return () => {
      timers.forEach(clearTimeout);
      doc.removeEventListener('focusin', onFocusIn);
      doc.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('mousedown', onPress, true);
      doc.removeEventListener('touchstart', onPress, true);
      doc.removeEventListener('mouseup', onRelease, true);
      doc.removeEventListener('touchend', onRelease, true);
      doc.removeEventListener('pointerdown', onPress, true);
      doc.removeEventListener('pointerup', onRelease, true);
    };
  }, [count]);

  return <span hidden ref={marker} />;
};
