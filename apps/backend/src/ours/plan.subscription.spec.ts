// OURS (2026-12-20): the plan screen's Autumn routes (step 5). Each answers
// only in OURS_BILLING_MODE=autumn, for the signed-in business.
import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StartSubscriptionDto } from '@gitroom/nestjs-libraries/ours/plans/dtos/plan.dto';
import { PlanController } from './plan.controller';

const admin = { id: 'org-1', users: [{ role: 'ADMIN' }] } as never;
const member = { id: 'org-1', users: [{ role: 'USER' }] } as never;

const setup = () => {
  const subscription = {
    overview: vi.fn().mockResolvedValue({ mode: 'autumn' }),
    start: vi.fn().mockResolvedValue({ redirect: 'https://checkout.stripe.com/c/1' }),
    cancel: vi.fn().mockResolvedValue({}),
    resume: vi.fn().mockResolvedValue({}),
    portal: vi.fn().mockResolvedValue({ url: 'https://billing.stripe.com/p/1' }),
  };
  const plans = { manageBilling: vi.fn().mockResolvedValue({ url: 'https://billing.stripe.com/old' }), changePlan: vi.fn() };
  return { controller: new PlanController(plans as never, subscription as never), subscription, plans };
};

afterEach(() => vi.unstubAllEnvs());

describe('PlanController Autumn routes', () => {
  it('answers mode other and refuses changes when billing goes another way', async () => {
    vi.stubEnv('OURS_BILLING_MODE', 'test');
    const { controller, subscription } = setup();
    expect(controller.getSubscription(admin)).toEqual({ mode: 'other' });
    expect(() => controller.startSubscription(admin, { paysWith: null, trial: false, business: true })).toThrow('Not found');
    expect(() => controller.cancelSubscription(admin)).toThrow('Not found');
    expect(() => controller.resumeSubscription(admin)).toThrow('Not found');
    expect(Object.values(subscription).every((f) => f.mock.calls.length === 0)).toBe(true);
  });

  it('passes the business, whether the viewer is an admin and the payment method shown', async () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    const { controller, subscription } = setup();
    await controller.getSubscription(member);
    expect(subscription.overview).toHaveBeenCalledWith('org-1', false);
    await controller.startSubscription(admin, { paysWith: 'card:visa:4242', trial: true, business: true });
    expect(subscription.start).toHaveBeenCalledWith('org-1', true, 'card:visa:4242', true);
    await controller.cancelSubscription(admin);
    await controller.resumeSubscription(admin);
    expect(subscription.cancel).toHaveBeenCalledWith('org-1', true);
    expect(subscription.resume).toHaveBeenCalledWith('org-1', true);
  });

  // OURS (2026-12-22): a page opened before this change doesn't say which it showed
  it('refuses a start that doesn’t say whether the trial or a payment was shown', async () => {
    const { ValidationPipe } = await import('@nestjs/common');
    const pipe = new ValidationPipe({ transform: true });
    const read = (body: object) => pipe.transform(body, { type: 'body', metatype: StartSubscriptionDto });
    await expect(read({ paysWith: null, trial: true, business: true })).resolves.toMatchObject({ trial: true });
    for (const body of [{ paysWith: null, business: true }, { paysWith: null, trial: 'yes', business: true },
      // the "for my business" box: missing, unticked or not a tick
      { paysWith: null, trial: true }, { paysWith: null, trial: true, business: false }, { paysWith: null, trial: true, business: 'true' }]) {
      await expect(read(body)).rejects.toMatchObject({ status: 400 });
    }
  });

  it('opens Autumn’s billing page and refuses the old checkout', async () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    const { controller, subscription, plans } = setup();
    await expect(controller.manageBilling(admin)).resolves.toEqual({ url: 'https://billing.stripe.com/p/1' });
    expect(subscription.portal).toHaveBeenCalledWith('org-1', true);
    expect(plans.manageBilling).not.toHaveBeenCalled();
    await expect(Promise.resolve().then(() => controller.changePlan(admin, {} as never, { plan: 'standard' } as never)))
      .rejects.toMatchObject({ status: 409 });
    expect(plans.changePlan).not.toHaveBeenCalled();
  });
});
