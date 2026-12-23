// @vitest-environment jsdom
// OURS (2026-12-21): short labels in the 64px menu rail, full page names in the header.
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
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
vi.mock('@gitroom/react/helpers/variable.context', () => ({ useVariables: () => ({ isGeneral: true, handsOffMonth: true }) }));
vi.mock('@gitroom/frontend/ours/connector/connector.hooks', () => ({
  useConnectorStatus: () => ({ data: { on: true } }),
}));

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
    ['/month', 'Your month', 'Your month'],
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
  ['/connect-claude', 'AI assistants'],
])('keeps the full page name in the header on %s', (path, title) => {
  state.path = path;
  render(createElement(Title));
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
});
