// OURS (2026-12-28): cancelling a plan whose first payment, or one for a year,
// didn't go through. A fake Autumn that keeps its invoices, no network or credentials.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { AdResultsService } from '../../ad-results/ad.results.service';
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
    plan_id: 'standard', status: 'active', add_on: false, scope: 'customer', past_due: true, canceled_at: null, started_at: trialEnd - 7 * day,
    trial_ends_at: null, current_period_end: month, ...plan };
  const did: string[] = [];
  const autumn = { sub, invoices, did, voids: true as boolean, beforeVoid: () => undefined as void };
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: { body: string }) => {
    const method = String(url).split('/v1/')[1];
    const body = JSON.parse(options.body);
    const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (method === 'customers.get') {
      return reply({ id: org, env: 'sandbox', currency: 'gbp', subscriptions: [{ ...sub }], balances: {}, trials_used: [], payment_methods: [], invoices: autumn.invoices });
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
    did.push(`${method} ${body.cancel_action}`);
    sub.canceled_at = body.cancel_action === 'uncancel' ? null : now;
    return reply({ customer_id: org });
  }));
  const held = { row: { organizationId: org, state: 'ready', status: 'past_due', ending: false, planId: 'standard', nextPlanId: null, nextStartsAt: null,
    movedAt: null, planStartedAt: at(sub.started_at), trialEndsAt: at(trialEnd), periodEnd: at(month), syncedAt: null, reminderFrom: null, reminderAt: null,
    earlyReminderFor: null, paidPlanId: null, paidFrom: null, refundAskedAt: null, carriedTrialEndsAt: null, balances: {}, currency: 'gbp', createdAt: at(trialEnd - 7 * day), ...row } as Record<string, any> };
  const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? +a === +b : a === b);
  const notes: Record<string, any>[] = [];
  const repository = new AutumnRepository({ model: { oursAutumnCustomer: {
    findUnique: vi.fn(async () => ({ ...held.row })),
    updateMany: vi.fn(async ({ where, data }: { where: object; data: object }) => {
      if (!Object.entries(where).every(([key, value]) => value === undefined || same(held.row[key], value))) return { count: 0 };
      held.row = { ...held.row, ...data };
      return { count: 1 };
    }),
  } } } as never, {} as never, {} as never, { model: { oursBillingReview: {
    // the app's own notes, as the database keeps them
    createMany: vi.fn(async ({ data }: { data: Record<string, any>[] }) => {
      for (const note of data) if (!notes.some((n) => n.kind === note.kind && n.reference === note.reference)) notes.push({ ...note });
    }),
    findMany: vi.fn(async ({ where }: { where: object }) => notes.filter((n) => Object.entries(where).every(([key, value]) => n[key] === value))),
    findFirst: vi.fn(async ({ where }: { where: object }) => notes.find((n) => Object.entries(where).every(([key, value]) => n[key] === value)) ?? null),
    updateMany: vi.fn(async ({ where, data }: { where: object; data: object }) => {
      const found = notes.filter((n) => Object.entries(where).every(([key, value]) => n[key] === value));
      for (const note of found) Object.assign(note, data);
      return { count: found.length };
    }),
  } } } as never, {} as never);
  vi.spyOn(repository, 'closure').mockResolvedValue(null);
  vi.spyOn(repository, 'fenceChange').mockResolvedValue(at(now + 120_000));
  vi.spyOn(repository, 'clearChange').mockResolvedValue(undefined);
  vi.spyOn(repository, 'reversalHold').mockResolvedValue(false);
  vi.spyOn(repository, 'refundedInvoices').mockResolvedValue([]);
  vi.spyOn(repository, 'askedBack').mockImplementation(async () => did.filter((d) => d.startsWith('note refund-asked')).map((d) => (d.endsWith(' -') ? null : d.split(' ')[2])));
  vi.spyOn(repository, 'owner').mockResolvedValue({ name: 'Bakery', email: 'jo@bakery.test' });
  const plans = { resolveReview: vi.fn(async (_provider: string, _org: string, kind: string, reference: string) => void did.push(`close ${kind} ${reference}`)), noteReview: vi.fn(async (_provider: string, note: { kind: string; invoiceId?: string }) => void did.push(`note ${note.kind} ${note.invoiceId ?? '-'}`)) };
  const emails = { sendEmailSync: vi.fn().mockResolvedValue(true), sendEmail: vi.fn().mockResolvedValue(true) };
  const notices = new AutumnNotices(repository, { inAppNotification: vi.fn().mockResolvedValue(undefined) } as never, emails as never);
  const told: { subject: string; lines: string[] }[] = [];
  vi.spyOn(notices as unknown as { email: (id: string, notice: never) => Promise<void> }, 'email').mockImplementation(async (_id, notice) => void told.push(notice));
  const reported: string[] = [];
  const adResults = new AdResultsService({ record: async (_org: string, { type }: { type: string }) => void reported.push(type) } as never);
  const customers = new AutumnCustomers(repository, {} as never, notices, plans as never, adResults);
  // the app stopped and started again: only the database is left
  const restarted = () => new AutumnCustomers(repository, {} as never, notices, plans as never, adResults);
  return { restarted, notes, autumn, did, reported, held, plans, told, customers, repository, subscription: new AutumnSubscription(repository, customers, plans as never, notices, adResults) };
}

const planGone = { planId: null, status: 'none' as const, ending: false, cancelledAt: null, startedAt: null, trialEndsAt: null, periodEnd: null,
  nextPlanId: null, nextStartsAt: null, currency: null, balances: {} };

const over = 'New scheduling and channel connections are paused. We’ll still try to publish posts you’ve already scheduled unless you cancel them.';

beforeEach(() => {
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.stubEnv('OURS_BIGGER_PLANS', 'true');
  vi.stubEnv('OURS_TRIAL_ONLY', '');
  vi.stubEnv('OURS_VAT_REGISTERED', '');
  vi.stubEnv('OURS_OPENAI_ADS_PIXEL_ID', 'pixel-1');
  vi.stubEnv('OURS_OPENAI_ADS_API_KEY', 'not-a-real-key');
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
  it('voids that payment and ends the plan at once, with nothing owed either way', async () => {
    const { did, held, told, autumn, reported, subscription } = setup();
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
    // OURS (2026-12-28): and no advert is told that it led to a payment
    expect(reported).toEqual([]);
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
    expect(held.row).toMatchObject({ planStartedAt: at(trialEnd - 7 * day), refundAskedAt: at(now), paidFrom: null });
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
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1']);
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
    const { subscription } = setup({ plan: { canceled_at: now } });
    expect(await subscription.overview(org, true)).toMatchObject({ over: true, invoices: [{ id: 'in_1', status: 'void' }] });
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
    expect(await subscription.cancel(org, true, true)).toMatchObject({ over: true, refundBy: null });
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

  it('keeps trying within the hour while it can still be paid, also once the plan reads as paid for', async () => {
    const { held, told, autumn, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    // given up on in Stripe: the plan is active again, but this one can still be paid
    autumn.invoices[0].status = 'uncollectible';
    autumn.sub.past_due = false;
    vi.setSystemTime(now + 5 * 60_000);
    await customers.sync(org);
    expect(held.row).toMatchObject({ status: 'canceling', nextAttemptAt: at(now + 10 * 60_000) });
    expect(told).toEqual([]);
    autumn.invoices[0].status = 'void';
    vi.setSystemTime(now + 10 * 60_000);
    await customers.sync(org);
    expect(+held.row.nextAttemptAt).toBeGreaterThan(now + 60 * 60_000);
    expect(told).toHaveLength(1);
  });

  it('looks again soon when another read was still at it', async () => {
    const { held, autumn, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    autumn.invoices[0].status = 'uncollectible';
    autumn.sub.past_due = false;
    const row = { ...held.row } as never;
    const plan = { ...planGone, planId: 'standard', status: 'canceling' as const, ending: true, startedAt: at(autumn.sub.started_at), periodEnd: at(month) };
    vi.setSystemTime(now + 5 * 60_000);
    // the older one finishes last, so what it found isn't saved
    await Promise.all([customers.keep(org, plan, at(now + 5 * 60_000), row), customers.keep(org, plan, at(now + 5 * 60_000 + 1), row)]);
    expect(+held.row.nextAttemptAt).toBeLessThanOrEqual(now + 11 * 60_000);
  });

  it('looks at a plan that has gone as it is saved now, not as it was before the read', async () => {
    const { did, held, told, autumn, customers, subscription } = setup();
    await subscription.cancel(org, true, true);
    const before = { ...held.row } as never;
    Object.assign(autumn.sub, { status: 'expired', past_due: false });
    vi.setSystemTime(now + 5 * 60_000);
    await customers.sync(org);
    expect(held.row.status).toBe('none');
    // paid for another since, which hasn't gone through yet
    autumn.invoices.push(invoice({ id: 'inv_2', stripe_id: 'in_2', created_at: now + 6 * 60_000 }));
    const done = did.length;
    await customers.keep(org, { ...planGone, currency: 'gbp' }, at(now + 5 * 60_000 + 1), before);
    expect(did.slice(done)).toEqual([]);
    expect(autumn.invoices[1].status).toBe('open');
    expect(told).toHaveLength(1);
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
      const { did, told, held, autumn, subscription, customers, repository } = setup();
      // recorded, and then this copy of the app is gone
      await repository.noteToTell(org, at(now), at(now));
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

  it('also says so when that payment had just gone through', async () => {
    const { told, autumn, customers } = setup({ plan: { canceled_at: now - 2 * day + 60 * 60_000 }, row: { ending: true } });
    autumn.beforeVoid = () => { autumn.invoices[0].status = 'paid'; };
    await customers.sync(org);
    expect(told.map((t) => t.lines[0])).toEqual([expect.stringContaining('on 26/12/2026 at 13:00')]);
  });

  it.each([['voided it and ended the plan', 'expired'], ['voided it', 'active']])('tells them once after a restart, when support %s', async (_what, status) => {
    const { told, autumn, subscription, restarted } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    autumn.invoices[0].status = 'void';
    Object.assign(autumn.sub, { status, past_due: false });
    vi.setSystemTime(now + 5 * 60_000);
    for (const customers of [restarted(), restarted()]) await customers.sync(org);
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  // support ends the plan just as an earlier read is still looking at its invoice
  it.each([['is still open', 'open', 'note cancelled-unpaid in_1', []], ['has been voided', 'void', undefined, ['Your Standard plan has ended']]])(
    'takes a last look once another read has finished, when the payment %s', async (_what, status, note, subjects) => {
      const { did, told, held, autumn, customers, subscription } = setup();
      autumn.voids = false;
      await subscription.cancel(org, true, true);
      vi.setSystemTime(now + 5 * 60_000);
      let last: Promise<unknown> | undefined;
      autumn.beforeVoid = () => {
        if (last) return;
        autumn.sub.status = 'expired';
        autumn.invoices[0].status = status;
        vi.setSystemTime(now + 5 * 60_000 + 1000);
        last = customers.sync(org);
      };
      const before = did.length;
      const first = customers.sync(org);
      await vi.waitFor(() => expect(last).toBeDefined());
      await Promise.all([first, last]);
      expect(held.row.status).toBe('none');
      expect(did.slice(before).filter((d) => d.startsWith('note'))).toEqual(note ? [note] : []);
      expect(told.map((t) => t.subject)).toEqual(subjects);
    });

  it('never touches a plan bought since, however many reads were waiting', async () => {
    const { did, told, held, autumn, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    vi.setSystemTime(now + 5 * 60_000);
    autumn.sub.status = 'expired';
    const waiting: Promise<unknown>[] = [];
    autumn.beforeVoid = () => {
      if (!waiting.length) waiting.push(...[1, 2, 3].map(() => customers.sync(org)));
    };
    // they buy again as soon as the first plan is saved as ended
    // (their bank is still asking them to approve it, so Autumn lists no plan yet)
    const real = globalThis.fetch;
    let bought = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: never) => {
      await new Promise((resolve) => { setTimeout(resolve, 1); });
      if (!bought && held.row.status === 'none') {
        bought = true;
        autumn.invoices.push(invoice({ id: 'inv_9', stripe_id: 'in_9', created_at: now + 5 * 60_000 }));
      }
      return real(url, options);
    }));
    const before = did.length;
    await customers.sync(org);
    await Promise.all(waiting);
    // nobody looked again once it was saved, so there was nothing new to see
    expect([bought, held.row.status]).toEqual([false, 'none']);
    autumn.invoices.push(invoice({ id: 'inv_9', stripe_id: 'in_9', created_at: now + 5 * 60_000 }));
    Object.assign(autumn.sub, { status: 'active', started_at: now + 5 * 60_000, past_due: true, canceled_at: null });
    await customers.sync(org);
    expect([held.row.planStartedAt, held.row.refundAskedAt]).toEqual([at(now + 5 * 60_000), null]);
    expect(did.slice(before)).toEqual(['note cancelled-unpaid in_1']);
    // they hear that the new plan has started, and nothing about an end or a refund
    expect(told.map((t) => (t as unknown as { lines: string[] }).lines[0])).toEqual(['Your Standard plan has started.']);
  });

  it('looks again later when Autumn left the plan out for a moment', async () => {
    const { did, held, autumn, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    vi.setSystemTime(now + 5 * 60_000);
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: string, options: never) => {
      vi.stubGlobal('fetch', real);
      autumn.sub.status = 'expired';
      const answer = await real(url, options);
      autumn.sub.status = 'active';
      return answer;
    }));
    const before = did.length;
    await expect(customers.sync(org)).rejects.toMatchObject({ status: 503 });
    expect(held.row.status).toBe('past_due');
    vi.setSystemTime(now + 10 * 60_000);
    autumn.sub.status = 'expired';
    await customers.sync(org);
    expect(did.slice(before)).toEqual(['note cancelled-unpaid in_1']);
    expect(held.row.status).toBe('none');
  });

  // a read that finds the plan gone began before they cancelled, and is still saving that
  it('still settles it when another read is saving the plan as gone at that moment', async () => {
    const { did, told, held, autumn, customers, repository, subscription } = setup();
    const save = repository.save.bind(repository);
    let go = () => undefined as void;
    const cancelled = new Promise<void>((resolve) => { go = resolve; });
    vi.spyOn(repository, 'save').mockImplementation(async (id, plan, readAt, unsettled) => {
      if (plan.status === 'none') await cancelled;
      return save(id, plan, readAt, unsettled);
    });
    const ask = repository.askRefund.bind(repository);
    let gone: Promise<unknown> | undefined;
    vi.spyOn(repository, 'askRefund').mockImplementation(async (...args) => {
      gone = customers.keep(org, { ...planGone }, at(now + 1000), { ...held.row } as never);
      // it has seen that nobody has cancelled yet
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      const asked = await ask(...args);
      setTimeout(go, 5);
      return asked;
    });
    await subscription.cancel(org, true, true);
    await gone;
    expect(did).toContain('void in_1');
    expect(autumn.invoices[0].status).toBe('void');
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  // OURS (2026-12-30): nothing was left to void, and nobody reads the plan again
  it.each([
    ['nothing was taken', 'void', true, 'void', ['Your Standard plan has ended'], []],
    ['it goes back', 'void', true, 'paid', ['Your Kanosena Standard plan has ended, and we’re refunding you'], ['note refund-asked in_1']],
    ['support sees to one still open', 'open', false, 'open', [], ['note cancelled-unpaid in_1']],
  ])('settles it for the last time when another read has just saved the plan as gone: %s', async (_how, before, voids, after, subjects, notes) => {
    const { did, told, held, autumn, customers, repository, subscription } = setup({ invoices: [invoice({ status: before })] });
    autumn.voids = voids;
    const ask = repository.askRefund.bind(repository);
    vi.spyOn(repository, 'askRefund').mockImplementation(async (...args) => {
      // it looked before anybody had cancelled
      const row = { ...held.row };
      const asked = await ask(...args);
      vi.spyOn(repository, 'find').mockResolvedValueOnce(row as never);
      autumn.sub.status = 'expired';
      autumn.invoices[0].status = after;
      await customers.keep(org, { ...planGone }, at(now + 1000), row as never);
      return asked;
    });
    const already = did.length;
    await subscription.cancel(org, true, true).catch(() => undefined);
    expect(held.row.status).toBe('none');
    vi.setSystemTime(now + 5 * 60_000);
    await customers.sync(org);
    expect(told.map((t) => t.subject)).toEqual(subjects);
    expect(did.slice(already).filter((d) => d.startsWith('note')).slice(1)).toEqual(notes);
  });

  it('looks then also at a payment Autumn hadn’t listed yet when they cancelled', async () => {
    const { did, told, held, autumn, customers, repository, subscription } = setup({ invoices: [] });
    const ask = repository.askRefund.bind(repository);
    vi.spyOn(repository, 'askRefund').mockImplementation(async (...args) => {
      const row = { ...held.row };
      const asked = await ask(...args);
      vi.spyOn(repository, 'find').mockResolvedValueOnce(row as never);
      autumn.sub.status = 'expired';
      await customers.keep(org, { ...planGone }, at(now + 1000), row as never);
      autumn.invoices.push(invoice());
      return asked;
    });
    await subscription.cancel(org, true, true).catch(() => undefined);
    expect(did).toEqual(expect.arrayContaining(['note cancelled-unpaid -', 'void in_1']));
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  // Autumn doesn't list the new plan until its payment has gone through
  it.each(['open', 'paid'])('leaves alone the payment for a plan they buy at that moment: %s', async (status) => {
    const { did, told, held, autumn, plans, customers } = setup({ plan: { canceled_at: now } });
    plans.noteReview.mockImplementationOnce(async () => {
      const row = { ...held.row };
      autumn.sub.status = 'expired';
      await customers.keep(org, { ...planGone }, at(now + 1000), row as never);
      autumn.invoices.push(invoice({ id: 'inv_2', stripe_id: 'in_2', status, created_at: now }));
    });
    await customers.sync(org);
    expect(held.row.status).toBe('none');
    expect(did).toEqual(['void in_1']);
    expect(autumn.invoices.map((i) => i.status)).toEqual(['void', status]);
    // by the read that found it gone, and not again
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
  });

  it('tells them it goes back also when its note can’t be read, once', async () => {
    const { did, told, autumn, customers, repository, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    autumn.invoices[0].status = 'paid';
    autumn.sub.past_due = false;
    vi.spyOn(repository, 'claimToTell').mockRejectedValueOnce(new Error('database'));
    for (const minutes of [5, 10]) {
      vi.setSystemTime(now + minutes * 60_000);
      await customers.sync(org).catch(() => undefined);
    }
    expect(did.filter((d) => d.startsWith('note refund-asked'))).toEqual(['note refund-asked in_1']);
    expect(told).toHaveLength(1);
  });

  it('asks support to void one that is still open when the plan has gone, once', async () => {
    const { did, told, held, autumn, customers, subscription } = setup();
    autumn.voids = false;
    await subscription.cancel(org, true, true);
    autumn.sub.status = 'expired';
    vi.setSystemTime(now + 5 * 60_000);
    await customers.sync(org);
    await customers.sync(org);
    expect(held.row.status).toBe('none');
    expect(did.filter((d) => d.startsWith('note'))).toEqual(['note cancelled-unpaid in_1', 'note cancelled-unpaid in_1']);
    expect(told).toEqual([]);
  });

  it('says when they cancelled on Stripe’s page, not when we saw it', async () => {
    const { told, customers } = setup({ plan: { canceled_at: now - 2 * day + 60 * 60_000 }, row: { ending: true } });
    await customers.sync(org);
    expect(told.map((t) => t.lines[0])).toEqual(['You cancelled your Standard plan on 26/12/2026 at 13:00. It ended then.']);
  });

  it('does the same for a plan cancelled on Stripe’s page, once', async () => {
    const { did, told, held, customers } = setup({ plan: { canceled_at: now } });
    await customers.sync(org);
    vi.setSystemTime(now + 60_000);
    await customers.sync(org);
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1']);
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
    expect(held.row).toMatchObject({ status: 'canceling', refundAskedAt: at(now), paidFrom: null });
  });

  it('does the same when it had first been read as paid', async () => {
    const { did, held, subscription } = setup({ row: { status: 'active', paidFrom: at(trialEnd) } });
    expect(await subscription.overview(org, true)).toMatchObject({ endsNow: true, refundUntil: null });
    // a page opened before it failed still says "Cancel for a full refund"
    expect(await subscription.refund(org, true)).toMatchObject({ over: true, refundBy: null });
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'billing.update cancel_end_of_cycle']);
    expect(held.row).toMatchObject({ refundAskedAt: at(now), paidFrom: null });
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
    expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'billing.update cancel_end_of_cycle']);
    expect(autumn.invoices[0].status).toBe('uncollectible');
    expect(held.row).toMatchObject({ paidFrom: null });
  });

  it('is never taken for the next plan they buy, also when this one was never saved', async () => {
    const { held, told, autumn, customers } = setup({ plan: { canceled_at: now }, row: { status: 'none', planId: null, planStartedAt: null, trialEndsAt: null } });
    await customers.sync(org);
    expect(held.row).toMatchObject({ planStartedAt: at(trialEnd - 7 * day), refundAskedAt: at(now) });
    expect(told.map((t) => t.subject)).toEqual(['Your Standard plan has ended']);
    vi.setSystemTime(now + day);
    Object.assign(autumn.sub, { past_due: false, canceled_at: null, started_at: now + day - 60_000, current_period_end: now + 32 * day });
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

describe('the email about a payment that didn’t go through', () => {
  const failed = { subject: 'Your payment didn’t go through' };
  it('names the amount, and says cancelling the first one ends the plan with nothing to pay', async () => {
    const { told, customers } = setup({ row: { status: 'active' } });
    await customers.sync(org);
    expect(told[0]).toMatchObject({ ...failed, mail: { subject: 'Your £29 payment for Standard didn’t go through' } });
    expect((told[0] as { mail?: { lines: string[] } }).mail?.lines[3]).toContain('Your plan then ends straight away and you won’t be charged.');
  });

  it('leaves out an older plan’s invoice and a declined move, and uses the invoice’s own currency', async () => {
    const { told, customers } = setup({ row: { status: 'active' }, invoices: [
      invoice({ id: 'inv_0', stripe_id: 'in_0', status: 'uncollectible', total: 470, created_at: trialEnd - 200 * day }),
      invoice({ id: 'inv_2', stripe_id: 'in_2', plan_ids: ['ultimate_year'], total: 925 }), invoice({ currency: 'usd' })] });
    await customers.sync(org);
    expect(told[0]).toMatchObject({ mail: { subject: expect.stringMatching(/^Your (US)?\$29 payment for Standard/) } });
  });

  it.each(['it has gone through', 'they have cancelled', 'they have ended the plan'])('isn’t sent when %s by then, nor said in the app', async (since) => {
    const { told, held, autumn, repository, customers } = setup({ row: { status: 'active' } });
    const save = repository.save.bind(repository);
    vi.spyOn(repository, 'save').mockImplementation(async (...args) => {
      const before = await save(...args);
      if (since === 'they have cancelled') autumn.sub.canceled_at = now;
      else if (since === 'they have ended the plan') held.row.refundAskedAt = at(now);
      else {
        autumn.invoices[0].status = 'paid';
        autumn.sub.past_due = false;
      }
      return before;
    });
    await customers.sync(org);
    expect(told).toEqual([]);
  });

  // OURS (2026-12-30)
  it('is still sent, without an amount, when Autumn lists no plan for a moment', async () => {
    const { told, autumn, repository, customers } = setup({ row: { status: 'active' } });
    const save = repository.save.bind(repository);
    vi.spyOn(repository, 'save').mockImplementation(async (...args) => {
      const before = await save(...args);
      autumn.sub.plan_id = 'another';
      return before;
    });
    await customers.sync(org);
    expect(told).toEqual([expect.objectContaining({ ...failed, mail: expect.objectContaining({ subject: 'Your payment for Standard didn’t go through' }) })]);
  });

  it('says a later month may still be taken', async () => {
    const { told, customers } = setup({ plan: { started_at: trialEnd - 38 * day }, row: { status: 'active', planStartedAt: at(trialEnd - 38 * day), trialEndsAt: at(trialEnd - 31 * day), paidFrom: at(trialEnd - 31 * day) },
      invoices: [invoice({ id: 'inv_0', stripe_id: 'in_0', status: 'paid', created_at: trialEnd - 31 * day }), invoice()] });
    await customers.sync(org);
    expect((told[0] as { mail?: { lines: string[] } }).mail?.lines[3]).toContain('This payment is for the current month, so we may still try to take it.');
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

  it.each([['in the same moment', false], ['after a restart', true]])('gives that one back when it is paid %s, before it was looked at again', async (_when, restart) => {
    const { did, autumn, customers, subscription, restarted } = setup({ plan: { started_at: trialEnd - 38 * day }, invoices: [{ ...first }, invoice()], row: { ...later, paidFrom: at(now - 5 * day) } });
    const paid = () => { autumn.invoices[1].status = 'paid'; autumn.sub.past_due = false; };
    if (restart) autumn.voids = false;
    else {
      // Stripe takes it as the renewal is stopped
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', vi.fn(async (url: string, options: { body: string }) => {
        if (options.body.includes('cancel_end_of_cycle')) paid();
        return real(url, options as never);
      }));
    }
    await subscription.refund(org, true);
    if (restart) paid();
    vi.setSystemTime(now + 5 * 60_000);
    for (const app of [restart ? restarted() : customers, restarted()]) await app.sync(org);
    expect(did.filter((d) => d.startsWith('note'))).toEqual(['note refund-asked in_0', 'note refund-asked in_1']);
  });

  it('gives back a move that was still being paid for when they asked, and stops that plan too', async () => {
    const { did, held, autumn, subscription, customers } = setup({ plan: { started_at: trialEnd - 7 * day, past_due: false },
      invoices: [invoice({ status: 'paid' }), invoice({ id: 'inv_2', stripe_id: 'in_2', plan_ids: ['team_month'], total: 9.33, created_at: now - 60_000 })],
      row: { status: 'active', paidPlanId: 'standard', paidFrom: at(trialEnd) } });
    autumn.voids = false;
    await subscription.refund(org, true);
    autumn.invoices[1].status = 'paid';
    Object.assign(autumn.sub, { plan_id: 'team_month', started_at: now + 1000, canceled_at: null });
    vi.setSystemTime(now + 2000);
    await customers.sync(org);
    expect(held.row).toMatchObject({ planId: 'team_month', status: 'canceling', refundAskedAt: at(now) });
    expect(did.filter((d) => d.startsWith('note'))).toEqual(['note refund-asked in_1', 'note refund-asked in_2']);
    expect(did.filter((d) => d.endsWith('cancel_end_of_cycle'))).toHaveLength(2);
    await expect(subscription.resume(org, true)).rejects.toThrow();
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
      expect(await subscription.cancel(org, true, true)).toMatchObject({ over: true, refundBy: null });
      expect(did).toEqual(['note cancelled-unpaid in_1', 'void in_1', 'billing.update cancel_end_of_cycle']);
      // when they did last pay is kept, for the tax records
      expect(held.row.paidFrom).toEqual(from.paidFrom);
    });

  it('goes back to the payment before when the renewal had been read as paid', async () => {
    const { held, subscription } = setup({ plan, invoices: [{ ...lastYear }, { ...renewal }], row: { ...row, paidFrom: at(trialEnd) } });
    expect(await subscription.cancel(org, true, true)).toMatchObject({ over: true, refundBy: null });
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
