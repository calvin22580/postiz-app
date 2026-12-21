// OURS (2026-12-21): while Autumn bills, Stripe's webhook only reaches the
// refund and dispute handling (step 6b).
import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StripeWebhookController } from './stripe.webhook.controller';

afterEach(() => vi.unstubAllEnvs());

describe('StripeWebhookController with Autumn billing', () => {
  const setup = () => {
    const plans = { paymentWebhook: vi.fn().mockResolvedValue({ ok: true, retry: false }) };
    const reversals = { receive: vi.fn().mockResolvedValue({ ok: false, retry: true }) };
    const res = { status: vi.fn() };
    return { controller: new StripeWebhookController(plans as never, reversals as never), plans, reversals, res };
  };

  it('sends events to the refund and dispute handling in Autumn mode', async () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    const { controller, plans, reversals, res } = setup();
    const body = Buffer.from('{}');
    expect(await controller.webhook({ rawBody: body } as never, 'sig', res as never)).toEqual({ received: false });
    expect(reversals.receive).toHaveBeenCalledWith(body, 'sig');
    expect(plans.paymentWebhook).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
  });

  it('keeps every other mode on the existing Stripe handling', async () => {
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    const { controller, plans, reversals, res } = setup();
    expect(await controller.webhook({ rawBody: Buffer.from('{}') } as never, 'sig', res as never)).toEqual({ received: true });
    expect(plans.paymentWebhook).toHaveBeenCalledWith('stripe', expect.any(Buffer), 'sig');
    expect(reversals.receive).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
