// @vitest-environment jsdom
// OURS (2026-12-21): short labels in the 64px menu rail, full page names in the header.
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TopMenu } from '@gitroom/frontend/components/layout/top.menu';
import { Title } from '@gitroom/frontend/components/layout/title';

const state = { path: '/launches' };
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => state.path,
}));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, label: string) => label,
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ orgId: 'test', role: 'USER' }),
}));
vi.mock('@gitroom/react/helpers/variable.context', () => ({ useVariables: () => ({ isGeneral: true }) }));
vi.mock('@gitroom/frontend/ours/connector/connector.hooks', () => ({
  useConnectorStatus: () => ({ data: { on: true } }),
}));

const postResults = vi.hoisted(() => ({ on: false }));
vi.mock('@gitroom/frontend/ours/post-results/post.results.hooks', () => ({
  usePostResultsStatus: () => ({ data: postResults }),
}));

const features = vi.hoisted(() => ({ value: undefined as { weeklyPosts: boolean } | undefined, error: undefined as Error | undefined }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({
  usePlanFeatures: () => ({ data: features.value, error: features.error }),
}));

beforeEach(() => {
  postResults.on = false;
  features.value = { weeklyPosts: true };
  features.error = undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

it('labels our menu entries short enough for the rail, once each', () => {
  vi.stubEnv('NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS', 'false');
  render(createElement(TopMenu));
  const links = screen.getAllByRole('link');
  expect(links.map((link) => [link.getAttribute('href'), link.textContent, link.getAttribute('title')])).toEqual([
    ['/launches', 'Calendar', 'Calendar'],
    ['/media', 'Media', 'Media'],
    ['/plan', 'Plan', 'Plan'],
    ['/business-profile', 'Business', 'Business'],
    ['/captions', 'Weekly posts', 'Weekly posts'],
    ['/results', 'What worked', 'What worked'],
    ['/connect-claude', 'AI assistants', 'AI assistants'],
    ['/settings', 'Settings', 'Settings'],
  ]);
});

it.each([
  ['/business-profile', 'Business profile'],
  ['/plan', 'Plan and usage'],
  ['/captions', 'Weekly posts'],
  ['/results', 'What worked'],
  ['/post-results', 'How your posts did'],
  ['/connect-claude', 'AI assistants'],
])('keeps the full page name in the header on %s', (path, title) => {
  state.path = path;
  render(createElement(Title));
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
});

// OURS (2026-12-23): Standard covers scheduling the owner's own posts
it.each([
  ['a plan without them', { weeklyPosts: false }],
  ['a plan not known yet', undefined],
])('leaves weekly posts and their results out of the menu on %s, but still names the pages', (_name, value) => {
  features.value = value;
  render(createElement(TopMenu));
  const paths = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
  expect(paths).toContain('/plan');
  expect(paths).not.toContain('/captions');
  expect(paths).not.toContain('/results');
  cleanup();
  for (const [path, title] of [['/captions', 'Weekly posts'], ['/results', 'What worked']]) {
    state.path = path;
    render(createElement(Title));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
    cleanup();
  }
});

it('keeps them in the menu when the plan could not be read', () => {
  features.value = undefined;
  features.error = new Error('load failed');
  render(createElement(TopMenu));
  const paths = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
  expect(paths).toContain('/captions');
  expect(paths).toContain('/results');
});

// OURS (2026-12-27): one entry for results, on every plan; "What worked" is a tab on it
it.each([
  ['with weekly posts', { weeklyPosts: true }],
  ['without them', { weeklyPosts: false }],
])('has one results entry once every post is counted, on a plan %s', (_name, value) => {
  postResults.on = true;
  features.value = value;
  render(createElement(TopMenu));
  const links = screen.getAllByRole('link').map((link) => [link.getAttribute('href'), link.textContent]);
  expect(links).toContainEqual(['/post-results', 'Results']);
  expect(links.map(([path]) => path)).not.toContain('/results');
  cleanup();
  state.path = '/results';
  render(createElement(Title));
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What worked');
});
