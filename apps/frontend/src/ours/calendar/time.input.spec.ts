// @vitest-environment jsdom
// OURS (2026-12-21): upstream's date picker panel, with our time box, typed
// into the way a browser does (one digit at a time, the field selected on
// focus) on the spring clock-change day in London.
import { createElement, useState } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Dayjs } from 'dayjs';

// machine clock on UTC so the test reads the same on every machine; the
// owner's time zone is London
const machineTz = vi.hoisted(() => {
  const before = process.env.TZ;
  process.env.TZ = 'UTC';
  return before;
});
let twelveHours = false;
vi.mock('@gitroom/frontend/components/launches/helpers/isuscitizen.utils', () => ({
  isUSCitizen: () => twelveHours,
}));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text: string) => text,
}));

import { DatePickerPanel } from '@gitroom/frontend/components/launches/helpers/date.picker';
import { newDayjs, setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';

let stored: Dayjs;
let rerender: () => void;
const Picker = ({ start }: { start: string }) => {
  const [date, setDate] = useState(() => newDayjs(start));
  const [, setTick] = useState(0);
  stored = date;
  rerender = () => setTick((tick) => tick + 1);
  return createElement(
    'div',
    null,
    createElement(DatePickerPanel, { date, onChange: setDate }),
    createElement('button', { type: 'button' }, 'Elsewhere')
  );
};

const open = (start: string) => {
  const view = render(createElement(Picker, { start }));
  const fields = () => Array.from(view.container.querySelectorAll('input'));
  const box = () => fields().map((field) => field.value).join(' ');
  const focused = () => document.activeElement as HTMLInputElement;
  // a key typed into the focused field: it replaces a selected field, or is added at the end
  const key = (digit: string) => {
    const field = focused();
    const selected = field.selectionStart === 0 && field.selectionEnd === field.value.length;
    act(() => {
      fireEvent.change(field, { target: { value: selected ? digit : field.value + digit } });
    });
  };
  const focusHours = () => act(() => fields()[0].focus());
  const arrow = (name: 'ArrowUp' | 'ArrowDown') =>
    act(() => {
      fireEvent.keyDown(focused(), { key: name });
    });
  const leave = () => act(() => view.getByText('Elsewhere').focus());
  // the desktop calendar opens on the current month; its header has the
  // previous and next month buttons (arrows, no text) and the month name
  const showMonth = (name: string) => {
    for (let step = 0; step < 36 && !view.queryByText(name); step++) {
      const next = Array.from(view.container.querySelectorAll('button')).filter(
        (button) => !button.textContent
      )[1];
      act(() => {
        fireEvent.click(next);
      });
    }
    expect(view.getByText(name)).toBeTruthy();
  };
  const pickDay = (day: string) => {
    const button = view
      .getAllByText(day)
      .map((node) => node.closest('button')!)
      .find((node) => node && !node.hasAttribute('data-outside'))!;
    act(() => {
      fireEvent.click(button);
    });
  };
  const queued = () => stored.format('DD/MM/YYYY HH:mm');
  return { box, key, focusHours, arrow, leave, showMonth, pickDay, queued, focused, fields };
};

beforeAll(() => setUserTimezone('Europe/London'));
afterEach(() => {
  cleanup();
  twelveHours = false;
});
afterAll(() => {
  setUserTimezone(null);
  if (machineTz === undefined) delete process.env.TZ;
  else process.env.TZ = machineTz;
});

describe('Pick time box', () => {
  it.each(['15/01/2027', '28/03/2027'])('leaves 14:45 alone while it is typed on %s', (day) => {
    const [d, m, y] = day.split('/');
    const picker = open(`${y}-${m}-${d} 10:00:00`);
    expect(picker.box()).toBe('10 00');
    picker.focusHours();
    picker.key('1');
    // on the clock-change day 01:00 is already queued as 02:00, but the box keeps the typed hour
    expect(picker.box()).toBe('01 00');
    picker.key('4');
    expect(picker.box()).toBe('14 00');
    expect(picker.focused()).toBe(picker.fields()[1]);
    picker.key('4');
    picker.key('5');
    expect(picker.box()).toBe('14 45');
    expect(picker.queued()).toBe(`${day} 14:45`);
    picker.leave();
    expect(picker.box()).toBe('14 45');
    expect(picker.queued()).toBe(`${day} 14:45`);
  });

  it('shows 02:30 once focus leaves after 01:30 is typed on the clock-change day', () => {
    const picker = open('2027-03-28 10:00:00');
    picker.focusHours();
    for (const digit of '0130') picker.key(digit);
    // still typing (moving from the hour to the minutes doesn't count as leaving)
    expect(picker.box()).toBe('01 30');
    expect(picker.queued()).toBe('28/03/2027 02:30');
    picker.leave();
    expect(picker.box()).toBe('02 30');
    expect(picker.queued()).toBe('28/03/2027 02:30');
  });

  it('types a leading-zero hour on the 12-hour clock, even if the page redraws mid-hour', () => {
    twelveHours = true;
    const picker = open('2027-01-15 10:00:00');
    expect(picker.box()).toBe('10 00 am');
    // the minutes first, then back to the hour
    act(() => picker.fields()[1].focus());
    picker.key('1');
    picker.key('5');
    expect(picker.box()).toBe('10 15 am');
    picker.focusHours();
    picker.key('0');
    expect(picker.box()).toBe('00 15 am');
    act(() => rerender());
    expect(picker.box()).toBe('00 15 am');
    picker.key('9');
    expect(picker.box()).toBe('09 15 am');
    picker.leave();
    expect(picker.box()).toBe('09 15 am');
    expect(picker.queued()).toBe('15/01/2027 09:15');
  });

  it('shows 02:30 am after 01:30 am is typed on the 12-hour clock on the clock-change day', () => {
    twelveHours = true;
    const picker = open('2027-03-28 10:00:00');
    picker.focusHours();
    for (const digit of '0130') picker.key(digit);
    expect(picker.box()).toBe('01 30 am');
    picker.leave();
    expect(picker.box()).toBe('02 30 am');
    expect(picker.queued()).toBe('28/03/2027 02:30');
  });

  it('steps through the skipped hour with the arrow keys, then shows the queued time', () => {
    const picker = open('2027-03-28 02:30:00');
    picker.focusHours();
    picker.arrow('ArrowDown');
    expect(picker.box()).toBe('01 30');
    expect(picker.queued()).toBe('28/03/2027 02:30');
    picker.arrow('ArrowDown');
    expect(picker.box()).toBe('00 30');
    expect(picker.queued()).toBe('28/03/2027 00:30');
    picker.arrow('ArrowUp');
    expect(picker.box()).toBe('01 30');
    picker.leave();
    expect(picker.box()).toBe('02 30');
    expect(picker.queued()).toBe('28/03/2027 02:30');
    picker.focusHours();
    picker.arrow('ArrowUp');
    expect(picker.box()).toBe('03 30');
    expect(picker.queued()).toBe('28/03/2027 03:30');
  });

  it('shows the queued time when a day picked in the calendar moves it', () => {
    const picker = open('2027-03-27 01:30:00');
    expect(picker.box()).toBe('01 30');
    picker.showMonth('March 2027');
    picker.pickDay('28');
    expect(picker.queued()).toBe('28/03/2027 02:30');
    expect(picker.box()).toBe('02 30');
    picker.pickDay('29');
    expect(picker.queued()).toBe('29/03/2027 02:30');
    expect(picker.box()).toBe('02 30');
  });
});
