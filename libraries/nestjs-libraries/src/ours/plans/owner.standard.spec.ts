// OURS (2026-12-17): only fictional providers, no connection or client.
import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ownerCheckout, ownerPayment, recoverOwnerCheckout, refundOwnerPayment } from './owner.standard';
import { OWNER_ACCOUNT, OWNER_PRICE, OWNER_SCOPE, ownerFixture, withOwnerFixture } from './owner.fixture';
import { fixtureInvoice } from './plan.stripe';
import { paidSubscription } from './plan.stripe.fixture';
import { SCHEDULER_STANDARD } from './scheduler.plans';
import { standardMode } from './plans.config';

afterEach(() => vi.unstubAllEnvs());

describe('private owner payment evidence', () => {
  const setup = async (run: (key: string) => Promise<void>) => {
    for (const [name, value] of Object.entries({
      OURS_OWNER_STANDARD_FIXTURE: OWNER_SCOPE, OURS_ADMISSION_FIXTURE: 'private', OURS_MANAGED_BOOT: 'test',
      FRONTEND_URL: 'https://app.example.invalid', OURS_HOSTED_TRIAL_GUARD: 'true',
      OURS_TRIAL_ONLY: 'true', DISABLE_REGISTRATION: 'true',
    })) vi.stubEnv(name, value);
    const unexpected = vi.fn(async (): Promise<never> => { throw Error('Unexpected transport or database access'); });
    const signingSecret = 'whsec_fixture_' + randomBytes(32).toString('hex');
    await withOwnerFixture({
      db: { $transaction: unexpected }, signingSecret, checkout: unexpected, subscription: unexpected,
      customer: unexpected, autumn: unexpected,
    }, async () => {
      expect(ownerFixture()).toBeDefined();
      expect(standardMode()).toBe(false);
      await run(signingSecret);
    });
    expect(ownerFixture()).toBeUndefined();
    expect(unexpected).not.toHaveBeenCalled();
  };

  it.each([
    ['NODE_ENV', 'production'], ['OURS_STRIPE_ALLOW_LIVE', 'true'], ['OURS_SCHEDULER_STANDARD_MODE', 'test'],
    ['OURS_SCHEDULER_AUTUMN', 'sandbox'], ['OURS_BILLING_MODE', 'stripe'], ['OURS_TRIAL_ONLY', 'false'],
    ['OURS_HOSTED_TRIAL_GUARD', 'false'], ['OURS_OWNER_STANDARD_FIXTURE', 'signup:fixture:standard'],
  ])('refuses mixed or missing configuration at %s', (name, value) => setup(async () => {
    vi.stubEnv(name, value);
    expect(ownerFixture()).toBeUndefined();
    expect(await ownerCheckout('org', 'owner', 1, 'auth')).toBeNull();
    expect(await ownerPayment(Buffer.from('{}'), 'fake')).toBe(false);
    expect(await recoverOwnerCheckout('org', 'owner', 'auth')).toBeNull();
    expect(await refundOwnerPayment('org', 'in_fixture_one', 'pi_fixture_one')).toBe(false);
  }));

  it('rejects bad signatures and signed cross-mode and account events before transport', () => setup(async secret => {
    const object = {
      object: 'checkout.session', id: 'cs_fixture_1', status: 'complete', livemode: false,
      mode: 'subscription', payment_status: 'paid', currency: 'usd', amount_total: 2900, subscription: 'sub_fixture_1',
    };
    for (const over of [{}, { livemode: true }, { account: 'acct_fixture_other' }]) {
      const payload = JSON.stringify({
        object: 'event', id: 'evt_fixture_test', type: 'checkout.session.completed', livemode: false,
        account: OWNER_ACCOUNT, data: { object }, ...over,
      });
      const header = Stripe.webhooks.generateTestHeaderString({ payload, secret });
      expect(await ownerPayment(Buffer.from(payload + (Object.keys(over).length ? '' : ' ')), header)).toBe(false);
    }
  }));

  it('pins the entire monthly Standard invoice, line and payment allocation', () => {
    const sub = paidSubscription({}, SCHEDULER_STANDARD, 'usd');
    const item = sub.items.data[0];
    const invoice = sub.latest_invoice as Stripe.Invoice;
    const line = invoice.lines.data[0];
    const allocation = invoice.payments.data[0];
    item.price.id = OWNER_PRICE;
    line.pricing.price_details.price = OWNER_PRICE;
    line.invoice = invoice.id = 'in_fixture_first';
    allocation.invoice = invoice.id;
    allocation.payment.payment_intent = 'pi_fixture_first';
    const read = () => fixtureInvoice(sub, OWNER_PRICE);
    expect(read()).toMatchObject({ invoiceId: invoice.id, paymentId: 'pi_fixture_first',
      paidFrom: new Date(line.period.start * 1000), paidThrough: new Date(line.period.end * 1000) });
    for (const [obj, field, value] of [
      [sub, 'status', 'past_due'], [item.price, 'id', 'price_other'], [item.price, 'currency', 'gbp'],
      [item.price, 'unit_amount', 2800], [item.price.recurring, 'interval', 'year'], [item, 'quantity', 2],
      [line.period, 'start', line.period.start + 1], [line, 'amount', 0], [invoice, 'billing_reason', 'subscription_cycle'],
      [allocation, 'amount_paid', 1], [allocation, 'livemode', true], [invoice.payments, 'has_more', true],
    ] as const) {
      const before = Reflect.get(obj, field);
      Reflect.set(obj, field, value);
      expect(read(), field).toBeNull();
      Reflect.set(obj, field, before);
    }
  });
});
