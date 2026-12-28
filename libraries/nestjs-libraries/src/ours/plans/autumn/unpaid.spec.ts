// OURS (2026-12-28): cancelling a plan whose first payment, or one for a year,
// didn't go through. A fake Autumn that keeps its invoices, no network or credentials.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { autumnPlan, autumnStopped } from './access';
import { AutumnRepository } from './autumn.repository';
import { AutumnCustomers } from './customers';
import { AutumnNotices } from './notices';
import { AutumnSubscription } from './subscription';

vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));

const org = 'org-1';
const day = 86_400_000;
const now = Date.UTC(2026, 11, 28, 12);
const at = (ms: number) => new Date(ms);
const trialEnd = now - 2 * day;
const month = trialEnd + 31 * day;
const yearEnd = Date.UTC(2027, 11, 26, 12);

type FakeInvoice = { id: string; stripe_id: string; plan_ids: string[]; status: string; total: number; currency: string; created_at: number; hosted_invoice_url: null };
const invoice = (over: Partial<FakeInvoice> = {}): FakeInvoice => ({
  id: 'inv_1', stripe_id: 'in_1', plan_ids: ['standard'], status: 'open', total: 29, currency: 'gbp', created_at: trialEnd, hosted_invoice_url: null, ...over });

// Autumn and Stripe together: voiding an invoice makes the plan active again, as
// Stripe does, and one that has been paid can't be voided.
function setup({ plan = {}, invoices = [invoice()], row = {} }: { plan?: Record<string, unknown>; invoices?: FakeInvoice[]; row?: Record<string, unknown> } = {}) {
  const sub: Record<string, any> = {
    id: 'cus_prod_1', plan_id: 'standard', status: 'active', add_on: false, scope: 'customer', past_due: true, canceled_at: null, started_at: trialEnd - 7 * day,
    trial_ends_at: null, current_period_end: month, ...plan };
  const did: string[] = [];
  const autumn = { sub, invoices, did, voids: true as boolean, beforeVoid: () => undefined as void, subs: [sub], quote: {} as Record<string, unknown>, sent: [] as Record<string, unknown>[] };
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: { body: string }) => {
    const method = String(url).split('/v1/')[1];
    const body = JSON.parse(options.body);
    const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (method === 'customers.get') {
      return reply({ id: org, env: 'sandbox', currency: 'gbp', subscriptions: autumn.subs.map((s) => ({ ...s })), balances: {}, trials_used: [], payment_methods: [], invoices: autumn.invoices });
    }
    if (method === 'invoices.void') {
      autumn.beforeVoid();
      const found = autumn.invoices.find((i) => i.id === body.invoice_id)!;
      if (!autumn.voids || found.status !== 'open') return reply({ code: 'invalid_request' }, 400);
      did.push(`void ${found.stripe_id}`);
      found.status = 'void';
      sub.past_due = autumn.invoices.some((i) => i.status === 'open');
      return reply({ invoice: { id: found.id, status: 'void' } });
    }
    if (body.cancel_action === 'cancel_immediately') {
      autumn.sent.push({ method, ...body });
      if (!autumn.subs.some((s) => s.id === body.subscription_id)) return reply({ code: 'cus_product_not_found' }, 404);
      // as Autumn does: without "none" the rest of the period is given back
      if (method === 'billing.preview_update') {
        const back = body.proration_behavior === 'none' ? 0 : -28.12;
        return reply({ customer_id: org, total: back, line_items: back ? [{ total: back }] : [], immediate_invoice: { type: back ? 'credit' : 'none' }, ...autumn.quote });
      }
      did.push(body.proration_behavior === 'none' ? 'end' : 'end with money back');
      autumn.subs = [];
      return reply({ customer_id: org, payment_url: null });
    }
    did.push(`${method} ${body.cancel_action}`);
    sub.canceled_at = body.cancel_action === 'uncancel' ? null : now;
    return reply({ customer_id: org });
  }));
  const held = { row: { organizationId: org, state: 'ready', status: 'past_due', ending: false, planId: 'standard', nextPlanId: null, nextStartsAt: null,
    movedAt: null, planStartedAt: at(sub.started_at), trialEndsAt: at(trialEnd), periodEnd: at(month), syncedAt: null, reminderFrom: null, reminderAt: null,
    earlyReminderFor: null, paidPlanId: null, paidFrom: null, refundAskedAt: null, carriedTrialEndsAt: null, balances: {}, currency: 'gbp', createdAt: at(trialEnd - 7 * day), ...row } as Record<string, any> };
  const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? +a === +b : a === b);
  const repository = new AutumnRepository({ model: { oursAutumnCustomer: {
    findUnique: vi.fn(async () => ({ ...held.row })),
    updateMany: vi.fn(async ({ where, data }: { where: object; data: object }) => {
      if (!Object.entries(where).every(([key, value]) => value === undefined || same(held.row[key], value))) return { count: 0 };
      held.row = { ...held.row, ...data };
      return { count: 1 };
    }),
  } } } as never, {} as never, {} as never, {} as never, {} as never);
  vi.spyOn(repository, 'closure').mockResolvedValue(null);
  vi.spyOn(repository, 'fenceChange').mockResolvedValue(at(now + 120_000));
  vi.spyOn(repository, 'clearChange').mockResolvedValue(undefined);
  vi.spyOn(repository, 'reversalHold').mockResolvedValue(false);
  vi.spyOn(repository, 'refundedInvoices').mockResolvedValue([]);
  vi.spyOn(repository, 'askedBack').mockImplementation(async () => did.filter((d) => d.startsWith('note refund-asked')).map((d) => (d.endsWith(' -') ? null : d.split(' ')[2])));
  vi.spyOn(repository, 'owner').mockResolvedValue({ name: 'Bakery', email: 'jo@bakery.test' });
  // support's entries, as the app keeps them
  const entries: { kind: string; reference: string; invoiceId?: string; open: boolean }[] = [];
  const plans = {
    noteReview: vi.fn(async (_provider: string, note: { kind: string; reference: string; invoiceId?: string }) => {
      if (entries.some((e) => e.kind === note.kind && e.reference === note.reference)) return;
      entries.push({ ...note, open: true });
      did.push(`note ${note.kind} ${note.invoiceId ?? '-'}`);
    }),
    resolveReview: vi.fn(async (_provider: string, _org: string, kind: string, reference: string, _reason: string, _resolution: string) => {
      const entry = entries.find((e) => e.kind === kind && e.reference === reference && e.open);
      if (entry) entry.open = false;
      did.push(`close ${kind} ${reference}`);
    }),
  };
  vi.spyOn(repository, 'cancelledUnpaid').mockImplementation((async () => entries.filter((e) => e.open && e.kind === 'cancelled-unpaid')) as never);
  const emails = { sendEmailSync: vi.fn().mockResolvedValue(true), sendEmail: vi.fn().mockResolvedValue(true) };
  const notices = new AutumnNotices(repository, { inAppNotification: vi.fn().mockResolvedValue(undefined) } as never, emails as never);
  const told: { subject: string; lines: string[] }[] = [];
  vi.spyOn(notices as unknown as { email: (id: string, notice: never) => Promise<void> }, 'email').mockImplementation(async (_id, notice) => void told.push(notice));
  const customers = new AutumnCustomers(repository, {} as never, notices, plans as never);
  return { autumn, did, entries, held, plans, told, customers, repository, subscription: new AutumnSubscription(repository, customers, plans as never, notices) };
}

const over = 'New scheduling and channel connections are paused. We’ll still try to publish posts you’ve already scheduled unless you cancel them.';

beforeEach(() => {
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.stubEnv('OURS_BIGGER_PLANS', 'true');
  vi.stubEnv('OURS_TRIAL_ONLY', '');
  vi.stubEnv('OURS_VAT_REGISTERED', '');
  vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_test_fake');
  vi.stubEnv('JWT_SECRET', 'test-secret');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test/');
  vi.useFakeTimers({ now, toFake: ['Date'] });
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('cancelling when the first payment didn’t go through', () => {
  it('voids that payment, ends the plan in Stripe with nothing given back, and lets them choose again', async () => {
    const { did, held, told, autumn, plans, subscription } = setup();
    expect(await subscription.cancel(org, true, true)).toMatchObject({ status: 'none', over: false, endsNow: false, refundUntil: null, refundBy: null });
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'billing.update cancel_end_of_cycle', 'end', `close cancelled-unpaid unpaid_${org}_in_1`]);
    // asked what it would do first; both name that one subscription, and that nothing goes back
    const change = { customer_id: org, plan_id: 'standard', subscription_id: 'cus_prod_1', cancel_action: 'cancel_immediately', proration_behavior: 'none' };
    expect(autumn.sent).toEqual([{ method: 'billing.preview_update', ...change }, { method: 'billing.update', ...change }]);
    expect(plans.resolveReview).toHaveBeenCalledWith('autumn', org, 'cancelled-unpaid', `unpaid_${org}_in_1`, 'nothing-paid', 'plan-ended');
    expect(held.row).toMatchObject({ status: 'none' });
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  // anything but nothing: Autumn would credit, charge or invoice something
  it.each([[{ total: -28.12 }], [{ total: 5 }], [{ line_items: [{ total: 0 }] }], [{ immediate_invoice: { type: 'credit' } }], [{ total: undefined }]])(
    'leaves ending it to a person when Autumn quotes %j', async (quote) => {
      const { did, autumn, plans, subscription } = setup();
      autumn.quote = quote;
      expect(await subscription.cancel(org, true, true)).toMatchObject({ status: 'canceling', over: true });
      expect(did).not.toContain('end');
      // asked without the setting that gives nothing back, every quote would be one of these
      expect(autumn.sent[0]).toMatchObject({ method: 'billing.preview_update', proration_behavior: 'none' });
      expect(autumn.sent.some((sent) => sent.method === 'billing.update')).toBe(false);
      expect(plans.resolveReview).not.toHaveBeenCalled();
    });

  it('ends it at a later read when it couldn’t be ended at once', async () => {
    const { did, held, autumn, told, customers, subscription } = setup();
    autumn.quote = { total: 1 };
    await subscription.cancel(org, true, true);
    autumn.quote = {};
    vi.setSystemTime(now + 60_000);
    await customers.sync(org);
    expect(did.filter((d) => d === 'end')).toHaveLength(1);
    expect(held.row).toMatchObject({ status: 'none' });
    expect(told).toHaveLength(1);
  });

  // another process ended it and they bought it again, between our look and our question, or our question and our change
  it.each(['billing.preview_update', 'billing.update'])('never ends the same plan bought again just before %s', async (moment) => {
    const { did, held, autumn, subscription } = setup();
    autumn.quote = { total: 1 };
    await subscription.cancel(org, true, true);
    autumn.quote = {};
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: { body: string }) => {
      if (String(url).endsWith(moment)) autumn.subs = [{ ...autumn.sub, id: 'cus_prod_2', started_at: now + 30_000, canceled_at: null }];
      return real(url, options as never);
    }));
    vi.setSystemTime(now + 60_000);
    await subscription.overview(org, true);
    expect(autumn.sent.some((sent) => sent.method === moment && sent.subscription_id === 'cus_prod_1')).toBe(true);
    expect(did).not.toContain('end');
    expect(autumn.subs[0].id).toBe('cus_prod_2');
    // and the next read has the new one, with nothing of the old one's
    vi.setSystemTime(now + 120_000);
    await subscription.overview(org, true);
    expect(held.row).toMatchObject({ status: 'active', refundAskedAt: null });
  });

  it('leaves it to a person when support’s invoice isn’t void, though an older one is', async () => {
    const { did, autumn, entries, customers } = setup({ plan: { past_due: false, canceled_at: now },
      invoices: [invoice({ id: 'inv_0', stripe_id: 'in_0', status: 'void', created_at: trialEnd - day }), invoice({ status: 'paid', created_at: trialEnd - 8 * day })],
      row: { status: 'canceling', ending: true, paidFrom: null, refundAskedAt: at(now) } });
    entries.push({ kind: 'cancelled-unpaid', reference: `unpaid_${org}_in_1`, invoiceId: 'in_1', open: true });
    await customers.sync(org);
    expect(autumn.sent).toEqual([]);
    expect(did).toEqual([]);
  });

  it('leaves it to a person once they have closed the entry', async () => {
    const { autumn, entries, customers, subscription } = setup();
    autumn.quote = { total: 1 };
    await subscription.cancel(org, true, true);
    autumn.quote = {};
    autumn.sent.length = 0;
    entries[0].open = false;
    vi.setSystemTime(now + 60_000);
    await customers.sync(org);
    expect(autumn.sent).toEqual([]);
  });

  // read as still set to end before the other one ended it, and saved after
  it('stays ended when two reads end it together', async () => {
    const { held, autumn, customers, subscription } = setup();
    autumn.quote = { total: 1 };
    await subscription.cancel(org, true, true);
    expect(held.row.nextAttemptAt).toEqual(at(now + 5 * 60_000));
    autumn.quote = {};
    vi.setSystemTime(now + 60_000);
    await Promise.all([customers.sync(org), customers.sync(org)]);
    expect(autumn.subs).toEqual([]);
    expect(held.row).toMatchObject({ status: 'none' });
  });

  // another request ended the first one, and they bought a bigger one before it was read again
  it('never ends another plan bought since, or counts it as cancelled', async () => {
    const { did, held, autumn, customers } = setup({ row: { ending: false, refundAskedAt: at(now - 60_000), planStartedAt: at(trialEnd - 7 * day) },
      plan: { id: 'cus_prod_2', plan_id: 'team_month', past_due: false, started_at: now - 30_000, current_period_end: now + 31 * day }, invoices: [invoice({ status: 'void' })] });
    vi.mocked(customers['repository'].cancelledUnpaid).mockResolvedValue([{ reference: `unpaid_${org}_in_1`, invoiceId: 'in_1' }] as never);
    await customers.sync(org);
    expect([did, autumn.sent]).toEqual([[], []]);
    expect(held.row).toMatchObject({ planId: 'team_month', status: 'active', ending: false, refundAskedAt: null });
  });

  it('leaves the entry open when Autumn lists no plan for a moment', async () => {
    const { did, entries, autumn, customers, subscription } = setup();
    autumn.quote = { total: 1 };
    await subscription.cancel(org, true, true);
    const [sub] = autumn.subs;
    // the plan is listed, also when its payment is, then gone as it is looked at again, then back
    autumn.quote = {};
    const real = globalThis.fetch;
    let reads = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: { body: string }) => {
      if (String(url).endsWith('customers.get') && ++reads < 5) autumn.subs = reads === 3 ? [] : [sub];
      return real(url, options as never);
    }));
    vi.setSystemTime(now + 60_000);
    await customers.sync(org);
    expect([entries.map((e) => e.open), did.includes('end')]).toEqual([[true], false]);
    vi.setSystemTime(now + 120_000);
    await customers.sync(org);
    expect(did.slice(-2)).toEqual(['end', `close cancelled-unpaid unpaid_${org}_in_1`]);
  });

  it('leaves it to a person when support was told of a payment that can’t be found', async () => {
    const { did, entries, autumn, customers, subscription } = setup();
    autumn.quote = { total: 1 };
    await subscription.cancel(org, true, true);
    autumn.quote = {};
    entries.push({ kind: 'cancelled-unpaid', reference: `unpaid_${org}_in_9`, invoiceId: 'in_9', open: true });
    vi.setSystemTime(now + 60_000);
    await customers.sync(org);
    expect(did).not.toContain('end');
  });

  it('ends a booked move whose first year was declined, cancelled before we had seen the move', async () => {
    const began = trialEnd - 365 * day;
    const { did, held, told, subscription } = setup({ plan: { plan_id: 'standard_year', current_period_end: yearEnd, started_at: trialEnd },
      invoices: [invoice({ plan_ids: ['standard_year'], total: 278 }), invoice({ id: 'inv_0', stripe_id: 'in_0', plan_ids: ['team_year'], status: 'paid', total: 374, created_at: began })],
      row: { status: 'active', planId: 'team_year', nextPlanId: 'standard_year', nextStartsAt: at(trialEnd), planStartedAt: at(began), trialEndsAt: null, paidFrom: at(began), periodEnd: at(trialEnd) } });
    expect(await subscription.cancel(org, true)).toMatchObject({ status: 'none', over: false, refundUntil: null });
    expect(did).toContain('end');
    expect(held.row).toMatchObject({ status: 'none' });
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  it('says the plan is gone to a request that finds another one has just ended it', async () => {
    const { autumn, subscription } = setup();
    autumn.quote = { total: 1 };
    await subscription.cancel(org, true, true);
    autumn.quote = {};
    vi.setSystemTime(now + 60_000);
    const real = globalThis.fetch;
    let first = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: { body: string }) => {
      const reply = await real(url, options as never);
      // this one has read the plan; the other now does all of it
      if (first) {
        first = false;
        await subscription['customers'].sync(org);
      }
      return reply;
    }));
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'none', over: false, endsNow: false, invoices: [{ status: 'void' }] });
  });

  it('ends one they had moved to, which Autumn started later than the first', async () => {
    const moved = trialEnd - 2 * 365 * day;
    const { did, held, subscription } = setup({
      plan: { plan_id: 'standard_year', started_at: moved + 40 * day, current_period_end: yearEnd }, invoices: [invoice({ plan_ids: ['standard_year'], total: 278 })],
      row: { planId: 'standard_year', planStartedAt: at(moved), movedAt: at(moved + 40 * day), trialEndsAt: at(moved + 7 * day), periodEnd: at(yearEnd), paidFrom: at(moved + 40 * day) } });
    expect(await subscription.cancel(org, true, true)).toMatchObject({ status: 'none' });
    expect(did).toContain('end');
    expect(held.row).toMatchObject({ status: 'none' });
  });

  it('counts the plan as over until it is ended, and by a person if need be', async () => {
    const { did, held, told, autumn, subscription } = setup();
    autumn.quote = { total: 1 };
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'past_due', endsNow: true, over: false, refundUntil: null });
    expect(await subscription.cancel(org, true, true)).toMatchObject({ status: 'canceling', endsNow: false, over: true, refundUntil: null, refundBy: null });
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'billing.update cancel_end_of_cycle']);
    expect(autumn.invoices[0].status).toBe('void');
    expect(held.row).toMatchObject({ refundAskedAt: at(now), paidFrom: null });
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ subject: 'Your Standard plan has ended', lines: [
      'You cancelled your Standard plan on 28/12/2026 at 12:00. It ended then.', 'Your last payment didn’t go through, and you won’t be charged.', over] });
    // Stripe reads it as active again: still over, with no new work, and no 14 days start
    vi.setSystemTime(now + day);
    expect(await subscription.overview(org, true)).toMatchObject({ over: true, refundUntil: null, refundBy: null });
    expect(held.row).toMatchObject({ status: 'canceling', paidFrom: null });
    const { row, status } = autumnPlan(held.row as never, at(now + day));
    expect(status).toBe('ended');
    expect(autumnStopped(row.billedBy)).toBe('You’ve cancelled, and your plan has ended, so new work is paused. Please get in touch if you’d like to start again.');
    expect(told).toHaveLength(1);
    // nor can it be cancelled, kept or paid for again
    const ended = { status: 409, response: 'Your plan has already ended. Refresh this page to see it.' };
    await expect(subscription.resume(org, true)).rejects.toMatchObject(ended);
    await expect(subscription.portal(org, true)).rejects.toMatchObject(ended);
    await expect(subscription.refund(org, true)).rejects.toMatchObject({ status: 409 });
    expect(did).toHaveLength(3);
  });

  it('refunds it in full when it went through at that same moment', async () => {
    const { did, held, told, autumn, subscription } = setup();
    autumn.beforeVoid = () => {
      autumn.invoices[0].status = 'paid';
      autumn.sub.past_due = false;
    };
    expect(await subscription.cancel(org, true, true)).toMatchObject({ status: 'canceling', over: true, refundBy: '2027-01-11' });
    expect(did).toEqual(['note cancelled-unpaid in_1', 'note refund-asked in_1', 'billing.update cancel_end_of_cycle']);
    // it was paid, so a person refunds it and ends the plan
    expect(autumn.sent).toEqual([]);
    expect(held.row).toMatchObject({ refundAskedAt: at(now), paidFrom: at(now) });
    expect(told).toHaveLength(1);
    expect(told[0].lines[1]).toContain('We’ll refund your £29 payment in full to the card you paid with, by 11/01/2027.');
  });

  it('leaves one to support whose renewal was stopped by a dispute, not by them', async () => {
    const { did, told, held, repository, customers } = setup({ plan: { canceled_at: now } });
    vi.mocked(repository.reversalHold).mockResolvedValue(true);
    await customers.sync(org);
    expect([did, held.row.refundAskedAt]).toEqual([[], null]);
    // the email there already was: it won’t renew, and that month may still be taken
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has been cancelled']);
    // also when that was closed after it stopped the renewal: a dispute we won doesn’t make it theirs
    expect(repository.reversalHold).toHaveBeenLastCalledWith(org, at(trialEnd - 7 * day), at(now));
  });

  it('ends a new plan that was cancelled on Stripe’s page before we had seen it, also when two reads see it together', async () => {
    const { did, told, held, customers } = setup({ plan: { canceled_at: now },
      row: { status: 'none', planStartedAt: at(trialEnd - 60 * day), trialEndsAt: null, refundAskedAt: at(trialEnd - 50 * day), paidFrom: at(trialEnd - 55 * day) } });
    await Promise.all([customers.sync(org), customers.sync(org)]);
    expect(did.filter((d) => d.startsWith('void'))).toEqual(['void in_1']);
    expect(held.row).toMatchObject({ status: 'none', planStartedAt: at(trialEnd - 7 * day) });
    // one email, and it doesn’t say we may still take it
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  const before = { status: 'none', planStartedAt: at(trialEnd - 60 * day), trialEndsAt: null, refundAskedAt: at(trialEnd - 50 * day), paidFrom: at(trialEnd - 55 * day) };
  it('tries such a plan again in five minutes when Autumn can’t be reached halfway', async () => {
    const { did, held, customers } = setup({ plan: { canceled_at: now }, row: before });
    const real = globalThis.fetch;
    let reads = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: never) => (++reads === 2 ? Promise.reject(new Error('down')) : real(url, options))));
    await expect(customers.sync(org)).rejects.toThrow();
    expect(held.row).toMatchObject({ status: 'past_due', refundAskedAt: null, nextAttemptAt: at(now + 5 * 60_000) });
    vi.setSystemTime(now + 5 * 60_000);
    await customers.sync(org);
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'end', `close cancelled-unpaid unpaid_${org}_in_1`]);
  });

  it('tells them only once about such a plan when another read ends it in between', async () => {
    const { told, customers } = setup({ plan: { canceled_at: now }, row: before });
    const real = globalThis.fetch;
    let reads = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: never) => {
      if (++reads === 2) await customers.sync(org);
      return real(url, options);
    }));
    await customers.sync(org);
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  it('still tells them about such a plan when it is left to support, and looks again within the hour', async () => {
    const { did, held, told, repository, customers } = setup({ plan: { canceled_at: now }, row: before });
    vi.mocked(repository.reversalHold).mockResolvedValue(true);
    await customers.sync(org);
    expect([did, told.length]).toEqual([[], 1]);
    expect(held.row.nextAttemptAt).toEqual(at(now + 60 * 60_000));
  });

  it('leaves such a plan alone when a newer read says they kept it', async () => {
    const { did, held, repository, customers } = setup({ plan: { canceled_at: now }, row: before });
    const save = repository.save.bind(repository);
    vi.spyOn(repository, 'save').mockImplementationOnce(async (...args) => {
      held.row = { ...held.row, status: 'past_due', ending: false, planStartedAt: at(trialEnd - 7 * day), refundAskedAt: null, paidFrom: null, syncedAt: at(now + 1000) };
      return save(...args);
    });
    await customers.sync(org);
    expect(did).toEqual([]);
    expect(held.row).toMatchObject({ ending: false, refundAskedAt: null });
  });

  it('doesn’t show the voided payment as due, also when they cancelled on Stripe’s page', async () => {
    const { autumn, subscription } = setup({ plan: { canceled_at: now } });
    autumn.quote = { total: 1 };
    expect(await subscription.overview(org, true)).toMatchObject({ over: true, invoices: [{ id: 'in_1', status: 'void' }] });
    // nor when the plan could be ended as well
    const { subscription: another } = setup({ plan: { canceled_at: now } });
    expect(await another.overview(org, true)).toMatchObject({ status: 'none', over: false, invoices: [{ id: 'in_1', status: 'void' }] });
  });

  it('offers a team member who can’t see invoices no refund of a payment that failed', async () => {
    const { subscription } = setup({ row: { paidFrom: at(trialEnd) } });
    expect(await subscription.overview(org, false)).toMatchObject({ status: 'past_due', refundUntil: null });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    expect(await subscription.overview(org, false)).toMatchObject({ current: false, refundUntil: null });
  });

  it('notices a payment that was saved while they cancelled', async () => {
    const { did, held, autumn, subscription } = setup();
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: { body: string }) => {
      const reply = await real(url, options as never);
      // read as unpaid, then paid and saved by Autumn's notice
      if (held.row.status === 'past_due') held.row = { ...held.row, status: 'active', paidFrom: at(now) };
      autumn.invoices = autumn.invoices.map((i) => ({ ...i, status: 'paid' }));
      autumn.sub.past_due = false;
      return reply;
    }));
    await expect(subscription.cancel(org, true, true)).rejects.toMatchObject({ status: 409, response: 'Your plan has changed. Refresh this page to see it.' });
    expect(did).toEqual(['note cancelled-unpaid in_1', `close cancelled-unpaid unpaid_${org}_in_1`]);
    expect(held.row.refundAskedAt).toBeNull();
  });

  it('tells support again when the first try lost to a check that had just read it as paid', async () => {
    const { did, held, plans, subscription } = setup();
    plans.noteReview.mockImplementationOnce(async () => {
      held.row = { ...held.row, paidFrom: at(trialEnd) };
    });
    await expect(subscription.cancel(org, true, true)).rejects.toMatchObject({ status: 409 });
    expect(did).toEqual([`close cancelled-unpaid unpaid_${org}_in_1`]);
    // that entry is closed, so this one needs its own
    expect(await subscription.cancel(org, true, true)).toMatchObject({ status: 'none', refundBy: null });
    expect(plans.noteReview.mock.lastCall![1]).toMatchObject({ kind: 'cancelled-unpaid', reference: `unpaid_${org}_in_1_${trialEnd}` });
  });

  it('changes nothing when it has gone through since they were told it hadn’t', async () => {
    const { did, held, told, autumn, subscription } = setup();
    autumn.invoices[0].status = 'paid';
    autumn.sub.past_due = false;
    await expect(subscription.cancel(org, true, true)).rejects.toMatchObject({ status: 409, response: 'Your plan has changed. Refresh this page to see it.' });
    expect([did, told, held.row.refundAskedAt]).toEqual([[], [], null]);
    // read again, it can be had back in full
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'active', endsNow: false, refundUntil: '2027-01-11' });
  });

  it('counts once when it is asked for twice, and also when support couldn’t be told the first time', async () => {
    const { did, told, plans, subscription, customers, autumn } = setup();
    plans.noteReview.mockRejectedValueOnce(new Error('database'));
    await expect(subscription.cancel(org, true)).rejects.toThrow('database');
    expect(did).toEqual([]);
    await subscription.cancel(org, true);
    await expect(subscription.cancel(org, true)).rejects.toMatchObject({ status: 409 });
    await customers.sync(org);
    expect(did.filter((d) => d.startsWith('void'))).toEqual(['void in_1']);
    expect(told).toHaveLength(1);
    expect(autumn.sub.canceled_at).toBe(now);
  });

  it('promises nothing back while it can’t be voided, and tells them how it ended once it is', async () => {
    const { did, held, told, autumn, customers, subscription } = setup();
    autumn.voids = false;
    expect(await subscription.cancel(org, true)).toMatchObject({ over: true, refundBy: null });
    expect([did.filter((d) => d.includes('refund-asked')), told]).toEqual([[], []]);
    expect(held.row.nextAttemptAt).toEqual(at(now + 5 * 60_000));
    autumn.voids = true;
    for (const minutes of [5, 10]) {
      vi.setSystemTime(now + minutes * 60_000);
      await customers.sync(org);
    }
    expect(autumn.invoices[0].status).toBe('void');
    // when they cancelled, not when it was voided
    expect(told.map((t) => t.lines.slice(0, 2))).toEqual([['You cancelled your Standard plan on 28/12/2026 at 12:00. It ended then.', 'Your last payment didn’t go through, and you won’t be charged.']]);
    expect(held.row.paidFrom).toBeNull();
    expect(did).not.toContain('note refund-asked in_1');
  });

  it('gives it back when it is paid before it could be voided, and tells them once', async () => {
    const { did, told, autumn, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    autumn.invoices[0].status = 'paid';
    autumn.sub.past_due = false;
    for (const minutes of [3, 5, 90]) {
      vi.setSystemTime(now + minutes * 60_000);
      await customers.sync(org);
    }
    expect(did.filter((d) => d.startsWith('note refund-asked'))).toEqual(['note refund-asked in_1']);
    expect(told.map((t) => t.subject)).toEqual(['Your Kanosena Standard plan has ended, and we’re refunding you']);
    expect(await subscription.overview(org, true)).toMatchObject({ over: true, refundBy: '2027-01-11' });
  });

  it.each([['paid', '2027-01-11', 'We’ll refund your £29 payment in full'], ['open', null, 'Your last payment didn’t go through, and you won’t be charged.']])(
    'finishes it when the app stopped halfway and the payment is %s', async (status, refundBy, line) => {
      const { did, told, held, autumn, subscription, customers } = setup();
      // recorded, and then this copy of the app is gone
      Object.assign(held.row, { refundAskedAt: at(now), status: 'past_due' });
      autumn.invoices[0].status = status;
      autumn.sub.past_due = status === 'open';
      vi.setSystemTime(now + 5 * 60_000);
      await customers.sync(org);
      expect(await subscription.overview(org, true)).toMatchObject({ over: true, refundBy });
      expect(did[0]).toBe('billing.update cancel_end_of_cycle');
      expect(told).toHaveLength(1);
      expect(told[0].lines[1]).toContain(line);
    });

  it('promises nothing when it was voided but Autumn’s answers were lost', async () => {
    const { did, told, held, autumn, customers, subscription } = setup();
    const real = globalThis.fetch;
    let down = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: never) => {
      if (down) throw new Error('down');
      const reply = await real(url, options);
      if (String(url).endsWith('invoices.void')) {
        down = true;
        throw new Error('timeout');
      }
      return reply;
    }));
    expect(await subscription.cancel(org, true, true)).toMatchObject({ current: false, over: true, refundBy: null });
    expect(told).toEqual([]);
    down = false;
    vi.setSystemTime(now + 5 * 60_000);
    await customers.sync(org);
    expect(autumn.invoices[0].status).toBe('void');
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
    expect([held.row.paidFrom, did.filter((d) => d.includes('refund-asked'))]).toEqual([null, []]);
  });

  it('doesn’t ask support again for one they have refunded already, and still tells the owner', async () => {
    const { did, told, autumn, repository, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    autumn.invoices[0].status = 'paid';
    autumn.sub.past_due = false;
    vi.mocked(repository.refundedInvoices).mockResolvedValue(['in_1']);
    vi.setSystemTime(now + 5 * 60_000);
    await customers.sync(org);
    await customers.sync(org);
    expect(did).not.toContain('note refund-asked in_1');
    expect(told.map((t) => t.subject)).toEqual(['Your Kanosena Standard plan has ended, and we’re refunding you']);
  });

  it.each([['void', 'Your Standard plan has ended'], ['paid', 'Your Kanosena Standard plan has ended, and we’re refunding you']])(
    'still tells them when support ended it in Stripe before the app had finished, and it is %s', async (status, subject) => {
      const { did, told, held, autumn, customers, subscription } = setup();
      autumn.voids = false;
      await subscription.cancel(org, true, true);
      expect(told).toEqual([]);
      autumn.invoices[0].status = status;
      Object.assign(autumn.sub, { status: 'expired', past_due: false });
      vi.setSystemTime(now + 5 * 60_000);
      await customers.sync(org);
      await customers.sync(org);
      expect(held.row.status).toBe('none');
      expect(told.map((t) => t.subject)).toEqual([subject]);
      expect(did.includes('note refund-asked in_1')).toBe(status === 'paid');
    });

  it('still saves the plan when the invoices can’t be read, and looks again in minutes', async () => {
    const { held, told, autumn, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    autumn.sub.past_due = false; // void after all
    autumn.invoices[0].status = 'void';
    const real = globalThis.fetch;
    let reads = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: never) => (++reads === 2 ? Promise.reject(new Error('down')) : real(url, options))));
    vi.setSystemTime(now + 5 * 60_000);
    await customers.sync(org);
    expect(held.row).toMatchObject({ status: 'canceling', nextAttemptAt: at(now + 10 * 60_000) });
    expect(told).toEqual([]);
    vi.setSystemTime(now + 10 * 60_000);
    await customers.sync(org);
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  it('gives back the next month too, if Stripe was already drawing it up', async () => {
    const start = now - 38 * day - 30 * 60_000;
    const { did, told, autumn, customers, subscription } = setup({ plan: { started_at: start },
      invoices: [invoice({ created_at: now - 31 * day }), invoice({ id: 'inv_2', stripe_id: 'in_2', status: 'draft', created_at: now - 30 * 60_000 })],
      row: { planStartedAt: at(start), trialEndsAt: at(now - 31 * day) } });
    await subscription.cancel(org, true, true);
    autumn.invoices[1].status = 'paid';
    vi.setSystemTime(now + 40 * 60_000);
    await customers.sync(org);
    expect(did.filter((d) => d.startsWith('note refund-asked'))).toEqual(['note refund-asked in_2']);
    expect(told).toHaveLength(2);
  });

  it('says when they cancelled on Stripe’s page, not when we saw it', async () => {
    const { told, customers } = setup({ plan: { canceled_at: now - 2 * day + 60 * 60_000 }, row: { ending: true } });
    await customers.sync(org);
    expect(told.map((t) => t.lines[0])).toEqual(['You cancelled your Standard plan on 26/12/2026 at 13:00. It ended then.']);
  });

  it('never ends the plan from another read while it is still finding out whether they paid', async () => {
    const { did, told, autumn, customers, subscription } = setup();
    const real = globalThis.fetch;
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: never) => {
      if (String(url).endsWith('invoices.void') && !step) {
        step = 1;
        await customers.sync(org);
        expect(did).not.toContain('end');
        step = 2;
        return new Response('{}', { status: 503 });
      }
      // nor can Autumn say what became of it
      if (String(url).endsWith('customers.get') && step === 2) {
        step = 3;
        throw new Error('down');
      }
      return real(url, options);
    }));
    await subscription.cancel(org, true, true);
    expect(step).toBe(3);
    // read again straight after: void, so then it ends, and the owner is told once
    expect(autumn.invoices[0].status).toBe('void');
    expect(did.indexOf('void in_1')).toBeLessThan(did.indexOf('end'));
    expect(did).not.toContain('note refund-asked in_1');
    vi.setSystemTime(now + 60_000);
    await customers.sync(org);
    expect(did.filter((d) => d === 'end')).toHaveLength(1);
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  it('does the same for a plan cancelled on Stripe’s page, once', async () => {
    const { did, told, held, customers } = setup({ plan: { canceled_at: now } });
    await customers.sync(org);
    vi.setSystemTime(now + 60_000);
    await customers.sync(org);
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'end', `close cancelled-unpaid unpaid_${org}_in_1`]);
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
    expect(held.row).toMatchObject({ status: 'none', refundAskedAt: at(now), paidFrom: null });
  });

  it('does the same when it had first been read as paid', async () => {
    const { did, held, subscription } = setup({ row: { status: 'active', paidFrom: at(trialEnd) } });
    expect(await subscription.overview(org, true)).toMatchObject({ endsNow: true, refundUntil: null });
    // a page opened before it failed still says "Cancel for a full refund"
    expect(await subscription.refund(org, true)).toMatchObject({ status: 'none', refundBy: null });
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'billing.update cancel_end_of_cycle', 'end', `close cancelled-unpaid unpaid_${org}_in_1_${trialEnd}`]);
    expect(held.row).toMatchObject({ refundAskedAt: at(now), paidFrom: null });
  });

  it('leaves a plan whose payment is to be refunded to a person, at every read', async () => {
    const { autumn, customers } = setup({ plan: { past_due: false, canceled_at: now }, invoices: [invoice({ status: 'paid' })],
      row: { status: 'canceling', ending: true, paidFrom: at(trialEnd), refundAskedAt: at(now) } });
    await customers.sync(org);
    expect(autumn.sent).toEqual([]);
    // nor one with a payment that isn't void
    const paid = setup({ plan: { past_due: false, canceled_at: now }, invoices: [invoice({ status: 'paid' }), invoice({ id: 'inv_2', stripe_id: 'in_2', status: 'void' })],
      row: { status: 'canceling', ending: true, paidFrom: null, refundAskedAt: at(now) } });
    paid.entries.push({ kind: 'cancelled-unpaid', reference: `unpaid_${org}_in_2`, invoiceId: 'in_2', open: true });
    await paid.customers.sync(org);
    expect(paid.autumn.sent).toEqual([]);
  });

  it('ends the plan only once they can be told, when Autumn’s answers are lost at a later read', async () => {
    const { did, told, held, autumn, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    autumn.voids = true;
    const real = globalThis.fetch;
    let lost = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: never) => {
      // the answer to voiding it, and the read straight after
      if (lost === 1) { lost = 2; throw new Error('down'); }
      const reply = await real(url, options);
      if (!lost && String(url).endsWith('invoices.void')) { lost = 1; throw new Error('timeout'); }
      return reply;
    }));
    vi.setSystemTime(now + 5 * 60_000);
    await customers.sync(org);
    expect([lost, autumn.invoices[0].status, told.length, did.includes('end')]).toEqual([2, 'void', 0, false]);
    expect(+held.row.nextAttemptAt).toBeLessThanOrEqual(now + 65 * 60_000);
    vi.setSystemTime(now + 10 * 60_000);
    await customers.sync(org);
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
    expect(did).toContain('end');
  });

  it('tries again within minutes when the payment couldn’t be voided', async () => {
    const { held, autumn, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    expect(held.row).toMatchObject({ status: 'past_due', ending: true, nextAttemptAt: at(now + 5 * 60_000) });
    // and at most an hour apart, until it is void
    vi.setSystemTime(now + day);
    await customers.sync(org);
    expect(held.row.nextAttemptAt).toEqual(at(now + day + 60 * 60_000));
    autumn.voids = true;
    await customers.sync(org);
    expect(autumn.invoices[0].status).toBe('void');
  });

  it('says the plan has changed when it was paid just before, and closes the entry for support', async () => {
    const { did, held, told, autumn, plans, subscription } = setup();
    plans.noteReview.mockImplementationOnce(async () => {
      held.row = { ...held.row, status: 'active', paidFrom: at(now) };
      autumn.invoices[0].status = 'paid';
    });
    await expect(subscription.cancel(org, true, true)).rejects.toMatchObject({ status: 409, response: 'Your plan has changed. Refresh this page to see it.' });
    expect(did).toEqual([`close cancelled-unpaid unpaid_${org}_in_1`]);
    expect(held.row).toMatchObject({ refundAskedAt: null });
    expect(told).toEqual([]);
  });

  it('tells support once when two requests end it together', async () => {
    const { did, held, repository, customers, autumn } = setup({ plan: { canceled_at: now } });
    const stale = { ...held.row };
    await customers.sync(org);
    vi.spyOn(repository, 'find').mockResolvedValueOnce(stale as never);
    autumn.sub.past_due = true;
    await customers.sync(org);
    expect(did.filter((d) => d.startsWith('note'))).toEqual(['note cancelled-unpaid in_1']);
  });

  it('leaves an unpaid invoice from a plan they had before', async () => {
    const old = invoice({ id: 'inv_0', stripe_id: 'in_0', status: 'uncollectible', created_at: trialEnd - 90 * day });
    const { did, held, autumn, subscription } = setup({ invoices: [old, invoice()] });
    await subscription.cancel(org, true, true);
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'billing.update cancel_end_of_cycle', 'end', `close cancelled-unpaid unpaid_${org}_in_1`]);
    expect(autumn.invoices[0].status).toBe('uncollectible');
    expect(held.row).toMatchObject({ paidFrom: null });
  });

  it('is never taken for the next plan they buy, also when this one was never saved', async () => {
    const { held, told, autumn, customers } = setup({ plan: { canceled_at: now }, row: { status: 'none', planId: null, planStartedAt: null, trialEndsAt: null } });
    await customers.sync(org);
    expect(held.row).toMatchObject({ planStartedAt: at(trialEnd - 7 * day), refundAskedAt: at(now) });
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
    vi.setSystemTime(now + day);
    autumn.subs = [{ ...autumn.sub, id: 'cus_prod_2', past_due: false, canceled_at: null, started_at: now + day - 60_000, current_period_end: now + 32 * day }];
    await customers.sync(org);
    expect(held.row).toMatchObject({ status: 'active', refundAskedAt: null });
  });

  it('is only for an admin', async () => {
    const { did, subscription } = setup();
    await expect(subscription.cancel(org, false, true)).rejects.toMatchObject({ status: 403 });
    expect(await subscription.overview(org, false)).toMatchObject({ endsNow: false });
    expect(did).toEqual([]);
  });
});

describe('cancelling when a later payment didn’t go through', () => {
  const first = invoice({ id: 'inv_0', stripe_id: 'in_0', status: 'paid', created_at: trialEnd - 31 * day });
  const later = { trialEndsAt: at(trialEnd - 31 * day), planStartedAt: at(trialEnd - 38 * day), paidFrom: at(trialEnd - 31 * day) };

  it('leaves a later month as it was: the plan runs out and that month can still be taken', async () => {
    const { did, told, held, subscription } = setup({ plan: { started_at: trialEnd - 38 * day }, invoices: [first, invoice()], row: later });
    expect(await subscription.overview(org, true)).toMatchObject({ endsNow: false });
    expect(await subscription.cancel(org, true)).toMatchObject({ status: 'past_due', ending: true, over: false });
    expect(did).toEqual(['billing.update cancel_end_of_cycle']);
    expect(held.row.refundAskedAt).toBeNull();
    expect(told[0].lines[1]).toContain('so we may still try to take it');
  });

  it('voids it as well when the first one, paid late, is asked back in its 14 days', async () => {
    const { did, subscription } = setup({ plan: { started_at: trialEnd - 38 * day }, invoices: [first, invoice()], row: { ...later, paidFrom: at(now - 5 * day) } });
    expect(await subscription.refund(org, true)).toMatchObject({ over: true, refundBy: '2027-01-11' });
    expect(did).toEqual(['note refund-asked in_0', 'billing.update cancel_end_of_cycle', 'void in_1']);
  });

  it('gives that one back as well when it is paid before it could be voided, and none from before', async () => {
    const { did, autumn, customers, subscription } = setup({ plan: { started_at: trialEnd - 38 * day }, invoices: [{ ...first }, invoice()], row: { ...later, paidFrom: at(now - 5 * day) } });
    autumn.voids = false;
    await subscription.refund(org, true);
    autumn.invoices[1].status = 'paid';
    autumn.sub.past_due = false;
    for (const minutes of [4, 5]) {
      vi.setSystemTime(now + minutes * 60_000);
      await customers.sync(org);
    }
    expect(did.filter((d) => d.startsWith('note'))).toEqual(['note refund-asked in_0', 'note refund-asked in_1']);
  });

  it('asks for a month taken after they cancelled, but never for one they had paid before that', async () => {
    const { did, autumn, customers, subscription } = setup({ plan: { started_at: trialEnd - 38 * day, past_due: false },
      invoices: [{ ...first }, invoice({ status: 'paid' })], row: { ...later, status: 'active', paidFrom: at(now - 5 * day) } });
    await subscription.refund(org, true);
    await customers.sync(org);
    expect(did.filter((d) => d.startsWith('note'))).toEqual(['note refund-asked in_0']);
    autumn.invoices.push(invoice({ id: 'inv_2', stripe_id: 'in_2', status: 'paid', created_at: now + 29 * day }));
    vi.setSystemTime(now + 29 * day);
    await customers.sync(org);
    await customers.sync(org);
    expect(did.filter((d) => d.startsWith('note'))).toEqual(['note refund-asked in_0', 'note refund-asked in_2']);
  });
});

describe('cancelling when a payment for a year didn’t go through', () => {
  const renewal = invoice({ plan_ids: ['standard_year'], total: 278 });
  const lastYear = invoice({ id: 'inv_0', stripe_id: 'in_0', plan_ids: ['standard_year'], total: 278, status: 'paid', created_at: trialEnd - 365 * day });
  const plan = { plan_id: 'standard_year', started_at: trialEnd - 372 * day, current_period_end: yearEnd };
  const row = { planId: 'standard_year', planStartedAt: at(trialEnd - 372 * day), trialEndsAt: at(trialEnd - 365 * day), periodEnd: at(yearEnd), paidFrom: at(trialEnd - 365 * day) };

  it.each([['its first', [renewal], { ...row, planStartedAt: at(trialEnd - 7 * day), trialEndsAt: at(trialEnd), paidFrom: null }], ['a renewal', [lastYear, renewal], row]])(
    'ends the plan now for %s', async (_which, invoices, from) => {
      const { did, held, subscription } = setup({ plan: { ...plan, started_at: +from.planStartedAt }, invoices: invoices.map((i) => ({ ...i })), row: from });
      expect(await subscription.cancel(org, true, true)).toMatchObject({ status: 'none', refundBy: null });
      expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'billing.update cancel_end_of_cycle', 'end', `close cancelled-unpaid unpaid_${org}_in_1${from.paidFrom ? `_${+from.paidFrom}` : ''}`]);
      // when they did last pay is kept, for the tax records
      expect(held.row.paidFrom).toEqual(from.paidFrom);
    });

  it('goes back to the payment before when the renewal had been read as paid', async () => {
    const { held, subscription } = setup({ plan, invoices: [{ ...lastYear }, { ...renewal }], row: { ...row, paidFrom: at(trialEnd) } });
    expect(await subscription.cancel(org, true, true)).toMatchObject({ status: 'none', refundBy: null });
    expect(held.row.paidFrom).toEqual(at(trialEnd - 365 * day));
  });

  it('also reads the year from the period that failed, while Autumn still lists that', async () => {
    const { subscription } = setup({ plan: { ...plan, current_period_end: trialEnd }, invoices: [lastYear, renewal], row: { ...row, periodEnd: at(trialEnd) } });
    expect(await subscription.overview(org, true)).toMatchObject({ endsNow: true });
  });

  // the invoice was declined, and paid the day after on Stripe's page: the year starts then
  it('never ends a year whose first payment was paid late', async () => {
    const paid = invoice({ id: 'inv_0', stripe_id: 'in_0', plan_ids: ['standard_year'], total: 278, status: 'paid', created_at: trialEnd - 30 * 3_600_000 });
    const { subscription } = setup({ plan: { ...plan, started_at: trialEnd - 7 * day }, invoices: [paid, invoice({ plan_ids: ['team_year'], total: 96, created_at: now - day })],
      row: { ...row, planStartedAt: at(trialEnd - 7 * day), trialEndsAt: null } });
    expect(await subscription.overview(org, true)).toMatchObject({ endsNow: false });
  });

  it('never ends a year that has been paid for', async () => {
    const paid = invoice({ id: 'inv_0', stripe_id: 'in_0', plan_ids: ['standard_year'], total: 278, status: 'paid' });
    const { subscription, did } = setup({ plan, invoices: [paid, invoice({ plan_ids: ['team_year'], total: 96, created_at: now - day })], row });
    expect(await subscription.overview(org, true)).toMatchObject({ endsNow: false });
    await expect(subscription.cancel(org, true, true)).rejects.toMatchObject({ status: 409 });
    expect(did).toEqual([]);
  });
});
