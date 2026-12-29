// @vitest-environment jsdom
// OURS: render both entry points with the real SWR cache and no network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import DeleteAccount, { useConfirmDeleteAccount } from '@gitroom/frontend/components/settings/delete-account.component';
import { DeletionBillingHelp, readDeletionInfo } from '@gitroom/frontend/ours/account/deletion.billing';

const { request, confirm, toast } = vi.hoisted(() => ({ request: vi.fn(), confirm: vi.fn(), toast: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: confirm }));
vi.mock('@gitroom/react/helpers/variable.context', () => ({ useVariables: () => ({ isSecured: true }) }));
vi.mock('@gitroom/frontend/components/layout/layout.context', () => ({ setCookie: vi.fn() }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: toast }) }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/frontend/components/ui/icons', () => ({ TrashIcon: (): null => null }));

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_LEGAL_CONTACT_EMAIL', undefined);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

const mount = (isLink = false) => render(createElement(
  SWRConfig, { value: { provider: () => new Map() } }, createElement(DeleteAccount, { isLink })
));
const allowed = () => Response.json({ hasSubscription: false, hasAdditionalMembers: true });
const blocked = () => Response.json({ deletionBlocked: 'subscription' }, { status: 409 });

describe('account deletion billing help', () => {
  it.each([false, true])('offers billing and immediate closure without submitting deletion (link: %s)', async (isLink) => {
    request.mockResolvedValueOnce(blocked()).mockResolvedValueOnce(allowed());
    mount(isLink);
    expect((await screen.findByRole('alert')).textContent).toContain('still has a subscription');
    expect(screen.getByText('Plan and usage').getAttribute('href')).toBe('/plan');
    expect(screen.getByText('support@kanosena.com').getAttribute('href')).toBe('mailto:support@kanosena.com');
    expect(screen.getByText(/request immediate account closure/)).toBeTruthy();
    expect(screen.queryByText('Delete Account')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    if (isLink) await screen.findByText('Delete Account');
    else await screen.findByRole('button', { name: 'Delete Account' });
    expect(request.mock.calls).toEqual([['/user/delete-account-info'], ['/user/delete-account-info']]);
    expect(confirm).not.toHaveBeenCalled();
  });

  // OURS (2026-12-28): the words said the business's posts and channels go too
  it('tells a team member that only their login goes', async () => {
    request.mockImplementation(async () => Response.json({ closesBusiness: false, hasSubscription: false, hasAdditionalMembers: false }));
    mount();
    expect(await screen.findByText('Only your login will be deleted. Your team keeps its posts and channels.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Account' }));
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0]).toMatch(/^Your login will be deleted\. Your team keeps/);
    cleanup();
    request.mockImplementation(async () => Response.json({ closesBusiness: true, hasSubscription: false, hasAdditionalMembers: false }));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Account' }));
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(confirm.mock.calls[1][0]).toMatch(/organizations, channels and posts will be deleted/);
  });

  it('offers the configured support address', async () => {
    process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL = 'billing-help@example.test';
    request.mockResolvedValueOnce(blocked());
    mount();
    await screen.findByRole('alert');
    expect(screen.getByText('billing-help@example.test').getAttribute('href')).toBe('mailto:billing-help@example.test');
    expect(screen.queryByText('support@kanosena.com')).toBeNull();
  });

  it('explains an unfinished payment, and never deletes from Check again', async () => {
    request
      .mockResolvedValueOnce(Response.json({ deletionBlocked: 'pending' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ deletionBlocked: 'pending' }, { status: 409 }));
    mount();
    expect((await screen.findByRole('alert')).textContent).toContain('hasn’t finished yet');
    expect(screen.getByText(/contact us and we’ll check it with you/)).toBeTruthy();
    // nothing is promised while the payment is still being checked
    expect(screen.queryByText(/nothing will be charged/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(request.mock.calls).toEqual([['/user/delete-account-info'], ['/user/delete-account-info']]);
    expect((await screen.findByRole('alert')).textContent).toContain('hasn’t finished yet');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('replaces a cached success on refresh failure, with no confirmation or POST', async () => {
    request.mockResolvedValueOnce(allowed()).mockRejectedValueOnce(new Error('offline'));
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Account' }));
    expect((await screen.findByRole('alert')).textContent).toContain('couldn’t check');
    expect(confirm).not.toHaveBeenCalled();
    expect(request.mock.calls).toEqual([['/user/delete-account-info'], ['/user/delete-account-info']]);
  });

  it.each([
    [409, 'subscription', 'still has a subscription'],
    [409, 'pending', 'hasn’t finished yet'],
    [409, 'owner', 'hasn’t activated their account yet'],
    [503, 'unverified', 'couldn’t check'],
  ] as const)('also shows help on a %s (%s) after confirmation', async (status, reason, message) => {
    const refusal = status === 409 ? Response.json({ deletionBlocked: reason }, { status }) : new Response('Unavailable', { status });
    request.mockResolvedValueOnce(allowed()).mockResolvedValueOnce(allowed()).mockResolvedValueOnce(refusal);
    confirm.mockResolvedValue(true);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Account' }));
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(confirm.mock.calls[0][0]).toContain('additional team members');
    expect(confirm.mock.calls[0][0]).not.toContain('cancelled');
    expect(request).toHaveBeenLastCalledWith('/user/delete-account', { method: 'POST' });
    expect(screen.queryByText('Delete Account')).toBeNull();
  });

  it('explains another owner who hasn’t activated their account yet', async () => {
    request.mockResolvedValueOnce(Response.json({ deletionBlocked: 'owner' }, { status: 409 }));
    mount();
    expect((await screen.findByRole('alert')).textContent).toContain('hasn’t activated their account yet');
    expect(screen.getByText('support@kanosena.com').getAttribute('href')).toBe('mailto:support@kanosena.com');
    expect(screen.queryByText('Delete Account')).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([null, false, 0, ''])(
    'treats a success naming an empty refusal (%j) as unchecked, with the configured support address',
    async (deletionBlocked) => {
      process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL = 'billing-help@example.test';
      request.mockResolvedValueOnce(Response.json({ hasSubscription: false, hasAdditionalMembers: true, deletionBlocked }));
      mount();
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('couldn’t check your billing');
      expect(screen.getByText('billing-help@example.test').getAttribute('href')).toBe('mailto:billing-help@example.test');
      expect(screen.queryByText('Delete Account')).toBeNull();
      expect(confirm).not.toHaveBeenCalled();
    }
  );

  it('replaces a cached success when a refresh answers with an empty refusal, with no confirmation or POST', async () => {
    request
      .mockResolvedValueOnce(allowed())
      .mockResolvedValueOnce(Response.json({ hasSubscription: false, hasAdditionalMembers: false, deletionBlocked: null }));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Account' }));
    expect((await screen.findByRole('alert')).textContent).toContain('couldn’t check your billing');
    expect(confirm).not.toHaveBeenCalled();
    expect(request.mock.calls).toEqual([['/user/delete-account-info'], ['/user/delete-account-info']]);
  });
});

// OURS (2026-12-19): upstream v2.30.0's deletion-link page calls the shared confirmation directly.
describe('confirmation shared with the deletion-link page', () => {
  const Confirm = () => {
    const confirmDelete = useConfirmDeleteAccount();
    return createElement('button', { onClick: () => confirmDelete() }, 'Confirm');
  };
  const mountConfirm = () => render(createElement(
    SWRConfig, { value: { provider: () => new Map() } }, createElement(Confirm)
  ));

  it.each([
    ['a refusal', blocked, 'still has a subscription'],
    ['an unreadable answer', () => Response.json({}, { status: 500 }), 'couldn’t check your billing'],
  ])('explains %s and never asks to confirm', async (_, answer, text) => {
    request.mockImplementation(async () => answer());
    mountConfirm();
    fireEvent.click(screen.getByText('Confirm'));
    await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
    expect(toast.mock.calls[0][0]).toContain(text);
    expect(toast.mock.calls[0][1]).toBe('warning');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks to confirm without a warning when deletion is allowed', async () => {
    request.mockImplementation(async () => allowed());
    confirm.mockResolvedValue(false);
    mountConfirm();
    fireEvent.click(screen.getByText('Confirm'));
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(confirm.mock.calls[0][0]).toMatch(/^If you want a copy of your posts and photos, email \S+@\S+ and wait for it before you delete your account\. /);
    expect(toast).not.toHaveBeenCalled();
  });

  it('says nothing about a copy to a team member, whose team keeps the posts', async () => {
    request.mockImplementation(async () => Response.json({ hasSubscription: false, hasAdditionalMembers: false, closesBusiness: false }));
    confirm.mockResolvedValue(false);
    mountConfirm();
    fireEvent.click(screen.getByText('Confirm'));
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(confirm.mock.calls[0][0]).toMatch(/^Your login will be deleted\. Your team keeps its posts and channels\./);
  });
});

describe('reading the deletion check', () => {
  it('keeps only the two answers of a success', async () => {
    const reply = Response.json({ hasSubscription: true, hasAdditionalMembers: false, extra: 'ignored' });
    expect(await readDeletionInfo(reply)).toEqual({ hasSubscription: true, hasAdditionalMembers: false });
  });

  it.each([
    ['an empty refusal: null', () => Response.json({ hasSubscription: false, hasAdditionalMembers: true, deletionBlocked: null })],
    ['an empty refusal: false', () => Response.json({ hasSubscription: false, hasAdditionalMembers: true, deletionBlocked: false })],
    ['an empty refusal: 0', () => Response.json({ hasSubscription: false, hasAdditionalMembers: true, deletionBlocked: 0 })],
    ['an empty refusal: empty text', () => Response.json({ hasSubscription: false, hasAdditionalMembers: true, deletionBlocked: '' })],
    ['a refusal reason with a success', () => Response.json({ hasSubscription: false, hasAdditionalMembers: true, deletionBlocked: 'subscription' })],
    ['no body', () => Response.json(null)],
    ['a list', () => Response.json([])],
    ['a missing answer', () => Response.json({ hasSubscription: false })],
    ['an answer that isn’t true or false', () => Response.json({ hasSubscription: 'false', hasAdditionalMembers: true })],
    ['a reply that isn’t JSON', () => new Response('ok', { status: 200 })],
    ['a refusal with no reason', () => Response.json({}, { status: 409 })],
    ['a refusal with an empty reason', () => Response.json({ deletionBlocked: null }, { status: 409 })],
    ['a refusal with a reason we don’t know', () => Response.json({ deletionBlocked: 'something-else' }, { status: 409 })],
    ['another status', () => Response.json({ hasSubscription: false, hasAdditionalMembers: true }, { status: 500 })],
  ])('treats %s as unchecked', async (_, reply) => {
    expect(await readDeletionInfo(reply())).toEqual({ deletionBlocked: 'unverified' });
  });

  it('treats a request that never answered as unchecked', async () => {
    expect(await readDeletionInfo(Promise.reject(new Error('offline')))).toEqual({ deletionBlocked: 'unverified' });
  });

  it('never shows a blank explanation, whatever the reason', () => {
    process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL = 'billing-help@example.test';
    render(createElement(DeletionBillingHelp, { reason: '' as never, retry: vi.fn() }));
    expect(screen.getByRole('alert').textContent).toContain('couldn’t check your billing');
    expect(screen.getByText('billing-help@example.test').getAttribute('href')).toBe('mailto:billing-help@example.test');
  });
});
