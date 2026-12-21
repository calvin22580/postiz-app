// OURS (2026-12-21): the desktop "Pick time" box shows the time that will be
// queued, and the desktop calendar shows the month of the post's date.
// Upstream's date picker imports Calendar and TimeInput from here in one
// marked line.
//
// Upstream's desktop calendar is given the selected date but not a month, so
// Mantine opens it on the current month: a post on 14/01/2027 opened on
// December 2026, and picking 15 there moved it to 15/12/2026 (QA R07-003).
// Our Calendar opens on the selected date's month and moves to it whenever
// the selected date moves to a day of a month that isn't shown (a day picked
// in the next or previous month's cells, even after the arrows moved away
// from the selected month); the arrows still move it freely, and a time
// change leaves the shown month alone. A calendar given its own month (the
// phone sheet) is Mantine's, unchanged.
//
// Mantine keeps the year of its month and year selector from when it was
// drawn, so after moving into another year (December to January) the month
// selector still offered the old year. Our Calendar draws Mantine's afresh
// whenever the shown year changes, and gives focus back to the button that
// had it (the arrow, or the selected day after a day was picked).
//
// Mantine 5's TimeInput reports a time on the first digit of the hour, so it
// cannot simply be controlled: a time the spring clock change skips (01:30 on
// the last Sunday of March in London) is stored as 02:30 straight away, and a
// controlled box would replace the half-typed hour (typing 14 would become
// 23). So the box stays uncontrolled while the owner types or steps with the
// arrow keys. Once focus leaves it, or when the stored time changes from
// outside (a day picked in the calendar), the fields the box actually shows
// are compared with the stored time (its defaultValue), and the box is
// redrawn from the stored time whenever they differ. Reading the fields
// themselves, rather than the times Mantine reported, also covers edits
// Mantine shows without reporting.
//
// Clicking a field that already has focus selects all of it, so the next two
// digits replace it. Mantine selects the field on click, but when the click
// lands inside text that is already selected (as after typing the hour, when
// focus moves on to the minutes), the browser places the caret after the
// click and undoes that: typing 45 then gave 59. Upstream's plain Mantine box
// does the same. Keeping the browser from moving the caret on such a click
// leaves Mantine's selection in place; a click on a field without focus is
// left alone, so it still takes focus as before.
import {
  FC,
  FocusEvent,
  MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  Calendar as MantineCalendar,
  CalendarProps,
  TimeInput as MantineTimeInput,
  TimeInputProps,
} from '@mantine/dates';

const monthOf = (date?: Date | null) =>
  date ? `${date.getFullYear()}-${date.getMonth()}` : '';
const dayOf = (date?: Date | null) =>
  date ? `${monthOf(date)}-${date.getDate()}` : '';

const FollowingCalendar: FC<CalendarProps> = ({
  value,
  onMonthChange,
  ...props
}) => {
  const root = useRef<HTMLDivElement>(null);
  // which button had focus when the shown year changed, to give it back
  const refocus = useRef<{ day: boolean; index: number } | null>(null);
  const [shown, setShown] = useState(() => ({
    of: dayOf(value),
    month: value || new Date(),
  }));
  const show = (month: Date) => {
    if (month.getFullYear() !== shown.month.getFullYear()) {
      const buttons = Array.from(root.current?.querySelectorAll('button') || []);
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      // a day: the selected day; the header's arrows and month name: the
      // same button; anything else (a month in the month selector) is left
      // to Mantine, as before
      const day = index >= 0 && !!buttons[index].closest('table');
      refocus.current = day || (index >= 0 && index < 3) ? { day, index } : null;
    }
    return month;
  };
  // the selected date moved to another day: show its month if another month
  // is shown (set while rendering, so the old month is never drawn with the
  // new date); a time change keeps the same day and the month shown
  if (shown.of !== dayOf(value)) {
    setShown({
      of: dayOf(value),
      month:
        value && monthOf(value) !== monthOf(shown.month)
          ? show(value)
          : shown.month,
    });
  }
  const year = shown.month.getFullYear();
  useLayoutEffect(() => {
    const target = refocus.current;
    refocus.current = null;
    if (!target || !root.current) {
      return;
    }
    const button = target.day
      ? root.current.querySelector<HTMLButtonElement>('button[data-selected]')
      : root.current.querySelectorAll('button')[target.index];
    button?.focus();
  }, [year]);
  // `contents`: the wrapper only finds the buttons, the layout is Mantine's
  return (
    <div ref={root} className="contents">
      <MantineCalendar
        {...props}
        // drawn afresh in a new year, so its month selector offers that year
        key={year}
        value={value}
        month={shown.month}
        onMonthChange={(month) => {
          show(month);
          setShown((current) => ({ ...current, month }));
          onMonthChange?.(month);
        }}
      />
    </div>
  );
};

export const Calendar: FC<CalendarProps> = (props) =>
  props.month || props.initialMonth ? (
    <MantineCalendar {...props} />
  ) : (
    <FollowingCalendar {...props} />
  );

const pad = (value: number) => String(value).padStart(2, '0');

// the fields Mantine draws for a time: hours, minutes, then seconds and
// am/pm when it has them (as its own getTimeValues formats them)
const boxFields = (
  date: Date | null | undefined,
  { format, withSeconds, amLabel = 'am', pmLabel = 'pm' }: TimeInputProps
) => {
  const twelve = format === '12';
  if (!date) {
    return ['', '', ...(withSeconds ? [''] : []), ...(twelve ? [''] : [])];
  }
  const hours = date.getHours();
  return [
    pad(twelve ? hours % 12 || 12 : hours),
    pad(date.getMinutes()),
    ...(withSeconds ? [pad(date.getSeconds())] : []),
    ...(twelve ? [hours >= 12 ? pmLabel : amLabel] : []),
  ];
};

export const TimeInput: FC<Omit<TimeInputProps, 'value'>> = ({
  defaultValue,
  ...props
}) => {
  const box = useRef<HTMLDivElement>(null);
  const [typing, setTyping] = useState(false);
  const [version, setVersion] = useState(0);
  const stored = boxFields(defaultValue, props).join(' ');

  useEffect(() => {
    if (typing || !box.current) {
      return;
    }
    const shown = Array.from(
      box.current.querySelectorAll('input'),
      (field) => field.value
    ).join(' ');
    if (shown !== stored) {
      setVersion((current) => current + 1);
    }
    // only when focus leaves or the stored time changes, so a box that still
    // differs after one redraw is never redrawn again in a loop
  }, [typing, stored]);

  return (
    <div
      ref={box}
      onMouseDown={(event: MouseEvent<HTMLDivElement>) => {
        const field = event.target;
        if (
          field instanceof HTMLInputElement &&
          field === field.ownerDocument.activeElement
        ) {
          event.preventDefault();
          field.select();
        }
      }}
      onFocus={() => setTyping(true)}
      onBlur={(event: FocusEvent<HTMLDivElement>) => {
        // moving between the hour and minute fields is still typing
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setTyping(false);
        }
      }}
    >
      <MantineTimeInput key={version} {...props} defaultValue={defaultValue} />
    </div>
  );
};
