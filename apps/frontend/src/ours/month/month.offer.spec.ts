// @vitest-environment jsdom
// OURS: who is told in "Your first week" that a month of posts can be written.
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ on: true, month: vi.fn() }));
vi.mock('@gitroom/react/helpers/variable.context', () => ({ useVariables: () => ({ handsOffMonth: mocks.on }) }));
vi.mock('@gitroom/frontend/ours/month/month.hooks', () => ({ useMonth: mocks.month }));
vi.mock('@gitroom/frontend/ours/first-week/first.week.prompt', () => ({ focusRing: '' }));

import { MonthOffer } from '@gitroom/frontend/ours/month/month.offer';

const none = { enabled: true, month: null as unknown, afterTrial: false, next: { canWrite: true } };

describe('a month of posts in "Your first week"', () => {
  beforeEach(() => {
    mocks.on = true;
    mocks.month.mockReset().mockReturnValue({ data: none });
  });
  afterEach(cleanup);

  it('leads to Your month', () => {
    render(createElement(MonthOffer));
    expect(screen.getByRole('link', { name: 'See Your month' }).getAttribute('href')).toBe('/month');
    expect(screen.getByTestId('first-week-month').textContent).toContain('Nothing goes out until you approve it.');
  });

  it.each([
    ['there is one already', { ...none, month: { id: 'm1' } }],
    ['a trial doesn’t come with one', { ...none, afterTrial: true }],
    ['one can’t be written', { ...none, next: { canWrite: false } }],
    ['it is off', { ...none, enabled: false }],
    ['it hasn’t loaded', undefined],
  ])('says nothing when %s', (_name, data) => {
    mocks.month.mockReturnValue({ data });
    render(createElement(MonthOffer));
    expect(screen.queryByTestId('first-week-month')).toBeNull();
  });

  it('asks for nothing while the month is switched off', () => {
    mocks.on = false;
    render(createElement(MonthOffer));
    expect(mocks.month).toHaveBeenCalledWith(false);
    expect(screen.queryByTestId('first-week-month')).toBeNull();
  });
});
