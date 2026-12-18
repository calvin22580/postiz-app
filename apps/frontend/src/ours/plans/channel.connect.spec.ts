// @vitest-environment jsdom
// OURS: exercise the ordinary OAuth button even without the layout interceptor.
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AddProviderComponent } from '@gitroom/frontend/components/launches/add.provider.component';

const ui = vi.hoisted(() => ({ fetch: vi.fn(), copy: vi.fn(), show: vi.fn(), closeAll: vi.fn() }));
vi.mock('copy-to-clipboard', () => ({ default: ui.copy }));
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => ui }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => ui.fetch }));
vi.mock('@gitroom/react/helpers/variable.context', () => ({ useVariables: () => ({}) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ui }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_: string, s: string) => s }));
vi.mock('@gitroom/frontend/components/ui/platform.icon.component', () => ({ PlatformIcon: (): null => null }));
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('@gitroom/frontend/components/launches/helpers/top.title.component', () => ({}));
vi.mock('@gitroom/react/form/input', () => ({}));
vi.mock('@gitroom/react/form/button', () => ({}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); });

const url = 'https://example.invalid/oauth?state=fixture';
function click(invite: boolean) {
  render(createElement(AddProviderComponent, {
    invite, isMobile: true, article: [],
    social: [{ identifier: 'example', name: 'Example', isExternal: false, isWeb3: false }],
  }));
  fireEvent.click(screen.getByText('Example'));
}

it.each([true, false])('rejects a failed or malformed connection link (invite %s)', async invite => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  for (const response of [
    Response.json({ url }, { status: 503 }), Response.json({}, { status: 403 }),
    Response.json({ err: true, url }), Response.json({}), Response.json({ url: 'javascript:void(0)' }),
    Response.json({ url: '/undefined' }), Response.json({ url: 'https://user@example.invalid/' }),
    Response.json({ url: 'http://example.invalid/' }), new Response('gateway error'), null,
  ]) {
    if (response) ui.fetch.mockResolvedValueOnce(response);
    else ui.fetch.mockRejectedValueOnce(new Error('offline'));
    click(invite);
    await waitFor(() => expect(ui.show).toHaveBeenCalledWith(expect.any(String), 'warning'));
    expect(ui.show).toHaveBeenCalledOnce();
    expect(ui.copy).not.toHaveBeenCalled();
    expect(ui.closeAll).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    ui.show.mockClear();
    cleanup();
  }
});

it.each([true, false])('uses a successful connection link (invite %s)', async invite => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  ui.copy.mockReturnValue(true);
  ui.fetch.mockResolvedValueOnce(Response.json({ url }));
  click(invite);
  if (invite) {
    await waitFor(() => expect(ui.copy).toHaveBeenCalledWith(url));
    expect(ui.show).toHaveBeenCalledWith(expect.any(String), 'success');
    expect(open).not.toHaveBeenCalled();
  } else {
    await waitFor(() => expect(open).toHaveBeenCalledWith(url, '_blank'));
    expect(ui.copy).not.toHaveBeenCalled();
  }
});

it('does not claim an invite was copied if the clipboard refused the connection link', async () => {
  ui.copy.mockReturnValue(false);
  ui.fetch.mockResolvedValueOnce(Response.json({ url }));
  click(true);
  await waitFor(() => expect(ui.show).toHaveBeenCalledWith(expect.any(String), 'warning'));
  expect(ui.closeAll).not.toHaveBeenCalled();
  expect(ui.show).toHaveBeenCalledOnce();
});
