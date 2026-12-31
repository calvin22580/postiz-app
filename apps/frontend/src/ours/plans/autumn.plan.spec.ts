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
  ending: overrides.status === 'canceling', salesOpen: true, paysWith: null,
  trialEndsAt: '2027-01-03', periodEnd: '2027-01-03', trialUsed: true, trialElsewhere: false, trialOffer: null, trialCharges: true, trialPosts: null,
  agreement: {
    dates: '20/12/2026',
    key: ['Your first payment of £29 is taken on 03/01/2027.'],
    full: [{ heading: 'How a refund works', lines: ['Within 14 days.'] }],
  },
  country: 'GB', closedCountries: ['FR', 'RU'], refundUntil: null, refundMinor: null, refundBy: null, over: false, endsNow: false,
  planId: overrides.status === 'none' ? null : 'standard', planName: overrides.status === 'none' ? null : 'Standard', interval: 'month', next: null, offers: [],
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

// what the cancel question says last, whether or not the last payment went through
const QUEUED = /\. We’ll still try to publish posts you’ve already scheduled unless you cancel them\.$/;

describe('Autumn plan screen', () => {
  const none = { status: 'none', trialEndsAt: null, periodEnd: null } as const;

  it('says what the free trial costs, when it charges and how to cancel, before asking for a card', async () => {
    request.mockResolvedValueOnce(reply(plan({ ...none, trialUsed: false, trialOffer: 14 })));
    mount();
    expect(text(await screen.findByTestId('plan-trial-offer'))).toBe(
      'Try Standard free for 14 days. You’ll add a card on Stripe’s secure page and pay nothing today.');
    // in view without a click, before the button; the rest one click away
    const box = screen.getByTestId('plan-agreement');
    expect(text(box)).toContain('Before you startYour first payment of £29 is taken on 03/01/2027.');
    expect(screen.getByText('Your first payment of £29 is taken on 03/01/2027.').closest('details')).toBeNull();
    expect(box.compareDocumentPosition(screen.getByTestId('plan-start')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const full = screen.getByTestId('plan-agreement-full') as HTMLDetailsElement;
    expect(full.open).toBe(false);
    expect(text(full)).toContain('How a refund worksWithin 14 days.');
    expect(text(screen.getByTestId('plan-test-payments'))).toContain('No real money is taken.');
    expect(screen.queryByTestId('plan-none')).toBeNull();
    const button = screen.getByTestId('plan-start');
    expect(text(button)).toBe('Start free trial, then pay £29 a month');
    request.mockResolvedValueOnce(reply(plan({ ...none, redirect: 'https://checkout.stripe.com/s/1' })));
    fireEvent.click(button);
    await waitFor(() => expect(location.href).toBe('https://checkout.stripe.com/s/1'));
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/start', { method: 'POST', body: '{"paysWith":null,"trial":true,"country":"GB","dates":"20/12/2026"}' });
  });

  // OURS (2026-12-28)
  it.each([
    [true, 'turn photos of your work into posts, or write your own, with up to 5 connected channels.'],
    [false, 'schedule your own posts in Calendar, with up to 5 connected channels.'],
    [undefined, 'schedule your own posts in Calendar, with up to 5 connected channels.'],
  ])('says what the plan does, with photos into posts %s', async (photoPosts, words) => {
    request.mockResolvedValueOnce(reply(plan({ ...none, photoPosts })));
    mount();
    expect(text(await screen.findByTestId('plan-current'))).toContain(`No planStandard lets you ${words}`);
    cleanup();
    request.mockResolvedValueOnce(reply(plan({ photoPosts })));
    mount();
    expect(text(await screen.findByTestId('plan-current'))).toContain(`Standard, free trial${words[0].toUpperCase()}${words.slice(1)}`);
  });

  it('names the saved card the trial will charge', async () => {
    request.mockResolvedValueOnce(reply(plan({
      ...none, trialOffer: 14, paysWith: 'card:visa:4242', card: { brand: 'visa', last4: '4242' },
    })));
    mount();
    // no page opens, so it doesn't promise one
    expect(text(await screen.findByTestId('plan-trial-offer'))).toContain('Your trial starts straight away with your Visa ending 4242, and you pay nothing today.');
    expect(text(screen.getByTestId('plan-trial-offer'))).not.toContain('Stripe’s secure page');
    expect(text(screen.getByTestId('plan-start'))).toBe('Start free trial, then pay £29 a month with your Visa ending 4242');
  });

  it('shows the terms before a payment too, and offers no button without them', async () => {
    request.mockResolvedValueOnce(reply(plan(none)));
    mount();
    expect(text(await screen.findByTestId('plan-start'))).toBe('Choose Standard and pay £29 a month');
    expect(screen.getByTestId('plan-agreement')).toBeTruthy();
    cleanup();
    request.mockResolvedValueOnce(reply(plan({ ...none, agreement: null })));
    mount();
    expect(await screen.findByTestId('plan-none')).toBeTruthy();
    expect(screen.queryByTestId('plan-start')).toBeNull();
  });

  it('offers a full refund in its 14 days instead of a plain cancel, and says when the money comes back', async () => {
    const paid = { status: 'active', trialEndsAt: null, periodEnd: '2027-02-03', refundUntil: '2027-01-17', refundMinor: 2900 } as const;
    request.mockResolvedValueOnce(reply(plan(paid)));
    confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    mount();
    expect(text(await screen.findByTestId('plan-refund-until'))).toBe('Changed your mind? Cancel by the end of 17/01/2027 for a full refund.');
    expect(screen.queryByTestId('plan-cancel')).toBeNull();
    const button = screen.getByTestId('plan-refund-cancel');
    expect(text(button)).toBe('Cancel for a full refund');
    fireEvent.click(button);
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0].slice(0, 2)).toEqual([
      expect.stringContaining('Your plan ends now and we refund your £29 payment in full within 14 days.'), 'Cancel and refund me']);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockResolvedValueOnce(reply(plan({ ...paid, status: 'canceling', refundUntil: null, refundBy: '2027-01-03', over: true })));
    fireEvent.click(button);
    expect(text(await screen.findByTestId('plan-refund'))).toContain('your plan has ended. We’ll refund your payment in full by 03/01/2027.');
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/refund', { method: 'POST' });
    expect(text(screen.getByTestId('plan-current-name'))).toBe('No plan');
    expect(text(screen.getByTestId('plan-refund'))).toContain('You can choose a plan again once it’s done.');
    expect(text(screen.getByTestId('plan-refund'))).not.toContain('get in touch');
    for (const gone of ['plan-canceling', 'plan-resume', 'plan-manage-billing', 'plan-cancel', 'plan-refund-cancel']) {
      expect(screen.queryByTestId(gone)).toBeNull();
    }
    cleanup();
    request.mockResolvedValueOnce(reply(plan({ ...paid, status: 'canceling', refundUntil: null, refundBy: '2027-01-03', over: true, salesOpen: false })));
    mount();
    expect(text(await screen.findByTestId('plan-refund'))).not.toContain('choose a plan');
  });

  it('still offers the refund, and nothing else, when billing can’t be reached', async () => {
    request.mockResolvedValueOnce(reply(plan({ status: 'active', trialEndsAt: null, periodEnd: '2027-02-03', refundUntil: '2027-01-17', current: false })));
    mount();
    expect(await screen.findByTestId('plan-refund-cancel')).toBeTruthy();
    for (const gone of ['plan-manage-billing', 'plan-cancel', 'plan-start']) expect(screen.queryByTestId(gone)).toBeNull();
  });

  it('uses the words the EU asks for, for customers there', async () => {
    request.mockResolvedValueOnce(reply(plan({ country: 'IE' })));
    confirm.mockResolvedValueOnce(false);
    mount();
    const button = await screen.findByTestId('plan-cancel');
    expect(text(button)).toBe('Cancel plan (withdraw from contract here)');
    fireEvent.click(button);
    await waitFor(() => expect(confirm.mock.calls[0][1]).toBe('Confirm withdrawal'));
  });

  it('asks for the country first, and takes no card where Standard isn’t sold', async () => {
    request.mockResolvedValueOnce(reply(plan({ ...none, trialOffer: 14, country: null })));
    mount();
    const button = await screen.findByTestId('plan-start') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const pick = screen.getByTestId('plan-country');
    expect(text(document.getElementById(pick.getAttribute('aria-describedby')!)!)).toBe('Choose it to carry on.');
    fireEvent.change(pick, { target: { value: 'FR' } });
    expect(text(screen.getByTestId('plan-country-closed'))).toContain('We can’t offer Standard in France at the moment. Would you like us to open there? Email support@kanosena.com and tell us your country.');
    expect(screen.queryByTestId('plan-start')).toBeNull();
    expect(screen.queryByTestId('plan-agreement')).toBeNull();
    expect(screen.queryByTestId('plan-trial-offer')).toBeNull();
    expect(text(document.getElementById(pick.getAttribute('aria-describedby')!)!)).toContain('France');
    fireEvent.change(pick, { target: { value: 'RU' } });
    expect(text(screen.getByTestId('plan-country-closed'))).not.toContain('Email');
    fireEvent.change(pick, { target: { value: 'US' } });
    expect(screen.queryByTestId('plan-country-closed')).toBeNull();
    request.mockResolvedValueOnce(reply(plan({ ...none, redirect: 'https://checkout.stripe.com/s/1' })));
    fireEvent.click(screen.getByTestId('plan-start'));
    await waitFor(() => expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/start', { method: 'POST', body: '{"paysWith":null,"trial":true,"country":"US","dates":"20/12/2026"}' }));
  });

  it('takes up the suggested country once the account is set up, unless one was chosen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      request.mockResolvedValueOnce(reply(plan({ ...none, status: 'setting-up', country: null, agreement: null })))
        .mockImplementation(async () => reply(plan({ ...none, trialOffer: 14, country: 'FR' })));
      mount();
      await screen.findByTestId('plan-setting-up');
      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(text(await screen.findByTestId('plan-country-closed'))).toContain('France');
      // the choice counts, not the suggestion
      fireEvent.change(screen.getByTestId('plan-country'), { target: { value: 'US' } });
      expect(screen.queryByTestId('plan-country-closed')).toBeNull();
      expect(screen.getByTestId('plan-start')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('names no day to cancel by once it has passed in the UK', async () => {
    // 02:00 in the UK on the trial's last day, still the day before in New York
    setUserTimezone('America/New_York');
    vi.useFakeTimers({ now: Date.UTC(2027, 0, 3, 2), toFake: ['Date'] });
    request.mockResolvedValueOnce(reply(plan()));
    mount();
    expect(text(await screen.findByTestId('plan-trial'))).toContain('Cancel before it ends and you won’t be charged.');
  });

  it('lets an admin cancel during the trial, without a charge', async () => {
    request.mockResolvedValueOnce(reply(plan()));
    mount();
    expect(text(await screen.findByTestId('plan-trial'))).toContain(
      'Then Standard continues at £29 a month, charged automatically. Cancel by the end of 02/01/2027 (UK time) to be sure you won’t be charged.'
    );
    // it will charge, so the card can be put right even when none is known here
    expect(screen.getByTestId('plan-manage-billing')).toBeTruthy();
    confirm.mockResolvedValueOnce(true);
    request.mockResolvedValueOnce(reply(plan({ status: 'canceling' })));
    fireEvent.click(screen.getByTestId('plan-cancel'));
    const ending = text(await screen.findByTestId('plan-canceling'));
    expect(ending).toContain('Standard ends on 03/01/2027 and you won’t be charged. If you keep your plan, £29 a month is charged automatically from 03/01/2027 until you cancel.');
    expect(confirm.mock.calls[0].join(' ')).toContain('you won’t be charged.');
    expect(confirm.mock.calls[0][0]).toMatch(QUEUED);
    expect(screen.getByTestId('plan-resume')).toBeTruthy();
  });

  // OURS (2026-12-27)
  it('shows how many posts the trial has left, only when it has a limit', async () => {
    request.mockResolvedValueOnce(reply(plan({ trialPosts: { used: 12, limit: 3000 } })));
    const shown = mount();
    expect(text(await screen.findByTestId('plan-trial-posts'))).toBe('You’ve scheduled 12 of the 3,000 posts in your free trial.');
    shown.unmount();
    request.mockResolvedValueOnce(reply(plan()));
    mount();
    await screen.findByTestId('plan-trial');
    expect(screen.queryByTestId('plan-trial-posts')).toBeNull();
  });

  it('promises no charge for a trial from before the move, and offers nothing that would', async () => {
    request.mockResolvedValueOnce(reply(plan({ trialCharges: false })));
    mount();
    const trial = text(await screen.findByTestId('plan-trial'));
    expect(trial).toContain('You won’t be charged. When it ends, new scheduling and channel connections pause until you choose Standard.');
    expect(trial).not.toContain('automatically');
    for (const id of ['plan-start', 'plan-cancel', 'plan-resume', 'plan-manage-billing']) expect(screen.queryByTestId(id)).toBeNull();
  });

  it('welcomes someone back from starting the trial', async () => {
    session.search = 'checkout=success';
    request.mockResolvedValueOnce(reply(plan()));
    mount();
    expect(text(await screen.findByTestId('plan-checkout-returned'))).toContain('Your free trial has started. Nothing has been charged.');
    expect(screen.getByTestId('plan-connect-channel').getAttribute('href')).toBe('/launches?onboarding=true');
  });

  // OURS (2026-12-27): a new owner is about to start, not missing something
  it('names the step a new owner is on, and says "No plan" only when that is what they need to know', async () => {
    const heading = async (over: object, search = '') => {
      session.search = search;
      request.mockResolvedValueOnce(reply(plan({ status: 'none', trialEndsAt: null, ...over })));
      mount();
      const said = text(await screen.findByTestId('plan-current-name'));
      cleanup();
      return said;
    };
    expect(await heading({ trialOffer: 7 })).toBe('Start your 7-day free trial');
    expect(await heading({ trialOffer: 7 }, 'checkout=success')).toBe('Almost ready');
    expect(await heading({ status: 'setting-up' })).toBe('Almost ready');
    // never an invitation to start in a country we can't sell to
    expect(await heading({ trialOffer: 7, country: 'DE', closedCountries: ['DE'] })).toBe('No plan');
    expect(await heading({ trialOffer: null })).toBe('No plan');
    expect(await heading({ trialOffer: 7, canManage: false })).toBe('No plan');
    expect(await heading({ trialOffer: 7, salesOpen: false })).toBe('No plan');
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
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/start', { method: 'POST', body: '{"paysWith":"card:visa:4242","trial":false,"country":"GB","dates":"20/12/2026"}' });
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

  // OURS (2026-12-28): a screen reader only reads out changes in a region that was there before
  it('reads out what cancelling and keeping the plan did', async () => {
    const active = { status: 'active', trialEndsAt: null, periodEnd: '2027-01-19' } as const;
    request.mockResolvedValueOnce(reply(plan(active)));
    mount();
    const state = await screen.findByTestId('plan-state');
    expect(state.getAttribute('role')).toBe('status');
    confirm.mockResolvedValueOnce(true);
    request.mockResolvedValueOnce(reply(plan({ ...active, status: 'canceling', ending: true })));
    fireEvent.click(screen.getByTestId('plan-cancel'));
    const keep = await screen.findByTestId('plan-resume');
    expect(screen.getByTestId('plan-state')).toBe(state);
    expect(text(state)).toContain('Standard ends on 19/01/2027 and you won’t be charged again.');
    request.mockResolvedValueOnce(reply(plan(active)));
    fireEvent.click(keep);
    expect(await screen.findByTestId('plan-cancel')).toBeTruthy();
    expect(text(state)).toContain('Renews on 19/01/2027 at £29 a month');
  });

  it('lets an unpaid plan update its card or cancel, and says the last payment may still be taken', async () => {
    const unpaid = { status: 'past_due', trialEndsAt: null, periodEnd: '2027-01-19' } as const;
    request.mockResolvedValueOnce(reply(plan(unpaid)));
    mount();
    expect(text(await screen.findByTestId('plan-past-due'))).toContain('Update your card on your billing page');
    expect(screen.getByTestId('plan-manage-billing')).toBeTruthy();
    expect(screen.queryByTestId('plan-start')).toBeNull();
    expect(screen.queryByTestId('plan-resume')).toBeNull();
    confirm.mockResolvedValueOnce(true);
    request.mockResolvedValueOnce(reply(plan({ ...unpaid, ending: true })));
    fireEvent.click(screen.getByTestId('plan-cancel'));
    expect(await screen.findByTestId('plan-resume')).toBeTruthy();
    const says = 'Standard ends on 19/01/2027 and won’t renew. Your last payment didn’t go through. It’s for the current month, so we may still try to take it.';
    expect(text(screen.getByTestId('plan-past-due'))).toContain(`${says} If you keep your plan, £29 a month is charged automatically from 19/01/2027 until you cancel.`);
    expect(confirm.mock.calls[0].join(' ')).toContain(says);
    expect(confirm.mock.calls[0][0]).toMatch(QUEUED);
    expect(screen.queryByTestId('plan-cancel')).toBeNull();
  });

  // OURS (2026-12-28)
  it('says the plan ends now with nothing to pay when its first payment didn’t go through', async () => {
    const unpaid = { status: 'past_due', trialEndsAt: null, periodEnd: '2027-01-19', endsNow: true } as const;
    request.mockResolvedValueOnce(reply(plan(unpaid)));
    mount();
    confirm.mockResolvedValueOnce(true);
    request.mockResolvedValueOnce(reply(plan({ ...unpaid, status: 'canceling', endsNow: false, over: true })));
    fireEvent.click(await screen.findByTestId('plan-cancel'));
    expect(text(await screen.findByTestId('plan-refund'))).toBe('You’ve cancelled, and your plan has ended. Please get in touch if you’d like to start again.');
    expect(screen.getByTestId('plan-refund').querySelector('a')?.getAttribute('href')).toBe('mailto:support@kanosena.com');
    expect(confirm.mock.calls[0]).toEqual([
      'Your plan ends now and you won’t be charged. New scheduling and channel connections pause straight away. We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
      'Cancel my plan', 'Cancel Standard?', 'Keep my plan', true]);
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/cancel', { method: 'POST', body: '{"endsNow":true}' });
    expect(text(screen.getByTestId('plan-current-name'))).toBe('No plan');
    for (const gone of ['plan-canceling', 'plan-past-due', 'plan-resume', 'plan-manage-billing', 'plan-cancel']) expect(screen.queryByTestId(gone)).toBeNull();
  });

  it('names the date a plan is charged from on its last day, and none when the server knows none', async () => {
    const today = '2026-12-20';
    for (const last of [{ status: 'canceling', trialEndsAt: today }, { status: 'past_due', trialEndsAt: null, ending: true }] as const) {
      request.mockResolvedValueOnce(reply(plan({ ...last, periodEnd: today })));
      const { unmount } = mount();
      expect(text(await screen.findByTestId(last.status === 'past_due' ? 'plan-past-due' : 'plan-canceling')))
        .toContain('If you keep your plan, £29 a month is charged automatically from 20/12/2026 until you cancel.');
      unmount();
    }
    request.mockResolvedValueOnce(reply(plan({ status: 'past_due', trialEndsAt: null, periodEnd: null, ending: true })));
    mount();
    const none = text(await screen.findByTestId('plan-past-due'));
    expect(none).toContain('Standard ends at the end of this period and won’t renew.');
    expect(none).toContain('If you keep your plan, £29 a month is charged automatically until you cancel.');
  });

  it('offers neither a trial nor a payment while new plans are switched off', async () => {
    request.mockResolvedValueOnce(reply(plan({ ...none, trialOffer: 14, salesOpen: false })));
    mount();
    expect(await screen.findByTestId('plan-sales-closed')).toBeTruthy();
    expect(text(screen.getByTestId('plan-trial-offer'))).toBe('Try Standard free for 14 days. ');
    expect(screen.queryByTestId('plan-start')).toBeNull();
  });

  // OURS (2026-12-28)
  it('reads the plan again when the answer is lost, and only says nothing when what was asked for happened', async () => {
    const lost = () => Promise.reject(new TypeError('Failed to fetch'));
    const broken = () => Promise.resolve(reply({ message: 'Billing could not be reached. Please try again shortly.' }, 503));
    const tryAgain = 'We couldn’t update your plan. Please try again.';
    for (const [fails, words] of [[lost, tryAgain], [broken, 'Billing could not be reached. Please try again shortly.']] as const) {
      for (const [now, through] of [
        [{ status: 'canceling', ending: true }, true], [{}, false],
        // changed, but not cancelled: the trial has just turned paid
        [{ status: 'active', trialEndsAt: null }, false],
      ] as const) {
        request.mockReset();
        confirm.mockReset().mockResolvedValueOnce(true);
        request.mockResolvedValueOnce(reply(plan())).mockImplementationOnce(fails).mockResolvedValueOnce(reply(plan(now)));
        mount();
        fireEvent.click(await screen.findByTestId('plan-cancel'));
        await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
        expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription');
        if (through) {
          expect(await screen.findByTestId('plan-canceling')).toBeTruthy();
          expect(screen.queryByTestId('plan-action-message')).toBeNull();
        } else {
          expect(text(await screen.findByTestId('plan-action-message'))).toBe(words);
          expect(screen.getByTestId('plan-current-name').dataset.status).toBe('status' in now ? now.status : 'trialing');
          expect(screen.getByTestId('plan-cancel').hasAttribute('disabled')).toBe(false);
        }
        cleanup();
      }
    }
    // offline for that read too: the plan stays on the page, with the message
    request.mockReset();
    confirm.mockReset().mockResolvedValueOnce(true);
    request.mockResolvedValueOnce(reply(plan())).mockImplementationOnce(lost).mockImplementationOnce(lost);
    render(createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } }, createElement(PlanPage)));
    fireEvent.click(await screen.findByTestId('plan-cancel'));
    expect(text(await screen.findByTestId('plan-action-message'))).toBe(tryAgain);
    expect(screen.queryByTestId('plan-error')).toBeNull();
    // back online, it turns out to have gone through
    request.mockResolvedValue(reply(plan({ status: 'canceling', ending: true })));
    window.dispatchEvent(new Event('online'));
    expect(await screen.findByTestId('plan-canceling')).toBeTruthy();
    expect(screen.queryByTestId('plan-action-message')).toBeNull();
  });

  it('says a refund or a new plan went through only when it is the one asked for', async () => {
    const lost = () => Promise.reject(new TypeError('Failed to fetch'));
    const paid = { status: 'active', trialEndsAt: null, refundUntil: '2027-01-02', refundMinor: 2900 } as const;
    const pro = { id: 'pro_month', name: 'Pro', interval: 'month', minor: 4900, channels: 30, agreement: plan().agreement } as never;
    for (const [before, button, now, through] of [
      [paid, 'plan-refund-cancel', { status: 'canceling', ending: true, over: true, refundBy: '2027-01-03' }, true],
      // it had ended by then, with no request recorded
      [paid, 'plan-refund-cancel', { status: 'none' }, false],
      [{ ...none, offers: [pro] }, 'plan-start', { planId: 'pro_month', planName: 'Pro' }, true],
      // somebody else in the team started another one
      [{ ...none, offers: [pro] }, 'plan-start', {}, false],
    ] as const) {
      request.mockReset();
      confirm.mockReset().mockResolvedValueOnce(true);
      request.mockResolvedValueOnce(reply(plan(before))).mockImplementationOnce(lost).mockResolvedValueOnce(reply(plan(now)));
      mount();
      fireEvent.click(await screen.findByTestId(button));
      await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
      await waitFor(() => expect(screen.getByTestId('plan-current-name').dataset.status).toBe('status' in now ? now.status : 'trialing'));
      if (through) expect(screen.queryByTestId('plan-action-message')).toBeNull();
      else expect(text(await screen.findByTestId('plan-action-message'))).toBe('We couldn’t update your plan. Please try again.');
      cleanup();
    }
  });

  it('never follows a page that isn’t Stripe’s', async () => {
    request.mockResolvedValueOnce(reply(plan(none)));
    mount();
    request.mockResolvedValueOnce(reply(plan({ redirect: 'https://evil.test/stripe.com' })));
    fireEvent.click(await screen.findByTestId('plan-start'));
    expect(text(await screen.findByTestId('plan-action-message'))).toContain('We couldn’t update your plan.');
    expect(location.href).toBe('');
  });

  it('says which card pays after the trial, in British dates and pounds', async () => {
    request.mockResolvedValueOnce(reply(plan({ paysWith: 'card:visa:4242', card: { brand: 'visa', last4: '4242' } })));
    mount();
    expect(text(await screen.findByTestId('plan-trial'))).toContain(
      'Then Standard continues at £29 a month, charged automatically to your Visa ending 4242.'
    );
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
    const ending = text(await screen.findByTestId('plan-canceling'));
    expect(ending).toContain('Standard ends on 19/01/2027 and you won’t be charged again.');
    expect(ending).toContain('If you keep your plan, £29 a month is charged automatically from 19/01/2027 until you cancel.');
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

  // OURS (2026-12-25)
  it('says when a paid invoice was refunded, in full or in part', async () => {
    const invoice = (id: string, extra: object) => ({ id, date: '2026-12-19', minor: 2900, currency: 'GBP', status: 'paid', url: null, ...extra });
    request.mockResolvedValueOnce(reply(plan({
      status: 'none', trialUsed: true, trialOffer: null,
      invoices: [
        invoice('in_4', { refund: { minor: 2900, full: true } }), invoice('in_3', { refund: { minor: 935, full: false } }),
        // nothing refunded, and an answer from before the server knew
        invoice('in_2', { refund: null }), invoice('in_1', {}),
      ],
    })));
    mount();
    const rows = Array.from((await screen.findByTestId('plan-invoices')).querySelectorAll('li')).map(text);
    expect(rows).toEqual(['19/12/2026£29Refunded', '19/12/2026£29Partly refunded (£9.35)', '19/12/2026£29Paid', '19/12/2026£29Paid']);
    // it was paid for once, so the plan ended rather than never started
    expect(text(document.body)).toContain('Your Standard plan has ended.');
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

  // OURS (2026-12-22)
  it('says whether a free trial or a paid plan has ended', async () => {
    const invoice = (minor: number) => ({ id: 'in_1', date: '2026-12-19', minor, currency: 'GBP', status: 'paid', url: null });
    for (const [overrides, words] of [
      [{ invoices: [invoice(0)] }, 'Your free trial has ended.'],
      [{ invoices: [invoice(0), invoice(2900)] }, 'Your Standard plan has ended.'],
      [{ canManage: false }, 'Your free trial or plan has ended.'],
      [{ current: false }, null],
      [{ invoices: [invoice(0)], salesOpen: false }, 'Your free trial has ended.'],
    ] as const) {
      request.mockResolvedValueOnce(reply(plan({ status: 'none', ...overrides } as Partial<AutumnPlan>)));
      const { unmount } = mount();
      const said = text(await screen.findByTestId('plan-none'));
      if (words) expect(said).toContain(words);
      else expect(said).not.toContain('has ended');
      // only where there is a button to press
      expect(said.includes('Choose Standard')).toBe('invoices' in overrides && !('salesOpen' in overrides));
      unmount();
    }
  });

  // OURS (2026-12-22)
  it('tells a new business why it has no free trial and what Standard costs, and only then', async () => {
    const used = 'the owner of this business has already used theirs on another account.';
    const fresh = { ...none, trialUsed: false, trialElsewhere: true } as const;
    const paid = { id: 'in_1', date: '2026-12-19', minor: 2900, currency: 'GBP', status: 'paid', url: null };
    for (const [overrides, said] of [
      [{}, true],
      [{ salesOpen: false }, true],
      // nothing to choose where we can't sell yet
      [{ country: 'FR', closedCountries: ['FR'] }, true],
      // held by an account that never finished starting it: no claim it was used
      [{ trialElsewhere: false }, true],
      [{ trialUsed: true }, false],
      [{ trialCharges: false }, false],
      [{ invoices: [paid] }, false],
      // a first payment that was declined, then given up on
      [{ invoices: [{ ...paid, status: 'open' }, { ...paid, status: 'void' }] }, true],
      [{ canManage: false }, false],
      [{ current: false }, false],
    ] as const) {
      request.mockResolvedValueOnce(reply(plan({ ...fresh, ...overrides } as Partial<AutumnPlan>)));
      const { unmount } = mount();
      const words = text(await screen.findByTestId('plan-none'));
      expect(words.includes(used)).toBe(said && !('trialElsewhere' in overrides));
      expect(words.includes('already scheduled')).toBe(!said);
      if (said) {
        expect(words).toContain('Standard costs £29 a month.');
        expect(words.includes('Choose Standard')).toBe(!('salesOpen' in overrides || 'country' in overrides));
      }
      unmount();
    }
  });

  it('keeps team members who are not admins to reading', async () => {
    request.mockResolvedValueOnce(reply(plan({ canManage: false, status: 'none' })));
    mount();
    expect(await screen.findByTestId('plan-none')).toBeTruthy();
    expect(screen.queryByTestId('plan-start')).toBeNull();
    expect(screen.queryByTestId('plan-invoices')).toBeNull();
  });

  it('warns when billing could not be reached and offers no changes', async () => {
    request.mockResolvedValueOnce(reply(plan({ ...none, trialOffer: 14, current: false })));
    mount();
    expect(await screen.findByTestId('plan-stale')).toBeTruthy();
    expect(screen.queryByTestId('plan-start')).toBeNull();
  });

  // OURS (2026-12-24): the bigger plans and paying by the year
  const words = (line: string) => ({ dates: '20/12/2026', key: [line], full: [] });
  const offers = ([
    ['standard', 'Standard', 'month', 2900, 5], ['standard_year', 'Standard', 'year', 27800, 5],
    ['pro_month', 'Pro', 'month', 4900, 30], ['pro_year', 'Pro', 'year', 47000, 30],
  ] as const).map(([id, name, interval, minor, channels]) => ({ id, name, interval, minor, channels, agreement: words(`${id} terms`) }));
  const paying = { status: 'active', trialEndsAt: null, periodEnd: '2027-01-10', paysWith: 'card:visa:4242', card: { brand: 'visa', last4: '4242' }, offers } as const;
  const quote = (more: object = {}) => ({
    organizationId: 'a', plan: 'pro_month', today: 1334, currency: 'GBP', on: '2027-01-10', lines: ['We take £13.34 today.'], ...more });

  it('lets a new business choose a plan and how to pay, and starts the one it read about', async () => {
    request.mockResolvedValueOnce(reply(plan({ ...none, trialUsed: false, trialOffer: 14, offers })));
    mount();
    expect(text(await screen.findByTestId('plan-start'))).toBe('Start free trial, then pay £29 a month');
    fireEvent.click(screen.getByTestId('plan-offer-pro_month'));
    expect(text(screen.getByTestId('plan-agreement'))).toContain('pro_month terms');
    // the same plan, paid by the year
    fireEvent.click(screen.getByTestId('plan-pay-year'));
    expect(text(screen.getByTestId('plan-offer-pro_year'))).toBe('Pro£470 a yearUp to 30 connected channels. £118 less than 12 monthly payments');
    expect(text(screen.getByTestId('plan-agreement'))).toContain('pro_year terms');
    expect(text(screen.getByTestId('plan-current'))).toContain('£470 a year');
    expect(text(screen.getByTestId('plan-start'))).toBe('Start free trial, then pay £470 a year');
    request.mockResolvedValueOnce(reply(plan({ ...none, redirect: 'https://checkout.stripe.com/s/1' })));
    fireEvent.click(screen.getByTestId('plan-start'));
    await waitFor(() => expect(location.href).toBe('https://checkout.stripe.com/s/1'));
    expect(JSON.parse(request.mock.lastCall![1].body)).toEqual({ paysWith: null, trial: true, country: 'GB', dates: '20/12/2026', plan: 'pro_year' });
  });

  // OURS (2026-12-27): from a plan card on our website
  it('opens on the plan they pressed on our website, and on Standard when it isn’t one we sell', async () => {
    for (const [search, start] of [['choose=pro_year', '£470 a year'], ['choose=pro_month', '£49 a month'], ['choose=gold', '£29 a month']]) {
      session.search = search;
      request.mockResolvedValueOnce(reply(plan({ ...none, trialUsed: false, trialOffer: 7, offers })));
      mount();
      expect(text(await screen.findByTestId('plan-start')), search).toBe(`Start free trial, then pay ${start}`);
      cleanup();
    }
    // their price from the start, while the account is still being set up
    session.search = 'choose=pro_year';
    request.mockResolvedValueOnce(reply(plan({ ...none, status: 'setting-up', offers })));
    mount();
    expect(text(await screen.findByTestId('plan-current'))).toContain('Pro lets you schedule your own posts in Calendar, with up to 30 connected channels.Up to 100 X posts a month, without links for now.£470 a year');
    cleanup();
    // and they can still pick another
    request.mockResolvedValueOnce(reply(plan({ ...none, trialUsed: false, trialOffer: 7, offers })));
    mount();
    // the other plans wait behind a button, so what they chose and the start button are close together
    const other = await screen.findByTestId('plan-choose-other');
    expect(screen.queryByTestId('plan-offer-standard_year')).toBeNull();
    fireEvent.click(other);
    fireEvent.click(screen.getByTestId('plan-offer-standard_year'));
    expect(text(screen.getByTestId('plan-start'))).toBe('Start free trial, then pay £278 a year');
    // and a reload keeps the one they picked
    expect(new URL(document.URL).search).toBe('?choose=standard_year');
    // as does "Try again" when the plan couldn't be read
    request.mockResolvedValueOnce(reply({}, 409));
    request.mockResolvedValueOnce(reply({}, 500));
    fireEvent.click(screen.getByTestId('plan-start'));
    const failed = await screen.findByTestId('plan-error');
    request.mockResolvedValueOnce(reply(plan({ ...none, trialUsed: false, trialOffer: 7, offers })));
    fireEvent.click(failed.querySelector('button')!);
    expect(text(await screen.findByTestId('plan-start'))).toBe('Start free trial, then pay £278 a year');
    window.history.replaceState(null, '', '/');
  });

  it('offers no other plan while Standard is the only one on sale, or while the plan is ending or unpaid', async () => {
    for (const other of [{ offers: [] }, { status: 'canceling' }, { status: 'past_due' }, { salesOpen: false }, { canManage: false }, { current: false }, { over: true }] as const) {
      request.mockResolvedValueOnce(reply(plan({ ...paying, ...other, ending: 'status' in other && other.status === 'canceling' })));
      mount();
      await screen.findByTestId('plan-current');
      expect(screen.queryByTestId('plan-change'), JSON.stringify(other)).toBeNull();
      cleanup();
    }
  });

  it('says what a move costs before the button, and sends back what it showed', async () => {
    request.mockResolvedValueOnce(reply(plan(paying)));
    mount();
    fireEvent.click(await screen.findByTestId('plan-change-open'));
    expect(screen.queryByTestId('plan-offer-standard')).toBeNull();
    expect(screen.queryByTestId('plan-move-confirm')).toBeNull();
    request.mockResolvedValueOnce(reply(quote()));
    fireEvent.click(screen.getByTestId('plan-offer-pro_month'));
    const button = await screen.findByTestId('plan-move-confirm');
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/move/quote', { method: 'POST', body: '{"plan":"pro_month"}' });
    expect(text(screen.getByTestId('plan-move'))).toBe('Before you move to ProWe take £13.34 today.');
    expect(text(button)).toBe('Move to Pro and pay £13.34 today with your Visa ending 4242');
    request.mockResolvedValueOnce(reply(plan({ ...paying, planId: 'pro_month', planName: 'Pro', channels: 30, price: { minor: 4900, currency: 'GBP' } })));
    fireEvent.click(button);
    await waitFor(() => expect(text(screen.getByTestId('plan-current-name'))).toBe('Pro'));
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/move', {
      method: 'POST', body: '{"plan":"pro_month","paysWith":"card:visa:4242","today":1334,"on":"2027-01-10"}' });
    // closed again, with nothing chosen
    expect(screen.queryByTestId('plan-offers')).toBeNull();
  });

  // OURS (2026-12-28)
  it('says a move failed also when billing can’t be reached and the offers have gone', async () => {
    for (const [now, through] of [[{ current: false }, false], [{ planId: 'pro_month', planName: 'Pro' }, true]] as const) {
      request.mockReset().mockResolvedValueOnce(reply(plan(paying))).mockResolvedValueOnce(reply(quote()));
      mount();
      fireEvent.click(await screen.findByTestId('plan-change-open'));
      fireEvent.click(screen.getByTestId('plan-offer-pro_month'));
      request.mockResolvedValueOnce(reply({ message: 'Billing could not be reached. Please try again shortly.' }, 503))
        .mockResolvedValueOnce(reply(plan({ ...paying, ...now })));
      fireEvent.click(await screen.findByTestId('plan-move-confirm'));
      if (through) await waitFor(() => expect(text(screen.getByTestId('plan-current-name'))).toBe('Pro'));
      else expect(text(await screen.findByTestId('plan-action-message'))).toBe('Billing could not be reached. Please try again shortly.');
      expect(!!screen.queryByTestId('plan-action-message')).toBe(!through);
      cleanup();
    }
  });

  it('shows why a move is refused, and gives no button for it', async () => {
    request.mockResolvedValueOnce(reply(plan(paying)));
    mount();
    fireEvent.click(await screen.findByTestId('plan-change-open'));
    request.mockResolvedValueOnce(reply({ message: 'Remove 2 first, then change your plan.' }, 409));
    fireEvent.click(screen.getByTestId('plan-offer-pro_month'));
    expect(text(await screen.findByTestId('plan-move-refused'))).toBe('Remove 2 first, then change your plan.');
    expect(screen.queryByTestId('plan-move-confirm')).toBeNull();
  });

  it('says which plans they can invite their team on', async () => {
    for (const teamMembers of [true, false]) {
      request.mockResolvedValueOnce(reply(plan({ ...paying, offers: offers.map((offer) => ({ ...offer, teamMembers })) })));
      mount();
      fireEvent.click(await screen.findByTestId('plan-change-open'));
      expect(text(screen.getByTestId('plan-offer-pro_month')).includes('Up to 30 connected channels, and you can invite your team')).toBe(teamMembers);
      cleanup();
    }
  });

  it('shows a move that is booked, with its own price, and lets them stay', async () => {
    const next = { id: 'pro_year', name: 'Pro', minor: 47000, interval: 'year', channels: 30, on: '2027-01-10' } as const;
    request.mockResolvedValueOnce(reply(plan({ ...paying, next })));
    mount();
    expect(text(await screen.findByTestId('plan-next'))).toBe(
      'You’re moving to Pro on 10/01/2027. £470 is charged then, and every year after that until you cancel.Stay on Standard');
    // not "Renews on … at £29", and no second move
    expect(screen.queryByTestId('plan-renews')).toBeNull();
    expect(screen.queryByTestId('plan-change')).toBeNull();
    request.mockResolvedValueOnce(reply(plan(paying)));
    fireEvent.click(screen.getByTestId('plan-stay'));
    expect(await screen.findByTestId('plan-renews')).toBeTruthy();
    expect(request).toHaveBeenLastCalledWith('/ours/plan/subscription/stay', { method: 'POST' });
    cleanup();
    // a smaller plan's channels count from now on
    request.mockResolvedValueOnce(reply(plan({ ...paying, planId: 'pro_month', planName: 'Pro', channels: 30, offers: [...offers], next: { ...next, id: 'standard', name: 'Standard', minor: 2900, interval: 'month', channels: 5 } })));
    mount();
    expect(text(await screen.findByTestId('plan-next'))).toContain('£29 is charged then, and every month after that until you cancel. Until then you can’t connect more than 5 channels.');
  });

  it('says when they can change plan while the free trial runs, and offers no move', async () => {
    request.mockResolvedValueOnce(reply(plan({ offers: [...offers] })));
    mount();
    expect(text(await screen.findByTestId('plan-change-later'))).toBe('You can change plan once your free trial ends. If you don’t want to pay for Standard first, cancel it before then and choose another plan when the trial ends.');
    expect(screen.queryByTestId('plan-change')).toBeNull();
    cleanup();
    // nothing to change to while Standard is the only one
    request.mockResolvedValueOnce(reply(plan({})));
    mount();
    await screen.findByTestId('plan-trial');
    expect(screen.queryByTestId('plan-change-later')).toBeNull();
  });

  it('names everything they get back when they have paid more than once', async () => {
    request.mockResolvedValueOnce(reply(plan({ ...paying, planId: 'pro_month', planName: 'Pro', price: { minor: 4900, currency: 'GBP' }, refundUntil: '2027-01-17', refundMinor: 4234 })));
    confirm.mockResolvedValueOnce(false);
    mount();
    fireEvent.click(await screen.findByTestId('plan-refund-cancel'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toContain('we refund the £42.34 you’ve paid in full within 14 days.');
    cleanup();
    // not known just now
    request.mockResolvedValueOnce(reply(plan({ ...paying, refundUntil: '2027-01-17', refundMinor: null })));
    confirm.mockResolvedValueOnce(false);
    mount();
    fireEvent.click(await screen.findByTestId('plan-refund-cancel'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(confirm.mock.calls[1][0]).toContain('we refund what you’ve paid in full within 14 days.');
    cleanup();
    // a year can have been paid for in two payments
    request.mockResolvedValueOnce(reply(plan({ ...paying, planId: 'standard_year', interval: 'year', price: { minor: 27800, currency: 'GBP' }, refundUntil: '2027-01-17', refundMinor: 27800 })));
    confirm.mockResolvedValueOnce(false);
    mount();
    fireEvent.click(await screen.findByTestId('plan-refund-cancel'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(3));
    expect(confirm.mock.calls[2][0]).toContain('we refund the £278 you’ve paid in full within 14 days.');
  });

  it('talks about how it is paid for when only that changes', async () => {
    request.mockResolvedValueOnce(reply(plan({ ...paying, planId: 'standard', planName: 'Standard' })));
    mount();
    fireEvent.click(await screen.findByTestId('plan-change-open'));
    // the button is gone, so the focus is in the choices
    expect(document.activeElement).toBe(screen.getByTestId('plan-pay-month'));
    fireEvent.click(screen.getByTestId('plan-pay-year'));
    // against the plan they have, which isn't in the list
    expect(text(screen.getByTestId('plan-offer-standard_year'))).toBe('Standard£278 a yearUp to 5 connected channels. £70 less than 12 monthly payments');
    // the credit goes down as they read, so the most it can be
    request.mockResolvedValueOnce(reply(quote({ plan: 'standard_year', today: 26838, on: '2027-12-24' })));
    fireEvent.click(screen.getByTestId('plan-offer-standard_year'));
    expect(text(await screen.findByTestId('plan-move-confirm'))).toBe('Change to paying yearly and pay up to £268.38 today with your Visa ending 4242');
    expect(text(screen.getByTestId('plan-move'))).toContain('Before you change to paying yearly');
    // by the month is the plan they have, so nothing is chosen
    fireEvent.click(screen.getByTestId('plan-pay-month'));
    expect(screen.queryByTestId('plan-move')).toBeNull();
    fireEvent.click(screen.getByTestId('plan-pay-year'));
    request.mockResolvedValueOnce(reply(quote({ plan: 'pro_year', today: 46038, on: '2027-12-24' })));
    fireEvent.click(screen.getByTestId('plan-offer-pro_year'));
    await waitFor(() => expect(text(screen.getByTestId('plan-move-confirm'))).toBe('Move to Pro and pay up to £460.38 today with your Visa ending 4242'));
    fireEvent.click(screen.getByTestId('plan-change-close'));
    expect(document.activeElement).toBe(screen.getByTestId('plan-change-open'));
    cleanup();
    request.mockResolvedValueOnce(reply(plan({ ...paying, planId: 'standard_year', planName: 'Standard', interval: 'year', price: { minor: 27800, currency: 'GBP' } })));
    mount();
    fireEvent.click(await screen.findByTestId('plan-change-open'));
    fireEvent.click(screen.getByTestId('plan-pay-month'));
    request.mockResolvedValueOnce(reply(quote({ plan: 'standard', today: null, lines: ['Nothing is taken today.'] })));
    fireEvent.click(screen.getByTestId('plan-offer-standard'));
    expect(text(await screen.findByTestId('plan-move-confirm'))).toBe('Pay for Standard monthly from 10/01/2027');
    cleanup();
    const next = { id: 'standard_year', name: 'Standard', minor: 27800, interval: 'year', channels: 5, on: '2027-01-10' } as const;
    request.mockResolvedValueOnce(reply(plan({ ...paying, planName: 'Standard', next })));
    mount();
    expect(text(await screen.findByTestId('plan-next'))).toBe(
      'You’re changing to paying for Standard by the year on 10/01/2027. £278 is charged then, and every year after that until you cancel.Keep paying monthly');
  });

  it('still reads a plan from a server that isn’t on this version yet', async () => {
    const { offers: _o, interval: _i, next: _n, planName: _p, refundMinor: _r, trialPosts: _t, ...older } = plan({ ...paying, refundUntil: '2027-01-17' });
    request.mockResolvedValueOnce(reply(older));
    confirm.mockResolvedValueOnce(false);
    mount();
    expect(text(await screen.findByTestId('plan-current-name'))).toBe('Standard');
    fireEvent.click(screen.getByTestId('plan-refund-cancel'));
    await waitFor(() => expect(confirm.mock.calls[0][0]).toContain('your £29 payment'));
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
    // nothing beside it reads like the plan still has to be started
    for (const id of ['plan-start', 'plan-none', 'plan-trial-offer', 'plan-pay-terms']) expect(screen.queryByTestId(id)).toBeNull();
  });
});
