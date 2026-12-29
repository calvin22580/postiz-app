// OURS (2026-12-28): what is recorded and sent when an advert led somewhere,
// and that nothing here can stop a sign-up, a payment page or a webhook.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdResultsService } from './ad.results.service';
import { openAiAds } from './ad.results.config';
import { openAiEvent, tellOpenAi, type AdResult } from './openai.ads';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const now = new Date('2027-01-05T10:00:00Z');
const org = 'org-1';

const result = (extra: Partial<AdResult> = {}): AdResult => ({
  id: 'event-1', type: 'trial_started', clickId: 'click-1', happenedAt: now,
  planId: null, amount: null, currency: null, ...extra,
});

const setup = () => {
  const repository = {
    remember: vi.fn(async () => {}), record: vi.fn(async (_org: string, _result: unknown) => {}), forget: vi.fn(async () => {}),
    due: vi.fn(async (): Promise<unknown[]> => []), claim: vi.fn(async (): Promise<Date | null> => now),
    clickId: vi.fn(async (): Promise<string | null> => 'click-1'), paying: vi.fn(async () => true),
    sent: vi.fn(async () => {}), retry: vi.fn(async () => {}), drop: vi.fn(async () => {}), forgetOld: vi.fn(async () => {}),
  };
  return { repository, service: new AdResultsService(repository as never) };
};
const row = (extra = {}) => ({ ...result(), organizationId: org, attempts: 0, ...extra });

const none = { status: 'none', ending: false, startedAt: null, movedAt: null, trialEndsAt: null, periodEnd: null } as never;
const trial = {
  status: 'trialing', ending: false, startedAt: now, movedAt: null, trialEndsAt: new Date(+now + 7 * DAY),
  periodEnd: new Date(+now + 7 * DAY), planId: 'standard', currency: 'gbp',
};
const paid = { ...trial, status: 'active', periodEnd: new Date(+now + 38 * DAY) };

let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.stubEnv('OURS_OPENAI_ADS_PIXEL_ID', 'pixel-1');
  vi.stubEnv('OURS_OPENAI_ADS_API_KEY', 'secret-1');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
  fetcher = vi.fn(async () => new Response('{}', { status: 200 }));
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('what OpenAI is told', () => {
  it('is off without both settings', async () => {
    expect(openAiAds({ OURS_OPENAI_ADS_PIXEL_ID: 'p' })).toBeNull();
    expect(openAiAds({ OURS_OPENAI_ADS_API_KEY: 'k', OURS_OPENAI_ADS_PIXEL_ID: ' ' })).toBeNull();
    vi.stubEnv('OURS_OPENAI_ADS_API_KEY', '');
    expect(await tellOpenAi(result())).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('gets its click reference, what happened and the plan, and nothing about the person', () => {
    expect(openAiEvent(result({ type: 'subscription_created', planId: 'standard', amount: 2900, currency: 'gbp' }))).toEqual({
      id: 'event-1', type: 'subscription_created', timestamp_ms: +now, oppref: 'click-1',
      source_url: 'https://app.example.test/plan', action_source: 'web', opt_out: true,
      data: { type: 'plan_enrollment', plan_id: 'standard', amount: 2900, currency: 'GBP' },
    });
    expect(openAiEvent(result({ type: 'registration_completed' }))).toMatchObject({
      source_url: 'https://app.example.test/auth/trial', data: { type: 'customer_action' },
    });
    expect(openAiEvent(result({ type: 'checkout_started' })).data).toEqual({ type: 'contents' });
  });

  it('sends one event at a time, with the key only in its header', async () => {
    expect(await tellOpenAi(result())).toBe(true);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://bzr.openai.com/v1/events?pid=pixel-1');
    expect(init.headers.Authorization).toBe('Bearer secret-1');
    expect(JSON.parse(init.body).events).toHaveLength(1);
    expect(init.body).not.toContain('secret-1');
  });

  it('answers false, and never throws, when OpenAI refuses or is away', async () => {
    fetcher.mockResolvedValueOnce(new Response('no', { status: 400 })).mockRejectedValueOnce(new Error('down'));
    expect(await tellOpenAi(result())).toBe(false);
    expect(await tellOpenAi(result())).toBe(false);
  });
});

describe('what is recorded', () => {
  it('a sign-up only with a click reference and the settings', async () => {
    const f = setup();
    await f.service.signedUp(org, undefined);
    await f.service.signedUp(org, 'click-1');
    expect(f.repository.remember.mock.calls).toEqual([[org, 'click-1']]);
    expect(f.repository.record).toHaveBeenCalledTimes(1);
    vi.stubEnv('OURS_OPENAI_ADS_PIXEL_ID', '');
    await f.service.signedUp(org, 'click-1');
    await f.service.cardPageOpened(org);
    await f.service.planChanged(org, none, trial as never, now);
    expect(f.repository.remember).toHaveBeenCalledTimes(1);
    expect(f.repository.record).toHaveBeenCalledTimes(1);
  });

  it('a new trial, once it starts, with no price: nothing has been paid', async () => {
    const f = setup();
    await f.service.planChanged(org, none, trial as never, now);
    expect(f.repository.record.mock.calls).toEqual([[org, { type: 'trial_started', happenedAt: now, planId: 'standard' }]]);
    await f.service.planChanged(org, trial as never, trial as never, now);
    expect(f.repository.record).toHaveBeenCalledTimes(1);
  });

  it('a payment, held back until the card can no longer be refused', async () => {
    const f = setup();
    const readAt = new Date(+now + 7 * DAY + 60_000);
    await f.service.planChanged(org, trial as never, paid as never, readAt);
    expect(f.repository.record.mock.calls).toEqual([[org, {
      type: 'subscription_created', happenedAt: readAt, planId: 'standard', amount: 2900, currency: 'gbp',
      sendAt: new Date(+readAt + 3 * HOUR), planSince: now,
    }]]);
  });

  it('no payment while one has failed, and none when the trial just ends', async () => {
    const f = setup();
    const readAt = new Date(+now + 7 * DAY + 60_000);
    await f.service.planChanged(org, trial as never, { ...paid, status: 'past_due' } as never, readAt);
    await f.service.planChanged(org, trial as never, none, readAt);
    expect(f.repository.record).not.toHaveBeenCalled();
  });

  it('no payment for a plan they asked their money back for, but one for the next plan they buy', async () => {
    const f = setup();
    const readAt = new Date(+now + 8 * DAY);
    const undone = { ...paid, status: 'past_due', refundAskedAt: readAt, paidFrom: null };
    await f.service.planChanged(org, undone as never, { ...paid, status: 'canceling', ending: true } as never, readAt);
    expect(f.repository.record).not.toHaveBeenCalled();
    const again = { ...paid, startedAt: readAt, trialEndsAt: null };
    await f.service.planChanged(org, undone as never, again as never, new Date(+readAt + 60_000));
    expect(f.repository.record.mock.calls).toMatchObject([[org, { type: 'subscription_created' }]]);
  });

  it('never throws at its callers when the database is away', async () => {
    const f = setup();
    f.repository.record.mockRejectedValue(new Error('down'));
    await f.service.signedUp(org, 'click-1');
    await f.service.cardPageOpened(org);
    await f.service.planChanged(org, none, trial as never, now);
    f.repository.remember.mockRejectedValue(new Error('down'));
    await f.service.signedUp(org, 'click-1');
  });
});

describe('the sweep', () => {
  it('sends what is due and marks it', async () => {
    const f = setup();
    f.repository.due.mockResolvedValue([row()]);
    await f.service.sweep();
    expect(JSON.parse(fetcher.mock.calls[0][1].body).events[0]).toMatchObject({ id: 'event-1', oppref: 'click-1' });
    expect(f.repository.sent).toHaveBeenCalledWith(org, 'event-1');
    expect(f.repository.retry).not.toHaveBeenCalled();
  });

  it('tries again later when OpenAI is away', async () => {
    const f = setup();
    f.repository.due.mockResolvedValue([row({ attempts: 2 })]);
    fetcher.mockRejectedValue(new Error('down'));
    await f.service.sweep();
    expect(f.repository.retry).toHaveBeenCalledWith(org, 'event-1', now, 3);
    expect(f.repository.sent).not.toHaveBeenCalled();
  });

  it('sends nothing another container has, that was withdrawn, or whose payment failed after all', async () => {
    const f = setup();
    f.repository.due.mockResolvedValue([row()]);
    f.repository.claim.mockResolvedValueOnce(null);
    await f.service.sweep();
    expect(f.repository.drop).not.toHaveBeenCalled();
    f.repository.clickId.mockResolvedValueOnce(null);
    await f.service.sweep();
    f.repository.due.mockResolvedValue([row({ type: 'subscription_created' })]);
    f.repository.paying.mockResolvedValue(false);
    await f.service.sweep();
    expect(f.repository.drop).toHaveBeenCalledTimes(2);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('sends nothing once a no has been taken in while the payment was being checked', async () => {
    const f = setup();
    f.repository.due.mockResolvedValue([row({ type: 'subscription_created' })]);
    f.repository.paying.mockImplementation(async () => {
      f.repository.clickId.mockResolvedValue(null); // forgotten meanwhile
      return true;
    });
    await f.service.sweep();
    expect(f.repository.paying).toHaveBeenCalledWith(org, now);
    expect(fetcher).not.toHaveBeenCalled();
    expect(f.repository.drop).toHaveBeenCalledWith(org, 'event-1');
  });

  it('still removes old references while it is off, and sends nothing', async () => {
    const f = setup();
    vi.stubEnv('OURS_OPENAI_ADS_API_KEY', '');
    await f.service.sweep();
    expect(f.repository.forgetOld).toHaveBeenCalled();
    expect(f.repository.due).not.toHaveBeenCalled();
    f.repository.forgetOld.mockRejectedValue(new Error('down'));
    await f.service.sweep();
  });
});
