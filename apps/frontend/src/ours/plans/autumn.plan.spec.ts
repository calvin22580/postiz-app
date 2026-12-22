// @vitest-environment jsdom
// OURS (2026-12-20): the plan screen when billing goes through Autumn, with
// offline replies and the real SWR cache.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { PlanPage } from './plan.page';
import type { AutumnPlan } from './plans.hooks';

const request = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ orgId: 'a' as string | undefined, search: '', router: { replace: vi.fn() } }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: confirm }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => session }));
vi.mock('next/navigation', () => ({
  useRouter: () => session.router,
  useSearchParams: () => new URLSearchParams(session.search),
}));

const plan = (overrides: Partial<AutumnPlan> = {}): AutumnPlan => ({
  organizationId: 'a', mode: 'autumn', canManage: true, testPayments: true, status: 'trialing', current: true,
  salesOpen: true, paysWith: null,
  trialEndsAt: '2027-01-03', periodEnd: '2027-01-03', trialUsed: true,
  price: { minor: 2900, currency: 'GBP' }, pricing: { locale: 'en-GB', vatRegistered: false, vatRate: 0.2 },
  channels: 5, card: null, invoices: [], ...overrides,
});
// the words on screen, as a reader sees them
const text = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ');
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const mount = () =>
  render(createElement(SWRConfig, { value: { provider: () => new Map() } }, createElement(PlanPage)));

let location: { href: string };
beforeEach(() => {
  request.mockReset();
  confirm.mockReset();
  session.router.replace.mockReset();
  session.search = '';
  session.orgId = 'a';
  setUserTimezone('Europe/London');
  location = { href: '' };
  vi.stubGlobal('location', location);
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 20, 12), toFake: ['Date'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Autumn plan screen', () => {
  it('shows the trial with nothing to pay or add, and says it never charges by itself', async () => {
    request.mockResolvedValueOnce(reply(plan()));
    mount();
    expect(text(await screen.findByTestId('plan-trial'))).toContain(
      'Your free trial ends on 03/01/2027 (14 days left). You won’t be charged automatically. When it ends, new scheduling ' +
        'and channel connections pause until you choose Standard at £29 a month.'
    );
    expect(text(screen.getByTestId('plan-test-payments'))).toContain('No real money is taken.');
    for (const button of ['plan-start', 'plan-cancel', 'plan-manage-billing']) expect(screen.queryByTestId(button)).toBeNull();
  });

  it('sends an admin whose trial is over to Stripe to pay', async () => {
    request.mockResolvedValueOnce(reply(plan({ status: 'none', trialEndsAt: null, periodEnd: null })));
    mount();
    request.mockResolvedValueOnce(reply(plan({ status: 'none', redirect: 'https://checkout.stripe.com/s/1' })));
    fireEvent.click(await screen.findByTestId('plan-start'));
    await waitFor(() => expect(location.href).toBe('https://checkout.stripe.com/s/1'));
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/start', { method: 'POST', body: '{"paysWith":null}' });
  });

  it('names the saved card on the button and sends it back, so only that card is charged', async () => {
    const saved = { paysWith: 'card:visa:4242', card: { brand: 'visa', last4: '4242' } };
    request.mockResolvedValueOnce(reply(plan({ status: 'none', trialEndsAt: null, periodEnd: null, ...saved })));
    mount();
    const button = await screen.findByTestId('plan-start');
    expect(text(button)).toBe('Pay £29 a month with your Visa ending 4242');
    request.mockResolvedValueOnce(reply(plan({ status: 'active', trialEndsAt: null, periodEnd: '2027-01-20', ...saved })));
    fireEvent.click(button);
    expect(text(await screen.findByTestId('plan-renews'))).toContain('paid with your Visa ending 4242');
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/start', { method: 'POST', body: '{"paysWith":"card:visa:4242"}' });
  });

  it('reads the plan again when a change is refused, since it has likely changed', async () => {
    request.mockResolvedValueOnce(reply(plan({ status: 'none', trialEndsAt: null, periodEnd: null })));
    mount();
    request.mockResolvedValueOnce(reply({ message: 'Your payment details have changed.' }, 409));
    request.mockResolvedValueOnce(reply(plan({ status: 'none', trialEndsAt: null, periodEnd: null, paysWith: 'card:visa:1111', card: { brand: 'visa', last4: '1111' } })));
    fireEvent.click(await screen.findByTestId('plan-start'));
    expect(text(await screen.findByTestId('plan-action-message'))).toContain('Your payment details have changed.');
    await waitFor(() => expect(text(screen.getByTestId('plan-start'))).toContain('Visa ending 1111'));
  });

  it('names a saved payment method that isn’t a card without inventing details', async () => {
    request.mockResolvedValueOnce(reply(plan({ status: 'none', trialEndsAt: null, periodEnd: null, paysWith: 'type:sepa_debit' })));
    mount();
    expect(text(await screen.findByTestId('plan-start'))).toBe('Pay £29 a month with your saved payment method');
  });

  it('tells a team member who isn’t an admin who chooses the plan', async () => {
    request.mockResolvedValueOnce(reply(plan({ canManage: false })));
    mount();
    expect(text(await screen.findByTestId('plan-trial'))).toContain('until an admin of your team chooses Standard');
  });

  it('sends an unpaid plan to the billing page only', async () => {
    request.mockResolvedValueOnce(reply(plan({ status: 'past_due', trialEndsAt: null, periodEnd: '2027-01-19' })));
    mount();
    expect(await screen.findByTestId('plan-past-due')).toBeTruthy();
    expect(screen.getByTestId('plan-manage-billing')).toBeTruthy();
    expect(screen.queryByTestId('plan-start')).toBeNull();
    expect(screen.queryByTestId('plan-cancel')).toBeNull();
  });

  it('says new plans are off during the trial', async () => {
    request.mockResolvedValueOnce(reply(plan({ salesOpen: false })));
    mount();
    expect(await screen.findByTestId('plan-sales-closed')).toBeTruthy();
    expect(text(screen.getByTestId('plan-trial'))).toContain('channel connections pause. We’ll still try');
    expect(screen.queryByTestId('plan-price')).toBeNull();
  });

  it('offers nothing to buy after the trial while new plans are off, to an admin or anyone else', async () => {
    for (const canManage of [true, false]) {
      request.mockResolvedValueOnce(reply(plan({ status: 'none', trialEndsAt: null, periodEnd: null, salesOpen: false, canManage })));
      mount();
      expect(await screen.findByTestId('plan-sales-closed')).toBeTruthy();
      expect(text(screen.getByTestId('plan-none'))).not.toContain('Standard');
      expect(screen.queryByTestId('plan-price')).toBeNull();
      expect(screen.queryByTestId('plan-start')).toBeNull();
      cleanup();
    }
  });

  it('shows a trial that was set to end as a trial, not as a plan that was paid for', async () => {
    // on its last day too
    request.mockResolvedValueOnce(reply(plan({ status: 'canceling', trialEndsAt: '2026-12-20', periodEnd: '2026-12-20' })));
    mount();
    expect(text(await screen.findByTestId('plan-canceling'))).toBe('Your free trial ends on 20/12/2026 and you won’t be charged.');
    expect(text(screen.getByTestId('plan-current-name'))).toBe('Standard, free trial');
    for (const button of ['plan-resume', 'plan-manage-billing', 'plan-cancel']) expect(screen.queryByTestId(button)).toBeNull();
  });

  it('never follows a page that isn’t Stripe’s', async () => {
    request.mockResolvedValueOnce(reply(plan({ status: 'none', trialEndsAt: null, periodEnd: null })));
    mount();
    request.mockResolvedValueOnce(reply(plan({ status: 'none', redirect: 'https://evil.test/stripe.com' })));
    fireEvent.click(await screen.findByTestId('plan-start'));
    expect(text(await screen.findByTestId('plan-action-message'))).toContain('We couldn’t update your plan.');
    expect(location.href).toBe('');
  });

  it('never says a card saved during the trial will be charged, and lets its owner remove it', async () => {
    request.mockResolvedValueOnce(reply(plan({ paysWith: 'card:visa:4242', card: { brand: 'visa', last4: '4242' } })));
    mount();
    expect(text(await screen.findByTestId('plan-trial'))).toContain('You won’t be charged automatically.');
    expect(text(screen.getByTestId('plan-current'))).not.toContain('paid with');
    expect(screen.getByTestId('plan-manage-billing')).toBeTruthy();
    expect(screen.queryByTestId('plan-cancel')).toBeNull();
  });

  it('asks before cancelling and shows the plan ending', async () => {
    request.mockResolvedValueOnce(reply(plan({ status: 'active', trialEndsAt: null, periodEnd: '2027-01-19' })));
    mount();
    expect(text(await screen.findByTestId('plan-renews'))).toContain('Renews on 19/01/2027 at £29 a month.');
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByTestId('plan-cancel'));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(request).toHaveBeenCalledTimes(1);

    confirm.mockResolvedValueOnce(true);
    request.mockResolvedValueOnce(reply(plan({ status: 'canceling', trialEndsAt: null, periodEnd: '2027-01-19' })));
    fireEvent.click(screen.getByTestId('plan-cancel'));
    expect(text(await screen.findByTestId('plan-canceling'))).toContain('Standard ends on 19/01/2027');
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/cancel', { method: 'POST' });
    expect(screen.getByTestId('plan-resume')).toBeTruthy();
  });

  it('shows the server’s reason when a change is refused', async () => {
    request.mockResolvedValueOnce(reply(plan({ status: 'none', trialEndsAt: null, periodEnd: null })));
    mount();
    request.mockResolvedValueOnce(reply({ message: 'You already have Standard.' }, 409));
    request.mockResolvedValueOnce(reply(plan({ status: 'active', trialEndsAt: null, periodEnd: '2027-01-19' })));
    fireEvent.click(await screen.findByTestId('plan-start'));
    expect(text(await screen.findByTestId('plan-action-message'))).toContain('You already have Standard.');
    expect(location.href).toBe('');
  });

  it('lists invoices for admins and never sends anyone to a page that is not https', async () => {
    request.mockResolvedValueOnce(reply(plan({
      status: 'active', paysWith: 'card:visa:4242', card: { brand: 'visa', last4: '4242' },
      invoices: [{ id: 'in_1', date: '2026-12-19', minor: 2900, currency: 'GBP', status: 'paid', url: 'https://invoice.stripe.com/i/1' }],
    })));
    mount();
    expect(text(await screen.findByTestId('plan-invoices'))).toContain('19/12/2026£29Paid');
    request.mockResolvedValueOnce(reply({ url: 'javascript:alert(1)' }));
    fireEvent.click(screen.getByTestId('plan-manage-billing'));
    expect(text(await screen.findByTestId('plan-action-message'))).toContain('We couldn’t open your billing page.');
    expect(location.href).toBe('');
  });

  it('keeps team members who are not admins to reading', async () => {
    request.mockResolvedValueOnce(reply(plan({ canManage: false, status: 'none' })));
    mount();
    expect(text(await screen.findByTestId('plan-none'))).toContain('An admin of your team can choose Standard to carry on.');
    expect(screen.queryByTestId('plan-start')).toBeNull();
    expect(screen.queryByTestId('plan-invoices')).toBeNull();
  });

  it('warns when billing could not be reached and offers no changes', async () => {
    for (const status of ['none', 'active'] as const) {
      request.mockResolvedValueOnce(reply(plan({ status, current: false })));
      mount();
      expect(await screen.findByTestId('plan-stale')).toBeTruthy();
      for (const button of ['plan-start', 'plan-cancel', 'plan-manage-billing']) expect(screen.queryByTestId(button)).toBeNull();
      cleanup();
    }
  });

  it('refuses another business’s plan', async () => {
    request.mockResolvedValueOnce(reply(plan({ organizationId: 'b' })));
    mount();
    expect(await screen.findByTestId('plan-switched')).toBeTruthy();
  });

  it('shows the usual screen when billing goes some other way', async () => {
    request.mockResolvedValueOnce(reply({ mode: 'other' }));
    request.mockResolvedValue(reply({}, 500));
    mount();
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ours/plan'));
    expect(screen.queryByTestId('plan-current')).toBeNull();
  });

  it('clears a return link once and says the payment is being confirmed', async () => {
    session.search = 'checkout=success';
    request.mockResolvedValueOnce(reply(plan({ status: 'none' })));
    mount();
    expect(text(await screen.findByTestId('plan-checkout-returned'))).toContain('We’re setting up your plan');
    expect(session.router.replace).toHaveBeenCalledWith('/plan');
  });
});
