// OURS: verify TrialOnlyCheckoutGuard against the real NestJS route metadata
// of PlanController, BillingController and webhook controllers. Offline only:
// no database, Redis, Stripe or network calls.
import 'reflect-metadata';
import { Controller, HttpException, Post, type Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({
  SubscriptionService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({
  NotificationService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({
  UsersService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/services/payment/payment.service', () => ({
  PaymentService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({
  IntegrationService: class {},
}));

import { BillingController } from '@gitroom/backend/api/routes/billing.controller';
import { PaymentController } from '@gitroom/backend/api/routes/payment.controller';
import { StripeController } from '@gitroom/backend/api/routes/stripe.controller';
import { PlanController } from '@gitroom/backend/ours/plan.controller';
import { StripeWebhookController } from '@gitroom/backend/ours/stripe.webhook.controller';
import {
  PLAN_LIMIT_STATUS,
  TRIAL_ONLY_CHECKOUT_MESSAGE,
} from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { TrialOnlyCheckoutGuard } from './trial.only.checkout.guard';

const guard = new TrialOnlyCheckoutGuard(new Reflector());

type RouteSpec = [Type<unknown>, (...args: any[]) => unknown, string];

const ctx = (
  controller: Type<unknown>,
  handler: (...args: any[]) => unknown,
  method: string
) => new ExecutionContextHost([{ method }], controller, handler);

const expectBlocked = (context: ExecutionContextHost) => {
  let caught: unknown;
  try {
    guard.canActivate(context);
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(HttpException);
  expect((caught as HttpException).getStatus()).toBe(PLAN_LIMIT_STATUS);
  expect((caught as HttpException).message).toBe(TRIAL_ONLY_CHECKOUT_MESSAGE);
};

afterEach(() => {
  delete process.env.OURS_TRIAL_ONLY;
  vi.unstubAllEnvs();
});

describe('TrialOnlyCheckoutGuard', () => {
  // OURS (2026-12-16): only PlanService can start scheduler checkout.
  // OURS (2026-12-17): even an incomplete Standard opt-in closes upstream checkout.
  it.each(['OURS_SCHEDULER_TEST_ONLY', 'OURS_SCHEDULER_STANDARD_MODE'])(
    'keeps upstream checkout closed with %s and respects trial-only', flag => {
    vi.stubEnv(flag, flag === 'OURS_SCHEDULER_TEST_ONLY' ? 'true' : 'test');
    vi.stubEnv('OURS_BILLING_MODE', 'test');
    expectBlocked(ctx(BillingController, BillingController.prototype.subscribe, 'POST'));
    expectBlocked(ctx(BillingController, BillingController.prototype.embedded, 'POST'));
    expect(guard.canActivate(ctx(PlanController, PlanController.prototype.changePlan, 'PUT'))).toBe(true);
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    expectBlocked(ctx(PlanController, PlanController.prototype.changePlan, 'PUT'));
    expect(guard.canActivate(ctx(PlanController, PlanController.prototype.manageBilling, 'GET'))).toBe(true);
    expect(guard.canActivate(ctx(StripeWebhookController, StripeWebhookController.prototype.webhook, 'POST'))).toBe(true);
  });

  // OURS (2026-12-21): Autumn sells Standard; upstream checkout stays shut.
  it('keeps upstream checkout closed while Autumn bills, and its own checkout open with sales on', () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    expectBlocked(ctx(BillingController, BillingController.prototype.subscribe, 'POST'));
    expectBlocked(ctx(BillingController, BillingController.prototype.embedded, 'POST'));
    expect(guard.canActivate(ctx(PlanController, PlanController.prototype.startSubscription, 'POST'))).toBe(true);
    expect(guard.canActivate(ctx(StripeWebhookController, StripeWebhookController.prototype.webhook, 'POST'))).toBe(true);
  });

  it('isolates Autumn from payment routes, provider webhooks and upstream grants', () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn-sandbox');
    const blocked: RouteSpec[] = [
      [BillingController, BillingController.prototype.subscribe, 'POST'],
      [BillingController, BillingController.prototype.modifyPayment, 'GET'],
      [BillingController, BillingController.prototype.addSubscription, 'POST'],
      [StripeWebhookController, StripeWebhookController.prototype.webhook, 'POST'],
      [StripeController, StripeController.prototype.stripe, 'POST'],
      [PaymentController, PaymentController.prototype.webhook, 'POST'],
    ];
    for (const route of blocked) expect(() => guard.canActivate(ctx(...route))).toThrow('test workspace');
    // OURS (2026-12-19): account closure calls the upstream payment provider,
    // from Settings and from upstream's admin-sent deletion link alike.
    @Controller('/user')
    class UserRoutes {
      @Post('/delete-account')
      remove() {}
      @Post('/delete-account-link')
      removeFromLink() {}
      @Post('/delete-account-link/check')
      checkLink() {}
    }
    expect(() => guard.canActivate(ctx(UserRoutes, UserRoutes.prototype.remove, 'POST'))).toThrow('test workspace');
    expect(() => guard.canActivate(ctx(UserRoutes, UserRoutes.prototype.removeFromLink, 'POST'))).toThrow('test workspace');
    expect(guard.canActivate(ctx(UserRoutes, UserRoutes.prototype.checkLink, 'POST'))).toBe(true);
    expect(guard.canActivate(ctx(PlanController, PlanController.prototype.startAutumnTrial, 'POST'))).toBe(true);
    expect(guard.canActivate(ctx(PlanController, PlanController.prototype.changePlan, 'PUT'))).toBe(true);
  });

  it('blocks in-app plan changes and direct upstream checkout POSTs when OURS_TRIAL_ONLY=true', () => {
    process.env.OURS_TRIAL_ONLY = 'true';

    expectBlocked(ctx(PlanController, PlanController.prototype.changePlan, 'PUT'));
    expectBlocked(ctx(PlanController, PlanController.prototype.changePlan, 'put'));
    expectBlocked(ctx(BillingController, BillingController.prototype.subscribe, 'POST'));
    expectBlocked(ctx(BillingController, BillingController.prototype.subscribe, 'post'));
    expectBlocked(ctx(BillingController, BillingController.prototype.embedded, 'POST'));
    expectBlocked(ctx(BillingController, BillingController.prototype.finishTrial, 'POST'));
    expectBlocked(ctx(BillingController, BillingController.prototype.prorate, 'POST'));
  });

  // OURS (2026-12-20): Autumn's checkout and card saving, but not cancelling,
  // keeping a plan or the billing page.
  it('closes Autumn checkout and card saving when OURS_TRIAL_ONLY=true', () => {
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    expect(guard.canActivate(ctx(PlanController, PlanController.prototype.startSubscription, 'POST'))).toBe(true);
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    expectBlocked(ctx(PlanController, PlanController.prototype.startSubscription, 'POST'));
    expect(guard.canActivate(ctx(PlanController, PlanController.prototype.cancelSubscription, 'POST'))).toBe(true);
    expect(guard.canActivate(ctx(PlanController, PlanController.prototype.resumeSubscription, 'POST'))).toBe(true);
    expect(guard.canActivate(ctx(PlanController, PlanController.prototype.getSubscription, 'GET'))).toBe(true);
  });

  it('keeps overview, billing management, invoices, cancellation, plan grants and webhooks open', () => {
    process.env.OURS_TRIAL_ONLY = 'true';

    const allowed: RouteSpec[] = [
      [PlanController, PlanController.prototype.getOverview, 'GET'],
      [PlanController, PlanController.prototype.manageBilling, 'GET'],
      [StripeWebhookController, StripeWebhookController.prototype.webhook, 'POST'],
      [StripeController, StripeController.prototype.stripe, 'POST'],
      [PaymentController, PaymentController.prototype.webhook, 'POST'],
      [BillingController, BillingController.prototype.cancel, 'POST'],
      [BillingController, BillingController.prototype.modifyPayment, 'GET'],
      [BillingController, BillingController.prototype.getInvoices, 'GET'],
      [BillingController, BillingController.prototype.getRenewal, 'GET'],
      [BillingController, BillingController.prototype.getCurrentBilling, 'GET'],
      [BillingController, BillingController.prototype.addSubscription, 'POST'],
      [BillingController, BillingController.prototype.cancelSubscription, 'POST'],
    ];

    for (const [controller, handler, method] of allowed) {
      expect(guard.canActivate(ctx(controller, handler, method))).toBe(true);
    }
  });

  it('leaves every route unchanged unless OURS_TRIAL_ONLY is explicitly "true"', () => {
    const blockedWhenOn: RouteSpec[] = [
      [PlanController, PlanController.prototype.changePlan, 'PUT'],
      [BillingController, BillingController.prototype.subscribe, 'POST'],
      [BillingController, BillingController.prototype.embedded, 'POST'],
      [BillingController, BillingController.prototype.finishTrial, 'POST'],
      [BillingController, BillingController.prototype.prorate, 'POST'],
    ];

    for (const value of [undefined, '', 'false', '1', 'yes', 'TRUE']) {
      if (value === undefined) delete process.env.OURS_TRIAL_ONLY;
      else process.env.OURS_TRIAL_ONLY = value;

      for (const [controller, handler, method] of blockedWhenOn) {
        expect(guard.canActivate(ctx(controller, handler, method)), String(value)).toBe(true);
      }
    }
  });

  it('ignores unrelated controllers and non-HTTP contexts', () => {
    process.env.OURS_TRIAL_ONLY = 'true';

    @Controller('/ours/captions')
    class OtherController {
      @Post('/subscribe')
      subscribe() {}
    }

    expect(guard.canActivate(ctx(OtherController, OtherController.prototype.subscribe, 'POST'))).toBe(true);

    const rpc = ctx(BillingController, BillingController.prototype.subscribe, 'POST');
    rpc.setType('rpc');
    expect(guard.canActivate(rpc)).toBe(true);
  });
});
