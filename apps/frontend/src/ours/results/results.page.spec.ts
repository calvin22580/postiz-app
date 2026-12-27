// @vitest-environment jsdom
// OURS (2026-12-23): "What worked" on a plan with and without weekly posts.
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ResultsPage } from '@gitroom/frontend/ours/results/results.page';

const features = vi.hoisted(() => ({ value: undefined as { weeklyPosts: boolean } | undefined, error: undefined as Error | undefined }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({ usePlanFeatures: () => ({ data: features.value, error: features.error }) }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'org-1' }) }));
vi.mock('@gitroom/frontend/ours/search/search.section', () => ({ SearchSection: (): null => null }));
vi.mock('@gitroom/frontend/ours/captions/caption.card', () => ({ PLATFORMS: {} }));
vi.mock('@gitroom/frontend/ours/post-results/post.results.hooks', () => ({ usePostResultsStatus: () => ({ data: { on: false } }) }));
vi.mock('@gitroom/frontend/ours/results/results.hooks', () => ({
  usePostResults: () => ({ data: { approvedPosts: 0, measuredPosts: 0, simulatedLeftOut: 0 } }),
}));

afterEach(cleanup);

it('offers nothing until the plan is known, and hides nothing when that fails', () => {
  features.value = undefined;
  const view = render(createElement(ResultsPage));
  expect(screen.queryByRole('link')).toBeNull();
  features.error = new Error('load failed');
  view.rerender(createElement(ResultsPage));
  expect(screen.getByTestId('results-empty')).toBeTruthy();
  features.error = undefined;
});

it.each([
  [true, 'results-empty', '/captions'],
  [false, 'results-not-covered', '/launches'],
])('with weekly posts covered = %s, an empty page leads somewhere useful', (weeklyPosts, card, href) => {
  features.value = { weeklyPosts };
  render(createElement(ResultsPage));
  expect(screen.getByTestId(card)).toBeTruthy();
  expect(screen.getByRole('link').getAttribute('href')).toBe(href);
});
