'use client';

// OURS (2026-12-24): what upstream's toaster (toaster/toaster.tsx) was missing.
// A message went after 4.2 seconds however long it was, one that followed
// another went with the first one's timer, and a screen reader never said it.
import { FC, PointerEvent, ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

export type NoticeType = 'success' | 'warning' | '';

// Time to notice it and read it slowly. Something that went wrong stays longer.
export const noticeTime = (text: string, type: NoticeType) =>
  type === 'warning'
    ? Math.min(Math.max(10_000, 4_000 + text.length * 100), 30_000)
    : Math.min(Math.max(5_000, 2_000 + text.length * 80), 20_000);

// One timer for whatever is on screen. It waits while the mouse or the keyboard
// is on the message, and starts again afterwards.
export const useNotice = (hide: () => void) => {
  const state = useRef({ time: 0, hovered: false, focused: false, type: '' as NoticeType, timer: undefined as ReturnType<typeof setTimeout> | undefined });
  const hold = useCallback((by: { hovered?: boolean; focused?: boolean } = {}) => {
    const now = Object.assign(state.current, by);
    clearTimeout(now.timer);
    if (!now.hovered && !now.focused) now.timer = setTimeout(hide, now.time);
  }, []);
  const shown = useCallback((text: string, type: NoticeType) => {
    const now = state.current;
    // the other type is another box (NoticeRegion), and the old one never says
    // that the mouse or the keyboard left it
    if (type !== now.type) now.hovered = now.focused = false;
    now.type = type;
    now.time = noticeTime(text, type);
    hold();
  }, []);
  const close = useCallback(() => {
    clearTimeout(state.current.timer);
    state.current.hovered = state.current.focused = false;
    hide();
  }, []);
  useEffect(() => () => clearTimeout(state.current.timer), []);
  // only a mouse holds it: a finger is on it for as long as a tap
  const held = useMemo(
    () => ({
      onPointerEnter: (e: PointerEvent) => e.pointerType === 'mouse' && hold({ hovered: true }),
      onPointerLeave: () => hold({ hovered: false }),
      onFocus: () => hold({ focused: true }),
      onBlur: () => hold({ focused: false }),
    }),
    []
  );
  return { shown, close, held };
};

// Always on the page, because a screen reader only speaks what is added to a
// region it already knows. A warning interrupts, anything else waits its turn.
// `absolute` keeps them out of the page's layout.
export const NoticeRegion: FC<{ type?: NoticeType; children?: ReactNode }> = ({ type, children }) => (
  <>
    <div role="status" className="absolute">{type !== 'warning' && children}</div>
    <div role="alert" className="absolute">{type === 'warning' && children}</div>
  </>
);

export const CloseNotice: FC<{ onClick: () => void }> = ({ onClick }) => {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      // the mouse doesn't take the cursor out of what is being written
      onMouseDown={(e) => e.preventDefault()}
      aria-label={t('close', 'Close')}
      className="relative z-[1] shrink-0 -me-[8px] p-[8px] rounded-[8px] text-textColor opacity-70 hover:opacity-100 focus-visible:opacity-100"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </button>
  );
};
