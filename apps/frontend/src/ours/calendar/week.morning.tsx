'use client';
// OURS: Week opens on the morning rather than at midnight, or on the week's
// earliest post when one goes out before that. Upstream's grid has a header row
// and then a row for each hour, eight cells across. Moving to another week does
// it again; a reload after a change leaves the calendar where it is.
import { useEffect, useRef } from 'react';
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';

const MORNING = 7;

export const openingHour = (postHours: number[]) =>
  Math.min(MORNING, ...postHours);

export const WeekMorning = () => {
  const mark = useRef<HTMLSpanElement>(null);
  const opened = useRef('');
  const { startDate, loading, posts, postDates } = useCalendar();
  useEffect(() => {
    if (loading || opened.current === startDate) return;
    opened.current = startDate;
    const grid = mark.current?.parentElement;
    const hour = openingHour(
      posts.map((post) => postDates.get(post)?.hour() ?? MORNING)
    );
    const [header, row] = [grid?.children[0], grid?.children[8 + hour * 8]] as HTMLElement[];
    if (grid && row) grid.scrollTop = row.offsetTop - header.offsetHeight - 4;
  }, [loading, startDate, posts, postDates]);
  return <span ref={mark} hidden />;
};
