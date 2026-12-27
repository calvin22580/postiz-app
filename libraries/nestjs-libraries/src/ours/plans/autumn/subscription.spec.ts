// OURS (2026-12-20): the Autumn plan screen's service and client calls
// (step 5). Fake Autumn replies, no network or credentials.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { autumn, AutumnUnavailable } from './client';
import { newOwnerLanding } from '../plans.config';
import { trialFingerprint } from './customers';
import { STANDARD_OFFER } from './offers';
import { AutumnSubscription } from './subscription';

const api = 'https://api.useautumn.com/v1/';
const request = vi.fn<typeof fetch>();
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const calls = () => request.mock.calls.map(([url, options]) => ({
  method: String(url).slice(api.length), body: JSON.parse(String(options?.body)),
}));
const now = Date.UTC(2026, 11, 20, 12);
const today = '20/12/2026';
const withTrial = '20/12/2026 27/12/2026';
const day = 86_400_000;
const org = 'org-1';

function standard(overrides: Record<string, unknown> = {}) {
  return {
    plan_id: 'standard', status: 'active', add_on: false, scope: 'customer', past_due: false, canceled_at: null, started_at: now,
    trial_ends_at: now + 7 * day, current_period_end: now + 7 * day, ...overrides,
  };
}
const paid = () => standard({ trial_ends_at: null, current_period_end: now + 30 * day });
const visa = { type: 'card', is_default: true, card: { brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030 } };
const invoice = (overrides: Record<string, unknown> = {}) => ({
  stripe_id: 'in_1', plan_ids: ['standard'], status: 'paid', total: 29, currency: 'gbp', created_at: now - day,
  hosted_invoice_url: 'https://invoice.stripe.com/i/1', ...overrides,
});
function customer(subscriptions: unknown[] = [], extra: Record<string, unknown> = {}) {
  return {
    id: org, env: 'sandbox', currency: 'gbp', subscriptions,
    balances: subscriptions.length ? {
      channels: { feature_id: 'channels', granted: 5, remaining: 4, usage: 1, unlimited: false, next_reset_at: null },
    } : {},
    trials_used: [], payment_methods: [], invoices: [], ...extra,
  };
}

function service(row: Record<string, unknown> | null = { state: 'ready' }) {
  const repository = {
    find: vi.fn().mockResolvedValue(row && { organizationId: org, planId: null, status: 'none', trialEndsAt: null,
      periodEnd: null, currency: 'gbp', trialFingerprint: null, ...row }),
    save: vi.fn().mockResolvedValue(undefined),
    reversalHold: vi.fn().mockResolvedValue(false),
    importLegacy: vi.fn().mockResolvedValue(null),
    closure: vi.fn().mockResolvedValue(null),
    owner: vi.fn().mockResolvedValue({ name: 'Bakery', email: 'jo@bakery.test' }),
    trialOpen: vi.fn().mockResolvedValue(true),
    claimTrial: vi.fn().mockResolvedValue(true),
    fenceChange: vi.fn().mockResolvedValue(new Date(now + 120_000)),
    clearChange: vi.fn().mockResolvedValue(undefined),
    saveCountry: vi.fn().mockResolvedValue(undefined),
    refundedInvoices: vi.fn().mockResolvedValue([]), askRefund: vi.fn().mockResolvedValue(true),
  };
  const customers = {
    create: vi.fn().mockResolvedValue(false),
    keep: vi.fn().mockImplementation(async (_org: string, plan: unknown) => plan),
  };
  const plans = { channelsUsed: vi.fn().mockResolvedValue(1), noteReview: vi.fn().mockResolvedValue(undefined) };
  const notices = { refundAsked: vi.fn().mockResolvedValue(undefined) };
  const topUps = {
    record: vi.fn().mockResolvedValue(undefined), assertCanBuy: vi.fn().mockResolvedValue(undefined), buying: vi.fn().mockResolvedValue(undefined),
  };
  return {
    subscription: new AutumnSubscription(repository as never, customers as never, plans as never, notices as never, topUps as never),
    repository, customers, plans, notices, topUps,
  };
}

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_test_fake');
  vi.stubEnv('JWT_SECRET', 'test-secret');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test/');
  vi.stubEnv('OURS_VAT_REGISTERED', '');
  vi.useFakeTimers({ now, toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Autumn client: billing pages', () => {
  it('opens checkout with a page only when payment is needed, and comes back to the plan screen', async () => {
    request.mockResolvedValue(reply({ customer_id: org, payment_url: 'https://checkout.stripe.com/c/1' }));
    await expect(autumn.checkout(org, 'standard', 'https://app.example.test/plan?checkout=success'))
      .resolves.toEqual({ customer_id: org, payment_url: 'https://checkout.stripe.com/c/1' });
    expect(calls()[0]).toEqual({ method: 'billing.attach', body: {
      customer_id: org, plan_id: 'standard', redirect_mode: 'if_required',
      success_url: 'https://app.example.test/plan?checkout=success', free_trial: null,
      checkout_session_params: { allow_promotion_codes: false, adaptive_pricing: { enabled: false } },
    } });
  });

  it('refuses a page that is not Stripe’s over https, or belongs to another customer', async () => {
    for (const url of ['http://billing.stripe.com/p', 'https://stripe.com.evil.test/p', 'https://evil.test/stripe.com']) {
      request.mockResolvedValueOnce(reply({ customer_id: org, url }));
      await expect(autumn.portal(org, 'https://app.example.test/plan')).rejects.toBeInstanceOf(AutumnUnavailable);
    }
    request.mockResolvedValueOnce(reply({ customer_id: 'org-2', url: 'https://billing.stripe.com/p' }));
    await expect(autumn.portal(org, 'https://app.example.test/plan')).rejects.toBeInstanceOf(AutumnUnavailable);
    request.mockResolvedValueOnce(reply({ customer_id: org, payment_url: 'javascript:alert(1)' }));
    await expect(autumn.checkout(org, 'standard', 'https://x.test')).rejects.toBeInstanceOf(AutumnUnavailable);
    request.mockResolvedValueOnce(reply({ customer_id: 'org-2', payment_url: null }));
    await expect(autumn.checkout(org, 'standard', 'https://x.test')).rejects.toBeInstanceOf(AutumnUnavailable);
    request.mockResolvedValueOnce(reply({ customer_id: 'org-2', payment_url: null }));
    await expect(autumn.startTrial(org, 'standard', 'https://x.test')).rejects.toBeInstanceOf(AutumnUnavailable);
    request.mockResolvedValueOnce(reply({ customer_id: 'org-2' }));
    await expect(autumn.cancel(org, 'standard', 'uncancel')).rejects.toBeInstanceOf(AutumnUnavailable);
  });

  it('sends the documented bodies for the free trial, the billing page and cancelling', async () => {
    request.mockResolvedValueOnce(reply({ customer_id: org, payment_url: 'https://checkout.stripe.com/s/1' }));
    request.mockResolvedValueOnce(reply({ customer_id: org, url: 'https://billing.stripe.com/p/1' }));
    request.mockResolvedValueOnce(reply({ customer_id: org }));
    expect((await autumn.startTrial(org, 'standard', 'https://a.test/plan')).payment_url).toBe('https://checkout.stripe.com/s/1');
    expect(await autumn.portal(org, 'https://a.test/plan')).toBe('https://billing.stripe.com/p/1');
    await autumn.cancel(org, 'standard', 'cancel_end_of_cycle');
    expect(calls()).toEqual([
      // a card up front, nothing today, Standard charged when the trial ends
      { method: 'billing.attach', body: {
        customer_id: org, plan_id: 'standard', redirect_mode: 'if_required', success_url: 'https://a.test/plan',
        customize: { free_trial: { duration_length: 7, duration_type: 'day', card_required: true, on_end: 'bill' } },
        checkout_session_params: { allow_promotion_codes: false, adaptive_pricing: { enabled: false } },
      } },
      { method: 'billing.open_customer_portal', body: { customer_id: org, return_url: 'https://a.test/plan' } },
      { method: 'billing.update', body: { customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' } },
    ]);
  });

  it('reads the card and invoices with the plan, and refuses a reply without them', async () => {
    request.mockResolvedValueOnce(reply(customer([standard()], { payment_methods: [visa], invoices: [invoice()] })));
    const read = await autumn.billingCustomer(org);
    expect(read.payment_methods[0].card).toEqual({ brand: 'visa', last4: '4242' });
    expect(calls()[0].body).toEqual({ customer_id: org, expand: ['trials_used', 'payment_methods', 'invoices'] });
    const { invoices: _gone, ...partial } = customer([standard()]);
    request.mockResolvedValueOnce(reply(partial));
    await expect(autumn.billingCustomer(org)).rejects.toBeInstanceOf(AutumnUnavailable);
  });
});

describe('AutumnSubscription.overview', () => {
  it('shows the trial, the card and Standard invoices only, newest first, for an admin', async () => {
    const { subscription, customers } = service();
    request.mockResolvedValue(reply(customer([standard()], {
      payment_methods: [visa],
      trials_used: [{ plan_id: 'standard' }],
      invoices: [
        invoice({ stripe_id: 'in_old', created_at: now - 40 * day }),
        invoice({ stripe_id: 'in_new', hosted_invoice_url: 'http://not-safe' }),
        invoice({ stripe_id: 'in_draft', status: 'draft' }),
        invoice({ stripe_id: 'in_other', plan_ids: ['extra'] }),
      ],
    })));
    const view = await subscription.overview(org, true);
    expect(view).toMatchObject({
      organizationId: org, mode: 'autumn', status: 'trialing', current: true, testPayments: true,
      trialEndsAt: '2026-12-27', trialUsed: true, channels: 5,
      price: { minor: STANDARD_OFFER.minor, currency: 'GBP' }, card: { brand: 'visa', last4: '4242' },
      paysWith: 'card:visa:4242', salesOpen: true, trialOffer: null, trialCharges: true,
    });
    expect(view.invoices.map((i) => [i.id, i.url])).toEqual([['in_new', null], ['in_old', 'https://invoice.stripe.com/i/1']]);
    expect(view.invoices[0]).toMatchObject({ minor: 2900, currency: 'GBP', date: '2026-12-19', credits: null });
    expect(customers.keep).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'trialing' }), expect.any(Date), expect.objectContaining({ state: 'ready' }));
  });

  // OURS (2026-12-25): Autumn goes on calling a refunded invoice paid
  it('says what was refunded on a paid invoice, in full or in part', async () => {
    const { subscription } = service();
    const refundOf = async (overrides: Record<string, unknown>) => {
      request.mockResolvedValueOnce(reply(customer([paid()], { invoices: [invoice(overrides)] })));
      const [shown] = (await subscription.overview(org, true)).invoices;
      return [shown.status, shown.minor, shown.refund];
    };
    expect(await refundOf({ amount_paid: 29, refunded_amount: 29 })).toEqual(['paid', 2900, { minor: 2900, full: true }]);
    expect(await refundOf({ amount_paid: 29, refunded_amount: 9.35 })).toEqual(['paid', 2900, { minor: 935, full: false }]);
    // all but a penny is still part
    expect(await refundOf({ amount_paid: 29, refunded_amount: 28.99 })).toEqual(['paid', 2900, { minor: 2899, full: false }]);
    // an old invoice, from before Autumn kept what was paid
    expect(await refundOf({ amount_paid: null, refunded_amount: 29 })).toEqual(['paid', 2900, { minor: 2900, full: true }]);
    // less was taken than the total (a credit covered the rest), and all of it went back
    expect(await refundOf({ amount_paid: 20, refunded_amount: 20 })).toEqual(['paid', 2900, { minor: 2000, full: true }]);
    expect(await refundOf({ amount_paid: 29, refunded_amount: 0 })).toEqual(['paid', 2900, null]);
    expect(await refundOf({ status: 'void', amount_paid: 0, refunded_amount: 0 })).toEqual(['void', 2900, null]);
    // the plan still shows when Autumn leaves the amounts out, or sends something else
    expect(await refundOf({})).toEqual(['paid', 2900, null]);
    expect(await refundOf({ amount_paid: '29', refunded_amount: 'all' })).toEqual(['paid', 2900, null]);
  });

  // OURS (2026-12-22)
  it('says a trial was used only for the workspace that had it', async () => {
    const { subscription } = service();
    request.mockResolvedValueOnce(reply(customer([], { trials_used: [{ plan_id: 'standard', customer_id: 'org-2' }] })));
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'none', trialUsed: false, trialElsewhere: true, trialOffer: null });
    request.mockResolvedValueOnce(reply(customer([], { trials_used: [{ plan_id: 'standard', customer_id: org }] })));
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'none', trialUsed: true, trialElsewhere: false, trialOffer: null });
  });

  it('never shows the card or invoices to someone who is not an admin', async () => {
    const { subscription } = service();
    request.mockResolvedValue(reply(customer([paid()], { payment_methods: [visa], invoices: [invoice()] })));
    const view = await subscription.overview(org, false);
    expect(view).toMatchObject({ status: 'active', card: null, paysWith: null, invoices: [] });
    expect(calls()[0].body.expand).toEqual(['trials_used']);
  });

  it('shows the saved copy, marked out of date, when Autumn is away', async () => {
    const { subscription, customers } = service({
      state: 'ready', planId: 'standard', status: 'active', periodEnd: new Date(now + 30 * day), trialFingerprint: 'kt1_x',
      balances: { channels: { granted: 5, remaining: 4, resetsAt: null } },
    });
    request.mockRejectedValue(new Error('offline'));
    const view = await subscription.overview(org, true);
    expect(view).toMatchObject({
      status: 'active', current: false, trialUsed: true, periodEnd: '2027-01-19', card: null, channels: 5,
    });
    expect(customers.keep).not.toHaveBeenCalled();
  });

  it('says a saved plan is ending when Autumn is away, unpaid ones too', async () => {
    request.mockRejectedValue(new Error('offline'));
    for (const [status, ending, shown] of [
      ['canceling', false, true], ['past_due', true, true], ['past_due', false, false], ['active', true, false],
    ] as const) {
      const { subscription } = service({ state: 'ready', planId: 'standard', status, ending, periodEnd: new Date(now + 30 * day) });
      expect(await subscription.overview(org, true)).toMatchObject({ status, ending: shown, current: false });
    }
  });

  // OURS (2026-12-24): it is the next payment's date on the screen
  it('gives an unpaid plan’s period only until the moment it ends', async () => {
    request.mockRejectedValue(new Error('offline'));
    for (const [status, end, shown] of [
      ['past_due', now + 60_000, '2026-12-20'], ['past_due', now - 60_000, null], ['canceling', now - 60_000, '2026-12-20'],
    ] as const) {
      const { subscription } = service({ state: 'ready', planId: 'standard', status, ending: true, trialEndsAt: new Date(end), periodEnd: new Date(end) });
      expect(await subscription.overview(org, true)).toMatchObject({ status, periodEnd: shown });
    }
  });

  it('sets up a pending workspace now, and says so while it is not done', async () => {
    const { subscription, customers } = service({ state: 'pending' });
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'setting-up' });
    expect(customers.create).toHaveBeenCalledWith(org);
    expect(request).not.toHaveBeenCalled();
  });

  it('says a workspace left for a person is not set up, and creates nothing', async () => {
    const { subscription, customers, repository } = service(null);
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'unavailable' });
    expect(repository.importLegacy).toHaveBeenCalledWith(org);
    expect(customers.create).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('brings in a workspace from before the move and sets it up straight away', async () => {
    const { subscription, customers, repository } = service(null);
    repository.importLegacy.mockResolvedValueOnce({ organizationId: org, state: 'pending' });
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'setting-up' });
    expect(customers.create).toHaveBeenCalledWith(org);
  });
});

describe('AutumnSubscription changes', () => {
  const used = { trials_used: [{ plan_id: 'standard' }] };

  it('starts the free trial on Stripe’s page, claiming it for this address first', async () => {
    const { subscription, repository } = service();
    request
      .mockResolvedValueOnce(reply(customer()))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: 'https://checkout.stripe.com/c/1' }));
    expect((await subscription.start(org, true, null, true, 'GB', withTrial)).redirect).toBe('https://checkout.stripe.com/c/1');
    expect(repository.claimTrial).toHaveBeenCalledWith(org, trialFingerprint('jo@bakery.test'));
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'billing.attach']);
    expect(calls()[1].body.customize.free_trial).toEqual({
      duration_length: 7, duration_type: 'day', card_required: true, on_end: 'bill',
    });
  });

  it('never charges someone shown the free trial, nor starts a trial for someone shown a payment', async () => {
    const shownTrial = async (extra: object, change: (r: ReturnType<typeof service>['repository']) => void = () => {}) => {
      const { subscription, repository } = service();
      change(repository);
      request.mockReset().mockResolvedValue(reply(customer([], extra)));
      await expect(subscription.start(org, true, null, true, 'GB', withTrial)).rejects.toMatchObject({
        status: 409, message: expect.stringContaining('What you can start has changed'),
      });
      expect(calls().map((c) => c.method)).toEqual(['customers.get']);
    };
    await shownTrial(used);
    await shownTrial({}, (r) => r.trialOpen.mockResolvedValue(false));
    await shownTrial({}, (r) => r.owner.mockResolvedValue(null));
    // another workspace took it a moment ago
    await shownTrial({}, (r) => r.claimTrial.mockResolvedValue(false));

    const { subscription, repository } = service();
    request.mockReset().mockResolvedValue(reply(customer()));
    await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toMatchObject({ status: 409 });
    expect(calls().map((c) => c.method)).toEqual(['customers.get']);
    expect(repository.claimTrial).not.toHaveBeenCalled();
  });

  it('offers the free trial only while it can be started', async () => {
    const offer = async (r: ReturnType<typeof service>, body: unknown) => {
      request.mockReset().mockResolvedValue(reply(body));
      return (await r.subscription.overview(org, true)).trialOffer;
    };
    expect(await offer(service(), customer())).toBe(7);
    expect(await offer(service(), customer([], used))).toBeNull();
    expect(await offer(service(), customer([paid()]))).toBeNull();
    const taken = service();
    taken.repository.trialOpen.mockResolvedValue(false);
    expect(await offer(taken, customer())).toBeNull();
  });

  it('starts the trial on a saved card only when that card was shown, and again after leaving Stripe’s page', async () => {
    const { subscription, repository } = service();
    request.mockImplementation(async () => reply(customer([], { payment_methods: [visa] })));
    await expect(subscription.start(org, true, null, true, 'GB', withTrial)).rejects.toMatchObject({ status: 409 });
    expect(repository.claimTrial).not.toHaveBeenCalled();
    request.mockReset()
      .mockResolvedValueOnce(reply(customer([], { payment_methods: [visa] })))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null }))
      .mockResolvedValueOnce(reply(customer([standard()], { payment_methods: [visa], ...used })));
    expect(await subscription.start(org, true, 'card:visa:4242', true, 'GB', withTrial)).toMatchObject({ status: 'trialing', trialOffer: null });
    // already holding the address, as after leaving Stripe's page
    const again = service({ state: 'ready', trialFingerprint: trialFingerprint('jo@bakery.test') });
    request.mockReset()
      .mockResolvedValueOnce(reply(customer()))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: 'https://checkout.stripe.com/c/2' }));
    expect((await again.subscription.start(org, true, null, true, 'GB', withTrial)).redirect).toBe('https://checkout.stripe.com/c/2');
  });

  it('starts nothing when several payment methods are saved and none is the default', async () => {
    const { subscription } = service();
    const other = { ...visa, is_default: false };
    request.mockResolvedValue(reply(customer([], { payment_methods: [other, other] })));
    await expect(subscription.start(org, true, null, true, 'GB', withTrial)).rejects.toMatchObject({ status: 409 });
    expect(calls().map((c) => c.method)).toEqual(['customers.get']);
  });

  it('shows a trial from before the move as over at its end, and no old trial date on a paid plan', async () => {
    const past = standard({ trial_ends_at: now - 1000, current_period_end: now - 1000 });
    const carried = service({ state: 'ready', carriedTrialEndsAt: new Date(now - 1000) });
    request.mockResolvedValueOnce(reply(customer([past], used)));
    expect(await carried.subscription.overview(org, true)).toMatchObject({ status: 'none', trialEndsAt: null, trialOffer: null });
    // also once Autumn stops listing when the trial ended
    const kept = service({ state: 'ready', carriedTrialEndsAt: new Date(now - 1000), trialEndsAt: new Date(now - 1000), planStartedAt: new Date(now) });
    const unlisted = standard({ trial_ends_at: null, current_period_end: now - 1000 });
    request.mockResolvedValueOnce(reply(customer([unlisted], used)));
    expect(await kept.subscription.overview(org, true)).toMatchObject({ status: 'none' });
    request.mockResolvedValueOnce(reply(customer([unlisted], used)));
    await expect(kept.subscription.start(org, true, null, false, 'GB')).rejects.toMatchObject({ message: expect.stringContaining('has just ended') });
    // Autumn still lists it: nothing is changed, and each reason is true
    request.mockClear();
    for (const [act, reason] of [['start', 'has just ended'], ['cancel', 'no plan to cancel'], ['resume', 'isn’t set to end']] as const) {
      request.mockResolvedValueOnce(reply(customer([past], used)));
      await expect(carried.subscription[act](org, true, null, false, 'GB')).rejects.toMatchObject({ status: 409, message: expect.stringContaining(reason) });
    }
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'customers.get', 'customers.get']);
    // once it's gone, Standard can be bought, and cancelled like any other
    request
      .mockResolvedValueOnce(reply(customer([], used)))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: 'https://checkout.stripe.com/c/1' }));
    expect((await carried.subscription.start(org, true, null, false, 'GB', today)).redirect).toBe('https://checkout.stripe.com/c/1');
    const bought = { trial_ends_at: null, current_period_end: now + 30 * day };
    request
      .mockResolvedValueOnce(reply(customer([standard(bought)], used)))
      .mockResolvedValueOnce(reply({ customer_id: org }))
      .mockResolvedValueOnce(reply(customer([standard({ ...bought, canceled_at: now })], used)));
    expect(await carried.subscription.cancel(org, true)).toMatchObject({ status: 'canceling' });
    const { subscription } = service();
    request.mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: now - day, current_period_end: now + 30 * day, canceled_at: now })], used)));
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'canceling', trialEndsAt: null });
  });

  it('says a trial from before the move never charges, also from the saved copy', async () => {
    const { subscription } = service({ state: 'ready', status: 'trialing', planId: 'standard', carriedTrialEndsAt: new Date(now + day) });
    request.mockResolvedValueOnce(reply(customer([standard()], used)));
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'trialing', trialCharges: false });
    request.mockRejectedValueOnce(new Error('offline'));
    expect(await subscription.overview(org, true)).toMatchObject({ current: false, trialCharges: false });
  });

  it('sends a workspace that has used its free trial to Stripe checkout', async () => {
    const { subscription, repository, customers } = service();
    request
      .mockResolvedValueOnce(reply(customer([], used)))
      .mockImplementationOnce(async () => {
        vi.setSystemTime(now + 5_000);
        return reply({ customer_id: org, payment_url: 'https://checkout.stripe.com/c/1' });
      });
    const result = await subscription.start(org, true, null, false, 'GB', today);
    expect(result.redirect).toBe('https://checkout.stripe.com/c/1');
    // the copy is saved as of the read before checkout, not later
    expect(customers.keep).toHaveBeenCalledWith(org, expect.anything(), new Date(now), expect.anything());
    expect(calls()[1].body).toMatchObject({ success_url: 'https://app.example.test/plan?checkout=success', free_trial: null });
    expect(repository.claimTrial).not.toHaveBeenCalled();
    // off to Stripe: Autumn isn't read a second time
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'billing.attach']);
  });

  it('charges a saved card only when it is the one the owner was shown', async () => {
    const { subscription } = service();
    request.mockImplementation(async () => reply(customer([], { payment_methods: [visa], ...used })));
    await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toMatchObject({ status: 409 });
    await expect(subscription.start(org, true, 'card:visa:1111', false, 'GB', today)).rejects.toMatchObject({ status: 409 });
    const other = { type: 'sepa_debit', is_default: true, card: null };
    request.mockReset().mockResolvedValue(reply(customer([], { payment_methods: [other, { ...visa, is_default: false }], ...used })));
    await expect(subscription.start(org, true, 'card:visa:4242', false, 'GB', today)).rejects.toMatchObject({ status: 409 });
    expect(calls().every((c) => c.method === 'customers.get')).toBe(true);

    request.mockReset()
      .mockResolvedValueOnce(reply(customer([], { payment_methods: [visa], ...used })))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null }))
      .mockResolvedValueOnce(reply(customer([paid()], { payment_methods: [visa], ...used })));
    expect(await subscription.start(org, true, 'card:visa:4242', false, 'GB', today)).toMatchObject({ status: 'active', paysWith: 'card:visa:4242' });
  });

  // OURS (2026-12-22): the card may have been charged all the same
  it('says to check the plan first when Autumn’s answer to a payment is lost', async () => {
    const { subscription } = service();
    request
      .mockResolvedValueOnce(reply(customer([], { payment_methods: [visa], ...used })))
      .mockRejectedValueOnce(new Error('timed out'));
    await expect(subscription.start(org, true, 'card:visa:4242', false, 'GB', today)).rejects.toMatchObject({
      status: 409, message: expect.stringContaining('check your plan before you try again'),
    });
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'billing.attach']);
  });

  it('asks not to pay again while a payment is still processing', async () => {
    const { subscription } = service();
    request
      .mockResolvedValueOnce(reply(customer([], { payment_methods: [visa], ...used })))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null, required_action: { code: 'payment_processing', reason: 'x' } }));
    await expect(subscription.start(org, true, 'card:visa:4242', false, 'GB', today)).rejects.toMatchObject({
      status: 409, message: expect.stringContaining('don’t pay again'),
    });
  });

  it('says so when a saved card is declined', async () => {
    const { subscription } = service();
    request
      .mockResolvedValueOnce(reply(customer([], { payment_methods: [visa], ...used })))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null, required_action: { code: 'payment_failed', reason: 'x' } }));
    await expect(subscription.start(org, true, 'card:visa:4242', false, 'GB', today)).rejects.toMatchObject({
      status: 409, message: expect.stringContaining('couldn’t be charged'),
    });
  });

  it('voids what a declined card left to pay before it tries again', async () => {
    const { subscription } = service();
    request
      .mockResolvedValueOnce(reply(customer([], { payment_methods: [visa], ...used, invoices: [{ ...invoice(), id: 'inv_1', status: 'open', created_at: now - 60_000 }] })))
      .mockResolvedValueOnce(reply({ invoice: { id: 'inv_1', status: 'void' } }))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null }))
      .mockResolvedValue(reply(customer([standard()])));
    await subscription.start(org, true, 'card:visa:4242', false, 'GB', today);
    expect(calls().slice(1, 3).map((c) => c.method)).toEqual(['invoices.void', 'billing.attach']);
  });

  it('saves that the last plan has ended before it charges for another', async () => {
    const { subscription, customers } = service({ state: 'ready', planId: 'standard', status: 'active' });
    const none = customer([], { payment_methods: [visa], ...used });
    request
      .mockResolvedValueOnce(reply(none))
      .mockResolvedValueOnce(reply(none))
      .mockImplementationOnce(async () => {
        expect(customers.keep.mock.calls.map(([, plan]) => (plan as { status: string }).status)).toEqual(['none']);
        return reply({ customer_id: org, payment_url: null });
      })
      .mockResolvedValue(reply(customer([standard()])));
    await subscription.start(org, true, 'card:visa:4242', false, 'GB', today);
    expect(calls().slice(0, 3).map((c) => c.method)).toEqual(['customers.get', 'customers.get', 'billing.attach']);

    // bought in another tab meanwhile: nothing is charged
    request.mockReset().mockResolvedValueOnce(reply(none)).mockResolvedValue(reply(customer([paid()])));
    await expect(subscription.start(org, true, 'card:visa:4242', false, 'GB', today)).rejects.toMatchObject({ status: 409 });
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'customers.get']);
  });

  it('opens no checkout and no card page while new plans are switched off', async () => {
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    const { subscription } = service();
    for (const sub of [[], [standard()]]) {
      request.mockReset().mockResolvedValue(reply(customer(sub)));
      await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toMatchObject({ status: 409 });
      expect(calls().map((c) => c.method)).toEqual(['customers.get']);
    }
    expect(await subscription.overview(org, true)).toMatchObject({ salesOpen: false });
  });

  it('reports a change that went through even when reading it back fails', async () => {
    const { subscription } = service({ state: 'ready', planId: 'standard', status: 'active' });
    request
      .mockResolvedValueOnce(reply(customer([paid()])))
      .mockResolvedValueOnce(reply({ customer_id: org }))
      .mockRejectedValueOnce(new Error('offline'));
    expect(await subscription.cancel(org, true)).toMatchObject({ current: false, status: 'active' });
  });

  it('starts nothing more while the free trial is running', async () => {
    for (const methods of [[], [visa]]) {
      const { subscription } = service();
      request.mockReset().mockResolvedValue(reply(customer([standard()], { payment_methods: methods })));
      await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toMatchObject({ status: 409 });
      expect(calls().map((c) => c.method)).toEqual(['customers.get']);
    }
  });

  it('opens nothing for a plan that is paid, cancelling or unpaid', async () => {
    for (const sub of [paid(), standard({ canceled_at: now }), standard({ past_due: true })]) {
      const { subscription } = service();
      request.mockReset().mockResolvedValue(reply(customer([sub])));
      await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toMatchObject({ status: 409 });
      expect(calls().map((c) => c.method)).toEqual(['customers.get']);
    }
  });

  it('cancels at the end of the period, and takes it back', async () => {
    const { subscription } = service();
    request
      .mockResolvedValueOnce(reply(customer([paid()])))
      .mockResolvedValueOnce(reply({ customer_id: org }))
      .mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: null, canceled_at: now })])));
    expect(await subscription.cancel(org, true)).toMatchObject({ status: 'canceling' });
    expect(calls()[1].body).toEqual({ customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' });

    request.mockReset()
      .mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: null, canceled_at: now })])))
      .mockResolvedValueOnce(reply({ customer_id: org }))
      .mockResolvedValueOnce(reply(customer([paid()])));
    expect(await subscription.resume(org, true)).toMatchObject({ status: 'active' });
    expect(calls()[1].body.cancel_action).toBe('uncancel');
  });

  // OURS (2026-12-23): a full refund within 14 days of the first payment
  describe('refund', () => {
    const paidFrom = new Date(now - 3 * day);
    const paid = () => standard({ trial_ends_at: null, current_period_end: now + 30 * day, started_at: +paidFrom });
    const row = { state: 'ready', planId: 'standard', status: 'active', planStartedAt: paidFrom, paidFrom, refundAskedAt: null };
    const late = { status: 409, response: 'A full refund is only for the 14 days after your first payment.' };
    const again = { status: 409, response: 'You’ve already cancelled for a full refund.' };
    const note = {
      orgId: org, externalId: org, kind: 'refund-asked', reference: `asked_${org}_${+paidFrom}_in_1`, reason: 'within-14-days',
      invoiceId: 'in_1', amount: 2900, currency: 'gbp', advice: 'refund-in-full',
    };

    it('tells support, records it, stops the renewal and answers the owner, and moves no money', async () => {
      const { subscription, repository, plans, notices } = service(row);
      request.mockImplementation(async (url) => reply(String(url).endsWith('customers.get')
        ? customer([paid()], { invoices: [invoice(), invoice({ stripe_id: 'in_0', total: 0 })] }) : { customer_id: org }));
      repository.askRefund.mockImplementationOnce(async () => {
        repository.find.mockResolvedValue({ ...row, organizationId: org, refundAskedAt: new Date(now) });
        return true;
      });
      expect(await subscription.refund(org, true)).toMatchObject({ refundUntil: null, refundBy: '2027-01-03' });
      expect(plans.noteReview.mock.calls).toEqual([['autumn', note]]);
      expect(repository.askRefund.mock.calls).toEqual([[org, paidFrom, new Date(now)]]);
      expect(plans.noteReview.mock.invocationCallOrder[0]).toBeLessThan(repository.askRefund.mock.invocationCallOrder[0]);
      expect(calls().filter((c) => c.method !== 'customers.get')).toEqual([
        { method: 'billing.update', body: { customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' } }]);
      expect(notices.refundAsked).toHaveBeenCalledWith(org, new Date(now), 'GBP', STANDARD_OFFER, 2900);
    });

    it('never names a payment for a plan they had before', async () => {
      const { subscription, plans } = service(row);
      request.mockImplementation(async (url) => reply(String(url).endsWith('customers.get')
        ? customer([paid()], { invoices: [invoice({ stripe_id: 'in_old', created_at: now - 90 * day }), invoice({ status: 'open' })] })
        : { customer_id: org }));
      await subscription.refund(org, true);
      expect(plans.noteReview).toHaveBeenCalledWith('autumn', { ...note, invoiceId: undefined, reference: `asked_${org}_${+paidFrom}` });
    });

    it('is asked again when Autumn has another plan than the one saved', async () => {
      const { subscription, repository, customers, plans, notices } = service(row);
      request.mockImplementation(async () => reply(customer([standard({ trial_ends_at: null, started_at: now })], { invoices: [invoice()] })));
      await expect(subscription.refund(org, true)).rejects.toMatchObject({
        status: 409, response: 'Your plan has changed. Refresh this page to see it.' });
      expect(customers.keep).toHaveBeenCalledWith(org, expect.objectContaining({ startedAt: new Date(now) }), new Date(now), expect.anything());
      for (const nothing of [plans.noteReview, repository.askRefund, notices.refundAsked]) expect(nothing).not.toHaveBeenCalled();
      expect(calls().every((c) => c.method === 'customers.get')).toBe(true);
    });

    it('names the first payment when a first payment that came late meets the second', async () => {
      const { subscription, plans } = service(row);
      request.mockImplementation(async (url) => reply(String(url).endsWith('customers.get')
        ? customer([paid()], { invoices: [invoice({ stripe_id: 'in_2', created_at: +paidFrom + 31 * day }), invoice({ created_at: +paidFrom })] })
        : { customer_id: org }));
      await subscription.refund(org, true);
      expect(plans.noteReview).toHaveBeenCalledWith('autumn', note);
    });

    it('counts even when Autumn can’t be reached', async () => {
      const { subscription, repository, plans, notices } = service(row);
      request.mockRejectedValue(new Error('offline'));
      repository.askRefund.mockImplementationOnce(async () => {
        repository.find.mockResolvedValue({ ...row, organizationId: org, refundAskedAt: new Date(now) });
        return true;
      });
      expect(await subscription.refund(org, true)).toMatchObject({ current: false, refundUntil: null, refundBy: '2027-01-03' });
      expect(plans.noteReview).toHaveBeenCalledWith('autumn', { ...note, invoiceId: undefined, reference: `asked_${org}_${+paidFrom}` });
      expect(notices.refundAsked).toHaveBeenCalledTimes(1);
    });

    it('isn’t recorded when support couldn’t be told, so it can be asked again', async () => {
      const { subscription, repository, plans, notices } = service(row);
      request.mockImplementation(async () => reply(customer([paid()])));
      plans.noteReview.mockRejectedValueOnce(new Error('database'));
      await expect(subscription.refund(org, true)).rejects.toThrow('database');
      expect(repository.askRefund).not.toHaveBeenCalled();
      expect(notices.refundAsked).not.toHaveBeenCalled();
      expect(calls().every((c) => c.method === 'customers.get')).toBe(true);
    });

    it('is only for an admin, once, until the end of the 14th day', async () => {
      await expect(service(row).subscription.refund(org, false)).rejects.toMatchObject({ status: 403 });
      for (const other of [{ paidFrom: new Date(now - 15 * day) }, { paidFrom: null }, { status: 'none' }]) {
        await expect(service({ ...row, ...other }).subscription.refund(org, true)).rejects.toMatchObject(late);
      }
      const asked = service({ ...row, refundAskedAt: new Date(now) });
      await expect(asked.subscription.refund(org, true)).rejects.toMatchObject(again);
      await expect(asked.subscription.portal(org, true)).rejects.toMatchObject(again);
      request.mockImplementation(async () => reply(customer([standard({ canceled_at: now, started_at: +paidFrom })])));
      await expect(asked.subscription.resume(org, true)).rejects.toMatchObject(again);
      expect(calls().every((c) => c.method === 'customers.get')).toBe(true);
      // a request on an earlier plan doesn't stop them keeping this one
      request.mockImplementation(async (url) => reply(String(url).endsWith('customers.get')
        ? customer([standard({ trial_ends_at: null, canceled_at: now })]) : { customer_id: org }));
      await service({ ...row, planStartedAt: new Date(now - 60 * day), refundAskedAt: new Date(now) }).subscription.resume(org, true);
      expect(calls().some((c) => c.method !== 'customers.get')).toBe(true);
      const { subscription, repository, notices } = service(row);
      request.mockImplementation(async () => reply(customer([paid()])));
      repository.askRefund.mockResolvedValueOnce(false);
      await expect(subscription.refund(org, true)).rejects.toMatchObject(again);
      expect(notices.refundAsked).not.toHaveBeenCalled();
    });

    it('isn’t offered or taken for a payment refunded or disputed already, or a plan that has gone', async () => {
      const held = service(row);
      held.repository.reversalHold.mockResolvedValue(true);
      request.mockImplementation(async () => reply(customer([standard({ trial_ends_at: null, canceled_at: now })])));
      expect(await held.subscription.overview(org, true)).toMatchObject({ refundUntil: null, refundBy: null });
      // one from an earlier plan doesn't count
      expect(held.repository.reversalHold).toHaveBeenLastCalledWith(org, paidFrom);
      await expect(held.subscription.refund(org, true)).rejects.toMatchObject({ status: 409, response: expect.stringContaining('already a refund') });
      expect(held.repository.reversalHold.mock.calls.every((call) => call[1] === paidFrom)).toBe(true);
      const gone = service(row);
      request.mockImplementation(async () => reply(customer()));
      await expect(gone.subscription.refund(org, true)).rejects.toMatchObject({ status: 409, response: expect.stringContaining('already ended') });
      for (const { plans } of [held, gone]) expect(plans.noteReview).not.toHaveBeenCalled();
    });

    it('shows the last day for it, then when the money comes back', async () => {
      request.mockImplementation(async () => reply(customer([paid()])));
      expect(await service(row).subscription.overview(org, true)).toMatchObject({ refundUntil: '2026-12-31', refundBy: null });
      expect(await service({ ...row, paidFrom: new Date(now - 14 * day) }).subscription.overview(org, true)).toMatchObject({ refundUntil: '2026-12-20' });
      expect(await service({ ...row, paidFrom: new Date(now - 15 * day) }).subscription.overview(org, true)).toMatchObject({ refundUntil: null });
      expect(await service({ ...row, refundAskedAt: new Date(now) }).subscription.overview(org, true)).toMatchObject({ refundUntil: null, refundBy: '2027-01-03' });
      // the saved copy has them too, with the country, whose words differ in the EU
      request.mockRejectedValue(new Error('offline'));
      expect(await service({ ...row, country: 'IE' }).subscription.overview(org, true))
        .toMatchObject({ current: false, refundUntil: '2026-12-31', country: 'IE' });
    });
  });

  // OURS (2026-12-23): a page left open past midnight
  it('starts nothing when the dates shown are another day’s, and says to check them', async () => {
    const { subscription, repository } = service();
    request.mockImplementation(async (url) => reply(String(url).endsWith('billing.attach')
      ? { customer_id: org, payment_url: 'https://checkout.stripe.com/c/1' } : customer()));
    const { agreement } = await subscription.overview(org, true);
    expect(agreement!.dates).toBe(withTrial);
    vi.setSystemTime(now + day);
    for (const shown of [agreement!.dates, null]) {
      await expect(subscription.start(org, true, null, true, 'GB', shown)).rejects.toMatchObject({
        status: 409, response: expect.stringContaining('The dates have changed'),
      });
    }
    expect(calls().every((c) => c.method !== 'billing.attach')).toBe(true);
    expect(repository.claimTrial).not.toHaveBeenCalled();
    const fresh = await subscription.overview(org, true);
    expect((await subscription.start(org, true, null, true, 'GB', fresh.agreement!.dates)).redirect).toBe('https://checkout.stripe.com/c/1');
  });

  // the clocks go forward on 28/03/2027, so 7 days on is past midnight an hour early
  it('also starts nothing when only the first payment’s date has moved', async () => {
    const { subscription } = service();
    request.mockImplementation(async (url) => reply(String(url).endsWith('billing.attach')
      ? { customer_id: org, payment_url: 'https://checkout.stripe.com/c/1' } : customer()));
    vi.setSystemTime(Date.UTC(2027, 2, 21, 12));
    const shown = (await subscription.overview(org, true)).agreement!.dates;
    expect(shown).toBe('21/03/2027 28/03/2027');
    vi.setSystemTime(Date.UTC(2027, 2, 21, 23, 30));
    await expect(subscription.start(org, true, null, true, 'GB', shown)).rejects.toMatchObject({ status: 409 });
    expect((await subscription.start(org, true, null, true, 'GB', '21/03/2027 29/03/2027')).redirect).toBe('https://checkout.stripe.com/c/1');
  });

  // OURS (2026-12-23)
  it('starts nothing without a country or in a closed one, and keeps the one chosen', async () => {
    const { subscription, repository } = service();
    request.mockImplementation(async () => reply(customer()));
    await expect(subscription.start(org, true, null, true)).rejects.toMatchObject({ response: 'Choose your country, then try again.' });
    for (const country of ['FR', 'NO', 'RE', 'RU']) {
      await expect(subscription.start(org, true, null, true, country, withTrial)).rejects.toMatchObject({
        status: 409, response: 'We can’t offer Standard in your country at the moment.',
      });
    }
    for (const country of ['fr', 'XX', '']) {
      await expect(subscription.start(org, true, null, true, country, withTrial)).rejects.toMatchObject({ response: 'Choose your country, then try again.' });
    }
    expect(calls().every((c) => c.method === 'customers.get')).toBe(true);
    expect(repository.saveCountry).not.toHaveBeenCalled();
    vi.stubEnv('OURS_SELL_IN_EEA', 'true');
    await expect(subscription.start(org, true, null, true, 'RU', withTrial)).rejects.toMatchObject({ status: 409 });
    request.mockImplementation(async (url) => reply(String(url).endsWith('billing.attach')
      ? { customer_id: org, payment_url: 'https://checkout.stripe.com/c/1' } : customer()));
    expect(await subscription.start(org, true, null, true, 'FR', withTrial)).toMatchObject({ redirect: 'https://checkout.stripe.com/c/1' });
    expect(repository.saveCountry).toHaveBeenCalledWith(org, 'FR');
    // before Autumn starts it, so the email about a customer abroad can say where
    const attached = request.mock.calls.findIndex(([url]) => String(url).endsWith('billing.attach'));
    expect(repository.saveCountry.mock.invocationCallOrder[0]).toBeLessThan(request.mock.invocationCallOrder[attached]);
  });

  it('suggests the country chosen before, or where the visitor seems to be', async () => {
    request.mockImplementation(async () => reply(customer()));
    expect(await service().subscription.overview(org, true, 'US')).toMatchObject({ country: 'US' });
    expect(await service().subscription.overview(org, true, 'T1')).toMatchObject({ country: null });
    expect(await service({ state: 'ready', country: 'GB' }).subscription.overview(org, true, 'US')).toMatchObject({ country: 'GB' });
  });

  it('gives an admin who can start the terms to read first, with the date of the first payment', async () => {
    const { subscription } = service();
    request.mockImplementation(async () => reply(customer()));
    const trial = await subscription.overview(org, true);
    expect(trial).toMatchObject({ status: 'none', trialOffer: 7 });
    expect(trial.agreement?.key.join(' ')).toContain('your first payment of £29 is taken on 27/12/2026');
    request.mockImplementation(async () => reply(customer([], { trials_used: [{ plan_id: 'standard', customer_id: org }] })));
    expect((await subscription.overview(org, true)).agreement?.key.join(' ')).toContain('is taken today (20/12/2026)');
    // nothing to agree to: a team member, sales closed, or a plan already running
    expect(await subscription.overview(org, false)).toMatchObject({ current: true, agreement: null });
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    expect(await subscription.overview(org, true)).toMatchObject({ current: true, agreement: null });
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    request.mockImplementation(async () => reply(customer([paid()])));
    expect(await subscription.overview(org, true)).toMatchObject({ current: true, agreement: null });
  });

  it('cancels and keeps a plan whose last payment failed', async () => {
    const { subscription } = service();
    const unpaid = (extra = {}) => reply(customer([standard({ trial_ends_at: null, past_due: true, ...extra })]));
    request
      .mockResolvedValueOnce(unpaid())
      .mockResolvedValueOnce(reply({ customer_id: org }))
      .mockResolvedValueOnce(unpaid({ canceled_at: now }));
    expect(await subscription.cancel(org, true)).toMatchObject({ status: 'past_due', ending: true });
    expect(calls()[1].body).toEqual({ customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' });

    request.mockReset().mockResolvedValue(unpaid({ canceled_at: now }));
    await expect(subscription.cancel(org, true)).rejects.toMatchObject({ status: 409, response: 'Your plan is already set to end.' });
    expect(calls().every((c) => c.method === 'customers.get')).toBe(true);

    request.mockReset()
      .mockResolvedValueOnce(unpaid({ canceled_at: now }))
      .mockResolvedValueOnce(reply({ customer_id: org }))
      .mockResolvedValueOnce(unpaid());
    expect(await subscription.resume(org, true)).toMatchObject({ status: 'past_due', ending: false });
    expect(calls()[1].body.cancel_action).toBe('uncancel');
  });

  it('refuses to cancel nothing or resume a plan that is not ending', async () => {
    const { subscription } = service();
    request.mockResolvedValue(reply(customer()));
    await expect(subscription.cancel(org, true)).rejects.toMatchObject({ status: 409 });
    request.mockResolvedValue(reply(customer([paid()])));
    await expect(subscription.resume(org, true)).rejects.toMatchObject({ status: 409 });
    expect(calls().every((c) => c.method === 'customers.get')).toBe(true);
  });

  it('won’t keep a plan that was set to end after a refund or a dispute', async () => {
    const { subscription, repository } = service();
    repository.reversalHold.mockResolvedValue(true);
    request.mockResolvedValue(reply(customer([standard({ trial_ends_at: null, canceled_at: now })])));
    await expect(subscription.resume(org, true)).rejects.toMatchObject({
      status: 409, response: 'After a refund or a payment dispute your plan can’t be kept this way. Please get in touch and we’ll sort it out.',
    });
    // whichever plan it was about: a lost dispute ends the one they have now
    expect(repository.reversalHold).toHaveBeenCalledWith(org);
    expect(calls().every((c) => c.method === 'customers.get')).toBe(true);
  });

  it('lets only admins change the plan or open the billing page', async () => {
    const { subscription } = service();
    for (const work of [subscription.start, subscription.cancel, subscription.resume, subscription.portal]) {
      await expect(work.call(subscription, org, false)).rejects.toMatchObject({ status: 403 });
    }
    expect(request).not.toHaveBeenCalled();
  });

  it('waits for a workspace that is still being set up', async () => {
    const { subscription } = service({ state: 'pending' });
    await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toMatchObject({ status: 409 });
    await expect(subscription.portal(org, true)).rejects.toMatchObject({ status: 409 });
    expect(request).not.toHaveBeenCalled();
  });

  it('makes one change at a time per workspace', async () => {
    const { subscription } = service();
    let release!: (r: Response) => void;
    request.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    const first = subscription.cancel(org, true);
    await expect(subscription.cancel(org, true)).rejects.toBeInstanceOf(HttpException);
    release(reply(customer()));
    await expect(first).rejects.toMatchObject({ status: 409 });
  });

  it('opens the billing page and returns to the plan screen', async () => {
    const { subscription } = service();
    request.mockResolvedValue(reply({ customer_id: org, url: 'https://billing.stripe.com/p/1' }));
    expect(await subscription.portal(org, true)).toEqual({ url: 'https://billing.stripe.com/p/1' });
    expect(calls()[0].body.return_url).toBe('https://app.example.test/plan?billing=updated');
  });
});

// OURS (2026-12-21): account closure (step 8)
describe('AutumnSubscription while a business is being closed', () => {
  it('starts and keeps no plan, but still lets one be cancelled', async () => {
    for (const closure of ['closing', 'closed']) {
      const { subscription, repository } = service();
      repository.closure.mockResolvedValue(closure);
      request.mockResolvedValue(reply(customer()));
      await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toThrow(/being closed/);
      request.mockResolvedValue(reply(customer([standard({ canceled_at: now, trial_ends_at: null })])));
      await expect(subscription.resume(org, true)).rejects.toThrow(/being closed/);
      expect(calls().map((c) => c.method)).not.toContain('billing.attach');
      expect(calls().map((c) => c.method)).not.toContain('billing.update');
      await expect(subscription.portal(org, true)).rejects.toThrow(/being closed/);
      expect(calls().map((c) => c.method)).not.toContain('billing.open_customer_portal');
    }
  });

  it('fences a plan change against account closure, checks the closure after, and lets go', async () => {
    const { subscription, repository } = service();
    const order: string[] = [];
    repository.fenceChange.mockImplementation(async () => { order.push('fence'); return new Date(now + 120_000); });
    repository.closure.mockImplementation(async () => { order.push('closure'); return order.length > 1 ? 'closing' : null; });
    repository.clearChange.mockImplementation(async () => { order.push('clear'); });
    request.mockImplementation(async () => reply(customer()));
    await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toThrow(/being closed/);
    expect(order).toEqual(['closure', 'fence', 'closure', 'clear']);
    // a closure already under way: no fence written at all
    order.length = 0;
    repository.closure.mockImplementation(async () => { order.push('closure'); return 'closing'; });
    await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toThrow(/being closed/);
    expect(order).toEqual(['closure']);
    expect(repository.clearChange).toHaveBeenCalledWith(org, new Date(now + 120_000));
    // another change already holds the fence
    repository.fenceChange.mockResolvedValueOnce(null);
    repository.closure.mockReset().mockResolvedValue(null);
    await expect(subscription.start(org, true, null, false, 'GB', today)).rejects.toThrow(/already changing your plan/);
    expect(calls().map((c) => c.method)).not.toContain('billing.attach');
  });

  it('shows a business set aside after closing as unavailable, not as setting up', async () => {
    const { subscription } = service({ state: 'closed' });
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'unavailable' });
  });

  it('still cancels a plan while the business is being closed', async () => {
    const { subscription, repository } = service();
    repository.closure.mockResolvedValue('closing');
    request.mockResolvedValueOnce(reply(customer([standard()])))
      .mockResolvedValueOnce(reply({ customer_id: org }))
      .mockResolvedValue(reply(customer([standard({ canceled_at: now })])));
    await subscription.cancel(org, true);
    expect(calls().find((c) => c.method === 'billing.update')?.body).toEqual({
      customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle',
    });
  });
});

// OURS (2026-12-22): a new owner's first page
describe('newOwnerLanding', () => {
  it('opens the plan screen for a new owner only when Autumn bills them', () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    expect(newOwnerLanding()).toBe('plan');
    expect(newOwnerLanding(false)).toBe('plan');
    expect(newOwnerLanding({ organizationId: 'org-2' })).toBe('true');
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    expect(newOwnerLanding()).toBe('true');
    expect(newOwnerLanding(false, 'business-profile')).toBe('business-profile');
  });
});

// OURS (2026-12-27): ours/credits
describe('buying credits', () => {
  beforeEach(() => {
    // on sale only while there is something to spend them on
    for (const name of ['OURS_CREDIT_SALES', 'OURS_PHOTO_EDITS', 'OURS_PHOTO_WORDS', 'OURS_PHOTO_ADVERTS']) vi.stubEnv(name, 'true');
  });
  const paying = (extra: Record<string, unknown> = {}) => customer([paid()], { payment_methods: [visa], ...extra });
  const why = (promise: Promise<unknown>) => promise.then(() => null, (e) => (e instanceof HttpException ? e.message : e));

  it('charges the card shown, once, and leaves the plan alone', async () => {
    const { subscription, topUps, repository } = service();
    const invoices = [invoice({ stripe_id: 'in_9', plan_ids: ['credits_1000'], total: 10 })];
    request.mockResolvedValueOnce(reply(paying())).mockResolvedValueOnce(reply(paying()))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null }))
      .mockResolvedValueOnce(reply(paying({ invoices })));
    const view = await subscription.buyCredits(org, true, 'credits_1000', 'card:visa:4242', org);
    expect(view).toMatchObject({ status: 'active', planId: 'standard' });
    expect(view.redirect).toBeUndefined();
    expect(view.invoices).toMatchObject([{ id: 'in_9', minor: 1000, credits: 1000 }]);
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'customers.get', 'billing.attach', 'customers.get']);
    expect(calls()[2].body).toMatchObject({ plan_id: 'credits_1000', free_trial: null, success_url: 'https://app.example.test/plan?credits=success' });
    // counted before the limit is checked, looked for from before it is paid, and added after
    expect(topUps.record.mock.invocationCallOrder[0]).toBeLessThan(topUps.assertCanBuy.mock.invocationCallOrder[0]);
    expect(topUps.buying).toHaveBeenCalledTimes(1);
    expect(topUps.record).toHaveBeenLastCalledWith(org, [expect.objectContaining({ stripe_id: 'in_9' })]);
    expect(repository.clearChange).toHaveBeenCalled();
  });

  it('goes to Stripe’s page when there is no saved card', async () => {
    const { subscription, topUps } = service();
    request.mockResolvedValueOnce(reply(paying({ payment_methods: [] }))).mockResolvedValueOnce(reply(paying({ payment_methods: [] })))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: 'https://checkout.stripe.com/c/1' }));
    expect((await subscription.buyCredits(org, true, 'credits_500', null, org)).redirect).toBe('https://checkout.stripe.com/c/1');
    expect(topUps.buying).toHaveBeenCalledTimes(1);
  });

  it('is only for a paid plan that carries on', async () => {
    const cases: [unknown[], string][] = [
      [[], 'You need a plan to buy credits. Start one first.'],
      [[standard()], 'You can buy credits once your free trial ends on 27/12/2026.'],
      [[{ ...paid(), past_due: true }], 'Your last payment didn’t go through. Update your card on your billing page.'],
      [[{ ...paid(), canceled_at: now }], 'Your plan is set to end. Keep it first, then buy credits.'],
    ];
    for (const [subscriptions, words] of cases) {
      const { subscription, topUps } = service();
      request.mockReset().mockResolvedValue(reply(customer(subscriptions, { payment_methods: [visa] })));
      expect(await why(subscription.buyCredits(org, true, 'credits_500', 'card:visa:4242', org))).toBe(words);
      expect([calls().length, topUps.buying.mock.calls.length]).toEqual([1, 0]);
    }
  });

  it('refuses before anything is charged: not an admin, not on sale, another card, a refund or the limit', async () => {
    const { subscription, topUps, repository } = service();
    request.mockImplementation(async () => reply(paying()));
    expect(await why(subscription.buyCredits(org, false, 'credits_500', 'card:visa:4242', org))).toBe('Only an admin of your team can buy credits.');
    expect(await why(subscription.buyCredits(org, true, 'standard', 'card:visa:4242', org))).toBe('Credits aren’t on sale at the moment.');
    // the screen shows another business than the one switched to in another tab
    expect(await why(subscription.buyCredits(org, true, 'credits_500', 'card:visa:4242', 'org-2'))).toContain('switched to another business');
    vi.stubEnv('OURS_CREDIT_SALES', '');
    expect(await why(subscription.buyCredits(org, true, 'credits_500', 'card:visa:4242', org))).toBe('Credits aren’t on sale at the moment.');
    vi.stubEnv('OURS_CREDIT_SALES', 'true');
    expect(await why(subscription.buyCredits(org, true, 'credits_500', 'card:visa:1111', org))).toBe('Your payment details have changed. Check them below and try again.');
    repository.reversalHold.mockResolvedValueOnce(true);
    expect(await why(subscription.buyCredits(org, true, 'credits_500', 'card:visa:4242', org))).toContain('After a refund or a payment dispute');
    topUps.assertCanBuy.mockRejectedValueOnce(new HttpException('over your limit', 409));
    expect(await why(subscription.buyCredits(org, true, 'credits_500', 'card:visa:4242', org))).toBe('over your limit');
    expect(calls().some((c) => c.method === 'billing.attach')).toBe(false);
    expect(topUps.buying).not.toHaveBeenCalled();
  });

  it('voids only a declined top-up’s invoice before another try, and says plainly when a card is declined or the answer is lost', async () => {
    const { subscription } = service();
    const open = [invoice({ id: 'inv_9', stripe_id: 'in_9', plan_ids: ['credits_500'], status: 'open', created_at: now - 60_000 }),
      invoice({ id: 'inv_1', stripe_id: 'in_1', status: 'open', created_at: now - 60_000 })];
    request.mockResolvedValueOnce(reply(paying())).mockResolvedValueOnce(reply(paying({ invoices: open })))
      .mockResolvedValueOnce(reply({ invoice: { id: 'inv_9', status: 'void' } }))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null, required_action: { code: 'payment_failed' } }));
    expect(await why(subscription.buyCredits(org, true, 'credits_500', 'card:visa:4242', org)))
      .toBe('Your card couldn’t be charged, so you haven’t bought any credits. Update it on your billing page, then try again.');
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'customers.get', 'invoices.void', 'billing.attach']);
    expect(calls()[2].body).toEqual({ invoice_id: 'inv_9' });
    request.mockResolvedValueOnce(reply(paying())).mockResolvedValueOnce(reply(paying())).mockResolvedValueOnce(reply({}, 500));
    expect(await why(subscription.buyCredits(org, true, 'credits_500', 'card:visa:4242', org))).toContain('check your credits before you try again');
  });

  // what Autumn's test side answers for a saved card that declines (27/12/2026)
  it('opens the unpaid invoice’s page when a saved card is declined', async () => {
    const { subscription, topUps } = service();
    const page = 'https://invoice.stripe.com/i/acct_1/test_1';
    request.mockResolvedValueOnce(reply(paying())).mockResolvedValueOnce(reply(paying()))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: page, required_action: { code: 'payment_failed', reason: 'Your card was declined.' } }));
    expect(await subscription.buyCredits(org, true, 'credits_500', 'card:visa:4242', org)).toMatchObject({ redirect: page });
    expect(topUps.buying).toHaveBeenCalled();
  });

  it('still shows the plan when credits can’t be added yet', async () => {
    const { subscription, topUps } = service();
    topUps.record.mockRejectedValue(new Error('db down'));
    request.mockResolvedValue(reply(paying()));
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'active', current: true });
  });
});
