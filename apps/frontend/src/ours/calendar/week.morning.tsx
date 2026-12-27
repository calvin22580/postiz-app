'use client';
// OURS: Week opens on the morning rather than at midnight, or on the week's
// earliest post when one goes out before that. Upstream's grid has a header row
// and then a row for each hour, eight cells across. Moving to another week does
// it again; a reload after a change, or an owner who has already scrolled,
// leaves the calendar where it is.
import { useEffect, useRef } from 'react';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';

const MORNING = 7;

export const openingHour = (postHours: number[]) =>
  Math.min(MORNING, ...postHours);

export const WeekMorning = () => {
  const mark = useRef<HTMLSpanElement>(null);
  const opening = useRef({ week: '', from: 0, placed: false, settled: false });
  const { startDate, loading, posts, postDates } = useCalendar();
  useEffect(() => {
    const grid = mark.current?.parentElement;
    if (!grid) return;
    const { week } = opening.current;
    if (week !== startDate)
      opening.current = { week: startDate, from: week ? grid.scrollTop : 0, placed: false, settled: false };
    const now = opening.current;
    // upstream hands over a week's posts one render after it stops loading, so
    // an empty week is looked at once more when posts arrive
    if (loading || now.settled || (now.placed && !posts.length)) return;
    // the calendar isn't where this left it, so the owner has scrolled
    const scrolled = grid.scrollTop !== now.from;
    now.settled = scrolled || !!posts.length;
    const hour = openingHour(
      posts.map((post) => postDates.get(post)?.hour() ?? MORNING)
    );
    if (scrolled || (now.placed && hour === MORNING)) return;
    const [header, row] = [grid.children[0], grid.children[8 + hour * 8]] as HTMLElement[];
    if (row) grid.scrollTop = row.offsetTop - header.offsetHeight - 4;
    now.placed = true;
    now.from = grid.scrollTop;
  }, [loading, startDate, posts, postDates]);
  return <span ref={mark} hidden />;
};
