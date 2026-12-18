// OURS (2026-12-14): fictional Clover subscription reads for offline webhook tests.
import type Stripe from 'stripe';
import { PAID_PLANS, stripeLookupKey } from '@gitroom/nestjs-libraries/ours/plans/plans.config';

export const monthlyPrice = (plan = PAID_PLANS[0], currency = 'gbp') => ({
  id: 'price_' + plan.key, lookup_key: stripeLookupKey(plan.key), unit_amount: plan.monthlyPence, currency,
  active: true, product: 'prod_' + plan.key, type: 'recurring', billing_scheme: 'per_unit', livemode: false,
  recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
}) as Stripe.Price;

export const paidSubscription = (
  over: Record<string, unknown> = {},
  plan = PAID_PLANS[0],
  currency = 'gbp',
  previous?: Stripe.Invoice
): Stripe.Subscription => {
  const id = String(over.id ?? 'sub_1');
  const amount = plan.monthlyPence!;
  const invoice = 'in_' + plan.key;
  const customer = 'cus_1';
  const price = monthlyPrice(plan, currency);
  const start = Math.floor(Date.now() / 1000) - 3600;
  const period = previous?.lines.data[0].period ?? { start, end: start + 30 * 86400 };
  const line = (value: number, priceId: string, credited?: Stripe.InvoiceLineItem) => ({
    id: 'il_' + priceId + '_' + invoice, invoice, currency, amount: value, quantity: 1, period, livemode: false,
    parent: {
      type: 'subscription_item_details',
      subscription_item_details: {
        subscription: id, subscription_item: 'si_1', proration: !!previous,
        ...(credited && { proration_details: { credited_items: {
          invoice: previous!.id, invoice_line_items: [credited.id],
        } } }),
      },
    },
    pricing: { type: 'price_details', price_details: { price: priceId } },
  });
  const lines = [line(amount, price.id)];
  if (previous) {
    const debit = previous.lines.data.find((l) => l.amount > 0)!;
    lines.unshift(line(-debit.amount, String(debit.pricing!.price_details!.price), debit));
  }
  const paid = lines.reduce((sum, l) => sum + l.amount, 0);
  return {
    id, object: 'subscription', status: 'active', customer, currency, livemode: false,
    metadata: { organizationId: 'org-1', plan: plan.key },
    items: { has_more: false, data: [{
      id: 'si_1', subscription: id, price, quantity: 1, current_period_start: period.start, current_period_end: period.end,
    }] },
    latest_invoice: {
      id: invoice, customer, currency, livemode: false, status: 'paid',
      billing_reason: previous ? 'subscription_update' : 'subscription_create',
      parent: { type: 'subscription_details', subscription_details: { subscription: id } },
      amount_due: paid, amount_paid: paid, amount_remaining: 0,
      lines: { data: lines, has_more: false },
      payments: { has_more: false, data: [{
        invoice, currency, status: 'paid', amount_paid: paid, livemode: false,
        payment: { type: 'payment_intent', payment_intent: 'pi_' + plan.key },
      }] },
    },
    ...over,
  } as unknown as Stripe.Subscription;
};
