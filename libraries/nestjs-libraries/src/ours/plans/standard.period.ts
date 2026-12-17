// OURS (2026-12-17): Standard access is a paid invoice interval. Reading
// the clock never creates a billing decision, a trial or another interval.
import { SCHEDULER_STANDARD } from './scheduler.plans';
import { standardRequested } from './plans.config';

export type StandardRow = {
  plan: string;
  paymentProvider?: string;
  externalId?: string | null;
  standardPaidFrom?: Date | null;
  standardPaidThrough?: Date | null;
};

export const paymentNeeded = 'Payment for the current period hasn’t been confirmed. New scheduling and channel connections are paused. Check Plan and usage.';

// The four-plan sandbox shares the key, but never writes invoice dates.
// Keep enforcing recorded boundaries even after switching off checkout.
// Retain dates on an ended subscription so late writes also see the end.
export const needsStandardPeriod = (row: StandardRow) =>
  row.paymentProvider === 'stripe' && (!!row.standardPaidFrom || !!row.standardPaidThrough ||
    (standardRequested() && row.plan === SCHEDULER_STANDARD.key));

export const paidNow = (row: StandardRow, now: Date) =>
  row.paymentProvider === 'stripe' && row.plan === SCHEDULER_STANDARD.key && !!row.externalId &&
  !!row.standardPaidFrom && row.standardPaidFrom <= now &&
  !!row.standardPaidThrough && now < row.standardPaidThrough;
