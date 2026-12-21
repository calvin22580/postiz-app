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

import { DatePicker, DatePickerPanel } from '@gitroom/frontend/components/launches/helpers/date.picker';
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
  // the desktop calendar opens on the post's month; its header has the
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

  it.each(['29/03/2027', '28/03/2027'])(
    'selects the whole minutes field when it is clicked after the hour is typed on %s',
    (day) => {
      const [d, m, y] = day.split('/');
      const picker = open(`${y}-${m}-${d} 09:00:00`);
      picker.focusHours();
      picker.key('1');
      picker.key('4');
      const minutes = picker.fields()[1];
      expect(picker.focused()).toBe(minutes);
      // a click in the middle of a selected field: the browser would put the
      // caret there (1-1) once the click is over, unless the mousedown is
      // cancelled; our box cancels it and keeps the whole field selected
      minutes.setSelectionRange(1, 1);
      let browserMovesCaret = true;
      act(() => {
        browserMovesCaret = fireEvent.mouseDown(minutes);
      });
      expect(browserMovesCaret).toBe(false);
      expect([minutes.selectionStart, minutes.selectionEnd]).toEqual([0, 2]);
      picker.key('4');
      picker.key('5');
      picker.leave();
      expect(picker.box()).toBe('14 45');
      expect(picker.queued()).toBe(`${day} 14:45`);
    }
  );

  it('leaves a click on a field without focus to the browser, so it still takes focus', () => {
    const picker = open('2027-01-15 09:00:00');
    let browserHandles = false;
    act(() => {
      browserHandles = fireEvent.mouseDown(picker.fields()[1]);
    });
    expect(browserHandles).toBe(true);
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

  // Edits inside Mantine's fields that it may show without reporting a time:
  // once focus leaves, the box always matches the time that will be queued.
  it('matches the queued time after a 12-hour leading zero is left half-typed', () => {
    twelveHours = true;
    const picker = open('2027-01-15 10:15:00');
    picker.focusHours();
    picker.key('0');
    expect(picker.box()).toBe('00 15 am');
    picker.leave();
    // Mantine takes the lone 0 as 12 am when focus leaves
    expect(picker.queued()).toBe('15/01/2027 00:15');
    expect(picker.box()).toBe('12 15 am');
  });

  it.each([false, true])('matches the queued time after a field is cleared and left (12-hour: %s)', (twelve) => {
    twelveHours = twelve;
    const picker = open('2027-01-15 10:15:00');
    for (const field of [0, 1]) {
      act(() => picker.fields()[field].focus());
      act(() => {
        fireEvent.change(picker.focused(), { target: { value: '' } });
      });
      picker.leave();
      expect(picker.box()).toBe(twelve ? '10 15 am' : '10 15');
      expect(picker.queued()).toBe('15/01/2027 10:15');
    }
  });

  describe('with the browser in London', () => {
    beforeAll(() => {
      process.env.TZ = 'Europe/London';
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    afterAll(() => {
      process.env.TZ = 'UTC';
    });

    // QA round 3 on an earlier version: typing 14:45 for 28/03/2027 gave 02:45 or 02:59
    it('types 14:45 for the clock-change day', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
      const picker = open('2027-03-28 10:00:00');
      picker.focusHours();
      for (const digit of '1445') picker.key(digit);
      expect(picker.box()).toBe('14 45');
      expect(picker.queued()).toBe('28/03/2027 14:45');
      picker.leave();
      expect(picker.box()).toBe('14 45');
      expect(picker.queued()).toBe('28/03/2027 14:45');
    });

    // Mantine builds each typed time on the browser's own date, so on the day
    // the browser's clocks go forward 01:30 is 02:30 as soon as it is typed
    it('matches the queued time after 01:30 is typed on the browser\'s own clock-change day', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2027-03-28T09:00:00Z'));
      const picker = open('2027-03-28 10:00:00');
      picker.focusHours();
      for (const digit of '0130') picker.key(digit);
      picker.leave();
      expect(picker.queued()).toBe('28/03/2027 02:30');
      expect(picker.box()).toBe('02 30');
    });
  });
});

// QA R10-004: on 31/10/2027 London's clocks go back, so 01:00 to 01:59 comes
// twice (BST, then GMT). A post at 01:35 GMT whose minutes were changed to 40
// was saved at 01:40 BST, an hour early.
describe('the repeated hour', () => {
  const instant = () => stored.utc().format('YYYY-MM-DD HH:mm');
  const typeMinutes = (picker: ReturnType<typeof open>, minutes: string) => {
    act(() => picker.fields()[1].focus());
    for (const digit of minutes) picker.key(digit);
    picker.leave();
  };
  // the phone sheet's minutes field, typed and left
  const sheetMinutes = (start: string, minutes: string) => {
    const Sheet = () => {
      const [date, setDate] = useState(() => newDayjs(start));
      stored = date;
      return createElement(DatePickerPanel, { date, onChange: setDate, sheet: true });
    };
    const view = render(createElement(Sheet));
    const field = view.getByLabelText('Minutes') as HTMLInputElement;
    act(() => {
      fireEvent.focus(field);
    });
    act(() => {
      fireEvent.change(field, { target: { value: minutes } });
    });
    act(() => {
      fireEvent.blur(field);
    });
  };

  const cases = () => {
    it('keeps the second occurrence (GMT) when only the minutes change', () => {
      const picker = open('2027-10-31T01:35:00Z');
      expect(picker.box()).toBe('01 35');
      typeMinutes(picker, '40');
      expect(picker.queued()).toBe('31/10/2027 01:40');
      expect(instant()).toBe('2027-10-31 01:40');
      expect(picker.box()).toBe('01 40');
    });

    it('keeps the first occurrence (BST) when only the minutes change', () => {
      const picker = open('2027-10-31T00:35:00Z');
      expect(picker.box()).toBe('01 35');
      typeMinutes(picker, '40');
      expect(picker.queued()).toBe('31/10/2027 01:40');
      expect(instant()).toBe('2027-10-31 00:40');
    });

    it('keeps the second occurrence when the minutes change in the phone sheet', () => {
      sheetMinutes('2027-10-31T01:30:00Z', '35');
      expect(stored.format('DD/MM/YYYY HH:mm')).toBe('31/10/2027 01:35');
      expect(instant()).toBe('2027-10-31 01:35');
    });

    it('takes the earlier occurrence for a time moved into the repeated hour from BST, as before', () => {
      const picker = open('2027-10-31T00:30:00Z'); // 01:30 BST
      picker.focusHours();
      picker.arrow('ArrowDown');
      picker.arrow('ArrowUp');
      picker.leave();
      expect(picker.queued()).toBe('31/10/2027 01:30');
      expect(instant()).toBe('2027-10-31 00:30');
    });

    it('reads the time outside the repeated hour as before', () => {
      const picker = open('2027-10-31T01:35:00Z');
      picker.focusHours();
      picker.arrow('ArrowUp');
      picker.leave();
      expect(picker.queued()).toBe('31/10/2027 02:35');
      expect(instant()).toBe('2027-10-31 02:35');
    });
  };

  describe('with the owner in London and the browser on UTC', cases);

  // the browser's own time zone: the picker reads wall clocks with plain dayjs
  describe('with the browser in London', () => {
    beforeAll(() => {
      process.env.TZ = 'Europe/London';
      setUserTimezone('Europe/London');
    });
    afterAll(() => {
      process.env.TZ = 'UTC';
      setUserTimezone('Europe/London');
    });
    cases();
  });
});

// QA R07-003: a post on 14/01/2027 opened the desktop calendar on December
// 2026, the month of "today", and picking 15 there gave 15/12/2026
describe('desktop calendar month', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  // the editor's date button: the panel opens on a click and closes with Close
  const Editor = ({ start }: { start: string }) => {
    const [date, setDate] = useState(() => newDayjs(start));
    stored = date;
    return createElement(DatePicker, { date, onChange: setDate });
  };
  const button = (view: ReturnType<typeof render>, text: string, outside = false) =>
    view
      .getAllByText(text)
      .map((node) => node.closest('button')!)
      .find((node) => node && node.hasAttribute('data-outside') === outside)!;
  const click = (target: Element) =>
    act(() => {
      fireEvent.click(target);
    });
  const queued = () => stored.format('DD/MM/YYYY HH:mm');

  it("opens on the post's month, so picking 15 keeps the post in January", () => {
    const picker = open('2027-01-14 10:30:00');
    expect(document.body.textContent).toContain('January 2027');
    expect(document.body.textContent).not.toContain('December 2026');
    picker.pickDay('15');
    expect(picker.queued()).toBe('15/01/2027 10:30');
  });

  it("follows a day picked in the next month's cells, and reopens on it", () => {
    const view = render(createElement(Editor, { start: '2026-12-14 10:30:00' }));
    click(view.getByText('14/12/2026 10:30'));
    expect(view.getByText('December 2026')).toBeTruthy();
    // 1 January, drawn after 31 December in December's grid
    click(button(view, '1', true));
    expect(queued()).toBe('01/01/2027 10:30');
    expect(view.getByText('January 2027')).toBeTruthy();
    click(view.getByText('Close'));
    click(view.getByText('01/01/2027 10:30'));
    expect(view.getByText('January 2027')).toBeTruthy();
    click(button(view, '15'));
    expect(queued()).toBe('15/01/2027 10:30');
  });

  // the header's previous and next month buttons are the ones without text
  const arrows = (view: ReturnType<typeof render>) =>
    Array.from(view.container.querySelectorAll('button')).filter((node) => !node.textContent);

  // QA round 8: with a January post, Previous month then a trailing 2 of
  // January in December's grid set 02/01/2027 but left the heading on December
  it("follows a day picked in the next month's cells after the arrows left the post's month", () => {
    const view = render(createElement(Editor, { start: '2027-01-14 10:30:00' }));
    click(view.getByText('14/01/2027 10:30'));
    click(arrows(view)[0]);
    expect(view.getByText('December 2026')).toBeTruthy();
    click(button(view, '2', true));
    expect(queued()).toBe('02/01/2027 10:30');
    expect(view.getByText('January 2027')).toBeTruthy();
    expect(view.queryByText('December 2026')).toBeNull();
  });

  // Mantine kept its month selector on the year it was first drawn in
  it('offers the followed year in the month selector', () => {
    const view = render(createElement(Editor, { start: '2026-12-14 10:30:00' }));
    click(view.getByText('14/12/2026 10:30'));
    // a click focuses the day first, as in a browser
    const first = button(view, '1', true);
    act(() => first.focus());
    click(first);
    expect(queued()).toBe('01/01/2027 10:30');
    // the selected day keeps focus after the calendar moved into 2027
    expect(document.activeElement).toBe(button(view, '1'));
    click(view.getByText('January 2027'));
    expect(view.getByText('2027')).toBeTruthy();
    click(view.getByText('Mar'));
    expect(view.getByText('March 2027')).toBeTruthy();
    click(button(view, '3'));
    expect(queued()).toBe('03/03/2027 10:30');
  });

  it('keeps focus on the arrow and offers the new year after the arrows cross a year', () => {
    const view = render(createElement(Editor, { start: '2027-01-14 10:30:00' }));
    click(view.getByText('14/01/2027 10:30'));
    const previous = arrows(view)[0];
    act(() => previous.focus());
    click(previous);
    expect(view.getByText('December 2026')).toBeTruthy();
    expect(document.activeElement).toBe(arrows(view)[0]);
    click(view.getByText('December 2026'));
    expect(view.getByText('2026')).toBeTruthy();
    click(view.getByText('Nov'));
    expect(view.getByText('November 2026')).toBeTruthy();
  });

  it('still moves freely with the arrows, and a time change keeps the month shown', () => {
    const picker = open('2027-01-14 10:30:00');
    picker.showMonth('March 2027');
    picker.focusHours();
    picker.key('1');
    picker.key('1');
    picker.leave();
    expect(picker.queued()).toBe('14/01/2027 11:30');
    expect(document.body.textContent).toContain('March 2027');
    picker.pickDay('2');
    expect(picker.queued()).toBe('02/03/2027 11:30');
    expect(document.body.textContent).toContain('March 2027');
  });
});
