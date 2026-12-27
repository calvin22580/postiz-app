'use client';
// OURS (2026-12-27): said above the calendar while its posts can't be fetched,
// and gone by itself once they can.
import { useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { NotLoaded } from '@gitroom/frontend/ours/calendar/calendar.fresh';

export const CalendarNotLoaded = () => {
  const { notLoaded, reloadCalendarView } = useCalendar();
  return <NotLoaded what="posts" failed={notLoaded} retry={reloadCalendarView} />;
};
