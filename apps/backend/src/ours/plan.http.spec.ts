// OURS (2026-12-17): offline scheduler rehearsal. Only the two billing
// controllers are mounted. Use a fresh checkout_test schema and discard it.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import type { NextFunction, Request, Response } from 'express';
import { Module, ValidationPipe } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { stripeClient } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';
import { monthlyPrice, paidSubscription } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe.fixture';
import { SCHEDULER_PLANS } from '@gitroom/nestjs-libraries/ours/plans/scheduler.plans';
import { PlanController } from './plan.controller';
import { AutumnSubscription } from '@gitroom/nestjs-libraries/ours/plans/autumn/subscription';
import { CreditTopUps } from '@gitroom/nestjs-libraries/ours/credits/credit.top.ups';
import { AutumnReversals } from '@gitroom/nestjs-libraries/ours/plans/autumn/reversals';
import { StripeWebhookController } from './stripe.webhook.controller';
import { TrialOnlyCheckoutGuard } from './trial.only.checkout.guard';

const socket = process.env.OURS_CHECKOUT_TEST_SOCKET;

it.skipIf(!socket)('opens one checkout, expires it and confirms payment by signed HTTP delivery', async ({ onTestFinished }) => {
  if (!/^\/(?:private\/)?tmp\/kn-db\.\w{8}$/.test(socket) || !statSync(socket + '/.s.PGSQL.55737').isSocket()) {
    throw new Error('Expected the disposable PostgreSQL socket');
  }
  const db = new PrismaClient({
    datasourceUrl: 'postgresql://localqa@localhost:55737/postgres?schema=checkout_test&host=' + socket,
  });
  onTestFinished(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await db.$disconnect();
  });
  const secret = 'whsec_' + randomUUID();
  vi.stubEnv('DISABLE_REGISTRATION', 'true');
  vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
  vi.stubEnv('OURS_OWNER_INVITE', 'false');
  vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'true');
  vi.stubEnv('OURS_TRIAL_ONLY', 'true');
  vi.stubEnv('OURS_BILLING_MODE', 'stripe');
  vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', 'false');
  vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_test_fixture');
  vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', secret);

  const org = await db.organization.create({
    data: {
      name: 'Fictional scheduler business',
      users: { create: { role: 'ADMIN', user: { create: {
        email: randomUUID() + '@example.invalid', providerName: 'LOCAL', timezone: 0,
      } } } },
    },
    select: { id: true, users: { select: { role: true, user: { select: { email: true } } } } },
  });
  const { user } = org.users[0];
  const model = { model: db } as never;
  const plans = new PlanService(new PlanRepository(model, model, model, model),
    { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
  @Module({
    controllers: [PlanController, StripeWebhookController],
    // OURS (2026-12-20): the Autumn plan screen's service, unused here
    providers: [{ provide: PlanService, useValue: plans }, { provide: AutumnSubscription, useValue: {} },
      { provide: AutumnReversals, useValue: {} }, { provide: CreditTopUps, useValue: {} }],
  })
  class CheckoutModule {}
  const app = await NestFactory.create(CheckoutModule, { rawBody: true, logger: false, abortOnError: false });
  onTestFinished(() => app.close());
  app.useGlobalGuards(new TrialOnlyCheckoutGuard(new Reflector()));
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  // Simulate the signed-in session for this test process alone.
  const session = randomUUID();
  app.use('/ours/plan', (req: Request, _res: Response, next: NextFunction) => {
    if (req.headers.auth === session) Object.assign(req, { org, user });
    next();
  });
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  vi.stubEnv('FRONTEND_URL', origin);

  const plan = SCHEDULER_PLANS[0];
  const metadata = { organizationId: org.id, plan: plan.key };
  const paid = paidSubscription({ metadata }, plan, 'usd');
  const stripe = stripeClient();
  const customer = { id: paid.customer, email: user.email, metadata: { organizationId: org.id } };
  vi.spyOn(stripe.prices, 'list').mockResolvedValue({ data: [monthlyPrice(plan, 'usd')] } as never);
  vi.spyOn(stripe.customers, 'search').mockResolvedValue({ data: [] } as never);
  const create = vi.spyOn(stripe.customers, 'create').mockResolvedValue(customer as never);
  vi.spyOn(stripe.customers, 'retrieve').mockResolvedValue(customer as never);
  vi.spyOn(stripe.subscriptions, 'list').mockResolvedValue({ data: [], has_more: false } as never);
  const read = vi.spyOn(stripe.subscriptions, 'retrieve').mockResolvedValue(paid as never);
  const redirect = 'https://fixture.invalid/checkout';
  const open = vi.spyOn(stripe.checkout.sessions, 'create')
    .mockResolvedValueOnce({ id: 'cs_first', url: redirect } as never)
    .mockResolvedValueOnce({ id: 'cs_second', url: redirect } as never);
  const url = origin + '/ours/plan';
  const overview = async () => (await fetch(url, { headers: { auth: session } })).json();
  const buy = () => fetch(url, {
    method: 'PUT', headers: { auth: session, 'content-type': 'application/json' },
    body: JSON.stringify({ plan: plan.key }),
  });
  const event = (type: string, object: object) => {
    const payload = JSON.stringify({ id: 'evt_' + randomUUID(), object: 'event', livemode: false, type, data: { object } }, null, 2);
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
    return (tamper = false) => fetch(origin + '/ours/stripe/webhook', {
      method: 'POST', body: tamper ? payload + ' ' : payload, headers: { 'content-type': 'application/json', 'stripe-signature': signature },
    });
  };

  expect((await fetch(origin + '/auth/register', { method: 'POST' })).status).toBe(404);
  expect((await fetch(origin + '/auth/trial', { method: 'POST' })).status).toBe(404);
  expect((await fetch(url)).status).toBe(401);
  expect((await buy()).status).toBe(403);
  expect(open).not.toHaveBeenCalled();
  vi.stubEnv('OURS_TRIAL_ONLY', 'false');
  // OURS (2026-12-17): an authenticated reviewer cannot bypass the
  // missing Standard offer with a direct PUT. The four-plan test is separate.
  vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', undefined);
  vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', 'test');
  vi.stubEnv('OURS_STRIPE_STANDARD_PRICE_ID', monthlyPrice(plan, 'usd').id);
  for (const marked of [false, true]) {
    if (marked) await db.oursUsageCounter.create({
      data: { organizationId: org.id, period: 'lifetime', metric: 'publicTrialSignups', used: 1 },
    });
    const reviewer = await overview();
    expect(reviewer.scheduler).toBeUndefined();
    expect(reviewer.usage).toContainEqual(expect.objectContaining({ key: 'captionWeeks', limit: 2 }));
    expect(reviewer.plans).toEqual([]);
    expect((await buy()).status).toBe(403);
    expect(stripe.prices.list).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  }
  vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', undefined);
  vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'true');
  expect((await overview()).plans).toHaveLength(4);
  expect(await (await buy()).json()).toMatchObject({ redirect, plan: { status: 'trial' } });
  expect(create).toHaveBeenCalledWith({ email: user.email, metadata: customer.metadata }, expect.anything());
  expect(open).toHaveBeenCalledWith(expect.objectContaining({
    currency: 'usd', customer: paid.customer, metadata, subscription_data: { metadata },
    cancel_url: origin + '/plan?checkout=cancelled',
  }));
  expect((await buy()).status).toBe(409);
  expect(open).toHaveBeenCalledTimes(1);
  const page = { object: 'checkout.session', mode: 'subscription', client_reference_id: org.id, metadata };
  const expire = event('checkout.session.expired', { ...page, id: 'cs_first', status: 'expired' });
  expect((await expire(true)).status).toBe(400);
  expect((await overview()).plans).toEqual([]);
  expect((await expire()).status).toBe(200);
  expect((await overview()).plans).toHaveLength(4);
  expect((await buy()).status).toBe(200);
  expect(open).toHaveBeenCalledTimes(2);
  expect(create).toHaveBeenCalledTimes(1);
  expect((await expire()).status).toBe(200);
  expect((await overview()).plans).toEqual([]);
  const complete = event('checkout.session.completed', {
    ...page, id: 'cs_second', status: 'complete', payment_status: 'unpaid', subscription: paid.id,
  });
  expect((await complete()).status).toBe(200);
  expect(await overview()).toMatchObject({
    plan: { status: 'trial', summary: 'Check your existing payment or subscription before starting another plan.' },
    plans: [],
  });
  const invoice = event('invoice.paid', { object: 'invoice', subscription: paid.id });
  expect((await invoice(true)).status).toBe(400);
  expect(read).not.toHaveBeenCalled();
  expect((await invoice()).status).toBe(200);
  await plans.claim(org.id, 'postsScheduled');
  expect((await invoice()).status).toBe(200);
  expect(await overview()).toMatchObject({
    plan: { status: 'active', key: plan.key }, channels: { limit: 5 },
    usage: [{ key: 'postsScheduled', used: 1, limit: 1_000_000 }],
  });
});
