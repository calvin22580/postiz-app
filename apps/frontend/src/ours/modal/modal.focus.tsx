'use client';
// OURS (2026-12-21): keyboard focus for upstream's modals (QA R01-015).
// Rendered once by upstream's ModalManagerInner (components/layout/new-modal.tsx),
// directly before its list of open modals, so the next `count` element
// siblings of our hidden marker are the modal roots, topmost last.
//
// When a modal opens, focus moves to its root (a tabIndex -1 dialog) unless
// something inside it already took focus. Each root is named by its visible
// title (upstream's modal marks it `data-ours-modal-title`), or, for a modal
// without one (removeLayout, or no title), by its first heading, or "Dialog". Tab and Shift+Tab wrap inside the
// topmost modal. When a modal closes, focus returns to the element that had
// it when the modal opened. Escape is left to upstream: its modal asks
// "Are you sure?" first wherever closing could lose work.
//
// A sheet that opens inside the topmost modal and marks itself aria-modal
// (upstream's phone bottom sheets, through `oursSheetProps`) is the top layer
// while it is open: focus moves into it, Tab wraps inside it, Escape closes
// just the sheet (also when focus has fallen to the page's body, after the
// focused control inside the sheet was removed), and focus goes back into the
// modal when it closes.
// A sheet opened on a page with no modal (the calendar's phone filters) gets
// the same from `oursSheetProps` itself: focus moves into it when it opens,
// Tab wraps inside it, Escape closes it, and focus goes back to the control
// that opened it when it closes.
//
// Focus is only ever pulled back from places we know are behind the topmost
// layer: the rest of the modal under an open sheet, a modal underneath it, or
// the page inside the modal manager. Anything shown above the modal is left
// alone (positioned with a higher z-index, such as upstream's LinkedIn
// company picker, media settings or toasts), and so is anything rendered
// outside the modal manager (pickers and menus at the end of <body>) and any
// focus that a mouse or touch press caused, so mouse behaviour is the same as
// upstream's.
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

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

// Tab leaves a radio group from any radio in it, not only the one it reaches.
const at = (active: Element, end: HTMLElement) =>
  active === end ||
  (isRadio(end) &&
    active instanceof HTMLElement &&
    isRadio(active) &&
    active.name === end.name &&
    active.form === end.form);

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
  if (backwards && at(active, first)) return last;
  if (!backwards && at(active, last)) return first;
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

const zIndex = (el: Element) => {
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  const z = parseInt(style?.zIndex ?? '', 10);
  return style && style.position !== 'static' && !isNaN(z) ? z : null;
};

// True when `el` sits in something positioned above the topmost modal (a
// higher z-index between it and the modal manager's wrapper).
const aboveModal = (wrapper: Element, top: Element, el: Element) => {
  const topZ = zIndex(top) ?? 0;
  for (let at: Element | null = el; at && at !== wrapper; at = at.parentElement) {
    const z = zIndex(at);
    if (z !== null && z > topZ) return true;
  }
  return false;
};

// True only when `target` is known to be behind the topmost modal: inside a
// modal underneath it, or inside the modal manager's wrapper (the page,
// blurred or not, with its header and footer) and not in something positioned
// above the modal. Anything outside the wrapper is not ours to move.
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
  if (!el) return false;
  const page = el.closest('.blurMe');
  if (page && wrapper.contains(page)) return true;
  return !aboveModal(wrapper, top, el);
};

// The layer Tab stays in: the last open sheet inside the modal that marks
// itself aria-modal, or the modal itself.
export const topLayer = (root: HTMLElement): HTMLElement => {
  const visible = visibility();
  const sheets = Array.from(
    root.querySelectorAll<HTMLElement>('[aria-modal="true"]')
  ).filter((el) => visible(el));
  return sheets[sheets.length - 1] ?? root;
};

// The modal on top, for a press that isn't aimed at anything (the browser's
// Back, ours/editor/leave.guard.ts). A sheet left open on the page behind a
// modal comes after it in the document, so the page can't just be searched.
let onTop: () => HTMLElement | undefined = () => undefined;
export const topModal = () => onTop();

const focusOn = (el: HTMLElement | null | undefined) => {
  if (!el?.isConnected) return false;
  el.focus({ preventScroll: true });
  return el.ownerDocument.activeElement === el;
};

// A sheet outside any modal: OursModalFocus only watches inside the topmost
// modal, so the sheet's own ref moves focus in, keeps Tab and Shift+Tab inside
// it, and, when it closes with focus still in it, gives focus back to the
// opener. Escape pressed while focus is somewhere else (the page's body, after
// the focused control was removed) still reaches the sheet. Inside a modal it
// does nothing, and it steps aside while a modal is open above it. One function
// for every render, so React attaches it once (React 19 runs the returned
// cleanup when the sheet unmounts).
const sheetFocus = (sheet: HTMLElement | null) => {
  if (!sheet || sheet.parentElement?.closest('[aria-modal="true"]')) return;
  const doc = sheet.ownerDocument;
  const opener = doc.activeElement as HTMLElement | null;
  if (!sheet.contains(opener)) focusOn(sheet);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const above = Array.from(doc.querySelectorAll('[aria-modal="true"]')).some(
      (el) => el !== sheet && !sheet.contains(el)
    );
    if (above) return;
    const active = doc.activeElement;
    if (event.key === 'Tab') {
      const items = tabbable(sheet);
      const target = wrapTarget(items, sheet, active, event.shiftKey);
      if (target && moveFocus(items, sheet, target, event.shiftKey)) {
        event.preventDefault();
      }
      return;
    }
    // inside the sheet, its own onKeyDown already has the key
    const from = event.target as Node | null;
    if (event.key === 'Escape' && !sheet.contains(active) && !(from && sheet.contains(from))) {
      const Key = doc.defaultView?.KeyboardEvent;
      if (!Key) return;
      event.preventDefault();
      sheet.dispatchEvent(new Key('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    }
  };
  doc.addEventListener('keydown', onKeyDown);
  const giveBack = () => {
    const current = doc.activeElement;
    const lost = !current || current === doc.body || sheet.contains(current);
    if (lost && opener && opener !== doc.body && !sheet.contains(opener)) {
      focusOn(opener);
    }
  };
  return () => {
    doc.removeEventListener('keydown', onKeyDown);
    giveBack();
    // A panel that stays in the page when it stops being a sheet (the phone
    // menu drawer, hidden by a class) is detached from this ref while React
    // commits, and React then puts focus back on what had it before the
    // commit if that is still in the page. Check again once that is done.
    if (sheet.isConnected) queueMicrotask(giveBack);
  };
};

// For upstream's bottom sheet (components/ui/bottom.sheet.component.tsx): a
// named dialog that takes focus, and Escape closes just the sheet, before the
// modal underneath sees the key.
//
// The modal's Escape is react-hotkeys-hook's keydown listener on `document`.
// Next.js hydrates React on `document` itself, so React's own listener sits on
// that same node (added first, when the root is created) and stopPropagation
// alone would not keep the key from the modal's listener next to it:
// stopImmediatePropagation does. Where React has its own container (tests,
// other roots), stopPropagation already stops the key before `document`.
export const oursSheetProps = (title: string, onClose: () => void) => ({
  ref: sheetFocus,
  role: 'dialog',
  'aria-modal': true,
  'aria-label': title,
  tabIndex: -1,
  style: { outline: 'none' },
  onKeyDown: (event: {
    key: string;
    defaultPrevented: boolean;
    stopPropagation: () => void;
    nativeEvent?: { stopImmediatePropagation?: () => void };
  }) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.stopPropagation();
    event.nativeEvent?.stopImmediatePropagation?.();
    onClose();
  },
});

// Upstream's phone layout (tailwind's `mobile` screen in tailwind.config.cjs).
const phoneQuery = '(max-width: 1025px)';
const phoneList = () =>
  typeof window === 'undefined' ? undefined : window.matchMedia?.(phoneQuery);
const phone = () => !!phoneList()?.matches;
const watchPhone = (change: () => void) => {
  const list = phoneList();
  list?.addEventListener?.('change', change);
  return () => list?.removeEventListener?.('change', change);
};

// The same sheet, for a panel that is a sheet only on phones and part of the
// page on larger screens (the main menu drawer, the Channels list, a post's
// channel settings): `oursSheetProps` while it is open on a phone, nothing
// otherwise, so the desktop layout keeps its own Tab order. A hook, so the
// panel follows the screen across the breakpoint (a tablet rotated, a window
// resized) while it is open.
export const useOursPhoneSheetProps = (
  open: boolean,
  title: string,
  onClose: () => void
) => {
  const onPhone = useSyncExternalStore(watchPhone, phone, () => false);
  return open && onPhone ? oursSheetProps(title, onClose) : {};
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
type Sheet = { layer: HTMLElement; opener: HTMLElement | null };

// Names a modal root (role dialog) after its visible title: upstream's title
// line, else the first heading inside it, through aria-labelledby, so the name
// follows the title as it changes. A modal with neither gets `fallback`. The
// title nearest the root wins, so a dialog stacked on top is named by its own.
let titleIds = 0;
export const nameDialog = (root: HTMLElement, fallback: string) => {
  const title = [
    ...Array.from(root.querySelectorAll<HTMLElement>('[data-ours-modal-title]')),
    ...Array.from(root.querySelectorAll<HTMLElement>('h1, h2, h3, [role="heading"]')),
  ].find((el) => el.textContent?.trim());
  if (title) {
    if (!title.id) title.id = `ours-dialog-title-${++titleIds}`;
    if (root.getAttribute('aria-labelledby') !== title.id) {
      root.setAttribute('aria-labelledby', title.id);
    }
    root.removeAttribute('aria-label');
    return;
  }
  root.removeAttribute('aria-labelledby');
  if (root.getAttribute('aria-label') !== fallback) {
    root.setAttribute('aria-label', fallback);
  }
};

export const OursModalFocus = ({ count }: { count: number }) => {
  const t = useT();
  const unnamed = t('dialog', 'Dialog');
  const marker = useRef<HTMLSpanElement>(null);
  const open = useRef<Open[]>([]);
  const lastInside = useRef(new WeakMap<HTMLElement, HTMLElement>());
  // What had focus when this render started, before a newly opened modal's
  // children (an autoFocus field, say) can take it.
  const before = useRef<Element | null>(null);
  before.current = typeof document === 'undefined' ? null : document.activeElement;
  // The open sheet inside each modal, and the modal being watched for them.
  const sheets = useRef(new WeakMap<HTMLElement, Sheet>());
  const watched = useRef<{ root: HTMLElement; observer: MutationObserver } | null>(null);

  const top = () => open.current[open.current.length - 1]?.root;
  const layer = () => {
    const root = top();
    return root && topLayer(root);
  };
  const lower = () => open.current.slice(0, -1).map((m) => m.root);
  const wrapper = () => marker.current?.parentElement ?? null;
  const behind = (target: Node | null) => {
    const root = top();
    if (!root || !target) return false;
    const now = topLayer(root);
    // the rest of the modal, under an open sheet
    if (now !== root && root.contains(target) && !now.contains(target)) return true;
    return behindModal(wrapper(), lower(), root, target);
  };

  const focusLayer = (el: HTMLElement | undefined) => {
    if (!el) return;
    focusOn(lastInside.current.get(el)) || focusOn(el);
  };
  const focusTop = () => focusLayer(layer());

  // A sheet opened or closed inside the topmost modal.
  const checkSheet = () => {
    const root = top();
    if (!root) return;
    const doc = root.ownerDocument;
    const now = topLayer(root);
    const was = sheets.current.get(root);
    if ((was?.layer ?? root) === now) return;
    const current = doc.activeElement as HTMLElement | null;
    if (now !== root) {
      if (!now.hasAttribute('tabindex')) now.tabIndex = -1;
      sheets.current.set(root, {
        layer: now,
        opener: was ? was.opener : current,
      });
      if (!now.contains(current)) focusOn(now);
      return;
    }
    sheets.current.delete(root);
    const lost =
      !current ||
      current === doc.body ||
      !current.isConnected ||
      behind(current);
    if (!lost) return;
    const back = was?.opener;
    if (!(back && root.contains(back) && focusOn(back))) focusTop();
  };

  // Track the open modals after every render of the list.
  useLayoutEffect(() => {
    onTop = top;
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
    // every render, so a title that changes or loads later names it again
    for (const r of roots) nameDialog(r, unnamed);
    // keep the list in on-screen order (the order upstream renders them)
    open.current = roots
      .map((r) => kept.find((m) => m.root === r))
      .filter((m): m is Open => !!m);

    // watch the topmost modal for sheets opening and closing inside it
    const root = top();
    if (watched.current?.root !== root) {
      watched.current?.observer.disconnect();
      watched.current = null;
      const Observer = doc.defaultView?.MutationObserver;
      if (root && Observer) {
        const observer = new Observer(() => {
          // a title drawn after the modal opened (content that loads)
          nameDialog(root, unnamed);
          checkSheet();
        });
        // a panel that becomes a sheet (or stops being one) without mounting
        // changes only its aria-modal
        observer.observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['aria-modal'],
        });
        watched.current = { root, observer };
      }
    }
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
      watched.current?.observer.disconnect();
      watched.current = null;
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

    // A mouse or touch press, until the click it causes has been handled. It
    // also ends when the press is cancelled (a touch scroll, a drag), when the
    // window loses focus (released outside it, a context menu), and at the
    // next key press, so it can never stay on and switch the guard off.
    let pressing = false;
    const onPress = () => {
      pressing = true;
    };
    const onRelease = () => later(() => (pressing = false));
    const onCancel = () => {
      pressing = false;
    };
    // The direction of a Tab press the browser is moving focus for.
    let tabbing: boolean | null = null;

    const onFocusIn = (event: FocusEvent) => {
      const root = layer();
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
        const now = layer();
        if (!now || doc.activeElement !== target || !behind(target)) return;
        if (backwards === null) return focusTop();
        const items = tabbable(now);
        const start = wrapTarget(items, now, null, backwards);
        if (start) moveFocus(items, now, start, backwards);
      });
    };

    const onKeyDown = (event: KeyboardEvent) => {
      pressing = false;
      const root = layer();
      if (event.key !== 'Tab' || event.defaultPrevented || !root) return;
      const active = doc.activeElement;
      // only from the top layer itself, from nowhere, or from behind it; a
      // picker, menu or overlay elsewhere handles its own Tab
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

    // Escape while a sheet is open inside the topmost modal but focus is not
    // in it (on the page's body, after the focused control was removed, or
    // behind the sheet): the sheet gets the key, not the modal. Capture phase,
    // so it comes before upstream's useHotkeys listener on document, which
    // would otherwise ask "Are you sure?" over the sheet.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const root = top();
      if (!root) return;
      const now = topLayer(root);
      const from = event.target as Node | null;
      if (now === root || (from && now.contains(from))) return;
      const active = doc.activeElement;
      if (active && active !== doc.body && !behind(active)) return;
      const Key = view?.KeyboardEvent;
      if (!Key) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      now.dispatchEvent(new Key('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    };

    doc.addEventListener('focusin', onFocusIn);
    doc.addEventListener('keydown', onKeyDown);
    doc.addEventListener('keydown', onEscape, true);
    doc.addEventListener('mousedown', onPress, true);
    doc.addEventListener('touchstart', onPress, true);
    doc.addEventListener('mouseup', onRelease, true);
    doc.addEventListener('touchend', onRelease, true);
    doc.addEventListener('touchcancel', onCancel, true);
    doc.addEventListener('dragend', onCancel, true);
    view?.addEventListener('blur', onCancel);
    if (view && 'PointerEvent' in view) {
      doc.addEventListener('pointerdown', onPress, true);
      doc.addEventListener('pointerup', onRelease, true);
      doc.addEventListener('pointercancel', onCancel, true);
    }
    return () => {
      timers.forEach(clearTimeout);
      doc.removeEventListener('focusin', onFocusIn);
      doc.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('keydown', onEscape, true);
      doc.removeEventListener('mousedown', onPress, true);
      doc.removeEventListener('touchstart', onPress, true);
      doc.removeEventListener('mouseup', onRelease, true);
      doc.removeEventListener('touchend', onRelease, true);
      doc.removeEventListener('touchcancel', onCancel, true);
      doc.removeEventListener('dragend', onCancel, true);
      view?.removeEventListener('blur', onCancel);
      doc.removeEventListener('pointerdown', onPress, true);
      doc.removeEventListener('pointerup', onRelease, true);
      doc.removeEventListener('pointercancel', onCancel, true);
    };
  }, [count]);

  return <span hidden ref={marker} />;
};
