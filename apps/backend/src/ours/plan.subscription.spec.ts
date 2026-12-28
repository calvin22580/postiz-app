// OURS (2026-12-20): the plan screen's Autumn routes (step 5). Each answers
// only in OURS_BILLING_MODE=autumn, for the signed-in business.
import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CancelSubscriptionDto, StartSubscriptionDto } from '@gitroom/nestjs-libraries/ours/plans/dtos/plan.dto';
import { PlanController } from './plan.controller';

const admin = { id: 'org-1', users: [{ role: 'ADMIN' }] } as never;
const member = { id: 'org-1', users: [{ role: 'USER' }] } as never;

const setup = () => {
  const subscription = {
    overview: vi.fn().mockResolvedValue({ mode: 'autumn' }),
    neverStarted: vi.fn().mockResolvedValue(true),
    start: vi.fn().mockResolvedValue({ redirect: 'https://checkout.stripe.com/c/1' }),
    cancel: vi.fn().mockResolvedValue({}),
    resume: vi.fn().mockResolvedValue({}),
    refund: vi.fn().mockResolvedValue({}),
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
    expect(() => controller.startSubscription(admin, { paysWith: null, trial: false, country: 'GB', dates: '20/12/2026' })).toThrow('Not found');
    expect(() => controller.cancelSubscription(admin)).toThrow('Not found');
    expect(() => controller.resumeSubscription(admin)).toThrow('Not found');
    expect(() => controller.refundSubscription(admin)).toThrow('Not found');
    expect(Object.values(subscription).every((f) => f.mock.calls.length === 0)).toBe(true);
  });

  it('passes the business, whether the viewer is an admin and the payment method shown', async () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    const { controller, subscription } = setup();
    await controller.getSubscription(member, { headers: { 'cf-ipcountry': 'FR' } } as never);
    expect(subscription.overview).toHaveBeenCalledWith('org-1', false, 'FR');
    await controller.startSubscription(admin, { paysWith: 'card:visa:4242', trial: true, country: 'GB', dates: '20/12/2026' });
    expect(subscription.start).toHaveBeenCalledWith('org-1', true, 'card:visa:4242', true, 'GB', '20/12/2026', undefined);
    await controller.cancelSubscription(admin);
    await controller.resumeSubscription(admin);
    expect(subscription.cancel).toHaveBeenLastCalledWith('org-1', true, undefined);
    await controller.cancelSubscription(admin, { endsNow: true });
    expect(subscription.cancel).toHaveBeenLastCalledWith('org-1', true, true);
    expect(subscription.resume).toHaveBeenCalledWith('org-1', true);
    await controller.refundSubscription(member);
    expect(subscription.refund).toHaveBeenCalledWith('org-1', false);
  });

  // OURS (2026-12-28)
  it('says there is a first plan to start only to an admin, with Autumn billing', async () => {
    const user = { id: 'user-1' } as never;
    const { controller, subscription } = setup();
    vi.stubEnv('OURS_BILLING_MODE', 'test');
    await expect(controller.subscriptionToStart(admin, user)).resolves.toEqual({ toStart: false });
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    await expect(controller.subscriptionToStart(member, user)).resolves.toEqual({ toStart: false });
    expect(subscription.neverStarted).not.toHaveBeenCalled();
    await expect(controller.subscriptionToStart(admin, user)).resolves.toEqual({ toStart: true });
    expect(subscription.neverStarted).toHaveBeenCalledWith('org-1', 'user-1');
    subscription.neverStarted.mockResolvedValue(false);
    await expect(controller.subscriptionToStart(admin, user)).resolves.toEqual({ toStart: false });
  });

  // OURS (2026-12-22): a page opened before this change doesn't say which it showed
  it('refuses a start that doesn’t say whether the trial or a payment was shown, which country or which dates', async () => {
    const { ValidationPipe } = await import('@nestjs/common');
    const pipe = new ValidationPipe({ transform: true });
    const read = (body: object) => pipe.transform(body, { type: 'body', metatype: StartSubscriptionDto });
    await expect(read({ paysWith: null, trial: true, country: 'GB', dates: '20/12/2026' })).resolves.toMatchObject({ trial: true });
    for (const body of [{ paysWith: null, country: 'GB', dates: '20/12/2026' }, { paysWith: null, trial: 'yes', country: 'GB', dates: '20/12/2026' }, { paysWith: null, trial: true, dates: '20/12/2026' },
      { paysWith: null, trial: true, country: 'XX', dates: '20/12/2026' }, { paysWith: null, trial: true, country: 'GB' }]) {
      await expect(read(body)).rejects.toMatchObject({ status: 400 });
    }
  });

  // OURS (2026-12-28): a page opened before this change sends no body
  it('takes a cancellation that says whether the plan was to end now, or nothing', async () => {
    const { ValidationPipe } = await import('@nestjs/common');
    const pipe = new ValidationPipe({ transform: true });
    const read = (body?: object) => pipe.transform(body, { type: 'body', metatype: CancelSubscriptionDto });
    for (const body of [undefined, {}, { endsNow: true }, { endsNow: false }]) await expect(read(body)).resolves.toEqual(body ?? {});
    for (const endsNow of ['yes', null, 1]) await expect(read({ endsNow })).rejects.toMatchObject({ status: 400 });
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
