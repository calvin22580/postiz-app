import type { OursOwnerPayment, Prisma } from '@prisma/client';

export type PaymentKey = Pick<OursOwnerPayment, 'organizationId' | 'ownerId' | 'hostedScope' |
  'reservationId' | 'externalId' | 'customerId' | 'invoiceId' | 'paymentId'>;

type Tx = Prisma.TransactionClient;
type NoticeKey = Omit<PaymentKey, 'customerId' | 'invoiceId' | 'externalId'>;
export const disputeKey = ({ organizationId, ownerId, reservationId, hostedScope, paymentId }: NoticeKey) => ({
  organizationId, ownerId, reservationId, hostedScope_paymentId: { hostedScope, paymentId },
});

// Called under the plan lock for both new allocations and early reversals.
// Only attribute an account-level notice once the payment identity is known.
export async function trackPayment(tx: Tx, key: PaymentKey, eventId: string) {
  const { organizationId, hostedScope, ownerId, reservationId, customerId, paymentId } = key;
  const prior = await tx.oursOwnerPayment.findUnique({
    where: { organizationId, hostedScope, ownerId, reservationId, customerId, paymentId },
  });
  if (prior) return prior.invoiceId === key.invoiceId && prior.externalId === key.externalId ? prior : null;
  const notice = await tx.oursOwnerDispute.findUnique({ where: disputeKey(key) });
  return tx.oursOwnerPayment.create({ data: {
    ...key, eventId, disputeId: notice?.disputeId, review: notice ? 'dispute-unverified' : 'unallocated',
  } });
}
