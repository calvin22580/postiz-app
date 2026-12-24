// @vitest-environment jsdom
// OURS: what "What we've learned" says about the month already written, once
// the owner has told us when they are closed. Offline render checks only.
import { createElement, type ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LearningOn } from '@gitroom/frontend/ours/learning/learning.hooks';

vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return { default: ({ href, children }: { href: string; children: ReactNode }) => h('a', { href }, children) };
});

import { MonthChecked } from '@gitroom/frontend/ours/learning/learning.section';

afterEach(cleanup);

const says = (status: NonNullable<LearningOn['month']>['status'], posts = 0) => {
  cleanup();
  render(createElement(MonthChecked, { month: { status, posts } }));
  expect(screen.getByRole('link', { name: 'Look at your month' }).getAttribute('href')).toBe('/month');
  return screen.getByTestId('learning-month').textContent;
};

describe('the month, checked against when they are closed', () => {
  it('says that it is being checked, or that it could not be', () => {
    expect(says('checking')).toContain('We’re checking your month of posts');
    expect(says('unchecked')).toContain('please look through it yourself');
  });

  it('never says a post is held while it is still going out', () => {
    expect(says('changed', 1)).toContain('1 post in your month doesn’t fit with when you’re closed. It won’t go out until you’ve had a look.');
    expect(says('changed', 2)).toContain('2 posts in your month don’t fit with when you’re closed. None of them will go out until you’ve had a look.');
    expect(says('going-out', 1)).toContain('is still going out: we couldn’t take it off your calendar.');
    expect(says('going-out', 3)).toContain('are still going out: we couldn’t take them off your calendar.');
  });

  it('points at posts left off for a closure they have taken back', () => {
    expect(says('left-off', 1)).toContain('1 post we took off your calendar, because you were going to be closed, is still off it.');
    expect(says('left-off', 2)).toContain('you can put them back.');
  });
});
