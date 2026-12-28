// OURS (2026-12-28): when a business is told that its last scheduled post is
// about to go out, what it says, and that it is said once.
import { HttpException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countPosts, stillRepeats, TOLD } from './running.low.repository';
import { lastPostNotice, RunningLowService, sendingTime } from './running.low.service';

const org = 'org-1';
const HOUR = 60 * 60_000;
// a Wednesday, 12:00 in London
const now = new Date('2027-01-13T12:00:00Z');
const at = (hours: number) => new Date(+now + hours * HOUR);

const channel = (over = {}) => ({
  name: 'Towpath Cycles', customName: null, providerIdentifier: 'facebook', ...over,
});
const out = (batchId: string | null, over = {}) => ({ batchId, group: `group-${batchId}`, publishDate: at(-72), integrationId: 'c1', ...over });

// weekly, out twice so far
const weekly = (over = {}) => ({ state: 'PUBLISHED', intervalInDays: 7, updatedAt: at(-72), publishedAt: at(-72), releaseId: 'r1', ...over });

const setup = ({ last = { at: at(24), channels: [channel()] }, sent = [out('a'), out('b')], busy = false, repeats = [], later = false, closure = null, wantsEmail = true }: Record<string, any> = {}) => {
  // one Redis and one bell for every container
  const claims = new Set<string>();
  const bell: { at: Date; content: string }[] = [];
  const repository = {
    dueSoon: vi.fn().mockResolvedValue([org]),
    last: vi.fn().mockResolvedValue(last),
    looksAfterItself: vi.fn().mockResolvedValue(busy),
    goneOut: vi.fn().mockResolvedValue(sent),
    repeats: vi.fn().mockResolvedValue(repeats),
    anyLater: vi.fn().mockResolvedValue(later),
    scheduled: vi.fn().mockResolvedValue([]),
    told: vi.fn(async (_org: string, since: Date) => bell.some((row) => row.at >= since && row.content.startsWith(TOLD))),
    claim: vi.fn(async (orgId: string) => !claims.has(orgId) && !!claims.add(orgId)),
    wantsEmail: vi.fn().mockResolvedValue(wantsEmail),
  };
  const plan = { assertActive: vi.fn().mockResolvedValue(undefined) };
  const plans = { closure: vi.fn().mockResolvedValue(closure), owner: vi.fn().mockResolvedValue({ id: 'owner-1', email: 'owner@example.test' }) };
  const notifications = { inAppNotification: vi.fn(async (_org: string, _subject: string, content: string) => void bell.push({ at: new Date(), content })) };
  const mail = { hasProvider: vi.fn(() => true), sendEmailSync: vi.fn().mockResolvedValue(true) };
  const container = () => new RunningLowService(repository as never, plan as never, plans as never, notifications as never, mail as never);
  return { service: container(), container, repository, plan, plans, notifications, mail, claims, bell };
};

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  vi.stubEnv('OURS_RUNNING_LOW', 'true');
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.stubEnv('OURS_DEFAULT_TIMEZONE', '');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('what it says', () => {
  it('gives the day, the time and the channels, and nothing to buy', () => {
    const { subject, bell, html } = lastPostNotice(new Date('2027-01-14T09:00:00Z'), [
      channel(), channel({ providerIdentifier: 'instagram-standalone', customName: 'Tom & Jo' }),
    ], 12);
    expect(subject).toBe('Your last scheduled post goes out on 14/01/2027');
    expect(bell).toBe('Your last scheduled post goes out on 14/01/2027 at 09:00 on Facebook (Towpath Cycles) and Instagram (Tom & Jo). ' +
      'Nothing is scheduled after that. Add more posts: https://app.example.test/launches');
    expect(html).toContain('<p>It goes out on Thursday 14/01/2027 at 09:00 on Facebook (Towpath Cycles) and Instagram (Tom &amp; Jo). Nothing is scheduled after that.</p>');
    expect(html).toContain('<p>12 posts have gone out in the last 30 days.</p>');
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toMatch(/<a href="https:\/\/app\.example\.test\/launches"[^>]*>Add more posts<\/a>/);
    expect(subject + bell + html).not.toMatch(/£|offer|discount|upgrade|Postiz/i);
  });
  it('doesn’t say nothing is scheduled when something is, on a channel that doesn’t work', () => {
    const { bell, html } = lastPostNotice(at(24), [channel()], 0, true);
    for (const words of [bell, html]) {
      expect(words).toContain('(Towpath Cycles). Nothing after that is on a channel that works.');
      expect(words).not.toContain('Nothing is scheduled');
    }
  });
  it('leaves out the count at nought, and counts one', () => {
    expect(lastPostNotice(at(24), [channel()], 0).html).not.toContain('gone out');
    expect(lastPostNotice(at(24), [channel()], 1).html).toContain('1 post has gone out in the last 30 days.');
  });
  it('uses the clock of the time zone setting, in summer and across midnight', () => {
    const said = (iso: string) => lastPostNotice(new Date(iso), [channel()], 0);
    expect(said('2027-07-14T23:30:00Z')).toMatchObject({ subject: `${TOLD}15/07/2027`, html: expect.stringContaining('Thursday 15/07/2027 at 00:30') });
    expect(said('2027-01-14T23:30:00Z').subject).toBe(`${TOLD}14/01/2027`);
    vi.stubEnv('OURS_DEFAULT_TIMEZONE', 'America/New_York');
    expect(said('2027-07-14T03:30:00Z').subject).toBe(`${TOLD}13/07/2027`);
  });
});

describe('when it is said', () => {
  it('keeps to 8am until 7pm on that clock', async () => {
    for (const [time, sends] of [
      ['2027-01-13T07:59:00Z', false], ['2027-01-13T08:00:00Z', true], ['2027-01-13T18:59:00Z', true], ['2027-01-13T19:00:00Z', false],
      // summer time
      ['2027-07-13T06:59:00Z', false], ['2027-07-13T07:00:00Z', true], ['2027-07-13T17:59:00Z', true], ['2027-07-13T18:00:00Z', false],
    ] as const) expect(sendingTime(new Date(time)), time).toBe(sends);
    vi.setSystemTime(new Date('2027-01-13T20:00:00Z'));
    const { service, repository } = setup();
    await service.sweep();
    expect(repository.dueSoon).not.toHaveBeenCalled();
  });
  it.each([[11.9, 0], [12, 1], [24, 1], [48, 1], [48.1, 0]])('a last post %s hours away: %s', async (hours, times) => {
    const { service, mail, notifications } = setup({ last: { at: at(hours), channels: [channel()] } });
    await service.sweep();
    expect(notifications.inAppNotification).toHaveBeenCalledTimes(times);
    expect(mail.sendEmailSync).toHaveBeenCalledTimes(times);
  });
  it.each([
    ['nothing is waiting', { last: null }],
    ['another post repeats, or was added in the last day', { busy: true }],
    ['nothing has gone out before', { sent: [] }],
    ['the business is closing', { closure: 'closing' }],
  ])('says nothing when %s', async (_name, given) => {
    const { service, repository, notifications, mail } = setup(given);
    await service.sweep();
    expect(repository.claim).not.toHaveBeenCalled();
    expect(notifications.inAppNotification).not.toHaveBeenCalled();
    expect(mail.sendEmailSync).not.toHaveBeenCalled();
  });
  it('looks for anything later on another channel before it says there is nothing', async () => {
    const { service, repository, bell } = setup({ later: true });
    await service.sweep();
    expect(repository.anyLater).toHaveBeenCalledWith(org, at(24), now);
    expect(bell[0].content).toContain('Nothing after that is on a channel that works.');
  });
  it('gives no count when a repeating post went out in that time', async () => {
    const counts = async (repeats: object[]) => {
      const { service, mail } = setup({ repeats });
      await service.sweep();
      return mail.sendEmailSync.mock.calls[0][2].includes('2 posts have gone out');
    };
    expect(await counts([weekly({ state: 'ERROR' })])).toBe(false);
    expect(await counts([weekly({ state: 'ERROR', publishedAt: at(-24 * 31) })])).toBe(true);
  });
  it('tells a business whose only posts so far were repeating ones', async () => {
    const { service, notifications } = setup({ sent: [], repeats: [weekly({ state: 'ERROR' })] });
    await service.sweep();
    expect(notifications.inAppNotification).toHaveBeenCalledTimes(1);
  });
  it('takes a repeating post as stopped once a day more than its interval has gone by since it failed', () => {
    const failed = (hours: number, intervalInDays = 7) => stillRepeats(weekly({ state: 'ERROR', updatedAt: at(-hours), intervalInDays }) as never, now);
    expect([failed(8 * 24), failed(8 * 24 + 1), failed(47, 1), failed(49, 1)]).toEqual([true, false, true, false]);
    expect(stillRepeats(weekly({ updatedAt: at(-24 * 90) }) as never, now)).toBe(true);
    expect(stillRepeats(weekly({ state: 'QUEUE', updatedAt: at(-24 * 90) }) as never, now)).toBe(true);
    expect(stillRepeats(weekly({ state: 'DRAFT' }) as never, now)).toBe(false);
  });
  it('looks every half an hour', () => {
    const { service } = setup();
    const timer = vi.spyOn(global, 'setInterval');
    service.onApplicationBootstrap();
    expect(timer).toHaveBeenCalledWith(expect.any(Function), 30 * 60_000);
    service.onModuleDestroy();
    timer.mockRestore();
  });
  it('asks about the plan now and when the last post goes out', async () => {
    const ended = (from: Date) => async (_org: string, when: Date) => {
      if (when >= from) throw new HttpException('You don’t have a plan at the moment.', 403);
    };
    for (const [from, times] of [[at(-1), 0], [at(23), 0], [at(25), 1]] as const) {
      const { service, plan, notifications } = setup();
      plan.assertActive.mockImplementation(ended(from));
      await service.sweep();
      expect(notifications.inAppNotification).toHaveBeenCalledTimes(times);
    }
    // a renewal can't be seen coming in any other billing mode
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    const { service, plan, notifications } = setup();
    plan.assertActive.mockImplementation(ended(at(23)));
    await service.sweep();
    expect(notifications.inAppNotification).toHaveBeenCalledTimes(1);
  });
  it('is off without the setting', async () => {
    vi.stubEnv('OURS_RUNNING_LOW', '');
    const { service, repository } = setup();
    const timer = vi.spyOn(global, 'setInterval');
    service.onApplicationBootstrap();
    await service.sweep();
    expect(timer).not.toHaveBeenCalled();
    expect(repository.dueSoon).not.toHaveBeenCalled();
    timer.mockRestore();
  });
});

describe('saying it once', () => {
  it('waits six days before the next, however often it looks', async () => {
    const { service, repository, notifications, mail, claims } = setup();
    const look = async (hours: number) => {
      vi.setSystemTime(at(hours));
      // the claim runs out in ten minutes: the bell is what remembers
      claims.clear();
      repository.last.mockResolvedValue({ at: at(hours + 24), channels: [channel()] });
      await service.sweep();
      return notifications.inAppNotification.mock.calls.length;
    };
    expect(await look(0)).toBe(1);
    expect(await look(1)).toBe(1);
    expect(await look(24)).toBe(1);
    expect(await look(6 * 24 - 1)).toBe(1);
    expect(await look(6 * 24 + 1)).toBe(2);
    expect(mail.sendEmailSync).toHaveBeenCalledTimes(2);
  });
  it('lets one of two containers say it, in the bell before the email', async () => {
    const { service, container, notifications, mail } = setup();
    await Promise.all([service.sweep(), container().sweep()]);
    expect(notifications.inAppNotification).toHaveBeenCalledTimes(1);
    expect(mail.sendEmailSync).toHaveBeenCalledTimes(1);
    expect(notifications.inAppNotification.mock.invocationCallOrder[0]).toBeLessThan(mail.sendEmailSync.mock.invocationCallOrder[0]);
  });
  it('looks at the bell again once it has claimed', async () => {
    const { service, repository, notifications, bell } = setup();
    // the other container finished between our look and our claim
    repository.claim.mockImplementation(async () => !!bell.push({ at: new Date(), content: `${TOLD}14/01/2027` }));
    await service.sweep();
    expect(notifications.inAppNotification).not.toHaveBeenCalled();
  });
  it.each([['refused', () => Promise.reject(new Error('down'))], ['not accepted', () => Promise.resolve(undefined)]])(
    'a failed email (%s) is not tried again, and the bell isn’t rung twice', async (_name, answer) => {
      const { service, claims, notifications, mail } = setup();
      mail.sendEmailSync.mockImplementation(answer);
      await service.sweep();
      claims.clear();
      await service.sweep();
      expect(notifications.inAppNotification).toHaveBeenCalledTimes(1);
      expect(mail.sendEmailSync).toHaveBeenCalledTimes(1);
    });
  it('sends no email the bell has no record of', async () => {
    const { service, notifications, mail } = setup();
    notifications.inAppNotification.mockRejectedValue(new Error('down'));
    await service.sweep();
    expect(mail.sendEmailSync).not.toHaveBeenCalled();
  });
  it('tells nobody while Redis is away, and carries on with the next business', async () => {
    const { service, repository, notifications } = setup();
    repository.dueSoon.mockResolvedValue([org, 'org-2']);
    repository.claim.mockRejectedValueOnce(new Error('away'));
    await service.sweep();
    expect(notifications.inAppNotification.mock.calls.map(([orgId]) => orgId)).toEqual(['org-2']);
  });
});

describe('who gets the email', () => {
  it('the owner, unless they turned Success Emails off', async () => {
    const yes = setup();
    await yes.service.sweep();
    expect(yes.mail.sendEmailSync).toHaveBeenCalledWith('owner@example.test', `${TOLD}14/01/2027`, expect.stringContaining('Add more posts'), undefined, true);
    expect(yes.repository.wantsEmail).toHaveBeenCalledWith(org, 'owner-1');
    const no = setup({ wantsEmail: false });
    await no.service.sweep();
    expect(no.notifications.inAppNotification).toHaveBeenCalledTimes(1);
    expect(no.mail.sendEmailSync).not.toHaveBeenCalled();
  });
  it('the bell still rings without an owner or an email provider', async () => {
    const { service, plans, notifications, mail } = setup();
    plans.owner.mockResolvedValue(null);
    await service.sweep();
    expect(notifications.inAppNotification).toHaveBeenCalledTimes(1);
    expect(mail.sendEmailSync).not.toHaveBeenCalled();
  });
});

describe('counting posts', () => {
  it('counts a post on three channels at once as one', () => {
    const three = ['g1', 'g2', 'g3'].map((group) => out('a', { group }));
    expect(countPosts(three)).toBe(1);
    // one of them moved to another day, or from before they were saved together
    expect(countPosts([...three, out('a', { publishDate: at(-24) })])).toBe(2);
    expect(countPosts([out(null, { group: 'g1' }), out(null, { group: 'g2' })])).toBe(2);
  });
  it('gives Plan and usage the totals, whatever the setting says', async () => {
    vi.stubEnv('OURS_RUNNING_LOW', '');
    const { service, repository } = setup({ sent: [out('a'), out('a', { integrationId: 'c2' }), out('b')] });
    repository.scheduled.mockResolvedValue([out('c'), out('c', { integrationId: 'c2' })]);
    expect(await service.soFar(org)).toEqual({ organizationId: org, sent: 2, repeats: false, channels: 2, scheduled: 1 });
  });
  it.each([
    ['one repeats: it says so', [weekly()], 2, true],
    ['one is still to go out for the first time', [weekly({ state: 'QUEUE', publishedAt: null, releaseId: null })], 2, true],
    ['one went out and has stopped: no total', [weekly({ state: 'ERROR', updatedAt: at(-24 * 9) })], 0, false],
    ['one went out and is a draft now: no total', [weekly({ state: 'DRAFT' })], 0, false],
    ['one stopped without ever going out', [weekly({ state: 'ERROR', updatedAt: at(-24 * 9), publishedAt: null, releaseId: null })], 2, false],
  ])('never leaves a repeating post out without a word: %s', async (_name, repeats, sent, said) => {
    expect(await setup({ repeats }).service.soFar(org)).toMatchObject({ sent, repeats: said });
  });
});
