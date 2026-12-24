import { describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/frontend/components/launches/calendar.context', () => ({ useCalendar: vi.fn() }));

import { openingHour } from './week.morning';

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
