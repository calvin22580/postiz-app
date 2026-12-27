// OURS (2026-12-27): stands in for Autumn while credits.spec.ts runs, because a
// test can't reach it. Loaded into the local backend only:
//   NODE_OPTIONS="--require $PWD/ours/e2e/tests/fixtures/autumn.stand-in.cjs"
// Every business is a paying Standard customer with a saved card, once it has
// been set up without a plan like any new one. What happens
// to a top-up depends on its size, so the test can see each ending:
//   500 credits    the card is declined
//   1,000 credits  charged at once
//   2,500 credits  sent to Stripe's page, and paid a few seconds after that
const API = 'https://api.useautumn.com/v1/';
const DAY = 24 * 60 * 60 * 1000;
const customers = new Map();
const passOn = globalThis.fetch;

const customer = (id) => {
  if (!customers.has(id)) {
    const started = Date.now() - 20 * DAY;
    customers.set(id, {
      started,
      invoices: [{ stripe_id: `in_plan_${id}`, plan_ids: ['standard'], status: 'paid', total: 29, currency: 'gbp', created_at: started, hosted_invoice_url: 'https://invoice.stripe.com/i/test' }],
    });
  }
  return customers.get(id);
};

const read = (id) => {
  const { started, invoices } = customer(id);
  for (const invoice of invoices) if (invoice.paidFrom && Date.now() > invoice.paidFrom) invoice.status = 'paid';
  return {
    id, env: 'sandbox', currency: 'gbp', balances: {}, trials_used: [{ plan_id: 'standard', customer_id: id }],
    subscriptions: [{
      plan_id: 'standard', status: 'active', add_on: false, scope: 'customer', past_due: false, started_at: started,
      canceled_at: null, trial_ends_at: null, current_period_end: started + 31 * DAY,
    }],
    payment_methods: [{ type: 'card', is_default: true, card: { brand: 'visa', last4: '4242' } }],
    invoices,
  };
};

const buy = (id, planId) => {
  const credits = Number(planId.replace('credits_', ''));
  const invoice = {
    id: `inv_${planId}_${Date.now()}`, stripe_id: `in_${planId}_${Date.now()}`, plan_ids: [planId], total: credits / 100, currency: 'gbp', created_at: Date.now(),
    status: 'open', hosted_invoice_url: 'https://invoice.stripe.com/i/test',
  };
  customer(id).invoices.push(invoice);
  // declined, as Autumn's test side answered on 27/12/2026: the unpaid invoice's page to pay on instead
  if (credits === 500) return { customer_id: id, payment_url: invoice.hosted_invoice_url, required_action: { code: 'payment_failed' } };
  if (credits === 2500) {
    invoice.paidFrom = Date.now() + 8000;
    return { customer_id: id, payment_url: 'https://checkout.stripe.com/c/pay/test' };
  }
  invoice.status = 'paid';
  return { customer_id: id, payment_url: null };
};

const answer = (method, body) => {
  if (method === 'customers.get_or_create') return { ...read(body.customer_id), subscriptions: [], trials_used: [] };
  if (method === 'customers.get') return read(body.customer_id);
  if (method === 'billing.attach' && String(body.plan_id).startsWith('credits_')) return buy(body.customer_id, body.plan_id);
  if (method === 'invoices.void') {
    for (const { invoices } of customers.values()) for (const i of invoices) if (i.id === body.invoice_id) i.status = 'void';
    return { invoice: { id: body.invoice_id, status: 'void' } };
  }
  if (method === 'balances.track') return {};
  return null;
};

globalThis.fetch = async (url, init) => {
  if (!String(url).startsWith(API)) return passOn(url, init);
  const reply = answer(String(url).slice(API.length), JSON.parse(init.body));
  return new Response(JSON.stringify(reply ?? { code: 'not_in_the_stand_in' }), { status: reply ? 200 : 400 });
};
