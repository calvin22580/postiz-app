// @vitest-environment jsdom
// OURS (2026-12-23): "What worked" on a plan with and without weekly posts.
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ResultsPage } from '@gitroom/frontend/ours/results/results.page';

const features = vi.hoisted(() => ({ value: { weeklyPosts: true } }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({ usePlanFeatures: () => ({ data: features.value }) }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ orgId: 'org-1' }) }));
vi.mock('@gitroom/frontend/ours/search/search.section', () => ({ SearchSection: (): null => null }));
vi.mock('@gitroom/frontend/ours/captions/caption.card', () => ({ PLATFORMS: {} }));
vi.mock('@gitroom/frontend/ours/results/results.hooks', () => ({
  usePostResults: () => ({ data: { approvedPosts: 0, measuredPosts: 0, simulatedLeftOut: 0 } }),
}));

afterEach(cleanup);

it.each([
  [true, 'results-empty', '/captions'],
  [false, 'results-not-covered', '/launches'],
])('with weekly posts covered = %s, an empty page leads somewhere useful', (weeklyPosts, card, href) => {
  features.value = { weeklyPosts };
  render(createElement(ResultsPage));
  expect(screen.getByTestId(card)).toBeTruthy();
  expect(screen.getByRole('link').getAttribute('href')).toBe(href);
});
