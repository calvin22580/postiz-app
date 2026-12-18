// Local first purchase only. Never look up a provider from the environment.
// Every SDK call requires the same explicitly installed offline transport.
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import Stripe from 'stripe';
import { lock } from './owner.lock';
import { HostedPilot } from './hosted.pilot';
import { ownerAccess, ownerSession, planOrigin, readyForSale, OWNER_ACCOUNT, OWNER_SCOPE, type LocalStripe, type OwnerAccess } from './owner.access';
import { single } from './owner.evidence';
import { reverse } from './owner.reversals';
import { trackPayment } from './owner.ledger';
import { invoiceSubscriptionId, standardInvoice, standardPrice } from './plan.stripe';
import { stripeLookupKey } from './plans.config';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const sdkVersion = '2026-02-25.clover';
const snapshotVersion = '2026-11-18.endive';
const plan = SCHEDULER_STANDARD.key, amount = SCHEDULER_STANDARD.monthlyPence;
function returns(config: LocalStripe) {
  const base = planOrigin(config) + '/plan?checkout=';
  return { success_url: base + 'success', cancel_url: base + 'cancelled' };
}
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
type Target = { organizationId: string; ownerId: string; reservationId: string };
type Page = Stripe.Checkout.Session;

function customerMatches(c: Stripe.Customer | Stripe.DeletedCustomer, target: Target) {
  return c.object === 'customer' && c.deleted !== true && 'livemode' in c && c.livemode === false && /^cus_[a-zA-Z0-9]+$/.test(c.id) &&
    c.metadata?.organizationId === target.organizationId && c.metadata.ownerId === target.ownerId &&
    c.metadata.reservationId === target.reservationId;
}

function matches(page: Page, t: Target, customer: string) {
  return page.object === 'checkout.session' && page.mode === 'subscription' && page.livemode === false &&
    typeof page.id === 'string' && /^cs_test_[a-zA-Z0-9]+$/.test(page.id) && page.customer === customer && page.currency === 'usd' &&
    page.amount_total === amount && page.client_reference_id === t.organizationId &&
    page.metadata?.organizationId === t.organizationId && page.metadata.ownerId === t.ownerId &&
    page.metadata.reservationId === t.reservationId && page.metadata.plan === plan &&
    page.metadata.standardCustomer === customer;
}

export function hostedLink(page: Page) {
  const config = ownerAccess()?.stripe;
  if (!config) return null;
  const { success_url, cancel_url } = returns(config);
  const url = page.url;
  if (typeof url !== 'string' || url.length > 8190 || page.status !== 'open' || page.payment_status !== 'unpaid' ||
      page.subscription !== null || page.invoice !== null || page.success_url !== success_url || page.cancel_url !== cancel_url ||
      page.payment_method_types?.length !== 1 || page.payment_method_types[0] !== 'card' ||
      page.adaptive_pricing?.enabled !== false || !Number.isSafeInteger(page.expires_at) ||
      page.expires_at <= Date.now() / 1000) return null;
  const exact = /^https:\/\/checkout\.stripe\.com\/[cg]\/pay\/(cs_test_[A-Za-z0-9]+)(?:#[!-~]+)?(?![\s\S])/.exec(url);
  return exact && exact[1] === page.id ? url : null;
}

function client(config: LocalStripe) {
  return new Stripe('offline-placeholder', {
    host: 'no-network.invalid', telemetry: false, maxNetworkRetries: 0, apiVersion: sdkVersion,
    httpClient: Stripe.createFetchHttpClient(async (url: string, init: RequestInit) => {
      const u = new URL(url), headers = new Headers(init.headers);
      if (ownerAccess()?.stripe !== config || u.origin !== 'https://no-network.invalid' ||
          headers.has('stripe-account') || headers.has('stripe-context') ||
          headers.get('stripe-version') !== sdkVersion) throw Error('Invalid local Stripe request');
      return Response.json(await config.exchange(u, init));
    }),
  });
}

async function pinned(sdk: Stripe, config: LocalStripe) {
  const account = await sdk.accounts.retrieve();
  return account.object === 'account' && account.id === config.account;
}

export type PurchaseSession = { ownerId: string; auth: string; revision: number };

export async function startCheckout(db: OwnerAccess['db'], pilot: HostedPilot, organizationId: string,
  key: string, session: PurchaseSession) {
  const access = ownerAccess(), config = access?.stripe;
  if (!config || access.db !== db || organizationId !== config.organizationId || session.ownerId !== config.ownerId ||
      !Number.isSafeInteger(session.revision) || key !== plan || !session.auth) return null;
  const { ownerId, auth, revision } = session;
  const request = { organizationId, ownerId, auth, revision, planKey: key,
    environment: 'owner-fixture' as const, account: OWNER_ACCOUNT };
  if (!await pilot.canPurchase(request)) return null;
  const sdk = client(config), { priceId } = config;
  if (!await pinned(sdk, config) || !standardPrice(await sdk.prices.retrieve(priceId), priceId) ||
      !standardPrice(single(await sdk.prices.list({ lookup_keys: [stripeLookupKey(plan)], active: true, limit: 2 })), priceId)) return null;

  // Spend once, before the first write. An ambiguous result requires review.
  const reservationId = await pilot.reserve(request);
  if (!reservationId) return null;
  const target = { organizationId, ownerId, reservationId };
  const customer = await sdk.customers.create({ metadata: target }, { idempotencyKey: 'customer/' + reservationId });
  if (!customerMatches(customer, target)) return null;
  // A lost Checkout response leaves the account, price and exact customer
  // available for reconciliation. Never issue another create to recover it.
  const binding: Prisma.OursCheckoutReservationWhereUniqueInput = {
    id: reservationId, organizationId, hostedScope: OWNER_SCOPE, paymentProvider: 'stripe',
    sandboxAccount: config.account, sandboxPrice: priceId, sessionDigest: null, settledAt: null, outcome: null };
  await db.$transaction(tx => tx.oursCheckoutReservation.update({
    where: { ...binding, sandboxCustomer: null }, data: { sandboxCustomer: customer.id },
  }));
  const metadata = { ...target, plan, standardCustomer: customer.id };
  const page = await sdk.checkout.sessions.create({
    mode: 'subscription', currency: 'usd', customer: customer.id, client_reference_id: organizationId,
    payment_method_types: ['card'], adaptive_pricing: { enabled: false },
    metadata, subscription_data: { metadata }, line_items: [{ price: priceId, quantity: 1 }],
    ...returns(config),
  }, { idempotencyKey: reservationId });
  if (!matches(page, target, customer.id) || !hostedLink(page)) return null;
  if (!await standardLine(sdk, page, priceId)) return null;
  return db.$transaction(async tx => {
    const { fresh, bound } = await lock(tx, target);
    if (!fresh || bound.sessionDigest || ownerAccess() !== access || !await ownerSession(tx, target, auth) ||
        await tx.oursOwnerReversal.count({ where: { reservationId } })) return null;
    await tx.oursCheckoutReservation.update({
      where: { ...binding, sandboxCustomer: customer.id }, data: { sessionDigest: digest(page.id) },
    });
    const grant = await readyForSale(tx, target);
    return grant && grant.ownerGrantId === bound.ownerGrantId ? hostedLink(page) : null;
  });
}

async function standardLine(sdk: Stripe, page: Page, priceId: string) {
  const line = single(await sdk.checkout.sessions.listLineItems(page.id, { limit: 2 }));
  return line?.quantity === 1 && line.amount_total === amount && line.currency === 'usd' &&
    standardPrice(line.price, priceId);
}

function expired(page: Page) {
  return page.status === 'expired' && page.payment_status === 'unpaid' && page.subscription === null &&
    page.invoice === null && page.payment_intent === null && page.url === null &&
    !page.after_expiration?.recovery?.enabled && Number.isSafeInteger(page.expires_at) &&
    page.expires_at > 0 && page.expires_at <= Date.now() / 1000;
}

function completed(page: Page): page is Page & { subscription: string; invoice: string } {
  return page.status === 'complete' && page.payment_status === 'paid' &&
    typeof page.subscription === 'string' && /^sub_[a-zA-Z0-9]+$/.test(page.subscription) &&
    typeof page.invoice === 'string' && /^in_[a-zA-Z0-9]+$/.test(page.invoice);
}

export async function recoverCheckout(db: OwnerAccess['db'], organizationId: string, key: string, session: PurchaseSession) {
  const access = ownerAccess(), config = access?.stripe;
  if (!config || access.db !== db || organizationId !== config.organizationId || session.ownerId !== config.ownerId ||
      !Number.isSafeInteger(session.revision) || session.revision < 1 || key !== plan || !session.auth) return null;
  return reconcileCheckout(access, config, { session });
}

// The customer was dedicated to this reservation and persisted before the
// Checkout POST. Never repeat either POST, even for zero or truncated results.
async function reconcileCheckout(access: OwnerAccess, config: LocalStripe,
  source: { session: PurchaseSession } | { expiry: Page }) {
  const { organizationId, ownerId, account, priceId } = config;
  const owner = { organizationId, ownerId };
  const session = 'session' in source ? source.session : null;
  const signed = 'expiry' in source ? source.expiry : null;
  const bound = await access.db.$transaction(async tx => {
    if (session && !await ownerSession(tx, owner, session.auth)) return null;
    const pilot = await tx.oursHostedPilot.findUnique({ where: {
      ...owner, slot: 'STANDARD', hostedScope: OWNER_SCOPE, approvedUntil: null,
      ...(session && { revision: session.revision + 1 }),
    } });
    if (!pilot?.reservationId) return null;
    return tx.oursCheckoutReservation.findUnique({ where: {
      id: pilot.reservationId, organizationId, hostedScope: OWNER_SCOPE, paymentProvider: 'stripe',
      sandboxAccount: account, sandboxPrice: priceId, externalId: null, reversals: { none: {} },
      ...(session && { settledAt: null, outcome: null }),
    } });
  });
  const customerId = bound?.sandboxCustomer;
  if (!customerId || !/^cus_[a-zA-Z0-9]+$/.test(customerId)) return null;
  const target = { ...owner, reservationId: bound.id };
  const valid = (page: Page) => matches(page, target, customerId) &&
    (bound.sessionDigest === null || bound.sessionDigest === digest(page.id));
  if (signed && (!valid(signed) || !expired(signed))) return null;
  const sdk = client(config);
  if (!await pinned(sdk, config)) return null;
  const customer = await sdk.customers.retrieve(customerId);
  if (customer.id !== customerId || !customerMatches(customer, target)) return null;
  const listed = single(await sdk.checkout.sessions.list({ customer: customerId, limit: 2 }));
  if (!listed || !valid(listed) || (signed && listed.id !== signed.id) ||
      !await standardLine(sdk, listed, priceId)) return null;
  const page = await sdk.checkout.sessions.retrieve(listed.id);
  if (!valid(page) || page.id !== listed.id || page.expires_at !== listed.expires_at ||
      page.expires_at < Math.floor(+bound.createdAt / 1000)) return null;
  const ended = expired(page) && expired(listed);
  const paidSubscription = completed(page) && completed(listed) && page.subscription === listed.subscription &&
    page.invoice === listed.invoice ? page.subscription : null;
  if (signed && (!ended || signed.expires_at !== page.expires_at)) return null;
  if (!ended && !paidSubscription) {
    const link = hostedLink(listed);
    if (!link || link !== hostedLink(page)) return null;
  }

  const sessionDigest = digest(page.id);
  return access.db.$transaction(async tx => {
    const { fresh, bound: current, pilot } = await lock(tx, target);
    if (ownerAccess() !== access || current.sandboxCustomer !== customerId || current.sandboxAccount !== account ||
        current.sandboxPrice !== priceId || (current.sessionDigest !== null && current.sessionDigest !== sessionDigest) ||
        (session && (pilot.revision !== session.revision + 1 || !await ownerSession(tx, owner, session.auth))) ||
        await tx.oursOwnerReversal.count({ where: { reservationId: bound.id } })) return null;
    if (!fresh) return signed && current.outcome === 'expired' && current.settledAt &&
      current.sessionDigest === sessionDigest && !current.externalId ? { checkout: 'expired' } : null;

    // A completed lookup fences stale unpaid reads. Only signed payment
    // evidence can settle the reservation and start an interval.
    if (!current.sessionDigest || ended || paidSubscription) {
      await tx.oursCheckoutReservation.update({
        where: { id: current.id, sessionDigest: current.sessionDigest, externalId: null, outcome: null, settledAt: null },
        data: { sessionDigest, ...(ended && { outcome: 'expired', settledAt: new Date() }),
          ...(paidSubscription && { externalId: paidSubscription }) },
      });
    }
    if (ended || paidSubscription) return { checkout: ended ? 'expired' : 'pending' };
    const grant = await readyForSale(tx, target);
    const redirect = hostedLink(page);
    return grant && grant.ownerGrantId === current.ownerGrantId && redirect ? { redirect } : null;
  });
}

function verify(raw: Buffer, signature: string, secret: string) {
  try {
    const times = signature.split(',').filter(s => s.startsWith('t='));
    if (times.length !== 1 || !/^t=\d+$/.test(times[0]) ||
        Math.abs(Date.now() / 1000 - Number(times[0].slice(2))) > 300) return null;
    const event = Stripe.webhooks.constructEvent(raw, signature, secret, 300);
    if (event.object !== 'event' || event.api_version !== snapshotVersion || event.livemode !== false ||
        event.account !== undefined || event.context !== undefined || !/^evt_[a-zA-Z0-9]+$/.test(event.id) ||
        (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.expired' &&
          event.type !== 'customer.subscription.deleted' &&
          event.type !== 'charge.refunded')) return null;
    return event;
  } catch {
    return null;
  }
}

async function paid(sdk: Stripe, config: LocalStripe, t: Target, signed: Page,
  customerId: string, externalId: string, invoiceId: string) {
  if (!await pinned(sdk, config)) return null;
  const page = await sdk.checkout.sessions.retrieve(signed.id);
  if (page.id !== signed.id || !matches(page, t, customerId) || page.status !== 'complete' ||
      page.payment_status !== 'paid' || page.subscription !== externalId || page.invoice !== invoiceId) return null;
  const customer = await sdk.customers.retrieve(customerId);
  if (customer.id !== customerId || !customerMatches(customer, t)) return null;
  const sub = await sdk.subscriptions.retrieve(externalId, { expand: ['latest_invoice.payments'] });
  const invoice = sub.latest_invoice;
  if (sub.id !== externalId || sub.customer !== customerId || sub.currency !== 'usd' || sub.cancel_at != null ||
      sub.cancel_at_period_end !== false || sub.ended_at != null || sub.metadata?.organizationId !== t.organizationId ||
      sub.metadata.ownerId !== t.ownerId || sub.metadata.reservationId !== t.reservationId ||
      sub.metadata.standardCustomer !== customerId || !invoice || typeof invoice === 'string' ||
      invoice.object !== 'invoice' || invoice.id !== invoiceId || invoice.customer !== customerId ||
      invoiceSubscriptionId(invoice, false) !== externalId) return null;
  const item = single(sub.items);
  const line = single(invoice.lines);
  if (!item?.id || line?.object !== 'line_item' || line.pricing?.type !== 'price_details' || line.pricing.price_details?.price !== config.priceId ||
      item.price.recurring?.trial_period_days != null) return null;
  const proof = standardInvoice(sub, config.priceId);
  const allocation = single(invoice.payments);
  if (!proof || !/^pi_[a-zA-Z0-9]+$/.test(proof.paymentId) || allocation?.object !== 'invoice_payment' ||
      !/^inpay_[a-zA-Z0-9]+$/.test(allocation.id) || allocation.invoice !== invoiceId ||
      allocation.payment.payment_intent !== proof.paymentId) return null;
  const intent = await sdk.paymentIntents.retrieve(proof.paymentId);
  if (intent.object !== 'payment_intent' || intent.id !== proof.paymentId || intent.livemode !== false ||
      intent.customer !== customerId || intent.currency !== 'usd' || intent.status !== 'succeeded' ||
      intent.amount !== amount || intent.amount_received !== amount ||
      typeof intent.latest_charge !== 'string' || !/^ch_[a-zA-Z0-9]+$/.test(intent.latest_charge)) return null;
  const charge = await sdk.charges.retrieve(intent.latest_charge);
  if (charge.object !== 'charge' || charge.id !== intent.latest_charge || charge.livemode !== false ||
      charge.customer !== customerId || charge.payment_intent !== proof.paymentId || charge.currency !== 'usd' ||
      charge.amount !== amount || charge.paid !== true || charge.status !== 'succeeded' ||
      charge.disputed !== false || charge.refunded !== false || charge.amount_refunded !== 0) return null;
  return { ...proof, chargeId: charge.id };
}

export async function ownerWebhook(db: OwnerAccess['db'], raw: Buffer, signature: string) {
  const access = ownerAccess(), config = access?.stripe;
  if (!config || access.db !== db || !Buffer.isBuffer(raw)) return false;
  const event = verify(raw, signature, config.signingSecret);
  if (!event) return false;
  if (event.type === 'checkout.session.expired') {
    const expiry = event.data?.object;
    return expiry?.object === 'checkout.session' &&
      (await reconcileCheckout(access, config, { expiry }))?.checkout === 'expired';
  }
  if (event.type !== 'checkout.session.completed') {
    const sdk = client(config);
    if (!await pinned(sdk, config)) return false;
    return reverse(access, config, sdk, event, digest(raw));
  }
  const page = event.data?.object;
  if (page?.object !== 'checkout.session') return false;
  const { organizationId, ownerId, account, priceId } = config;
  if (!completed(page)) return false;
  const { customer: customerId, subscription: externalId, invoice: invoiceId } = page;
  const reservationId = page.metadata?.reservationId;
  if (!reservationId || typeof reservationId !== 'string' ||
      typeof customerId !== 'string' || !/^cus_[a-zA-Z0-9]+$/.test(customerId)) return false;
  const target = { organizationId, ownerId, reservationId };
  if (!matches(page, target, customerId)) return false;
  const sessionDigest = digest(page.id);
  const binding = { id: reservationId, organizationId, hostedScope: OWNER_SCOPE, paymentProvider: 'stripe',
    sessionDigest, sandboxAccount: account, sandboxCustomer: customerId, sandboxPrice: priceId };
  if (!await db.$transaction(tx => tx.oursCheckoutReservation.count({ where: binding }))) return false;
  const proof = await paid(client(config), config, target, page, customerId, externalId, invoiceId);
  if (!proof) return false;
  const key = { ...target, hostedScope: OWNER_SCOPE, customerId, externalId, invoiceId, paymentId: proof.paymentId };
  const { paidFrom, paidThrough } = proof;
  const purchase = { ...key, chargeId: proof.chargeId, paidFrom, paidThrough, sessionDigest, priceId, eventId: event.id, eventDigest: digest(raw) };

  return db.$transaction(async tx => {
    const { row, where, link, unsettled, bound } = await lock(tx, target);
    if (ownerAccess() !== access || !await tx.oursCheckoutReservation.count({ where: binding })) return false;
    if (await tx.oursOwnerReversal.count({ where: { reservationId } })) return false;
    if (bound.outcome === 'expired' && bound.settledAt) {
      // Contradictory verified debit. Preserve expiry, require review before
      // closure, and never grant from a late event.
      await trackPayment(tx, key, event.id);
      return false;
    }
    if (bound.externalId !== null && bound.externalId !== externalId) return false;
    if (!unsettled) return row.plan === plan && row.billingRevision === 1 && row.externalId === externalId &&
      bound.outcome === 'completed' && bound.externalId === externalId && !!bound.settledAt &&
      !!await tx.oursOwnerReceipt.count({ where: purchase }) &&
      !!await tx.oursOwnerPayment.count({ where: { ...key, revision: 1, review: null, refundId: null } });
    // A verified debit must also fence expiry when access cannot be
    // granted (for example, the Page was revoked during payment).
    if (bound.externalId === null) {
      await tx.oursCheckoutReservation.update({ where: binding, data: { externalId } });
    }
    const now = new Date();
    if (+paidFrom < Math.floor(+bound.createdAt / 1000) * 1000 || paidFrom > now || paidThrough <= now) return false;
    const grant = await readyForSale(tx, target);
    if (!grant || grant.ownerGrantId !== bound.ownerGrantId) return false;
    const payment = await trackPayment(tx, key, event.id);
    if (!payment || payment.review !== 'unallocated' || payment.revision || payment.disputeId ||
        payment.refundRequestedAt || payment.refundUnconfirmed || payment.refundId) return false;
    await tx.oursOwnerReceipt.create({ data: purchase });
    await tx.oursOwnerPayment.update({ where: key, data: {
      paidFrom, paidThrough, revision: 1, review: null, allocationEventId: event.id,
    } });
    await tx.oursCheckoutReservation.update({ where: binding, data: { settledAt: now, outcome: 'completed' } });
    await tx.oursBillingSubscription.create({ data: {
      ...link, externalId, state: 'live', decided: true, observedAt: now, liveRevision: 1,
    } });
    await tx.oursPlanSubscription.update({ where, data: {
      plan, paymentProvider: 'stripe', externalId, billingRevision: 1, trialEndsAt: null,
      standardPeriodRequired: true, standardPaidFrom: paidFrom, standardPaidThrough: paidThrough,
    } });
    return true;
  });
}
