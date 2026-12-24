// @vitest-environment jsdom
// OURS (2026-12-24): QA R27-003, an empty Day on a phone or tablet was a date
// above a blank area.
import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DayEmpty, dayEmptyText } from './day.empty';

const plan = vi.hoisted(() => ({ status: undefined as string | undefined }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'org-1' }) }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({
  usePlanOverview: () => ({ data: plan.status ? { plan: { status: plan.status } } : undefined }),
}));

afterEach(() => {
  cleanup();
  plan.status = undefined;
});

describe('an empty Day', () => {
  it('points to Plan and usage first when there is no plan', () => {
    plan.status = 'ended';
    render(h(DayEmpty, { channels: 0 }));
    expect(screen.getByTestId('day-empty').textContent).toContain('start your free trial on Plan and usage, then add a channel');
    expect(screen.getByRole('link', { name: 'Open Plan and usage' }).getAttribute('href')).toBe('/plan');
  });

  it('points to Add Channel on a plan with no channel yet, and links nowhere', () => {
    plan.status = 'trial';
    render(h(DayEmpty, { channels: 0 }));
    expect(screen.getByTestId('day-empty').textContent).toBe(dayEmptyText(false, 0));
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('says only that the day is empty once a channel is connected', () => {
    expect(dayEmptyText(false, 2)).toBe('Nothing is scheduled for this day.');
    expect(dayEmptyText(true, 2)).toContain('Plan and usage');
  });
});
