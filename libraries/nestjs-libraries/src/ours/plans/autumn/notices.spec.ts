// OURS (2026-12-22): what a business is told when its plan changes by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paymentReminder, planAgreement } from './agreement';
import { AutumnNotices, planNotice } from './notices';

vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));

const day = 24 * 60 * 60_000;
const trialEnd = new Date('2027-01-05T10:00:00Z');
const later = new Date(+trialEnd + 31 * day);
const before = (status: string, trialEndsAt: Date | null = null, periodEnd: Date | null = later, ending = status === 'canceling') =>
  // with no trial on it, a plan paid for already
  ({ status, ending, trialEndsAt, periodEnd, paidFrom: trialEndsAt || status === 'none' ? null : later }) as Parameters<typeof planNotice>[0];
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

  it('leaves emails about payments to Stripe', () => {
    expect(planNotice(before('active'), before('past_due'))).toMatchObject({ subject: 'Your payment didn’t go through', email: false });
  });

  it('says Standard has started once Stripe has moved it on from the trial, not at the trial’s end', () => {
    const inTrial = before('trialing', trialEnd, trialEnd);
    const pastIt = before('active', trialEnd, trialEnd);
    const started = { subject: 'Your Standard plan has started', email: true };
    expect(planNotice(inTrial, pastIt)).toBeNull();
    expect(planNotice(pastIt, before('active', trialEnd, later))).toMatchObject(started);
    expect(planNotice(inTrial, before('active', trialEnd, later))).toMatchObject(started);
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
    expect(planNotice(before('canceling'), cancelled)).toMatchObject({ subject: 'Your payment didn’t go through' });
    // the first payment failed, and the period hasn't moved on from the trial's
    expect(planNotice(before('trialing', trialEnd, trialEnd), before('past_due', trialEnd, trialEnd, true))?.lines[0])
      .toBe('Your Standard plan has been cancelled. It ends on 05/01/2027 and won’t renew.');
    // then paid, or kept
    expect(planNotice(cancelled, before('canceling'))).toBeNull();
    expect(planNotice(cancelled, unpaid)).toBeNull();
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
    const notice = planNotice(before('active', trialEnd, trialEnd), before('active', trialEnd, later), soon);
    expect(notice?.lines).toEqual(['Your free trial has ended and your Standard plan has started.']);
    expect(notice?.mail?.subject).toBe('You can cancel Kanosena Standard for a full refund until 19/01/2027');
    expect(notice?.mail?.lines.join(' ')).toContain('from 05/01/2027 to the end of 19/01/2027. You can cancel for any reason, and it costs you nothing.');
    expect(notice?.mail?.lines.join(' ')).toContain('we refund your £29 payment in full, to the card you paid with, within 14 days');
    const late = planNotice(before('past_due', trialEnd, later), before('active', trialEnd, later), new Date(+trialEnd + 4 * day));
    expect(late?.mail?.subject).toContain('until 23/01/2027');
    // told once: the row now has the day
    expect(planNotice({ ...before('past_due', trialEnd, later), paidFrom: trialEnd }, before('active', trialEnd, later))).toBeNull();
  });

  it('says nothing more to someone told their plan ended when they asked for a refund', () => {
    const asked = { ...before('active'), refundAskedAt: trialEnd };
    expect(planNotice(asked, before('canceling'))).toBeNull();
    expect(planNotice({ ...before('canceling'), refundAskedAt: trialEnd }, none)).toBeNull();
  });

  it('says nothing about keeping a plan, or a payment put right', () => {
    for (const [was, now] of [['canceling', 'canceling'],
      ['canceling', 'active'], ['canceling', 'trialing'], ['past_due', 'active'], ['none', 'none']] as const) {
      expect(planNotice(before(was), before(now))).toBeNull();
    }
  });
});

// OURS (2026-12-23)
describe('starting a plan', () => {
  const start = new Date(+trialEnd - 14 * day);
  const words = (sections?: { heading: string; lines: string[] }[]) => sections?.map((s) => [s.heading, ...s.lines].join(' ')).join(' ') ?? '';

  it('emails what was agreed when a trial starts, with the same words as the plan screen', () => {
    const notice = planNotice(none, before('trialing', trialEnd, trialEnd));
    expect(notice).toMatchObject({ subject: 'Your Standard free trial has started', email: true });
    expect(notice?.lines).toEqual(['Your free trial of Standard has started. Your first payment is on 05/01/2027 unless you cancel before then.']);
    const agreed = planAgreement({ starts: start, firstPayment: trialEnd, currency: 'GBP' });
    expect(notice?.sections).toEqual([{ heading: 'What you’ve agreed to', lines: agreed.key }, ...agreed.full]);
  });

  it('emails it for a plan paid for straight away', () => {
    const notice = planNotice(none, { ...before('active', null, later), currency: 'gbp' }, start);
    expect(notice).toMatchObject({ subject: 'Your Standard plan has started', email: true });
    expect(words(notice?.sections)).toContain('Your first payment of £29 is taken today (22/12/2026).');
  });

  it('covers everything the law lists for a free trial', () => {
    vi.stubEnv('FRONTEND_URL', 'https://app.example.test/');
    const { key, full } = planAgreement({ starts: start, firstPayment: trialEnd, currency: 'GBP' });
    vi.unstubAllEnvs();
    expect(key).toEqual([
      'Your free trial lasts 14 days. You pay nothing today (22/12/2026).',
      'Unless you cancel before the trial ends, your first payment of £29 is taken on 05/01/2027.',
      'After that, £29 is taken every month. The plan carries on, and so do the payments, until you cancel.',
      'If you don’t cancel during the trial, the least you’ll pay in total is £29.',
      'To cancel, choose “Cancel plan” on the Plan and usage page (https://app.example.test/plan) or email support@kanosena.com. You don’t need to give any notice.',
      'Changed your mind? Cancel within 14 days of starting, or within 14 days of your first payment, and we’ll refund anything you’ve paid in full. The full details say more.',
      'We’ll email you a reminder before your first payment, and then before a payment about every six months. Each one comes 8 to 5 days before the payment.',
      'We can change the price. We’d email you at least 30 days before a new price applies to you, so you can cancel first.',
      'You pay by card, on Stripe’s secure page.',
    ]);
    const all = words(full);
    // both 14-day periods, each to the end of its 14th day after
    expect(all).toContain('until the end of 05/01/2027. You pay nothing during the free trial');
    expect(all).toContain('If your first payment is taken on 05/01/2027, you can cancel for any reason until the end of 19/01/2027 and we’ll refund your £29 in full.');
    for (const needed of ['Consumer Rights Act 2015', 'within 5 working days', 'Steady Lamp Ltd', '128 City Road', 'support@kanosena.com', 'to the card you paid with, within 14 days']) {
      expect(all).toContain(needed);
    }
  });

  it('has one 14-day period when there is no trial', () => {
    const { key, full } = planAgreement({ starts: start, firstPayment: null, currency: 'GBP' });
    expect(key.join(' ')).not.toContain('trial');
    expect(words(full)).toContain('until the end of 05/01/2027. We’ll refund your £29 in full.');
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
    const sender = { inAppNotification: vi.fn().mockResolvedValue(undefined), sendEmail: vi.fn().mockResolvedValue({ workflowId: 'w' }) };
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
    expect(sender.sendEmail.mock.calls[0][2]).toContain('Your free trial lasts 14 days.');
    expect(sender.sendEmail.mock.calls[0][2]).toContain('Consumer Rights Act 2015');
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
    vi.useFakeTimers({ now: +trialEnd - 7 * 86_400_000, toFake: ['Date'] });
    const markReminded = vi.fn().mockResolvedValue(true);
    Object.assign(repository, { markReminded });
    const row = { ...before('trialing', trialEnd, trialEnd), currency: 'gbp', reminderFrom: null, carriedTrialEndsAt: null };
    repository.find.mockResolvedValue(row as never);
    expect(await notices.remind('org-1')).toBe(true);
    const [to, subject, html] = sender.sendEmail.mock.calls[0];
    expect(to).toBe('jo@bakery.test');
    expect(subject).toBe('Reminder: £29 will be taken on 05/01/2027 for Kanosena Standard');
    for (const words of ['your first payment of £29 is taken that day', 'You haven’t paid anything for this plan so far.',
      'The next payment after this one is on 05/02/2027.', 'the least you’ll pay in total is £29.',
      'cancel by the end of 04/01/2027', 'support@kanosena.com', 'href="https://app.example.test/plan"']) expect(html).toContain(words);
    expect(markReminded.mock.calls).toEqual([['org-1', null, trialEnd]]);
    expect(warn).not.toHaveBeenCalled();
    // another worker is sending it
    markReminded.mockResolvedValueOnce(false);
    expect(await notices.remind('org-1')).toBe(true);
    expect(sender.sendEmail).toHaveBeenCalledTimes(1);
    // the sender isn't there: put back
    sender.sendEmail.mockResolvedValueOnce(undefined as never);
    await expect(notices.remind('org-1')).rejects.toThrow();
    expect(markReminded).toHaveBeenLastCalledWith('org-1', trialEnd, null);
    // late is better than never, and we're told
    vi.setSystemTime(+trialEnd - 2 * 86_400_000);
    expect(await notices.remind('org-1')).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('later than promised'));
    // too late, closing, or already sent
    sender.sendEmail.mockClear();
    vi.setSystemTime(+trialEnd + 1);
    expect(await notices.remind('org-1')).toBe(false);
    vi.setSystemTime(+trialEnd - 7 * 86_400_000);
    repository.closure.mockResolvedValueOnce('closing' as never);
    expect(await notices.remind('org-1')).toBe(false);
    repository.find.mockResolvedValue({ ...row, reminderFrom: trialEnd } as never);
    expect(await notices.remind('org-1')).toBe(false);
    expect(sender.sendEmail).not.toHaveBeenCalled();
  });

  it('compares a later payment with the last one', () => {
    const { lines } = paymentReminder({ payment: new Date('2027-07-05T12:00:00Z'), first: false, currency: 'GBP' });
    expect(lines.join(' ')).toContain('Your plan renews on 05/07/2027. Unless you cancel before then, £29 is taken that day. Your last payment was £29 too');
    expect(lines.join(' ')).not.toContain('trial');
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
    expect(sender.sendEmail.mock.calls[4][2]).toContain('Check whether that country taxes');
    sender.sendEmail.mockClear();
    await notices.changed('org-1', trial, before('canceling', trialEnd, trialEnd));
    expect(sender.sendEmail).toHaveBeenCalledTimes(1);
    repository.find.mockRejectedValue(new Error('private detail'));
    await expect(notices.changed('org-1', none, trial)).resolves.toBeUndefined();
    expect(warn.mock.calls.flat().join(' ')).not.toContain('private');
  });

  it('only uses the bell for a payment that failed', async () => {
    const { sender, notices } = setup();
    await notices.changed('org-1', before('active'), before('past_due'));
    expect(sender.inAppNotification).toHaveBeenCalledTimes(1);
    expect(sender.sendEmail).not.toHaveBeenCalled();
  });

  it('tells nobody about a business that is closing or closed', async () => {
    for (const closure of ['closing', 'closed']) {
      const { repository, sender, notices } = setup();
      repository.closure.mockResolvedValue(closure);
      await notices.changed('org-1', before('active'), none);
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
