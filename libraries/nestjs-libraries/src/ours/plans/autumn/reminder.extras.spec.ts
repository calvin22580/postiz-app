// OURS (2026-12-28): what a payment reminder says after everything it must, and
// that nothing about it can hold the reminder up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paymentReminder, planAgreement } from './agreement';
import { AutumnNotices } from './notices';
import { offerOf, STANDARD_OFFER } from './offers';
import { refundPromise, soFarLine } from './reminder.extras';

vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));

const day = 24 * 60 * 60_000;
const payment = new Date('2027-01-05T10:00:00Z');
const start = new Date(+payment - 7 * day);
const rows = (count: number, batch = 'out') =>
  Array.from({ length: count }, (_, i) => ({ batchId: `${batch}${i}`, group: `${batch}${i}`, publishDate: start, integrationId: 'fb', image: '[]' }));
const refund = 'If your first payment is taken on 05/01/2027, you can cancel for any reason until the end of 19/01/2027 and we’ll refund your £29 in full.';
const soFar = 'So far, 7 of your posts have gone out and 5 more are scheduled.';

const setup = (over: object = {}) => {
  const row = {
    status: 'trialing', planId: 'standard', nextPlanId: null, trialEndsAt: payment, periodEnd: payment, planStartedAt: start, currency: 'gbp',
    reminderFrom: null, earlyReminderFor: null, carriedTrialEndsAt: null, refundAskedAt: null, ...over,
  };
  const plans = {
    find: vi.fn().mockResolvedValue(row), closure: vi.fn().mockResolvedValue(null), owner: vi.fn().mockResolvedValue({ email: 'jo@bakery.test' }),
    markReminded: vi.fn(), reversalHold: vi.fn().mockResolvedValue(null),
  };
  const mail = { inAppNotification: vi.fn(), sendEmail: vi.fn().mockResolvedValue({}), sendEmailSync: vi.fn().mockResolvedValue(true), hasProvider: () => true };
  const posts = { goneOut: vi.fn().mockResolvedValue(rows(7)), scheduled: vi.fn().mockResolvedValue(rows(5, 'waiting')), repeats: vi.fn().mockResolvedValue([]) };
  const notices = new AutumnNotices(plans as never, mail as never, mail as never, posts as never);
  const remind = async () => {
    await notices.remind('org-1');
    return mail.sendEmailSync.mock.lastCall![2] as string;
  };
  return { plans, mail, posts, notices, remind };
};

describe('what a payment reminder says last', () => {
  beforeEach(() => {
    vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
    vi.useFakeTimers({ now: +payment - 3 * day, toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('counts in plain words, and says nothing at none', () => {
    expect([[7, 5], [7, 0], [1, 1], [0, 5], [0, 1], [0, 0]].map(([sent, scheduled]) => soFarLine(sent, scheduled))).toEqual([
      soFar, 'So far, 7 of your posts have gone out.', 'So far, 1 of your posts has gone out and 1 more is scheduled.',
      '5 of your posts are scheduled.', '1 of your posts is scheduled.', null]);
  });

  it('promises a refund in the words they agreed to', () => {
    for (const offer of [STANDARD_OFFER, offerOf('standard_year')]) {
      const agreed = planAgreement({ starts: start, firstPayment: payment, currency: 'GBP', offer }).full.flatMap(({ lines }) => lines);
      expect(agreed).toContain(refundPromise(payment, offer, 'GBP'));
    }
  });

  it('comes after everything the law asks for, which hasn’t changed, and is smaller', async () => {
    const { posts, remind } = setup();
    const html = await remind();
    const { lines, action } = paymentReminder({ payment, first: true, currency: 'GBP', monthlyFrom: payment });
    const small = (line: string) => `<p style="font-size:13px;color:#5B5670;">${line}</p>`;
    expect(html).toBe([
      ...lines.map((line) => `<p>${line}</p>`),
      `<p>${action} <a href="https://app.example.test/plan">https://app.example.test/plan</a></p>`, small(refund), small(soFar),
    ].join(''));
    for (const read of Object.values(posts)) expect(read.mock.calls[0][0]).toBe('org-1');
  });

  it('promises a refund only when there would be one', async () => {
    const held = setup();
    held.plans.reversalHold.mockResolvedValue({ id: 'r' } as never);
    expect(await held.remind()).not.toContain('refund');
    // a later payment
    const later = setup({ status: 'active', trialEndsAt: new Date(+payment - 180 * day), reminderFrom: new Date(+payment - 190 * day) });
    const html = await later.remind();
    expect(html).toContain('Your plan renews on 05/01/2027.');
    expect(html).not.toContain('refund');
    expect(html).toContain(soFar);
  });

  it('leaves the count out when it would be too low', async () => {
    const { posts, remind } = setup();
    posts.repeats.mockResolvedValue([{ state: 'QUEUE' }]);
    expect(await remind()).not.toContain('of your posts');
  });

  it('sends the reminder without them when they fail or take too long', async () => {
    const failed = setup();
    failed.posts.goneOut.mockRejectedValue(new Error('no database'));
    failed.plans.reversalHold.mockRejectedValue(new Error('no database'));
    expect(await failed.remind()).toMatch(/plan<\/a><\/p>$/);
    expect(failed.plans.markReminded).toHaveBeenCalledTimes(1);

    vi.useFakeTimers({ now: +payment - 3 * day });
    const slow = setup();
    slow.posts.scheduled.mockReturnValue(new Promise(() => undefined));
    const sent = slow.remind();
    await vi.advanceTimersByTimeAsync(1900);
    expect(slow.mail.sendEmailSync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(await sent).toContain(refund);
    expect(await sent).not.toContain('of your posts');
  });

  // section 266: apart from any other information
  it('stays out of the notice of the 14 days for a refund', async () => {
    const { mail, posts, notices } = setup();
    const plan = { status: 'active', ending: false, startedAt: start, trialEndsAt: payment, periodEnd: new Date(+payment + 31 * day), paidFrom: null, planId: 'standard' };
    await notices.changed('org-1', { ...plan, status: 'trialing', periodEnd: payment } as never, plan as never, new Date(+payment + 60_000));
    expect(mail.sendEmail.mock.calls.map((call) => call[1])).toEqual(['You can cancel Kanosena Standard for a full refund until 19/01/2027']);
    expect(mail.sendEmail.mock.calls[0][2]).not.toContain('posts');
    expect(posts.goneOut).not.toHaveBeenCalled();
  });
});
