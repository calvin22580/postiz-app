// @vitest-environment jsdom
// OURS (2026-12-16): exercise the actual Calendar onboarding and menu offline.
import { createElement } from 'react';
import { SWRConfig } from 'swr';
import { ModalManager } from '@gitroom/frontend/components/layout/new-modal';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Onboarding } from '@gitroom/frontend/components/onboarding/onboarding';
import { TopMenu } from '@gitroom/frontend/components/layout/top.menu';

const router = { push: vi.fn() };
const request = vi.fn();
const state = { connector: false, orgId: 'test' };
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/launches',
  useSearchParams: () => new URLSearchParams('onboarding=true'),
}));
vi.mock('@gitroom/react/form/button', () => ({ Button: (): null => null }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, label: string) => label,
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ orgId: state.orgId, role: 'USER' }),
}));
vi.mock('@gitroom/react/helpers/variable.context', () => ({ useVariables: () => ({ isGeneral: true }) }));
vi.mock('@gitroom/frontend/ours/connector/connector.hooks', () => ({
  useConnectorStatus: () => ({ data: { on: state.connector } }),
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({ usePlanFeatures: () => ({ data: { weeklyPosts: true } }) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: vi.fn() }));
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('@gitroom/react/helpers/safe.image', () => ({ default: (): null => null }));
vi.mock('@gitroom/frontend/components/ui/platform.icon.component', () => ({
  isBrandMark: () => false, PlatformIcon: (): null => null,
}));
vi.mock('@gitroom/frontend/components/public-api/public.component', () => ({ mcpClients: [], localCliSteps: [] }));
vi.mock('@gitroom/frontend/components/public-api/mcp.client.icons', () => ({ McpClientIcon: (): null => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  state.orgId = 'test';
});

it.each([false, true])('finishes on Calendar exactly once (connected = %s)', async (connected) => {
  vi.stubEnv('NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS', 'false');
  request.mockImplementation(async (path: string) => {
    if (path === '/integrations/list') {
      return Response.json({ integrations: connected ? [{ id: '1', identifier: 'facebook', name: 'Finch' }] : [] });
    }
    if (path === '/integrations/available') {
      return Response.json({ social: [{ identifier: 'facebook', name: 'Facebook Page' }], article: [] });
    }
    throw new Error('Unexpected path ' + path);
  });
  render(createElement(SWRConfig, { value: { provider: () => new Map() } },
    createElement(ModalManager, { children: createElement(Onboarding) })
  ));
  expect(await screen.findByText('Facebook Page')).toBeTruthy();
  if (connected) expect(await screen.findByText('Finch')).toBeTruthy();
  expect(request).toHaveBeenCalledWith('/integrations/available');
  expect(request).not.toHaveBeenCalledWith('/integrations');
  const proceed = () => fireEvent.click(screen.getByRole('button', {
    name: connected ? 'Continue' : 'Continue without channels',
  }));
  proceed();
  const steps = screen.getByTestId('onboarding-next-steps');
  expect(steps.textContent).toMatch(/Add Channel.*supported account.*Create Post.*Schedule/);
  expect(steps.textContent).not.toMatch(/profile|weekly/i);
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(router.push).not.toHaveBeenCalled();
  proceed();
  fireEvent.click(screen.getByRole('button', { name: 'Open Calendar' }));
  expect(screen.queryByTestId('onboarding-next-steps')).toBeNull();
  expect(document.body.classList.contains('overflow-hidden')).toBe(false);
  expect(router.push.mock.calls).toEqual([['/launches']]);
});

it.each([false, true])('keeps optional tools after Calendar and Media (assistant = %s)', (on) => {
  vi.stubEnv('NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS', 'false');
  state.connector = on;
  render(createElement(TopMenu));
  const links = screen.getAllByRole('link');
  expect(links[0].textContent).toBe('Calendar');
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '/launches', '/media', '/plan', '/business-profile', '/captions', '/results',
    ...(on ? ['/connect-claude'] : []), '/settings',
  ]);
});

it('does not expose the workspace menu without an organisation', () => {
  state.orgId = '';
  render(createElement(TopMenu));
  expect(screen.queryByRole('link', { name: 'Calendar' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Weekly posts' })).toBeNull();
});
