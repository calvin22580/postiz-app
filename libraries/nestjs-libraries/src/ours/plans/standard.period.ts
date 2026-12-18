// OURS (2026-12-17): Standard access is a paid invoice interval. Reading
// the clock never creates a billing decision, a trial or another interval.
import { SCHEDULER_STANDARD } from './scheduler.plans';
import { schedulerTestMode } from './plans.config';

export type StandardRow = {
  hostedScope?: string | null;
  plan: string;
  paymentProvider?: string;
  externalId?: string | null;
  standardPeriodRequired?: boolean | null;
  standardPaidFrom?: Date | null;
  standardPaidThrough?: Date | null;
};

export const paymentNeeded = 'Payment for the current period hasn’t been confirmed. New scheduling and channel connections are paused. Check Plan and usage.';

// OURS (2026-12-17): old Stripe Standard rows have no marker. Only
// an explicit four-plan purchase in its own sandbox may omit proof.
// A cancellation changes the key to trial but keeps the marker and dates.
export function needsStandardPeriod(row: StandardRow) {
  if (row.paymentProvider !== 'stripe') return false;
  if (row.standardPaidFrom || row.standardPaidThrough) return true;
  if (row.plan !== SCHEDULER_STANDARD.key) return row.standardPeriodRequired != null;
  const sandbox = row.standardPeriodRequired === false && row.externalId && schedulerTestMode();
  return !sandbox;
}

export type StandardReservation = {
  externalId: string;
  standardPaidFrom: Date;
  standardPaidThrough: Date;
};

// A fresh provider decision must agree with any surviving boundary.
// Only a complete stored period can advance to a later renewal.
export function acceptsStandardPeriod(row: StandardRow, proof: Omit<StandardReservation, 'externalId'>) {
  const { standardPaidFrom: from, standardPaidThrough: through } = row;
  if (from && through && proof.standardPaidThrough > through) return true;
  return (!from || +from === +proof.standardPaidFrom) && (!through || +through === +proof.standardPaidThrough);
}

export const paidNow = (row: StandardRow, now: Date) =>
  row.paymentProvider === 'stripe' && row.plan === SCHEDULER_STANDARD.key && !!row.externalId &&
  !!row.standardPaidFrom && row.standardPaidFrom <= now &&
  !!row.standardPaidThrough && now < row.standardPaidThrough;
