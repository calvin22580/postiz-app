// OURS (2026-12-16): scheduler test checkout accepts monthly USD only.
// OURS: paying for a plan with Stripe (payments milestone). Only used when
// OURS_BILLING_MODE=stripe and a usable key is set (see billingMode in
// plans.config.ts: a live key also needs OURS_STRIPE_ALLOW_LIVE=true).
//
// - Each organisation has one Stripe customer, tagged with its id, so a
//   second checkout finds the first one's subscription instead of paying
//   twice.
// - A first plan goes through Stripe Checkout. The plan changes when Stripe's
//   webhook confirms payment for the active plan, never on the redirect back.
// - Moving between plans, card details, invoices and cancelling go through
//   Stripe's customer portal.
// - Prices are found by lookup key (stripeLookupKey) and must match the
//   amount and currency on our plan cards, so the owner is never charged a
//   different price from the one we show.
import { SCHEDULER_CURRENCY, schedulerPlan, SCHEDULER_STANDARD } from './scheduler.plans';
import { HttpException, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import Stripe from 'stripe';
import {
  PAID_PLANS,
  billingCurrencies,
  BillingChoice,
  billingMode,
  checkoutPlans,
  hostedDeployment,
  localStandardMode,
  schedulerMode,
  standardMode,
  trialOnlyMode,
  PlanDefinition,
  PlanPrices,
  planForStripeLookupKey,
  PRICE_CHANGED,
  pricingDisplay,
  stripeLookupKey,
  stripeTestKey,
} from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import type {
  BillingReversal,
  BillingUpdate,
  BillingWebhook,
  BindCheckout,
  CheckoutOutcome,
  CurrentBilling,
  OpenCheckouts,
  PlanChangeResult,
  PlanPaymentProvider,
  StopRenewal,
} from '@gitroom/nestjs-libraries/ours/plans/plan.payment';

// OURS (2026-12-17): allow one day for a purchase or renewal to converge.
const STANDARD_RETRY_SECONDS = 24 * 60 * 60;

const CHECKOUT_FAILED = 'We couldn’t open the payment page. Please try again, or get in touch and we’ll sort it out.';

// subscriptions that are over (or paused): the plan ends. "incomplete" means
// the first payment hasn't gone through yet, so we wait.
export const ENDED_SUBSCRIPTION_STATUSES: Stripe.Subscription.Status[] = [
  'canceled',
  'unpaid',
  'incomplete_expired',
  'paused',
];
// ended subscriptions Stripe never makes live again. An unpaid one becomes
// active when its invoice is paid, and a paused one when it is resumed.
export const TERMINAL_SUBSCRIPTION_STATUSES: Stripe.Subscription.Status[] = ['canceled', 'incomplete_expired'];

// Stripe events that can change a subscription. Each one is handled by
// reading the subscription fresh, so the order they arrive in doesn't matter;
// the plan repository makes sure the order they finish in doesn't either.
// Checkout events also settle the record of their own payment
// page (checkoutOutcomeFor); expired has to be switched on for the webhook
// endpoint in Stripe (ours/README.md).
export const STRIPE_PLAN_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
  'invoice.paid',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
];

// OURS (2026-12-18): money going back. Only read while Standard is selected
// (plans.config.ts standardMode). Each one is read fresh as well, so a
// replay or a late delivery ends in the same place.
export const STRIPE_REVERSAL_EVENTS = [
  'charge.refunded',
  'charge.dispute.created',
  'charge.dispute.funds_withdrawn',
  'charge.dispute.closed',
];

const appUrl = (path: string) => `${(process.env.FRONTEND_URL || '').replace(/\/$/, '')}${path}`;

const isMissing = (e: unknown) => (e as { code?: string })?.code === 'resource_missing';

// a customer's email, or null for a deleted customer
const emailOf = (customer: Stripe.Customer | Stripe.DeletedCustomer | null) =>
  (customer && !customer.deleted && (customer as Stripe.Customer).email) || null;

// OURS (2026-12-19): the currency a customer is billed in, once it has one
const currencyOf = (customer: Stripe.Customer | Stripe.DeletedCustomer | null | undefined) =>
  (customer && !customer.deleted && (customer as Stripe.Customer).currency) || null;

// blank and whitespace-only emails count as no email
export const normalizeEmail = (email?: string | null): string | undefined => email?.trim() || undefined;

// One Stripe client per secret key, shared by every request (paymentProviderFor
// makes a new provider each time). A changed key gets a new client and the
// old one is dropped.
let sharedClient: { key: string; client: Stripe } | undefined;
export const stripeClient = () => {
  const key = (process.env.OURS_STRIPE_SECRET_KEY || '').trim();
  if (sharedClient?.key !== key) {
    sharedClient = { key, client: new Stripe(key) };
  }
  return sharedClient.client;
};

// Finding, filling in and creating an organisation's customer runs one at a
// time per organisation in this process, so two admins (or a double click)
// can't both create a customer or both write their email.
const orgLocks = new Map<string, Promise<unknown>>();
export const withOrgLock = async <T>(orgId: string, fn: () => Promise<T>): Promise<T> => {
  const run = (orgLocks.get(orgId) || Promise.resolve()).catch(() => undefined).then(fn);
  const tail = run.catch(() => undefined);
  orgLocks.set(orgId, tail);
  try {
    return await run;
  } finally {
    if (orgLocks.get(orgId) === tail) {
      orgLocks.delete(orgId);
    }
  }
};

// The customer each organisation was last given, per Stripe client, for a few
// minutes. Stripe's customer search lags behind new customers and new emails,
// so a second request soon after the first uses this instead of the search.
const CUSTOMER_MEMORY_MS = 5 * 60 * 1000;
type KnownCustomer = { id: string; hasEmail: boolean; at: number };
const knownCustomers = new WeakMap<Stripe, Map<string, KnownCustomer>>();

// OURS (2026-12-19): each plan's prices as last read, per Stripe client, for a
// few minutes, so showing /plan doesn't read Stripe every time. Opening a
// payment page always reads them fresh, and that read replaces these.
const PRICE_MEMORY_MS = 5 * 60 * 1000;
type KnownPrices = { prices: PlanPrices; at: number };
const knownPrices = new WeakMap<Stripe, Map<string, KnownPrices>>();

export class StripePaymentProvider implements PlanPaymentProvider {
  name = 'stripe';
  private _logger = new Logger(StripePaymentProvider.name);

  constructor(private _stripe: Stripe = stripeClient()) {}

  isTest() {
    return stripeTestKey();
  }

  async changePlan(
    orgId: string,
    plan: PlanDefinition,
    current: CurrentBilling | null,
    email?: string,
    openCheckout?: () => Promise<BindCheckout>,
    charge?: BillingChoice
  ): Promise<PlanChangeResult> {
    if (trialOnlyMode() || !checkoutPlans().some((p) => p.key === plan.key) ||
        (schedulerPlan(plan.key) && billingMode() !== 'stripe')) {
      throw new HttpException(CHECKOUT_FAILED, 403);
    }
    if (current?.externalId && current.paymentProvider !== this.name) {
      throw new HttpException(CHECKOUT_FAILED, 502);
    }
    const price = await this.priceFor(plan);
    // OURS (2026-12-19): the page charges exactly what the owner was shown.
    const currency = charge?.currency ?? price.currency;
    if (charge && priceAmount(price, currency) !== charge.monthlyPence) {
      this._logger.warn(`Stripe price for ${plan.key} in ${currency} isn’t the one shown. No payment page opened.`);
      throw new HttpException(PRICE_CHANGED, 409);
    }
    try {
      const { customer, linked, bound } = await this.customerFor(orgId, current, normalizeEmail(email));
      const { data, has_more } = await this._stripe.subscriptions.list({ customer, status: 'all', limit: 10 });
      const existing = data.filter(sub => !TERMINAL_SUBSCRIPTION_STATUSES.includes(sub.status));
      const source = linked && !TERMINAL_SUBSCRIPTION_STATUSES.includes(linked.status) ? linked : existing[0];
      if (source) {
        // OURS (2026-12-15): list results can lag. Verify the selected
        // subscription and its customer before any portal session.
        if (!source.id || existing.some(sub => !this.matchesOwner(sub, sub.id, orgId, customer)) ||
            (linked && linked.id !== source.id)) throw new HttpException(CHECKOUT_FAILED, 502);
        const subscription = await this.ownedSubscription(orgId, source.id, customer);
        if (!subscription || subscription.livemode !== price.livemode) {
          throw new HttpException(CHECKOUT_FAILED, 502);
        }
        const manage = async () => ({ status: 'redirect' as const, url: await this.managementPage(customer) });
        // Existing subscriptions use the checked cancellation-only portal.
        // Never send these tests through the legacy upgrade configuration.
        if (schedulerPlan(plan.key)) return await manage();
        if (has_more !== false || existing.length !== 1 || existing[0].id !== source.id ||
            subscription.status !== 'active' || subscription.pending_update || subscription.pause_collection) {
          return await manage();
        }
        const currentPlan = planForItem(subscription);
        const currentProduct = referenceId(subscription.items?.data?.[0]?.price?.product);
        const nextProduct = referenceId(price.product);
        if (!currentPlan || !currentProduct || !nextProduct ||
            (currentPlan.key !== plan.key && currentProduct === nextProduct)) {
          throw new HttpException(CHECKOUT_FAILED, 502);
        }
        const listed = existing[0];
        if (planForItem(listed)?.key !== currentPlan.key ||
            listed.items.data[0].id !== subscription.items.data[0].id ||
            listed.items.data[0].price.id !== subscription.items.data[0].price.id ||
            referenceId(listed.items.data[0].price.product) !== currentProduct) return await manage();
        // An upgrade can credit an unpaid bill. Require the very same
        // payment chain as a grant, including every previous credit.
        let decision: BillingUpdate;
        try {
          decision = billingUpdateFor(subscription, new Date(), await this.creditedInvoices(subscription));
        } catch {
          this._logger.warn('Could not verify the previous bill before a plan change');
          return await manage();
        }
        if (decision.state !== 'live') return await manage();
        // already paying: confirm the switch on Stripe's portal, which shows
        // the prorated amount before anything is charged
        const session = await this._stripe.billingPortal.sessions.create({
          customer,
          return_url: appUrl('/plan?billing=updated'),
          ...portalConfiguration(),
          flow_data: {
            type: 'subscription_update_confirm',
            subscription_update_confirm: {
              subscription: subscription.id,
              items: [{ id: subscription.items.data[0].id, price: price.id, quantity: 1 }],
            },
            after_completion: { type: 'redirect', redirect: { return_url: appUrl('/plan?billing=updated') } },
          },
        });
        return { status: 'redirect', url: session.url };
      }
      if (has_more || (schedulerPlan(plan.key) && has_more !== false)) {
        throw new HttpException(CHECKOUT_FAILED, 502);
      }
      // OURS (2026-12-19): all of a customer's subscriptions are in one
      // currency. One already billed in another says so instead of opening.
      if (charge && bound && bound !== currency) return { status: 'currency', currency: bound };
      // OURS (2026-12-17): carry the original customer through renewals.
      const metadata = { organizationId: orgId, plan: plan.key, ...(standardMode() && { standardCustomer: customer }) };
      const vat = pricingDisplay().vatRegistered;
      // recorded before the page exists, so a closure never misses it
      const bind = await openCheckout?.();
      const session = await this._stripe.checkout.sessions.create({
        mode: 'subscription',
        currency,
        customer,
        line_items: [{ price: price.id, quantity: 1 }],
        // OURS (2026-12-19): Checkout charges exactly the currency and amount
        // shown on /plan, never a converted one.
        adaptive_pricing: { enabled: false },
        client_reference_id: orgId,
        // OURS (2026-12-18): our record's id, so openCheckouts can find a
        // page that was made but never tied to its record.
        metadata: standardMode() && bind?.reference ? { ...metadata, reservation: bind.reference } : metadata,
        subscription_data: { metadata },
        // VAT on top of the price, as the plan cards say (needs Stripe Tax)
        ...(vat ? { automatic_tax: { enabled: true }, customer_update: { address: 'auto' as const } } : {}),
        billing_address_collection: 'required',
        locale: checkoutLocale(),
        success_url: appUrl('/plan?checkout=success'),
        cancel_url: appUrl('/plan?checkout=cancelled'),
      }).catch(async (e) => {
        // OURS (2026-12-18): Stripe refused the request, so no page exists
        // and the record has nothing to wait for. Any other failure (a
        // timeout, a lost reply) may have made one: that record stays, and
        // openCheckouts finds its page or gives it up later.
        if (e instanceof Stripe.errors.StripeInvalidRequestError || e instanceof Stripe.errors.StripeAuthenticationError ||
            e instanceof Stripe.errors.StripePermissionError || e instanceof Stripe.errors.StripeRateLimitError) {
          await bind?.release?.().catch((): void => undefined);
        }
        throw e;
      });
      // tied to this page before its link is given out, so only this page's
      // own outcome settles the record
      await bind?.(session.id);
      if (standardMode() && (session.livemode !== !this.isTest() || session.mode !== 'subscription' ||
          session.client_reference_id !== orgId || referenceId(session.customer) !== customer ||
          (charge && (session.currency !== currency || session.amount_subtotal !== charge.monthlyPence)))) {
        throw new HttpException(CHECKOUT_FAILED, 502);
      }
      if (!session.url) {
        throw new Error('Checkout session has no url');
      }
      return { status: 'redirect', url: session.url };
    } catch (e) {
      // openCheckout's own answer (the organisation is closing)
      if (e instanceof HttpException) {
        throw e;
      }
      this._logger.error('Stripe checkout failed');
      throw new HttpException(CHECKOUT_FAILED, 502);
    }
  }

  // OURS (2026-12-18): one payment page at a time. Instead of opening a
  // second, find the organisation's own pages for this plan, read fresh, and
  // say which is still open and which ran out. Only Standard's pages carry
  // what this checks, so nothing is answered for another plan. Never opens
  // a page, makes a customer or changes one.
  async openCheckouts(
    orgId: string,
    plan: PlanDefinition,
    current: CurrentBilling | null,
    owns: (checkoutId: string, reference?: string) => Promise<boolean>
  ): Promise<OpenCheckouts> {
    const unknown: OpenCheckouts = { expired: [], seen: [], complete: false };
    if (!standardMode() || plan.key !== SCHEDULER_STANDARD.key) return unknown;
    try {
      const customer = await this.existingCustomer(orgId, current);
      if (!customer) return { ...unknown, complete: customer === null };
      const pages = await this._stripe.checkout.sessions.list({ customer, limit: 100 });
      const found: OpenCheckouts = { expired: [], seen: [], complete: pages.has_more === false };
      for (const page of pages.data) {
        const reference = page.metadata?.reservation || undefined;
        if (page.object !== 'checkout.session' || !page.id || page.livemode !== !this.isTest() ||
            page.mode !== 'subscription' || page.client_reference_id !== orgId ||
            page.metadata?.organizationId !== orgId || page.metadata.plan !== plan.key ||
            page.metadata.standardCustomer !== customer || referenceId(page.customer) !== customer) continue;
        if (reference) found.seen.push(reference);
        // A completed page is tied to its record here too, so its signed
        // completion can settle it. Only signed events decide what it bought.
        if (!(await owns(page.id, reference))) continue;
        if (page.status === 'expired' && !page.subscription) {
          found.expired.push(page.id);
        } else if (page.status === 'open' && !page.subscription && page.url && !found.url &&
            page.expires_at * 1000 > Date.now() + 60 * 1000) {
          found.url = page.url;
        }
      }
      return found;
    } catch {
      this._logger.error('Stripe payment page lookup failed');
      return unknown;
    }
  }

  // null: the organisation has no customer. undefined: one is named but
  // isn't confirmed as this organisation's.
  private async existingCustomer(orgId: string, current: CurrentBilling | null) {
    let id: string | undefined;
    if (current?.paymentProvider === this.name && current.externalId) {
      const subscription = await this._stripe.subscriptions.retrieve(current.externalId);
      id = referenceId(subscription.customer);
      if (!id || !this.matchesOwner(subscription, current.externalId, orgId, id)) return undefined;
    } else {
      id = (await this.recentCustomer(orgId))?.id ?? (await this.searchCustomer(orgId))?.id;
      if (!id) return null;
    }
    return (await this.customerOwnedBy(orgId, id)) ? id : undefined;
  }

  // OURS (2026-12-18): after a full refund or a lost dispute the customer
  // must not be charged again. Cancels the subscription now, with no credit
  // note and no final invoice, from a fresh read that shows it is this
  // organisation's Standard subscription (and, with currentFrom, still in the
  // period that money paid for). Safe to repeat: one already over counts as
  // stopped, and the request carries the same key every time. Never throws.
  async stopRenewal(orgId: string, externalId: string, currentFrom?: Date): Promise<StopRenewal> {
    try {
      const subscription = await this._stripe.subscriptions.retrieve(externalId);
      const customer = referenceId(subscription.customer);
      if (!customer || !this.matchesOwner(subscription, externalId, orgId, customer) ||
          subscription.metadata.plan !== SCHEDULER_STANDARD.key || subscription.metadata.standardCustomer !== customer) {
        this._logger.error(`Reconcile Standard Stripe cancellation ownership for subscription=${externalId}`);
        return 'failed';
      }
      if (TERMINAL_SUBSCRIPTION_STATUSES.includes(subscription.status)) return 'stopped';
      if (currentFrom && subscription.items?.data?.[0]?.current_period_start * 1000 !== +currentFrom) return 'moved-on';
      const cancelled = await this._stripe.subscriptions.cancel(
        externalId, { prorate: false, invoice_now: false }, { idempotencyKey: `ours-stop-renewal-${externalId}` }
      );
      return cancelled.id === externalId && cancelled.status === 'canceled' ? 'stopped' : 'failed';
    } catch {
      this._logger.error(`Stripe cancellation failed for subscription=${externalId}`);
      return 'failed';
    }
  }

  async manageUrl(orgId: string, current: CurrentBilling | null) {
    if (current?.paymentProvider !== this.name || !current.externalId) return null;
    try {
      const subscription = await this.ownedSubscription(orgId, current.externalId);
      return subscription ? await this.managementPage(customerId(subscription)) : null;
    } catch {
      this._logger.error('Stripe portal failed');
      throw new HttpException('We couldn’t open your billing page. Please try again.', 502);
    }
  }

  private matchesOwner(sub: Stripe.Subscription, id: string, orgId: string, customer: string) {
    return !!orgId && !!id && sub.object === 'subscription' && sub.id === id && sub.livemode === !this.isTest() &&
      sub.metadata?.organizationId === orgId && !!customer && referenceId(sub.customer) === customer;
  }

  private async ownedSubscription(orgId: string, id: string, expectedCustomer?: string) {
    const sub = expectedCustomer
      ? await this._stripe.subscriptions.retrieve(id, { expand: ['latest_invoice.payments'] })
      : await this._stripe.subscriptions.retrieve(id);
    const customer = expectedCustomer ?? referenceId(sub.customer);
    if (!customer || !this.matchesOwner(sub, id, orgId, customer)) return null;
    return await this.customerOwnedBy(orgId, customer) ? sub : null;
  }

  private async customerOwnedBy(orgId: string, id: string) {
    const owner = await this._stripe.customers.retrieve(id);
    return !owner.deleted && 'livemode' in owner && owner.id === id && owner.livemode === !this.isTest() &&
      owner.metadata?.organizationId === orgId ? owner : null;
  }

  // Pin the checked default configuration. Never reuse a switch-enabled
  // portal for management, including when purchases have been rolled back.
  private async managementPage(customer: string) {
    const { data } = await this._stripe.billingPortal.configurations.list({ active: true, is_default: true, limit: 1 });
    const config = data[0];
    if (!config?.id || config.active !== true || config.is_default !== true || config.livemode !== !this.isTest() ||
        config.features?.subscription_update?.enabled !== false ||
        config.features?.subscription_cancel?.enabled !== true) {
      throw new Error('Billing management configuration unavailable');
    }
    const session = await this._stripe.billingPortal.sessions.create({
      customer, configuration: config.id, return_url: appUrl('/plan?billing=updated'),
    });
    return session.url;
  }

  openWebhook(rawBody: Buffer | undefined, signature: string | undefined): BillingWebhook | null {
    const event = this.parseWebhook(rawBody, signature);
    if (!event) {
      return null;
    }
    // the subscription and the checkout session both carry it (changePlan)
    // Invoice metadata cannot identify the owner, even as a revision hint.
    const object = event.data?.object as { metadata?: { organizationId?: unknown } | null } | undefined;
    const orgId = event.type === 'invoice.paid' ? undefined : object?.metadata?.organizationId;
    const trigger = standardMode() && event.type === 'invoice.paid' ? event.data?.object : null;
    const renewal = trigger && (!trigger.billing_reason || trigger.billing_reason === 'subscription_cycle');
    // from the signed event itself, so every read settles the same page
    const checkout = event.livemode === !this.isTest() || (!standardMode() && event.livemode === undefined)
      ? checkoutOutcomeFor(event) : null;
    return {
      ...(typeof orgId === 'string' && orgId ? { orgId } : {}),
      ...(checkout ? { checkout } : {}),
      ...(standardMode() && { eventId: event.id }),
      ...(renewal &&
        { invoice: trigger.billing_reason ? 'cycle' : 'unspecified' }),
      // Bound retries to the original signed event, even across restarts.
      ...(standardMode() && Number.isSafeInteger(event.created) && event.created * 1000 <= Date.now() &&
        { retryUntil: (event.created + STANDARD_RETRY_SECONDS) * 1000 }),
      read: async () => {
        if (standardMode() && STRIPE_REVERSAL_EVENTS.includes(event.type)) {
          return this.reversalFor(event);
        }
        if (!STRIPE_PLAN_EVENTS.includes(event.type)) {
          return { state: 'ignore' };
        }
        const subscription = await this.subscriptionFor(event);
        if (!subscription) return { state: 'ignore' };
        // OURS (2026-12-17): deletion can remove the customer tag. Only
        // a signed deletion and fresh terminal read may use local ownership.
        let requireExisting = false;
        if (standardMode()) {
          const workspace = subscription.metadata.organizationId;
          const customer = customerId(subscription);
          const deletion = event.type === 'customer.subscription.deleted';
          if (deletion && !TERMINAL_SUBSCRIPTION_STATUSES.includes(subscription.status)) {
            this._logger.error(`Reconcile unconfirmed Standard Stripe deletion for org=${workspace} subscription=${subscription.id}`);
            return { state: 'ignore' };
          }
          const owner = await this._stripe.customers.retrieve(customer);
          const tag = 'metadata' in owner ? owner.metadata?.organizationId : undefined;
          requireExisting = deletion && tag === undefined;
          const validCustomer = owner.deleted === true ? requireExisting :
            'livemode' in owner && owner.livemode === event.livemode && (requireExisting || tag === workspace);
          if (owner.id !== customer || !validCustomer) {
            this._logger.error(`Reconcile Standard Stripe customer ownership for org=${workspace} subscription=${subscription.id}`);
            return { state: 'ignore' };
          }
        }
        const previous = await this.creditedInvoices(subscription);
        const decision = billingUpdateFor(subscription, new Date(), previous);
        if (decision.state === 'ended' && requireExisting) return { ...decision, requireExisting };
        // OURS (2026-12-18): Stripe says the renewal wasn't paid (a failed
        // attempt, or retries that ran out). Noted so the short wait for a
        // renewal payment (standard.period.ts) ends, even on a read that is
        // otherwise kept waiting for redelivery.
        const unpaidFrom = subscription.items.data[0]?.current_period_start;
        const renewalUnpaid = standardMode() && (subscription.status === 'past_due' || subscription.status === 'unpaid') &&
          Number.isSafeInteger(unpaidFrom)
          ? { renewalUnpaid: { orgId: subscription.metadata.organizationId, externalId: subscription.id, from: new Date(unpaidFrom * 1000) } }
          : {};
        // OURS (2026-12-17): the prior invoice can still be valid when a
        // cycle notification arrives. Its ID can veto a stale read, never
        // prove payment. Ignore an older replay behind a verified period.
        if (standardMode()) {
          const latest = subscription.latest_invoice;
          const mismatch = decision.state === 'live' && trigger && (
            (trigger.id && trigger.id !== referenceId(latest)) ||
            (trigger.billing_reason === 'subscription_cycle' && !trigger.id)
          );
          if (mismatch && trigger.lines?.data?.length === 1 &&
              trigger.lines.data[0].period?.end <= subscription.items.data[0].current_period_start) {
            return { state: 'ignore' };
          }
          // A paid renewal can beat the transition out of unpaid.
          // Subscription updates and terminal ends still stand.
          const inconclusive = decision.state === 'ignore' || (renewal && subscription.status === 'unpaid');
          if (mismatch || (inconclusive && pendingPaymentRead(event, subscription))) {
            const invoiceId = (trigger && trigger.id) || referenceId(latest);
            return {
              state: 'unverified', orgId: subscription.metadata.organizationId, externalId: subscription.id,
              ...(invoiceId && { invoiceId }), ...renewalUnpaid,
              ...(decision.state === 'ignore' && decision.review && { review: decision.review }),
            };
          }
        }
        if (subscription.status === 'active' && decision.state === 'ignore') {
          this._logger.warn('Stripe subscription active without a verified payment for the current plan. Check billing.');
        }
        return decision.state === 'ignore' ? { ...decision, ...renewalUnpaid } : decision;
      },
    };
  }

  // OURS (2026-12-18): a refund or dispute, traced from the charge to the
  // invoice it paid and that invoice's Standard subscription, all read fresh.
  // The signed event only says where to look. Anything that isn't a payment
  // for a Standard subscription we can tie to its organisation is ignored.
  private async reversalFor(event: Stripe.Event): Promise<BillingReversal | { state: 'ignore' }> {
    const ignore = { state: 'ignore' as const };
    const live = !this.isTest();
    const object = event.data?.object as Stripe.Charge | Stripe.Dispute | undefined;
    const disputed = event.type.startsWith('charge.dispute.');
    if (event.livemode !== live || object?.object !== (disputed ? 'dispute' : 'charge') || !object.id) return ignore;
    const chargeId = object.object === 'dispute' ? referenceId(object.charge) : object.id;
    if (!chargeId) return ignore;
    const charge = await this._stripe.charges.retrieve(chargeId);
    const intent = referenceId(charge.payment_intent);
    const customer = referenceId(charge.customer);
    if (charge.object !== 'charge' || charge.id !== chargeId || charge.livemode !== live || !intent || !customer) {
      return ignore;
    }
    const allocations = await this._stripe.invoicePayments.list({
      payment: { type: 'payment_intent', payment_intent: intent }, limit: 2,
    });
    const invoiceId = allocations.data.length === 1 ? referenceId(allocations.data[0].invoice) : undefined;
    if (allocations.has_more !== false || !invoiceId || allocations.data[0].livemode !== live) return ignore;
    const invoice = await this._stripe.invoices.retrieve(invoiceId);
    const id = invoiceSubscriptionId(invoice, live);
    if (invoice.id !== invoiceId || referenceId(invoice.customer) !== customer || !id) return ignore;
    const subscription = await this._stripe.subscriptions.retrieve(id);
    if (subscription.metadata?.plan !== SCHEDULER_STANDARD.key) return ignore;
    const orgId = subscription.metadata.organizationId;
    const owner = await this._stripe.customers.retrieve(customer);
    // A deleted customer has lost its tag. The plan repository still needs
    // the subscription on record for this organisation and for no other.
    if (!orgId || !this.matchesOwner(subscription, id, orgId, customer) ||
        subscription.metadata.standardCustomer !== customer || owner.id !== customer ||
        (owner.deleted !== true && (!('livemode' in owner) || owner.livemode !== live ||
          owner.metadata?.organizationId !== orgId))) {
      this._logger.error(`Reconcile Standard Stripe reversal ownership for subscription=${id}`);
      return ignore;
    }
    const line = standardLines(id, invoice);
    const period = line.length === 1 && Number.isSafeInteger(line[0].period?.start) &&
      line[0].period.end > line[0].period.start
      ? { paidFrom: new Date(line[0].period.start * 1000), paidThrough: new Date(line[0].period.end * 1000) }
      : undefined;
    const about = { state: 'reversal' as const, orgId, externalId: id, invoiceId, currency: charge.currency, ...(period && { period }) };
    if (object.object === 'charge') {
      const refunded = charge.amount_refunded;
      if (!Number.isSafeInteger(refunded) || refunded <= 0) return ignore;
      const full = charge.refunded === true || refunded >= charge.amount;
      return {
        ...about, kind: full ? 'refund' : 'partial-refund', reference: charge.id,
        reason: full ? 'full-refund' : 'partial-refund', amount: refunded, reverses: full && !!period,
      };
    }
    const dispute = await this._stripe.disputes.retrieve(object.id);
    if (dispute.object !== 'dispute' || dispute.id !== object.id || dispute.livemode !== live ||
        referenceId(dispute.charge) !== chargeId) return ignore;
    // An inquiry (warning_*) takes no money yet. A dispute we won gave it back.
    const kind = dispute.status === 'won' ? 'dispute-won'
      : String(dispute.status).startsWith('warning_') ? 'dispute-inquiry' : 'dispute';
    return {
      ...about, kind, reference: dispute.id, reason: disputeReason(dispute.status),
      amount: dispute.amount, reverses: kind === 'dispute' && !!period,
    };
  }

  // Checks a webhook really came from Stripe. Returns null when it didn't.
  parseWebhook(rawBody: Buffer | undefined, signature: string | undefined): Stripe.Event | null {
    if (!rawBody || !signature) {
      return null;
    }
    try {
      return this._stripe.webhooks.constructEvent(
        rawBody,
        signature,
        (process.env.OURS_STRIPE_WEBHOOK_SECRET || '').trim()
      );
    } catch {
      this._logger.warn('Stripe webhook signature rejected');
      return null;
    }
  }

  // The subscription an event is about, read fresh from Stripe so events
  // arriving out of order still end in the right state.
  async subscriptionFor(event: Stripe.Event): Promise<Stripe.Subscription | null> {
    const live = !this.isTest();
    if ((standardMode() || event.livemode !== undefined) && event.livemode !== live) return null;
    const object = event.data?.object;
    let id: string | undefined;
    if (event.type === 'invoice.paid') {
      if (event.livemode !== live || object?.object !== 'invoice') return null;
      id = invoiceSubscriptionId(object, live);
    } else if (event.type.startsWith('customer.subscription.') && object?.object === 'subscription') {
      id = object.id;
    } else if ((event.type === 'checkout.session.completed' ||
                event.type === 'checkout.session.async_payment_succeeded' ||
                event.type === 'checkout.session.async_payment_failed') && object?.object === 'checkout.session') {
      // A completed page can still be unpaid. Keep the reservation tied to
      // its subscription and wait for confirmed payment or a terminal event.
      if (event.type === 'checkout.session.async_payment_failed' || object.payment_status === 'unpaid') return null;
      if (schedulerMode() && (object.payment_status !== 'paid' || !checkoutOutcomeFor(event))) return null;
      id = referenceId(object.subscription);
    }
    if (!id) return null;
    const subscription = await this.withCurrencyOptions(
      await this._stripe.subscriptions.retrieve(id, { expand: ['latest_invoice.payments'] }));
    if (subscription.id !== id || subscription.livemode !== live) {
      if (standardMode()) this._logger.error(`Reconcile Standard Stripe subscription identity for subscription=${id}`);
      return null;
    }
    // OURS (2026-12-17): a signed notification is only a trigger. Match
    // the current customer, subscription and workspace again on every read.
    if (standardMode()) {
      const orgId = subscription.metadata?.organizationId;
      const customer = referenceId(subscription.customer);
      if (!orgId || !customer || !this.matchesOwner(subscription, id, orgId, customer) ||
          (object?.object !== 'subscription' && object?.object !== 'invoice' && object?.object !== 'checkout.session') ||
          object.livemode !== live || referenceId(object.customer) !== customer ||
          subscription.metadata.plan !== SCHEDULER_STANDARD.key || subscription.metadata.standardCustomer !== customer ||
          (object.object === 'subscription' && (object.metadata?.organizationId !== orgId ||
            object.metadata.plan !== SCHEDULER_STANDARD.key || object.metadata.standardCustomer !== customer))) {
        this._logger.error(`Reconcile Standard Stripe subscription ownership for org=${orgId} subscription=${id}`);
        return null;
      }
    }
    if (schedulerMode() && object?.object === 'checkout.session' &&
        (subscription.metadata?.organizationId !== object.client_reference_id ||
         subscription.metadata?.plan !== object.metadata?.plan)) return null;
    return subscription;
  }

  // A credit names its original bill. Limit the reads to one per step up
  // our monthly tiers. Never carry payment evidence between deliveries.
  private async creditedInvoices(sub: Stripe.Subscription): Promise<Stripe.Invoice[]> {
    const previous: Stripe.Invoice[] = [];
    if (sub.status !== 'active' || sub.pending_update || sub.pause_collection ||
        schedulerMode() || !planForItem(sub)) return previous;
    let invoice = sub.latest_invoice;
    while (invoice && typeof invoice !== 'string' && previous.length < PAID_PLANS.length - 1) {
      if (invoice.billing_reason !== 'subscription_update' || !settled(sub, invoice)) break;
      const credit = invoice.lines?.data?.find((line) => line.amount < 0);
      const id = credit && creditedItems(credit)?.invoice;
      if (!id || id === invoice.id || previous.some((prior) => prior.id === id)) break;
      invoice = await this._stripe.invoices.retrieve(id, { expand: ['payments'] });
      if (invoice.id !== id) break;
      previous.push(invoice);
    }
    return previous;
  }

  // OURS (2026-12-19): the plan's monthly amount in its price's own currency
  // and in each valid currency option. Only read with currency options when
  // more currencies are configured (plans.config.ts billingCurrencies).
  async prices(plan: PlanDefinition): Promise<PlanPrices | null> {
    const known = knownPrices.get(this._stripe)?.get(plan.key);
    if (known && Date.now() - known.at <= PRICE_MEMORY_MS) return known.prices;
    try {
      const price = await this.priceFor(plan);
      return knownPrices.get(this._stripe)?.get(plan.key)?.prices ??
        { currency: price.currency, amounts: { [price.currency]: price.unit_amount! } };
    } catch {
      return null;
    }
  }

  private async priceFor(plan: PlanDefinition) {
    const lookupKey = stripeLookupKey(plan.key);
    const options = billingCurrencies().length > 0;
    let price: Stripe.Price | undefined;
    try {
      price = (await this._stripe.prices.list({
        lookup_keys: [lookupKey], active: true, limit: 1, ...(options && { expand: ['data.currency_options'] }),
      })).data[0];
    } catch {
      this._logger.error(`Stripe price lookup failed for ${lookupKey}`);
      throw new HttpException(CHECKOUT_FAILED, 502);
    }
    // Only new purchases need an active price. Archiving it doesn't
    // invalidate an existing subscriber's paid month.
    if (price?.active !== true || planForPrice(price, !this.isTest())?.key !== plan.key) {
      this._logger.error(`Stripe price ${lookupKey} is missing or doesn't match the plan`);
      throw new HttpException(CHECKOUT_FAILED, 502);
    }
    if (options) {
      const amounts: Record<string, number> = { [price.currency]: price.unit_amount! };
      for (const currency of Object.keys(price.currency_options ?? {})) {
        const amount = priceAmount(price, currency);
        if (amount !== null) amounts[currency] = amount;
        else this._logger.warn(`Stripe price ${lookupKey} has an unusable ${currency} option. Not offered.`);
      }
      this.rememberPrices(plan, { currency: price.currency, amounts });
    }
    return price;
  }

  // OURS (2026-12-19): a subscription billed in another of its price's
  // currencies needs the price's currency options to be read. The price is
  // read again with them; one billed in the price's own currency is unchanged.
  private async withCurrencyOptions(sub: Stripe.Subscription): Promise<Stripe.Subscription> {
    const item = sub?.items?.data?.[0];
    const price = item?.price;
    if (!price?.id || price.currency === sub.currency || price.currency_options) return sub;
    const fresh = await this._stripe.prices.retrieve(price.id, { expand: ['currency_options'] });
    if (fresh?.id !== price.id || !fresh.currency_options) return sub;
    const data = [{ ...item, price: { ...price, currency_options: fresh.currency_options } }, ...sub.items.data.slice(1)];
    return { ...sub, items: { ...sub.items, data } };
  }

  // The organisation's Stripe customer: from the subscription on record,
  // else the one we found or made a moment ago, else found by its
  // organisation tag, else a new one. A missing subscription on record
  // needs checking before another purchase. Give a new Checkout the
  // admin's email if the customer doesn't have one.
  // OURS (2026-12-19): bound: the currency the customer is already billed in.
  private customerFor(orgId: string, current: CurrentBilling | null, email?: string):
    Promise<{ customer: string; linked?: Stripe.Subscription; bound?: string | null }> {
    return withOrgLock(orgId, async () => {
      if (current?.paymentProvider === this.name && current.externalId) {
        const subscription = await this.withCurrencyOptions(await this._stripe.subscriptions.retrieve(current.externalId));
        const id = customerId(subscription);
        if (!this.matchesOwner(subscription, current.externalId, orgId, id)) {
          throw new HttpException(CHECKOUT_FAILED, 502);
        }
        // An existing subscription goes to the portal. Only a returning
        // customer starting a new Checkout needs the email filled in here.
        if (TERMINAL_SUBSCRIPTION_STATUSES.includes(subscription.status)) {
          // OURS (2026-12-17): the end leaves a trial row, so confirm
          // the old scheduler catalogue and customer before reusing either.
          let known = typeof subscription.customer === 'string' ? null : subscription.customer;
          if (schedulerMode()) {
            const prior = planForItem(subscription);
            if (!prior || !schedulerPlan(prior.key) || subscription.metadata.plan !== prior.key) {
              throw new HttpException(CHECKOUT_FAILED, 502);
            }
            known = await this.customerOwnedBy(orgId, id);
            if (!known || (standardMode() && subscription.metadata.standardCustomer !== id)) {
              throw new HttpException(CHECKOUT_FAILED, 502);
            }
          }
          if (known && !known.deleted) {
            this.remember(orgId, id, !!emailOf(known));
          }
          await this.giveEmail(orgId, id, email, known, !!known);
          return { customer: id, linked: subscription, bound: currencyOf(known) };
        }
        return { customer: id, linked: subscription };
      }
      const recent = await this.recentCustomer(orgId);
      const found = recent ? null : await this.searchCustomer(orgId);
      const id = recent?.id ?? found?.id;
      if (id) {
        const seen = standardMode() ? await this.customerOwnedBy(orgId, id) : recent?.fresh ?? found;
        if (standardMode() && !seen) throw new HttpException(CHECKOUT_FAILED, 502);
        if (found) this.remember(orgId, id, !!emailOf(seen));
        await this.giveEmail(orgId, id, email, seen, standardMode() || !!recent?.fresh);
        return { customer: id, bound: currencyOf(seen) };
      }
      // A new key for each attempt: the Stripe client's own network retries
      // of this request can't make a second customer, but a later attempt
      // isn't handed a failed or since-deleted result Stripe kept for the
      // key. The lock and the remembered customer above stop two attempts
      // making two customers.
      const created = await this._stripe.customers.create(
        { metadata: { organizationId: orgId }, ...(email ? { email } : {}) },
        { idempotencyKey: `ours-customer-create-${orgId}-${randomUUID()}` }
      );
      if (standardMode() && (!created.id || created.livemode !== !this.isTest() ||
          created.metadata?.organizationId !== orgId)) throw new HttpException(CHECKOUT_FAILED, 502);
      this.remember(orgId, created.id, !!email);
      return { customer: created.id };
    });
  }

  private async searchCustomer(orgId: string) {
    const found = await this._stripe.customers.search({
      query: `metadata['organizationId']:'${orgId.replace(/'/g, '')}'`,
      limit: 1,
    });
    if (standardMode() && (found.has_more !== false || found.data.length > 1 ||
        (found.data.length && !found.data[0].id))) throw new HttpException(CHECKOUT_FAILED, 502);
    return found.data[0] || null;
  }

  private rememberPrices(plan: PlanDefinition, prices: PlanPrices) {
    let known = knownPrices.get(this._stripe);
    if (!known) {
      known = new Map();
      knownPrices.set(this._stripe, known);
    }
    known.set(plan.key, { prices, at: Date.now() });
  }

  private remember(orgId: string, id: string, hasEmail: boolean) {
    let known = knownCustomers.get(this._stripe);
    if (!known) {
      known = new Map();
      knownCustomers.set(this._stripe, known);
    }
    known.set(orgId, { id, hasEmail, at: Date.now() });
  }

  // The customer found or made for this organisation in the last few
  // minutes, checked fresh with Stripe when we can. A deleted one is
  // forgotten.
  private async recentCustomer(orgId: string) {
    const known = knownCustomers.get(this._stripe);
    const entry = known?.get(orgId);
    if (!known || !entry) {
      return null;
    }
    if (Date.now() - entry.at > CUSTOMER_MEMORY_MS) {
      known.delete(orgId);
      return null;
    }
    if (typeof this._stripe.customers.retrieve !== 'function') {
      return { id: entry.id, fresh: null };
    }
    try {
      const fresh = await this._stripe.customers.retrieve(entry.id);
      if (!fresh.deleted) {
        entry.hasEmail = entry.hasEmail || !!emailOf(fresh);
        return { id: entry.id, fresh };
      }
    } catch (e) {
      if (!isMissing(e)) {
        throw e;
      }
    }
    known.delete(orgId);
    return null;
  }

  // Best effort: gives a customer without an email the admin's. Never
  // replaces an email that's there, and a failure is logged rather than
  // stopping the owner from paying.
  private async giveEmail(
    orgId: string,
    id: string,
    email: string | undefined,
    seen: Stripe.Customer | Stripe.DeletedCustomer | null,
    seenFresh = false
  ) {
    const entry = knownCustomers.get(this._stripe)?.get(orgId);
    const known = entry?.id === id ? entry : undefined;
    if (!email || known?.hasEmail || emailOf(seen)) {
      return;
    }
    try {
      let current: { email?: string | null; deleted?: boolean | void } | null = seen;
      if (!seenFresh && typeof this._stripe.customers.retrieve === 'function') {
        // the search can lag behind a recent change, so check fresh
        current = await this._stripe.customers.retrieve(id);
      } else if (!current && known) {
        // we saw it without an email a moment ago
        current = { email: null };
      }
      if (!current || current.deleted) {
        // nothing we can rely on: leave it alone
        return;
      }
      if (!current.email) {
        await this._stripe.customers.update(id, { email });
      }
      this.remember(orgId, id, true);
    } catch {
      this._logger.warn('Stripe customer email update failed');
    }
  }
}

// OURS (2026-12-14): a signed event asks us to look again. Only the current
// subscription and actual Stripe payments can buy more allowance.
const referenceId = (value: string | { id: string } | null | undefined) =>
  typeof value === 'string' ? value : value?.id;

// OURS (2026-12-14): older signed invoices used a top-level subscription.
// Accept only unambiguous references. Neither shape supplies payment evidence.
export const invoiceSubscriptionId = (invoice: Stripe.Invoice & { subscription?: unknown }, live: boolean) => {
  if (invoice.livemode !== undefined && invoice.livemode !== live) return undefined;
  const subscriptionId = (value: unknown) => {
    const ref = value as Partial<Stripe.Subscription> | null;
    if (ref?.object !== undefined && ref.object !== 'subscription') return undefined;
    if (ref?.livemode !== undefined && ref.livemode !== live) return undefined;
    const id = typeof value === 'string' ? value : ref?.id;
    return typeof id === 'string' && /^sub_[a-zA-Z0-9_-]{1,251}$/.test(id) ? id : undefined;
  };
  const legacy = subscriptionId(invoice.subscription);
  if (invoice.parent === undefined) return legacy;
  if (invoice.parent?.type !== 'subscription_details') return undefined;
  const nested = subscriptionId(invoice.parent.subscription_details?.subscription);
  if (invoice.subscription !== undefined && legacy !== nested) return undefined;
  return nested;
};

// Checkout and portal targets must be prices we can recognise again on
// the paid subscription. Compare decimal strings without rounding fractions.
const planForPrice = (price: Stripe.Price | undefined, live: boolean) =>
  checkedPrice(price, live, planForStripeLookupKey(price?.lookup_key));

// OURS (2026-12-17): share price arithmetic without enabling another catalogue.
function checkedPrice(price: Stripe.Price | undefined, live: boolean, plan: PlanDefinition | undefined, pinned?: string) {
  const scheduler = plan && schedulerPlan(plan.key);
  if (!plan || typeof price?.id !== 'string' || !price.id.trim() ||
      // OURS (2026-12-18): hosted Standard knows its price by lookup key,
      // mode, amount, currency and interval. Only the local mode pins an id,
      // so an id left set on hosted can't unrecognise a subscriber.
      (scheduler && (pinned ? live || price.id !== pinned : standardMode()
        ? live === stripeTestKey() ||
          (localStandardMode() && price.id !== process.env.OURS_STRIPE_STANDARD_PRICE_ID)
        : live)) || price.livemode !== live ||
      price.currency !== (scheduler ? SCHEDULER_CURRENCY : pricingDisplay().currency.toLowerCase()) ||
      price.unit_amount !== plan.monthlyPence || price.custom_unit_amount != null ||
      price.type !== 'recurring' || price.billing_scheme !== 'per_unit' || price.transform_quantity != null ||
      price.recurring?.interval !== 'month' || price.recurring.interval_count !== 1 ||
      price.recurring.usage_type !== 'licensed') return null;
  const decimal = price.unit_amount_decimal;
  if (decimal != null && (typeof decimal !== 'string' || decimal.replace(/\.0+$/, '') !== String(plan.monthlyPence))) {
    return null;
  }
  return plan;
}

// OURS (2026-12-19): what a price charges a month in a currency: its own
// amount in its own currency, otherwise its currency option for that currency
// (Stripe's manual currency prices). null for a currency it isn't set up for,
// or an option that isn't one fixed amount with the price's own tax behaviour.
export const priceAmount = (price: Stripe.Price, currency: string) => {
  if (currency === price.currency) return price.unit_amount;
  const option = price.currency_options?.[currency];
  const decimal = option?.unit_amount_decimal;
  if (!option || option.custom_unit_amount != null || option.tiers?.length || !Number.isSafeInteger(option.unit_amount) ||
      option.unit_amount! <= 0 || (option.tax_behavior ?? 'unspecified') !== (price.tax_behavior ?? 'unspecified') ||
      (decimal != null && (typeof decimal !== 'string' || decimal.replace(/\.0+$/, '') !== String(option.unit_amount)))) {
    return null;
  }
  return option.unit_amount;
};

export function standardPrice(price: Stripe.Price, pinned: string) {
  return !!pinned && price?.object === 'price' && price.active === true &&
    price.lookup_key === stripeLookupKey(SCHEDULER_STANDARD.key) && price.recurring?.trial_period_days == null &&
    !!checkedPrice(price, false, SCHEDULER_STANDARD, pinned);
}

const planForItem = (sub: Stripe.Subscription, pinned?: string) => {
  const item = sub.items?.data?.[0];
  if (!item?.id || item.subscription !== sub.id || item.quantity !== 1 ||
      sub.items.has_more !== false || sub.items.data.length !== 1) return null;
  if (!Number.isSafeInteger(item.current_period_start) || !Number.isSafeInteger(item.current_period_end)) return null;
  if (typeof sub.livemode !== 'boolean' || !item.price) return null;
  if (pinned) return item.price.currency === sub.currency && item.price.lookup_key === stripeLookupKey(SCHEDULER_STANDARD.key)
    ? checkedPrice(item.price, sub.livemode, SCHEDULER_STANDARD, pinned) : null;
  const plan = planForPrice(item.price, sub.livemode);
  // OURS (2026-12-19): Standard can be billed in one of its currency options
  return item.price.currency === sub.currency ||
    (plan?.key === SCHEDULER_STANDARD.key && priceAmount(item.price, sub.currency) !== null) ? plan : null;
};

// A zero bill, a write-off or marking an invoice paid out of band is not a
// successful charge. Clover exposes the actual allocation via InvoicePayment.
const settled = (sub: Stripe.Subscription, invoice: Stripe.Invoice) =>
  !!invoice.id && invoice.status === 'paid' && invoice.livemode === sub.livemode &&
  invoice.currency === sub.currency && !!referenceId(sub.customer) &&
  referenceId(invoice.customer) === referenceId(sub.customer) &&
  invoice.parent?.type === 'subscription_details' &&
  referenceId(invoice.parent.subscription_details?.subscription) === sub.id &&
  Number.isSafeInteger(invoice.amount_due) && invoice.amount_due > 0 &&
  invoice.amount_paid === invoice.amount_due && invoice.amount_remaining === 0 &&
  invoice.payments?.data?.some((p) =>
    p.status === 'paid' && p.livemode === sub.livemode && p.currency === sub.currency &&
    referenceId(p.invoice) === invoice.id && p.amount_paid === invoice.amount_paid &&
    ((p.payment?.type === 'payment_intent' && !!referenceId(p.payment.payment_intent)) ||
     (p.payment?.type === 'charge' && !!referenceId(p.payment.charge)))
  );

const linePrice = (line: Stripe.InvoiceLineItem) => referenceId(line.pricing?.price_details?.price);
const creditedItems = (line: Stripe.InvoiceLineItem) =>
  line.parent?.subscription_item_details?.proration_details?.credited_items;

// A change can cost less than a month. Require the new debit and exactly
// one credit for unused time. Stripe can credit an *unpaid* prior invoice,
// so trace the credit to its paid debit, down to the original monthly bill.
const paidForItem = (
  sub: Stripe.Subscription,
  invoice: Stripe.Invoice,
  previous: readonly Stripe.Invoice[],
  priceId: string,
  credited?: Stripe.InvoiceLineItem
): boolean => {
  const item = sub.items.data[0];
  const lines = invoice.lines?.data;
  const change = invoice.billing_reason === 'subscription_update';
  if (!settled(sub, invoice) || invoice.lines?.has_more !== false ||
      lines?.length !== (change ? 2 : 1)) return false;
  const debit = lines.find((l) => l.amount > 0);
  if (!debit?.id || linePrice(debit) !== priceId || !Number.isSafeInteger(debit.period?.start)) return false;
  if (debit.period.start < item.current_period_start || debit.period.start >= item.current_period_end) return false;
  const matches = lines.every((line) => {
    const details = line.parent?.subscription_item_details;
    return line.invoice === invoice.id && line.currency === sub.currency && line.livemode === sub.livemode &&
      Number.isSafeInteger(line.amount) && line.quantity === 1 && line.parent?.type === 'subscription_item_details' &&
      details?.subscription === sub.id && details.subscription_item === item.id && details.proration === change &&
      line.period?.end === item.current_period_end && line.period.start === debit.period.start;
  });
  if (!matches) return false;
  if (credited && (creditedItems(credited)?.invoice_line_items?.[0] !== debit.id ||
      credited.period.start < debit.period.start || -credited.amount > debit.amount)) return false;

  // Mid-month charges vary with the remaining time. A full period must
  // match the plan price, before any VAT added to the final payment.
  if (debit.period.start === item.current_period_start) {
    const fullPrice = credited
      ? PAID_PLANS.some((p) => p.monthlyPence === debit.amount)
      : debit.amount === item.price.unit_amount;
    if (!fullPrice) return false;
  }
  if (!change) {
    return (invoice.billing_reason === 'subscription_create' || invoice.billing_reason === 'subscription_cycle') &&
      debit.period.start === item.current_period_start && invoice.amount_paid >= debit.amount;
  }
  const credit = lines.find((l) => l.amount < 0);
  if (!credit || debit.amount + credit.amount <= 0 || invoice.amount_paid < debit.amount + credit.amount) return false;
  const source = creditedItems(credit);
  const [prior, ...earlier] = previous;
  const oldPrice = linePrice(credit);
  return !!prior && source?.invoice === prior.id && source.invoice_line_items?.length === 1 &&
    !!oldPrice && oldPrice !== priceId && paidForItem(sub, prior, earlier, oldPrice, credit);
};

// OURS (2026-12-18): the lines of an invoice that bill a whole period of this
// subscription (not a mid-period adjustment).
const standardLines = (subscriptionId: string, invoice: Stripe.Invoice) =>
  (invoice.lines?.data ?? []).filter((line) =>
    line.amount > 0 && line.parent?.type === 'subscription_item_details' &&
    line.parent.subscription_item_details?.subscription === subscriptionId &&
    line.parent.subscription_item_details.proration === false);

// only Stripe's own status words are kept, never anything a customer wrote
const disputeReason = (status: unknown) =>
  typeof status === 'string' && /^[a-z_]{1,40}$/.test(status) ? status : 'unknown';

// OURS (2026-12-18): what a Standard invoice paid for. The older check
// (paidForItem) wants one line and one payment for the whole amount, so a
// coupon, credit applied from the customer's balance or an adjustment line on
// a renewal left a charged customer without the plan. Here the invoice is
// paid when Stripe collected all it asked for (amount_due, after any coupon
// and credit) through payments it lists, and exactly one line bills the
// current period at the plan's price. Other lines may only be adjustments of
// the same subscription item. reason: Stripe calls it paid but this couldn't
// confirm it, so a person must look (never silently dropped). No reason: it
// simply isn't paid yet.
export type StandardPayment = { paid: true; start: number; end: number } | { paid: false; reason?: string; start?: undefined; end?: undefined };
export const standardPayment = (sub: Stripe.Subscription, invoice: Stripe.Invoice): StandardPayment => {
  if (!invoice.id || invoice.status !== 'paid') return { paid: false };
  const review = (reason: string) => ({ paid: false as const, reason });
  const item = sub.items.data[0];
  if (invoice.livemode !== sub.livemode || invoice.currency !== sub.currency || !referenceId(sub.customer) ||
      referenceId(invoice.customer) !== referenceId(sub.customer) ||
      invoice.parent?.type !== 'subscription_details' ||
      referenceId(invoice.parent.subscription_details?.subscription) !== sub.id) return review('invoice-identity');
  const lines = invoice.lines?.data;
  if (invoice.lines?.has_more !== false || !lines?.length) return review('lines-incomplete');
  const ours = lines.every((line) =>
    line.invoice === invoice.id && line.currency === sub.currency && line.livemode === sub.livemode &&
    Number.isSafeInteger(line.amount) && line.parent?.type === 'subscription_item_details' &&
    line.parent.subscription_item_details?.subscription === sub.id &&
    line.parent.subscription_item_details.subscription_item === item.id);
  if (!ours) return review('unexpected-line');
  const whole = lines.filter((line) => line.parent.subscription_item_details.proration === false);
  const [main] = whole;
  if (whole.length !== 1 || linePrice(main) !== item.price.id || main.quantity !== 1 ||
      main.amount !== priceAmount(item.price, sub.currency) || main.period?.start !== item.current_period_start ||
      main.period.end !== item.current_period_end) return review('period-line');
  if (!Number.isSafeInteger(invoice.amount_due) || invoice.amount_due < 0 || invoice.amount_remaining !== 0 ||
      invoice.amount_paid !== invoice.amount_due) return review('totals');
  // Covered entirely by a coupon or credit: nothing was collected for it.
  if (invoice.amount_due === 0) return review('nothing-charged');
  if (invoice.payments?.has_more !== false) return review('payment-unconfirmed');
  let collected = 0;
  for (const p of invoice.payments.data ?? []) {
    if (p.status !== 'paid') continue;
    if (p.livemode !== sub.livemode || p.currency !== sub.currency || referenceId(p.invoice) !== invoice.id ||
        !Number.isSafeInteger(p.amount_paid) || p.amount_paid <= 0 ||
        !((p.payment?.type === 'payment_intent' && !!referenceId(p.payment.payment_intent)) ||
          (p.payment?.type === 'charge' && !!referenceId(p.payment.charge)))) return review('payment-unconfirmed');
    collected += p.amount_paid;
  }
  if (collected !== invoice.amount_paid) return review('payment-unconfirmed');
  return { paid: true, start: main.period.start, end: main.period.end };
};

// OURS (2026-12-17): explicit invoice reason. The offline caller separately
// verifies the signature, account, bound page and customer identity.
export function standardInvoice(sub: Stripe.Subscription, pinned: string, reason: 'subscription_create' | 'subscription_cycle' = 'subscription_create') {
  const invoice = sub.latest_invoice;
  if (!pinned || sub.object !== 'subscription' || sub.livemode !== false || sub.status !== 'active' ||
      sub.pause_collection || sub.pending_update || sub.metadata.plan !== SCHEDULER_STANDARD.key ||
      !planForItem(sub, pinned) || !invoice || typeof invoice === 'string' ||
      invoice.billing_reason !== reason || invoice.amount_paid !== SCHEDULER_STANDARD.monthlyPence ||
      invoice.payments?.has_more !== false || invoice.payments.data.length !== 1 ||
      !paidForItem(sub, invoice, [], pinned)) return null;
  const payment = invoice.payments.data[0].payment;
  const paymentId = payment.type === 'payment_intent' && referenceId(payment.payment_intent);
  const { start, end } = invoice.lines.data[0].period;
  if (!paymentId || end - start < 28 * 86400 || end - start > 31 * 86400) return null;
  return { invoiceId: invoice.id, paymentId, paidFrom: new Date(start * 1000), paidThrough: new Date(end * 1000) };
}

export function fixtureInvoice(...args: Parameters<typeof standardInvoice>) {
  const proof = standardInvoice(...args);
  return proof && /^pi_fixture_/.test(proof.paymentId) && /^in_fixture_/.test(proof.invoiceId) ? proof : null;
}

// OURS (2026-12-17): only paid triggers for the pinned purchase can
// race a new period or the expansion of its payment allocation.
const pendingPaymentRead = (event: Stripe.Event, sub: Stripe.Subscription) => {
  if (event.type !== 'invoice.paid' && event.type !== 'checkout.session.completed' &&
      event.type !== 'checkout.session.async_payment_succeeded') return false;
  if (sub.pause_collection || sub.pending_update || planForItem(sub)?.key !== SCHEDULER_STANDARD.key) return false;
  if (sub.status === 'incomplete' || sub.status === 'past_due' || sub.status === 'unpaid') return true;
  if (sub.status !== 'active') return false;
  const item = sub.items.data[0];
  if (item.current_period_end <= item.current_period_start) return false;
  if (item.current_period_start * 1000 > Date.now() || item.current_period_end * 1000 <= Date.now()) return true;
  const invoice = sub.latest_invoice;
  return !invoice || typeof invoice === 'string' ||
    (invoice.livemode === sub.livemode && invoice.currency === sub.currency &&
      referenceId(invoice.customer) === referenceId(sub.customer) &&
      invoiceSubscriptionId(invoice, sub.livemode) === sub.id &&
      (invoice.billing_reason === 'subscription_create' || invoice.billing_reason === 'subscription_cycle') &&
      (invoice.status === 'draft' || invoice.status === 'open' || (invoice.status === 'paid' && invoice.amount_due > 0 &&
        invoice.amount_paid === invoice.amount_due)));
};

// Unsettled changes (including past_due renewals) leave the last paid
// decision, usage and billing anchor alone. Ends never need payment evidence.
export const billingUpdateFor = (
  subscription: Stripe.Subscription,
  now: Date = new Date(),
  previous: readonly Stripe.Invoice[] = []
): BillingUpdate => {
  const orgId = subscription.metadata?.organizationId;
  if (typeof orgId !== 'string' || !orgId.trim() || !subscription.id) return { state: 'ignore' };
  // OURS (2026-12-18): one of our Standard subscriptions, active with a paid
  // invoice, that can't be read as Standard here (its price is no longer the
  // plan's, a change is pending, collection is paused, or Standard isn't
  // recognised on this deployment at all). Someone may be paying for nothing,
  // so it is never dropped without a trace.
  const unreadable = (reason: string): BillingUpdate => {
    const invoice = subscription.latest_invoice;
    const ours = subscription.metadata.plan === SCHEDULER_STANDARD.key && !!subscription.metadata.standardCustomer &&
      (standardMode() || hostedDeployment());
    return ours && invoice && typeof invoice !== 'string' && invoice.id && invoice.status === 'paid' ? {
      state: 'ignore',
      review: {
        orgId, externalId: subscription.id, kind: 'invoice', reference: invoice.id, invoiceId: invoice.id, reason,
        currency: invoice.currency, ...(Number.isSafeInteger(invoice.amount_paid) && { amount: invoice.amount_paid }),
      },
    } : { state: 'ignore' };
  };
  if (subscription.status === 'active' && (subscription.pending_update || subscription.pause_collection)) {
    return standardMode() ? unreadable(subscription.pending_update ? 'pending-update' : 'collection-paused') : { state: 'ignore' };
  }
  if (subscription.status === 'active') {
    const plan = planForItem(subscription);
    const invoice = subscription.latest_invoice;
    if (!standardMode() && subscription.metadata.standardCustomer) return unreadable('standard-not-recognised');
    if (!plan) return unreadable('price-not-recognised');
    if (!invoice || typeof invoice === 'string') return { state: 'ignore' };
    // OURS (2026-12-18): a Standard sale is judged by standardPayment, which
    // also names what a person must look at. The other scheduler plans keep
    // the strict single-line check and never follow a plan change.
    const standardSale = standardMode() && plan.key === SCHEDULER_STANDARD.key;
    if (schedulerPlan(plan.key) && subscription.metadata.plan !== plan.key) return { state: 'ignore' };
    if (schedulerPlan(plan.key) && !standardSale && invoice.billing_reason === 'subscription_update') {
      return { state: 'ignore' };
    }
    if (standardSale && subscription.metadata.standardCustomer !== referenceId(subscription.customer)) {
      return { state: 'ignore' };
    }
    const item = subscription.items.data[0];
    const priceId = item.price.id;
    const payment = standardSale ? standardPayment(subscription, invoice) : null;
    if (payment && payment.paid === false) {
      return payment.reason ? {
        state: 'ignore',
        review: {
          orgId, externalId: subscription.id, kind: 'invoice', reference: invoice.id, invoiceId: invoice.id,
          reason: payment.reason, currency: invoice.currency,
          ...(Number.isSafeInteger(invoice.amount_paid) && { amount: invoice.amount_paid }),
        },
      } : { state: 'ignore' };
    }
    if (!payment && !paidForItem(subscription, invoice, previous, priceId)) return { state: 'ignore' };
    // OURS (2026-12-17): the check above matched the single full monthly
    // debit to this subscription item. Neither the anchor nor delivery time pays it.
    let standardPeriod;
    if (standardMode()) {
      const { start, end } = payment?.paid ? payment : invoice.lines.data[0].period;
      const standardPaidFrom = new Date(start * 1000);
      const standardPaidThrough = new Date(end * 1000);
      if (subscription.metadata.standardCustomer !== referenceId(subscription.customer) ||
          !(standardPaidFrom <= now && now < standardPaidThrough)) return { state: 'ignore' };
      standardPeriod = { standardPaidFrom, standardPaidThrough };
    }
    return {
      state: 'live',
      orgId,
      externalId: subscription.id,
      planKey: plan.key,
      ...(standardPeriod && { standardPeriod, invoiceId: invoice.id }),
      ...(subscription.billing_cycle_anchor ? { billingAnchor: new Date(subscription.billing_cycle_anchor * 1000) } : {}),
    };
  }
  // OURS (2026-12-18): a renewal that wasn't paid. Standard already stops at
  // its paid-through date (standard.period.ts). The older plans keep no such
  // date, so they stayed on for as long as Stripe kept retrying: for them the
  // paid time ended when the unpaid period began, whatever the account's
  // retry settings do next. Not over for good: paying the invoice makes the
  // subscription active, and the plan comes back with that payment.
  if (subscription.status === 'past_due' && !subscription.metadata?.standardCustomer) {
    const plan = planForItem(subscription);
    const invoice = subscription.latest_invoice;
    const started = subscription.items.data[0]?.current_period_start;
    if (plan && !schedulerPlan(plan.key) && invoice && typeof invoice !== 'string' &&
        invoice.billing_reason === 'subscription_cycle' && invoice.status !== 'paid' &&
        Number.isSafeInteger(started) && started * 1000 <= now.getTime()) {
      return { state: 'ended', orgId, externalId: subscription.id, endedAt: new Date(started * 1000), terminal: false };
    }
  }
  if (ENDED_SUBSCRIPTION_STATUSES.includes(subscription.status)) {
    const terminal = TERMINAL_SUBSCRIPTION_STATUSES.includes(subscription.status);
    // Stripe's own date where it keeps one: when the subscription ended, or
    // when the trial a paused one paused at ran out. canceled_at only stands
    // in for a cancelled one: on one that hasn't ended it is when a
    // cancellation was asked for. Stripe keeps no date for becoming unpaid, so
    // that end is when we read it.
    const pausedAt =
      subscription.status === 'paused' && subscription.trial_end && subscription.trial_end * 1000 <= now.getTime()
        ? subscription.trial_end
        : null;
    const endedAt = subscription.ended_at || (terminal ? subscription.canceled_at : pausedAt);
    return {
      state: 'ended',
      orgId,
      externalId: subscription.id,
      endedAt: endedAt ? new Date(endedAt * 1000) : now,
      terminal,
    };
  }
  return { state: 'ignore' };
};

// The payment page a verified Checkout event says is over, from the event
// itself: its own id, the organisation it was opened for
// (client_reference_id) and, when it completed, the subscription it started.
// An expired page can't have started one. Anything else gives null, so no
// page record is settled by it.
export const checkoutOutcomeFor = (event: Stripe.Event): CheckoutOutcome | null => {
  if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.expired' &&
      event.type !== 'checkout.session.async_payment_succeeded' && event.type !== 'checkout.session.async_payment_failed') {
    return null;
  }
  const session = event.data.object as Stripe.Checkout.Session;
  const orgId = session.client_reference_id;
  if (standardMode() && (session.livemode !== event.livemode || session.mode !== 'subscription' ||
      session.metadata?.organizationId !== orgId || session.metadata?.plan !== SCHEDULER_STANDARD.key ||
      !session.metadata.standardCustomer || session.metadata.standardCustomer !== referenceId(session.customer))) {
    return null;
  }
  if (session.object !== 'checkout.session' || !session.id || !orgId ||
      (session.mode !== undefined && session.mode !== 'subscription') ||
      (session.metadata?.organizationId !== undefined && session.metadata.organizationId !== orgId) ||
      (session.livemode !== undefined && session.livemode !== event.livemode)) {
    return null;
  }
  const subscription = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
  if (event.type !== 'checkout.session.expired') {
    return session.status === 'complete' && subscription ? { orgId, checkoutId: session.id, subscription } : null;
  }
  return session.status === 'expired' && !subscription ? { orgId, checkoutId: session.id } : null;
};

const customerId = (subscription: Stripe.Subscription) =>
  typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;

// optional: a portal set up for our plans (ours/README.md); Stripe's default
// portal settings are used otherwise
const portalConfiguration = () =>
  process.env.OURS_STRIPE_PORTAL_CONFIGURATION ? { configuration: process.env.OURS_STRIPE_PORTAL_CONFIGURATION } : {};

// Checkout's language follows our locale setting (en-GB by default)
const checkoutLocale = (): Stripe.Checkout.SessionCreateParams.Locale => {
  const locale = pricingDisplay().locale;
  return (locale === 'en-GB' ? 'en-GB' : 'auto') as Stripe.Checkout.SessionCreateParams.Locale;
};
