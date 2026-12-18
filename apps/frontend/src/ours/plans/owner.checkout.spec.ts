// @vitest-environment jsdom
// Exercise PlanPage, SWR, the actual request bodies and navigation boundary.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { PlanPage } from './plan.page';
import { checkoutNavigation } from './owner.checkout';
import type { OwnerCheckout, PlanOverview } from './plans.hooks';

const request = vi.hoisted(() => vi.fn());
const viewer = vi.hoisted(() => ({ id: 'owner', orgId: 'a' }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => viewer }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams('checkout=success&approvalRevision=99'),
}));

const redirect = 'https://checkout.stripe.com/g/pay/cs_test_Direct01#test';
const approved = (): Extract<OwnerCheckout, { state: 'approved' }> => ({ state: 'approved', approvalRevision: 3,
  monthlyCents: 2900, expiresAt: new Date(Date.now() + 60000).toISOString() });
const recovery = { state: 'recover', approvalRevision: 3 } as const;
const put = { method: 'PUT', body: JSON.stringify({ plan: 'scheduler_standard', approvalRevision: 3 }) };
const view = (ownerCheckout?: OwnerCheckout, organizationId = 'a'): PlanOverview => ({
  organizationId, scheduler: true, plans: [], metrics: [], usage: [], fairUseReached: false,
  plan: { name: 'Free trial', key: 'trial', status: 'trial', summary: '', trialEndsAt: null, monthlyPence: null },
  period: { start: '2026-12-17', resetsOn: null }, channels: { used: 1, limit: 3 },
  pricing: { currency: 'USD', locale: 'en-GB', vatRate: 0.2, vatRegistered: false },
  billing: { mode: 'off', trialOnly: true, canChange: false, canManage: false, testPayments: false, ownerCheckout },
});
const reply = (data: unknown, status = 200) => request.mockResolvedValueOnce(Response.json(data, { status }));
const mount = () => {
  const cache = new Map();
  const page = () => createElement(SWRConfig, { value: { provider: () => cache } }, createElement(PlanPage));
  const rendered = render(page());
  return () => rendered.rerender(page());
};
const button = (name: string) => screen.findByRole('button', { name });

beforeEach(() => {
  request.mockReset();
  viewer.id = 'owner';
  viewer.orgId = 'a';
  setUserTimezone('Europe/London');
  vi.spyOn(checkoutNavigation, 'open').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  setUserTimezone(null);
});

it.each(['lost', '409'])('re-reads after %s and resumes the same checkout without another purchase', async failure => {
  reply(view(approved()));
  if (failure === 'lost') request.mockRejectedValueOnce(Error('Lost response'));
  else reply({}, 409);
  reply(view(recovery));
  reply({ redirect });
  mount();
  const choose = await button('Choose Standard');
  expect(document.body.textContent).toContain('Standard · $29 a month');
  expect(screen.queryByTestId('plan-options')).toBeNull();
  fireEvent.click(choose);
  fireEvent.click(choose);
  const resume = await button('Resume checkout');
  expect(screen.queryByText(/\$29/)).toBeNull();
  expect(checkoutNavigation.open).not.toHaveBeenCalled();
  fireEvent.click(resume);
  await waitFor(() => expect(checkoutNavigation.open).toHaveBeenCalledWith(redirect));
  expect(request.mock.calls).toEqual([['/ours/plan'], ['/ours/plan', put], ['/ours/plan'], ['/ours/plan/recover', put]]);
});

it('opens the original newly approved test session only on a click', async () => {
  reply(view(approved()));
  reply({ ...view(), redirect });
  mount();
  fireEvent.click(await button('Choose Standard'));
  await waitFor(() => expect(checkoutNavigation.open).toHaveBeenCalledWith(redirect));
  expect(request.mock.calls).toEqual([['/ours/plan'], ['/ours/plan', put]]);
});

it.each(['pending', 'expired'] as const)('keeps %s read-only across refreshes', async state => {
  reply(view(recovery));
  reply({ checkout: state });
  reply(view({ state }));
  reply(view({ state }));
  mount();
  fireEvent.click(await button('Resume checkout'));
  const check = await button('Check plan status');
  expect(screen.getByRole('status').textContent).toContain(state === 'expired' ? 'expired' : 'Don’t pay again');
  fireEvent.click(check);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(4));
  expect(request.mock.calls.slice(1)).toEqual([['/ours/plan/recover', put], ['/ours/plan'], ['/ours/plan']]);
  expect(screen.queryByTestId('plan-checkout-done')).toBeNull();
  expect(checkoutNavigation.open).not.toHaveBeenCalled();
});

it('shows unavailable without leaking errors or following an unexpected redirect', async () => {
  reply(view(recovery));
  reply({ redirect: redirect.replace('.com/', '.com.invalid/') });
  reply(view({ state: 'unavailable' }));
  mount();
  fireEvent.click(await button('Resume checkout'));
  await button('Check plan status');
  expect(document.body.textContent).toContain('Contact support');
  expect(document.body.textContent).not.toMatch(/cs_test|invalid|Standard/);
  expect(checkoutNavigation.open).not.toHaveBeenCalled();
});

it.each(['id', 'orgId'] as const)('isolates cached offers and late redirects when %s changes', async field => {
  reply(view(approved()));
  let complete: (value: Response) => void;
  request.mockReturnValueOnce(new Promise<Response>(resolve => { complete = resolve; }));
  const rerender = mount();
  fireEvent.click(await button('Choose Standard'));
  viewer[field] = 'other';
  reply(view(undefined, viewer.orgId));
  rerender();
  expect(screen.queryByText(/Standard/)).toBeNull();
  await screen.findByTestId('plan-current');
  await act(async () => complete(Response.json({ ...view(), redirect })));
  expect(screen.queryByRole('button')).toBeNull();
  expect(checkoutNavigation.open).not.toHaveBeenCalled();
});

it('hides an expired approval even from a cached overview', async () => {
  reply(view({ ...approved(), expiresAt: new Date(0).toISOString() }));
  mount();
  await button('Check plan status');
  expect(document.body.textContent).not.toMatch(/Standard|\$29/);
  expect(request).toHaveBeenCalledTimes(1);
});

it('limits a failed lookup to recovery even when the server still sees an open reservation', async () => {
  reply(view(recovery));
  reply({ message: 'private provider detail' }, 409);
  reply(view(recovery));
  reply({ redirect });
  mount();
  fireEvent.click(await button('Resume checkout'));
  expect((await screen.findByRole('status')).textContent).toContain('couldn’t verify checkout');
  expect(document.body.textContent).not.toContain('private provider detail');
  fireEvent.click(await button('Resume checkout'));
  await waitFor(() => expect(checkoutNavigation.open).toHaveBeenCalledWith(redirect));
  expect(request.mock.calls).toEqual([['/ours/plan'], ['/ours/plan/recover', put],
    ['/ours/plan'], ['/ours/plan/recover', put]]);
});

it('ignores a stale approval when the ordinary billing catalogue is enabled', async () => {
  const data = view(approved());
  data.billing.trialOnly = false;
  data.billing.mode = 'stripe';
  reply(data);
  mount();
  await screen.findByTestId('plan-current');
  expect(document.body.textContent).not.toMatch(/Standard|\$29/);
  expect(screen.queryByRole('button')).toBeNull();
});
