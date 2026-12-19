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
import { expect, it, onTestFinished, vi } from 'vitest';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import * as capability from '@gitroom/nestjs-libraries/ours/publishing/facebook.capability';
import { enableScheduler } from '@gitroom/nestjs-libraries/ours/plans/autumn/scheduler.fixture';
import { checkedDeletionOrgs } from '@gitroom/nestjs-libraries/ours/erasure/account.deletion';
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
  const control = { account, refunded: false, wrongInvoice: false, customers: 0, pages: 0,
    lost: false, lookup: '', pauseRead: undefined as undefined | (() => Promise<void>),
    stale: false, partial: false, ambiguous: false, wrongAllocation: false, missingRefund: false,
    wait: undefined as undefined | (() => Promise<void>) };
  const debit = () => ({ object: 'charge', id: charge, payment_intent: payment, customer, metadata: {},
    livemode: false, currency: 'usd', paid: true, status: 'succeeded', amount: 2900, disputed: false,
    refunded: control.refunded, amount_refunded: control.refunded ? 2900 : control.partial ? 100 : 0 });
  const refund = { object: 'refund', id: 're_Direct01', charge, payment_intent: payment,
    amount: 2900, currency: 'usd', status: 'succeeded' };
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
      case 'GET /v1/customers/' + customer: return { object: 'customer', id: customer, livemode: false,
        metadata: control.lookup === 'wrongOwner' ? { ...target, ownerId: 'other' } : target };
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
          customer, metadata, client_reference_id: organizationId, currency: 'usd', amount_total: 2900, invoice: null, payment_intent: null,
          subscription: null, url: redirect, success_url: body.get('success_url'), cancel_url: body.get('cancel_url'),
          expires_at: Math.floor(Date.now() / 1000) + 3600, adaptive_pricing: { enabled: false },
          payment_method_types: ['card'], payment_status: 'unpaid' } as unknown as Stripe.Checkout.Session;
        if (control.lost) throw Error('Lost Checkout response');
        return page;
      }
      case 'GET /v1/checkout/sessions':
        expect(Object.fromEntries(url.searchParams)).toEqual({ customer, limit: '2' });
        switch (control.lookup) {
          case 'error': throw Error('Read failed');
          case 'empty': return list();
          case 'duplicate': return list(page, page);
          case 'truncated': return { ...list(page), has_more: true };
          case 'wrongCustomer': return list({ ...page, customer: 'cus_Other' });
          default: return list(page);
        }
      case 'GET /v1/checkout/sessions/' + session + '/line_items':
        return list({ price: control.lookup === 'wrongPrice' ? { ...price, id: 'price_Other' } : price,
          quantity: 1, amount_total: 2900, currency: 'usd' });
      case 'GET /v1/checkout/sessions/' + session: {
        const observed = { ...page };
        await control.pauseRead?.();
        if (control.lookup === 'wrongSession') return { ...observed, id: 'cs_test_Other' };
        return control.wrongInvoice ? { ...observed, invoice: 'in_Other' } : observed;
      }
      case 'GET /v1/invoice_payments': {
        expect(url.searchParams.get('payment[type]')).toBe('payment_intent');
        expect(url.searchParams.get('payment[payment_intent]')).toBe(payment);
        const allocation = (sub.latest_invoice as Stripe.Invoice).payments.data[0];
        return { ...list(control.wrongAllocation ? { ...allocation, invoice: 'in_Other' } : allocation),
          has_more: control.ambiguous };
      }
      case 'GET /v1/invoices/' + invoice:
        expect(url.searchParams.get('expand[0]')).toBe('payments');
        return sub.latest_invoice;
      case 'GET /v1/refunds':
        expect(url.searchParams.get('charge')).toBe(charge);
        await control.wait?.();
        return control.missingRefund ? list() : list(refund);
      case 'GET /v1/subscriptions/' + subscription:
        if (!url.searchParams.has('expand[0]')) return { ...sub, latest_invoice: invoice };
        expect(url.searchParams.get('expand[0]')).toBe('latest_invoice.payments');
        return control.stale ? { ...sub, status: 'active', ended_at: null } : sub;
      case 'GET /v1/payment_intents/' + payment: return { object: 'payment_intent', id: payment, customer, livemode: false,
        currency: 'usd', amount: 2900, amount_received: 2900, latest_charge: charge, status: 'succeeded' };
      case 'GET /v1/charges/' + charge: return debit();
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
  function cancel() {
    sub = { ...sub, status: 'canceled', ended_at: Math.floor(Date.now() / 1000) };
    return { ...sub, latest_invoice: invoice };
  }
  return { control, exchange, pay, cancel, debit, open: () => page, price };
}

const recoveryCases = ['recover', 'revoked', 'stale', 'lostrefund', 'expire', 'late'];
it.skipIf(!socket).each([...recoveryCases, 'purchase', 'deletion', 'refund', 'partial', 'uncertain', 'early'])(
  'consumes one approval over HTTP and checks signed Endive events / %s', async scenario => {
  if (!/^\/private\/tmp\/kn-db\.\w{8}$/.test(socket) || !statSync(socket + '/.s.PGSQL.55737').isSocket()) {
    throw Error('Expected a private disposable PostgreSQL socket');
  }
  const db = new PrismaClient({
    datasourceUrl: 'postgresql://localqa@localhost:55737/postgres?schema=owner_api_qa_' + scenario + '&host=' + socket,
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
  const service = (repository: PlanRepository) => new PlanService(repository, {
    getIntegrationsList: async () => db.integration.findMany({ where: { organizationId } }),
  } as never);
  const plans = service(repo);
  const auth = new AuthMiddleware(new OrganizationRepository(store, store, store, store) as never,
    new UsersRepository(store, store) as never);
  const token = (id: string) => AuthService.signJWT({ id, activated: true, providerName: 'LOCAL' }, { expiresIn: '1h' });
  const jwt = token(ownerId);
  const socketPath = socket + '/owner.sock';
  // Each listener gets a new repository and service. Only PostgreSQL and
  // the simulated provider retain checkout state across Nest restarts.
  @Module({ controllers: [PlanController, StripeWebhookController], providers: [{
    provide: PlanService, useFactory: () => service(new PlanRepository(store, store, store, store)),
  }] })
  class LocalPlanModule {}
  const { exchange, control, open, pay, price, cancel, debit } = provider(organizationId, ownerId);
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
  const lost = recoveryCases.includes(scenario);
  const recover = (revision = 1, auth = jwt, showorg: string = organizationId) => call('PUT', '/ours/plan/recover',
    JSON.stringify({ plan: standard.key, approvalRevision: revision }), { auth, showorg });
  const overview = (auth = jwt, showorg: string = organizationId) =>
    call('GET', '/ours/plan?checkout=success', '', { auth, showorg });
  const checkView = async (expected?: object, auth = jwt, showorg: string = organizationId) => {
    const calls = exchange.mock.calls.length;
    const { status, data } = await overview(auth, showorg);
    expect(status).toBe(200);
    expect(data).toMatchObject({ organizationId: showorg, plans: [],
      billing: { mode: 'off', trialOnly: true, canChange: false, canManage: false } });
    expect(data.billing.ownerCheckout).toEqual(expected);
    for (const value of [ownerId, auth, account, priceId, session, customer, subscription, signingSecret, 'redirect']) {
      expect(JSON.stringify(data)).not.toContain(value);
    }
    expect(exchange).toHaveBeenCalledTimes(calls);
    return data.plan;
  };
  const recovery = { state: 'recover', approvalRevision: 1 };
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
  // Reviewer trials have just the public marker. Even a superadmin in
  // that workspace must keep the original trial-only overview.
  await db.oursUsageCounter.create({ data: { organizationId: other.id, period: 'lifetime',
    metric: 'publicTrialSignups', used: 1 } });
  let reviewerView: unknown;
  await serve(async () => {
    reviewerView = (await overview(jwt, other.id)).data;
    expect((await buy()).status).toBe(403);
    expect((await recover()).status).toBe(403);
  });
  await withOwnerAccess({ db, autumn, stripe }, () => serve(async () => {
    expect((await buy()).status).toBe(409);
    await checkView();
    const gate = repo.hostedPilot();
    const until = new Date(Date.now() + 60000);
    expect(await gate.changeApproval({ organizationId, ownerId, environment: 'owner-fixture', account: OWNER_ACCOUNT },
      0, until, { actor: 'operator', reason: 'Approved offline' })).toBe(true);
    await checkView({ state: 'approved', approvalRevision: 1, monthlyCents: 2900, expiresAt: until.toISOString() });
    await checkView(undefined, token(admin));
    await checkView(undefined, jwt, other.id);
    expect((await overview(jwt, other.id)).data).toEqual(reviewerView);
    vi.stubEnv('NODE_ENV', 'production');
    await checkView();
    expect((await buy()).status).toBe(403);
    vi.stubEnv('NODE_ENV', 'test');
    expect((await recover()).status).toBe(409); // recovery cannot spend the approval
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
    control.lost = lost;
    const results = await Promise.all([buy(), buy()]);
    await checkView(recovery);
    if (lost) {
      expect(results.map(r => r.status)).toEqual([409, 409]);
      expect(control).toMatchObject({ customers: 1, pages: 1 });
      expect(await db.oursCheckoutReservation.findMany({ where })).toMatchObject([{
        sessionDigest: null, sandboxAccount: account, sandboxPrice: priceId, sandboxCustomer: customer, settledAt: null,
      }]);
      return;
    }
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

  const expiredAt = Math.floor(Date.now() / 1000);
  const signed = lost ? open() : pay();
  const bytes = (object: object = signed, patch = {}) => JSON.stringify({ id: 'evt_Owner01', object: 'event',
    type: 'checkout.session.completed', api_version: '2026-11-18.endive', livemode: false, data: { object }, ...patch }, null, 2);
  const payload = bytes();
  const post = async (body = payload, tamper = false, delta = 0) => (await call('POST', '/ours/stripe/webhook',
    tamper ? body + ' ' : body, { 'stripe-signature': Stripe.webhooks.generateTestHeaderString({
      payload: body, secret: signingSecret, timestamp: Math.floor(Date.now() / 1000) + delta,
    }) })).status;
  const close = () => checkedDeletionOrgs(ownerId, repo, async () => [{ id: organizationId }], { checked: [organizationId] });
  const blocked = (deletionBlocked: string) => expect(close()).rejects.toMatchObject({ status: 409, response: { deletionBlocked } });
  const refund = (id = 'evt_Refund') => bytes(debit(), { id, type: 'charge.refunded' });
  const run = (fn: () => Promise<void>) => withOwnerAccess({ db, autumn, stripe }, () => serve(fn));
  const currentReservation = () => db.oursCheckoutReservation.findFirstOrThrow({ where });
  const expiry = () => bytes({ ...open(), status: 'expired', url: null, payment_status: 'unpaid',
    invoice: null, subscription: null, expires_at: expiredAt }, { id: 'evt_Expiry', type: 'checkout.session.expired' });
  const expire = () => Object.assign(open(), { status: 'expired', url: null, expires_at: expiredAt });
  const noLink = async (req = recover()) => {
    const result = await req;
    expect(result.status).toBe(409);
    expect(result.data.redirect).toBeUndefined();
    expect(JSON.stringify(result.data)).not.toContain(session);
  };
  const one = async () => {
    expect(control).toMatchObject({ customers: 1, pages: 1 });
    expect(await db.oursCheckoutReservation.count()).toBe(1);
    expect(await db.oursHostedChange.count({ where: { action: 'reserve' } })).toBe(1);
    expect(await db.oursHostedPilot.findFirst()).toMatchObject({ revision: 2, approvedUntil: null });
    await noLink(buy());
    expect(control).toMatchObject({ customers: 1, pages: 1 });
  };
  if (lost) {
    await db.$disconnect();
    await serve(async () => { await checkView(); });
    await run(async () => {
      exchange.mockClear();
      await checkView(recovery);
      await checkView(undefined, token(admin));
      await checkView(undefined, jwt, other.id);
      expect((await recover(1, 'bad')).status).toBe(403);
      await noLink(recover(1, token(admin)));
      await noLink(recover(1, jwt, other.id));
      await noLink(recover(2));
      vi.stubEnv('NODE_ENV', 'production');
      expect((await recover()).status).toBe(403);
      vi.stubEnv('NODE_ENV', 'test');
      expect(exchange).not.toHaveBeenCalled();
      await one();
      await blocked('pending');
    });
    if (scenario === 'recover') {
      await run(async () => {
        const before = await currentReservation();
        for (const lookup of ['empty', 'duplicate', 'truncated', 'wrongOwner', 'wrongCustomer', 'wrongPrice',
          'wrongSession', 'error']) {
          control.lookup = lookup;
          await noLink();
        }
        control.lookup = '';
        control.account = 'acct_Other';
        await noLink();
        control.account = account;
        expect(await currentReservation()).toEqual(before);
        await one();
        await blocked('pending');
        const replies = await Promise.all([recover(), recover()]);
        for (const reply of replies) expect(reply).toEqual({ status: 200, data: { redirect } });
        expect(await currentReservation()).toMatchObject({ sessionDigest: hash(session), outcome: null, settledAt: null });
      });
      await run(async () => {
        const original = { ...open() };
        Object.assign(open(), { id: 'cs_test_Other', url: redirect.replace(session, 'cs_test_Other') });
        exchange.mockClear();
        await noLink();
        expect(exchange.mock.calls.some(([url]) => url.pathname.includes('cs_test_Other'))).toBe(false);
        Object.assign(open(), original);
        const second = redirect.replace('/g/', '/c/');
        open().url = second;
        expect(await recover()).toEqual({ status: 200, data: { redirect: second } });
        expect((await overview()).data.plan.status).toBe('trial');
        await one();
        const payload = bytes(pay());
        expect(await post(payload)).toBe(200);
        await noLink();
        expect(await checkView()).toMatchObject({ key: standard.key, status: 'active', monthlyPence: 2900 });
        const cancelled = bytes(cancel(), { id: 'evt_AfterRecovery', type: 'customer.subscription.deleted' });
        expect(await post(cancelled, true)).toBe(400);
        expect((await checkView()).status).toBe('active');
        expect(await post(cancelled)).toBe(200);
        expect((await checkView()).status).toBe('ended');
        await one();
        expect(await db.oursOwnerReceipt.count()).toBe(1);
      });
      return;
    }
    if (scenario === 'revoked' || scenario === 'stale') return run(async () => {
      let release: () => void, started: () => void;
      const waiting = new Promise<void>(resolve => { started = resolve; });
      control.pauseRead = () => new Promise<void>(resolve => { release = resolve; started(); });
      if (scenario === 'stale') expire();
      const pending = recover();
      await waiting;
      control.pauseRead = undefined;
      try {
        if (scenario === 'revoked') {
          await db.oursFacebookGrant.updateMany({ where, data: { active: null, revokedAt: new Date() } });
        } else {
          const payload = bytes(pay());
          expect(await post(payload)).toBe(400); // no local session binding yet
          expect(await recover()).toEqual({ status: 200, data: { checkout: 'pending' } });
          expect((await checkView({ state: 'pending' })).status).toBe('trial');
          expect(await plan()).toMatchObject({ plan: 'trial', billingRevision: 0 });
          await blocked('pending');
          const observed = { ...open() };
          Object.assign(open(), { invoice: null, subscription: null, payment_status: 'unpaid' });
          expire();
          expect(await post(expiry())).toBe(400);
          Object.assign(open(), observed);
          expect(await post(payload)).toBe(200);
        }
      } finally { release(); }
      await noLink(pending);
      await noLink();
      await one();
      if (scenario === 'revoked') {
        await checkView({ state: 'unavailable' });
        expect(await currentReservation()).toMatchObject({ sessionDigest: hash(session), outcome: null });
        expect(await post(bytes(pay()))).toBe(400);
        expect(await currentReservation()).toMatchObject({ externalId: subscription, settledAt: null });
        Object.assign(open(), { invoice: null, subscription: null, payment_status: 'unpaid' });
        expire();
        expect(await post(expiry())).toBe(400);
        await blocked('pending');
      } else {
        expect(await currentReservation()).toMatchObject({ outcome: 'completed', externalId: subscription });
        expect(await plan()).toMatchObject({ plan: standard.key, billingRevision: 1 });
        expect(await post(expiry())).toBe(400);
      }
    });
    if (scenario === 'lostrefund') return run(async () => {
      control.refunded = true;
      expect(await post(refund())).toBe(400);
      expect(await db.oursOwnerReversal.count()).toBe(1);
      await noLink();
      expire();
      expect(await post(expiry())).toBe(400);
      expect(await currentReservation()).toMatchObject({ sessionDigest: null, outcome: null, settledAt: null });
      await blocked('pending');
      await one();
    });
    await run(async () => {
      if (scenario === 'late') expect((await recover()).data).toEqual({ redirect });
      const before = await currentReservation();
      const event = expiry();
      expect(await post(event)).toBe(400); // provider still open
      expire();
      expect(await post(event, true)).toBe(400);
      Object.assign(open(), { payment_intent: payment });
      await noLink();
      Object.assign(open(), { payment_intent: null });
      control.wrongInvoice = true;
      expect(await post(event)).toBe(400);
      await noLink();
      control.wrongInvoice = false;
      open().payment_status = 'paid';
      await noLink();
      expect(await post(event)).toBe(400);
      open().payment_status = 'unpaid';
      expect(await currentReservation()).toEqual(before);
      await blocked('pending');
      if (scenario === 'expire') {
        expect(await recover()).toEqual({ status: 200, data: { checkout: 'expired' } });
      } else {
        expect(await Promise.all([post(event), post(event)])).toEqual([200, 200]);
      }
      await checkView({ state: 'expired' });
      expect(await currentReservation()).toMatchObject({ sessionDigest: hash(session), outcome: 'expired',
        settledAt: expect.any(Date), externalId: null });
    });
    return run(async () => {
      const before = await currentReservation();
      expect(await post(expiry())).toBe(200);
      await noLink();
      await one();
      if (scenario === 'late') {
        const payload = bytes(pay());
        expect(await post(payload)).toBe(400);
        expect(await post(payload)).toBe(400);
        expect(await db.oursOwnerPayment.findMany()).toMatchObject([{ paymentId: payment, review: 'unallocated' }]);
        await checkView({ state: 'unavailable' });
        await blocked('pending');
      } else {
        expect(await close()).toEqual([{ id: organizationId }]);
      }
      expect(await currentReservation()).toEqual(before);
      expect(await plan()).toMatchObject({ plan: 'trial', billingRevision: 0 });
      expect(await db.oursOwnerReceipt.count()).toBe(0);
      expect(await db.oursBillingSubscription.count()).toBe(0);
    });
  }
  if (scenario === 'early') return run(async () => {
    control.refunded = true;
    const early = refund();
    expect(await post(early)).toBe(400);
    control.refunded = false; // delayed completion sees an apparently payable charge
    expect(await post()).toBe(400);
    expect(await plan()).toMatchObject({ plan: 'trial', billingRevision: 0 });
    expect(await db.oursOwnerReceipt.count()).toBe(0);
    expect(await db.oursOwnerReversal.findMany()).toMatchObject([{ eventDigest: hash(early), appliedAt: null }]);
    await blocked('pending');
  });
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
    if (scenario !== 'purchase') return;
    await db.oursOwnerPayment.update({ where: { paymentId: payment }, data: { review: 'refund-pending' } });
    await expect(repo.schedulerAccess(organizationId)).rejects.toMatchObject({ status: 403 });
    expect(await post()).toBe(400);
    expect((await db.oursOwnerPayment.findUniqueOrThrow({ where: { paymentId: payment } })).review).toBe('refund-pending');
  }));
  if (scenario === 'purchase') return;

  const ledger = () => db.oursOwnerPayment.findFirstOrThrow({ where });
  const billing = () => db.oursBillingSubscription.findFirstOrThrow({ where });
  const receipt = await db.oursOwnerReceipt.findUniqueOrThrow({ where });
  const reservation = await db.oursCheckoutReservation.findFirstOrThrow({ where });
  const published = await db.oursFacebookPublish.findMany({ where });
  const denied = async () => {
    expect((await overview()).data.plan.status).toBe('ended');
    await expect(plans.assertActive(organizationId)).rejects.toMatchObject({ status: 403 });
    await expect(plans.claim(organizationId, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    await expect(repo.schedulerAccess(organizationId)).rejects.toMatchObject({ status: 403 });
    expect(await plan()).toMatchObject({ billingRevision: 2, plan: 'trial', externalId: subscription,
      standardPaidFrom: receipt.paidFrom, standardPaidThrough: receipt.paidThrough });
    expect((await buy()).status).toBe(409);
  };
  let deleted: string, returned: string;
  const deletion = () => bytes(cancel(), { id: 'evt_Deleted', type: 'customer.subscription.deleted' });
  const twice = async (body: string) => expect(await Promise.all([post(body), post(body)])).toEqual([200, 200]);
  await run(async () => {
    await blocked('subscription');
    control.refunded = true;
    returned = refund();
    vi.stubEnv('NODE_ENV', 'production');
    expect(await post(returned)).toBe(400);
    vi.stubEnv('NODE_ENV', 'test');
    expect(await post(returned, true)).toBe(400);
    for (const patch of [{ account }, { context: 'ctx_Test' }, { livemode: true }, { api_version: '2026-02-25.clover' }])
      expect(await post(bytes(debit(), { id: 'evt_Bad', type: 'charge.refunded', ...patch }))).toBe(400);
    for (const patch of [{ id: 'ch_Other' }, { payment_intent: 'pi_Other' }, { customer: 'cus_Other' },
      { livemode: true }, { currency: 'gbp' }]) {
      expect(await post(bytes({ ...debit(), ...patch }, { id: 'evt_Bad', type: 'charge.refunded' }))).toBe(400);
    }
    expect(await post(refund('evt_Owner01'))).toBe(400);
    control.account = 'acct_Other';
    expect(await post(returned)).toBe(400);
    control.account = account;
    control.wrongAllocation = true;
    expect(await post(returned)).toBe(400);
    control.wrongAllocation = false;
    expect(await db.oursOwnerReversal.count()).toBe(0);
    expect(await plan()).toMatchObject({ billingRevision: 1, plan: standard.key });

    if (scenario === 'deletion') {
      control.refunded = false;
      deleted = deletion();
      const bad = JSON.parse(deleted);
      bad.data.object.metadata.ownerId = randomUUID();
      expect(await post(JSON.stringify(bad))).toBe(400);
      const wrong = JSON.parse(deleted);
      wrong.data.object.latest_invoice = 'in_Other';
      expect(await post(JSON.stringify(wrong))).toBe(400);
      expect(await plan()).toMatchObject({ billingRevision: 1, plan: standard.key });
      await twice(deleted);
      expect(await ledger()).toMatchObject({ review: 'cancel-refund-review', refundId: null });
      expect(await billing()).toMatchObject({ terminal: true, state: 'ended' });
      await blocked('pending');
    } else if (scenario === 'refund') {
      await twice(returned);
      expect(await ledger()).toMatchObject({ review: null, refundId: 're_Direct01' });
      expect(await billing()).toMatchObject({ terminal: false, state: 'live' });
      await blocked('subscription');
    } else if (scenario === 'partial') {
      control.refunded = false;
      control.partial = true;
      const part = refund('evt_Partial');
      expect(await post(part)).toBe(400);
      await denied();
      expect(await ledger()).toMatchObject({ review: 'refund-unconfirmed', refundUnconfirmed: true, refundId: null });
      await blocked('subscription');
      deleted = deletion();
      expect(await post(deleted)).toBe(200);
      await blocked('pending');
      control.partial = false;
      control.refunded = true;
      const incomplete = bytes({ ...debit(), refunds: { object: 'list', data: [], has_more: true } },
        { type: 'charge.refunded', id: 'evt_Incomplete' });
      expect(await post(incomplete)).toBe(400);
      await blocked('pending');
    } else {
      let release: () => void, started: () => void;
      const waiting = new Promise<void>(resolve => { started = resolve; });
      control.wait = () => new Promise<void>(resolve => { release = resolve; started(); });
      const pending = post(returned);
      await waiting;
      try {
        await denied();
        expect(await ledger()).toMatchObject({ refundUnconfirmed: true, review: 'refund-unconfirmed' });
        control.refunded = false;
        control.partial = true;
        expect(await post(refund('evt_Partial'))).toBe(400);
        deleted = deletion();
        expect(await post(deleted)).toBe(200);
        await blocked('pending');
      } finally {
        control.wait = undefined;
        release();
      }
      expect(await pending).toBe(400);
      control.partial = false;
      control.refunded = true;
      expect(await post(refund('evt_Partial'))).toBe(400);
      control.ambiguous = true;
      expect(await post(returned)).toBe(400);
      control.ambiguous = false;
      control.missingRefund = true;
      expect(await post(returned)).toBe(400);
      control.missingRefund = false;
      expect(await ledger()).toMatchObject({ refundUnconfirmed: true, review: 'refund-unconfirmed', refundId: null });
      await blocked('pending');
    }
    await denied();
    control.stale = true;
    control.refunded = false;
    expect(await post()).toBe(400); // stale, fully active provider reads cannot restore a grant
    await denied();
  });
  await run(async () => {
    control.refunded = true;
    control.stale = false;
    if (scenario === 'refund') deleted = deletion();
    if (scenario === 'partial' || scenario === 'uncertain') {
      expect(await post(refund('evt_Partial'))).toBe(400);
      await blocked('pending');
    }
    await twice(scenario === 'refund' ? deleted : returned);
    await denied();
    expect(await ledger()).toMatchObject({ revision: 1, allocationEventId: 'evt_Owner01',
      refundId: 're_Direct01', review: null, refundUnconfirmed: false });
    expect(await billing()).toMatchObject({ terminal: true, state: 'ended', endedRevision: 1 });
  });
  await run(async () => {
    const before = await Promise.all([plan(), ledger(), billing()]);
    for (const body of [deleted, returned]) {
      expect(await post(body)).toBe(200);
      expect(await post(body + ' ')).toBe(400);
    }
    expect(await post(refund('evt_Deleted'))).toBe(400);
    control.wait = async () => { throw Error('Provider unavailable'); };
    expect(await post(refund('evt_Second'))).toBe(500);
    control.wait = undefined;
    control.stale = true;
    control.refunded = false;
    expect(await post()).toBe(400);
    expect(await post(bytes(signed, { id: 'evt_Late' }))).toBe(400);
    expect(await Promise.all([plan(), ledger(), billing()])).toEqual(before);
    const events = await db.oursOwnerReversal.findMany({ where: { appliedAt: { not: null } } });
    expect(events.map(e => e.eventDigest).sort()).toEqual([hash(deleted), hash(returned)].sort());
    await denied();
    expect(await close()).toEqual([{ id: organizationId }]);
    expect(await plan()).toMatchObject({ closedAt: expect.any(Date), billingRevision: 2 });
    expect(await Promise.all([ledger(), billing()])).toEqual(before.slice(1));
    expect(await db.oursOwnerReceipt.findMany()).toEqual([receipt]);
    expect(await db.oursCheckoutReservation.findMany()).toEqual([reservation]);
    expect(await db.oursFacebookPublish.findMany({ where })).toEqual(published);
    expect(control).toMatchObject({ customers: 1, pages: 1 });
  });
}, 30000);
