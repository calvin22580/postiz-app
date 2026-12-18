// The old fictional provider is isolated from the direct Stripe adapter.
import type Stripe from 'stripe';
import { ownerAccess, withOwnerAccess, type OwnerAccess } from './owner.access';
export * from './owner.access';

type Offline = Omit<OwnerAccess, 'stripe'> & {
  signingSecret: string;
  checkout: (params: Stripe.Checkout.SessionCreateParams, key: string) => Promise<Stripe.Checkout.Session>;
  lookupCheckout?: (reservationId: string) => Promise<{ account: string; pages: Stripe.Checkout.Session[] }>;
  invoice?: (invoiceId: string) => Promise<Stripe.Invoice>;
  charge?: (paymentId: string) => Promise<Stripe.Charge>;
  refund?: (paymentId: string, key: string) => Promise<void>;
  subscription: (id: string) => Promise<Stripe.Subscription>;
  customer: (id: string) => Promise<Stripe.Customer>;
};

export function ownerFixture() {
  const access = ownerAccess();
  return access && !access.stripe && 'checkout' in access ? access as Offline : undefined;
}

export function withOwnerFixture<T>(offline: Offline, run: () => Promise<T>) {
  if (!/^whsec_fixture_[a-f0-9]{64}$/.test(offline.signingSecret)) return withOwnerAccess(undefined, run);
  return withOwnerAccess(offline, run);
}
