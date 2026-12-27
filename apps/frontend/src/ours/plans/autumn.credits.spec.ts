// @vitest-environment jsdom
// OURS (2026-12-27): credits on the plan screen, with offline replies and the
// real SWR cache.
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { PlanPage } from './plan.page';
import type { AutumnPlan, Credits } from './plans.hooks';

const request = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ orgId: 'a', search: '', router: { replace: vi.fn() } }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => session }));
vi.mock('next/navigation', () => ({
  useRouter: () => session.router,
  useSearchParams: () => new URLSearchParams(session.search),
}));

const plan = (overrides: Partial<AutumnPlan> = {}): AutumnPlan => ({
  organizationId: 'a', mode: 'autumn', canManage: true, testPayments: false, status: 'active', current: true, ending: false,
  salesOpen: true, paysWith: 'card:visa:4242', trialEndsAt: null, periodEnd: '2027-01-24', trialUsed: true, trialElsewhere: false,
  trialOffer: null, trialCharges: true, agreement: null, country: 'GB', closedCountries: [], refundUntil: null, refundMinor: null, refundBy: null,
  planId: 'standard', planName: 'Standard', interval: 'month', next: null, offers: [], price: { minor: 2900, currency: 'GBP' },
  pricing: { locale: 'en-GB', vatRegistered: false, vatRate: 0.2 }, channels: 5, card: { brand: 'visa', last4: '4242' }, invoices: [],
  credits: true, ...overrides,
});
const spending = (overrides: Partial<NonNullable<Credits['spending']>> = {}) => ({ cap: 5000, spent: 0, highestCap: 50_000, ...overrides });
const credits = (overrides: Partial<Credits> = {}): Credits => ({
  organizationId: 'a', used: 180, limit: 600, resetsOn: '2027-01-24', bought: 0, left: 420, canManage: true, salesOpen: true,
  packs: [500, 1000, 2500].map((n) => ({ id: `credits_${n}`, credits: n, minor: n })),
  uses: [{ name: 'Photo advert: A tidy table', credits: 20 }], spending: spending(), confirming: false, ...overrides,
});
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const text = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ');

// answers by address, the last one given again and again
let answers: Record<string, (() => Response)[]>;
const answer = (path: string, ...bodies: (unknown | (() => Response))[]) => {
  answers[path] = bodies.map((body) => (typeof body === 'function' ? (body as () => Response) : () => reply(body)));
};
const calls = (path: string) => request.mock.calls.filter(([url]) => url === path);
const mount = () => render(createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } }, createElement(PlanPage)));

let location: { href: string };
beforeEach(() => {
  answers = {};
  request.mockReset();
  request.mockImplementation(async (path: string) => {
    const queue = answers[path];
    if (!queue) throw new Error(`Not expected: ${path}`);
    return (queue.length > 1 ? queue.shift()! : queue[0])();
  });
  session.router.replace.mockReset();
  session.search = '';
  setUserTimezone('Europe/London');
  location = { href: '' };
  vi.stubGlobal('location', location);
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 27, 12), toFake: ['Date'] });
  answer('/ours/plan/subscription', plan());
  answer('/ours/plan/credits', credits());
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Credits on the plan screen', () => {
  it('shows what is left, when more arrive and what they pay for', async () => {
    mount();
    expect(text(await screen.findByTestId('credits-left'))).toBe('420 left');
    expect(text(screen.getByTestId('credits-about'))).toBe('180 of 600 used this month600 new credits arrive on 24/01/2027.');
    expect(text(screen.getByTestId('credits-uses'))).toBe('Photo advert: A tidy table20 credits');
    expect(text(screen.getByTestId('credits-limit'))).toContain('Your monthly limit for buying credits is £50.');
  });

  it('says nothing about credits while they are switched off', async () => {
    answer('/ours/plan/subscription', plan({ credits: false }));
    mount();
    await screen.findByTestId('plan-current');
    expect(screen.queryByTestId('plan-credits')).toBeNull();
    expect(calls('/ours/plan/credits')).toHaveLength(0);
  });

  it('shows only bought ones when the plan includes none', async () => {
    answer('/ours/plan/credits', credits({ used: 0, limit: 0, resetsOn: null, bought: 500, left: 500, uses: [] }));
    mount();
    expect(text(await screen.findByTestId('credits-left'))).toBe('500 left');
    expect(text(screen.getByTestId('credits-about'))).toBe('');
    expect(screen.queryByRole('progressbar', { name: 'Credits in your plan' })).toBeNull();
    expect(screen.queryByTestId('credits-uses')).toBeNull();
  });

  it('charges the saved card once, after saying what it costs and how to get it back', async () => {
    mount();
    fireEvent.click(await screen.findByTestId('credits-buy-open'));
    const terms = text(screen.getByTestId('credits-terms'));
    expect(terms).toContain('This is one payment. It doesn’t repeat.');
    expect(terms).toContain('within 14 days, we’ll refund the credits you haven’t used');
    expect(terms).not.toContain('Stripe’s secure page');
    const pay = screen.getByTestId('credits-buy-confirm');
    expect(text(pay)).toBe('Pay £10 for 1,000 credits with your Visa ending 4242');
    fireEvent.click(screen.getByTestId('credits-pack-500').querySelector('input')!);
    expect(text(pay)).toBe('Pay £5 for 500 credits with your Visa ending 4242');
    answer('/ours/plan/subscription/credits', plan());
    answer('/ours/plan/credits', credits({ bought: 500, left: 920, spending: spending({ spent: 500 }) }));
    fireEvent.click(pay);
    fireEvent.click(pay);
    expect(text(await screen.findByTestId('credits-paid'))).toBe('Thank you. Your credits are ready to use.');
    expect(calls('/ours/plan/subscription/credits')).toEqual([
      ['/ours/plan/subscription/credits', { method: 'POST', body: '{"organizationId":"a","pack":"credits_500","paysWith":"card:visa:4242"}' }]]);
    expect(text(screen.getByTestId('credits-left'))).toBe('920 left');
    expect(text(screen.getByTestId('credits-about'))).toMatch(/^This includes 500 you bought\.180 of 600 used/);
    expect(text(screen.getByTestId('credits-limit'))).toContain('You’ve spent £5 this month.');
    expect(screen.queryByTestId('credits-buy')).toBeNull();
  });

  it('goes to Stripe’s page without a saved card', async () => {
    answer('/ours/plan/subscription', plan({ paysWith: null, card: null }));
    mount();
    fireEvent.click(await screen.findByTestId('credits-buy-open'));
    expect(text(screen.getByTestId('credits-terms'))).toContain('You’ll pay on Stripe’s secure page.');
    answer('/ours/plan/subscription/credits', plan({ redirect: 'https://checkout.stripe.com/c/1' }));
    fireEvent.click(screen.getByTestId('credits-buy-confirm'));
    await waitFor(() => expect(location.href).toBe('https://checkout.stripe.com/c/1'));
    expect(screen.queryByTestId('credits-paid')).toBeNull();
  });

  it('says why a payment was refused, in one place', async () => {
    mount();
    fireEvent.click(await screen.findByTestId('credits-buy-open'));
    answer('/ours/plan/subscription/credits', () => reply({ message: 'Your card couldn’t be charged.' }, 409));
    fireEvent.click(screen.getByTestId('credits-buy-confirm'));
    expect(text(await screen.findByTestId('credits-message'))).toBe('Your card couldn’t be charged.');
    expect(screen.queryByTestId('plan-action-message')).toBeNull();
    expect(screen.queryByTestId('credits-paid')).toBeNull();
    // still there to try again
    expect(screen.getByTestId('credits-buy-confirm')).toBeTruthy();
  });

  it('confirms a payment made on Stripe’s page, and never offers a second one meanwhile', async () => {
    session.search = 'credits=success';
    answer('/ours/plan/credits', credits({ confirming: true }), credits({ bought: 1000, left: 1420 }));
    mount();
    expect(text(await screen.findByTestId('credits-paid'))).toContain('We’re confirming your payment');
    expect(screen.queryByTestId('credits-buy-open')).toBeNull();
    expect(session.router.replace).toHaveBeenCalledWith('/plan');
    await waitFor(() => expect(text(screen.getByTestId('credits-paid'))).toBe('Thank you. Your credits are ready to use.'), { timeout: 5000 });
    expect(text(screen.getByTestId('credits-left'))).toBe('1,420 left');
  }, 10_000);

  it('holds back what would go over the monthly limit', async () => {
    answer('/ours/plan/credits', credits({ spending: spending({ cap: 1500, spent: 700 }) }));
    mount();
    fireEvent.click(await screen.findByTestId('credits-buy-open'));
    expect(text(screen.getByTestId('credits-pack-1000'))).toContain('Over your monthly limit');
    expect((screen.getByTestId('credits-pack-1000').querySelector('input') as HTMLInputElement).disabled).toBe(true);
    expect(text(screen.getByTestId('credits-buy-confirm'))).toContain('Pay £5 for 500 credits');
    cleanup();
    answer('/ours/plan/credits', credits({ spending: spending({ cap: 0 }) }));
    mount();
    fireEvent.click(await screen.findByTestId('credits-buy-open'));
    expect(text(screen.getByTestId('credits-over'))).toContain('You’ve reached your monthly limit.');
    expect(screen.queryByTestId('credits-buy-confirm')).toBeNull();
  });

  it('changes the monthly limit, in whole pounds up to the most allowed', async () => {
    mount();
    fireEvent.click(await screen.findByTestId('credits-limit-change'));
    const input = screen.getByTestId('credits-limit-input');
    const save = screen.getByTestId('credits-limit-save') as HTMLButtonElement;
    expect((input as HTMLInputElement).value).toBe('50');
    for (const wrong of ['501', '12.5', '-1', 'ten', '']) {
      fireEvent.change(input, { target: { value: wrong } });
      expect(save.disabled).toBe(true);
    }
    fireEvent.change(input, { target: { value: '100' } });
    answer('/ours/plan/credits/limit', () => reply({}, 500), credits({ spending: spending({ cap: 10_000 }) }));
    fireEvent.click(save);
    expect(text(await screen.findByTestId('credits-limit-message'))).toBe('We couldn’t save your limit. Please try again.');
    fireEvent.click(save);
    await waitFor(() => expect(text(screen.getByTestId('credits-limit'))).toContain('Your monthly limit for buying credits is £100.'));
    expect(request).toHaveBeenLastCalledWith('/ours/plan/credits/limit', { method: 'PUT', body: '{"organizationId":"a","cap":10000}' });
  });

  it('says why credits can’t be bought just now', async () => {
    for (const [state, words] of [
      [{ status: 'trialing', trialEndsAt: '2027-01-03' }, 'You can buy more once your free trial ends on 03/01/2027.'],
      [{ status: 'none', planId: null }, 'You need a plan to buy credits.'],
      [{ status: 'past_due' }, 'Your last payment didn’t go through. Update your card on your billing page to buy credits.'],
      [{ status: 'canceling', ending: true }, 'Your plan is set to end. Keep it to buy more credits.'],
    ] as [Partial<AutumnPlan>, string][]) {
      answer('/ours/plan/subscription', plan(state));
      mount();
      expect(text(await screen.findByTestId('credits-not-yet'))).toBe(words);
      expect(screen.queryByTestId('credits-buy-open')).toBeNull();
      cleanup();
    }
  });

  it('keeps buying to admins, and stops while none are on sale', async () => {
    answer('/ours/plan/credits', credits({ canManage: false }));
    mount();
    expect(text(await screen.findByTestId('plan-credits'))).toContain('Only an admin of your team can buy credits.');
    expect(screen.queryByTestId('credits-limit')).toBeNull();
    cleanup();
    answer('/ours/plan/credits', credits({ salesOpen: false }));
    mount();
    await screen.findByTestId('credits-left');
    for (const id of ['credits-buy-open', 'credits-limit', 'credits-not-yet']) expect(screen.queryByTestId(id)).toBeNull();
  });

  it('keeps the plan on screen when credits can’t be loaded, and tries again', async () => {
    answer('/ours/plan/credits', () => reply({}, 500), credits());
    mount();
    const problem = await screen.findByTestId('credits-error');
    expect(screen.getByTestId('plan-current')).toBeTruthy();
    fireEvent.click(problem.querySelector('button')!);
    expect(text(await screen.findByTestId('credits-left'))).toBe('420 left');
  });

  it('names a receipt for credits in the invoices', async () => {
    answer('/ours/plan/subscription', plan({
      invoices: [{ id: 'in_9', date: '2026-12-27', minor: 1000, currency: 'GBP', status: 'paid', url: null, credits: 1000 }],
    }));
    mount();
    expect(text(await screen.findByTestId('plan-invoices'))).toContain('27/12/20261,000 credits£10Paid');
  });
});
