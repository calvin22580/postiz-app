// OURS (2026-12-22): what a business is told when its plan changes by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutumnNotices, planNotice } from './notices';

vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));

const day = 24 * 60 * 60_000;
const trialEnd = new Date('2027-01-05T10:00:00Z');
const later = new Date(+trialEnd + 31 * day);
const before = (status: string, trialEndsAt: Date | null = null, periodEnd: Date | null = later, ending = status === 'canceling') =>
  ({ status, ending, trialEndsAt, periodEnd }) as Parameters<typeof planNotice>[0];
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
    const started = { subject: 'Your Standard plan has started', email: false };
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

  it('says nothing about starting or keeping a plan, or a payment put right', () => {
    for (const [was, now] of [['none', 'trialing'], ['none', 'active'], ['canceling', 'canceling'],
      ['canceling', 'active'], ['canceling', 'trialing'], ['past_due', 'active'], ['none', 'none']] as const) {
      expect(planNotice(before(was), before(now))).toBeNull();
    }
  });
});

describe('AutumnNotices', () => {
  const setup = () => {
    const repository = {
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
