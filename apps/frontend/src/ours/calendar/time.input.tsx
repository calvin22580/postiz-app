// OURS (2026-12-21): the desktop "Pick time" box shows the time that will be
// queued. Upstream's date picker imports Calendar and TimeInput from here in
// one marked line; Calendar is Mantine's, passed through unchanged.
//
// Mantine 5's TimeInput reports a time on the first digit of the hour, so it
// cannot simply be controlled: a time the spring clock change skips (01:30 on
// the last Sunday of March in London) is stored as 02:30 straight away, and a
// controlled box would replace the half-typed hour (typing 14 would become
// 23). So the box stays uncontrolled while the owner types or steps with the
// arrow keys, and is redrawn from the stored time (its defaultValue) once
// focus leaves it, or when the stored time changes from outside (a day picked
// in the calendar), whenever the two differ.
import { FC, FocusEvent, useEffect, useRef, useState } from 'react';
import {
  TimeInput as MantineTimeInput,
  TimeInputProps,
} from '@mantine/dates';

export { Calendar } from '@mantine/dates';

// the hours and minutes the box shows (it has no seconds)
const boxTime = (date?: Date | null) =>
  date ? `${date.getHours()}:${date.getMinutes()}` : '';

export const TimeInput: FC<Omit<TimeInputProps, 'value'>> = ({
  defaultValue,
  onChange,
  ...props
}) => {
  const stored = boxTime(defaultValue);
  const shown = useRef(stored);
  const [typing, setTyping] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!typing && shown.current !== stored) {
      shown.current = stored;
      setVersion((current) => current + 1);
    }
  }, [typing, stored]);

  return (
    <div
      onFocus={() => setTyping(true)}
      onBlur={(event: FocusEvent<HTMLDivElement>) => {
        // moving between the hour and minute fields is still typing
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setTyping(false);
        }
      }}
    >
      <MantineTimeInput
        key={version}
        {...props}
        defaultValue={defaultValue}
        onChange={(date) => {
          shown.current = boxTime(date);
          onChange?.(date);
        }}
      />
    </div>
  );
};
