// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const calendar = vi.hoisted(() => ({ now: {} as Record<string, unknown> }));
vi.mock('@gitroom/frontend/components/launches/calendar.context', () => ({ useCalendar: () => calendar.now }));

import { WeekMorning, openingHour } from './week.morning';

afterEach(cleanup);

describe('where Week opens', () => {
  it('opens on the morning', () => {
    expect(openingHour([])).toBe(7);
    expect(openingHour([9, 17])).toBe(7);
  });

  it('opens earlier for a week with an earlier post', () => {
    expect(openingHour([12, 5])).toBe(5);
    expect(openingHour([0])).toBe(0);
  });
});

// The grid as Week draws it: a 62px header row, then 24 rows of 70px, eight across.
describe('WeekMorning', () => {
  const week = () => {
    const cells = Array.from({ length: 8 + 24 * 8 }, (_, i) =>
      h('div', { key: i, ref: (cell: HTMLDivElement | null) => {
        if (!cell) return;
        const row = Math.floor(i / 8);
        Object.defineProperty(cell, 'offsetTop', { configurable: true, value: row ? 66 + (row - 1) * 70 : 0 });
        Object.defineProperty(cell, 'offsetHeight', { configurable: true, value: row ? 66 : 62 });
      } })
    );
    const draw = (startDate: string, loading: boolean, hours: number[] = []) => {
      const posts = hours.map((hour) => ({ hour }));
      calendar.now = { startDate, loading, posts, postDates: new Map(posts.map((p) => [p, { hour: () => p.hour }])) };
      return h('div', { id: 'grid' }, ...cells, h(WeekMorning, { key: 'mark' }));
    };
    const view = render(draw('2026-12-21', true));
    const grid = document.getElementById('grid')!;
    return { grid, show: (...args: Parameters<typeof draw>) => view.rerender(draw(...args)) };
  };
  const at = (hour: number) => hour * 70;
  const scroll = (grid: HTMLElement, to: number) => {
    fireEvent.wheel(grid);
    grid.scrollTop = to;
  };

  it('waits for the week to load, then opens on the morning', () => {
    const { grid, show } = week();
    expect(grid.scrollTop).toBe(0);
    show('2026-12-21', false);
    expect(grid.scrollTop).toBe(at(7));
  });

  it("opens on an early post, though the posts arrive a render after loading ends", () => {
    const { grid, show } = week();
    show('2026-12-21', false);
    show('2026-12-21', false, [5, 12]);
    expect(grid.scrollTop).toBe(at(5));
  });

  it('stays put when the same week changes later', () => {
    const { grid, show } = week();
    show('2026-12-21', false);
    show('2026-12-21', false, [9]);
    scroll(grid, at(14));
    show('2026-12-21', false, [9, 3]);
    expect(grid.scrollTop).toBe(at(14));
  });

  it('opens each other week afresh', () => {
    const { grid, show } = week();
    show('2026-12-21', false, [9]);
    scroll(grid, at(14));
    show('2026-12-28', true);
    show('2026-12-28', false);
    show('2026-12-28', false, [6]);
    expect(grid.scrollTop).toBe(at(6));
  });

  it('leaves an owner who scrolled while it loaded where they are', () => {
    const { grid, show } = week();
    scroll(grid, at(14));
    show('2026-12-21', false);
    show('2026-12-21', false, [5]);
    expect(grid.scrollTop).toBe(at(14));
  });

  it('leaves an owner who scrolled while another week loaded where they are', () => {
    const { grid, show } = week();
    show('2026-12-21', false, [9]);
    show('2026-12-28', true);
    scroll(grid, at(14));
    show('2026-12-28', false);
    show('2026-12-28', false, [5]);
    expect(grid.scrollTop).toBe(at(14));
  });

  it('leaves an owner who scrolled an empty week where they are when its first post arrives', () => {
    const { grid, show } = week();
    show('2026-12-21', false);
    scroll(grid, at(14));
    show('2026-12-21', false, [5]);
    expect(grid.scrollTop).toBe(at(14));
  });

  it('opens a week that is ready at once, wherever the last one was left', () => {
    const { grid, show } = week();
    show('2026-12-21', false, [9]);
    scroll(grid, at(14));
    show('2026-12-28', false, [6]);
    expect(grid.scrollTop).toBe(at(6));
  });

  it('still opens on an early post after the browser itself moves the grid', () => {
    const { grid, show } = week();
    show('2026-12-21', false);
    grid.scrollTop = at(7) + 40;
    show('2026-12-21', false, [5]);
    expect(grid.scrollTop).toBe(at(5));
  });
});
