// OURS (2026-12-17): offline owner checkout. No controller or Stripe client.
import { createHash } from 'node:crypto';
import type Stripe from 'stripe';
import { HostedPilot } from './hosted.pilot';
import { ownerFixture, ownerSession, readyForSale, OWNER_ACCOUNT, OWNER_PRICE, OWNER_SCOPE } from './owner.fixture';
import { SCHEDULER_STANDARD } from './scheduler.plans';

export const digest = (id: string) => createHash('sha256').update(id).digest('hex');
export const customerFor = (id: string) => 'cus_fixture_' + digest(id);
const plan = SCHEDULER_STANDARD.key;
const origin = 'https://app.example.invalid';
type Target = { organizationId: string; ownerId: string; reservationId: string };

export function matchesPage(page: Stripe.Checkout.Session, target: Target) {
  const { organizationId, ownerId, reservationId } = target;
  return page.object === 'checkout.session' && page.livemode === false && /^cs_fixture_[a-zA-Z0-9]+$/.test(page.id) &&
    page.mode === 'subscription' && page.currency === 'usd' && page.customer === customerFor(reservationId) &&
    page.client_reference_id === organizationId && page.metadata?.organizationId === organizationId &&
    page.metadata.ownerId === ownerId && page.metadata.plan === plan && page.metadata.reservationId === reservationId &&
    page.metadata.standardCustomer === page.customer;
}

type Offline = NonNullable<ReturnType<typeof ownerFixture>>;
async function bind(offline: Offline, target: Target, page: Stripe.Checkout.Session, auth: string, created = false) {
  if (ownerFixture() !== offline || !matchesPage(page, target)) return null;
  const { organizationId, ownerId, reservationId } = target;
  const open = (page.status === 'open' || (created && page.status === undefined)) && !page.subscription && !page.invoice &&
    page.url === 'https://checkout.example.invalid/' + page.id;
  const expired = page.status === 'expired' && page.payment_status === 'unpaid' && !page.subscription && !page.invoice;
  // A recovered completion only restores the binding. The signed event
  // still has to establish the subscription and its payment.
  if (!open && !expired && page.status !== 'complete') return null;
  return offline.db.$transaction(async tx => {
    const where = { organizationId, hostedScope: OWNER_SCOPE };
    const row = await tx.oursPlanSubscription.update({ where, data: { updatedAt: new Date() } });
    if (row.closedAt || row.closingBy || row.closingUntil || row.billingRevision !== 0 ||
        !await ownerSession(tx, target, auth) || ownerFixture() !== offline) return null;
    const sessionDigest = digest(page.id);
    const bound = await tx.oursCheckoutReservation.updateMany({
      where: { ...where, paymentProvider: 'stripe', id: reservationId, externalId: null, sandboxAccount: null,
        OR: [{ sessionDigest: null }, { sessionDigest }], outcome: null, settledAt: null,
        hostedPilot: { ownerId, reservationId, planId: row.id, approvedUntil: null } },
      data: { sessionDigest, ...(expired && { outcome: 'expired', settledAt: new Date() }) },
    });
    // Keep the digest for reconciliation even when the Page was revoked
    // after reservation. Only release a payable URL under a current grant.
    if (bound.count !== 1 || !open) return null;
    const approval = await readyForSale(tx, target);
    return approval && await tx.oursCheckoutReservation.count({
      where: { ...where, id: reservationId, ownerGrantId: approval.ownerGrantId },
    }) ? page.url : null;
  });
}

export async function ownerCheckout(organizationId: string, ownerId: string, revision: number, auth: string) {
  const offline = ownerFixture();
  if (!offline) return null;
  const pilot = new HostedPilot(offline.db, digest);
  const reservationId = await pilot.reserve({
    organizationId, ownerId, environment: 'owner-fixture', account: OWNER_ACCOUNT, planKey: plan, revision, auth,
  });
  if (!reservationId || ownerFixture() !== offline) return null;

  const customer = customerFor(reservationId);
  const metadata = { organizationId, ownerId, plan, reservationId, standardCustomer: customer };
  const page = await offline.checkout({
    mode: 'subscription', customer, currency: 'usd', client_reference_id: organizationId,
    metadata, subscription_data: { metadata }, line_items: [{ price: OWNER_PRICE, quantity: 1 }],
    success_url: origin + '/plan?checkout=success', cancel_url: origin + '/plan?checkout=cancelled',
  }, reservationId);
  return bind(offline, { organizationId, ownerId, reservationId }, page, auth, true);
}

// Never reissue a create, even after an empty or ambiguous lookup.
export async function recoverOwnerCheckout(organizationId: string, ownerId: string, auth: string) {
  const offline = ownerFixture();
  if (!offline?.lookupCheckout) return null;
  const pilot = await offline.db.$transaction(async tx => {
    if (!await ownerSession(tx, { organizationId, ownerId }, auth)) return null;
    return tx.oursHostedPilot.findUnique({
      where: { organizationId, ownerId, hostedScope: OWNER_SCOPE, approvedUntil: null,
        pages: { some: { sandboxAccount: null, settledAt: null, externalId: null, paymentProvider: 'stripe' } } },
    });
  });
  if (!pilot?.reservationId || ownerFixture() !== offline) return null;
  const { reservationId } = pilot;
  const result = await offline.lookupCheckout(reservationId);
  if (result.account !== OWNER_ACCOUNT || result.pages.length !== 1) return null;
  return bind(offline, { organizationId, ownerId, reservationId }, result.pages[0], auth);
}
