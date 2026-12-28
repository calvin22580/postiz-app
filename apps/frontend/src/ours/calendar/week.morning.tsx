'use client';
// OURS: Week opens on the morning rather than at midnight, or on the week's
// earliest post when one goes out before that. Upstream's grid has a header row
// and then a row for each hour, eight cells across. Moving to another week does
// it again; a reload after a change, or an owner who has already scrolled,
// leaves the calendar where it is.
import { useEffect, useRef } from 'react';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';

const MORNING = 7;
const TOUCHES = ['wheel', 'pointerdown', 'keydown'];

export const openingHour = (postHours: number[]) =>
  Math.min(MORNING, ...postHours);

export const WeekMorning = () => {
  const mark = useRef<HTMLSpanElement>(null);
  const opening = useRef({ week: '', touched: false, placed: false, settled: false });
  const { startDate, loading, posts, postDates } = useCalendar();
  // the browser moves the grid by itself when rows change height, so what the
  // owner does is listened for rather than read from where the grid is
  useEffect(() => {
    const grid = mark.current?.parentElement;
    const touched = () => {
      opening.current.touched = true;
    };
    TOUCHES.forEach((name) => grid?.addEventListener(name, touched, { passive: true }));
    return () => TOUCHES.forEach((name) => grid?.removeEventListener(name, touched));
  }, []);
  useEffect(() => {
    if (opening.current.week !== startDate)
      opening.current = { week: startDate, touched: false, placed: false, settled: false };
    const now = opening.current;
    const grid = mark.current?.parentElement;
    // upstream hands over a week's posts one render after it stops loading, so
    // an empty week is looked at once more when posts arrive
    if (!grid || loading || now.settled || (now.placed && !posts.length)) return;
    now.settled = now.touched || !!posts.length;
    const hour = openingHour(
      posts.map((post) => postDates.get(post)?.hour() ?? MORNING)
    );
    if (now.touched || (now.placed && hour === MORNING)) return;
    const [header, row] = [grid.children[0], grid.children[8 + hour * 8]] as HTMLElement[];
    if (row) grid.scrollTop = row.offsetTop - header.offsetHeight - 4;
    now.placed = true;
  }, [loading, startDate, posts, postDates]);
  return <span ref={mark} hidden />;
};
