// OURS (2026-12-20): the plan screen's Autumn routes (step 5). Each answers
// only in OURS_BILLING_MODE=autumn, for the signed-in business.
import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BuyCreditsDto, CreditCapDto, StartSubscriptionDto } from '@gitroom/nestjs-libraries/ours/plans/dtos/plan.dto';
import { PlanController } from './plan.controller';

const admin = { id: 'org-1', users: [{ role: 'ADMIN' }] } as never;
const member = { id: 'org-1', users: [{ role: 'USER' }] } as never;

const setup = () => {
  const subscription = {
    overview: vi.fn().mockResolvedValue({ mode: 'autumn' }),
    start: vi.fn().mockResolvedValue({ redirect: 'https://checkout.stripe.com/c/1' }),
    cancel: vi.fn().mockResolvedValue({}),
    resume: vi.fn().mockResolvedValue({}),
    refund: vi.fn().mockResolvedValue({}),
    buyCredits: vi.fn().mockResolvedValue({}),
    portal: vi.fn().mockResolvedValue({ url: 'https://billing.stripe.com/p/1' }),
  };
  const plans = { manageBilling: vi.fn().mockResolvedValue({ url: 'https://billing.stripe.com/old' }), changePlan: vi.fn() };
  const topUps = { overview: vi.fn().mockResolvedValue({}), setCap: vi.fn().mockResolvedValue({}) };
  return { controller: new PlanController(plans as never, subscription as never, topUps as never), subscription, plans, topUps };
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
    expect(() => controller.buyCredits(admin, { organizationId: 'org-1', pack: 'credits_500', paysWith: null })).toThrow('Not found');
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
    expect(subscription.cancel).toHaveBeenCalledWith('org-1', true);
    expect(subscription.resume).toHaveBeenCalledWith('org-1', true);
    await controller.refundSubscription(member);
    expect(subscription.refund).toHaveBeenCalledWith('org-1', false);
  });

  // OURS (2026-12-27)
  it('sells only our own packs of credits, for the business signed in to, and keeps its limit within bounds', async () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    const { controller, subscription, topUps } = setup();
    await controller.buyCredits(admin, { organizationId: 'org-1', pack: 'credits_1000', paysWith: 'type:link' });
    expect(subscription.buyCredits).toHaveBeenCalledWith('org-1', true, 'credits_1000', 'type:link', 'org-1');
    await controller.getCredits(member);
    expect(topUps.overview).toHaveBeenCalledWith('org-1', false);
    await controller.setCreditLimit(member, { organizationId: 'org-1', cap: 10_000 });
    expect(topUps.setCap).toHaveBeenCalledWith('org-1', false, 10_000, 'org-1');
    const { ValidationPipe } = await import('@nestjs/common');
    const pipe = new ValidationPipe({ transform: true });
    const read = (metatype: typeof BuyCreditsDto | typeof CreditCapDto, body: object) => pipe.transform(body, { type: 'body', metatype });
    await expect(read(BuyCreditsDto, { organizationId: 'org-1', pack: 'credits_500', paysWith: null })).resolves.toMatchObject({ pack: 'credits_500' });
    for (const body of [{ pack: 'standard', paysWith: null }, { pack: 'credits_1', paysWith: null }, { pack: 'credits_500' }, { pack: 'credits_500', paysWith: 'my card' }]) {
      await expect(read(BuyCreditsDto, { organizationId: 'org-1', ...body })).rejects.toMatchObject({ status: 400 });
    }
    for (const cap of [-1, 50_001, 10.5, '5000', null]) await expect(read(CreditCapDto, { organizationId: 'org-1', cap })).rejects.toMatchObject({ status: 400 });
    // it must say which business the screen was showing
    await expect(read(BuyCreditsDto, { pack: 'credits_500', paysWith: null })).rejects.toMatchObject({ status: 400 });
    await expect(read(CreditCapDto, { cap: 5000 })).rejects.toMatchObject({ status: 400 });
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
