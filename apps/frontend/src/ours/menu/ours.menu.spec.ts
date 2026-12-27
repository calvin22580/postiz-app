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

const features = vi.hoisted(() => ({ value: undefined as { weeklyPosts: boolean; photos?: boolean } | undefined, error: undefined as Error | undefined }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({
  usePlanFeatures: () => ({ data: features.value, error: features.error }),
}));

beforeEach(() => {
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
  ['/photos', 'Photos'],
  ['/captions', 'Weekly posts'],
  ['/results', 'What worked'],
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

it('shows Photos on every plan, once they are known to be switched on', () => {
  features.value = { weeklyPosts: false, photos: true };
  render(createElement(TopMenu));
  expect(screen.getAllByRole('link').map((link) => link.textContent).slice(3, 5)).toEqual(['Business', 'Photos']);
  cleanup();
  for (const [value, error] of [[{ weeklyPosts: true, photos: false }, undefined], [undefined, new Error('down')]] as const) {
    Object.assign(features, { value, error });
    render(createElement(TopMenu));
    expect(screen.queryByText('Photos')).toBeNull();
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
