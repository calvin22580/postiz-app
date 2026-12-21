// OURS (2026-12-21): the desktop "Pick time" box shows the time that will be
// queued. Upstream's date picker imports Calendar and TimeInput from here in
// one marked line; Calendar is Mantine's, passed through unchanged.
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
import { FC, FocusEvent, MouseEvent, useEffect, useRef, useState } from 'react';
import {
  TimeInput as MantineTimeInput,
  TimeInputProps,
} from '@mantine/dates';

export { Calendar } from '@mantine/dates';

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
