// OURS (2026-12-22): what a business is told when its plan changes by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { daysAfter, paymentReminder, planAgreement, refundEnds } from './agreement';
import { AutumnNotices, paidNotice, planNotice } from './notices';
import type { PlanMoment } from './autumn.repository';

vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));

const day = 24 * 60 * 60_000;
const trialEnd = new Date('2027-01-05T10:00:00Z');
const later = new Date(+trialEnd + 31 * day);
const start = new Date(+trialEnd - 7 * day);
const before = (status: string, trialEndsAt: Date | null = null, periodEnd: Date | null = later, ending = status === 'canceling') =>
  // with no trial on it, a plan paid for already
  ({
    status, ending, trialEndsAt, periodEnd, startedAt: status === 'none' ? null : start, paidFrom: trialEndsAt || status === 'none' ? null : later,
  }) as Parameters<typeof planNotice>[0];
const none = before('none', null, null);

describe('planNotice', () => {
  it('says whether a trial or a plan ended', () => {
    for (const was of [before('trialing', trialEnd, trialEnd), before('canceling', trialEnd, trialEnd),
      before('trialing', trialEnd, null), before('active', trialEnd, new Date(+trialEnd + 1000))]) {
      expect(planNotice(was, none)).toMatchObject({ subject: 'Your free trial has ended', email: true });
    }
    for (const was of [before('canceling'), before('active', trialEnd), before('past_due', trialEnd)]) {
      expect(planNotice(was, none)).toMatchObject({ subject: 'Your Standard plan has ended', email: true });
    }
  });

  // OURS (2026-12-28)
  it('says how much didn’t go through, what is paused and what cancelling does', () => {
    const paused = 'New scheduling and channel connections are paused until it’s paid. We’ll still try to publish posts you’ve already scheduled unless you cancel them.';
    const card = 'To carry on, update your card from the billing page on Plan and usage. We may also try your card again over the next few days.';
    const failed = (about: Parameters<typeof planNotice>[3]) => planNotice(before('active'), before('past_due'), new Date(), about);
    expect(failed({ minor: 2900, endsNow: true })).toMatchObject({ subject: 'Your payment didn’t go through', email: true, mail: {
      subject: 'Your £29 payment for Standard didn’t go through',
      lines: ['We tried to take £29 for your Standard plan, but it didn’t go through.', paused, card,
        'If you’d rather stop, you can cancel on Plan and usage. Your plan then ends straight away and you won’t be charged.'],
      action: 'Plan and usage:',
    } });
    expect(failed({ minor: 2900, endsNow: false })?.mail?.lines[3])
      .toBe('If you’d rather stop, you can cancel on Plan and usage. This payment is for the current month, so we may still try to take it.');
    // paid or cancelled by the time it was read again: not in the app either
    expect(failed({ minor: null, endsNow: false, settled: true })).toBeNull();
    // Autumn couldn't be read again
    expect(failed(null)?.mail).toMatchObject({ subject: 'Your payment for Standard didn’t go through',
      lines: ['We tried to take your payment for your Standard plan, but it didn’t go through.', paused, card] });
    // once: not at each read while it is unpaid
    expect(planNotice(before('past_due'), before('past_due'))).toBeNull();
  });

  it('says Standard has started once Stripe has moved it on from the trial, not at the trial’s end', () => {
    const inTrial = before('trialing', trialEnd, trialEnd);
    const pastIt = before('active', trialEnd, trialEnd);
    const started = { subject: 'Your Standard plan has started', email: true };
    expect(planNotice(inTrial, pastIt)).toBeNull();
    const soon = new Date(+trialEnd + 60_000);
    expect(paidNotice(pastIt, before('active', trialEnd, later), soon)).toMatchObject(started);
    expect(paidNotice(inTrial, before('active', trialEnd, later), soon)).toMatchObject(started);
    // the first payment failed before anyone looked again
    expect(planNotice(pastIt, before('past_due', trialEnd, later))).toMatchObject({ subject: 'Your payment didn’t go through' });
    // bought later, after a trial
    expect(planNotice(before('active'), before('active', null, new Date(+later + 30 * day)))).toBeNull();
  });

  it('confirms a cancellation with the day it ends, in the app’s time zone', () => {
    const trial = planNotice(before('trialing', trialEnd, trialEnd), before('canceling', trialEnd, trialEnd));
    expect(trial).toMatchObject({ subject: 'Your Standard plan has been cancelled', email: true });
    expect(trial?.lines[0]).toBe('Your Standard plan has been cancelled. Your free trial ends on 05/01/2027 and you won’t be charged.');
    const words = (was: string, end: Date | null) => planNotice(before(was), before('canceling', null, end))?.lines[0];
    // 00:30 on 1 July in London
    expect(words('active', new Date('2027-06-30T23:30:00Z')))
      .toBe('Your Standard plan has been cancelled. It ends on 01/07/2027 and you won’t be charged again.');
    expect(words('active', null)).toContain('It ends at the end of this period');
  });

  it('confirms cancelling an unpaid plan without promising that nothing more is taken', () => {
    const unpaid = before('past_due');
    const cancelled = before('past_due', null, later, true);
    const notice = planNotice(unpaid, cancelled);
    expect(notice).toMatchObject({ subject: 'Your Standard plan has been cancelled', email: true });
    expect(notice?.lines).toEqual([
      'Your Standard plan has been cancelled. It ends on 05/02/2027 and won’t renew.',
      'Your last payment didn’t go through. It’s for the current month, so we may still try to take it.',
    ]);
    // cancelled and unpaid by the time anyone looked: one email, for the cancellation
    expect(planNotice(before('active'), cancelled)).toEqual(notice);
    // already cancelled: a note, but no email about carrying on or cancelling
    expect(planNotice(before('canceling'), cancelled)).toMatchObject({ subject: 'Your payment didn’t go through', email: false });
    expect(planNotice(before('canceling'), cancelled)?.mail).toBeUndefined();
    // the first payment failed, and the period hasn't moved on from the trial's
    expect(planNotice(before('trialing', trialEnd, trialEnd), before('past_due', trialEnd, trialEnd, true))?.lines[0])
      .toBe('Your Standard plan has been cancelled. It ends on 05/01/2027 and won’t renew.');
    // then paid
    expect(planNotice(cancelled, before('canceling'))).toBeNull();
    expect(planNotice(cancelled, none)).toMatchObject({ subject: 'Your Standard plan has ended' });
  });

  it('doesn’t send anyone to buy while sales are closed', () => {
    expect(planNotice(before('active'), none)?.action).toContain('choose Standard');
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    expect(planNotice(before('active'), none)?.action).not.toContain('choose');
    vi.unstubAllEnvs();
  });

  // OURS (2026-12-23)
  it('emails the 14-day refund notice on the first payment, on its own, also when that payment came late', () => {
    const soon = new Date(+trialEnd + 60_000);
    const paid = before('active', trialEnd, later);
    const notice = paidNotice(before('active', trialEnd, trialEnd), paid, soon);
    expect(planNotice(before('active', trialEnd, trialEnd), paid, soon)).toBeNull();
    expect(notice?.lines).toEqual(['Your free trial has ended and the first month of your Standard plan has started.']);
    expect(notice?.mail?.subject).toBe('You can cancel Kanosena Standard for a full refund until 19/01/2027');
    expect(notice?.mail?.lines.join(' ')).toContain('from 05/01/2027 to the end of 19/01/2027. You can cancel for any reason, and it costs you nothing.');
    expect(notice?.mail?.lines.join(' ')).toContain('we refund your £29 payment in full, to the card you paid with, within 14 days');
    // it first failed, and was put right the next morning, or days later
    const failed = before('past_due', trialEnd, later);
    expect(paidNotice(failed, paid, new Date(+trialEnd + 20 * 3_600_000))?.mail?.subject).toContain('until 20/01/2027');
    expect(paidNotice(failed, paid, new Date(+trialEnd + 4 * day))?.mail?.subject).toContain('until 23/01/2027');
    // told once: the row now has the day. And never with no trial, unpaid, or still in it
    expect(paidNotice({ ...paid, paidFrom: trialEnd }, paid, new Date(+trialEnd + day))).toBeNull();
    expect(paidNotice(before('past_due'), { ...before('active'), paidFrom: null })).toBeNull();
    expect(paidNotice(before('trialing', trialEnd, trialEnd), failed, soon)).toBeNull();
    expect(paidNotice(before('trialing', trialEnd, trialEnd), before('active', trialEnd, trialEnd), soon)).toBeNull();
  });

  // OURS (2026-12-26): Stripe takes the money up to an hour after the trial, so it can fail after the notice went
  it('tells the 14 days again when the first payment failed after they were told', () => {
    const told = { ...before('past_due', trialEnd, later), paidFrom: trialEnd };
    const paid = before('active', trialEnd, later);
    const notice = paidNotice(told, paid, new Date(+trialEnd + 5 * day));
    expect(planNotice(told, paid, new Date(+trialEnd + 5 * day))).toBeNull();
    expect(notice?.subject).toBe('Your Standard plan has started');
    expect(notice?.lines).toEqual(['Your free trial has ended and the first month of your Standard plan has started.']);
    expect(notice?.mail?.lines.slice(0, 2).join(' ')).toContain('the first month of your Standard plan has started. You have 14 days to change your mind, from 10/01/2027 to the end of 24/01/2027.');
    // not a later month, nor one they had asked to be refunded for
    const next = { ...paid, periodEnd: new Date(+later + 28 * day) };
    expect(paidNotice({ ...told, periodEnd: next.periodEnd }, next, new Date(+later + 3 * day))).toBeNull();
    expect(paidNotice({ ...told, refundAskedAt: trialEnd }, paid, new Date(+trialEnd + 5 * day))).toBeNull();
    const year = { planId: 'team_year', periodEnd: new Date('2028-01-05T10:00:00Z') };
    expect(paidNotice({ ...told, ...year }, { ...paid, ...year }, new Date(+trialEnd + 5 * day))?.mail?.lines[0])
      .toBe('Your free trial has ended and the first year of your Team plan has started.');
  });

  it('does not tell the same 14 days twice when a failed payment is paid the same day', () => {
    const told = { ...before('past_due', trialEnd, later), paidFrom: trialEnd };
    const paid = before('active', trialEnd, later);
    const hours = (n: number) => new Date(+trialEnd + n * (day / 24));
    expect(paidNotice(told, paid, hours(3))).toBeNull();
    expect(paidNotice(told, paid, hours(24))?.subject).toBe('Your Standard plan has started');
    // a year that renewed, failed and was paid that day
    const began = new Date('2028-01-05T10:00:00Z');
    const year = { ...before('active', trialEnd, new Date('2029-01-05T10:00:00Z')), planId: 'team_year' };
    const renewed = { ...year, status: 'past_due', paidFrom: began };
    expect(paidNotice(renewed, year, new Date(+began + 3 * (day / 24)))).toBeNull();
    expect(paidNotice(renewed, year, new Date(+began + day))?.subject).toBe('Your Team plan has renewed');
    // another plan has a notice of its own
    expect(paidNotice({ ...told, planId: 'team_month' }, paid, hours(3))).not.toBeNull();
  });

  it('counts the 14 days by the calendar when the clocks change', () => {
    for (const [from, until] of [['2027-03-20T12:00:00Z', '2027-04-03T22:59:59.999Z'], ['2027-10-20T12:00:00Z', '2027-11-03T23:59:59.999Z'],
      ['2027-10-19T23:30:00Z', '2027-11-03T23:59:59.999Z']]) {
      expect(refundEnds(new Date(from)).toISOString()).toBe(until);
    }
  });

  it('says nothing more to someone told their plan ended when they asked for a refund', () => {
    const asked = { ...before('active'), refundAskedAt: trialEnd };
    expect(planNotice(asked, before('canceling'))).toBeNull();
    expect(planNotice({ ...before('canceling'), refundAskedAt: trialEnd }, none)).toBeNull();
  });

  // OURS (2026-12-24): the email before it said they won't be charged
  it('says when payments start again once a cancelled plan is kept', () => {
    const kept = (was: Parameters<typeof planNotice>[0], now: Parameters<typeof planNotice>[1], at = start) => planNotice(was, now, at);
    const cancelled = before('canceling', trialEnd, trialEnd);
    const trial = kept(cancelled, before('trialing', trialEnd, trialEnd));
    expect(trial).toMatchObject({ subject: 'Your Standard plan is no longer cancelled', email: true });
    expect(trial?.lines).toEqual([
      'You’ve kept your Standard plan, so it’s no longer cancelled.',
      'Your free trial ends on 05/01/2027. £29 is taken that day, and then every month until you cancel.',
    ]);
    const paid = kept(before('canceling', trialEnd), before('active', trialEnd));
    expect(paid?.lines[1]).toBe('£29 is taken on 05/02/2027, and then every month until you cancel.');
    // still unpaid
    expect(kept(before('past_due', null, later, true), before('past_due', null, later))?.lines).toEqual([
      'You’ve kept your Standard plan, so it’s no longer cancelled.',
      'Your last payment didn’t go through, so new scheduling and channel connections stay paused until it’s paid.',
      'Your next payment of £29 is taken on 05/02/2027, and then every month until you cancel.',
    ]);
    // a trial from before the move never charges; Standard bought after it does
    expect(kept({ ...cancelled, carriedTrialEndsAt: trialEnd }, before('trialing', trialEnd, trialEnd))).toBeNull();
    expect(kept({ ...before('canceling'), carriedTrialEndsAt: trialEnd }, before('active'))?.lines[1]).toContain('£29 is taken on 05/02/2027');
    // cancelled for a full refund
    expect(kept({ ...cancelled, refundAskedAt: trialEnd }, before('active', trialEnd))).toBeNull();
    // the first payment failed, and the period hasn't moved on from the trial's: no date that has passed
    const late = (at: number) => kept(before('past_due', trialEnd, trialEnd, true), before('past_due', trialEnd, trialEnd), new Date(at))?.lines[2];
    expect(late(+trialEnd - 60_000)).toBe('Your next payment of £29 is taken on 05/01/2027, and then every month until you cancel.');
    expect(late(+trialEnd + 60_000)).toBe('£29 is taken every month until you cancel.');
    // a trial kept on its last day
    expect(kept(cancelled, before('trialing', trialEnd, trialEnd), new Date(+trialEnd - 60_000))?.lines[1]).toContain('Your free trial ends on 05/01/2027. £29 is taken that day');
  });

  it('says nothing about a payment put right', () => {
    for (const [was, now] of [['canceling', 'canceling'], ['past_due', 'active'], ['none', 'none']] as const) {
      expect(planNotice(before(was), before(now))).toBeNull();
    }
  });
});

// OURS (2026-12-23)
describe('starting a plan', () => {
  // whatever a local .env says
  beforeEach(() => vi.stubEnv('FRONTEND_URL', ''));
  const words = (sections?: { heading: string; lines: string[] }[]) => sections?.map((s) => [s.heading, ...s.lines].join(' ')).join(' ') ?? '';

  it('emails what was agreed when a trial starts, with the same words as the plan screen but the date for “today”', () => {
    const notice = planNotice(none, before('trialing', trialEnd, trialEnd));
    expect(notice).toMatchObject({ subject: 'Your Standard free trial has started', email: true });
    expect(notice?.lines).toEqual(['Your free trial of Standard has started. Your first payment is on 05/01/2027 unless you cancel before then.', 'Connect your channels and schedule posts here: /launches']);
    const agreed = planAgreement({ starts: start, firstPayment: trialEnd, currency: 'GBP', emailed: true });
    const shown = planAgreement({ starts: start, firstPayment: trialEnd, currency: 'GBP' });
    expect(agreed.key[0]).toBe('Your free trial lasts 7 days. You pay nothing on 29/12/2026.');
    expect([agreed.key.slice(1), agreed.full]).toEqual([shown.key.slice(1), shown.full]);
    expect(notice?.sections).toEqual([{ heading: 'What you’ve agreed to', lines: agreed.key }, ...agreed.full]);
  });

  // OURS (2026-12-27)
  it('tells the limit on posts the trial was started with, and none for one from before it', () => {
    const started = before('trialing', trialEnd, trialEnd);
    const limited = planNotice({ ...none, trialPostsPerChannel: 30 }, { ...started, planId: 'team_month' });
    expect(words(limited?.sections)).toContain('Your free trial includes up to 300 scheduled posts. A post to three channels counts as three.');
    expect(words(planNotice(none, started)?.sections)).not.toContain('scheduled posts.');
  });

  // OURS (2026-12-28)
  it('says photos can be turned into posts while they can, and leaves what was agreed as it was', () => {
    const off = planNotice(none, before('trialing', trialEnd, trialEnd));
    vi.stubEnv('OURS_PHOTO_POSTS', 'true');
    const on = planNotice(none, before('trialing', trialEnd, trialEnd));
    expect(on?.lines).toEqual([off?.lines[0], 'Connect your channels, then turn photos of your work into posts, or write your own, and schedule them here: /launches']);
    expect(on?.sections).toEqual(off?.sections);
    vi.unstubAllEnvs();
  });

  it('emails it for a plan paid for straight away', () => {
    // read a day late: it says the day the plan started
    const notice = planNotice(none, { ...before('active', null, later), currency: 'gbp' }, new Date(+start + day));
    expect(notice).toMatchObject({ subject: 'Your Standard plan has started', email: true });
    expect(words(notice?.sections)).toContain('Your first payment of £29 is taken on 29/12/2026.');
  });

  it('still emails it when the plan was cancelled, or its payment failed, before we first read it', () => {
    const cancelled = planNotice(none, before('canceling', trialEnd, trialEnd));
    expect(cancelled).toMatchObject({ subject: 'Your Standard free trial has started', email: true });
    expect(cancelled?.lines).toEqual(['Your free trial of Standard has started.', 'It has also been cancelled, so it ends on 05/01/2027 and won’t renew.', 'Connect your channels and schedule posts here: /launches']);
    const unpaid = planNotice(none, before('past_due'));
    expect(unpaid?.lines.join(' ')).toContain('Your payment for it didn’t go through');
    // a trial whose first payment failed, before its period moved on
    const late = planNotice(none, before('past_due', trialEnd, trialEnd));
    expect(late?.subject).toBe('Your Standard plan has started');
    expect(late?.lines.join(' ')).not.toContain('free trial');
    for (const notice of [cancelled, unpaid, late]) expect(words(notice?.sections)).toContain('Consumer Rights Act 2015');
  });

  it('tells each plan once, even when Autumn lists no plan for a moment', () => {
    // the row remembers the plan it last had
    const gone = { ...none, startedAt: start };
    for (const status of ['trialing', 'active', 'canceling', 'past_due']) {
      expect(planNotice(gone, before(status, trialEnd, later))?.sections).toBeUndefined();
    }
    const again = { ...before('active', null, later), startedAt: new Date(+start + 60 * day) };
    expect(planNotice(gone, again)?.sections).toBeTruthy();
    // one plan straight after another, with nothing seen in between
    expect(planNotice(before('active'), again)?.sections).toBeTruthy();
  });

  it('counts calendar days when the clocks change', () => {
    // 12:00 the day of a March start, 00:30 and 23:30 around the October change
    for (const [from, days, expected] of [
      ['2027-03-20T12:00:00Z', 14, '2027-04-03T11:00:00.000Z'],
      ['2027-10-22T23:30:00Z', 14, '2027-11-06T00:30:00.000Z'],
      ['2027-10-31T23:30:00Z', -1, '2027-10-30T22:30:00.000Z'],
    ] as const) {
      expect(daysAfter(new Date(from), days).toISOString()).toBe(expected);
    }
  });

  it('covers everything the law lists for a free trial', () => {
    vi.stubEnv('FRONTEND_URL', 'https://app.example.test/');
    const { key, full } = planAgreement({ starts: start, firstPayment: trialEnd, currency: 'GBP' });
    vi.unstubAllEnvs();
    expect(key).toEqual([
      'Your free trial lasts 7 days. You pay nothing today (29/12/2026).',
      'Unless you cancel before the trial ends, your first payment of £29 is taken on 05/01/2027. Cancel by the end of 04/01/2027 (UK time) to be sure you won’t be charged.',
      'After that, £29 is taken every month. The plan carries on, and so do the payments, until you cancel.',
      'If you don’t cancel during the trial, the least you’ll pay in total is £29.',
      'To cancel, choose “Cancel plan” on the Plan and usage page (https://app.example.test/plan) or email support@kanosena.com. You don’t need to give any notice.',
      'Changed your mind? Cancel within 14 days of starting, or choose “Cancel for a full refund” within 14 days of your first payment, and we’ll refund anything you’ve paid in full. The full details say more.',
      'We’ll email you a reminder 4 to 2 days before your first payment, and then before a payment about every six months, 8 to 5 days before the payment.',
      'We can change the price. We’d email you at least 30 days before a new price applies to you, so you can cancel first.',
      'Stripe takes the payments for us, securely.',
    ]);
    const all = words(full);
    // both 14-day periods, each to the end of its 14th day after
    expect(all).toContain('until the end of 12/01/2027. You pay nothing during the free trial');
    expect(all).toContain('If your first payment is taken on 05/01/2027, you can cancel for any reason until the end of 19/01/2027 and we’ll refund your £29 in full.');
    // the last day: the trial ends part of the way through it
    expect(all).toContain('If your first payment has already been taken when you cancel, we’ll refund it in full.');
    for (const needed of ['Choose “Cancel for a full refund” on the Plan and usage page', 'we may still try to take it', 'within 120 days of your last payment', 'once per account, unless we’ve already given you the 14-day refund', 'How the 14-day refund works', 'Consumer Rights Act 2015', 'within 5 working days', 'Steady Lamp Ltd', '128 City Road', 'support@kanosena.com', 'to the card you paid with, within 14 days']) {
      expect(all).toContain(needed);
    }
  });

  // OURS (2026-12-25): read from its dates, so its owner is told what they agreed to
  it('says what a trial that started as 14 days always said', () => {
    const { key } = planAgreement({ starts: new Date(+trialEnd - 14 * day), firstPayment: trialEnd, currency: 'GBP', emailed: true });
    expect(key[0]).toBe('Your free trial lasts 14 days. You pay nothing on 22/12/2026.');
    expect(key).toContain('We’ll email you a reminder 8 to 5 days before your first payment, and then before a payment about every six months, 8 to 5 days before the payment.');
  });

  it('has one 14-day period when there is no trial', () => {
    const { key, full } = planAgreement({ starts: start, firstPayment: null, currency: 'GBP' });
    expect(key.join(' ')).not.toContain('trial');
    expect(key).toContain('Changed your mind? Choose “Cancel for a full refund” within 14 days of starting, and we’ll refund anything you’ve paid in full. The full details say more.');
    expect(words(full)).toContain('until the end of 12/01/2027. We’ll refund your £29 in full.');
    expect(words(full)).not.toContain('after your first payment');
  });
});

describe('AutumnNotices', () => {
  const setup = () => {
    const repository = {
      find: vi.fn().mockResolvedValue({ country: 'GB' }),
      closure: vi.fn().mockResolvedValue(null),
      owner: vi.fn().mockResolvedValue({ name: 'Bakery', email: 'jo@bakery.test' }),
    };
    const sender = { inAppNotification: vi.fn().mockResolvedValue(undefined), sendEmail: vi.fn().mockResolvedValue({ workflowId: 'w' }),
      sendEmailSync: vi.fn().mockResolvedValue(true), hasProvider: vi.fn(() => true) };
    const notices = new AutumnNotices(repository as never, sender as never, sender as never);
    const warn = vi.spyOn(notices['logger'], 'warn').mockImplementation(() => undefined);
    return { repository, sender, notices, warn };
  };
  beforeEach(() => vi.stubEnv('FRONTEND_URL', 'https://app.example.test/'));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('adds a note to the bell and emails the owner when a trial ends', async () => {
    const { sender, notices } = setup();
    await notices.changed('org-1', before('trialing', trialEnd, trialEnd), none);
    // no email from the bell itself: that would go to the whole team
    expect(sender.inAppNotification.mock.calls).toEqual([['org-1', 'Your free trial has ended', expect.stringContaining('https://app.example.test/plan')]]);
    expect(sender.sendEmail.mock.calls).toEqual([['jo@bakery.test', 'Your free trial has ended', expect.stringContaining('href="https://app.example.test/plan"'), 'top']]);
  });

  it('puts what was agreed in the email, not in the bell', async () => {
    const { sender, notices } = setup();
    await notices.changed('org-1', none, before('trialing', trialEnd, trialEnd));
    expect(sender.inAppNotification.mock.calls[0][2]).not.toContain('Consumer Rights Act');
    expect(sender.sendEmail.mock.calls[0][2]).toContain('Your free trial lasts 7 days.');
    expect(sender.sendEmail.mock.calls[0][2]).toContain('Consumer Rights Act 2015');
  });

  it('sends the notice of the 14 days once it is paid, also when Autumn stopped listing the trial', async () => {
    const soon = new Date(+trialEnd + 60_000);
    const { sender, notices } = setup();
    const told = async (was: PlanMoment, plan: PlanMoment) => {
      sender.sendEmail.mockClear();
      await notices.changed('org-1', { ...was, startedAt: start, paidFrom: null }, plan, soon);
      return sender.sendEmail.mock.calls.map((call) => call[1]);
    };
    const notice = ['You can cancel Kanosena Standard for a full refund until 19/01/2027'];
    // past the trial's end, but Stripe hasn't moved it on to a paid month yet
    expect(await told(before('trialing', trialEnd, trialEnd), before('active', null, trialEnd))).toEqual([]);
    expect(await told(before('active', trialEnd, trialEnd), before('active', null, later))).toEqual(notice);
    expect(await told(before('past_due', trialEnd, later), before('active', null, later))).toEqual(notice);
    // no plan listed for a moment in between
    expect(await told(before('none', trialEnd, null), before('active', null, later))).toEqual(notice);
    // never had a trial
    expect(await told(before('past_due', null, later), before('active', null, later))).toEqual([]);
  });

  it('sends that notice for a plan cancelled by the time of its first payment too', async () => {
    const soon = new Date(+trialEnd + 60_000);
    const { sender, notices } = setup();
    await notices.changed('org-1', before('trialing', trialEnd, trialEnd), before('canceling', trialEnd, later), soon);
    expect(sender.sendEmail.mock.calls.map((call) => call[1])).toEqual([
      'Your Standard plan has been cancelled', 'You can cancel Kanosena Standard for a full refund until 19/01/2027']);
    expect(sender.inAppNotification).toHaveBeenCalledTimes(2);
    // paid at last, after it was cancelled
    sender.sendEmail.mockClear();
    await notices.changed('org-1', before('past_due', trialEnd, later, true), before('canceling', trialEnd, later), soon);
    expect(sender.sendEmail.mock.calls.map((call) => call[1])).toEqual(['You can cancel Kanosena Standard for a full refund until 19/01/2027']);
  });

  it('answers a request for a refund with when it was made and when the money comes back', async () => {
    const { sender, notices } = setup();
    await notices.refundAsked('org-1', new Date('2027-01-10T09:05:00Z'), 'GBP');
    const [to, subject, html] = sender.sendEmail.mock.calls[0];
    expect([to, subject]).toEqual(['jo@bakery.test', 'Your Kanosena Standard plan has ended, and we’re refunding you']);
    expect(html).toContain('You cancelled your Standard plan on 10/01/2027 at 09:05');
    expect(html).toContain('We’ll refund your £29 payment in full to the card you paid with, by 24/01/2027.');
    expect(sender.inAppNotification).toHaveBeenCalledTimes(1);
  });

  it('reminds the owner before a payment, once, and has it due again when the email fails', async () => {
    const { repository, sender, notices, warn } = setup();
    vi.useFakeTimers({ now: +trialEnd - 3 * 86_400_000, toFake: ['Date'] });
    const markReminded = vi.fn().mockResolvedValue(undefined);
    Object.assign(repository, { markReminded });
    const row = { ...before('trialing', trialEnd, trialEnd), currency: 'gbp', planStartedAt: start, reminderFrom: null, reminderAt: new Date(+trialEnd - 3 * day), carriedTrialEndsAt: null };
    repository.find.mockResolvedValue(row as never);
    await notices.remind('org-1');
    // straight to the provider, keeping the address out of the logs
    const [to, subject, html, , privately] = sender.sendEmailSync.mock.calls[0];
    expect(sender.sendEmail).not.toHaveBeenCalled();
    expect([to, privately]).toEqual(['jo@bakery.test', true]);
    expect(subject).toBe('Reminder: £29 will be taken on 05/01/2027 for Kanosena Standard');
    for (const words of ['your first payment of £29 is taken that day', 'You haven’t paid anything for this plan so far.',
      'The next payment after this one is on 05/02/2027.', 'the least you’ll pay in total is £29.',
      'cancel by the end of 04/01/2027', 'support@kanosena.com', 'href="https://app.example.test/plan"']) expect(html).toContain(words);
    expect(markReminded.mock.calls).toEqual([['org-1', trialEnd, null]]);
    expect(warn).not.toHaveBeenCalled();
    // refused by the provider, or none set up: not marked as sent, so it is due again
    sender.sendEmailSync.mockResolvedValueOnce(undefined as never);
    await expect(notices.remind('org-1')).rejects.toThrow();
    sender.hasProvider.mockReturnValueOnce(false);
    await expect(notices.remind('org-1')).rejects.toThrow();
    expect(sender.sendEmailSync).toHaveBeenCalledTimes(2);
    // or no answer in time
    vi.useFakeTimers({ now: +trialEnd - 3 * 86_400_000 });
    sender.sendEmailSync.mockReturnValueOnce(new Promise(() => undefined));
    const slow = expect(notices.remind('org-1')).rejects.toThrow('It took too long');
    await vi.advanceTimersByTimeAsync(10_000);
    await slow;
    vi.useFakeTimers({ now: +trialEnd - 3 * 86_400_000, toFake: ['Date'] });
    expect(markReminded).toHaveBeenCalledTimes(1);
    // late is better than never, and we're told
    vi.setSystemTime(+trialEnd - 1 * 86_400_000);
    await notices.remind('org-1');
    expect(markReminded).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('later than promised'));
    // nothing to do: too late, already sent, cancelled, unpaid, or not due until later
    sender.sendEmailSync.mockClear();
    vi.setSystemTime(+trialEnd + 1);
    await notices.remind('org-1');
    vi.setSystemTime(+trialEnd - 3 * 86_400_000);
    for (const now of [{ reminderFrom: trialEnd }, { status: 'canceling' }, { status: 'past_due' }, { trialEndsAt: later, periodEnd: later }]) {
      repository.find.mockResolvedValueOnce({ ...row, ...now } as never);
      await notices.remind('org-1');
    }
    // closing, or no owner: later
    repository.closure.mockResolvedValueOnce('closing' as never);
    await notices.remind('org-1');
    repository.owner.mockResolvedValueOnce(null as never);
    await notices.remind('org-1');
    expect(markReminded).toHaveBeenCalledTimes(2);
    expect(sender.sendEmailSync).not.toHaveBeenCalled();
  });

  // OURS (2026-12-25)
  it('reminds a trial that started as 14 days when it was promised, and a 7-day one nearer its end', async () => {
    const { repository, sender, notices, warn } = setup();
    Object.assign(repository, { markReminded: vi.fn() });
    const row = { ...before('trialing', trialEnd, trialEnd), startedAt: undefined, currency: 'gbp', reminderFrom: null, carriedTrialEndsAt: null };
    const sent = async (length: number, left: number) => {
      vi.useFakeTimers({ now: +trialEnd - left * day, toFake: ['Date'] });
      sender.sendEmailSync.mockClear();
      repository.find.mockResolvedValue({ ...row, planStartedAt: new Date(+trialEnd - length * day) } as never);
      await notices.remind('org-1');
      return sender.sendEmailSync.mock.calls.length;
    };
    expect([await sent(14, 7.6), await sent(14, 7.5), await sent(7, 6.9), await sent(7, 3.1), await sent(7, 3)]).toEqual([0, 1, 0, 0, 1]);
    expect(warn).not.toHaveBeenCalled();
    // neither is always to the hour
    expect([await sent(8, 7.5), await sent(8, 3), await sent(13, 7.5)]).toEqual([0, 1, 1]);
    expect(warn).not.toHaveBeenCalled();
    // too late for the days a 14-day one was promised
    expect(await sent(14, 3)).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('compares a later payment with the last one', () => {
    const { lines } = paymentReminder({ payment: new Date('2027-07-05T12:00:00Z'), first: false, currency: 'GBP', monthlyFrom: new Date('2027-01-05T12:00:00Z') });
    expect(lines.join(' ')).toContain('Your plan renews on 05/07/2027. Unless you cancel before then, £29 is taken that day. Your last payment was £29 too');
    expect(lines.join(' ')).not.toContain('trial');
  });

  it('never names a day that has gone', () => {
    const said = (now: string) => paymentReminder({
      payment: new Date('2027-01-05T16:00:00Z'), first: true, currency: 'GBP', monthlyFrom: new Date('2027-01-05T16:00:00Z'), now: new Date(now),
    }).lines.join(' ');
    expect(said('2027-01-04T09:00:00Z')).toContain('To stop this payment, cancel by the end of 04/01/2027 (UK time).');
    expect(said('2027-01-05T09:00:00Z')).toContain('To stop this payment, cancel now, because it’s taken later today.');
  });

  it('gives the day Stripe takes the next payment, after a short month too', () => {
    const next = (from: string, payment: string) => paymentReminder({
      payment: new Date(payment), first: false, currency: 'GBP', monthlyFrom: new Date(from),
    }).lines.join(' ').match(/The next payment after this one is on (\S+)\./)?.[1];
    expect(next('2027-08-31T12:00:00Z', '2028-02-29T12:00:00Z')).toBe('31/03/2028');
    expect(next('2027-08-31T12:00:00Z', '2028-08-31T12:00:00Z')).toBe('30/09/2028');
    expect(next('2027-01-05T12:00:00Z', '2027-01-05T12:00:00Z')).toBe('05/02/2027');
    // paid by the year in between, from another day
    expect(next('2027-01-31T12:00:00Z', '2028-03-05T12:00:00Z')).toBe('05/04/2028');
    expect(next('2027-01-05T12:00:00Z', '2028-08-20T12:00:00Z')).toBe('20/09/2028');
  });

  it('tells us when a customer outside the UK starts, and only then', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'team@kanosena.test');
    const { repository, sender, notices, warn } = setup();
    const trial = before('trialing', trialEnd, trialEnd);
    await notices.changed('org-1', none, trial);
    expect(sender.sendEmail).toHaveBeenCalledTimes(1);
    repository.find.mockResolvedValue({ country: 'DE' });
    await notices.changed('org-1', none, trial);
    expect(sender.sendEmail.mock.calls[2]).toEqual(['team@kanosena.test', 'New customer outside the UK: DE',
      expect.stringMatching(/org-1 has started Standard from DE\. First payment: 05\/01\/2027\..*EU VAT is due from the first payment/), 'top']);
    repository.find.mockResolvedValue({ country: 'US' });
    await notices.changed('org-1', none, trial);
    expect(sender.sendEmail.mock.calls[4][2]).toContain('Check when that country starts taxing');
    // in the EEA, but outside the EU's VAT
    repository.find.mockResolvedValue({ country: 'NO' });
    await notices.changed('org-1', none, trial);
    expect(sender.sendEmail.mock.calls[6][2]).toContain('Check when that country starts taxing');
    // first read after the trial was paid for: still the day of that payment
    await notices.changed('org-1', none, before('active', trialEnd, later));
    expect(sender.sendEmail.mock.calls[9][2]).toContain('First payment: 05/01/2027.');
    expect(warn).toHaveBeenCalledTimes(4);
    sender.sendEmail.mockClear();
    await notices.changed('org-1', trial, before('canceling', trialEnd, trialEnd));
    expect(sender.sendEmail).toHaveBeenCalledTimes(1);
    repository.find.mockRejectedValue(new Error('private detail'));
    await expect(notices.changed('org-1', none, trial)).resolves.toBeUndefined();
    expect(warn.mock.calls.flat().join(' ')).not.toContain('private');
  });

  // OURS (2026-12-28)
  it('emails the owner about a payment that failed, also when its amount can’t be read, and reads that for nothing else', async () => {
    const { sender, notices } = setup();
    const about = vi.fn(async () => ({ minor: 2900, endsNow: true }));
    await notices.changed('org-1', before('active'), before('past_due'), new Date(), about);
    expect(sender.inAppNotification).toHaveBeenCalledTimes(1);
    expect(sender.sendEmail.mock.lastCall?.[1]).toBe('Your £29 payment for Standard didn’t go through');
    about.mockRejectedValueOnce(new Error('away'));
    await notices.changed('org-1', before('active'), before('past_due'), new Date(), about);
    expect(sender.sendEmail.mock.lastCall?.[1]).toBe('Your payment for Standard didn’t go through');
    about.mockClear();
    await notices.changed('org-1', before('past_due'), before('active'), new Date(), about);
    expect(about).not.toHaveBeenCalled();
  });

  it('tells the owner what was refunded, all of a payment or part of it', async () => {
    const { repository, sender, notices } = setup();
    await notices.refunded('org-1', { minor: 2900, of: 2900, currency: 'GBP' });
    const [, subject, body] = sender.sendEmail.mock.lastCall!;
    expect(subject).toBe('We’ve refunded £29');
    expect(body).toContain('We’ve refunded your £29 payment in full, to the card you paid with.');
    expect(body).toContain('It usually takes 5 to 10 working days to show on your statement, depending on your bank.');
    vi.stubEnv('OURS_VAT_REGISTERED', 'true');
    await notices.refunded('org-1', { minor: 933, of: 2900, currency: 'GBP' });
    expect(sender.sendEmail.mock.lastCall?.[2]).toContain('We’ve refunded £9.33 of your £29 payment, to the card you paid with.');
    sender.sendEmail.mockClear();
    repository.closure.mockResolvedValue('closed');
    await notices.refunded('org-1', { minor: 2900, of: 2900, currency: 'GBP' });
    expect(sender.sendEmail).not.toHaveBeenCalled();
  });

  it('tells nobody about a business that is closing or closed', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'team@kanosena.test');
    for (const closure of ['closing', 'closed']) {
      const { repository, sender, notices } = setup();
      repository.closure.mockResolvedValue(closure);
      await notices.changed('org-1', before('active'), none);
      repository.find.mockResolvedValue({ country: 'US' });
      await notices.changed('org-1', none, before('active'));
      expect(sender.inAppNotification).not.toHaveBeenCalled();
      expect(sender.sendEmail).not.toHaveBeenCalled();
    }
  });

  it('never throws when the words can’t be made, here a date that isn’t one', async () => {
    const { sender, notices, warn } = setup();
    const broken = new Date(NaN);
    await expect(notices.changed('org-1', before('active'), before('canceling', null, broken))).resolves.toBeUndefined();
    expect(sender.sendEmail).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('counts Guernsey, Jersey and the Isle of Man as outside the UK', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'team@kanosena.test');
    const { repository, sender, notices } = setup();
    for (const country of ['GG', 'JE', 'IM']) {
      repository.find.mockResolvedValue({ country });
      await notices.changed('org-1', none, before('trialing', trialEnd, trialEnd));
      expect(sender.sendEmail.mock.lastCall!.slice(0, 2)).toEqual(['team@kanosena.test', `New customer outside the UK: ${country}`]);
    }
  });

  // go-live.md tells us to look for this line
  it('says which email couldn’t be queued, without the address', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'team@kanosena.test');
    const { repository, sender, notices, warn } = setup();
    sender.sendEmail.mockResolvedValueOnce(undefined as never);
    await notices.changed('org-1', before('active'), none);
    expect(warn.mock.calls).toEqual([['Autumn notices: one email could not be queued (org-1: Your Standard plan has ended).']]);
    // the note to us can fail the same way
    repository.find.mockResolvedValue({ country: 'US' });
    sender.sendEmail.mockResolvedValue(undefined as never);
    await expect(notices.changed('org-1', none, before('trialing', trialEnd, trialEnd))).resolves.toBeUndefined();
    expect(warn).toHaveBeenLastCalledWith('Autumn notices: one about a customer abroad could not be sent.');
    expect(warn.mock.calls.flat().join(' ')).not.toMatch(/@/);
  });

  it('never throws or waits long, and one failing doesn’t stop the other', async () => {
    const { sender, notices, warn } = setup();
    sender.inAppNotification.mockRejectedValueOnce(new Error('private detail'));
    await notices.changed('org-1', before('active'), none);
    expect(sender.sendEmail).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    sender.sendEmail.mockReturnValueOnce(new Promise(() => undefined));
    const waiting = notices.changed('org-1', before('active'), none);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(waiting).resolves.toBeUndefined();
    expect(warn.mock.calls.flat().join(' ')).not.toContain('private');
    expect(warn).toHaveBeenCalledTimes(2);
    // the sender isn't connected, which it doesn't say itself
    sender.sendEmail.mockResolvedValueOnce(undefined);
    await notices.changed('org-1', before('active'), none);
    expect(warn).toHaveBeenCalledTimes(3);
  });
});
