// OURS (2026-12-24): the bigger plans and paying by the year: moving between
// them, the reminders and refunds of a year, and what the business is told.
// Fake Autumn replies, no network or credentials.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { channelLimitMessage, PlanService } from '../plan.service';
import { autumnPlan } from './access';
import { moveAgreement, paymentReminder, planAgreement } from './agreement';
import { AutumnRepository, earlyReminder, PlanMoment, reminderLead, reminderPayment } from './autumn.repository';
import { autumnClosureBlock } from './closure';
import { planState } from './customers';
import { AutumnNotices, paidNotice, planNotice, stayNotice } from './notices';
import { findOffer, isMoveUp, OFFERS, offersOnSale, startsYear } from './offers';
import { AutumnSubscription } from './subscription';

vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));

dayjs.extend(utc);

const org = 'org-1';
const day = 86_400_000;
const now = Date.UTC(2026, 11, 20, 12);
const at = (ms: number) => new Date(ms);
const offer = (id: string) => findOffer(id)!;

const sub = (planId: string, over: Record<string, unknown> = {}) => ({
  plan_id: planId, status: 'active', add_on: false, scope: 'customer', past_due: false, canceled_at: null, started_at: now - 40 * day,
  trial_ends_at: null, current_period_end: now + 10 * day, ...over,
});
const booked = (planId: string, over: Record<string, unknown> = {}) =>
  sub(planId, { status: 'scheduled', started_at: now + 10 * day, current_period_end: null, ...over });
const visa = { type: 'card', is_default: true, card: { brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030 } };
const customer = (subscriptions: unknown[], extra: Record<string, unknown> = {}) => ({
  id: org, env: 'sandbox', currency: 'gbp', subscriptions, balances: {}, trials_used: [], payment_methods: [visa], invoices: [], ...extra,
});

// one row of ours_autumn_customer, held in memory
function table(row: Record<string, unknown>) {
  const held = { row: { organizationId: org, state: 'ready', status: 'none', ending: false, planId: null, nextPlanId: null, nextStartsAt: null,
    movedAt: null, planStartedAt: null, trialEndsAt: null, periodEnd: null, syncedAt: null, reminderFrom: null, reminderAt: null, earlyReminderFor: null, paidPlanId: null,
    paidFrom: null, refundAskedAt: null, carriedTrialEndsAt: null, ...row } as Record<string, any> };
  const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? +a === +b : a === b);
  const repository = new AutumnRepository({ model: { oursAutumnCustomer: {
    findUnique: vi.fn(async () => ({ ...held.row })),
    updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
      const { OR, ...all } = where as { OR?: Record<string, unknown>[] };
      const fits = (some: object) => Object.entries(some).every(([key, value]) => value === undefined || same(held.row[key], value));
      if (!fits(all) || (OR && !OR.some(fits))) return { count: 0 };
      held.row = { ...held.row, ...data };
      return { count: 1 };
    }),
  } } } as never, {} as never, {} as never, {} as never, {} as never);
  return { held, repository };
}

beforeEach(() => {
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.stubEnv('OURS_BIGGER_PLANS', 'true');
  vi.stubEnv('OURS_TEAM_INVITES', '');
  vi.stubEnv('OURS_TRIAL_ONLY', '');
  vi.stubEnv('OURS_VAT_REGISTERED', '');
  vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_test_fake');
  vi.stubEnv('JWT_SECRET', 'test-secret');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test/');
  vi.useFakeTimers({ now, toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('what is on sale', () => {
  it('sells four plans by the month and by the year, only once switched on', () => {
    expect(OFFERS.map((o) => [o.id, o.plan.limits.channels, o.minor, !!o.plan.teamMembers])).toEqual([
      ['standard', 5, 2900, false], ['standard_year', 5, 27800, false], ['team_month', 10, 3900, true], ['team_year', 10, 37400, true],
      ['pro_month', 30, 4900, true], ['pro_year', 30, 47000, true], ['ultimate_month', 100, 9900, true], ['ultimate_year', 100, 95000, true]]);
    expect(offersOnSale({ OURS_BIGGER_PLANS: 'true' })).toHaveLength(8);
    for (const off of [undefined, '', 'false', 'TRUE', '1']) expect(offersOnSale({ OURS_BIGGER_PLANS: off }).map((o) => o.id)).toEqual(['standard']);
  });

  it('only calls a dearer plan paid at the same interval a move up', () => {
    const up = (from: string, to: string) => isMoveUp(offer(from), offer(to));
    expect([up('standard', 'team_month'), up('team_year', 'pro_year')]).toEqual([true, true]);
    expect([up('team_month', 'standard'), up('standard', 'team_year'), up('team_year', 'pro_month'), up('standard', 'standard')]).toEqual([false, false, false, false]);
  });

  it('knows a change from paying by the month to paying by the year, for any plan', () => {
    const year = OFFERS.flatMap((from) => OFFERS.filter((to) => startsYear(from, to)).map((to) => [from.interval, to.interval]));
    expect(year).toEqual(Array(16).fill(['month', 'year']));
    expect(OFFERS.some((from) => OFFERS.some((to) => startsYear(from, to) && isMoveUp(from, to)))).toBe(false);
  });
});

describe('planState', () => {
  it('reads a booked move as a plan that carries on, not as one that is cancelled', () => {
    expect(planState(customer([sub('team_month', { canceled_at: now }), booked('standard')]) as never, now)).toMatchObject({
      planId: 'team_month', status: 'active', ending: false, nextPlanId: 'standard', nextStartsAt: at(now + 10 * day) });
    expect(planState(customer([sub('team_month', { canceled_at: now })]) as never, now)).toMatchObject({ status: 'canceling', ending: true, nextPlanId: null });
  });

  it('never reads the moment of a move, or two booked, as having no plan', () => {
    expect(() => planState(customer([booked('standard', { started_at: now - 1000 })]) as never, now)).toThrow();
    expect(() => planState(customer([sub('team_month'), booked('standard'), booked('pro_month')]) as never, now)).toThrow();
    expect(planState(customer([booked('standard')]) as never, now)).toMatchObject({ status: 'none', nextPlanId: null });
  });
});

describe('the saved plan after a move', () => {
  const start = at(now - 40 * day);
  const trialEnd = at(now - 26 * day);
  const row = { planId: 'standard', status: 'active', planStartedAt: start, trialEndsAt: trialEnd, periodEnd: at(now + 5 * day), paidFrom: trialEnd, reminderFrom: trialEnd };

  it('is the same contract: the start, trial, first payment and reminders stay', async () => {
    const { held, repository } = table(row);
    const moved = planState(customer([sub('team_month', { started_at: now, current_period_end: now + 5 * day })]) as never, now);
    const before = await repository.save(org, moved, at(now));
    expect(before).toMatchObject({ planId: 'standard', startedAt: start });
    expect(held.row).toMatchObject({ planId: 'team_month', planStartedAt: start, movedAt: at(now), trialEndsAt: trialEnd, paidFrom: trialEnd, reminderFrom: trialEnd });
    // read again: nothing new, and still the same contract
    expect(await repository.save(org, moved, at(now + day))).toBeNull();
    expect(held.row).toMatchObject({ planStartedAt: start, movedAt: at(now), paidFrom: trialEnd });
    // and again after a second move
    await repository.save(org, { ...moved, planId: 'pro_month', startedAt: at(now + 2 * day) }, at(now + 2 * day));
    expect(held.row).toMatchObject({ planId: 'pro_month', planStartedAt: start, movedAt: at(now + 2 * day) });
  });

  it('is a new contract after one that was ending or had gone', async () => {
    for (const over of [{ status: 'canceling' }, { status: 'none', planId: null }]) {
      const { held, repository } = table({ ...row, ...over });
      await repository.save(org, planState(customer([sub('team_month', { started_at: now })]) as never, now), at(now));
      expect(held.row).toMatchObject({ planStartedAt: at(now), movedAt: null, paidFrom: at(now) });
    }
  });

  it('starts 14 days of its own for a payment for a year, also when it renews or came late, and not for a move up', async () => {
    const { held, repository } = table(row);
    const year = (from: number) => +dayjs.utc(from).add(1, 'year');
    const plan = (over: Record<string, unknown>, t: number) => planState(customer([sub('team_year', { started_at: now, ...over })]) as never, t);
    const first = plan({ current_period_end: year(now) }, now);
    await repository.save(org, first, at(now + 60_000));
    expect(held.row.paidFrom).toEqual(at(now));
    // up to Pro in the same year
    await repository.save(org, { ...first, planId: 'pro_year', startedAt: at(now + 30 * day) }, at(now + 30 * day));
    expect(held.row).toMatchObject({ planId: 'pro_year', paidFrom: at(now) });
    // renews
    const renewed = { ...first, planId: 'pro_year', startedAt: at(now + 30 * day), periodEnd: at(year(year(now))) };
    const before = await repository.save(org, renewed, at(year(now) + 60_000));
    expect(before).toBeTruthy();
    expect(held.row.paidFrom).toEqual(at(year(now)));
    expect(await repository.save(org, renewed, at(year(now) + 40 * day))).toBeNull();
    // and the year after, three days late
    const third = { ...renewed, periodEnd: at(year(year(year(now)))) };
    await repository.save(org, { ...third, status: 'past_due' }, at(year(year(now)) + 60_000));
    expect(held.row.paidFrom).toEqual(at(year(now)));
    await repository.save(org, third, at(year(year(now)) + 3 * day));
    expect(held.row.paidFrom).toEqual(at(year(year(now)) + 3 * day));
  });

  it('counts the 14 days of a renewal from when it was paid, also when it failed after we had read it', async () => {
    const year = { planId: 'team_year', status: 'active', planStartedAt: at(now - 379 * day), trialEndsAt: at(now - 365 * day), periodEnd: at(+dayjs.utc(now).add(1, 'year')),
      paidFrom: at(now), reminderFrom: at(now) };
    const read = (past_due: boolean) => planState(customer([sub('team_year', { started_at: now - 379 * day, past_due, current_period_end: +year.periodEnd })]) as never, now);
    const { held, repository } = table(year);
    await repository.save(org, read(true), at(now + day));
    await repository.save(org, read(false), at(now + 10 * day));
    expect(held.row.paidFrom).toEqual(at(now + 10 * day));
    // once, and never for a payment that failed later in the year
    await repository.save(org, read(true), at(now + 12 * day));
    await repository.save(org, read(false), at(now + 13 * day));
    expect(held.row.paidFrom).toEqual(at(now + 10 * day));
    const later = table(year);
    await later.repository.save(org, read(true), at(now + 100 * day));
    await later.repository.save(org, read(false), at(now + 101 * day));
    expect(later.held.row.paidFrom).toEqual(at(now));
  });

  // OURS (2026-12-26): Stripe takes it up to an hour after the trial, so it was read as paid first
  it('counts the 14 days of the first payment from when it was paid, also when it failed after we had read it', async () => {
    const start = now - 14 * day;
    for (const [planId, periodEnd] of [['standard', +dayjs.utc(now).add(1, 'month')], ['team_year', +dayjs.utc(now).add(1, 'year')]] as const) {
      const read = (over: object = {}) => planState(customer([sub(planId, { started_at: start, trial_ends_at: now, current_period_end: periodEnd, ...over })]) as never, now);
      const { held, repository } = table({ planId, status: 'trialing', planStartedAt: at(start), trialEndsAt: at(now), periodEnd: at(now) });
      await repository.save(org, read(), at(now + 60_000));
      expect(held.row.paidFrom).toEqual(at(now));
      await repository.save(org, read({ past_due: true }), at(now + 3_600_000));
      expect(held.row).toMatchObject({ status: 'past_due', paidFrom: at(now) });
      // Autumn may no longer list the trial by then; the plan can be ending too
      expect(await repository.save(org, read({ trial_ends_at: null, canceled_at: now }), at(now + 5 * day))).toMatchObject({ status: 'past_due', paidFrom: at(now) });
      expect(held.row.paidFrom).toEqual(at(now + 5 * day));
      // once: not for a payment that fails after that
      await repository.save(org, read({ past_due: true }), at(now + 7 * day));
      await repository.save(org, read(), at(now + 8 * day));
      expect(held.row.paidFrom).toEqual(at(now + 5 * day));
    }
    // the next month's payment failed, not the first: its days are over
    const next = { planId: 'standard', status: 'active', planStartedAt: at(start), trialEndsAt: at(now), periodEnd: at(+dayjs.utc(now).add(2, 'month')), paidFrom: at(now) };
    const { held, repository } = table(next);
    const read = (past_due: boolean) => planState(customer([sub('standard', { started_at: start, past_due, current_period_end: +next.periodEnd })]) as never, now);
    await repository.save(org, read(true), at(now + 31 * day));
    await repository.save(org, read(false), at(now + 33 * day));
    expect(held.row.paidFrom).toEqual(at(now));
  });

  it('keeps the plan they last paid for in full until the next period', async () => {
    const { held, repository } = table(row);
    const plan = (id: string, end: number) => planState(customer([sub(id, { started_at: now, current_period_end: end })]) as never, now);
    await repository.save(org, plan('team_month', now + 5 * day), at(now));
    expect(held.row.paidPlanId).toBe('standard');
    await repository.save(org, plan('pro_month', now + 5 * day), at(now + day));
    expect(held.row).toMatchObject({ planId: 'pro_month', paidPlanId: 'standard' });
    await repository.save(org, plan('pro_month', now + 36 * day), at(now + 5 * day + 60_000));
    expect(held.row.paidPlanId).toBe('pro_month');
  });

  it('still knows it after Autumn has listed no plan for a moment', async () => {
    const { held, repository } = table({ ...row, planId: 'team_month', movedAt: at(now - day), paidPlanId: 'standard' });
    const team = planState(customer([sub('team_month', { started_at: now - day, current_period_end: now + 5 * day })]) as never, now);
    await repository.save(org, planState(customer([]) as never, now), at(now));
    expect(held.row).toMatchObject({ planId: null, status: 'none', paidPlanId: 'standard' });
    await repository.save(org, team, at(now + 60_000));
    expect(held.row).toMatchObject({ planId: 'team_month', paidPlanId: 'standard' });
    // not for a new plan after this one has really ended
    await repository.save(org, planState(customer([]) as never, now), at(now + 6 * day));
    await repository.save(org, planState(customer([sub('pro_month', { started_at: now + 7 * day, current_period_end: now + 37 * day })]) as never, now), at(now + 7 * day));
    expect(held.row).toMatchObject({ planId: 'pro_month', paidPlanId: 'pro_month' });
  });

  it('knows a booked move when it comes, though Autumn listed no plan just before it', async () => {
    const booked = { ...row, planId: 'team_month', periodEnd: at(now + day), nextPlanId: 'standard', nextStartsAt: at(now + day) };
    const standard = (from: number) => planState(customer([sub('standard', { started_at: from, current_period_end: now + 32 * day })]) as never, now);
    const none = planState(customer([]) as never, now);
    const { held, repository } = table(booked);
    await repository.save(org, none, at(now));
    expect(held.row).toMatchObject({ status: 'none', planId: null, nextPlanId: 'standard' });
    expect(await repository.save(org, none, at(now + 60_000))).toBeNull();
    await repository.save(org, standard(now + day), at(now + day + 60_000));
    expect(held.row).toMatchObject({ planId: 'standard', nextPlanId: null, planStartedAt: start, movedAt: at(now + day), paidFrom: trialEnd, paidPlanId: 'standard' });
    // the month after a longer one: still not a move up in the middle of it
    const [from, to] = [Date.UTC(2027, 0, 31, 12), Date.UTC(2027, 1, 28, 12)];
    const short = table({ ...booked, periodEnd: at(from), nextStartsAt: at(from) });
    await short.repository.save(org, none, at(from - 60_000));
    const before = await short.repository.save(org, planState(customer([sub('standard', { started_at: from, current_period_end: to })]) as never, from), at(from + 60_000));
    expect(short.held.row).toMatchObject({ planStartedAt: start, paidPlanId: 'standard' });
    // the last email said their plan had ended, so they hear of this one
    expect(planNotice(before!, { ...before!, status: 'active', planId: 'standard', nextPlanId: null, movedAt: at(from), periodEnd: at(to) }, at(from))).toMatchObject({
      subject: 'You’re now on Standard', lines: ['You’ve moved to Standard, paid by the month. It includes up to 5 connected channels.', '£29 is taken on 28/02/2027, and then every month until you cancel.'] });
    // bought anew at another time, or after a full refund: a new start
    for (const [over, from] of [[{}, now + 5 * day], [{}, now + day + 3 * 3_600_000], [{ refundAskedAt: at(now - day) }, now + day]] as const) {
      const other = table({ ...booked, ...over });
      await other.repository.save(org, none, at(now));
      await other.repository.save(org, standard(from), at(from + 60_000));
      expect(other.held.row).toMatchObject({ planStartedAt: at(from), movedAt: null, refundAskedAt: null });
    }
  });

  it('still knows what was paid in full when they moved up within a day of paying', async () => {
    const [began, moved] = [now - day, now - day / 2];
    const { held, repository } = table({ ...row, planId: 'team_year', movedAt: at(moved), paidPlanId: 'standard_year', periodEnd: dayjs.utc(began).add(1, 'year').toDate() });
    await repository.save(org, planState(customer([]) as never, now), at(now));
    await repository.save(org, planState(customer([sub('team_year', { started_at: moved, current_period_end: +dayjs.utc(began).add(1, 'year') })]) as never, now), at(now + 60_000));
    expect(held.row).toMatchObject({ planId: 'team_year', paidPlanId: 'standard_year' });
  });

  it('doesn’t take a new year for the one they moved up in, when Autumn listed no plan as it began', async () => {
    const { held, repository } = table({ ...row, planId: 'team_year', movedAt: at(now - 100 * day), paidPlanId: 'standard_year', periodEnd: at(now + day) });
    await repository.save(org, planState(customer([]) as never, now), at(now + day - 60_000));
    await repository.save(org, planState(customer([sub('team_year', { started_at: now - 100 * day, current_period_end: +dayjs.utc(now + day).add(1, 'year') })]) as never, now + day), at(now + day + 60_000));
    expect(held.row).toMatchObject({ planId: 'team_year', planStartedAt: start, paidPlanId: 'team_year' });
  });

  it('never lets a refund already asked for be asked again after a move', async () => {
    const { held, repository } = table({ ...row, refundAskedAt: at(now - day) });
    await repository.save(org, planState(customer([sub('team_month', { started_at: now })]) as never, now), at(now));
    expect(held.row.refundAskedAt).toEqual(at(now - day));
  });
});

describe('reminders', () => {
  // half-day steps, as the sweep would find them
  const run = async (days: number, state: (t: number) => Record<string, unknown>[], row: Record<string, unknown> = {}) => {
    const { held, repository } = table(row);
    const sent: string[] = [];
    for (let t = now; t < now + days * day; t += day / 2) {
      await repository.save(org, planState(customer(state(t)) as never, t), at(t));
      const read = held.row as any;
      if (!read.reminderAt || +read.reminderAt > t) continue;
      const payment = reminderPayment(read, read)!;
      expect(await repository.claimReminder(org, at(t))).toBe(true);
      const early = earlyReminder(read, read, payment, at(t));
      sent.push(`${payment.toISOString().slice(0, 10)} ${Math.round((+payment - t) / day * 2) / 2}`);
      if (early) await repository.markEarlyReminded(org, payment, read.reminderFrom, reminderLead(read));
      else await repository.markReminded(org, payment, read.reminderFrom);
    }
    return sent;
  };

  it('never marks a payment that moved to another day while its email was being sent', async () => {
    const [was, moved, reminderFrom] = [at(now + 32 * day), at(now + 20 * day), at(now - 333 * day)];
    const { held, repository } = table({ planId: 'pro_year', status: 'active', periodEnd: moved, reminderFrom, reminderAt: at(now + day) });
    await repository.markEarlyReminded(org, was, reminderFrom, 7.5 * day);
    await repository.markReminded(org, was, reminderFrom);
    expect(held.row).toMatchObject({ reminderFrom, reminderAt: at(now + day), earlyReminderFor: null });
    await repository.markReminded(org, moved, reminderFrom);
    expect(held.row).toMatchObject({ reminderFrom: moved, reminderAt: null });
  });

  it('sends two before each payment for a year, inside the days we promise', async () => {
    const trialOf = (length: number, days: number) => run(days, (t) => {
      const first = now + length * day;
      let end = dayjs.utc(first);
      while (+end <= t) end = end.add(1, 'year');
      return [sub('pro_year', { started_at: now, trial_ends_at: first, current_period_end: t < first ? first : +end })];
    });
    // OURS (2026-12-25): 6 to 5 and 4 to 2 days before the end of a 7-day trial
    expect(await trialOf(7, 783)).toEqual(['2026-12-27 5.5', '2026-12-27 3', '2027-12-27 32.5', '2027-12-27 7.5', '2028-12-27 32.5', '2028-12-27 7.5']);
    // one that started when it was 14 days keeps the days it was promised
    expect(await trialOf(14, 60)).toEqual(['2027-01-03 11', '2027-01-03 7.5']);
  });

  // OURS (2026-12-28)
  it('still sends two before a payment for a year once a booked change is taken back', async () => {
    const row = { planId: 'team_year', status: 'active', planStartedAt: at(now - 300 * day), paidFrom: at(now - 300 * day), reminderFrom: at(now - 300 * day) };
    const state = (until: number) => (t: number) => [sub('team_year', { started_at: now - 300 * day, current_period_end: now + 65 * day }),
      ...(t >= now + day && t < until ? [booked('pro_month', { started_at: now + 65 * day })] : [])];
    const both = await run(60, state(0), row);
    expect(both.map((s) => s.split(' ')[1])).toEqual(['32.5', '7.5']);
    expect(await run(60, state(now + 5 * day), row)).toEqual(both);
  });

  it('sends one before the first payment of a plan they moved to, and none twice when it was booked late', async () => {
    const row = { planId: 'team_month', status: 'active', planStartedAt: at(now - 70 * day), paidFrom: at(now - 56 * day), reminderFrom: at(now - 56 * day) };
    const state = (from: number) => (t: number) => t < now + 10 * day
      ? [sub('team_month', { started_at: now - 70 * day }), ...(t >= from ? [booked('standard')] : [])]
      : [sub('standard', { started_at: now + 10 * day, current_period_end: now + 41 * day })];
    expect(await run(60, state(now), row)).toEqual(['2026-12-30 7.5']);
    // five days before: the email that confirms it says the same
    expect(await run(60, state(now + 5 * day), row)).toEqual([]);
    // taken back: nothing to say about an ordinary month
    expect(await run(30, (t) => [sub('team_month', { started_at: now - 70 * day, current_period_end: now + 40 * day }), ...(t < now + day ? [booked('standard', { started_at: now + 40 * day })] : [])], row)).toEqual([]);
  });

  it('sends both for a year they asked to move to, and counts the email that confirms a late one', async () => {
    const row = { planId: 'team_year', status: 'active', planStartedAt: at(now - 260 * day), paidFrom: at(now - 260 * day), reminderFrom: at(now - 260 * day) };
    const ends = now + 100 * day;
    const state = (from: number) => (t: number) => t < ends
      ? [sub('team_year', { started_at: now - 260 * day, current_period_end: ends }), ...(t >= from ? [booked('standard_year', { started_at: ends })] : [])]
      : [sub('standard_year', { started_at: ends, current_period_end: +dayjs.utc(ends).add(1, 'year') })];
    expect(await run(120, state(now), row)).toEqual(['2027-03-30 32.5', '2027-03-30 7.5']);
    // twenty days before: the first had gone out for the plan they had
    expect(await run(120, state(now + 80 * day), row)).toEqual(['2027-03-30 32.5', '2027-03-30 7.5']);
    // from a month to a year there are never 28 days left
    const month = { ...row, planId: 'standard' };
    expect(await run(20, (t) => t < now + 10 * day ? [sub('standard', { started_at: now - 260 * day }), booked('standard_year')]
      : [sub('standard_year', { started_at: now + 10 * day, current_period_end: +dayjs.utc(now + 10 * day).add(1, 'year') })], month)).toEqual(['2026-12-30 7.5']);
  });

  it('says how much more it is after a move up', async () => {
    const payment = at(now + 7 * day);
    const row = { status: 'active', planId: 'team_year', paidPlanId: 'standard_year', nextPlanId: null, trialEndsAt: null, periodEnd: payment, planStartedAt: at(now - 358 * day),
      reminderFrom: at(now - 358 * day), earlyReminderFor: payment, currency: 'gbp', carriedTrialEndsAt: null, refundAskedAt: null };
    const repository = { find: vi.fn().mockResolvedValue(row), closure: vi.fn().mockResolvedValue(null), owner: vi.fn().mockResolvedValue({ email: 'jo@bakery.test' }), markReminded: vi.fn() };
    const emails = { sendEmailSync: vi.fn().mockResolvedValue(true), hasProvider: () => true };
    const notices = new AutumnNotices(repository as never, {} as never, emails as never);
    await notices.remind(org);
    expect(emails.sendEmailSync.mock.calls[0][2]).toContain('Your last full payment was £278, for Standard. This one is £96 more, because you’ve moved to Team since.');
    for (const paidPlanId of ['team_year', null]) {
      repository.find.mockResolvedValue({ ...row, paidPlanId });
      await notices.remind(org);
      expect(emails.sendEmailSync.mock.lastCall![2]).toContain('A year was £374 last time too, so the price hasn’t gone up.');
    }
  });

  it('says which plan and how much, and what they pay now when it changes', () => {
    const payment = at(Date.UTC(2027, 5, 20, 12));
    const year = paymentReminder({ payment, first: false, currency: 'GBP', monthlyFrom: at(now), offer: offer('team_year') });
    expect(year.subject).toBe('Reminder: £374 will be taken on 20/06/2027 for Kanosena Team');
    expect(year.lines.join(' ')).toContain('£374 is taken every year until you cancel. The next payment after this one is on 20/06/2028.');
    const moved = paymentReminder({ payment, first: false, currency: 'GBP', monthlyFrom: at(now), offer: offer('standard'), was: offer('team_month') }).lines.join(' ');
    expect(moved).toContain('You’ve asked to move from Team, paid by the month, to Standard, paid by the month, on 20/06/2027.');
    expect(moved).toContain('You now pay £39 a month.');
    expect(moved).not.toContain('Your last payment was');
    // a year that began in a shorter month than they first paid in: the months
    // are counted from the day it ends (Autumn's test side, 27/12/2026)
    const monthly = paymentReminder({ payment: new Date('2028-04-30T13:30:00Z'), first: false, currency: 'GBP', monthlyFrom: new Date('2027-01-31T12:00:00Z'), offer: offer('standard'), was: offer('standard_year') });
    expect(monthly.lines.join(' ')).toContain('The next payment after this one is on 30/05/2028.');
    // it costs more: how much, from what they last paid in full
    const dearer = (paid?: string) => paymentReminder({ payment, first: false, currency: 'GBP', monthlyFrom: at(now), offer: offer('pro_year'), was: offer('team_month'), ...(paid && { paid: offer(paid) }) }).lines[2];
    expect(dearer('standard')).toBe('Your last full payment was £29, for Standard. This one is £441 more, because of that move.');
    expect(paymentReminder({ payment, first: false, currency: 'GBP', monthlyFrom: at(now), offer: offer('team_month'), was: offer('ultimate_month'), paid: offer('standard') }).lines[2]).toBe(
      'Your last full payment was £29, for Standard. This one is £10 more.');
    expect(dearer()).toBe('Your last full payment was £39, for Team. This one is £431 more, because of that move.');
  });

  it('marks the earlier one apart from the later one', async () => {
    const payment = at(now + 32 * day);
    const row = { status: 'active', planId: 'pro_year', nextPlanId: null, trialEndsAt: null, periodEnd: payment, planStartedAt: at(now - 330 * day),
      reminderFrom: at(now - 330 * day), earlyReminderFor: null, currency: 'gbp', carriedTrialEndsAt: null, refundAskedAt: null };
    const repository = { find: vi.fn().mockResolvedValue(row), closure: vi.fn().mockResolvedValue(null),
      owner: vi.fn().mockResolvedValue({ email: 'jo@bakery.test' }), markReminded: vi.fn(), markEarlyReminded: vi.fn() };
    const emails = { sendEmailSync: vi.fn().mockResolvedValue(true), hasProvider: () => true };
    const notices = new AutumnNotices(repository as never, {} as never, emails as never);
    await notices.remind(org);
    expect(emails.sendEmailSync.mock.calls[0][1]).toContain('£470');
    expect(repository.markEarlyReminded).toHaveBeenCalledWith(org, payment, row.reminderFrom, 7.5 * day);
    // the later one isn't sent until its own time
    repository.find.mockResolvedValue({ ...row, earlyReminderFor: payment });
    await notices.remind(org);
    expect(emails.sendEmailSync).toHaveBeenCalledTimes(1);
    vi.setSystemTime(+payment - 7 * day);
    await notices.remind(org);
    expect(repository.markReminded).toHaveBeenCalledWith(org, payment, row.reminderFrom);
  });
});

describe('what a business is told', () => {
  const plan = (over: Partial<PlanMoment> = {}) => ({ status: 'active', ending: false, startedAt: at(now - 40 * day), trialEndsAt: null, periodEnd: at(now + 10 * day),
    planId: 'standard', nextPlanId: null, nextStartsAt: null, paidFrom: at(now - 26 * day), currency: 'gbp', ...over }) as PlanMoment;

  it('confirms a move up, a move that is booked, one that has happened and one taken back', () => {
    const up = planNotice(plan(), plan({ planId: 'team_month' }))!;
    expect(up).toMatchObject({ subject: 'You’re now on Team', email: true });
    expect(up.lines.join(' ')).toContain('You paid the difference for the rest of the month today.');
    expect(up.lines.join(' ')).toContain('£39 is taken on 30/12/2026, and then every month until you cancel.');
    const waiting = plan({ planId: 'team_month', nextPlanId: 'standard', nextStartsAt: at(now + 10 * day) });
    const later = planNotice(plan({ planId: 'team_month' }), waiting)!;
    expect(later.subject).toBe('You’re moving to Standard on 30/12/2026');
    expect(later.lines.join(' ')).toContain('Until you move, you can’t connect more than 5.');
    expect(later.lines.join(' ')).toContain('£29 is taken on 30/12/2026, and then every month until you cancel.');
    const done = planNotice(waiting, plan({ periodEnd: at(now + 41 * day) }))!;
    expect(done.subject).toBe('You’re now on Standard');
    expect(done.lines.join(' ')).not.toContain('difference');
    // taken back: said by the plan screen, because cancelling takes it back too on its way
    expect(planNotice(waiting, plan({ planId: 'team_month' }))).toBeNull();
    expect(stayNotice(waiting as never, at(now + 10 * day))).toMatchObject({ subject: 'You’re staying on Team', lines: [
      'You’ve taken back your move to Standard, so you stay on Team.', '£39 is taken on 30/12/2026, and then every month until you cancel.'] });
    // paying by the year, from today
    const year = planNotice(plan(), plan({ planId: 'standard_year', periodEnd: at(+dayjs.utc(now).add(1, 'year')) }))!;
    expect(year.subject).toBe('You now pay for Standard by the year');
    expect(year.lines).toEqual([
      'You’ve changed from paying for Standard by the month to paying by the year. It includes up to 5 connected channels.',
      'You paid for the year today, less the rest of the month you’d already paid for.',
      '£278 is taken on 20/12/2027, and then every year until you cancel.',
    ]);
    // put back on the smaller plan by a person: nothing was paid
    expect(planNotice(plan({ planId: 'team_month' }), plan())!.lines.join(' ')).not.toContain('difference');
    // cancelled while a move was booked: one email, about the cancellation
    expect(planNotice(waiting, plan({ planId: 'team_month', status: 'canceling', ending: true }))?.subject).toBe('Your Team plan has been cancelled');
    expect(planNotice(plan({ planId: 'team_month' }), plan({ planId: 'team_month' }))).toBeNull();
  });

  it('says all a reminder would when it is booked too late for one', () => {
    const soon = { periodEnd: at(now + 3 * day), paidPlanId: 'standard' };
    const late = planNotice(plan(soon), plan({ ...soon, nextPlanId: 'team_year', nextStartsAt: soon.periodEnd }), at(now))!;
    expect(late.lines).toEqual([
      'You keep Standard, paid by the month, until then, and nothing has been taken today. After that you’re on Team, paid by the year.',
      'Your plan renews on 23/12/2026. Unless you cancel before then, £374 is taken that day.',
      'Your last full payment was £29, for Standard. This one is £345 more, because of that move.',
      'After that, £374 is taken every year until you cancel. The next payment after this one is on 23/12/2027.',
      'If you don’t cancel in time, the least you’ll pay on top of what you’ve paid already is £374.',
      'To stop this payment, cancel by the end of 22/12/2026 (UK time). Choose “Cancel plan” on Plan and usage, or email support@kanosena.com.',
      'Team includes up to 10 connected channels.',
    ]);
    // ten days before is too late for the earlier one before a year, but in time for the only one before a month
    const booked = (nextPlanId: string) => planNotice(plan(), plan({ nextPlanId, nextStartsAt: at(now + 10 * day) }), at(now))!.lines;
    expect(booked('team_year')).toHaveLength(7);
    expect(booked('team_month')).toHaveLength(3);
  });

  it('talks about how it is paid for when only that changes', () => {
    const waiting = plan({ nextPlanId: 'standard_year', nextStartsAt: at(now + 10 * day) });
    expect(planNotice(plan(), waiting)?.subject).toBe('You’re changing to paying for Standard by the year on 30/12/2026');
    const done = planNotice(waiting, plan({ planId: 'standard_year', periodEnd: at(now + 375 * day) }))!;
    expect(done.subject).toBe('You now pay for Standard by the year');
    expect(done.lines[0]).toContain('You’ve changed from paying for Standard by the month to paying by the year.');
    expect(stayNotice(waiting as never, null)).toMatchObject({ subject: 'Your Standard plan stays paid by the month', lines: [
      'You’ve taken back your change, so Standard stays paid by the month.', '£29 is taken every month until you cancel.'] });
    expect(moveAgreement({ from: offer('standard'), to: offer('standard_year'), today: null, on: at(now + 10 * day), currency: 'GBP' })[0]).toBe(
      'Nothing is taken today. You keep paying by the month until the month you’ve paid for ends, and you start paying for Standard by the year on 30/12/2026.');
  });

  it('names team members only while they can be invited', () => {
    const lines = (from: string, to: string) => moveAgreement({ from: offer(from), to: offer(to), today: null, on: at(now + 10 * day), currency: 'GBP' }).join(' ');
    const paused = 'Standard doesn’t include team members. When you move, anyone who joined by invitation is paused and can’t open the business.';
    const down = () => planNotice(plan({ planId: 'team_month' }), plan({ planId: 'team_month', nextPlanId: 'standard', nextStartsAt: at(now + 10 * day) }))!.lines.join(' ');
    const starts = (id: string) => planAgreement({ starts: at(now), firstPayment: null, currency: 'GBP', offer: offer(id) }).full[0].lines[0];
    const all = () => [lines('standard', 'team_month'), lines('team_month', 'standard'), down(), starts('pro_year')].join(' ');
    expect(all()).not.toMatch(/invit/);
    vi.stubEnv('OURS_TEAM_INVITES', 'true');
    expect(lines('standard', 'team_month')).toContain('Team includes up to 10 connected channels, and you can invite your team.');
    expect(lines('team_month', 'pro_month')).not.toContain('paused');
    expect(lines('team_month', 'standard')).toContain(`Standard includes up to 5 connected channels. Until you move, you can’t connect more than 5. ${paused}`);
    expect(down()).toContain(paused);
    expect(starts('pro_year')).toContain('It includes up to 30 connected channels, and you can invite your team.');
    expect(starts('standard')).toContain('It includes up to 5 connected channels.');
  });

  it('names the plan that ended', () => {
    const gone = plan({ status: 'none', planId: null, startedAt: null });
    expect(planNotice(plan({ planId: 'pro_month' }), gone)).toMatchObject({ subject: 'Your Pro plan has ended', action: 'To carry on, choose a plan on Plan and usage:' });
  });

  it('gives notice of the 14 days on the first day of every year, on its own', () => {
    const year = plan({ planId: 'team_year', periodEnd: at(+dayjs.utc(now).add(1, 'year')) });
    const renewed = paidNotice({ ...year, periodEnd: at(now), paidFrom: at(+dayjs.utc(now).subtract(1, 'year')) }, year, at(now + 60_000))!;
    expect(renewed.mail?.subject).toBe('You can cancel Kanosena Team for a full refund until 03/01/2027');
    expect(renewed.mail?.lines[0]).toBe('Your Team plan has renewed for another year, which started on 20/12/2026.');
    expect(renewed.mail?.lines.join(' ')).toContain('we refund your £374 payment in full');
    // its payment failed at first: the 14 days are from then, the year isn't
    const late = paidNotice({ ...year, status: 'past_due', paidFrom: at(now) }, year, at(now + 10 * day))!;
    expect(late.mail?.subject).toContain('until 13/01/2027');
    expect(late.mail?.lines[0]).toBe('Your Team plan has renewed for another year, which started on 20/12/2026.');
    const moved = paidNotice(plan({ periodEnd: at(now) }), year, at(now + 60_000))!;
    expect(moved.mail?.lines[0]).toBe('You now pay for Team by the year, and your first year started on 20/12/2026.');
    expect(moved.mail?.lines[3]).toBe('If you do, your plan ends straight away and we refund everything you’ve paid for the year, with anything taken off it for your last plan, ' +
      'to the card you paid with, within 14 days. We take nothing off for the days you used.');
    // from one plan to another, both paid by the year
    const other = paidNotice({ ...year, planId: 'pro_year', periodEnd: at(now), paidFrom: at(+dayjs.utc(now).subtract(1, 'year')) }, { ...year, movedAt: at(now) }, at(now + 60_000))!;
    expect(other.mail?.lines[0]).toBe('You now pay for Team by the year, and your first year started on 20/12/2026.');
    // told once, never for a month, and not after a refund was asked for
    expect(paidNotice({ ...year, paidFrom: at(now) }, year, at(now + day))).toBeNull();
    expect(paidNotice(plan({ periodEnd: at(now) }), plan(), at(now + 60_000))).toBeNull();
    expect(paidNotice({ ...year, paidFrom: at(now - 366 * day), refundAskedAt: at(now - day) } as PlanMoment, year, at(now + 60_000))).toBeNull();
  });

  it('puts a year’s own terms in what must be read first', () => {
    const text = (id: string) => {
      const { key, full } = planAgreement({ starts: at(now), firstPayment: at(now + 7 * day), currency: 'GBP', offer: offer(id) });
      return [...key, ...full.flatMap((s) => [s.heading, ...s.lines])].join('\n');
    };
    const year = text('pro_year');
    for (const words of ['£470 is taken every year', 'two reminders before each payment: for your first payment, one 6 to 5 days before it and one 4 to 2 days before it, and for later payments, one 35 to 28 days before it and one 8 to 5 days before it.', 'up to 30 connected channels',
      'Each time your plan renews for another year, you can cancel for any reason until the end of the 14th day after it renews',
      'We don’t refund the rest of a year once its 14 days are over.', 'Changing your plan']) expect(year).toContain(words);
    for (const words of ['every month', '120 days', 'the month you’ve paid for', '£29']) expect(year).not.toContain(words);
    expect(text('standard')).toContain('120 days');
    const change = 'you pay the difference for the rest of the month that day. Paying by the year starts straight away too: you pay for the year that day, ' +
      'less the rest of the month you’ve already paid for, and you have 14 days for a full refund. Any other move happens when the month you’ve paid for ends';
    expect(text('standard')).toContain(change);
    expect(year).not.toContain('Paying by the year starts');
    // with nothing left to remind about before a payment taken today
    expect(planAgreement({ starts: at(now), firstPayment: null, currency: 'GBP', offer: offer('pro_year') }).key.join(' ')).toContain('two reminders before each later payment: one');
    vi.stubEnv('OURS_BIGGER_PLANS', '');
    expect(text('standard')).not.toContain('Changing your plan');
  });
});

describe('moving', () => {
  const request = vi.fn<typeof fetch>();
  const calls = () => request.mock.calls.map(([url, options]) => ({ method: String(url).split('/v1/')[1], body: JSON.parse(String(options?.body)) }));
  const writes = () => calls().filter((c) => !['customers.get', 'billing.preview_attach'].includes(c.method));
  const ends = '2026-12-30';

  const setup = (subs: unknown[], { row = {}, total = 0, extra = {}, channels = 3, attach = {} as object, hold = false, next = {} } = {}) => {
    // what Autumn quotes for a year that starts today
    const year = (options?: RequestInit) => {
      const { plan_id, billing_cycle_anchor } = JSON.parse(String(options?.body));
      return billing_cycle_anchor === 'now' ? { next_cycle: { starts_at: +dayjs.utc(now).add(1, 'year'), total: offer(plan_id).minor / 100, ...next } } : {};
    };
    request.mockReset().mockImplementation(async (url, options) => new Response(JSON.stringify(
      String(url).endsWith('customers.get') ? customer(subs, extra)
        : String(url).endsWith('preview_attach') ? { customer_id: org, currency: 'gbp', total, ...year(options) }
        : { customer_id: org, payment_url: null, ...attach })));
    vi.stubGlobal('fetch', request);
    const { planId, nextPlanId } = planState(customer(subs) as never, now);
    const saved = { organizationId: org, state: 'ready', planId, nextPlanId, status: 'active', ending: false, trialEndsAt: null, periodEnd: at(now + 10 * day),
      planStartedAt: at(now - 40 * day), paidFrom: at(now - 26 * day), refundAskedAt: null, carriedTrialEndsAt: null, currency: 'gbp', ...row };
    const repository = {
      find: vi.fn().mockResolvedValue(saved), closure: vi.fn().mockResolvedValue(null), reversalHold: vi.fn().mockResolvedValue(hold),
      fenceChange: vi.fn().mockResolvedValue(at(now + 120_000)), clearChange: vi.fn().mockResolvedValue(undefined),
      owner: vi.fn().mockResolvedValue({ name: 'Bakery', email: 'jo@bakery.test' }), trialOpen: vi.fn().mockResolvedValue(true),
      claimTrial: vi.fn().mockResolvedValue(true), saveCountry: vi.fn(), saveTrialPosts: vi.fn(), refundedInvoices: vi.fn().mockResolvedValue([]), askRefund: vi.fn().mockResolvedValue(true),
    };
    const plans = { channelsUsed: vi.fn().mockResolvedValue(channels), noteReview: vi.fn().mockResolvedValue(undefined) };
    const notices = { refundAsked: vi.fn(), stayed: vi.fn() };
    const subscription = new AutumnSubscription(repository as never, { keep: async (_o: string, plan: unknown) => plan, noteUnpaid: async () => undefined } as never, plans as never, notices as never, {} as never);
    vi.spyOn(subscription['logger'], 'error').mockImplementation(() => undefined);
    return { subscription, repository, plans, notices };
  };
  const refused = (work: Promise<unknown>) => work.then(() => 'went through', (e) => e.response as string);

  it('to a bigger plan: shows the difference, takes it today, and never starts a trial', async () => {
    const { subscription } = setup([sub('standard')], { total: 3.27 });
    const quote = await subscription.quoteMove(org, true, 'team_month');
    expect(quote).toMatchObject({ plan: 'team_month', today: 327, currency: 'GBP', on: ends });
    expect(quote.lines[0]).toBe('You move to Team straight away. We take £3.27 today: the difference in price for the rest of the month you’ve already paid for.');
    expect(quote.lines[1]).toContain('From 30/12/2026, £39 is taken every month.');
    expect(writes()).toEqual([]);
    await subscription.move(org, true, 'team_month', 'card:visa:4242', { today: 327, on: ends });
    expect(writes()).toEqual([{ method: 'billing.attach', body: {
      customer_id: org, plan_id: 'team_month', redirect_mode: 'if_required', free_trial: null, plan_schedule: 'immediate', proration_behavior: 'prorate_immediately',
      success_url: 'https://app.example.test/plan?checkout=success',
      checkout_session_params: { allow_promotion_codes: false, adaptive_pricing: { enabled: false } } } }]);
  });

  it('to a smaller plan or to paying by the month: takes nothing today', async () => {
    for (const [from, to] of [['team_month', 'standard'], ['team_year', 'standard_year'], ['team_year', 'team_month'], ['standard_year', 'pro_month']] as const) {
      const { subscription } = setup([sub(from)]);
      const quote = await subscription.quoteMove(org, true, to);
      expect(quote).toMatchObject({ today: null, on: ends });
      expect(quote.lines[0]).toContain('Nothing is taken today.');
      await subscription.move(org, true, to, null, { today: null, on: ends });
      expect(writes()).toHaveLength(1);
      expect(writes()[0].body).toMatchObject({ plan_id: to, plan_schedule: 'end_of_cycle', free_trial: null });
      expect(writes()[0].body).not.toHaveProperty('proration_behavior');
    }
  });

  // booked for later, Stripe would cut the first year short and charge less than we say
  it('to paying by the year: starts a whole year today, for no more than it said', async () => {
    const yearOn = '2027-12-20';
    // ten days left of the month: £9.67 of £29
    const { subscription } = setup([sub('standard')], { total: 268.33 });
    const quote = await subscription.quoteMove(org, true, 'standard_year');
    // an hour's worth more, and nothing else about it
    expect(quote).toEqual({ plan: 'standard_year', today: 26838, currency: 'GBP', on: yearOn, lines: expect.any(Array) });
    expect(quote.lines).toEqual([
      'You start paying for Standard by the year straight away. We take up to £268.38 today: £278 for the year, less at least £9.62 for the rest of the month you’ve already paid for. ' +
        'We work it out to the minute when you confirm, so it can be a few pence less.',
      'From 20/12/2027, £278 is taken every year. The plan carries on, and so do the payments, until you cancel.',
      'Standard includes up to 5 connected channels.',
      'Changed your mind? Choose “Cancel for a full refund” within 14 days. Your plan ends straight away, and we’ll refund everything you’ve paid for the year: what we take today, and what we take off for the rest of the month.',
      'After those 14 days we don’t refund the rest of the year. You can still cancel, and your plan then ends with the year you’ve paid for.',
      'We’ll email you two reminders before each later payment for a year: one 35 to 28 days before it, and one 8 to 5 days before it.',
      expect.stringContaining('To cancel, choose “Cancel plan”'),
    ]);
    expect(writes()).toEqual([]);
    await subscription.move(org, true, 'standard_year', 'card:visa:4242', { today: quote.today, on: yearOn });
    expect(writes()).toEqual([{ method: 'billing.attach', body: {
      customer_id: org, plan_id: 'standard_year', redirect_mode: 'if_required', free_trial: null,
      plan_schedule: 'immediate', proration_behavior: 'prorate_immediately', billing_cycle_anchor: 'now',
      success_url: 'https://app.example.test/plan?checkout=success',
      checkout_session_params: { allow_promotion_codes: false, adaptive_pricing: { enabled: false } } } }]);
    // the credit went down while they read: fine up to what they were shown
    const later = setup([sub('standard')], { total: 268.38 });
    await later.subscription.move(org, true, 'standard_year', 'card:visa:4242', { today: 26838, on: yearOn });
    expect(writes()).toHaveLength(1);
    const over = setup([sub('standard')], { total: 268.39 });
    expect(await refused(over.subscription.move(org, true, 'standard_year', 'card:visa:4242', { today: 26838, on: yearOn }))).toContain('has changed');
    expect(writes()).toEqual([]);
    // nothing left of the month
    const last = await setup([sub('standard')], { total: 278 }).subscription.quoteMove(org, true, 'standard_year');
    expect(last.today).toBe(27800);
    expect(last.lines[0]).toBe('You start paying for Standard by the year straight away. We take £278 today, for the year.');
    expect(last.lines[3]).toContain('we’ll refund everything you’ve paid for the year.');
  });

  it('to another plan paid by the year: today as well, and a smaller one only with few enough channels', async () => {
    const up = await setup([sub('standard')], { total: 364.33 }).subscription.quoteMove(org, true, 'team_year');
    expect(up.lines[0]).toContain('You move to Team, paid by the year, straight away. We take up to £364.38 today: £374 for the year');
    const down = await setup([sub('pro_month')], { total: 261.67 }).subscription.quoteMove(org, true, 'standard_year');
    expect(down.lines[0]).toContain('You move to Standard, paid by the year, straight away.');
    expect(down.lines).toContain('Standard includes up to 5 connected channels.');
    expect(await refused(setup([sub('pro_month')], { channels: 7 }).subscription.quoteMove(org, true, 'standard_year'))).toContain('Remove 2 first');
    // the same refusals as any move
    const trial = [sub('standard', { trial_ends_at: now + 5 * day, current_period_end: now + 5 * day })];
    expect(await refused(setup(trial, { row: { trialEndsAt: at(now + 5 * day) } }).subscription.quoteMove(org, true, 'standard_year'))).toContain('once your free trial ends');
    expect(await refused(setup([sub('team_month'), booked('standard')]).subscription.quoteMove(org, true, 'team_year'))).toContain('Take that back first');
    expect(calls().map((c) => c.method)).toEqual(['customers.get']);
    expect((await setup([sub('standard')]).subscription.overview(org, true)).offers).toHaveLength(8);
  });

  it('starts one year when the button is pressed twice', async () => {
    const { subscription } = setup([sub('standard')], { total: 268.33 });
    const press = () => refused(subscription.move(org, true, 'standard_year', 'card:visa:4242', { today: 26838, on: '2027-12-20' }));
    expect((await Promise.all([press(), press()])).sort()).toEqual(['We’re already changing your plan. Please wait a moment.', 'went through']);
    expect(writes()).toHaveLength(1);
  });

  it('goes to Stripe’s page to pay when the card is declined, and changes nothing itself', async () => {
    const page = 'https://invoice.stripe.com/i/acct_1/test_1';
    const { subscription, repository } = setup([sub('standard')], { total: 268.33, attach: { payment_url: page, required_action: { code: 'payment_failed', reason: 'Your card was declined.' } } });
    const reply = await subscription.move(org, true, 'standard_year', 'card:visa:4242', { today: 26838, on: '2027-12-20' });
    expect(reply).toMatchObject({ redirect: page, planId: 'standard', status: 'active', interval: 'month' });
    expect(repository.clearChange).toHaveBeenCalled();
  });

  it('voids what a declined card left to pay before the next try, or takes nothing', async () => {
    const left = (over = {}) => ({ id: 'inv_1', stripe_id: 'in_1', plan_ids: ['standard_year'], status: 'open', total: 249, currency: 'gbp', created_at: now - 5 * 60_000, hosted_invoice_url: null, ...over });
    const again = async (invoices: unknown[], voided: object, today = 327, over = {}) => {
      const { subscription } = setup([sub('standard', over)], { total: 3.27, extra: { invoices } });
      const answer = request.getMockImplementation()!;
      request.mockImplementation(async (url, init) => (String(url).endsWith('/invoices.void') ? new Response(JSON.stringify(voided)) : answer(url, init)));
      return subscription.move(org, true, 'team_month', 'card:visa:4242', { today, on: ends }).then(() => 'moved', (e) => e.message);
    };
    const gone = { invoice: { id: 'inv_1', status: 'void' } };
    expect(await again([left()], gone)).toBe('moved');
    expect(writes().map((c) => [c.method, c.body.invoice_id ?? c.body.plan_id])).toEqual([['invoices.void', 'inv_1'], ['billing.attach', 'team_month']]);
    // the price is checked once it's gone, because it can be another one until then
    const order = calls().map((c) => c.method);
    expect(order.indexOf('invoices.void')).toBeLessThan(order.lastIndexOf('billing.preview_attach'));
    expect(await again([left()], gone, 300)).toContain('has changed');
    expect(writes().map((c) => c.method)).toEqual(['invoices.void']);
    // a renewal that failed: refused, and still there to be paid
    expect(await again([left({ plan_ids: ['standard'] })], gone, 327, { past_due: true })).toContain('Your last payment didn’t go through');
    expect(writes()).toEqual([]);
    // paid in the meantime, or nothing to name it by
    for (const [invoice, answer] of [[left(), { invoice: { id: 'inv_1', status: 'paid' } }], [left({ id: undefined }), gone]] as const) {
      expect(await again([invoice], answer)).toContain('We didn’t get a clear answer from billing');
      expect(writes().some((c) => c.method === 'billing.attach')).toBe(false);
    }
    // paid, void, another product's, or an old one: left alone
    const others = [left({ status: 'paid' }), left({ status: 'void' }), left({ plan_ids: ['else'] }), left({ created_at: now - 3 * day })];
    expect(await again(others, gone)).toBe('moved');
    expect(writes().map((c) => c.method)).toEqual(['billing.attach']);
  });

  it('gives a change that may charge a card longer to answer than the rest', async () => {
    const limit = vi.spyOn(AbortSignal, 'timeout');
    const { subscription } = setup([sub('standard')], { total: 3.27 });
    await subscription.move(org, true, 'team_month', 'card:visa:4242', { today: 327, on: ends });
    expect(calls().map(({ method }, i) => [method, limit.mock.calls[i][0]])).toEqual([
      ['customers.get', 8000], ['billing.preview_attach', 8000], ['billing.attach', 25_000], ['customers.get', 8000]]);
    limit.mockRestore();
  });

  it('waits for a free trial to end: Autumn would end it there and then', async () => {
    const ending = at(now + 10 * day);
    for (const to of ['ultimate_month', 'standard_year']) {
      const { subscription } = setup([sub('standard', { trial_ends_at: +ending })], { row: { status: 'trialing', trialEndsAt: ending, paidFrom: null } });
      const why = 'You can change plan once your free trial ends on 30/12/2026.';
      expect(await refused(subscription.quoteMove(org, true, to))).toBe(why);
      expect(await refused(subscription.move(org, true, to, null, { today: null, on: ends }))).toBe(why);
      expect(calls().every((c) => c.method === 'customers.get')).toBe(true);
    }
    // over, but Stripe hasn't started the first paid month yet
    const over = at(now - 60_000);
    const { subscription } = setup([sub('standard', { trial_ends_at: +over, current_period_end: +over })], { row: { trialEndsAt: over, periodEnd: over, paidFrom: null } });
    expect(await refused(subscription.quoteMove(org, true, 'team_month'))).toContain('has just ended');
  });

  it('takes nothing when it would cost more than was shown, on another day or with another card', async () => {
    const shown = { today: 327, on: ends };
    for (const [total, paysWith, was] of [[3.28, 'card:visa:4242', shown], [3.27, 'card:visa:1111', shown], [3.27, null, shown],
      [3.27, 'card:visa:4242', { ...shown, on: '2026-12-29' }], [3.27, 'card:visa:4242', { today: null, on: ends }]] as const) {
      const { subscription } = setup([sub('standard')], { total });
      expect(await refused(subscription.move(org, true, 'team_month', paysWith, was))).toContain('changed');
      expect(writes()).toEqual([]);
    }
    // several cards and none the default, so the screen named none
    const cards = [{ ...visa, is_default: false }, { ...visa, is_default: false, card: { ...visa.card, last4: '1111' } }];
    const several = setup([sub('standard')], { total: 3.27, extra: { payment_methods: cards } });
    expect(await refused(several.subscription.move(org, true, 'team_month', null, shown))).toContain('more than one saved payment method');
    expect(writes()).toEqual([]);
    // a little less, as the month goes by
    const { subscription } = setup([sub('standard')], { total: 3.26 });
    await subscription.move(org, true, 'team_month', 'card:visa:4242', shown);
    expect(writes()).toHaveLength(1);
  });

  it('offers nothing Autumn prices in a way we didn’t say', async () => {
    for (const [from, to, total] of [['standard', 'team_month', -1], ['standard', 'team_month', 39.01], ['team_month', 'standard', 29], ['team_year', 'team_month', -5],
      // more than the year, or more than a month off it
      ['standard', 'standard_year', 278.01], ['standard', 'standard_year', 248.99]] as const) {
      const { subscription } = setup([sub(from)], { total });
      expect(await refused(subscription.quoteMove(org, true, to))).toContain('couldn’t work out');
    }
    // a first year cut short, a next payment at another price, or none at all
    for (const next of [{ starts_at: now + 340 * day }, { total: 254.39 }, { starts_at: undefined, total: undefined }]) {
      const { subscription } = setup([sub('standard')], { total: 268.33, next });
      expect(await refused(subscription.quoteMove(org, true, 'standard_year'))).not.toContain('went through');
    }
  });

  it('says why when a plan can’t be changed, and changes nothing', async () => {
    const cases: [string, unknown[], string, object][] = [
      ['don’t have a plan', [], 'team_month', {}],
      ['already have Team', [sub('team_month')], 'team_month', {}],
      ['Keep it first', [sub('standard', { canceled_at: now })], 'team_month', {}],
      ['didn’t go through', [sub('standard', { past_due: true })], 'team_month', {}],
      ['already asked to move to Standard', [sub('team_month'), booked('standard')], 'pro_month', {}],
      ['already cancelled for a full refund', [sub('standard')], 'team_month', { row: { refundAskedAt: at(now), paidFrom: at(now) } }],
      ['already ended', [sub('standard')], 'team_month', { row: { refundAskedAt: at(now), paidFrom: null } }],
      ['a refund or a payment dispute', [sub('standard')], 'team_month', { hold: true }],
      ['once your free trial ends', [sub('standard', { trial_ends_at: now + 10 * day })], 'team_month', { row: { status: 'trialing', trialEndsAt: at(now + 10 * day), carriedTrialEndsAt: at(now + 10 * day) } }],
      ['Standard includes 5 connected channels and you have 7. Remove 2 first', [sub('team_month')], 'standard', { channels: 7 }],
      ['isn’t on sale', [sub('standard')], 'starter', {}],
    ];
    for (const [why, subs, to, options] of cases) {
      const { subscription } = setup(subs, options);
      expect(await refused(subscription.quoteMove(org, true, to))).toContain(why);
      expect(await refused(subscription.move(org, true, to, 'card:visa:4242', { today: 0, on: ends }))).toContain(why);
      expect(writes()).toEqual([]);
    }
    // OURS (2026-12-27): a refund of the plan they have now, or any dispute. The
    // row still has the earlier plan
    const held = setup([sub('standard', { started_at: now - 1000 })], { hold: true, row: { status: 'none' } });
    await refused(held.subscription.quoteMove(org, true, 'team_month'));
    expect(held.repository.reversalHold.mock.calls).toEqual([[org, at(now - 1000), true]]);
    const { subscription } = setup([sub('standard')]);
    expect(await refused(subscription.quoteMove(org, false, 'team_month'))).toContain('Only an admin');
    vi.stubEnv('OURS_BIGGER_PLANS', '');
    expect(await refused(subscription.quoteMove(org, true, 'team_month'))).toContain('isn’t on sale');
  });

  it('says the plan hasn’t changed when the card is declined, and sends them to the bank’s check', async () => {
    const shown = { today: 327, on: ends };
    const declined = setup([sub('standard')], { total: 3.27, attach: { required_action: { code: 'payment_failed' } } });
    expect(await refused(declined.subscription.move(org, true, 'team_month', 'card:visa:4242', shown))).toContain('your plan hasn’t changed');
    const checked = setup([sub('standard')], { total: 3.27, attach: { payment_url: 'https://checkout.stripe.com/c/1' } });
    expect(await checked.subscription.move(org, true, 'team_month', 'card:visa:4242', shown)).toMatchObject({ redirect: 'https://checkout.stripe.com/c/1', planId: 'standard' });
  });

  it('takes a booked move back, and stops both when the plan is cancelled', async () => {
    const both = [sub('team_month', { canceled_at: now }), booked('standard')];
    const { subscription, notices } = setup(both);
    expect(await subscription.overview(org, true)).toMatchObject({ status: 'active', planName: 'Team',
      next: { id: 'standard', name: 'Standard', interval: 'month', minor: 2900, channels: 5, on: ends }, price: { minor: 3900 } });
    await subscription.stay(org, true);
    expect(writes().map((c) => c.body)).toEqual([{ customer_id: org, plan_id: 'team_month', cancel_action: 'uncancel' }]);
    expect(notices.stayed).toHaveBeenCalledWith(org, expect.objectContaining({ planId: 'team_month', nextPlanId: 'standard' }), at(now + 10 * day));
    const cancelled = setup(both);
    await cancelled.subscription.cancel(org, true);
    expect(cancelled.notices.stayed).not.toHaveBeenCalled();
    expect(writes().map((c) => c.body.cancel_action)).toEqual(['uncancel', 'cancel_end_of_cycle']);
    expect(await refused(setup([sub('standard')]).subscription.stay(org, true))).toContain('haven’t asked to move');
  });

  it('tells them they stay when the move is gone but the change that took it back failed', async () => {
    const team = sub('team_month', { canceled_at: now });
    // the answer to "action" is lost. gone: Autumn had already taken the move back
    const failing = (action: string, gone: boolean) => {
      const made = setup([team, booked('standard')]);
      const answer = request.getMockImplementation()!;
      let after = false;
      request.mockImplementation(async (url, options) => {
        if (JSON.parse(String(options?.body)).cancel_action === action) {
          after = true;
          throw new Error('timeout');
        }
        return after && gone && String(url).endsWith('customers.get') ? new Response(JSON.stringify(customer([sub('team_month')]))) : answer(url, options);
      });
      return made;
    };
    const kept = failing('uncancel', true);
    expect(await kept.subscription.stay(org, true)).toMatchObject({ planName: 'Team', next: null });
    expect(kept.notices.stayed).toHaveBeenCalledTimes(1);
    const cancelling = failing('cancel_end_of_cycle', true);
    // refused, not unreachable: the screen reads the plan again
    expect(await refused(cancelling.subscription.cancel(org, true))).toBe(
      'We’ve taken back your move to Standard, but couldn’t cancel your plan just now. Please try again in a minute.');
    expect(cancelling.notices.stayed).toHaveBeenCalledTimes(1);
    const booking = failing('uncancel', false);
    await expect(booking.subscription.stay(org, true)).rejects.toBeTruthy();
    expect(booking.notices.stayed).not.toHaveBeenCalled();
  });

  it('starts the plan that was chosen, and shows the terms of each', async () => {
    const { subscription } = setup([], { row: { planId: null, status: 'none', planStartedAt: null, paidFrom: null } });
    const view = await subscription.overview(org, true);
    expect(view.offers.map((o) => [o.id, o.minor, o.channels])).toEqual(OFFERS.map((o) => [o.id, o.minor, o.plan.limits.channels]));
    expect(view.offers.find((o) => o.id === 'pro_year')?.agreement?.key.join(' ')).toContain('£470');
    const { dates } = view.offers[5].agreement!;
    await subscription.start(org, true, 'card:visa:4242', true, 'GB', dates, 'pro_year');
    expect(writes()[0].body).toMatchObject({ plan_id: 'pro_year', customize: { free_trial: { duration_length: 7, card_required: true, on_end: 'bill' } } });
    vi.stubEnv('OURS_BIGGER_PLANS', '');
    expect((await subscription.overview(org, true)).offers).toEqual([]);
    expect(await refused(subscription.start(org, true, 'card:visa:4242', true, 'GB', dates, 'pro_year'))).toContain('isn’t on sale');
  });

  it('starts no plan with fewer channels than are connected, also once the bigger ones are off sale', async () => {
    const none = { row: { planId: null, status: 'none', planStartedAt: null, paidFrom: null }, channels: 60 };
    const { subscription } = setup([], none);
    const { dates } = (await subscription.overview(org, true)).offers[0].agreement!;
    expect(await refused(subscription.start(org, true, 'card:visa:4242', true, 'GB', dates, 'pro_month'))).toBe(
      'Pro includes 30 connected channels and you have 60. Remove 30 first, or choose a bigger plan.');
    expect(writes()).toEqual([]);
    await subscription.start(org, true, 'card:visa:4242', true, 'GB', dates, 'ultimate_month');
    expect(writes()).toHaveLength(1);
    vi.stubEnv('OURS_BIGGER_PLANS', '');
    expect(await refused(setup([], { ...none, channels: 10 }).subscription.start(org, true, 'card:visa:4242', true, 'GB', dates))).toBe(
      'Standard includes 5 connected channels and you have 10. Remove 5 first.');
    await setup([], { ...none, channels: 5 }).subscription.start(org, true, 'card:visa:4242', true, 'GB', dates);
    expect(writes()).toHaveLength(1);
  });

  it('refunds everything paid in the 14 days, a move up included, and only this year', async () => {
    const paidFrom = at(now - 3 * day);
    const invoice = (id: string, plan: string, total: number, ago: number) =>
      ({ stripe_id: id, plan_ids: [plan], status: 'paid', total, currency: 'gbp', created_at: now - ago * day, hosted_invoice_url: null });
    const invoices = [invoice('in_up', 'team_year', 95.2, 1), invoice('in_year', 'standard_year', 278, 3), invoice('in_last', 'standard_year', 278, 368)];
    const subs = [sub('team_year', { started_at: now - day, current_period_end: +dayjs.utc(+paidFrom).add(1, 'year') })];
    const options = { extra: { invoices },
      row: { planId: 'team_year', paidPlanId: 'standard_year', paidFrom, periodEnd: at(+dayjs.utc(+paidFrom).add(1, 'year')), planStartedAt: at(now - 400 * day), movedAt: at(now - day) } };
    const { subscription, plans, notices } = setup(subs, options);
    await subscription.refund(org, true);
    // one for each invoice to refund, so none is forgotten
    expect(plans.noteReview.mock.calls.map(([, note]) => [note.reference, note.invoiceId, note.amount])).toEqual([
      [`asked_${org}_${+paidFrom}_in_year`, 'in_year', 27800], [`asked_${org}_${+paidFrom}_in_up`, 'in_up', 9520]]);
    expect(notices.refundAsked).toHaveBeenCalledWith(org, at(now), 'GBP', offer('team_year'), 37320);

    // the move had been undone and refunded already
    const undone = setup(subs, options);
    undone.repository.refundedInvoices.mockResolvedValue(['in_up']);
    expect(await undone.subscription.overview(org, true)).toMatchObject({ refundMinor: 27800 });

    // support has given it all back already
    const settled = setup(subs, options);
    settled.repository.refundedInvoices.mockResolvedValue(['in_up', 'in_year']);
    expect(await settled.subscription.overview(org, true)).toMatchObject({ refundUntil: null, refundMinor: null });
    expect(await refused(settled.subscription.refund(org, true))).toContain('already a refund');
    expect(settled.plans.noteReview).not.toHaveBeenCalled();
    expect(settled.repository.askRefund).not.toHaveBeenCalled();

    // Autumn away: no sum we can't be sure of
    const away = setup(subs, options);
    request.mockReset().mockRejectedValue(new Error('offline'));
    expect(await away.subscription.refund(org, true)).toMatchObject({ current: false, refundMinor: null });
    expect(away.plans.noteReview).toHaveBeenCalledWith('autumn', expect.objectContaining({ amount: undefined }));
    expect(away.notices.refundAsked).toHaveBeenCalledWith(org, at(now), 'GBP', offer('team_year'), null);
  });

  it('refunds all of a year that began with a change from paying by the month, the credit too', async () => {
    const paidFrom = at(now - 3 * day);
    const periodEnd = at(+dayjs.utc(+paidFrom).add(1, 'year'));
    const invoice = (id: string, plan: string, total: number, ago: number, status = 'paid') =>
      ({ stripe_id: id, plan_ids: [plan], status, total, currency: 'gbp', created_at: now - ago * day, hosted_invoice_url: null });
    const setupYear = (invoices: unknown[], row: { movedAt?: Date; periodEnd?: Date } & object = {}) => setup([sub('standard_year', { started_at: +(row.movedAt ?? paidFrom), current_period_end: +(row.periodEnd ?? periodEnd) })], { extra: { invoices },
      row: { planId: 'standard_year', paidPlanId: 'standard_year', paidFrom, periodEnd, planStartedAt: at(now - 80 * day), movedAt: paidFrom, ...row } });
    const noted = (plans: { noteReview: { mock: { calls: unknown[][] } } }) =>
      plans.noteReview.mock.calls.map(([, note]) => [(note as { invoiceId: string }).invoiceId, (note as { amount: number }).amount]);
    const months = [invoice('in_1', 'standard', 29, 66), invoice('in_2', 'standard', 29, 36), invoice('in_3', 'standard', 29, 5)];
    const year = setupYear([...months, invoice('in_declined', 'standard_year', 250, 4, 'open'), invoice('in_year', 'standard_year', 250.9, 3)]);
    expect(await year.subscription.overview(org, true)).toMatchObject({ refundUntil: '2026-12-31', refundMinor: 27800 });
    await year.subscription.refund(org, true);
    expect(noted(year.plans)).toEqual([['in_3', 2710], ['in_year', 25090]]);
    expect(year.notices.refundAsked).toHaveBeenCalledWith(org, at(now), 'GBP', offer('standard_year'), 27800);

    // still in the 14 days after their very first payment: all of that too
    const first = { trialEndsAt: at(now - 5 * day), planStartedAt: at(now - 19 * day) };
    const early = setupYear([months[2], invoice('in_year', 'standard_year', 250.9, 3)], first);
    await early.subscription.refund(org, true);
    expect(noted(early.plans)).toEqual([['in_3', 2900], ['in_year', 25090]]);

    // moved up in the month first: the credit is more than the last payment
    const twice = setupYear([invoice('in_a', 'standard', 29, 40), months[2], invoice('in_up', 'ultimate_month', 65, 4), invoice('in_year', 'ultimate_year', 860, 3)], { planId: 'ultimate_year', paidPlanId: 'ultimate_year' });
    request.mockImplementation(async () => new Response(JSON.stringify(customer([sub('ultimate_year', { started_at: +paidFrom, current_period_end: +periodEnd })],
      { invoices: [invoice('in_a', 'standard', 29, 40), months[2], invoice('in_up', 'ultimate_month', 65, 4), invoice('in_year', 'ultimate_year', 860, 3)] }))));
    await twice.subscription.refund(org, true);
    expect(noted(twice.plans)).toEqual([['in_3', 2500], ['in_up', 6500], ['in_year', 86000]]);

    // paid on Stripe's page later, after a declined card: the year starts then
    const late = setupYear([...months, invoice('in_year', 'standard_year', 250.9, 4), invoice('in_up', 'pro_year', 191, 1)]);
    await late.subscription.refund(org, true);
    expect(noted(late.plans)).toEqual([['in_3', 2710], ['in_year', 25090], ['in_up', 19100]]);

    // a month that began on the last day of February runs to the 31st
    vi.setSystemTime(new Date('2027-03-30T12:00:00Z'));
    const [on, at31] = [(date: string) => +new Date(`${date}T12:00:00Z`), (i: object, date: string) => ({ ...i, created_at: +new Date(`${date}T12:00:00Z`) })];
    const short = setupYear([at31(months[0], '2027-01-31'), at31(months[1], '2027-02-28'), at31(invoice('in_year', 'standard_year', 276.13, 0), '2027-03-29')],
      { paidFrom: at(on('2027-03-29')), movedAt: at(on('2027-03-29')), periodEnd: at(on('2028-03-29')), planStartedAt: at(on('2027-01-31')) });
    await short.subscription.refund(org, true);
    expect(noted(short.plans)).toEqual([['in_2', 187], ['in_year', 27613]]);
    vi.setSystemTime(now);

    // a renewal: only what the new year took, not a move up at the end of the last one
    const renewed = setupYear([invoice('in_month', 'standard', 29, 380), invoice('in_first', 'standard_year', 250.9, 368), invoice('in_up', 'pro_year', 10, 10),
      invoice('in_again', 'pro_year', 470, 3)], { planStartedAt: at(now - 400 * day), movedAt: at(now - 368 * day) });
    await renewed.subscription.refund(org, true);
    expect(noted(renewed.plans)).toEqual([['in_again', 47000]]);

    // Autumn away: the year, or no sum while there may be more to give back
    for (const [row, minor] of [[{}, 27800], [first, null]] as const) {
      const away = setupYear([], row);
      request.mockReset().mockRejectedValue(new Error('offline'));
      expect(await away.subscription.overview(org, true)).toMatchObject({ current: false, refundMinor: minor });
      vi.stubEnv('OURS_VAT_REGISTERED', 'true');
      expect(await away.subscription.overview(org, true)).toMatchObject({ current: false, refundMinor: null });
      vi.stubEnv('OURS_VAT_REGISTERED', '');
    }
  });

  it('holds up closing an account while a plan is booked with none running', async () => {
    setup([booked('team_month')]);
    expect(await autumnClosureBlock([org], true)).toBe('unverified');
    setup([sub('standard'), booked('team_month')]);
    expect(await autumnClosureBlock([org], true)).toBe('subscription');
    expect(writes()).toEqual([]);
  });
});

describe('channels while a smaller plan is booked', () => {
  const copy = (over: object = {}) => ({ organizationId: org, state: 'ready', planId: 'pro_month', status: 'active', ending: false, trialEndsAt: null, periodEnd: at(now + 10 * day),
    createdAt: at(now - 40 * day), balances: { channels: { granted: 30, remaining: 0, resetsAt: null } }, nextPlanId: null, nextStartsAt: null, ...over }) as never;

  it('holds new ones to the smaller plan, and only then', () => {
    expect(autumnPlan(copy(), at(now)).plan.limits.channels).toBe(30);
    expect(autumnPlan(copy(), at(now)).plan).toMatchObject({ name: 'Pro', teamMembers: true });
    const booked = autumnPlan(copy({ nextPlanId: 'standard', nextStartsAt: at(now + 10 * day) }), at(now));
    expect(booked.plan.limits.channels).toBe(5);
    expect(booked.row.billedBy.movingTo).toEqual({ name: 'Standard', channels: 5, on: at(now + 10 * day) });
    expect(autumnPlan(copy({ nextPlanId: 'ultimate_month' }), at(now)).plan.limits.channels).toBe(30);
  });

  it('says how many pages still fit in the smaller plan', async () => {
    const said = async (used: number, pages: number) => {
      const service = new PlanService({} as never, {} as never);
      vi.spyOn(service, 'current').mockResolvedValue(autumnPlan(copy({ nextPlanId: 'standard', nextStartsAt: at(now + 10 * day) }), at(now)) as never);
      vi.spyOn(service, 'channelsUsed').mockResolvedValue(used);
      return service.assertCanAddChannel(org, undefined, pages).then(() => 'fits', (e) => e.message.split('using ')[1]);
    };
    // the login the pages came with is one of these, and the first page takes its place
    expect(await said(4, 2)).toBe('fits');
    expect(await said(4, 3)).toBe('3. Pick up to 2 pages, or keep your current plan on Plan and usage.');
    expect(await said(5, 3)).toBe('4. Pick one page, or keep your current plan on Plan and usage.');
    expect(await said(6, 3)).toBe('5. Remove one to connect another, or keep your current plan on Plan and usage.');
  });
});

describe('at the channel limit', () => {
  const said = (planId: string, over: object = {}, used = 5) => {
    const { row, plan } = autumnPlan({ organizationId: org, state: 'ready', planId, status: 'active', ending: false, trialEndsAt: null, periodEnd: at(now + 10 * day),
      createdAt: at(now), balances: {}, nextPlanId: null, nextStartsAt: null, ...over } as never, at(now));
    return channelLimitMessage(plan, used, undefined, row.billedBy);
  };

  it('names a bigger plan only when moving to it helps, and says when', () => {
    expect(said('standard')).toContain('Remove one to connect another, or move to Team (10 channels) on Plan and usage.');
    expect(said('standard', { status: 'trialing', trialEndsAt: at(now + 9 * day) })).toContain(
      'Remove one to connect another. Team includes 10: you can move to it on Plan and usage once your free trial ends.');
    expect(said('standard', { nextPlanId: 'pro_year', nextStartsAt: at(now + 10 * day) })).toContain(
      'Remove one to connect another, or wait until you move to Pro (30 channels) on 30/12/2026.');
    expect(said('standard', { status: 'canceling', ending: true })).toMatch(/Remove one to connect another\.$/);
    expect(said('ultimate_year', {}, 100)).toMatch(/Remove one to connect another\.$/);
    vi.stubEnv('OURS_BIGGER_PLANS', '');
    expect(said('standard')).toMatch(/Remove one to connect another\.$/);
  });
});

describe('moveAgreement', () => {
  it('says when the 14 days start again and when they don’t', () => {
    const said = (from: string, to: string, today: number | null) =>
      moveAgreement({ from: offer(from), to: offer(to), today, on: at(now + 10 * day), currency: 'GBP' }).join(' ');
    expect(said('standard', 'team_year', null)).toContain('within 14 days of paying for a year');
    expect(said('team_month', 'standard', null)).toContain('don’t start again');
    expect(said('standard', 'team_month', 327)).toContain('refund what you paid to move');
    expect(said('standard', 'team_month', null)).not.toContain('two reminders');
  });
});
