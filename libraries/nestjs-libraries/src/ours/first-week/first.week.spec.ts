// OURS (2026-12-22): the guided first week: who gets it, what counts as done,
// and the rules its emails keep.
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firstWeekFrom, REMINDER_WORDING, reminderProvider, VISIT_EVERY } from './first.week.config';
import { FirstWeekEmails, reminderEmail, remindersDue, welcomeEmail } from './first.week.emails';
import { FirstWeekService, stopToken } from './first.week.service';
import { STANDARD_OFFER } from '../plans/autumn/offers';

const org = 'org-1';
const DAY = 24 * 60 * 60_000;
// 12:00 in London, two days into the trial
const now = new Date('2026-12-22T12:00:00Z');
const at = (days: number) => new Date(+now + days * DAY);

const trial = (over = {}) => ({ status: 'trialing', planStartedAt: at(-2), trialEndsAt: at(5), periodEnd: at(5), carriedTrialEndsAt: null, currency: 'gbp', ...over });
const weekRow = (over = {}) => ({
  id: 'week-1', organizationId: org, createdAt: at(-2), startedAt: null, trialEndsAt: null, channelAt: null, scheduledAt: null,
  publishedAt: null, weekAt: null, paidAt: null, leftAt: null, dismissedAt: null, welcomeSentAt: null, reminders: null,
  remindersUserId: null, remindersAt: null, remindersWording: null, remindersStoppedAt: null, remindersSent: 0,
  lastReminderAt: null, checkAt: at(0), ...over,
});
const channel = (over = {}) => ({
  id: 'c1', name: 'Towpath Cycles', customName: null, providerIdentifier: 'facebook', createdAt: at(-1),
  profile: null, disabled: false, refreshNeeded: false, inBetweenSteps: false, internalId: '1', rootInternalId: '1', ...over,
});
const post = (over = {}) => ({
  id: 'p1', state: 'QUEUE', group: 'g1', batchId: 'b1', publishDate: at(1), publishedAt: null, releaseURL: null, createdAt: at(-1),
  integration: { id: 'c1', name: 'Towpath Cycles', customName: null }, ...over,
});

const setup = ({ row = weekRow(), signedUpAt = at(-2), plan = trial(), channels = [], posts = [], together = [{ integrationId: 'c1', state: 'QUEUE', publishDate: at(1) }] }: Record<string, any> = {}) => {
  let stored = row;
  const repository = {
    find: vi.fn(async () => stored),
    signedUpAt: vi.fn().mockResolvedValue(signedUpAt),
    enrol: vi.fn(async () => (stored = weekRow())),
    plan: vi.fn().mockResolvedValue(plan),
    channels: vi.fn().mockResolvedValue(channels),
    posts: vi.fn().mockResolvedValue(posts),
    sentTogether: vi.fn().mockResolvedValue(together),
    nextPlanned: vi.fn(async (_org: string, from?: Date) => posts
      .filter((p: { state: string; publishDate: Date }) => p.state !== 'ERROR' && (!from || p.publishDate >= from))
      .map((p: { publishDate: Date }) => p.publishDate).sort((a: Date, b: Date) => +a - +b)[0] ?? null),
    update: vi.fn(async (_org: string, data: object) => void (stored = { ...stored, ...data })),
    answered: vi.fn().mockResolvedValue([]),
    answer: vi.fn(),
    stopReminders: vi.fn(),
    claimWelcome: vi.fn().mockResolvedValue(true),
    claimReminder: vi.fn().mockResolvedValue(true),
  };
  const service = new FirstWeekService(
    repository as never,
    { needsPageSelection: (c: { internalId: string }) => c.internalId.startsWith('p_') } as never,
    { getSocialIntegration: () => ({}) } as never
  );
  return { repository, service, stored: () => stored };
};

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.stubEnv('OURS_FIRST_WEEK_FROM', '2026-12-20');
  vi.stubEnv('OURS_FIRST_WEEK_WELCOME', 'true');
  vi.stubEnv('OURS_FIRST_WEEK_REMINDERS', 'ses');
  vi.stubEnv('OURS_FIRST_WEEK_QUESTIONS', 'true');
  vi.stubEnv('JWT_SECRET', 'test-only');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
  vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', 'https://app.example.test/api');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('settings', () => {
  it.each(['', '2026-13-01', '2026-02-30', '22/12/2026', 'true'])('stays off for the start day %j', (value) => {
    vi.stubEnv('OURS_FIRST_WEEK_FROM', value);
    expect(firstWeekFrom()).toBeNull();
  });
  it('needs billing through Autumn, and a provider that takes reminders', () => {
    expect(firstWeekFrom()).toEqual(new Date('2026-12-20T00:00:00Z'));
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    expect(firstWeekFrom()).toBeNull();
    vi.stubEnv('OURS_FIRST_WEEK_REMINDERS', 'nodemailer');
    expect(reminderProvider()).toBeNull();
  });
});

describe('who gets it', () => {
  it('is off for a teammate, without reading anything', async () => {
    const { service, repository } = setup();
    expect(await service.overview(org, false)).toEqual({ on: false });
    expect(repository.find).not.toHaveBeenCalled();
  });
  it.each([
    ['a workspace that did not come through the public sign-up', { row: null, signedUpAt: null }],
    ['one that signed up before the start day', { row: null, signedUpAt: at(-5) }],
    ['a free trial carried over from before', { plan: trial({ carriedTrialEndsAt: at(3) }) }],
    ['a workspace with no billing record', { plan: null }],
  ])('is off for %s', async (_name, given) => {
    expect(await setup(given).service.overview(org, true)).toEqual({ on: false });
  });
  it('enrols a new sign-up the first time its owner looks', async () => {
    const { service, repository } = setup({ row: null, plan: trial({ status: 'none', trialEndsAt: null, periodEnd: null }) });
    const overview = await service.overview(org, true);
    expect(repository.enrol).toHaveBeenCalledWith(org);
    expect(overview).toMatchObject({ on: true, active: true, steps: { trial: false, channel: false }, plan: 'none' });
  });
  it('refuses changes from a teammate and from outside the guided week', async () => {
    await expect(setup().service.dismiss(org, false, org)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(setup({ plan: null }).service.dismiss(org, true, org)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('saves nothing for a business the screen was not showing', async () => {
    const { service, repository } = setup();
    for (const change of [
      service.dismiss(org, true, 'org-2'),
      service.setReminders(org, true, 'owner-1', { on: true, organizationId: 'org-2' }),
      service.answer(org, true, { question: 'start', organizationId: 'org-2' }),
    ]) await expect(change).rejects.toBeInstanceOf(ConflictException);
    expect(repository.update).not.toHaveBeenCalled();
    expect(repository.answer).not.toHaveBeenCalled();
  });
});

describe('what counts as done', () => {
  const steps = async (given: object) => {
    const overview = await setup(given).service.overview(org, true);
    return overview.on && overview.steps;
  };
  it('a channel counts once its Page is chosen', async () => {
    for (const over of [{ inBetweenSteps: true }, { internalId: 'p_1' }]) {
      const { service } = setup({ channels: [channel(over)] });
      expect(await service.overview(org, true)).toMatchObject({ steps: { channel: false }, channels: [{ state: 'unfinished' }] });
    }
    expect(await steps({ channels: [channel()] })).toMatchObject({ trial: true, channel: true, post: false });
  });
  it('a post counts when it is scheduled, and again when it is out', async () => {
    expect(await steps({ channels: [channel()], posts: [post()] })).toMatchObject({ post: true, published: false });
    const { service } = setup({ posts: [post({ state: 'PUBLISHED', publishedAt: at(-1), releaseURL: 'https://example.test/1' })] });
    expect(await service.overview(org, true)).toMatchObject({
      steps: { published: true }, post: { state: 'published', url: 'https://example.test/1', channel: 'Towpath Cycles' },
    });
  });
  it('never passes on a post address that is not https', async () => {
    const { service } = setup({ posts: [post({ state: 'PUBLISHED', releaseURL: 'javascript:alert(1)' })] });
    expect(await service.overview(org, true)).toMatchObject({ post: { url: null } });
  });
  it('a full week is posts on three different London days, without failed ones', async () => {
    const days = (dates: string[], state = 'QUEUE') => dates.map((date) => post({ state, publishDate: new Date(date) }));
    // the first two are the same day in London
    const two = days(['2027-07-01T08:00:00Z', '2027-07-01T22:30:00Z', '2027-07-01T23:30:00Z']);
    expect(await steps({ posts: two })).toMatchObject({ week: false });
    expect(await steps({ posts: [...two, ...days(['2027-07-05T08:00:00Z'], 'ERROR')] })).toMatchObject({ week: false });
    expect(await steps({ posts: [...two, ...days(['2027-07-05T08:00:00Z'])] })).toMatchObject({ week: true });
  });
  it('stays done after a post is deleted or a channel is taken away', async () => {
    const done = weekRow({ startedAt: at(-2), trialEndsAt: at(12), channelAt: at(-1), scheduledAt: at(-1), publishedAt: at(-1) });
    expect(await steps({ row: done })).toMatchObject({ channel: true, post: true, published: true });
  });
  // OURS (2026-12-25)
  it('takes the start from the plan, also for a trial that began when it was 14 days', async () => {
    const started = async (over: object) => {
      const { service, repository } = setup({ plan: trial(over) });
      await service.overview(org, true);
      return repository.update.mock.calls[0][1];
    };
    expect(await started({ trialEndsAt: at(12), periodEnd: at(12) })).toMatchObject({ startedAt: at(-2), trialEndsAt: at(12) });
    expect(await started({ planStartedAt: null })).toMatchObject({ startedAt: at(-2) });
  });
  it('saves each milestone once', async () => {
    const { service, repository } = setup({ channels: [channel()], posts: [post()] });
    await service.overview(org, true);
    expect(repository.update).toHaveBeenCalledTimes(1);
    expect(repository.update.mock.calls[0][1]).toEqual({
      startedAt: at(-2), trialEndsAt: at(5), channelAt: at(-1), scheduledAt: at(-1),
      // the trial has just started: the sweep looks now, for a prompt welcome
      checkAt: now,
    });
    await service.overview(org, true);
    expect(repository.update).toHaveBeenCalledTimes(1);
  });
  it('shows a post that failed, until another one is waiting', async () => {
    const failed = post({ state: 'ERROR' });
    expect(await setup({ posts: [failed] }).service.overview(org, true)).toMatchObject({ post: { state: 'failed' } });
    expect(await setup({ posts: [failed, post()] }).service.overview(org, true)).toMatchObject({ post: { state: 'waiting' } });
  });
  it('knows a cancelled trial from one that is over', async () => {
    expect(await setup({ plan: trial({ status: 'canceling' }) }).service.overview(org, true)).toMatchObject({ steps: { trial: true }, plan: 'on' });
    expect(await setup({ plan: trial({ status: 'canceling', periodEnd: at(-1) }) }).service.overview(org, true)).toMatchObject({ steps: { trial: false }, plan: 'over' });
  });
  it('says when the last payment was declined', async () => {
    expect(await setup({ plan: trial({ status: 'past_due', trialEndsAt: at(-1) }) }).service.overview(org, true))
      .toMatchObject({ steps: { trial: false }, plan: 'unpaid' });
  });
  it('counts someone as paying two days after the trial, or at once without one', async () => {
    const paidAt = async (plan: object, row = {}) => {
      const { service, stored } = setup({ plan: trial({ status: 'active', ...plan }), row: weekRow({ startedAt: at(-16), ...row }) });
      await service.overview(org, true);
      return stored().paidAt;
    };
    expect(await paidAt({ trialEndsAt: at(-1) })).toBeNull();
    expect(await paidAt({ trialEndsAt: at(-2) })).toEqual(now);
    expect(await paidAt({ trialEndsAt: null }, { trialEndsAt: at(-1) })).toBeNull();
    expect(await paidAt({ trialEndsAt: null })).toEqual(now);
  });
  it('names every channel a post was written for, and only the ones in trouble', async () => {
    const instagram = { id: 'c2', providerIdentifier: 'instagram' };
    const shown = async (channels: object[], [first, second] = ['QUEUE', 'QUEUE']) => {
      const together = [
        { integrationId: 'c1', state: first, publishDate: at(1) }, { integrationId: 'c2', state: second, publishDate: at(2) },
        { integrationId: 'gone', state: first, publishDate: at(1) },
      ];
      const given = setup({ channels, posts: [post({ state: first })], together });
      const overview = await given.service.overview(org, true);
      expect(given.repository.sentTogether).toHaveBeenCalledWith(org, expect.objectContaining({ batchId: 'b1' }));
      return overview.on && overview.post;
    };
    // the Page and its Instagram share the business's name
    const both = 'Towpath Cycles (Facebook) and Towpath Cycles (Instagram)';
    expect(await shown([channel(), channel(instagram)])).toMatchObject({ channel: both, channelReady: true });
    expect(await shown([channel(), channel({ ...instagram, customName: 'Our Instagram' })]))
      .toMatchObject({ channel: 'Towpath Cycles and Our Instagram' });
    const lapsed = [channel(), channel({ ...instagram, refreshNeeded: true })];
    expect(await shown(lapsed)).toMatchObject({ channel: 'Towpath Cycles (Instagram)', channelReady: false });
    expect(await shown(lapsed, ['PUBLISHED', 'PUBLISHED'])).toMatchObject({ channel: both, refused: null });
    // out on one, refused by the other: both are said
    expect(await shown(lapsed, ['PUBLISHED', 'ERROR']))
      .toMatchObject({ state: 'published', channel: 'Towpath Cycles (Facebook)', refused: { channel: 'Towpath Cycles (Instagram)', at: at(2).toISOString() } });
    // two on one platform are told apart as the calendar does, by their handles
    const pages = [channel({ profile: 'ely' }), channel({ id: 'c2', profile: 'soham' })];
    expect(await shown(pages)).toMatchObject({ channel: 'Towpath Cycles (ely) and Towpath Cycles (soham)' });
  });
  it('warns about a waiting post whose channel can’t take it', async () => {
    const waiting = async (channels: object[]) => {
      const overview = await setup({ channels, posts: [post()] }).service.overview(org, true);
      return overview.on && overview.post?.channelReady;
    };
    expect(await waiting([channel()])).toBe(true);
    expect(await waiting([channel({ refreshNeeded: true }), channel({ id: 'c2' })])).toBe(false);
    expect(await waiting([channel({ disabled: true })])).toBe(false);
  });
  it('putting the guide away also stops its reminders', async () => {
    const asked = setup({ row: weekRow({ reminders: true, remindersAt: at(-1), remindersUserId: 'owner-1' }) });
    await asked.service.dismiss(org, true, org);
    expect(asked.repository.update).toHaveBeenLastCalledWith(org, { dismissedAt: now, remindersStoppedAt: now });
    expect(await asked.service.overview(org, true)).toMatchObject({ on: true, active: false, dismissed: true, reminders: { on: false, ask: false } });
    const never = setup();
    await never.service.dismiss(org, true, org);
    expect(never.repository.update).toHaveBeenLastCalledWith(org, { dismissedAt: now });
    expect(await never.service.overview(org, true)).toMatchObject({ reminders: { on: false, ask: false } });
  });
});

describe('the short questions', () => {
  const question = async (given: object) => {
    const overview = await setup(given).service.overview(org, true);
    return overview.on && overview.question?.title;
  };
  const started = (days: number, over = {}) => ({
    row: weekRow({ startedAt: at(-days), trialEndsAt: at(14 - days), ...over }), plan: trial({ trialEndsAt: at(14 - days), periodEnd: at(14 - days) }),
  });
  it('asks the first on day three', async () => {
    expect(await question(started(2))).toBeUndefined();
    expect(await question(started(3))).toBe('What’s making it hard to get started?');
    expect(await question(started(3, { publishedAt: at(-1) }))).toBe('What nearly stopped you?');
  });
  it('asks why they stayed or why they left, for 30 days', async () => {
    expect(await question({ ...started(15, { paidAt: at(-1) }), plan: trial({ status: 'active' }) })).toBe('Why did you stay?');
    expect(await question({ ...started(5), plan: trial({ status: 'canceling' }) })).toBe('Why did you decide not to stay?');
    expect(await question({ ...started(50, { paidAt: at(-31) }), plan: trial({ status: 'active' }) })).toBeUndefined();
    // nothing to stay after when there was no trial
    expect(await question({ row: weekRow({ startedAt: at(-1), paidAt: at(-1) }), plan: trial({ status: 'active', trialEndsAt: null }) })).toBeUndefined();
    // but leaving still says something
    expect(await question({ row: weekRow({ startedAt: at(-1), paidAt: at(-1) }), plan: trial({ status: 'canceling', trialEndsAt: null }) }))
      .toBe('Why did you decide not to stay?');
  });
  it('is quiet when switched off, and takes only its own answers', async () => {
    const { service, repository } = setup(started(4));
    await expect(service.answer(org, true, { question: 'start', choice: 'time', organizationId: org })).rejects.toBeInstanceOf(BadRequestException);
    await service.answer(org, true, { question: 'start', choice: 'ideas', note: '  more ideas  ', organizationId: org });
    expect(repository.answer).toHaveBeenCalledWith(org, { question: 'start', choice: 'ideas', note: 'more ideas' });
    vi.stubEnv('OURS_FIRST_WEEK_QUESTIONS', '');
    expect(await question(started(4))).toBeUndefined();
    await expect(service.answer(org, true, { question: 'start', organizationId: org })).rejects.toBeInstanceOf(NotFoundException);
  });
  it('asks how they heard of us once they are set up, or the next day, until day three', async () => {
    const heard = 'How did you hear about us?';
    expect(await question(started(1))).toBeUndefined();
    vi.stubEnv('OURS_FIRST_WEEK_HEARD', 'true');
    // still setting up
    expect(await question(started(0.5))).toBeUndefined();
    expect(await question(started(0.5, { scheduledAt: at(-0.1) }))).toBe(heard);
    expect(await question(started(1))).toBe(heard);
    expect(await question(started(3))).toBe('What’s making it hard to get started?');
    expect(await question({ ...started(1), plan: trial({ status: 'canceling' }) })).toBe('Why did you decide not to stay?');
    const { service, repository } = setup(started(1));
    await service.answer(org, true, { question: 'heard', choice: 'friend', note: ' A made-up café ', organizationId: org });
    expect(repository.answer).toHaveBeenCalledWith(org, { question: 'heard', choice: 'friend', note: 'A made-up café' });
    repository.answered.mockResolvedValue(['heard']);
    expect(await service.overview(org, true)).toMatchObject({ question: null });
    // and its answer doesn't stop the last question
    const later = setup({ ...started(16, { paidAt: at(-1) }), plan: trial({ status: 'active' }) });
    later.repository.answered.mockResolvedValue(['heard']);
    expect(await later.service.overview(org, true)).toMatchObject({ question: { key: 'stay' } });
    vi.stubEnv('OURS_FIRST_WEEK_HEARD', '');
    await expect(service.answer(org, true, { question: 'heard', organizationId: org })).rejects.toBeInstanceOf(NotFoundException);
  });
  it('asks only one of the two at the end', async () => {
    const { service, repository } = setup({ ...started(16, { paidAt: at(-1) }), plan: trial({ status: 'canceling', trialEndsAt: at(-2) }) });
    repository.answered.mockResolvedValue(['start']);
    expect(await service.overview(org, true)).toMatchObject({ question: { key: 'leave' } });
    repository.answered.mockResolvedValue(['start', 'stay']);
    expect(await service.overview(org, true)).toMatchObject({ question: null });
  });
});

describe('asking for reminders', () => {
  it('keeps who said yes, when, and the words they saw', async () => {
    const { service, repository } = setup();
    expect(await service.overview(org, true)).toMatchObject({ reminders: { on: false, ask: true, wording: REMINDER_WORDING } });
    const overview = await service.setReminders(org, true, 'owner-1', { on: true, organizationId: org });
    expect(repository.update).toHaveBeenLastCalledWith(org, {
      reminders: true, remindersUserId: 'owner-1', remindersAt: now, remindersWording: REMINDER_WORDING, remindersStoppedAt: null,
    });
    expect(overview).toMatchObject({ reminders: { on: true, ask: false } });
    // taking it back keeps the record
    await service.setReminders(org, true, 'owner-1', { on: false, organizationId: org });
    expect(repository.update).toHaveBeenLastCalledWith(org, { remindersStoppedAt: now });
  });
  it('is not offered without a provider that takes reminders', async () => {
    vi.stubEnv('OURS_FIRST_WEEK_REMINDERS', '');
    const { service } = setup();
    expect(await service.overview(org, true)).toMatchObject({ reminders: { on: false, ask: false } });
    await expect(service.setReminders(org, true, 'owner-1', { on: true, organizationId: org })).rejects.toBeInstanceOf(NotFoundException);
  });
  // OURS (2026-12-25): on a 7-day trial the last one goes on day 3
  it('is not offered once there is no time left for one', async () => {
    const asks = async (days: number, length: number) => {
      const { service } = setup({ plan: trial({ planStartedAt: at(-days), trialEndsAt: at(length - days), periodEnd: at(length - days) }) });
      return service.overview(org, true);
    };
    for (const [days, length, ask] of [[2.9, 7, true], [3, 7, false], [3.9, 14, true], [4, 14, false]] as const) {
      expect(await asks(days, length)).toMatchObject({ reminders: { ask } });
    }
  });
  // OURS (2026-12-26): what is offered is sent, whatever time they answer and
  // wherever in the half hour the visits fall
  it('is offered only while a reminder will still go out in the hours they are sent', async () => {
    for (const [start, asked, ask] of [
      ['2026-12-22T08:00:00Z', '2026-12-24T06:30:00Z', true], ['2026-12-22T08:00:00Z', '2026-12-24T16:59:00Z', true],
      ['2026-12-22T08:00:00Z', '2026-12-24T17:45:00Z', false], ['2026-12-22T08:00:00Z', '2026-12-24T23:30:00Z', false],
      ['2026-12-22T17:55:00Z', '2026-12-24T23:30:00Z', true], ['2026-12-22T17:55:00Z', '2026-12-25T17:50:00Z', false],
      // the quiet days begin a quarter of an hour after the first sending time
      ['2026-12-22T09:15:00Z', '2026-12-24T23:30:00Z', false],
      // the clocks go forward on 28/03/2027
      ['2027-03-25T08:00:00Z', '2027-03-27T08:10:00Z', true], ['2027-03-25T08:00:00Z', '2027-03-27T16:30:00Z', false],
    ] as const) {
      const started = new Date(start), ends = new Date(+started + 7 * DAY), yes = new Date(asked);
      vi.setSystemTime(yes);
      const { service } = setup({ plan: trial({ planStartedAt: started, trialEndsAt: ends, periodEnd: ends }) });
      expect(await service.overview(org, true), asked).toMatchObject({ reminders: { ask } });
      const row = weekRow({ startedAt: started, trialEndsAt: ends, remindersAt: yes });
      // the sweep runs each minute, so a visit can be a minute late
      const sent = Array.from({ length: 31 }, (_, first) => Array.from({ length: 5 * 48 }, (_, n) => n)
        .some((n) => remindersDue(row, new Date(+yes + first * 60_000 + n * (VISIT_EVERY + 60_000))) !== null));
      expect(sent.every(Boolean), asked).toBe(ask);
    }
  });
  it('stops from the signed link only', async () => {
    const { service, repository } = setup();
    for (const token of [undefined, '', 'week-1', 'week-1.', 'week-1.' + 'a'.repeat(64), stopToken('week-1') + '.x', ['week-1']]) {
      await expect(service.stopReminders(token)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(repository.stopReminders).not.toHaveBeenCalled();
    vi.stubEnv('OURS_FIRST_WEEK_FROM', '');
    expect(await service.stopReminders(stopToken('week-1'))).toEqual({ stopped: true });
    expect(repository.stopReminders).toHaveBeenCalledWith('week-1');
  });
});

describe('when a reminder is due', () => {
  const row = (over = {}) => weekRow({ startedAt: at(-1), trialEndsAt: at(13), remindersAt: at(-1), ...over });
  it('goes on days one, three and five, one at a time', () => {
    expect(remindersDue(row(), now)).toBe(1);
    expect(remindersDue(row({ remindersSent: 1, lastReminderAt: at(-1) }), now)).toBeNull();
    expect(remindersDue(row({ startedAt: at(-3), trialEndsAt: at(11), remindersSent: 1, lastReminderAt: at(-2) }), now)).toBe(2);
    // two days missed: one reminder, not two
    expect(remindersDue(row({ startedAt: at(-3), trialEndsAt: at(11) }), now)).toBe(2);
  });
  it('waits a day after the yes and after the last one', () => {
    expect(remindersDue(row({ remindersAt: at(-0.9) }), now)).toBeNull();
    expect(remindersDue(row({ startedAt: at(-3), trialEndsAt: at(11), remindersSent: 1, lastReminderAt: at(-0.5) }), now)).toBeNull();
  });
  it('keeps to the working day in London, and clear of the end of the trial', () => {
    expect(remindersDue(row(), new Date('2026-12-22T19:00:00Z'))).toBeNull();
    expect(remindersDue(row(), new Date('2026-12-23T08:59:00Z'))).toBeNull();
    expect(remindersDue(row({ startedAt: at(-7), trialEndsAt: at(7) }), now)).toBeNull();
  });
  // OURS (2026-12-25)
  it('sends the first two on a 7-day trial, and none once the email about the payment is due', () => {
    const sent = (days: number, over = {}) => remindersDue(row({ startedAt: at(-days), trialEndsAt: at(7 - days), remindersAt: at(-days), ...over }), now);
    expect(sent(1)).toBe(1);
    expect(sent(3, { remindersSent: 1, lastReminderAt: at(-2) })).toBe(2);
    expect(sent(4)).toBe(2);
    expect(sent(4.1)).toBeNull();
    expect(sent(5, { remindersSent: 2, lastReminderAt: at(-2) })).toBeNull();
  });
  it('is finished after the first week, as promised, however long the trial', () => {
    const late = { remindersAt: at(-2), remindersSent: 0, trialEndsAt: at(30) };
    expect(remindersDue(row({ ...late, startedAt: at(-6.9) }), now)).toBe(3);
    expect(remindersDue(row({ ...late, startedAt: at(-7) }), now)).toBeNull();
  });
});

describe('the emails', () => {
  const send = (given: object, closure: unknown = null) => {
    const { service, repository, stored } = setup(given);
    const live = { sendEmail: vi.fn().mockResolvedValue({}) };
    const ses = { sendEmail: vi.fn().mockResolvedValue({}) };
    const mail = { hasProvider: () => true, emailService: live, selectProvider: vi.fn(() => ses) };
    const plans = {
      closure: vi.fn().mockResolvedValue(closure),
      owner: vi.fn().mockResolvedValue({ id: 'owner-1', email: 'owner@example.test' }),
    };
    const emails = new FirstWeekEmails(repository as never, service, plans as never, mail as never);
    return { emails, live, ses, repository, stored };
  };
  const asked = { reminders: true, remindersUserId: 'owner-1', remindersAt: at(-1.5), welcomeSentAt: at(-2) };

  it('welcomes a new trial once, over the app’s own sender', async () => {
    const { emails, live, ses, repository } = send({});
    await emails.visit(org);
    expect(live.sendEmail).toHaveBeenCalledTimes(1);
    const [to, subject, html] = live.sendEmail.mock.calls[0] as string[];
    expect(to).toBe('owner@example.test');
    expect(subject).toMatch(/free trial has started$/);
    expect(html).toContain('It ends on 27/12/2026. We’ll then charge your card £29 a month, unless you cancel first on');
    expect(ses.sendEmail).not.toHaveBeenCalled();
    repository.claimWelcome.mockResolvedValue(false);
    await emails.visit(org);
    expect(live.sendEmail).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['before the trial', { plan: trial({ status: 'none', trialEndsAt: null, periodEnd: null }) }, null],
    ['long after it started', { plan: trial({ planStartedAt: at(-5), trialEndsAt: at(2), periodEnd: at(2) }) }, null],
    ['once it is cancelled', { plan: trial({ status: 'canceling' }) }, null],
    ['for a trial from before the move, which never charges', { plan: trial({ carriedTrialEndsAt: at(12) }) }, null],
    ['once the plan is past its trial', { plan: trial({ status: 'active' }) }, null],
    ['while the account is closing', {}, { id: 'closing' }],
  ])('sends no welcome %s', async (_name, given, closure) => {
    const { emails, live } = send(given, closure);
    await emails.visit(org);
    expect(live.sendEmail).not.toHaveBeenCalled();
  });
  it('states the charge the way the plan screen does, and sells nothing', () => {
    const { subject, html } = welcomeEmail(at(12), 'gbp');
    expect(subject + html).not.toMatch(/offer|discount|upgrade|Postiz/i);
    expect(html).toContain(`£${STANDARD_OFFER.minor / 100} a month`);
    // before Autumn has said which currency, and in another one
    expect(welcomeEmail(at(12), null).html).toContain('£29 a month');
    expect(welcomeEmail(at(12), 'eur').html).toContain('€29 a month');
    vi.stubEnv('OURS_VAT_REGISTERED', 'true');
    expect(welcomeEmail(at(12), 'gbp').html).toContain('£29 + VAT a month');
  });
  it('reminds over the chosen provider, about the step that is next', async () => {
    for (const [given, words] of [
      [{}, 'The next step is connecting a channel'],
      [{ channels: [channel({ refreshNeeded: true })], channelAt: at(-1) }, 'Usually signing in to it again puts that right'],
      [{ channels: [channel({ refreshNeeded: true })], posts: [post()], channelAt: at(-1) }, 'Usually signing in to it again puts that right'],
      [{ channels: [channel()] }, 'the next step is writing it'],
      [{ channels: [channel({ refreshNeeded: true })], posts: [post({ state: 'ERROR' })], channelAt: at(-1) }, 'didn’t go out'],
    ] as [{ channelAt?: Date }, string][]) {
      const { emails, live, ses, repository } = send({ ...given, row: weekRow({ ...asked, channelAt: given.channelAt ?? null }) });
      await emails.visit(org);
      expect(live.sendEmail).not.toHaveBeenCalled();
      expect(repository.claimReminder).toHaveBeenCalledWith(org, 'owner-1', asked.remindersAt, 0, 1, now);
      expect(ses.sendEmail).toHaveBeenCalledTimes(1);
      const call = ses.sendEmail.mock.calls[0] as any[];
      expect(call[2]).toContain(words);
      expect(call[2]).toContain('/stop-reminders.html?t=' + stopToken('week-1'));
      expect(call[6]).toMatchObject({ 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
    }
  });
  it.each([
    ['nobody said yes', {}, {}],
    ['they said no', { reminders: false }, {}],
    ['they stopped them', { ...asked, remindersStoppedAt: at(-0.1) }, {}],
    ['they put the guide away', { ...asked, dismissedAt: at(-0.1) }, {}],
    ['someone else said yes', { ...asked, remindersUserId: 'former-owner' }, {}],
    ['a post is waiting to go out', asked, { posts: [post()], channels: [channel()] }],
    ['the first post is out', asked, { posts: [post({ state: 'PUBLISHED', publishedAt: at(-0.5) })] }],
    ['the trial is cancelled', asked, { plan: trial({ status: 'canceling' }) }],
  ])('sends no reminder when %s', async (_name, row, given) => {
    const { emails, ses } = send({ ...given, row: weekRow({ welcomeSentAt: at(-2), ...row }) });
    await emails.visit(org);
    expect(ses.sendEmail).not.toHaveBeenCalled();
  });
  it('does not try a failed send again, and never throws', async () => {
    const { emails, live, stored } = send({});
    live.sendEmail.mockRejectedValue(new Error('down'));
    await emails.visit(org);
    expect(live.sendEmail).toHaveBeenCalledTimes(1);
    expect(+stored().checkAt).toBe(+now + 30 * 60_000);
  });
  it('looks once a day for a while after they pay, to see who leaves', async () => {
    const paid = (days: number) => send({ row: weekRow({ startedAt: at(-90), trialEndsAt: at(-76), paidAt: at(-days) }), plan: trial({ status: 'active', trialEndsAt: at(-76) }) });
    const soon = paid(10);
    await soon.emails.visit(org);
    expect(soon.stored().checkAt).toEqual(at(1));
    const long = paid(60);
    await long.emails.visit(org);
    expect(long.stored().checkAt).toBeNull();
  });
  it('says when they asked and links to the page', () => {
    const { footer, html } = reminderEmail('channel', weekRow(asked) as never);
    expect(footer).toContain('you asked for reminders on 21/12/2026');
    expect(html).toContain('href="https://app.example.test/first-week"');
  });
});
