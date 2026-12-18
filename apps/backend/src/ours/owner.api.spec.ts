// Real HTTP and PostgreSQL on Unix sockets. Seed one enrolled owner's
// admission, login and Page history. Discard the schema after the run.
import 'reflect-metadata';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { request } from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import { Module, ValidationPipe } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import Stripe from 'stripe';
import { expect, it, vi } from 'vitest';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import * as capability from '@gitroom/nestjs-libraries/ours/publishing/facebook.capability';
import { enableScheduler } from '@gitroom/nestjs-libraries/ours/plans/autumn/scheduler.fixture';
import { enrolAdmission } from '@gitroom/nestjs-libraries/ours/plans/hosted.pilot';
import { OWNER_ACCOUNT, OWNER_SCOPE, withOwnerAccess } from '@gitroom/nestjs-libraries/ours/plans/owner.access';
import { hostedLink } from '@gitroom/nestjs-libraries/ours/plans/owner.sandbox';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { monthlyPrice, paidSubscription } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe.fixture';
import { SCHEDULER_STANDARD as standard } from '@gitroom/nestjs-libraries/ours/plans/scheduler.plans';
import { AuthMiddleware } from '../services/auth/auth.middleware';
import { PlanController } from './plan.controller';
import { StripeWebhookController } from './stripe.webhook.controller';
import { TrialOnlyCheckoutGuard } from './trial.only.checkout.guard';

vi.mock('@gitroom/nestjs-libraries/sentry/initialize.sentry', () => ({ setSentryUserContext: vi.fn() }));

const socket = process.env.OURS_OWNER_API_TEST_SOCKET;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const account = 'acct_TestOwner01', priceId = 'price_TestMonthly01';
const session = 'cs_test_Direct01', customer = 'cus_Direct01', subscription = 'sub_Direct01';
const invoice = 'in_Direct01', payment = 'pi_Direct01', charge = 'ch_Direct01';
const redirect = 'https://checkout.stripe.com/g/pay/' + session + '#test';

async function trial(db: PrismaClient, organizationId: string, ownerId: string, boot: string) {
  const email = ownerId + '@example.invalid';
  const owner = { organizationId, ownerId };
  const now = new Date();
  const deadline = new Date(+now + 3600000);
  await db.organization.create({ data: { id: organizationId, apiKey: randomUUID(), name: 'Offline',
    users: { create: { role: 'SUPERADMIN', user: { create: {
      id: ownerId, email, providerName: 'LOCAL', activated: true, timezone: 0,
    } } } } } });
  const membership = await db.userOrganization.findFirstOrThrow({ where: { organizationId } });
  await db.oursPlanSubscription.create({ data: { organizationId, plan: 'trial', trialEndsAt: deadline } });
  await db.oursUsageCounter.createMany({ data: ['schedulerTrialSignups', 'publicTrialSignups'].map(metric =>
    ({ organizationId, period: 'lifetime', metric, used: 1 })) });
  const hostedScope = await db.$transaction(tx => enrolAdmission(tx, organizationId, ownerId));
  await db.oursHostedAdmission.create({ data: {
    ...owner, hostedScope, emailDigest: hash(email), deadline, openedAt: now, codeCap: 1,
    workspaceReservedAt: now, closedAt: now, mailState: 'sent', outcome: 'consumed',
    events: { create: ['firstLogin', 'returnLogin', 'closureReviewed'].map(action => ({
      action, actor: action === 'closureReviewed' ? 'operator' : ownerId, reason: 'Offline', changedAt: now,
    })) },
  } });
  const audit = { ...owner, actor: 'operator', reason: 'Offline' };
  const { generation } = await db.oursFacebookScope.create({ data: { ...audit, customer: true } });
  const pageId = '80123', integrationId = randomUUID(), postId = randomUUID(), saveId = randomUUID();
  const page = { ...owner, pageId, integrationId };
  await db.integration.create({ data: { id: integrationId, organizationId, internalId: pageId, name: 'Offline',
    type: 'social', token: 'unused', providerIdentifier: 'facebook' } });
  await db.oursFacebookPilot.create({ data: page });
  const grant = await db.oursFacebookGrant.create({ data: { ...audit, ...page, boot, active: 'PILOT',
    membershipId: membership.id, connectedAt: now, generation } });
  await db.oursFacebookIntent.create({ data: { ...page, grantId: grant.id, state: 'CONFIRMED', saveId, postId,
    postGroup: postId, approvedHash: hash(postId), publishDate: now } });
  const release = { releaseId: '80123_1', releaseURL: 'https://example.invalid/post' };
  await db.oursFacebookPublish.create({ data: { organizationId, postId, saveId, workflowId: 'post_' + postId,
    runId: randomUUID(), confirmedAt: now, ...release } });
  await db.oursCalendarSave.create({ data: { organizationId, integrationId, saveId } });
  await db.post.create({ data: { organizationId, integrationId, id: postId, group: postId, state: 'PUBLISHED',
    content: 'Offline', publishDate: now, publishedAt: now, ...release } });
}

function provider(organizationId: string, ownerId: string) {
  const price = { ...monthlyPrice(standard, 'usd'), object: 'price', id: priceId };
  const control = { account, refunded: false, wrongInvoice: false, customers: 0, pages: 0 };
  let target: Record<string, string>, page: Stripe.Checkout.Session, sub: Stripe.Subscription;
  const list = (...data: object[]) => ({ object: 'list', data, has_more: false });
  const exchange = vi.fn(async (url: URL, init: RequestInit) => {
    const headers = new Headers(init.headers), body = new URLSearchParams(String(init.body || ''));
    expect(url.origin).toBe('https://no-network.invalid');
    expect(headers.get('stripe-version')).toBe('2026-02-25.clover');
    expect(headers.has('stripe-account') || headers.has('stripe-context')).toBe(false);
    switch (init.method + ' ' + url.pathname) {
      case 'GET /v1/account': return { object: 'account', id: control.account };
      case 'GET /v1/prices/' + priceId: return price;
      case 'GET /v1/prices':
        expect(url.searchParams.get('lookup_keys[0]')).toBe(price.lookup_key);
        return list(price);
      case 'POST /v1/customers':
        control.customers++;
        target = { organizationId, ownerId, reservationId: body.get('metadata[reservationId]')! };
        expect(headers.get('idempotency-key')).toBe('customer/' + target.reservationId);
        for (const [k, v] of Object.entries(target)) expect(body.get('metadata[' + k + ']')).toBe(v);
        return { object: 'customer', id: customer, livemode: false, metadata: target };
      case 'GET /v1/customers/' + customer: return { object: 'customer', id: customer, livemode: false, metadata: target };
      case 'POST /v1/checkout/sessions': {
        control.pages++;
        expect(headers.get('idempotency-key')).toBe(target.reservationId);
        expect(Object.fromEntries(body)).toMatchObject({ mode: 'subscription', customer, currency: 'usd',
          'payment_method_types[0]': 'card', 'adaptive_pricing[enabled]': 'false', client_reference_id: organizationId,
          'line_items[0][price]': priceId, 'line_items[0][quantity]': '1',
          success_url: 'https://app.example.invalid/plan?checkout=success',
          cancel_url: 'https://app.example.invalid/plan?checkout=cancelled' });
        const metadata = { ...target, plan: standard.key, standardCustomer: customer };
        for (const prefix of ['metadata', 'subscription_data[metadata]']) {
          for (const [k, v] of Object.entries(metadata)) expect(body.get(prefix + '[' + k + ']')).toBe(v);
        }
        page = { object: 'checkout.session', id: session, livemode: false, status: 'open', mode: 'subscription',
          customer, metadata, client_reference_id: organizationId, currency: 'usd', amount_total: 2900, invoice: null,
          subscription: null, url: redirect, success_url: body.get('success_url'), cancel_url: body.get('cancel_url'),
          expires_at: Math.floor(Date.now() / 1000) + 3600, adaptive_pricing: { enabled: false },
          payment_method_types: ['card'], payment_status: 'unpaid' } as unknown as Stripe.Checkout.Session;
        return page;
      }
      case 'GET /v1/checkout/sessions/' + session + '/line_items':
        return list({ price, quantity: 1, amount_total: 2900, currency: 'usd' });
      case 'GET /v1/checkout/sessions/' + session: return control.wrongInvoice ? { ...page, invoice: 'in_Other' } : page;
      case 'GET /v1/subscriptions/' + subscription:
        expect(url.searchParams.get('expand[0]')).toBe('latest_invoice.payments');
        return sub;
      case 'GET /v1/payment_intents/' + payment: return { object: 'payment_intent', id: payment, customer, livemode: false,
        currency: 'usd', amount: 2900, amount_received: 2900, latest_charge: charge, status: 'succeeded' };
      case 'GET /v1/charges/' + charge: return { object: 'charge', id: charge, payment_intent: payment, customer,
        livemode: false, currency: 'usd', paid: true, status: 'succeeded', amount: 2900,
        refunded: control.refunded, disputed: false, amount_refunded: control.refunded ? 2900 : 0 };
      default: throw Error('Unexpected provider call');
    }
  });
  function pay() {
    page = { ...page, url: null, payment_status: 'paid', status: 'complete', subscription, invoice };
    sub = paidSubscription({ id: subscription, customer, metadata: page.metadata, cancel_at_period_end: false }, standard, 'usd');
    const bill = sub.latest_invoice as Stripe.Invoice;
    const start = Math.floor(Date.now() / 1000), end = start + 30 * 86400;
    Object.assign(sub.items, { object: 'list' });
    Object.assign(sub.items.data[0], { price, current_period_start: start, current_period_end: end });
    Object.assign(bill, { id: invoice, customer, object: 'invoice' });
    Object.assign(bill.lines, { object: 'list' });
    Object.assign(bill.lines.data[0], { invoice, object: 'line_item', period: { start, end },
      pricing: { type: 'price_details', price_details: { price: priceId } } });
    Object.assign(bill.payments, { object: 'list' });
    Object.assign(bill.payments.data[0], { invoice, object: 'invoice_payment', id: 'inpay_Test01',
      payment: { type: 'payment_intent', payment_intent: payment } });
    return { ...page, ui_mode: 'hosted_page' };
  }
  return { control, exchange, pay, open: () => page, price };
}

it.skipIf(!socket)('consumes one approval over HTTP and grants only a signed, paid Endive completion', async ({ onTestFinished }) => {
  if (!/^\/private\/tmp\/kn-db\.\w{8}$/.test(socket) || !statSync(socket + '/.s.PGSQL.55737').isSocket()) {
    throw Error('Expected a private disposable PostgreSQL socket');
  }
  const db = new PrismaClient({
    datasourceUrl: 'postgresql://localqa@localhost:55737/postgres?schema=owner_api_qa&host=' + socket,
  });
  onTestFinished(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await db.$disconnect();
  });
  const boot = randomUUID(), ownerId = randomUUID(), organizationId = randomUUID();
  for (const [name, value] of Object.entries({
    OURS_OWNER_STANDARD_FIXTURE: OWNER_SCOPE, OURS_ADMISSION_FIXTURE: 'private', OURS_MANAGED_BOOT: boot,
    FRONTEND_URL: 'https://app.example.invalid', OURS_HOSTED_TRIAL_GUARD: 'true',
    OURS_TRIAL_ONLY: 'true', DISABLE_REGISTRATION: 'true', JWT_SECRET: randomBytes(32).toString('hex'),
  })) vi.stubEnv(name, value);
  vi.spyOn(capability, 'pilotBoot').mockReturnValue(boot);
  const store = { model: db } as never;
  const repo = new PlanRepository(store, store, store, store);
  const plans = new PlanService(repo, { getIntegrationsList: async () => db.integration.findMany({ where: { organizationId } }) } as never);
  const auth = new AuthMiddleware(new OrganizationRepository(store, store, store, store) as never,
    new UsersRepository(store, store) as never);
  const token = (id: string) => AuthService.signJWT({ id, activated: true, providerName: 'LOCAL' }, { expiresIn: '1h' });
  const jwt = token(ownerId);
  const socketPath = socket + '/owner.sock';
  @Module({ controllers: [PlanController, StripeWebhookController], providers: [{ provide: PlanService, useValue: plans }] })
  class LocalPlanModule {}
  const { exchange, control, open, pay, price } = provider(organizationId, ownerId);
  const signingSecret = 'whsec_' + randomBytes(32).toString('hex');
  const stripe = { organizationId, ownerId, account, priceId, signingSecret, exchange };
  const { autumn } = enableScheduler(organizationId, true);
  const call = (method: string, path: string, body = '', headers: Record<string, string> = {}) =>
    new Promise<{ status: number; data: any }>((resolve, reject) => {
      const req = request({ socketPath, method, path, agent: false, headers: { 'content-type': 'application/json', ...headers } }, res => {
        let text = '';
        res.setEncoding('utf8').on('data', chunk => text += chunk);
        res.on('end', () => resolve({ status: res.statusCode!, data: text ? JSON.parse(text) : null }));
      });
      req.on('error', reject).end(body);
    });
  const buy = (revision = 1, auth = jwt, plan = standard.key, showorg: string = organizationId) => call('PUT', '/ours/plan',
    JSON.stringify({ plan, approvalRevision: revision }), { auth, showorg });
  const overview = () => call('GET', '/ours/plan?checkout=success', '', { auth: jwt, showorg: organizationId });
  const where = { organizationId };
  const plan = () => db.oursPlanSubscription.findUniqueOrThrow({ where });
  const serve = async (run: () => Promise<void>) => {
    const app = await NestFactory.create(LocalPlanModule, { rawBody: true, logger: false, abortOnError: false });
    app.useGlobalGuards(new TrialOnlyCheckoutGuard(new Reflector()));
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    app.use('/ours/plan', (req: Request, res: Response, next: NextFunction) => {
      req.cookies = {};
      auth.use(req, res, next).catch(() => res.status(403).end());
    });
    try {
      await app.listen(socketPath);
      await run();
    } finally { await app.close(); }
  };
  await withOwnerAccess({ db, autumn, stripe }, () => trial(db, organizationId, ownerId, boot));
  const admin = randomUUID();
  await db.userOrganization.create({ data: { role: 'ADMIN', organization: { connect: { id: organizationId } },
    user: { create: { id: admin, email: admin + '@example.invalid', providerName: 'LOCAL', activated: true, timezone: 0 } } } });
  const other = await db.organization.create({ data: { name: 'Other', apiKey: randomUUID(),
    users: { create: { role: 'SUPERADMIN', userId: ownerId } } } });
  await serve(async () => expect((await buy()).status).toBe(403));
  await withOwnerAccess({ db, autumn, stripe }, () => serve(async () => {
    expect((await buy()).status).toBe(409);
    const gate = repo.hostedPilot();
    expect(await gate.changeApproval({ organizationId, ownerId, environment: 'owner-fixture', account: OWNER_ACCOUNT },
      0, new Date(Date.now() + 60000), { actor: 'operator', reason: 'Approved offline' })).toBe(true);
    vi.stubEnv('NODE_ENV', 'production');
    expect((await buy()).status).toBe(403);
    vi.stubEnv('NODE_ENV', 'test');
    expect((await buy(1, 'bad')).status).toBe(403);
    expect((await buy(1, token(admin))).status).toBe(409);
    expect((await buy(1, jwt, standard.key, other.id)).status).toBe(409);
    expect((await buy(2)).status).toBe(409);
    expect((await buy(1, jwt, 'growth')).status).toBe(409);
    expect(exchange).not.toHaveBeenCalled();
    control.account = 'acct_Other';
    expect((await buy()).status).toBe(409);
    control.account = account;
    price.active = false;
    expect((await buy()).status).toBe(409);
    price.active = true;
    expect(await db.oursCheckoutReservation.count()).toBe(0);
    const results = await Promise.all([buy(), buy()]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect(results.find(r => r.status === 200)?.data).toMatchObject({ redirect, plan: { status: 'trial' } });
    expect(control).toMatchObject({ customers: 1, pages: 1 });
    expect(hostedLink({ ...open(), url: redirect.replace('/g/', '/c/') })).toBeTruthy();
    for (const url of [redirect + '\n', redirect.replace('.com/', '.com.evil/'), redirect.replace(session, session + 'x'),
      redirect.replace('/pay/', '/pay/../pay/'), redirect.replace('#', '?')]) expect(hostedLink({ ...open(), url })).toBeNull();
    expect(await db.oursCheckoutReservation.findMany({ where })).toMatchObject([{
      sessionDigest: hash(session), sandboxAccount: account, sandboxPrice: priceId, sandboxCustomer: customer, settledAt: null,
    }]);
    expect((await overview()).data.plan.status).toBe('trial');
    expect(await db.oursOwnerReceipt.count()).toBe(0);
  }));

  const signed = pay();
  const bytes = (object = signed, patch = {}) => JSON.stringify({ id: 'evt_Owner01', object: 'event',
    type: 'checkout.session.completed', api_version: '2026-11-18.endive', livemode: false, data: { object }, ...patch }, null, 2);
  const payload = bytes();
  const post = async (body = payload, tamper = false, delta = 0) => (await call('POST', '/ours/stripe/webhook',
    tamper ? body + ' ' : body, { 'stripe-signature': Stripe.webhooks.generateTestHeaderString({
      payload: body, secret: signingSecret, timestamp: Math.floor(Date.now() / 1000) + delta,
    }) })).status;
  await withOwnerAccess({ db, autumn, stripe }, () => serve(async () => {
    exchange.mockClear();
    vi.stubEnv('NODE_ENV', 'production');
    expect(await post()).toBe(400);
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', 'true');
    expect(await post()).toBe(400);
    vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', undefined);
    expect(await post(payload, true)).toBe(400);
    for (const offset of [-600, 600]) expect(await post(payload, false, offset)).toBe(400);
    for (const patch of [{ account }, { context: 'ctx_Test' }, { livemode: true }, { api_version: '2026-02-25.clover' },
      { type: 'invoice.paid' }]) expect(await post(bytes(signed, patch))).toBe(400);
    for (const patch of [{ id: 'cs_test_Other' }, { customer: 'cus_Other' }, { payment_status: 'unpaid' as const },
      { metadata: { ...signed.metadata, organizationId: randomUUID() } },
      { metadata: { ...signed.metadata, ownerId: randomUUID() } },
      { metadata: { ...signed.metadata, reservationId: randomUUID() } }]) expect(await post(bytes({ ...signed, ...patch }))).toBe(400);
    expect(exchange).not.toHaveBeenCalled();
    control.account = 'acct_Other';
    expect(await post()).toBe(400);
    control.account = account;
    control.wrongInvoice = true;
    expect(await post()).toBe(400);
    control.wrongInvoice = false;
    control.refunded = true;
    expect(await post()).toBe(400);
    control.refunded = false;
    expect(await plan()).toMatchObject({ plan: 'trial', billingRevision: 0 });
    expect(await db.oursOwnerPayment.count()).toBe(0);
    expect(await Promise.all([post(), post()])).toEqual([200, 200]);
  }));
  await withOwnerAccess({ db, autumn, stripe }, () => serve(async () => {
    const before = await plan();
    expect(await post()).toBe(200);
    expect(await post(payload + ' ')).toBe(400);
    expect(await plan()).toEqual(before);
    expect((await buy()).status).toBe(409);
    expect((await overview()).data).toMatchObject({ plan: { key: standard.key, status: 'active' }, channels: { limit: 5 } });
    expect(await plan()).toMatchObject({ plan: standard.key, billingRevision: 1, standardPeriodRequired: true });
    expect(await db.oursOwnerReceipt.findMany({ where })).toMatchObject([{ eventDigest: hash(payload), priceId, paymentId: payment }]);
    expect(await db.oursOwnerPayment.count({ where })).toBe(1);
    expect(await db.oursBillingSubscription.count({ where })).toBe(1);
    expect(await db.oursCheckoutReservation.count({ where })).toBe(1);
    expect(control).toMatchObject({ customers: 1, pages: 1 });
    await repo.schedulerAccess(organizationId);
    await withOwnerAccess({ db, autumn, stripe: { ...stripe, account: 'acct_Other' } }, async () => {
      await expect(repo.schedulerAccess(organizationId)).rejects.toMatchObject({ status: 403 });
    });
    await db.oursOwnerPayment.update({ where: { paymentId: payment }, data: { review: 'refund-pending' } });
    await expect(repo.schedulerAccess(organizationId)).rejects.toMatchObject({ status: 403 });
    expect(await post()).toBe(400);
    expect((await db.oursOwnerPayment.findUniqueOrThrow({ where: { paymentId: payment } })).review).toBe('refund-pending');
  }));
}, 30000);
