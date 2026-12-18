// @vitest-environment jsdom
// OURS (2026-12-15): run the real consent hooks across a late sign-in return.
import { createElement } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ConsentPage } from './consent.page';

const resource = 'https://app.invalid/api/connector';
const request = vi.hoisted(() => vi.fn());
const current = vi.hoisted(() => ({ client: 'sample' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams({ client_id: current.client, response_type: 'code', resource }),
}));
vi.mock('@gitroom/frontend/components/new-layout/logo', () => ({ Logo: (): null => null }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));

it('opens a fresh review after login and ignores an older pending status for the same business', async () => {
  const status = (initial: string) => Response.json({
    on: true, workspace: { id: 'business', name: 'Example' },
    consent: { account: initial + '…@example.invalid', check: initial.repeat(64), revision: 'd'.repeat(64) },
  });
  let finish!: (res: Response) => void;
  const old = new Promise<Response>(resolve => { finish = resolve; });
  const load = vi.fn().mockReturnValueOnce(old).mockImplementation(async () => status('b'));
  request.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path.startsWith('/oauth/authorize?')) {
      return Response.json({ app: { name: 'Assistant' }, connector: { resource, scope: 'mcp:read' } });
    }
    if (path.startsWith('/ours/connector/status?consent=2&client_id=sample&') && options?.cache === 'no-store') return load();
    if (path === '/oauth/authorize' && options?.method === 'POST') return Response.json({ redirect: '#approved' });
    throw new Error('Unexpected request');
  });
  const store = vi.spyOn(Storage.prototype, 'setItem');
  const page = render(createElement(ConsentPage, { logged: true }));
  try {
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    page.rerender(createElement(ConsentPage, { logged: false }));
    page.rerender(createElement(ConsentPage, { logged: true }));
    await screen.findByText('b…@example.invalid');
    await act(async () => { finish(status('a')); });
    expect(screen.queryByText('a…@example.invalid')).toBeNull();
    fireEvent.click(screen.getByTestId('consent-allow'));
    await waitFor(() => expect(window.location.hash).toBe('#approved'));
    const posts = request.mock.calls.filter(([, opts]) => opts?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0][1].body)).toMatchObject({
      organization_id: 'business', action: 'approve',
      kanosena_connector: { resource, scope: 'mcp:read', allowWrite: false, consentCheck: 'b'.repeat(64) },
    });
    expect(load).toHaveBeenCalledTimes(3);
    expect(request.mock.calls.every(([path]) => !path.includes('b'.repeat(64)))).toBe(true);
    expect(store).not.toHaveBeenCalled();
  } finally {
    page.unmount();
    store.mockRestore();
    window.location.hash = '';
  }
});


it('starts read-only when another client opens in the same signed-in page', async () => {
  current.client = 'first';
  request.mockReset().mockImplementation(async (path: string, options?: RequestInit) => {
    const params = new URL(path, 'https://app.invalid').searchParams;
    const client = params.get('client_id');
    if (path.startsWith('/oauth/authorize?')) {
      return Response.json({ app: { name: client }, connector: { resource, scope: 'mcp:read mcp:write' } });
    }
    if (path.startsWith('/ours/connector/status?') && options?.cache === 'no-store') {
      return Response.json({
        on: true, workspace: { id: 'business', name: 'Example' }, draftSave: true, draftDelete: true, mediaImport: true,
        consent: { account: 'o…@example.invalid', check: (client === 'first' ? 'a' : 'b').repeat(64), revision: 'c'.repeat(64) },
      });
    }
    if (options?.method === 'POST') return Response.json({ redirect: '#second' });
    throw new Error('Unexpected request');
  });
  const page = render(createElement(ConsentPage, { logged: true }));
  try {
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('checkbox', { name: /Permanently delete/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Import pictures/ }));
    current.client = 'second';
    page.rerender(createElement(ConsentPage, { logged: true }));
    await screen.findByText('second');
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByTestId('consent-allow'));
    await waitFor(() => expect(window.location.hash).toBe('#second'));
    const posts = request.mock.calls.filter(([, opts]) => opts?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0][1].body)).toMatchObject({
      client_id: 'second', kanosena_connector: {
        allowWrite: false, allowImport: false, allowDelete: false, consentCheck: 'b'.repeat(64),
      },
    });
  } finally {
    page.unmount();
    current.client = 'sample';
    window.location.hash = '';
  }
});
