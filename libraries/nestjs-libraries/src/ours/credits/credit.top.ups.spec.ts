// OURS (2026-12-27): bought credits: finding the payment, the monthly limit,
// and money that goes back. Fake Autumn replies, no network or credentials.
// The balance itself is in credits.db.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException, Logger } from '@nestjs/common';
import { autumn } from '@gitroom/nestjs-libraries/ours/plans/autumn/client';
import { AutumnNotices } from '@gitroom/nestjs-libraries/ours/plans/autumn/notices';
import { CREDIT_PACKS } from './credit.config';
import { CreditTopUps } from './credit.top.ups';

const org = 'org-1';
const NOW = new Date('2026-12-27T12:00:00Z');
const MINUTE = 60_000;
const ago = (minutes: number) => new Date(+NOW - minutes * MINUTE);
const topUp = (over: Record<string, unknown> = {}) => ({
  stripe_id: 'in_9', plan_ids: ['credits_1000'], status: 'paid', total: 10, currency: 'gbp', created_at: +NOW, ...over,
});

function setup() {
  const repo = {
    account: vi.fn(async (): Promise<any> => null),
    spentMinor: vi.fn(async () => 0),
    bought: vi.fn(async () => 0),
    startBuying: vi.fn(async () => undefined),
    purchases: vi.fn(async (): Promise<any[]> => []),
    addPurchase: vi.fn(async () => true),
    lookNext: vi.fn(async () => undefined),
    setRefunded: vi.fn(async () => undefined),
    setDisputed: vi.fn(async () => undefined),
    setCap: vi.fn(async () => undefined),
    dueChecks: vi.fn(async (): Promise<any[]> => []),
    claimCheck: vi.fn(async () => true),
    unused: vi.fn(async () => [{ invoiceId: 'in_9', credits: 300, minor: 300, currency: 'gbp' }]),
  };
  const credits = { balance: vi.fn(async () => ({ used: 0, limit: 0, resetsOn: null as string | null, bought: 700, left: 700 })) };
  const billing = { closure: vi.fn(async (): Promise<string | null> => null) };
  const plans = { noteReview: vi.fn(async () => undefined) };
  const notices = { creditsBought: vi.fn(async () => undefined) };
  const topUps = new CreditTopUps(repo as never, credits as never, billing as never, plans as never, notices as never);
  const read = vi.spyOn(autumn, 'billingCustomer').mockResolvedValue({ invoices: [topUp()] } as never);
  return { topUps, repo, billing, plans, notices, read };
}
const refusal = (promise: Promise<unknown>) =>
  promise.then(() => null, (e) => (e instanceof HttpException ? [e.getStatus(), e.message] : e));

beforeEach(() => {
  // whatever a local .env switches on (Prisma's client reads it)
  for (const name of ['OURS_BILLING_MODE', 'OURS_CREDIT_SALES', 'OURS_PHOTO_ADVERTS', 'OURS_TRIAL_ONLY']) vi.stubEnv(name, '');
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('CreditTopUps', () => {
  it('shows the balance, what is on sale and the monthly limit', async () => {
    const { topUps, repo } = setup();
    repo.account.mockResolvedValue({ monthlyCapMinor: 2500, buyingAt: null });
    repo.spentMinor.mockResolvedValue(1000);
    expect(await topUps.overview(org, true)).toEqual({
      organizationId: org, used: 0, limit: 0, resetsOn: null, bought: 700, left: 700, canManage: true,
      salesOpen: false, packs: CREDIT_PACKS, uses: [], spending: { cap: 2500, spent: 1000, highestCap: 50_000 }, confirming: false,
    });
    // what it costs is for admins
    expect((await topUps.overview(org, false)).spending).toBeNull();
    // this month, by the calendar in London
    expect(repo.spentMinor).toHaveBeenCalledWith(org, new Date('2026-12-01T00:00:00Z'));
    expect(await refusal(topUps.setCap(org, false, 100, org))).toEqual([403, 'Only an admin of your team can change the limit.']);
    // switched to another business in another tab
    expect((await refusal(topUps.setCap(org, true, 100, 'org-2')))[0]).toBe(409);
    expect(repo.setCap).not.toHaveBeenCalled();
    await topUps.setCap(org, true, 100, org);
    expect(repo.setCap).toHaveBeenCalledWith(org, 100);
  });

  it('looks for a payment just made whenever an admin looks at the balance', async () => {
    const { topUps, repo, read } = setup();
    const waiting = { monthlyCapMinor: 5000, buyingAt: ago(1), checkAt: new Date(+NOW + MINUTE) };
    repo.account.mockResolvedValueOnce(waiting).mockResolvedValueOnce({ ...waiting, checkAt: null });
    expect((await topUps.overview(org, true)).confirming).toBe(false);
    expect(repo.addPurchase).toHaveBeenCalledTimes(1);
    // not there yet, or billing is away: the balance still shows
    read.mockResolvedValueOnce({ invoices: [] } as never).mockRejectedValueOnce(new Error('away'));
    repo.account.mockResolvedValue(waiting);
    expect(await topUps.overview(org, true)).toMatchObject({ confirming: true, left: 700 });
    expect(await topUps.overview(org, true)).toMatchObject({ confirming: true, left: 700 });
    // nobody else asks billing, and nobody does once the payment page has closed
    read.mockClear();
    expect((await topUps.overview(org, false)).confirming).toBe(false);
    repo.account.mockResolvedValue({ ...waiting, buyingAt: ago(26 * 60) });
    expect((await topUps.overview(org, true)).confirming).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });

  it('stops at the monthly limit, £50 to start with, and when credits already spent were refunded', async () => {
    const { topUps, repo } = setup();
    const [, , biggest] = CREDIT_PACKS;
    repo.spentMinor.mockResolvedValue(2500);
    expect(await refusal(topUps.assertCanBuy(org, biggest, 'GBP'))).toBeNull();
    repo.spentMinor.mockResolvedValue(2501);
    expect(await refusal(topUps.assertCanBuy(org, biggest, 'GBP'))).toEqual([
      409, 'That would go over your limit of £50 a month for credits. You can change the limit on Plan and usage.',
    ]);
    repo.bought.mockResolvedValue(-1);
    expect((await refusal(topUps.assertCanBuy(org, CREDIT_PACKS[0], 'GBP')))[1]).toContain('Please get in touch');
  });

  it('adds only paid top-ups, tells the owner once, and stops looking', async () => {
    const { topUps, repo, notices } = setup();
    repo.account.mockResolvedValue({ monthlyCapMinor: null, buyingAt: ago(1), checkAt: ago(0) });
    await topUps.record(org, [
      topUp(), topUp({ stripe_id: 'in_8', status: 'open' }), topUp({ stripe_id: 'in_7', plan_ids: ['standard'] }),
    ] as never);
    expect(repo.addPurchase.mock.calls).toEqual([[org, { credits: 1000, minor: 1000, currency: 'gbp', invoiceId: 'in_9', refundedMinor: 0, paidAt: NOW }]]);
    // one more look, for another page left open, once it has closed
    expect(repo.lookNext).toHaveBeenCalledWith(org, ago(1), ago(1 - 25 * 60));
    expect(notices.creditsBought).toHaveBeenCalledTimes(1);
    // another container was first
    repo.addPurchase.mockResolvedValue(false);
    await topUps.record(org, [topUp()] as never);
    expect(notices.creditsBought).toHaveBeenCalledTimes(1);
    // an older one isn't what they went to buy
    repo.lookNext.mockClear();
    repo.addPurchase.mockResolvedValue(true);
    await topUps.record(org, [topUp({ created_at: +ago(60) })] as never);
    expect(repo.lookNext).not.toHaveBeenCalled();
    // already there: only a refund since then changes anything
    repo.addPurchase.mockClear();
    repo.purchases.mockResolvedValue([{ invoiceId: 'in_9', minor: 1000, refundedMinor: 0, disputedMinor: 0 }]);
    await topUps.record(org, [topUp()] as never);
    expect(repo.setRefunded).not.toHaveBeenCalled();
    await topUps.record(org, [topUp({ refunded_amount: 7 })] as never);
    expect(repo.setRefunded).toHaveBeenCalledWith(org, 'in_9', 700);
    expect(repo.addPurchase).not.toHaveBeenCalled();
  });

  it('looks for a payment nobody came back from, less and less often, for as long as it can be paid', async () => {
    const { topUps, repo, read, notices } = setup();
    const due = async (minutes: number) => {
      repo.dueChecks.mockResolvedValueOnce([{ organizationId: org, buyingAt: ago(minutes), checkAt: ago(0) }]);
      await topUps.sweep();
      return (repo.claimCheck.mock.calls.at(-1) as unknown[])[2];
    };
    expect(await due(2)).toEqual(new Date(+NOW + 2 * MINUTE));
    expect(notices.creditsBought).toHaveBeenCalledTimes(1);
    expect(await due(400)).toEqual(new Date(+NOW + 100 * MINUTE));
    // never later than just after the page closes
    expect(await due(23 * 60)).toEqual(new Date(+NOW + 120 * MINUTE));
    expect(await due(25 * 60)).toBeNull();
    expect(read).toHaveBeenCalledTimes(4);
    // another container has it
    repo.claimCheck.mockResolvedValueOnce(false);
    await due(2);
    expect(read).toHaveBeenCalledTimes(4);
    // Autumn away: tried again, also when that was the last look
    read.mockRejectedValue(new Error('away'));
    expect(await due(25 * 60)).toEqual(new Date(+NOW + 60 * MINUTE));
    repo.dueChecks.mockRejectedValueOnce(new Error('db down'));
    await expect(topUps.sweep()).resolves.toBeUndefined();
  });

  it('asks a person to refund what a closed business never used', async () => {
    const { topUps, repo, billing, plans, read } = setup();
    repo.dueChecks.mockResolvedValue([{ organizationId: org, buyingAt: ago(60 * 24 * 60), checkAt: ago(1) }]);
    billing.closure.mockResolvedValue('closing');
    await topUps.sweep();
    expect(plans.noteReview).not.toHaveBeenCalled();
    billing.closure.mockResolvedValue('closed');
    // never let go of before the entry is written
    plans.noteReview.mockRejectedValueOnce(new Error('db down'));
    repo.claimCheck.mockClear();
    await topUps.sweep();
    expect(repo.claimCheck.mock.calls).toEqual([[org, ago(1), new Date(+NOW + 60 * MINUTE)]]);
    plans.noteReview.mockClear();
    await topUps.sweep();
    expect(repo.claimCheck).toHaveBeenLastCalledWith(org, new Date(+NOW + 60 * MINUTE), null);
    expect(read).not.toHaveBeenCalled();
    expect(plans.noteReview.mock.calls).toEqual([['autumn', {
      orgId: org, externalId: org, kind: 'credits-unused', reference: 'unused_in_9', reason: 'business-closed',
      invoiceId: 'in_9', amount: 300, currency: 'gbp', advice: 'credits-unused',
    }]]);
  });

  it('takes the credits off when their money goes back, and leaves everything else to the plan', async () => {
    const { topUps, repo, read } = setup();
    const back = (kind: string, amount = 700) =>
      topUps.reversed({ orgId: org, externalId: 'cus_1', invoiceId: 'in_9', kind, reference: 'ch_1', reason: 'x', amount } as never);
    // a plan's payment, for a business that never went to buy credits
    expect(await back('refund')).toBe(false);
    expect(read).not.toHaveBeenCalled();
    // refunded before it was ever seen here
    repo.account.mockResolvedValue({ buyingAt: ago(1) });
    repo.purchases.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValue([{ invoiceId: 'in_9', minor: 1000, refundedMinor: 0, disputedMinor: 0 }]);
    expect(await back('refund', 1000)).toBe(true);
    expect(repo.addPurchase).toHaveBeenCalledTimes(1);
    expect(repo.setRefunded).toHaveBeenCalledWith(org, 'in_9', 1000);
    expect(await back('partial-refund')).toBe(true);
    // a dispute is about the customer too, so a person still hears of it
    for (const [kind, amount] of [['dispute', 1000], ['dispute-won', 0]] as const) {
      expect(await back(kind, 1000)).toBe(false);
      expect(repo.setDisputed).toHaveBeenLastCalledWith(org, 'in_9', amount);
    }
    repo.setDisputed.mockClear();
    expect(await back('dispute-inquiry')).toBe(false);
    expect(repo.setDisputed).not.toHaveBeenCalled();
    repo.purchases.mockRejectedValue(new Error('db down'));
    expect(await back('refund')).toBe('retry');
  });
});

describe('the receipt for credits', () => {
  it('says what was bought, that it doesn’t repeat, and until when it can be refunded', async () => {
    vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
    const bell = { inAppNotification: vi.fn(async () => undefined) };
    const emails = { sendEmail: vi.fn(async () => true) };
    const repository = { closure: vi.fn(async (): Promise<string | null> => null), owner: vi.fn(async () => ({ email: 'jo@bakery.test' })) };
    const notices = new AutumnNotices(repository as never, bell as never, emails as never);
    const bought = { credits: 1000, minor: 1000, currency: 'gbp', paidAt: NOW };
    await notices.creditsBought(org, bought);
    const [, subject, text] = bell.inAppNotification.mock.calls[0] as unknown as string[];
    expect(subject).toBe('Your 1,000 credits are ready');
    expect(text).toContain('You bought 1,000 credits for £10 on 27/12/2026. It was one payment and doesn’t repeat.');
    expect(text).toContain('Email support@kanosena.com by the end of 10/01/2027.');
    expect(emails.sendEmail).toHaveBeenCalledTimes(1);
    // nothing is sent about a business that is closing
    repository.closure.mockResolvedValue('closing');
    await notices.creditsBought(org, bought);
    expect(bell.inAppNotification).toHaveBeenCalledTimes(1);
  });
});
