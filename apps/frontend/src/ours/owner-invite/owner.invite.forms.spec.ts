// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import OwnerPage from '@gitroom/frontend/app/(app)/auth/owner/page';
import AdminPage from '@gitroom/frontend/app/(app)/(site)/admin/owner-invite/page';

const mock = vi.hoisted(() => ({ fetch: vi.fn(), replace: vi.fn(), user: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: mock.user }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mock.replace }),
  notFound: () => { throw new Error('unavailable'); },
}));

let view: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubEnv('OURS_OWNER_INVITE', 'true');
  vi.stubEnv('DISABLE_REGISTRATION', 'true');
  view = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(() => {
  act(() => view.unmount());
  document.body.replaceChildren();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('hides both pages unless the pilot is on and public registration is closed', () => {
  for (const flag of ['OURS_OWNER_INVITE', 'DISABLE_REGISTRATION']) {
    vi.stubEnv(flag, undefined);
    expect(OwnerPage).toThrow('unavailable');
    expect(AdminPage).toThrow('unavailable');
    vi.stubEnv(flag, 'true');
  }
});

it('posts the four owner fields, clears stale team redirects and goes to verification', async () => {
  act(() => view.render(createElement(OwnerPage)));
  const form = document.querySelector('form')!;
  expect(form.method).toBe('post');
  const values = { code: '0'.repeat(64), email: crypto.randomUUID() + '@example.invalid',
    company: 'Test business', password: crypto.randomUUID() };
  for (const [key, value] of Object.entries(values)) {
    (form.elements.namedItem(key) as HTMLInputElement).value = value;
  }
  const removeItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem: () => location.origin + '/?org=other', removeItem });
  mock.fetch.mockResolvedValue({ ok: true, json: async () => ({ activate: true }) });
  await act(async () => { form.requestSubmit(); });
  expect(mock.fetch.mock.calls[0][0]).toBe('/auth/owner-invite');
  expect(mock.fetch.mock.calls[0][1].method).toBe('POST');
  expect(mock.fetch.mock.calls[0][1].body === JSON.stringify(values)).toBe(true);
  expect(mock.replace).toHaveBeenCalledWith('/auth/activate');
  expect(removeItem).toHaveBeenCalledWith('returnUrl');
  expect(form.querySelector('input')!.value).toBe('');
});

it('hides controls during impersonation and revokes without resending the code', async () => {
  mock.user.mockReturnValue({ isSuperAdmin: true, impersonate: true });
  act(() => view.render(createElement(AdminPage)));
  expect(document.querySelector('form')).toBeNull();
  mock.user.mockReturnValue({ isSuperAdmin: true });
  act(() => view.render(createElement(AdminPage)));
  const form = document.querySelector('form')!;
  form.querySelector('input')!.value = crypto.randomUUID() + '@example.invalid';
  mock.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ code: 'mock' }) });
  await act(async () => { form.querySelector('button')!.click(); });
  expect(form.querySelector('code')).toBeTruthy();
  mock.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ revoked: true }) });
  await act(async () => { form.querySelector<HTMLButtonElement>('#revoke')!.click(); });
  expect(mock.fetch.mock.calls[1]).toEqual(['/ours/owner-invite/revoke', { method: 'POST', body: '{}' }]);
  expect(form.querySelector('code')).toBeNull();
});
