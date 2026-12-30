import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import sharp from 'sharp';

// Upstream modules open database and Temporal connections when loaded.
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/profile/business.profile.service', () => ({ BusinessProfileService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/graphics/graphic.service', () => ({ GraphicService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/plan.service', () => ({ PlanService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/captions/caption.service', async (importOriginal) => {
  const { captionVersion, captionWriterName, MIN_LEAD_MS, storedFact } = await importOriginal<typeof import('../captions/caption.service')>();
  return { CaptionService: class {}, captionVersion, captionWriterName, MIN_LEAD_MS, storedFact };
});
const redis = vi.hoisted(() => ({ status: 'ready', set: vi.fn(async (..._: any[]): Promise<string | null> => 'OK') }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));
// a finished video takes ffmpeg and half a minute; month.video.spec makes one
const makeVideo = vi.hoisted(() => vi.fn(async (_: unknown): Promise<Buffer | null> => Buffer.from('mp4')));
vi.mock('./month.video', () => ({ ideaVideo: makeVideo }));

import { AiUsageService } from '../ai/ai.usage.service';
import { factsFromProfile } from '../captions/caption.plan';
import { captionVersion } from '../captions/caption.service';
import { ApproveCaptionDto } from '../captions/dtos/caption.dto';
import { BusinessFactService } from '../learning/business.fact.service';
import { DemoMonthMaker } from './makers/demo.month.maker';
import { MonthMakerError, MonthMakerInput } from './makers/month.maker';
import { MonthMediaService, VideoNotReady } from './month.media.service';
import { Month, MonthClash, MonthIdea, timesFor } from './month.plan';
import { MonthRepository } from './month.repository';
import { earliestSlot, MONTH_ATTEMPTS, MonthService, nextMonthStart } from './month.service';

dayjs.extend(utc);

const claims = (...values: string[]) => ({ claims: values.map((value) => ({ value })) });
const FIELDS = {
  businessName: claims('Harbour Lane Bakery'),
  whatTheyDo: claims('A family bakery in Exampletown'),
  services: claims('Sourdough loaves', 'Celebration cakes to order'),
  location: claims('Exampletown'),
};
const NOW = new Date('2027-01-06T10:00:00Z');
const usage = { provider: 'anthropic', model: 'claude-opus-5-6', inputTokens: 10, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 };

const idea = (over: Partial<MonthIdea> = {}): MonthIdea =>
  ({
    id: 'i01', day: 1, time: 'midday', kind: 'useful', shape: 'tip', like: 0, title: 'Keep a loaf', format: 'picture', platforms: ['facebook'],
    factIds: ['services.0'], angle: '', gives: '', advice: '', photoWish: '',
    picture: { words: 'Keep a loaf', points: [], ordered: false, art: '', photoId: '' }, scenes: [],
    posts: [{ platform: 'facebook', text: 'Cut side down on the board.', factIds: ['services.0'] }],
    ...over,
  }) as MonthIdea;
const month = (over: Partial<Month> = {}): Month => ({ followedFor: 'help', voice: [], ideas: [idea()], drawings: [], held: [], questions: [], ...over });
const made = (over: Partial<Month> = {}, doubts: { key: string; problem: string }[] = []) => ({
  month: month(over), dropped: [], doubts: doubts.map((d) => ({ ...d, hard: false })), usages: [usage], checkUsages: [usage], steps: [],
});
const row = (over: Record<string, unknown> = {}) => ({
  id: 'm1', monthStart: '2027-01-11', timezone: 'Europe/London', status: 'READY', errorMessage: null, writer: 'anthropic', attempts: 1,
  plan: month(), doubts: [], droppedCount: 0, news: [], newsStartedAt: null, startedAt: NOW, ...over,
});

const news = (over: Record<string, unknown> = {}) => ({ id: 'n01', text: 'We’re closed on Thursday', at: NOW.toISOString(), status: 'READY', errorMessage: null, needs: '', clashes: [], ...over });

const makeService = (months: Record<string, unknown>[] = [], profile: unknown = { status: 'READY', fields: FIELDS, updatedAt: NOW }) => {
  const repo = {
    getMonths: vi.fn(async () => months),
    rejectedPosts: vi.fn(async (): Promise<any[]> => []),
    claimMonth: vi.fn(async (_org: string, monthStart: string, timezone: string): Promise<any> => ({ ...row({ monthStart, timezone, status: 'WRITING' }) })),
    finishMonth: vi.fn(async (..._: any[]) => true),
    failMonth: vi.fn(async (..._: any[]) => ({ count: 1 })),
    waitingForPlan: vi.fn(async (..._: any[]): Promise<{ id: string; organizationId: string; monthStart?: string; planOverSince?: Date | null }[]> => []),
    setPlanOver: vi.fn(async (..._: any[]) => ({ count: 1 })),
    setWaitsForPlan: vi.fn(async (..._: any[]) => true),
    waitingPosts: vi.fn(async (..._: any[]) => 9),
    approvedAhead: vi.fn(async (..._: any[]): Promise<{ id: string; status?: string }[]> => []),
    scheduledAhead: vi.fn(async (..._: any[]) => 0),
    forgetAhead: vi.fn(async (..._: any[]) => ({ count: 0 })),
    notOnCalendar: vi.fn(async (..._: any[]): Promise<any[]> => []),
    startedBetween: vi.fn(async (..._: any[]): Promise<{ id: string; organizationId: string; monthStart: string }[]> => []),
    waitingSoon: vi.fn(async (..._: any[]): Promise<{ weekId: string; organizationId: string }[]> => []),
    forReminder: vi.fn(async (..._: any[]): Promise<any> => null),
    told: vi.fn(async (..._: any[]) => false),
    claimReminder: vi.fn(async (..._: any[]) => true),
    wantsEmail: vi.fn(async (..._: any[]) => true),
    cutOff: vi.fn(async (..._: any[]): Promise<{ organizationId: string }[]> => []),
    getMonth: vi.fn(async (..._: any[]): Promise<any> => months[0] || null),
    startNews: vi.fn(async (_org: string, _id: string, startedAt: Date, text: string): Promise<any> => ({
      ...months[0], newsStartedAt: startedAt, news: [...((months[0]?.news as any[]) || []), news({ text, at: startedAt.toISOString(), status: 'WRITING' })],
    })),
    saveNews: vi.fn(async (..._: any[]) => true),
    finishNews: vi.fn(async (..._: any[]) => true),
  };
  const captions = {
    show: vi.fn(async (_org: string, week: any): Promise<any> => ({ captions: [], status: week.status, errorMessage: week.errorMessage, demo: false, minLeadMs: 1 })),
    getChannels: vi.fn(async (..._: any[]): Promise<any> => ({ channels: [{ platform: 'facebook' }] })),
    takeOffCalendar: vi.fn(async (..._: any[]) => true),
    scheduleAhead: vi.fn(async (..._: any[]) => true),
    finishCutOff: vi.fn(async () => undefined),
    getGraphic: vi.fn(async (_org: string, _id: string, _still: boolean) => ({ image: Buffer.from('mp4'), mime: 'video/mp4' })),
  };
  const usages = { logCall: vi.fn(async (..._: any[]) => null), logDataCall: vi.fn(async () => null), spentUsd: vi.fn(async (..._: any[]) => 0) };
  const channels = { getIntegrationsList: vi.fn(async (): Promise<any[]> => []) };
  const seasonal = { factsForMonth: vi.fn(async (..._: any[]): Promise<any[]> => []) };
  const plans = { assertCanWriteMonth: vi.fn(async () => undefined), current: vi.fn(async (): Promise<any> => ({ status: 'active' })) };
  const memory = { learn: vi.fn(async () => null), brief: vi.fn(async () => ''), recentEdits: vi.fn(async (): Promise<{ before: string; after: string }[]> => []) };
  const photos = {
    forMonth: vi.fn(async (..._: any[]): Promise<any[]> => []),
    among: vi.fn(async (_org: string, images: unknown[]) => images.map((): string[] => [])),
  };
  const photoPosts = { photosInCalendar: vi.fn(async (..._: any[]): Promise<{ path: string; sum?: string }[]> => []) };
  // Business learning: only the profile's facts unless a test adds some
  const learned = { forPosts: vi.fn(async (_org: string, facts: any[], _goodUntil?: string | null): Promise<any[]> => facts), closuresSince: vi.fn(async (..._: any[]): Promise<{ key: string; text: string; saidAt: Date }[]> => []), withClosures: vi.fn(async (): Promise<{ organizationId: string }[]> => []), overview: vi.fn(async (_org: string): Promise<{ confirmed: any[] }> => ({ confirmed: [] })) };
  const bell = { inAppNotification: vi.fn(async (..._: any[]) => undefined) };
  const autumn = { closure: vi.fn(async (..._: any[]): Promise<string | null> => null), owner: vi.fn(async (..._: any[]): Promise<any> => ({ id: 'u1', name: 'Harbour Lane Bakery', email: 'owner@example.test' })), find: vi.fn(async (..._: any[]): Promise<any> => null) };
  const billing = { sync: vi.fn(async (..._: any[]): Promise<any> => undefined) };
  const mail = { hasProvider: () => true, sendEmailSync: vi.fn(async (..._: any[]): Promise<true | undefined> => true) };
  const service = new MonthService(
    repo as never, captions as never, { getProfile: async () => ({ profile }) } as never, usages as never, channels as never,
    { getBrandKit: async () => ({ colour: '#8F3B2E' }) } as never, seasonal as never, plans as never, memory as never, photos as never, learned as never, bell as never, autumn as never, mail as never, billing as never, photoPosts as never
  );
  return { service, photoPosts, bell, autumn, billing, mail, repo, captions, usages, channels, seasonal, plans, memory, photos, learned };
};
// posts approved in a trial, each until it is scheduled or its yes is let go of
const keepsYes = ({ repo, captions }: Pick<ReturnType<typeof makeService>, 'repo' | 'captions'>, ...ids: string[]) => {
  const kept = new Set(ids);
  repo.approvedAhead.mockImplementation(async () => [...kept].map((id) => ({ id, status: 'PENDING_APPROVAL' })));
  captions.scheduleAhead.mockImplementation(async (_org, id) => kept.delete(id));
  return kept;
};
const claimed = { id: 'm1', monthStart: '2027-01-11', timezone: 'Europe/London', startedAt: NOW };
const FACTS = [{ id: 'services.0', field: 'services' as const, label: 'Services', value: 'Sourdough loaves' }];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubEnv('OURS_MONTH', 'true');
  vi.stubEnv('ANTHROPIC_API_KEY', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  makeVideo.mockClear();
});

describe('starting a month', () => {
  it('says it is off, and starts nothing, until it is switched on', async () => {
    vi.stubEnv('OURS_MONTH', undefined);
    const { service, repo } = makeService();
    expect(await service.getMonth('org-1')).toEqual({ enabled: false, organizationId: 'org-1', month: null, others: [], next: null, usesTemplates: false, afterTrial: false });
    await expect(service.startWriting('org-1', 'org-1')).rejects.toMatchObject({ status: 404 });
    expect(repo.getMonths).not.toHaveBeenCalled();
  });

  it('starts nothing for another business, an unfinished profile or an ended plan', async () => {
    const { service, repo, plans } = makeService();
    await expect(service.startWriting('org-1', 'org-2')).rejects.toMatchObject({ status: 409 });
    await expect(makeService([], null).service.startWriting('org-1', 'org-1')).rejects.toThrow('Set up your business profile');
    await expect(makeService([], { status: 'READY', fields: { location: claims('Exampletown') } }).service.startWriting('org-1', 'org-1')).rejects.toThrow('Add your business name');
    plans.assertCanWriteMonth.mockRejectedValueOnce(new Error('Your plan has ended'));
    await expect(service.startWriting('org-1', 'org-1')).rejects.toThrow('Your plan has ended');
    expect(repo.claimMonth).not.toHaveBeenCalled();
  });

  it('writes from the coming Monday, or after the month already written', async () => {
    expect(nextMonthStart('Europe/London', undefined, NOW)).toBe('2027-01-11');
    expect(nextMonthStart('Europe/London', { monthStart: '2027-01-04' }, NOW)).toBe('2027-02-01');
    // a month long gone doesn't hold the next one back
    expect(nextMonthStart('Europe/London', { monthStart: '2026-09-07' }, NOW)).toBe('2027-01-11');

    const { service, repo } = makeService();
    vi.spyOn(service, 'runWriting').mockResolvedValue(undefined);
    await service.startWriting('org-1', 'org-1');
    expect(repo.claimMonth).toHaveBeenCalledWith('org-1', '2027-01-11', 'Europe/London', MONTH_ATTEMPTS, expect.any(Date), false);
    expect(service.runWriting).toHaveBeenCalledWith('org-1', expect.objectContaining({ monthStart: '2027-01-11' }), expect.any(Array), expect.any(String), ['facebook', 'instagram'], []);
  });

  it('writes from the learned facts too, only ones that hold to its last day', async () => {
    const { service, learned } = makeService();
    const facts = [{ id: 'learned.a', field: 'learned', value: 'Closed for a week (only until 20 January 2027)' }];
    learned.forPosts.mockImplementation(async (_org, profile) => [...profile, ...facts]);
    vi.spyOn(service, 'runWriting').mockResolvedValue(undefined);
    await service.startWriting('org-1', 'org-1');
    expect(learned.forPosts).toHaveBeenCalledWith('org-1', expect.any(Array), '2027-02-07', '2027-01-11');
    expect(vi.mocked(service.runWriting).mock.calls[0][2]).toEqual([...factsFromProfile(FIELDS as never), ...facts]);
  });

  it('writes about an event or offer that ends before the month does, up to its last day', async () => {
    const { service, learned } = makeService();
    const confirmed = [
      { id: 'aaaaaaaa-1', trueUntil: '2027-01-20', untilGiven: true }, { id: 'bbbbbbbb-1', trueUntil: '2027-03-01', untilGiven: true },
      // we only guessed when it ends, so no post may say so
      { id: 'cccccccc-1', trueUntil: '2027-01-21', untilGiven: false },
    ];
    learned.overview.mockResolvedValue({ confirmed });
    const fact = (id: string) => ({ id: `learned.${id}`, field: 'learned', value: id });
    learned.forPosts.mockImplementation(async (_org, facts, goodUntil) =>
      goodUntil === '2027-02-07' ? [...facts, fact('bbbbbbbb')] : [...facts, fact('aaaaaaaa'), fact('bbbbbbbb'), fact('cccccccc')]);
    vi.spyOn(service, 'runWriting').mockResolvedValue(undefined);
    await service.startWriting('org-1', 'org-1');
    const written = () => vi.mocked(service.runWriting).mock.calls.slice(-1)[0][2].filter((f) => f.field === 'learned');
    expect(written()).toEqual([fact('bbbbbbbb'), { ...fact('aaaaaaaa'), trueUntil: '2027-01-20' }]);
    expect(learned.forPosts).toHaveBeenLastCalledWith('org-1', factsFromProfile(FIELDS as never), '2027-01-11', '2027-01-11');
    // a month never waits for them
    learned.overview.mockRejectedValue(new Error('database away'));
    await service.startWriting('org-1', 'org-1');
    expect(written()).toEqual([fact('bbbbbbbb')]);
  });

  it('gives one thing one price, and news and offers their last day, with the facts as they are kept', async () => {
    vi.stubEnv('OURS_BUSINESS_LEARNING', 'true');
    const stored = (id: string, category: string, value: string, over = {}) => ({
      id: `${id}-1111`, category, value, status: 'confirmed', trueUntil: null, untilGiven: true, otherValue: null, otherId: null, typedSince: [], ...over,
    });
    const service = async (profile: object, facts: object[]) => {
      const s = makeService([], { status: 'READY', fields: { ...FIELDS, ...profile }, updatedAt: NOW });
      Object.assign(s.service, { _businessFactService: new BusinessFactService({ list: async (_org: string, statuses: string[]) => facts.filter((f: any) => statuses.includes(f.status)) } as never) });
      vi.spyOn(s.service, 'runWriting').mockResolvedValue(undefined);
      await s.service.startWriting('org-1', 'org-1');
      return vi.mocked(s.service.runWriting).mock.calls[0][2].filter((f) => ['services', 'learned'].includes(f.field)).map((f) => [f.value, f.trueUntil]);
    };
    const services = { services: claims('Sourdough loaf £4', 'Large hamper £30', 'Baking class £45') };
    expect(await service(services, [
      stored('aaaaaaaa', 'price', 'Sourdough loaf £5'),
      stored('bbbbbbbb', 'news', 'Large hampers now £35', { trueUntil: '2027-01-20' }),
      stored('cccccccc', 'offer', 'Baking class £40', { trueUntil: '2027-01-24' }),
      stored('dddddddd', 'event', 'Open day on Saturday', { trueUntil: '2027-01-16', untilGiven: false }),
    ])).toEqual([
      // an offer goes against no price: it is there again afterwards
      ['Baking class £45', undefined],
      ['Sourdough loaf £5', undefined],
      ['Large hampers now £35', '2027-01-20'],
      ['Baking class £40', '2027-01-24'],
    ]);
    // what they do can be among their answers only
    expect(await service({ whatTheyDo: claims(), services: claims() }, [stored('eeeeeeee', 'service', 'Sourdough classes')])).toEqual([['Sourdough classes', undefined]]);
  });

  it('is for the channels the owner picks, else the ones their last month was for', async () => {
    const connect = (channels: ReturnType<typeof makeService>['channels'], ...ids: string[]) =>
      channels.getIntegrationsList.mockResolvedValue([
        ...ids.map((providerIdentifier) => ({ providerIdentifier, disabled: false })),
        { providerIdentifier: 'bluesky', disabled: true },
        { providerIdentifier: 'sandbox', disabled: false },
      ]);
    const first = makeService();
    connect(first.channels, 'gmb', 'instagram-standalone', 'linkedin', 'facebook');
    const chosen = ['facebook', 'instagram', 'linkedin'];
    expect((await first.service.getMonth('org-1')).next?.channels).toEqual({ connected: [...chosen, expect.any(String)], chosen, atMost: 3 });
    const writtenFor = async ({ service }: typeof first, picked?: never) => {
      const run = vi.spyOn(service, 'runWriting').mockResolvedValue(undefined);
      await service.startWriting('org-1', 'org-1', picked);
      return run.mock.lastCall![4];
    };
    expect(await writtenFor(first)).toEqual(chosen);
    // one that isn't connected any more is left out, and a month is never for none
    expect(await writtenFor(first, ['linkedin', 'bluesky'] as never)).toEqual(['linkedin']);
    await expect(first.service.startWriting('org-1', 'org-1', ['bluesky'] as never)).rejects.toThrow('Pick at least one connected channel');

    const second = makeService([row({ monthStart: '2026-12-14', plan: month({ ideas: [idea({ platforms: ['linkedin', 'bluesky'] as never })] }) })]);
    connect(second.channels, 'facebook', 'instagram', 'linkedin', 'threads');
    expect(await writtenFor(second)).toEqual(['linkedin']);
    // a channel connected since is never left out when there is room for it
    connect(second.channels, 'facebook', 'linkedin');
    expect(await writtenFor(second)).toEqual(['facebook', 'linkedin']);
  });

  it('writes one month at a time, and the next one only when it is nearly due', async () => {
    const writing = makeService([row({ status: 'WRITING', plan: null })]);
    await writing.service.startWriting('org-1', 'org-1');
    expect(writing.repo.claimMonth).not.toHaveBeenCalled();

    const ready = makeService([row({ monthStart: '2027-01-04' })]);
    await expect(ready.service.startWriting('org-1', 'org-1')).rejects.toThrow('from 22/01/2027');
    expect((await ready.service.getMonth('org-1')).next).toEqual({
      start: '2027-02-01', from: '2027-01-22', canWrite: true, errorMessage: null, channels: { connected: [], chosen: ['facebook', 'instagram'], atMost: 3 },
    });
    vi.setSystemTime(new Date('2027-01-22T10:00:00Z'));
    vi.spyOn(ready.service, 'runWriting').mockResolvedValue(undefined);
    await ready.service.startWriting('org-1', 'org-1');
    expect(ready.repo.claimMonth).toHaveBeenCalledWith('org-1', '2027-02-01', 'Europe/London', MONTH_ATTEMPTS, expect.any(Date), false);
  });

  it('stops paying for a month that keeps failing', async () => {
    const failed = row({ status: 'FAILED', attempts: MONTH_ATTEMPTS, plan: null, errorMessage: 'It broke.' });
    const { service, repo } = makeService([failed]);
    await expect(service.startWriting('org-1', 'org-1')).rejects.toThrow('get in touch');
    expect(repo.claimMonth).not.toHaveBeenCalled();
    expect(await service.getMonth('org-1')).toMatchObject({ month: { errorMessage: 'It broke.' }, next: { canWrite: false, errorMessage: null } });
    // a new start date on Monday doesn't bring three more goes at once
    vi.setSystemTime(new Date('2027-01-11T10:00:00Z'));
    expect((await service.getMonth('org-1')).next).toMatchObject({ start: '2027-01-18', canWrite: false });
    vi.setSystemTime(new Date('2027-01-13T10:00:00Z'));
    expect((await service.getMonth('org-1')).next).toMatchObject({ start: '2027-01-18', canWrite: true });
  });

  it('waits for the paid plan in a free trial, unless trials come with a month', async () => {
    const { service, repo, plans } = makeService();
    vi.spyOn(service, 'runWriting').mockResolvedValue(undefined);
    expect((await service.getMonth('org-1')).afterTrial).toBe(false);
    plans.current.mockResolvedValue({ status: 'trial' });
    expect((await service.getMonth('org-1')).afterTrial).toBe(true);
    await expect(service.startWriting('org-1', 'org-1')).rejects.toMatchObject({ status: 403, message: expect.stringContaining('once your free trial has become a paid plan') });
    expect(repo.claimMonth).not.toHaveBeenCalled();
    vi.stubEnv('OURS_MONTH_IN_TRIAL', 'true');
    expect((await service.getMonth('org-1')).afterTrial).toBe(false);
    await service.startWriting('org-1', 'org-1');
    // marked, so the owner is told when the paid plan starts
    expect(repo.claimMonth.mock.calls).toEqual([['org-1', '2027-01-11', 'Europe/London', MONTH_ATTEMPTS, expect.any(Date), true]]);
  });

  it('tells a new payer once, in the app and by email, that the rest of their month is waiting', async () => {
    vi.stubEnv('FRONTEND_URL', 'https://app.example');
    const { service, repo, plans, bell, mail } = makeService();
    repo.waitingForPlan.mockResolvedValue([{ id: 'm1', organizationId: 'org-1' }]);
    // still in the trial, or it ended without a payment
    for (const status of ['trial', 'trial-ended', 'ended']) {
      plans.current.mockResolvedValueOnce({ status });
      await service.sweep();
    }
    expect(repo.setWaitsForPlan).not.toHaveBeenCalled();
    await service.sweep();
    expect(repo.waitingForPlan).toHaveBeenLastCalledWith(dayjs(NOW).subtract(28, 'day').format('YYYY-MM-DD'));
    expect(repo.setWaitsForPlan.mock.calls).toEqual([['org-1', 'm1', false]]);
    // only posts that can still be approved
    expect(repo.waitingPosts).toHaveBeenLastCalledWith('org-1', 'm1', new Date(+NOW + 5 * 60_000));
    // no fourth argument, so the bell alone: the email is ours
    expect(bell.inAppNotification.mock.calls).toEqual([['org-1', expect.any(String), expect.stringContaining('9 posts are waiting for your yes: https://app.example/month?month=m1')]]);
    expect(mail.sendEmailSync.mock.calls).toEqual([['owner@example.test', 'Harbour Lane Bakery: The rest of your month is ready', expect.stringContaining('9 posts are waiting for your yes. Nothing goes out until you approve it.</p>'), undefined, true]]);
    expect(mail.sendEmailSync.mock.calls[0][2]).toContain('href="https://app.example/month?month=m1"');
    // another server is telling them, or has since we looked
    repo.setWaitsForPlan.mockClear();
    repo.claimReminder.mockResolvedValueOnce(false);
    await service.sweep();
    repo.told.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await service.sweep();
    expect(repo.setWaitsForPlan).not.toHaveBeenCalled();
    // it was stopped right after the note, or nothing is waiting any more
    repo.told.mockResolvedValueOnce(true);
    await service.sweep();
    expect(repo.told).toHaveBeenLastCalledWith('org-1', ['Your paid plan has started, so', 'https://app.example/month?month=m1']);
    repo.waitingPosts.mockResolvedValueOnce(0);
    await service.sweep();
    expect(repo.setWaitsForPlan).toHaveBeenCalledTimes(2);
    expect(bell.inAppNotification).toHaveBeenCalledOnce();
    expect(mail.sendEmailSync).toHaveBeenCalledOnce();
  });

  it('never says it again to a new payer whose email failed', async () => {
    const { service, repo, bell, mail } = makeService();
    repo.waitingForPlan.mockResolvedValue([{ id: 'm1', organizationId: 'org-1' }]);
    mail.sendEmailSync.mockRejectedValueOnce(new Error('owner@example.test refused'));
    await expect(service.sweep()).resolves.toBeUndefined();
    expect(repo.setWaitsForPlan.mock.calls).toEqual([['org-1', 'm1', false]]);
    expect(bell.inAppNotification).toHaveBeenCalledOnce();
  });

  it('schedules what a new payer already said yes to, and says what still waits', async () => {
    vi.stubEnv('FRONTEND_URL', 'https://app.example');
    const { service, repo, captions, plans, bell, mail } = makeService();
    repo.waitingForPlan.mockResolvedValue([{ id: 'm1', organizationId: 'org-1' }]);
    let kept = keepsYes({ repo, captions }, 'd1', 'd2');
    plans.current.mockResolvedValueOnce({ status: 'trial' });
    await service.sweep();
    expect(captions.scheduleAhead).not.toHaveBeenCalled();
    expect(repo.forgetAhead).not.toHaveBeenCalled();
    const said = async (scheduled: number, waiting: number) => {
      repo.scheduledAhead.mockResolvedValueOnce(scheduled);
      repo.waitingPosts.mockResolvedValueOnce(waiting);
      await service.sweep();
      return bell.inAppNotification.mock.lastCall!.slice(1);
    };
    expect(await said(2, 0)).toEqual([
      'The rest of your month is on your calendar',
      'Your paid plan has started, so the 2 posts you’d already approved are on your calendar. See your month: https://app.example/month?month=m1',
    ]);
    // nothing for them to do, so no email
    expect(mail.sendEmailSync).not.toHaveBeenCalled();
    expect(captions.scheduleAhead.mock.calls).toEqual([['org-1', 'd1', false], ['org-1', 'd2', false]]);
    expect((await said(1, 1))[1]).toBe(
      'Your paid plan has started, so the post you’d already approved is on your calendar. 1 post is still waiting for your yes: https://app.example/month?month=m1'
    );
    const [, subject, html] = mail.sendEmailSync.mock.calls[0];
    expect(subject).toBe('Harbour Lane Bakery: 1 post is still waiting for your yes');
    expect(html).toContain('on your calendar. 1 post is still waiting for your yes. It doesn’t go out until you approve it.</p>');
    // cancelled since they paid: what they approved still goes out, and nothing else is asked of them
    const leaving = { status: 'active', row: { billedBy: { status: 'canceling' } } };
    plans.current.mockResolvedValueOnce(leaving).mockResolvedValueOnce(leaving);
    bell.inAppNotification.mockClear();
    captions.scheduleAhead.mockClear();
    kept.add('d1').add('d2');
    await said(0, 3).catch(() => undefined);
    expect(captions.scheduleAhead).toHaveBeenCalledTimes(2);
    expect(bell.inAppNotification).not.toHaveBeenCalled();
    expect((await said(2, 0))[0]).toBe('The rest of your month is on your calendar');
    // our own trouble with one holds up none of the others, and isn't marked as
    // done: the next sweeps try again, for an hour
    repo.setWaitsForPlan.mockClear();
    bell.inAppNotification.mockClear();
    captions.scheduleAhead.mockClear();
    kept = keepsYes({ repo, captions }, 'd1', 'd2');
    captions.scheduleAhead.mockImplementation(async (_org, id, lastTry) => {
      if (id === 'd1' && !lastTry) throw new Error('database down');
      kept.delete(id);
      return id !== 'd1';
    });
    await service.sweep();
    expect(captions.scheduleAhead.mock.calls.map((c) => c[1])).toEqual(['d1', 'd2']);
    expect(repo.setWaitsForPlan).not.toHaveBeenCalled();
    expect(bell.inAppNotification).not.toHaveBeenCalled();
    for (let i = 0; i < 11; i++) await service.sweep();
    expect(captions.scheduleAhead).toHaveBeenCalledTimes(13);
    expect(captions.scheduleAhead.mock.lastCall?.slice(1)).toEqual(['d1', true]);
    expect(repo.setWaitsForPlan).toHaveBeenCalledOnce();
  });

  it('lets go of a yes when the plan has been over for a day, but not over a declined card or a moment without one', async () => {
    let planOverSince: Date | null = null;
    // a new container each time, as after a deploy: the day is counted in the database
    const all = { forgetAhead: vi.fn(async (..._: any[]) => ({ count: 0 })), scheduleAhead: vi.fn(async (..._: any[]) => true), setWaitsForPlan: vi.fn(async (..._: any[]) => true) };
    const none = { status: 'ended', row: { billedBy: { status: 'none' } } };
    const sync = vi.fn(async (..._: any[]): Promise<void> => undefined);
    const later = async (plan: unknown, hours: number, again = plan) => {
      vi.setSystemTime(new Date(NOW.getTime() + hours * 60 * 60_000));
      const { service, repo, captions, plans, billing } = makeService();
      Object.assign(billing, { sync });
      repo.waitingForPlan.mockResolvedValue([{ id: 'm1', organizationId: 'org-1', planOverSince }]);
      repo.approvedAhead.mockResolvedValue([{ id: 'd1' }]);
      repo.setPlanOver.mockImplementation(async (_org, _month, since) => { planOverSince = since; return { count: 1 }; });
      Object.assign(repo, { forgetAhead: all.forgetAhead, setWaitsForPlan: all.setWaitsForPlan });
      Object.assign(captions, { scheduleAhead: all.scheduleAhead });
      plans.current.mockResolvedValueOnce(plan as never).mockResolvedValueOnce(again as never);
      await service.sweep();
    };
    await later({ status: 'ended', row: { billedBy: { status: 'past_due' } } }, 0);
    await later(none, 0);
    await later(none, 23);
    // it was only missing for a while, so the day starts again
    await later({ status: 'trial' }, 24);
    await later(none, 25);
    await later(none, 48);
    expect(all.forgetAhead).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    // Autumn is asked again first: it was our copy that was wrong, or it can't say
    await later(none, 49, { status: 'active' });
    // and wrong again right after: a whole day from here
    await later(none, 49);
    await later(none, 72);
    expect(sync.mock.calls).toEqual([['org-1']]);
    sync.mockRejectedValueOnce(new Error('Billing could not be reached'));
    await later(none, 73);
    expect(sync.mock.calls).toEqual([['org-1'], ['org-1']]);
    expect(all.forgetAhead).not.toHaveBeenCalled();
    await later(none, 73);
    expect(all.forgetAhead.mock.calls).toEqual([['org-1', 'm1']]);
    // cancelled in the trial: counted from then, and let go only when it ends
    planOverSince = null;
    await later({ status: 'trial', row: { billedBy: { status: 'canceling' } } }, 50);
    expect(all.forgetAhead).toHaveBeenCalledOnce();
    await later(none, 75);
    expect(all.forgetAhead).toHaveBeenCalledTimes(2);
    // cancelled, then kept and paid for, before our copy knows it
    const kept = { status: 'ended', row: { billedBy: { status: 'canceling' } } };
    planOverSince = null;
    sync.mockRejectedValueOnce(new Error('Billing could not be reached'));
    await later(kept, 80);
    await later(kept, 80, { status: 'active' });
    expect(all.forgetAhead).toHaveBeenCalledTimes(2);
    // at once while our copy still says that they ended it themselves, and Autumn agrees
    for (const [billedBy, times] of [[{ status: 'canceling' }, 3], [{ status: 'active', refunding: true }, 4]] as const) {
      planOverSince = null;
      await later({ status: 'ended', row: { billedBy } }, 80);
      expect(all.forgetAhead).toHaveBeenCalledTimes(times);
    }
    expect(all.scheduleAhead).not.toHaveBeenCalled();
    expect(all.setWaitsForPlan).not.toHaveBeenCalled();
  });

  it('reads the plan again when it was last read before the first payment was due', async () => {
    const { service, repo, captions, plans, autumn, billing } = makeService();
    repo.waitingForPlan.mockResolvedValue([{ id: 'm1', organizationId: 'org-1' }]);
    repo.approvedAhead.mockResolvedValue([{ id: 'd1' }]);
    const trialEndsAt = new Date(NOW.getTime() - 3 * 60 * 60_000);
    const readAt = (minutes: number) => ({ trialEndsAt, syncedAt: new Date(trialEndsAt.getTime() + minutes * 60_000) });
    const paid = { status: 'active', row: { trialEndsAt, billedBy: { status: 'active' } } };
    plans.current.mockResolvedValue(paid as never);
    // it can't be read: nothing goes on the calendar, and the next sweep asks again
    autumn.find.mockResolvedValue(readAt(1));
    billing.sync.mockRejectedValueOnce(new Error('Billing could not be reached'));
    await service.sweep();
    // read again, the payment had failed: the yes is kept
    billing.sync.mockImplementationOnce(async () => plans.current.mockResolvedValueOnce({ status: 'ended', row: { billedBy: { status: 'past_due' } } } as never));
    await service.sweep();
    expect(billing.sync.mock.calls).toEqual([['org-1'], ['org-1']]);
    expect(captions.scheduleAhead).not.toHaveBeenCalled();
    expect(repo.forgetAhead).not.toHaveBeenCalled();
    // read since it was due
    autumn.find.mockResolvedValue(readAt(121));
    await service.sweep();
    expect(billing.sync).toHaveBeenCalledTimes(2);
    expect(captions.scheduleAhead).toHaveBeenCalledOnce();
  });

  it('isn’t done with a month while one of its posts is on its way to the calendar', async () => {
    const { service, repo, captions } = makeService();
    repo.waitingForPlan.mockResolvedValue([{ id: 'm1', organizationId: 'org-1' }]);
    repo.approvedAhead.mockResolvedValue([{ id: 'd1', status: 'APPROVED' }]);
    await service.sweep();
    expect(captions.scheduleAhead).not.toHaveBeenCalled();
    expect(repo.setWaitsForPlan).not.toHaveBeenCalled();
    // nor when another container took one meanwhile
    repo.approvedAhead.mockResolvedValueOnce([{ id: 'd1', status: 'PENDING_APPROVAL' }]);
    await service.sweep();
    expect(repo.setWaitsForPlan).not.toHaveBeenCalled();
    captions.scheduleAhead.mockClear();
    // nor when that one put its post back to waiting, yes and all, while the
    // others were scheduled here
    repo.approvedAhead.mockResolvedValueOnce([{ id: 'd1', status: 'APPROVED' }, { id: 'd2', status: 'PENDING_APPROVAL' }]);
    repo.approvedAhead.mockResolvedValueOnce([{ id: 'd1', status: 'PENDING_APPROVAL' }]);
    await service.sweep();
    expect(captions.scheduleAhead.mock.calls.map((c) => c[1])).toEqual(['d2']);
    expect(repo.setWaitsForPlan).not.toHaveBeenCalled();
    captions.scheduleAhead.mockClear();
    // it is scheduled like the others on the next sweep, and then the month is done
    keepsYes({ repo, captions }, 'd1');
    await service.sweep();
    expect(captions.scheduleAhead).toHaveBeenCalledOnce();
    expect(repo.setWaitsForPlan).toHaveBeenCalledOnce();
  });

  it('tells a new payer on the next sweep when it couldn’t, and the others now', async () => {
    const { service, repo, plans, bell } = makeService();
    repo.waitingForPlan.mockResolvedValue(['1', '2', '3'].map((n) => ({ id: `m${n}`, organizationId: `org-${n}` })));
    plans.current.mockRejectedValueOnce(new Error('billing is away'));
    bell.inAppNotification.mockRejectedValueOnce(new Error('database down'));
    await expect(service.sweep()).resolves.toBeUndefined();
    // the one whose note failed isn't marked as told
    expect(repo.setWaitsForPlan.mock.calls).toEqual([['org-3', 'm3', false]]);
    expect(bell.inAppNotification.mock.calls.map(([org]) => org)).toEqual(['org-2', 'org-3']);
  });

  it('waits until the first payment can have been taken', async () => {
    const paid = (trialEndsAt: string) => ({ status: 'active', row: { trialEndsAt: new Date(trialEndsAt) } }) as never;
    const { service, plans, repo, bell } = makeService([row()]);
    repo.waitingForPlan.mockResolvedValue([{ id: 'm1', organizationId: 'org-1' }]);
    plans.current.mockResolvedValue(paid('2027-01-06T09:00:00Z'));
    await service.sweep();
    expect(repo.setWaitsForPlan).not.toHaveBeenCalled();
    expect((await service.getMonth('org-1')).month?.approveTo).toBe('2027-01-17');
    plans.current.mockResolvedValue(paid('2027-01-06T08:00:00Z'));
    await service.sweep();
    expect(bell.inAppNotification).toHaveBeenCalledOnce();
    expect((await service.getMonth('org-1')).month?.approveTo).toBeNull();
    // paid for during the trial
    plans.current.mockResolvedValue(paid('2027-01-09T09:00:00Z'));
    expect((await service.getMonth('org-1')).month?.approveTo).toBeNull();
  });

  it('spends nothing when a limit is set to 0', async () => {
    vi.stubEnv('OURS_MONTH_CUSTOMER_MAX_USD', '0');
    const { service, repo } = makeService();
    await expect(service.startWriting('org-1', 'org-1')).rejects.toMatchObject({ status: 403 });
    expect(repo.claimMonth).not.toHaveBeenCalled();
  });

  it('says which week of a month can be approved in a free trial', async () => {
    const { service, plans } = makeService([row()]);
    expect((await service.getMonth('org-1')).month).toMatchObject({ monthStart: '2027-01-11', approveTo: null });
    plans.current.mockResolvedValue({ status: 'trial' });
    expect((await service.getMonth('org-1')).month).toMatchObject({ approveTo: '2027-01-17' });
  });

  it('starts nothing that could take one customer over their spending limit', async () => {
    const { service, repo, usages } = makeService();
    vi.spyOn(service, 'runWriting').mockResolvedValue(undefined);
    // a month may cost 3, and four weeks 8
    usages.spentUsd.mockResolvedValue(5.01);
    await expect(service.startWriting('org-1', 'org-1')).rejects.toMatchObject({ status: 403, message: expect.stringContaining('get in touch') });
    expect(repo.claimMonth).not.toHaveBeenCalled();
    expect(usages.spentUsd).toHaveBeenCalledWith('org-1', ['month', 'month-check'], new Date('2026-12-09T10:00:00Z'));
    usages.spentUsd.mockResolvedValue(5);
    await service.startWriting('org-1', 'org-1');
    expect(repo.claimMonth).toHaveBeenCalledOnce();
    vi.stubEnv('OURS_MONTH_CUSTOMER_MAX_USD', '4');
    await expect(service.startWriting('org-1', 'org-1')).rejects.toMatchObject({ status: 403 });

    // a piece of news needs less room
    vi.stubEnv('OURS_MONTH_CUSTOMER_MAX_USD', undefined);
    const told = makeService([row({ monthStart: '2027-01-04' })]);
    vi.spyOn(told.service, 'runNews').mockResolvedValue(undefined);
    told.usages.spentUsd.mockResolvedValue(7.5);
    await expect(told.service.addNews('org-1', 'org-1', 'm1', 'We’re closed on Thursday')).rejects.toMatchObject({ status: 403 });
    expect(told.repo.startNews).not.toHaveBeenCalled();
    told.usages.spentUsd.mockResolvedValue(6);
    await told.service.addNews('org-1', 'org-1', 'm1', 'We’re closed on Thursday');
    expect(told.repo.startNews).toHaveBeenCalledOnce();
  });

  it('logs each call as it is billed, whatever happens to the month after', async () => {
    const { service, usages } = makeService();
    const write = { model: 'claude-opus-5-6' }, check = { model: 'claude-sonnet-5-6' };
    const make = vi.fn(async ({ onCall }: any) => {
      onCall(write, false);
      onCall(check, true);
      expect(usages.logCall.mock.calls).toEqual([['org-1', 'month', write], ['org-1', 'month-check', check]]);
      throw new Error('out of memory');
    });
    await service.runWriting('org-1', claimed, FACTS as never, 'warm', ['facebook'], [], { name: 'anthropic', make } as never);
    // and never twice, when the maker hands them back at the end too
    const again = vi.fn(async ({ onCall }: any) => (onCall(write, false), { ...made(), usages: [write], checkUsages: [check] }));
    await service.runWriting('org-1', claimed, FACTS as never, 'warm', ['facebook'], [], { name: 'anthropic', make: again } as never);
    expect(usages.logCall).toHaveBeenCalledTimes(4);
  });

  it('keeps showing the month the owner has when the next one fails', async () => {
    vi.setSystemTime(new Date('2027-01-25T10:00:00Z'));
    const { service } = makeService([
      row({ id: 'm2', monthStart: '2027-02-01', status: 'FAILED', plan: null, errorMessage: 'It broke.', startedAt: new Date() }),
      row({ monthStart: '2027-01-04' }),
    ]);
    expect(await service.getMonth('org-1')).toMatchObject({
      month: { id: 'm1', status: 'READY' }, next: { start: '2027-02-01', canWrite: true, errorMessage: 'It broke.' },
    });
  });

  it('gives up on one that a restart left half written', async () => {
    const { service, repo } = makeService([row({ status: 'WRITING', plan: null })]);
    await service.getMonth('org-1');
    expect(repo.failMonth).not.toHaveBeenCalled();
    vi.setSystemTime(new Date(NOW.getTime() + 46 * 60 * 1000));
    await service.getMonth('org-1');
    expect(repo.failMonth).toHaveBeenCalledWith('org-1', 'm1', NOW, expect.stringContaining('took too long'));
  });
});

describe('a reminder that posts wait for a yes', () => {
  const hours = (n: number) => new Date(+NOW + n * 60 * 60_000);
  const post = (n: number, over = {}) => ({ platform: 'facebook', status: 'PENDING_APPROVAL', scheduledFor: hours(n), updatedAt: hours(-4), ...over });
  const waits = (posts = [post(26), post(26, { platform: 'instagram' }), post(200)], over = {}) => {
    vi.stubEnv('FRONTEND_URL', 'https://app.example');
    const made = makeService();
    made.repo.waitingSoon.mockResolvedValue([{ weekId: 'm1', organizationId: 'org-1' }]);
    made.repo.forReminder.mockResolvedValue({ monthStart: '2027-01-04', waitsForPlan: false, newsStartedAt: null, updatedAt: hours(-4), posts, ...over });
    return made;
  };
  const quiet = ({ bell, mail }: ReturnType<typeof waits>) => {
    expect(bell.inAppNotification).not.toHaveBeenCalled();
    expect(mail.sendEmailSync).not.toHaveBeenCalled();
  };

  it('says how many and when the first is due, in the bell and then by email', async () => {
    // each channel's post counts, as on the screen; one with minutes left can't be approved
    const s = waits([post(0.05), post(26), post(26, { platform: 'instagram' }), post(27, { status: 'APPROVED' }), post(28, { status: 'REJECTED' }), post(200)]);
    s.captions.getChannels.mockResolvedValue({ channels: [{ platform: 'facebook' }, { platform: 'instagram' }] });
    await s.service.sweep();
    expect(s.repo.waitingSoon).toHaveBeenCalledWith(hours(12), hours(48));
    const due = 'The first is due to go out on Thursday 07/01/2027 at 12:00. Nothing goes out until you approve it';
    expect(s.bell.inAppNotification.mock.calls).toEqual([[
      'org-1', '3 posts are written and waiting for your yes',
      `3 posts in your month from 04/01/2027 are written and waiting for your yes. ${due}: https://app.example/month?month=m1`,
    ]]);
    const [to, subject, html, , privately] = s.mail.sendEmailSync.mock.calls[0];
    expect([to, subject, privately]).toEqual(['owner@example.test', 'Harbour Lane Bakery: 3 posts are written and waiting for your yes', true]);
    expect(html).toContain(`<p>They’re in your month from 04/01/2027. ${due}.</p>`);
    expect(html).toContain('href="https://app.example/month?month=m1"');
    expect(s.bell.inAppNotification.mock.invocationCallOrder[0]).toBeLessThan(s.mail.sendEmailSync.mock.invocationCallOrder[0]);
  });

  it('counts only those with somewhere to go', async () => {
    const s = waits([post(26), post(30, { platform: 'linkedin' }), post(200, { platform: 'linkedin' })]);
    await s.service.sweep();
    expect(s.bell.inAppNotification.mock.calls[0][1]).toBe('1 post is written and waiting for your yes');
  });

  it('says it of one post, and escapes the address of the button', async () => {
    const s = waits([post(26)]);
    vi.stubEnv('FRONTEND_URL', 'https://app.example/?a=1&b="2"');
    await s.service.sweep();
    expect(s.bell.inAppNotification.mock.calls[0][2]).toContain('1 post in your month from 04/01/2027 is written and waiting for your yes. It is due to go out on Thursday');
    expect(s.mail.sendEmailSync.mock.calls[0][1]).toBe('Harbour Lane Bakery: 1 post is written and waiting for your yes');
    expect(s.mail.sendEmailSync.mock.calls[0][2]).toContain('<p>It’s in your month from');
    expect(s.mail.sendEmailSync.mock.calls[0][2]).toContain('href="https://app.example/?a=1&amp;b=&quot;2&quot;/month?month=m1"');
  });

  it('goes by the first week in a free trial, and leaves out what they have already said yes to', async () => {
    const trial = { status: 'trial', row: { trialEndsAt: hours(72) } };
    // Sunday 10/01 is in the first week, Monday 11/01 isn't
    const first = waits([post(26), post(4 * 24 + 13), post(4 * 24 + 15)], { waitsForPlan: true });
    first.plans.current.mockResolvedValue(trial);
    await first.service.sweep();
    // the later one can be approved too, as the month's bar says
    expect(first.bell.inAppNotification.mock.calls[0][1]).toBe('3 posts are written and waiting for your yes');

    const said = waits([post(26), post(200, { approvedAhead: { version: 'v' } })], { waitsForPlan: true });
    said.plans.current.mockResolvedValue(trial);
    await said.service.sweep();
    expect(said.bell.inAppNotification.mock.calls[0][1]).toBe('1 post is written and waiting for your yes');

    // two have changed since their yes, so the screen asks again: they count
    const kept = ['d1', 'd2', 'd3'].map((id, i) => post(200 + i, { id, approvedAhead: { version: 'v' } }));
    const again = waits([post(26), ...kept], { waitsForPlan: true });
    again.plans.current.mockResolvedValue(trial);
    again.repo.getMonths.mockResolvedValue([row()]);
    again.captions.show.mockResolvedValue({ captions: ['d1', 'd2', 'd3'].map((id) => ({ id, askAgain: id !== 'd3' })), status: 'READY', errorMessage: null, demo: false, minLeadMs: 1 });
    await again.service.sweep();
    expect(again.bell.inAppNotification.mock.calls[0][1]).toBe('3 posts are written and waiting for your yes');

    const later = waits([post(26), post(200)], { monthStart: '2026-12-28', waitsForPlan: true });
    later.plans.current.mockResolvedValue(trial);
    await later.service.sweep();
    quiet(later);
  });

  it.each([
    ['too soon', [post(11.9)]], ['too far off', [post(48.1)]], ['after one that is too soon', [post(6), post(26)]],
    ['approved', [post(26, { status: 'APPROVED' })]], ['turned down', [post(26, { status: 'REJECTED' })]],
    ['next to one just approved', [post(20, { status: 'APPROVED', updatedAt: hours(-2.9) }), post(26)]],
  ])('says nothing about a first post that is %s', async (_name, posts) => {
    const s = waits(posts);
    await s.service.sweep();
    quiet(s);
  });

  it.each([
    ['just written', { updatedAt: hours(-2.9) }], ['still being checked against news', { newsStartedAt: hours(-4) }],
    ['about to be told the paid plan has started', { waitsForPlan: true }],
  ])('leaves alone a month that is %s', async (_name, over) => {
    const s = waits(undefined, over);
    await s.service.sweep();
    quiet(s);
  });

  it.each([
    ['ended', { status: 'ended' }], ['over after the trial', { status: 'trial-ended' }],
    ['cancelled, with days left', { status: 'active', row: { billedBy: { status: 'canceling' } } }],
    ['cancelled in the trial', { status: 'trial', row: { trialEndsAt: hours(72), billedBy: { status: 'canceling' } } }],
  ])('says nothing on a plan that is %s', async (_name, plan) => {
    const s = waits();
    s.plans.current.mockResolvedValue(plan);
    await s.service.sweep();
    quiet(s);
  });

  it('leaves the last day of a trial to the note about the paid plan', async () => {
    for (const [left, times] of [[23, 0], [25, 1]]) {
      const s = waits(undefined, { waitsForPlan: true });
      s.plans.current.mockResolvedValue({ status: 'trial', row: { trialEndsAt: hours(left) } });
      await s.service.sweep();
      expect(s.bell.inAppNotification).toHaveBeenCalledTimes(times);
    }
  });

  it('says nothing to a closing business, one without an owner or one without a channel for them', async () => {
    const closing = waits();
    closing.autumn.closure.mockResolvedValue('closing');
    const nobody = waits();
    nobody.autumn.owner.mockResolvedValue(null);
    const unconnected = waits();
    unconnected.captions.getChannels.mockResolvedValue({ channels: [{ platform: 'linkedin' }, { platform: null }] });
    for (const s of [closing, nobody, unconnected]) {
      await s.service.sweep();
      expect(s.repo.claimReminder).not.toHaveBeenCalled();
      quiet(s);
    }
  });

  it('gives the day of the first one with a channel to go to', async () => {
    const gone = waits([post(20, { platform: 'instagram' }), post(26), post(30)]);
    await gone.service.sweep();
    expect(gone.bell.inAppNotification.mock.calls[0][2]).toContain(`${dayjs(hours(26)).tz('Europe/London').format('DD/MM/YYYY [at] HH:mm')}`);
    const later = waits([post(20, { platform: 'instagram' }), post(300)]);
    await later.service.sweep();
    quiet(later);
  });

  it('goes on finishing what was cut off while an email is slow', async () => {
    const s = waits();
    let sent = (_: boolean) => undefined as void;
    s.mail.sendEmailSync.mockReturnValue(new Promise<boolean>((resolve) => { sent = resolve as never; }) as never);
    const slow = s.service.sweep();
    await vi.waitFor(() => expect(s.mail.sendEmailSync).toHaveBeenCalled());
    await s.service.sweep();
    expect(s.repo.cutOff).toHaveBeenCalledTimes(2);
    expect(s.repo.waitingSoon).toHaveBeenCalledTimes(1);
    sent(true);
    await slow;
  });

  it.each([['2027-01-06T07:59:00Z', false], ['2027-01-06T08:00:00Z', true], ['2027-01-06T18:59:00Z', true], ['2027-01-06T19:00:00Z', false], ['2027-07-06T18:30:00Z', false]])(
    'looks only in normal hours, UK time (%s: %s)', async (at, looks) => {
      vi.setSystemTime(new Date(at));
      const s = waits();
      await s.service.sweep();
      expect(s.repo.waitingSoon).toHaveBeenCalledTimes(looks ? 1 : 0);
    });

  it('stops for the day when closing time comes on the way', async () => {
    const s = waits();
    vi.setSystemTime(new Date('2027-01-06T18:59:00Z'));
    s.repo.waitingSoon.mockResolvedValue([{ weekId: 'm1', organizationId: 'org-1' }, { weekId: 'm2', organizationId: 'org-2' }]);
    s.mail.sendEmailSync.mockImplementation(async () => {
      vi.setSystemTime(new Date('2027-01-06T19:00:00Z'));
      return true;
    });
    await s.service.sweep();
    expect(s.bell.inAppNotification.mock.calls.map(([org]) => org)).toEqual(['org-1']);
  });

  it('says it once a month of posts, and not within a day of the paid plan’s note', async () => {
    const s = waits();
    s.repo.told.mockImplementation(async (_org, words) => words[0] === 'in your month from 04/01/2027');
    await s.service.sweep();
    s.repo.told.mockImplementation(async (_org, words, since) => words[0].startsWith('Your paid plan has started') && +since === +hours(-24));
    await s.service.sweep();
    expect(s.repo.claimReminder).not.toHaveBeenCalled();
    quiet(s);
    s.repo.told.mockImplementation(async () => false);
    await s.service.sweep();
    expect(s.bell.inAppNotification).toHaveBeenCalledOnce();
    // what it looks for is what it says
    expect(s.bell.inAppNotification.mock.calls[0][2]).toContain('in your month from 04/01/2027');
  });

  it('says it once from two containers', async () => {
    const busy = waits();
    busy.repo.claimReminder.mockResolvedValue(false);
    await busy.service.sweep();
    quiet(busy);
    // the other one finished between our look and our claim
    const late = waits();
    late.repo.told.mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValue(true);
    await late.service.sweep();
    expect(late.repo.claimReminder).toHaveBeenCalledWith('m1');
    quiet(late);
  });

  it('loses a failed email rather than say it twice, and respects the setting', async () => {
    const failed = waits();
    failed.mail.sendEmailSync.mockResolvedValue(undefined);
    await expect(failed.service.sweep()).resolves.toBeUndefined();
    failed.repo.told.mockResolvedValue(true);
    await failed.service.sweep();
    expect(failed.bell.inAppNotification).toHaveBeenCalledOnce();
    expect(failed.mail.sendEmailSync).toHaveBeenCalledOnce();

    const off = waits();
    off.repo.wantsEmail.mockResolvedValue(false);
    await off.service.sweep();
    expect(off.bell.inAppNotification).toHaveBeenCalledOnce();
    expect(off.repo.wantsEmail).toHaveBeenCalledWith('org-1', 'u1');
    expect(off.mail.sendEmailSync).not.toHaveBeenCalled();
  });

  it('goes on to the next business when one can’t be read', async () => {
    const s = waits();
    s.repo.waitingSoon.mockResolvedValue([{ weekId: 'm0', organizationId: 'org-0' }, { weekId: 'm1', organizationId: 'org-1' }]);
    s.repo.forReminder.mockRejectedValueOnce(new Error('database down'));
    await expect(s.service.sweep()).resolves.toBeUndefined();
    expect(s.bell.inAppNotification.mock.calls.map(([org]) => org)).toEqual(['org-1']);
  });
});

describe('saying that the next month can be written', () => {
  // a Sunday, a week before the last day of the month from 04/01/2027
  const day = new Date('2027-01-24T12:00:00Z');
  const ago = (n: number) => new Date(+day - n * 60 * 60_000);
  const ending = (over = {}, months = [row({ monthStart: '2027-01-04' })], profile?: unknown) => {
    vi.setSystemTime(day);
    vi.stubEnv('FRONTEND_URL', 'https://app.example');
    const made = makeService(months, profile);
    made.repo.startedBetween.mockResolvedValue([{ id: 'm1', organizationId: 'org-1', monthStart: '2027-01-04' }]);
    made.repo.forReminder.mockResolvedValue({ monthStart: '2027-01-04', newsStartedAt: null, updatedAt: ago(90), posts: [{ status: 'APPROVED', updatedAt: ago(90) }, { status: 'REJECTED', updatedAt: ago(90) }], ...over });
    made.channels.getIntegrationsList.mockResolvedValue([{ providerIdentifier: 'facebook' }]);
    return made;
  };
  const quiet = ({ bell, mail }: ReturnType<typeof ending>) => {
    expect(bell.inAppNotification).not.toHaveBeenCalled();
    expect(mail.sendEmailSync).not.toHaveBeenCalled();
  };

  it('says it in the bell and by email, from a week before the last day', async () => {
    const s = ending();
    await s.service.sweep();
    expect(s.repo.startedBetween).toHaveBeenCalledWith('2026-12-31', '2027-01-04');
    const words = 'Your month from 04/01/2027 runs until Sunday 31/01/2027. We can write the next four weeks when you ask. Nothing goes out until you approve it';
    expect(s.bell.inAppNotification.mock.calls).toEqual([['org-1', 'Your next month of posts can be written now', `${words}: https://app.example/month?month=m1`]]);
    expect(s.mail.sendEmailSync.mock.calls[0].slice(0, 2)).toEqual(['owner@example.test', 'Harbour Lane Bakery: Your next month of posts can be written now']);
    expect(s.mail.sendEmailSync.mock.calls[0][2]).toContain(`<p>${words}.</p>`);
    expect(s.mail.sendEmailSync.mock.calls[0][2]).toContain('href="https://app.example/month?month=m1"');
    // what it looks for is what it says
    expect(words).toContain(s.repo.told.mock.calls[0][1][0]);
    s.repo.told.mockResolvedValue(true);
    await s.service.sweep();
    expect(s.bell.inAppNotification).toHaveBeenCalledOnce();
  });

  it('is true: the next month can be written that day', async () => {
    const s = ending();
    vi.spyOn(s.service, 'runWriting').mockResolvedValue(undefined);
    await s.service.startWriting('org-1', 'org-1');
    expect(s.repo.claimMonth.mock.calls[0][1]).toBe('2027-02-01');
  });

  it.each([
    ['nobody said yes to any of it', { posts: [{ status: 'PENDING_APPROVAL', updatedAt: ago(90) }] }],
    ['the owner is at work on it', { posts: [{ status: 'APPROVED', updatedAt: ago(2) }] }],
    ['their news is being checked', { newsStartedAt: ago(1) }],
  ])('says nothing when %s', async (_name, over) => {
    const s = ending(over);
    await s.service.sweep();
    quiet(s);
  });

  it('says nothing once the next one is there, or without a plan, a channel or an owner', async () => {
    const written = ending({}, [row({ id: 'm2', monthStart: '2027-02-01', status: 'WRITING', startedAt: day }), row({ monthStart: '2027-01-04' })]);
    const cancelled = ending();
    cancelled.plans.current.mockResolvedValue({ status: 'active', row: { billedBy: { status: 'canceling' } } });
    const trial = ending();
    trial.plans.current.mockResolvedValue({ status: 'trial' });
    const unconnected = ending();
    unconnected.captions.getChannels.mockResolvedValue({ channels: [] });
    const closing = ending();
    closing.autumn.closure.mockResolvedValue('closing');
    const other = ending();
    other.repo.claimReminder.mockResolvedValue(false);
    for (const s of [written, cancelled, trial, unconnected, closing, other]) {
      await s.service.sweep();
      quiet(s);
    }
  });

  it('says nothing while asking for it would be refused, or a day after another message about their posts', async () => {
    const spent = ending();
    spent.usages.spentUsd.mockResolvedValue(5.01);
    const limit = ending();
    limit.plans.assertCanWriteMonth.mockRejectedValue(new HttpException('That’s all for now', 403));
    const reminded = ending();
    reminded.repo.told.mockImplementation(async (_org: string, words: string[]) => words[0].startsWith('in your month'));
    for (const s of [spent, limit, reminded]) {
      await s.service.sweep();
      quiet(s);
      expect(s.repo.claimReminder).not.toHaveBeenCalled();
    }
  });

  it('says it when the next one failed and can be tried again, until the goes are used up', async () => {
    const failed = (attempts: number) => ending({}, [row({ id: 'm2', monthStart: '2027-02-01', status: 'FAILED', startedAt: ago(5), attempts }), row({ monthStart: '2027-01-04' })]);
    const once = failed(1);
    await once.service.sweep();
    expect(once.bell.inAppNotification).toHaveBeenCalledOnce();
    const usedUp = failed(3);
    await usedUp.service.sweep();
    quiet(usedUp);
  });

  it('goes by what the next month would be written from, learned facts too', async () => {
    const thin = () => ending({}, undefined, { status: 'READY', fields: { businessName: FIELDS.businessName }, updatedAt: NOW });
    const unknown = thin();
    await unknown.service.sweep();
    quiet(unknown);
    const told = thin();
    const services = factsFromProfile({ services: FIELDS.services } as never);
    told.learned.forPosts.mockImplementation(async (_org, facts) => [...facts, ...services]);
    await told.service.sweep();
    expect(told.bell.inAppNotification).toHaveBeenCalledOnce();
    expect(told.learned.forPosts).toHaveBeenCalledWith('org-1', expect.any(Array), '2027-02-28', '2027-02-01');
  });

  it('leaves the rest for tomorrow when closing time comes on the way', async () => {
    const s = ending();
    vi.setSystemTime(new Date('2027-01-24T18:59:00Z'));
    s.repo.startedBetween.mockResolvedValue(['org-1', 'org-2'].map((organizationId) => ({ id: 'm1', organizationId, monthStart: '2027-01-04' })));
    s.mail.sendEmailSync.mockImplementation(async () => {
      vi.setSystemTime(new Date('2027-01-24T19:00:00Z'));
      return true;
    });
    await s.service.sweep();
    expect(s.bell.inAppNotification.mock.calls.map(([org]) => org)).toEqual(['org-1']);
  });
});

describe('writing a month', () => {
  it('saves every post as a draft waiting for approval, at its own time', async () => {
    const { service, repo } = makeService();
    await service.runWriting('org-1', claimed, factsFromProfile(FIELDS as never), 'warm', ['facebook', 'instagram'], [], new DemoMonthMaker());
    const [orgId, id, startedAt, body] = repo.finishMonth.mock.calls[0];
    expect([orgId, id, startedAt, body.writer]).toEqual(['org-1', 'm1', NOW, 'demo']);
    expect(body.plan.ideas.length).toBeGreaterThan(5);
    expect(body.drafts).toHaveLength(body.plan.ideas.flatMap((i: MonthIdea) => i.posts).length);
    expect(new Set(body.drafts.map((d: any) => d.monthIdea)).size).toBe(body.plan.ideas.length);
    expect(repo.failMonth).not.toHaveBeenCalled();
  });

  it('gives the maker what we know, and keeps the facts, day and idea of each post', async () => {
    const { service, repo, memory, usages, seasonal } = makeService();
    memory.brief.mockResolvedValue('Keep it short.\n\nNo exclamation marks.');
    const edits = [{ before: 'Our artisan loaves', after: 'Our loaves' }];
    memory.recentEdits.mockResolvedValue(edits);
    seasonal.factsForMonth.mockResolvedValue([{ id: 'seasonal.pancake-day', field: 'seasonal', label: 'Pancake Day', value: 'Pancake Day' }]);
    repo.rejectedPosts.mockResolvedValue([
      { weekId: 'm0', monthIdea: 'i04', text: 'Freeze it twice', rejectReason: null },
      { weekId: 'm0', monthIdea: 'i04', text: 'Freeze it twice, on Instagram', rejectReason: null },
      { weekId: 'w1', monthIdea: null, text: 'A weekly post', rejectReason: 'tone' },
      { weekId: 'w1', monthIdea: null, text: 'Another weekly post', rejectReason: null },
    ]);
    const make = vi.fn(async (_: MonthMakerInput) => made({ ideas: [idea(), idea({ id: 'i02', day: 27, format: 'text', time: 'evening' })] }));
    await service.runWriting('org-1', claimed, FACTS, 'warm', ['facebook', 'instagram'], [row({ plan: month({ ideas: [idea({ title: 'Last month’s loaf' })] }) }) as never], { name: 'anthropic', make });
    const input = make.mock.calls[0][0];
    expect(input).toMatchObject({ tone: 'warm', from: '2027-01-11', colour: '#8F3B2E', voice: ['Keep it short.', 'No exclamation marks.'], edits, recentTitles: ['Last month’s loaf'], platforms: ['facebook', 'instagram'] });
    expect(input.facts.map((f) => f.id)).toEqual(['services.0', 'seasonal.pancake-day']);
    expect(seasonal.factsForMonth).toHaveBeenCalledWith('org-1', '2027-01-11', '2027-02-07', expect.arrayContaining([expect.objectContaining({ value: expect.any(String) })]));
    // one entry for each idea, however many channels it went to
    expect(input.refused?.map((r) => r.text)).toEqual(['Freeze it twice', 'A weekly post', 'Another weekly post']);
    expect(input.refused?.[0].why).toBe('they didn’t say why');
    expect(input.refused?.[1].why).not.toBe('they didn’t say why');

    const { drafts } = repo.finishMonth.mock.calls[0][3];
    expect(drafts[0]).toMatchObject({ platform: 'facebook', monthIdea: 'i01', theme: 'Keep a loaf', graphicLayout: null, facts: [{ id: 'services.0', value: 'Sourdough loaves' }] });
    expect(drafts[0].scheduledFor.toISOString().slice(0, 10)).toBe('2027-01-12');
    // words alone get no picture
    expect(drafts[1]).toMatchObject({ monthIdea: 'i02', graphicLayout: 'none' });
    expect(usages.logCall.mock.calls.map((c: unknown[]) => c.slice(0, 2))).toEqual([['org-1', 'month'], ['org-1', 'month-check']]);
  });

  it('gives the maker the owner’s photos, the ones last month used last, and keeps the ones it chose', async () => {
    const { service, repo, photos } = makeService();
    photos.forMonth.mockResolvedValue([{ id: 'p2', shows: 'Loaves on a rack.' }, { id: 'p1', shows: 'The shop door.' }]);
    const before = row({ plan: month({ ideas: [idea({ picture: { words: '', points: [], ordered: false, art: '', photoId: 'p1' } })] }) }) as never;
    const demo = new DemoMonthMaker();
    const make = vi.spyOn(demo, 'make');
    await service.runWriting('org-1', claimed, factsFromProfile(FIELDS as never), 'warm', ['facebook', 'instagram'], [before], demo);
    expect(photos.forMonth).toHaveBeenCalledWith('org-1', ['p1']);
    expect(make.mock.calls[0][0].photos?.map((p) => p.id)).toEqual(['p2', 'p1']);
    const { plan } = repo.finishMonth.mock.calls[0][3];
    expect(plan.ideas.flatMap((i: MonthIdea) => i.picture?.photoId || [])).toEqual(['p2', 'p1']);
  });

  it('gives the maker the photos a photo post used last too', async () => {
    const { service, photos, photoPosts } = makeService();
    photoPosts.photosInCalendar.mockResolvedValue([{ path: 'a.jpg', sum: 'a' }, { path: 'b.jpg', sum: 'b' }, { path: 'a-again.jpg', sum: 'a' }]);
    photos.among.mockResolvedValue([['p3'], []]);
    await service.runWriting('org-1', claimed, factsFromProfile(FIELDS as never), 'warm', ['facebook'], [], new DemoMonthMaker());
    expect(photoPosts.photosInCalendar).toHaveBeenCalledWith('org-1', 10);
    expect(photos.among).toHaveBeenCalledWith('org-1', ['a-again.jpg', 'b.jpg']);
    expect(photos.forMonth).toHaveBeenCalledWith('org-1', ['p3']);
  });

  it('writes on when the photos in photo posts can’t be read', async () => {
    for (const broken of ['photosInCalendar', 'among'] as const) {
      const { service, repo, photos, photoPosts } = makeService();
      const down = async () => { throw new Error('gone'); };
      if (broken === 'among') photos.among.mockImplementation(down);
      else photoPosts.photosInCalendar.mockImplementation(down);
      await service.runWriting('org-1', claimed, factsFromProfile(FIELDS as never), 'warm', ['facebook'], [], new DemoMonthMaker());
      expect(photos.forMonth, broken).toHaveBeenCalledWith('org-1', []);
      expect(repo.finishMonth, broken).toHaveBeenCalledOnce();
    }
  });

  it('writes on when the UK dates can’t be read', async () => {
    const { service, repo, seasonal } = makeService();
    seasonal.factsForMonth.mockRejectedValue(new Error('no dates'));
    await service.runWriting('org-1', claimed, FACTS, 'warm', ['facebook', 'instagram'], [], { name: 'anthropic', make: async () => made() });
    expect(repo.finishMonth).toHaveBeenCalledOnce();
  });

  it('says why in our own words when it fails, and logs what it cost', async () => {
    const { service, repo, usages } = makeService();
    const failing = (error: Error) => service.runWriting('org-1', claimed, FACTS, 'warm', ['facebook', 'instagram'], [], { name: 'anthropic', make: async () => { throw error; } });
    await failing(new MonthMakerError('The AI service is busy. Please try again in a few minutes.', [usage], [], 0.12));
    expect(repo.failMonth).toHaveBeenLastCalledWith('org-1', 'm1', NOW, 'The AI service is busy. Please try again in a few minutes.');
    expect(usages.logCall).toHaveBeenCalledOnce();
    expect(usages.logDataCall).toHaveBeenCalledWith('org-1', 'month', expect.objectContaining({ costUsd: 0.12 }));
    await failing(new Error('connect ECONNREFUSED db:5432'));
    expect(repo.failMonth).toHaveBeenLastCalledWith('org-1', 'm1', NOW, expect.stringMatching(/^Something went wrong/));
    // a month with no posts left in it is no month
    await service.runWriting('org-1', claimed, FACTS, 'warm', ['facebook', 'instagram'], [], { name: 'anthropic', make: async () => made({ ideas: [] }) });
    expect(repo.failMonth).toHaveBeenLastCalledWith('org-1', 'm1', NOW, expect.stringContaining('sure about'));
    expect(repo.finishMonth).not.toHaveBeenCalled();
  });
});

describe('showing a month', () => {
  it('puts each post under its idea, with what the owner should look at first', async () => {
    const plan = month({
      ideas: [idea({ advice: 'How to keep bread', added: ['Rye keeps longest.'] }), idea({ id: 'i02', day: 3, shape: 'notice', picture: { words: 'Six are £24', points: ['£4.50 each'], ordered: false, art: '', photoId: '' } })],
      held: [{ what: 'The January offer', needs: 'What is its last day?' }],
      questions: ['When are you closed?'],
    });
    const { service, captions } = makeService([row({ plan, doubts: [{ key: 'i01:facebook', problem: 'unsupported: "free delivery". The facts only name collection.' }, { key: 'i01', problem: 'Is that right?' }, { key: 'i02:facebook', problem: 'Old price?' }, { key: 'month', problem: 'Nobody checked it' }] })]);
    captions.show.mockResolvedValue({
      captions: [
        { id: 'd1', monthIdea: 'i01', platform: 'facebook', graphic: {}, editedAt: null, text: 'Cut side down.' },
        { id: 'd2', monthIdea: 'i02', platform: 'facebook', graphic: {}, editedAt: NOW, text: 'New price. A loaf is £4.50.\nSix for £24.' },
      ],
      status: 'READY', errorMessage: null, demo: false, minLeadMs: 1,
    });
    const { month: shown } = await service.getMonth('org-1');
    expect(shown).toMatchObject({ lastDay: '2027-02-07', held: plan.held, questions: plan.questions, doubts: ['Nobody checked it'] });
    expect(shown?.ideas.map((i) => [i.id, i.date, i.prices, i.dates, i.advice, i.added, i.doubts, i.posts.map((p: any) => [p.id, p.doubts])])).toEqual([
      ['i01', '2027-01-12', [], [], 'How to keep bread', ['Rye keeps longest.'], ['Is that right?'], [['d1', ['We couldn’t find this in your profile: "free delivery". The facts only name collection.']]]],
      // the owner has written that one again since
      ['i02', '2027-01-14', ['A loaf is £4.50.', 'Six for £24.'], ['Keep a loaf'], '', [], [], [['d2', []]]],
    ]);
  });

  it('lists every line with a price or a date once, whichever channel says it', async () => {
    const plan = month({ ideas: [idea({ platforms: ['facebook', 'instagram'] as never })] });
    const { service, captions } = makeService([row({ plan })]);
    captions.show.mockResolvedValue({
      captions: [
        { id: 'd1', monthIdea: 'i01', platform: 'facebook', graphic: {}, editedAt: null, text: 'A bun is 50p.\nHalf price after 4pm, until 14 January. We may be busy.' },
        { id: 'd2', monthIdea: 'i01', platform: 'instagram', graphic: {}, editedAt: null, text: 'Buns: 50p each. 10% off for students.\nOrder by the 9th.' },
      ],
      status: 'READY', errorMessage: null, demo: false, minLeadMs: 1,
    });
    const { month: shown } = await service.getMonth('org-1');
    expect(shown?.ideas[0].prices).toEqual(['A bun is 50p.', 'Half price after 4pm, until 14 January.', '10% off for students.']);
    expect(shown?.ideas[0].dates).toEqual(['Half price after 4pm, until 14 January.', 'Order by the 9th.']);
  });

  it('lists the same price twice when it is for something else', async () => {
    const plan = month({ ideas: [idea({ picture: { words: 'Six rolls, £4.50', points: ['Loaves £4.50'], ordered: false, art: '', photoId: '' } })] });
    const { service, captions } = makeService([row({ plan })]);
    captions.show.mockResolvedValue({
      captions: [{ id: 'd1', monthIdea: 'i01', platform: 'facebook', graphic: {}, editedAt: null, text: 'One of our loaves is £4.50.' }],
      status: 'READY', errorMessage: null, demo: false, minLeadMs: 1,
    });
    expect((await service.getMonth('org-1')).month?.ideas[0].prices).toEqual(['One of our loaves is £4.50.', 'Six rolls, £4.50']);
  });

  it('forgets what our picture said once the owner’s photo is on every post still going out', async () => {
    const plan = month({ ideas: [idea({ picture: { words: 'Six rolls, £4.50', points: [], ordered: false, art: '', photoId: '' } })] });
    const s = makeService([row({ plan, doubts: [{ key: 'i01:picture', problem: 'Old price on it?' }, { key: 'i01', problem: 'Is that right?' }] })]);
    const post = (id: string, over = {}) => ({ id, monthIdea: 'i01', platform: 'facebook', graphic: { ownPhoto: true }, editedAt: null, text: 'Pop in.', status: 'PENDING_APPROVAL', ...over });
    const shown = async (...captions: unknown[]) => {
      s.captions.show.mockResolvedValue({ captions, status: 'READY', errorMessage: null, demo: false, minLeadMs: 1 });
      const { prices, doubts } = (await s.service.getMonth('org-1')).month!.ideas[0];
      return [prices, doubts];
    };
    expect(await shown(post('d1'), post('d2', { graphic: { ownPhoto: false }, status: 'REJECTED' }))).toEqual([[], ['Is that right?']]);
    // one channel still has our picture
    expect(await shown(post('d1'), post('d2', { graphic: { ownPhoto: false } }))).toEqual([['Six rolls, £4.50'], ['Old price on it?', 'Is that right?']]);
  });

  it('knows two things apart by what they are, not by the word “cost”, and lists a notice’s dates beside its title', async () => {
    const plan = month({ ideas: [idea({ shape: 'notice', title: 'January opening hours', picture: { words: 'Cakes cost £4.50.', points: ['Soup is £3.'], ordered: false, art: '', photoId: '' } })] });
    const { service, captions } = makeService([row({ plan })]);
    captions.show.mockResolvedValue({
      captions: [{ id: 'd1', monthIdea: 'i01', platform: 'facebook', editedAt: null, text: 'Loaves cost £4.50. A pie costs £3. We close on 14 January.', graphic: { ownPhoto: false }, status: 'PENDING_APPROVAL' }],
      status: 'READY', errorMessage: null, demo: false, minLeadMs: 1,
    });
    const shown = (await service.getMonth('org-1')).month?.ideas[0];
    expect(shown?.prices).toEqual(['Loaves cost £4.50.', 'A pie costs £3.', 'Cakes cost £4.50.', 'Soup is £3.']);
    expect(shown?.dates).toEqual(['January opening hours', 'We close on 14 January.']);
  });

  it('counts the posts it left out, not what was wrong with them', async () => {
    const { service, repo } = makeService();
    const dropped = ['i01:facebook', 'i01:facebook', 'i02:picture', 'i03:video', 'month'].map((key) => ({ key, problem: 'x', hard: true }));
    const maker = { name: 'anthropic', make: vi.fn(async () => ({ ...made(), dropped, extraCostUsd: 0 })) };
    await service.runWriting('org-1', claimed, FACTS, '', ['facebook'], [], maker as never);
    expect(repo.finishMonth.mock.calls[0][3]).toMatchObject({ droppedCount: 2 });
    // a video takes its post on every channel with it
    const video = { key: 'i03:video', problem: 'x', hard: true, posts: ['i03:facebook', 'i03:x'] };
    maker.make.mockResolvedValueOnce({ ...made(), dropped: [...dropped, video, { ...video, key: 'i03:facebook', posts: undefined }], extraCostUsd: 0 } as never);
    await service.runWriting('org-1', claimed, FACTS, '', ['facebook', 'x'], [], maker as never);
    expect(repo.finishMonth.mock.calls[1][3]).toMatchObject({ droppedCount: 4 });
  });

  it('shows a video, and only a video, where one is asked for', async () => {
    const { service, captions } = makeService();
    expect((await service.getVideo('org-1', 'd1'))?.mime).toBe('video/mp4');
    expect(captions.getGraphic).toHaveBeenCalledWith('org-1', 'd1', false);
    captions.getGraphic.mockResolvedValueOnce({ image: Buffer.from('png'), mime: 'image/png' });
    await expect(service.getVideo('org-1', 'd1')).rejects.toMatchObject({ status: 404 });
    // still being made: the screen asks again
    captions.getGraphic.mockRejectedValueOnce(new VideoNotReady());
    expect(await service.getVideo('org-1', 'd1')).toBeNull();
    captions.getGraphic.mockRejectedValueOnce(new Error('no ffmpeg'));
    await expect(service.getVideo('org-1', 'd1')).rejects.toThrow('no ffmpeg');
    captions.getGraphic.mockClear();
    vi.stubEnv('OURS_MONTH', undefined);
    await expect(service.getVideo('org-1', 'd1')).rejects.toMatchObject({ status: 404 });
    expect(captions.getGraphic).not.toHaveBeenCalled();
  });
});

describe('a month’s pictures and videos', () => {
  const scenes = [{ seconds: 3, words: 'Hard crust?', points: [], ordered: false, art: '', photoId: '' }];
  const video = (id: string) => idea({ id, format: 'video', picture: undefined, scenes });
  const makeMedia = (ideas: MonthIdea[]) => {
    const repo = { getMonth: vi.fn(async (orgId: string) => (orgId === 'org-1' ? row({ plan: month({ ideas }) }) : null)) };
    const profile = { fields: FIELDS, updatedAt: NOW };
    const photos = new Map<string, { version: string; madeWithAi: boolean; read: () => Promise<Buffer> }>();
    const chosen = async (_org: string, ids: string[]) => ids.flatMap((id) => (photos.has(id) ? [{ id, ...photos.get(id)! }] : []));
    const media = new MonthMediaService(repo as never, { getProfile: async () => ({ profile }) } as never, { getKit: async () => null } as never, { chosen } as never);
    const render = (monthIdea: string, still = false, orgId = 'org-1', platform = 'facebook') => media.render(orgId, { weekId: 'm1', monthIdea, platform }, still);
    return { render, profile, photos, media };
  };

  it('draws a picture in the channel’s own size, and nothing for words alone or another business', async () => {
    const { render } = makeMedia([idea(), idea({ id: 'i02', format: 'text' })]);
    const picture = await render('i01');
    expect(picture).toMatchObject({ mime: 'image/png', drawnFrom: { profile: NOW, brandKit: null } });
    expect(picture!.image.subarray(1, 4).toString()).toBe('PNG');
    expect(await render('i02')).toBeNull();
    expect(await render('i09')).toBeNull();
    expect(await render('i01', false, 'org-2')).toBeNull();
  });

  it('says which day a free trial can approve to, in the month’s own time zone', async () => {
    const { media } = makeMedia([idea()]);
    expect(await media.trialApprovesTo('org-1', 'm1')).toEqual({ day: '2027-01-17', timezone: 'Europe/London' });
    expect(await media.trialApprovesTo('org-2', 'm1')).toBeNull();
  });

  it('uses the owner’s photos, says so when AI touched one up, and does without one that is gone', async () => {
    const withPhoto = (id: string, words: string) => idea({ id, picture: { words, points: [], ordered: false, art: '', photoId: 'p1' } });
    const { render, photos, media } = makeMedia([withPhoto('i01', ''), idea({ id: 'i02' }), { ...video('i03'), scenes: [{ ...scenes[0], photoId: 'p1' }] }]);
    const green = await sharp({ create: { width: 800, height: 1000, channels: 3, background: '#228833' } }).jpeg().toBuffer();
    photos.set('p1', { version: '/a.jpg', madeWithAi: true, read: async () => green });
    // the version of the photos one idea is made with now
    const stamps = async (id: string) => new Map([[id, (await media.photoStamps('org-1', 'm1')).get(id)]]);
    const middle = async (image: Buffer) => [...(await sharp(image).extract({ left: 500, top: 500, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];

    const picture = (await render('i01'))!;
    expect((await middle(picture.image))[1]).toBeGreaterThan(120);
    const before = picture.drawnFrom.photos.get('i01');
    expect(picture).toMatchObject({ madeWithAi: true, drawnFrom: { photos: await stamps('i01') } });
    expect(await render('i02')).toMatchObject({ madeWithAi: false, drawnFrom: { photos: new Map([['i02', '']]) } });
    await render('i03');
    // a touch-up since is another version, and another video
    photos.set('p1', { version: '/b.jpg', madeWithAi: false, read: async () => green });
    expect(await render('i03')).toMatchObject({ madeWithAi: false });
    expect(makeVideo).toHaveBeenCalledTimes(2);
    const now = await media.photoStamps('org-1', 'm1');
    expect(now.get('i01')).not.toBe(before);
    expect([now.get('i02'), now.get('i03')]).toEqual(['', now.get('i01')]);

    // still there, but it can't be read: never something else in its place
    photos.set('p1', { version: '/b.jpg', madeWithAi: false, read: async () => { throw new Error('storage down'); } });
    await expect(render('i01')).rejects.toThrow('storage down');
    photos.clear();
    expect(await render('i01')).toMatchObject({ mime: 'image/png', madeWithAi: false, drawnFrom: { photos: await stamps('i01') } });
    expect((await stamps('i01')).get('i01')).not.toBe(now.get('i01'));
  });

  it('gives a post made with many photos a version an approval can send back', async () => {
    const { media, photos } = makeMedia([{ ...video('i01'), scenes: Array.from({ length: 7 }, (_, i) => ({ ...scenes[0], photoId: `p${i}` })) }]);
    for (let i = 0; i < 7; i++) photos.set(`p${i}`, { version: `https://app.example.com/uploads/2026/12/23/${'a'.repeat(32)}${i}.jpeg`, madeWithAi: false, read: async () => Buffer.alloc(0) });
    const version = captionVersion({ updatedAt: NOW, monthIdea: 'i01' }, { profile: NOW, brandKit: NOW, photos: await media.photoStamps('org-1', 'm1') });
    expect(version.split('~')).toHaveLength(4);
    const seen = { id: 'd1', version };
    expect(validateSync(plainToInstance(ApproveCaptionDto, { integrationId: 'c1', version, batch: [seen, seen] }))).toEqual([]);
  });

  it('makes a video once for all its channels, and again when the profile has changed', async () => {
    const { render, profile } = makeMedia([video('i01')]);
    expect(await render('i01', true)).toMatchObject({ mime: 'image/png' });
    expect(makeVideo).not.toHaveBeenCalled();
    expect(await Promise.all([render('i01'), render('i01', false, 'org-1', 'instagram')])).toMatchObject([{ mime: 'video/mp4' }, { mime: 'video/mp4' }]);
    expect(makeVideo).toHaveBeenCalledOnce();
    profile.updatedAt = new Date('2027-01-07');
    await render('i01');
    expect(makeVideo).toHaveBeenCalledTimes(2);
  });

  it('stops waiting for a slow video before the request would end, and keeps it for the next one', async () => {
    const { render } = makeMedia([video('i01')]);
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(NOW);
    let finish: (video: Buffer) => void = () => undefined;
    makeVideo.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const late = expect(render('i01')).rejects.toBeInstanceOf(VideoNotReady);
    await vi.advanceTimersByTimeAsync(41_000);
    await late;
    const next = render('i01');
    await vi.advanceTimersByTimeAsync(1);
    finish(Buffer.from('slow'));
    expect((await next)!.image.toString()).toBe('slow');
    expect(makeVideo).toHaveBeenCalledOnce();
  });

  it('never makes two at once, and tries again after a failure', async () => {
    const { render } = makeMedia([video('i01'), video('i02')]);
    let running = 0;
    let most = 0;
    makeVideo.mockImplementation(async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return Buffer.from('mp4');
    });
    makeVideo.mockRejectedValueOnce(new Error('no ffmpeg'));
    const [first, second] = await Promise.allSettled([render('i01'), render('i02')]);
    expect([first.status, second.status]).toEqual(['rejected', 'fulfilled']);
    expect(await render('i01')).toMatchObject({ mime: 'video/mp4' });
    expect([most, makeVideo.mock.calls.length]).toEqual([1, 3]);
  });
});

describe('what the owner tells us since', () => {
  const caption = (over: Record<string, unknown> = {}) => ({
    id: 'd1', platform: 'facebook', monthIdea: 'i01', status: 'PENDING_APPROVAL', text: 'Cut side down on the board.', theme: '', scheduledFor: new Date('2027-01-12T12:15:00Z'),
    calendar: null, postId: null, editedAt: null, approvedAt: null, graphic: {}, ...over,
  });
  const queued = (over: Record<string, unknown> = {}) => ({ state: 'QUEUE', deleted: false, edited: false, text: '', publishDate: new Date('2027-01-12T12:15:00Z'), ...over });
  const approved = (over: Record<string, unknown> = {}, calendar = queued()) => caption({ status: 'APPROVED', postId: 'p1', calendar, ...over });
  const showing = (captions: ReturnType<typeof makeService>['captions'], ...posts: unknown[]) =>
    captions.show.mockImplementation(async (_org: string, week: any) => ({
      captions: posts.filter((p: any) => (p.weekId || 'm1') === week.id), status: week.status, errorMessage: null, demo: false, minLeadMs: 1,
    }));
  const output = (over: Record<string, unknown> = {}) => ({ idea: null, needs: '', forUs: false, clashes: [], doubts: [], usages: [usage], checkUsages: [], ...over });
  const working = (over: Record<string, unknown> = {}) => row({ newsStartedAt: NOW, news: [news({ status: 'WRITING' })], ...over }) as never;
  const clash = (key: string, over: Record<string, unknown> = {}) => ({ key, why: 'You’re closed that day.', ...over });
  const checked = { checkedAt: NOW.toISOString(), forUs: false };
  const slot = { day: 0, time: 'morning' } as const;
  // when a queued post goes out
  const DUE = '2027-01-12T12:15:00.000Z';

  it('finds the first time a new post can still go out', () => {
    const at = (now: string) => earliestSlot('org-1', '2027-01-11', 'Europe/London', new Date(now));
    // the owner needs an hour to look at it before it goes out
    const midday = dayjs.utc(`2027-01-13T${timesFor('org-1').find((t) => t.key === 'midday')!.time}`);
    expect(at('2027-01-06T10:00:00Z')).toEqual({ day: 0, time: 'morning' });
    expect(at(midday.subtract(61, 'minute').toISOString())).toEqual({ day: 2, time: 'midday' });
    // too late to be looked at first
    expect(at(midday.subtract(60, 'minute').toISOString())).toEqual({ day: 2, time: 'teatime' });
    expect(at('2027-01-13T23:30:00Z')).toEqual({ day: 3, time: 'morning' });
    expect(at('2027-02-07T21:00:00Z')).toBeNull();
    // after the clocks have gone forward
    expect(earliestSlot('org-1', '2027-03-15', 'Europe/London', new Date('2027-03-31T23:30:00Z'))).toEqual({ day: 17, time: 'morning' });
  });

  it('takes it only for the business on screen, a written month that isn’t over, and one thing at a time', async () => {
    const tell = (s: ReturnType<typeof makeService>, org = 'org-1') => s.service.addNews('org-1', org, 'm1', 'We’re closed on Thursday');
    vi.stubEnv('OURS_MONTH', undefined);
    await expect(tell(makeService([row()]))).rejects.toMatchObject({ status: 404 });
    vi.stubEnv('OURS_MONTH', 'true');
    await expect(tell(makeService([row()]), 'org-2')).rejects.toMatchObject({ status: 409 });
    await expect(tell(makeService())).rejects.toMatchObject({ status: 404 });
    await expect(tell(makeService([row({ status: 'WRITING' })]))).rejects.toMatchObject({ status: 404 });
    await expect(tell(makeService([row({ monthStart: '2026-11-30' })]))).rejects.toThrow('This month is over');
    await expect(tell(makeService([row({ news: Array(12).fill(news()) })]))).rejects.toThrow('all the news one month can take');
    const busy = makeService([row()]);
    busy.repo.startNews.mockResolvedValueOnce(null);
    await expect(tell(busy)).rejects.toThrow('still working on the last thing');
    const s = makeService([row()]);
    vi.spyOn(s.service, 'runNews').mockResolvedValue(undefined);
    await tell(s);
    expect(s.repo.startNews).toHaveBeenCalledWith('org-1', 'm1', NOW, 'We’re closed on Thursday', undefined);
    expect(s.service.runNews).toHaveBeenCalledWith('org-1', [expect.objectContaining({ newsStartedAt: NOW })], slot, expect.any(Array), expect.any(String));
  });

  it('starts nothing when what they told us can’t be read', async () => {
    const s = makeService([row()]);
    s.learned.forPosts.mockRejectedValue(new Error('database away'));
    await expect(s.service.addNews('org-1', 'org-1', 'm1', 'Hm')).rejects.toThrow('database away');
    expect(s.repo.startNews).not.toHaveBeenCalled();
    const none = makeService();
    none.learned.forPosts.mockRejectedValue(new Error('database away'));
    await expect(none.service.startWriting('org-1', 'org-1')).rejects.toThrow('database away');
    expect(none.repo.claimMonth).not.toHaveBeenCalled();
  });

  it('goes to the month going out now, and is checked against the next one too', async () => {
    const both = () => [row({ id: 'm2', monthStart: '2027-01-11' }), row({ id: 'm1', monthStart: '2026-12-14' })];
    const s = makeService(both());
    vi.spyOn(s.service, 'runNews').mockResolvedValue(undefined);
    await expect(s.service.addNews('org-1', 'org-1', 'm2', 'Hm')).rejects.toThrow('the month that’s going out now');
    s.repo.startNews.mockResolvedValueOnce({ id: 'm1' });
    await s.service.addNews('org-1', 'org-1', 'm1', 'Hm');
    expect(vi.mocked(s.service.runNews).mock.calls[0][1].map((m) => m.id)).toEqual(['m1', 'm2']);
    // a closure that is over by now isn't news to the days that are left
    expect(s.learned.forPosts).toHaveBeenCalledWith('org-1', expect.any(Array), '2027-01-10', '2027-01-06');
    const writing = makeService([row({ id: 'm2', status: 'WRITING' }), both()[1]]);
    await expect(writing.service.addNews('org-1', 'org-1', 'm1', 'Hm')).rejects.toThrow('writing your next month');

    // the screen shows the latest, and the other when it's asked for
    const shown = await s.service.getMonth('org-1');
    expect([shown.month!.id, shown.month!.canAddNews, shown.others]).toEqual(['m2', false, [{ id: 'm1', monthStart: '2026-12-14', lastDay: '2027-01-10', writing: false, checking: false }]]);
    const now = await s.service.getMonth('org-1', 'm1');
    expect([now.month!.id, now.month!.canAddNews, now.others.map((m) => m.id)]).toEqual(['m1', true, ['m2']]);
    expect((await writing.service.getMonth('org-1', 'm1')).others).toEqual([expect.objectContaining({ id: 'm2', writing: true })]);
    const checking = makeService([both()[0], { ...both()[1], newsStartedAt: NOW, news: [news({ status: 'WRITING' })] }]);
    expect((await checking.service.getMonth('org-1')).others).toEqual([expect.objectContaining({ id: 'm1', writing: false, checking: true })]);
    // never one that isn't theirs, or that is over
    expect((await s.service.getMonth('org-1', 'someone-elses')).month!.id).toBe('m2');
  });

  it('finds what is wrong in the next month, and says so on both screens', async () => {
    const first = working({ id: 'm1', monthStart: '2026-12-14' });
    const next = row({ id: 'm2', monthStart: '2027-01-11' });
    const s = makeService([next, first]);
    showing(s.captions, caption({ weekId: 'm1' }), approved({ id: 'd2', weekId: 'm2' }));
    const addNews = vi.fn(async (_: any) => output({ clashes: [clash('2027-01-11.i01:facebook')] }));
    await s.service.runNews('org-1', [first, next] as never, slot, FACTS as never, 'warm', { addNews } as never);
    // one plan, counted from the first month's Monday, with no two ideas alike
    expect(addNews.mock.calls[0][0].month.ideas.map((i: any) => [i.id, i.day])).toEqual([['i01', 29], ['2027-01-11.i01', 29]]);
    expect(s.captions.takeOffCalendar.mock.calls).toEqual([['org-1', 'd2']]);
    const [told] = s.repo.finishNews.mock.calls[0][3];
    expect(told.clashes).toEqual([clash('i01:facebook', { monthStart: '2027-01-11', off: true, goesOut: DUE })]);

    const after = makeService([next, { ...(first as any), newsStartedAt: null, news: [told] }]);
    showing(after.captions, caption({ weekId: 'm1' }), approved({ id: 'd2', weekId: 'm2' }, queued({ state: 'DRAFT' })));
    expect((await after.service.getMonth('org-1', 'm2')).month!.ideas[0].posts[0].madeWrong).toEqual(['You’re closed that day.']);
    const now = (await after.service.getMonth('org-1', 'm1')).month!;
    expect(now.ideas[0].posts[0].madeWrong).toEqual([]);
    expect(now.newsChanged).toEqual([
      { monthId: 'm2', id: 'i01', title: 'Keep a loaf', date: '2027-01-12', why: ['You’re closed that day.'], gone: false, kept: false, off: true, goingOut: false },
    ]);
  });

  it('gives the maker their words with the day they said them, and the posts as they stand now', async () => {
    const plan = month({ ideas: [
      idea({ posts: [{ platform: 'facebook', text: 'Old words', factIds: [] }, { platform: 'instagram', text: 'Turned down', factIds: [] }], platforms: ['facebook', 'instagram'] }),
      idea({ id: 'i02', day: 3, title: 'Gone out' }), idea({ id: 'i03', day: 4, title: 'Said no' }),
    ] });
    const { service, repo, captions } = makeService();
    showing(
      captions,
      approved({}, queued({ edited: true, text: 'New words', publishDate: new Date('2027-01-15T00:30:00Z') })),
      caption({ id: 'd2', platform: 'instagram', status: 'REJECTED' }),
      approved({ id: 'd3', monthIdea: 'i02' }, queued({ state: 'PUBLISHED' })),
      caption({ id: 'd4', monthIdea: 'i03', status: 'REJECTED' })
    );
    const addNews = vi.fn(async (_: any) => output({ needs: 'Until what time?' }));
    await service.runNews('org-1', [working({ plan })], slot, FACTS as never, 'warm', { addNews } as never);
    const told = addNews.mock.calls[0][0];
    expect(told.month.ideas).toMatchObject([
      { id: 'i01', day: 4, posts: [{ platform: 'facebook', text: 'New words', goesOut: 'Friday 15 January 2027, 00:30' }] },
    ]);
    expect(told.recentTitles).toEqual(['Gone out', 'Said no']);
    expect(told.news).toEqual({ id: 'news.2027-01-11.n01', field: 'news', label: 'Your news', value: 'Written by the owner on Wednesday 6 January 2027: We’re closed on Thursday', trueFrom: '2027-01-06' });
    expect(told.facts).toEqual([...FACTS, told.news]);
    expect(told.platforms).toEqual(['facebook', 'instagram']);
    // nothing to add to the plan, and nothing to post
    const saved = [news({ needs: 'Until what time?', ...checked })];
    expect(repo.saveNews).toHaveBeenCalledWith('org-1', 'm1', NOW, { news: saved, drafts: [], wrongIds: [] });
    expect(repo.finishNews).toHaveBeenCalledWith('org-1', 'm1', NOW, saved);
  });

  it('gives each channel its own day, on the right side of a change of the clocks', async () => {
    const { service, captions } = makeService();
    const plan = month({ ideas: [idea({ day: 17, platforms: ['facebook', 'instagram'], posts: ['facebook', 'instagram'].map((platform) => ({ platform, text: 'Hi', factIds: [] })) as never })] });
    showing(
      captions,
      approved({}, queued({ publishDate: new Date('2027-04-01T11:15:00Z') })),
      approved({ id: 'd2', platform: 'instagram' }, queued({ publishDate: new Date('2027-04-03T08:00:00Z') }))
    );
    const addNews = vi.fn(async (_: any) => output());
    await service.runNews('org-1', [working({ plan, monthStart: '2027-03-15' })], slot, FACTS as never, 'warm', { addNews } as never);
    const [shown] = addNews.mock.calls[0][0].month.ideas;
    expect([shown.day, ...shown.posts.map((p: any) => p.goesOut)]).toEqual([17, 'Thursday 1 April 2027, 12:15', 'Saturday 3 April 2027, 09:00']);
  });

  it('saves the new post for a yes, and takes only approved posts it makes wrong off the calendar', async () => {
    const plan = month({ ideas: [idea(), idea({ id: 'i02', day: 3 })] });
    const { service, repo, captions, usages } = makeService();
    showing(captions, approved(), caption({ id: 'd2', monthIdea: 'i02' }));
    const own = idea({ id: 'n01', day: 0, title: 'Closed Thursday', factIds: ['news.2027-01-11.n01'], posts: [{ platform: 'facebook', text: 'Closed Thursday.', factIds: ['news.2027-01-11.n01'] }] });
    const addNews = vi.fn(async () => output({ idea: own, clashes: ['i01:facebook', 'i02:facebook'].map((key) => clash(key)), doubts: [{ key: 'n01', problem: 'Hm.', hard: false }] }));
    repo.saveNews.mockImplementationOnce(async () => {
      // the reasons are saved before anything comes off the calendar
      expect(captions.takeOffCalendar).not.toHaveBeenCalled();
      return true;
    });
    await service.runNews('org-1', [working({ plan, doubts: [{ key: 'month', problem: 'Old.', hard: false }] })], slot, FACTS as never, 'warm', { addNews } as never);
    const saved = repo.saveNews.mock.calls[0][3];
    expect(saved.news).toEqual([news({ ...checked, clashes: [clash('i01:facebook', { off: false, goesOut: DUE }), clash('i02:facebook')] })]);
    expect(saved.wrongIds).toEqual(['d1', 'd2']);
    expect(saved.plan.ideas.map((i: MonthIdea) => i.id)).toEqual(['n01', 'i01', 'i02']);
    expect(saved.doubts.map((d: any) => d.key)).toEqual(['month', 'n01']);
    expect(saved.drafts).toEqual([expect.objectContaining({ monthIdea: 'n01', platform: 'facebook', text: 'Closed Thursday.', facts: [expect.objectContaining({ field: 'news' })] })]);
    expect(captions.takeOffCalendar.mock.calls).toEqual([['org-1', 'd1']]);
    expect(repo.finishNews.mock.calls[0][3]).toEqual([news({ ...checked, clashes: [clash('i01:facebook', { off: true, goesOut: DUE }), clash('i02:facebook')] })]);
    expect(usages.logCall).toHaveBeenCalledOnce();
  });

  it('leaves alone what the owner has dealt with meanwhile, and sees what has gone out or been approved', async () => {
    const ids = ['i01', 'i02', 'i03', 'i04', 'i05', 'i06'];
    const { service, repo, captions } = makeService();
    const post = (n: number, over: Record<string, unknown> = {}, calendar = queued()) => approved({ id: `d${n}`, monthIdea: `i0${n}`, ...over }, calendar);
    const waiting = caption({ id: 'd6', monthIdea: 'i06' });
    showing(captions, ...[1, 2, 3, 4, 5].map((n) => post(n)), waiting);
    const addNews = vi.fn(async () => {
      showing(
        captions, post(1), post(2, {}, queued({ publishDate: new Date('2027-01-13T12:15:00Z') })), post(3, {}, queued({ edited: true, text: 'Reworded' })),
        post(4, {}, queued({ state: 'DRAFT' })), post(5, {}, queued({ state: 'PUBLISHED' })), waiting
      );
      return output({ clashes: ids.map((id) => clash(`${id}:facebook`)) });
    });
    // and the last is approved from another tab as the reasons are saved
    repo.saveNews.mockImplementationOnce(async () => (showing(captions, post(1), post(5, {}, queued({ state: 'PUBLISHED' })), post(6)), true));
    captions.takeOffCalendar.mockResolvedValueOnce(false);
    await service.runNews('org-1', [working({ plan: month({ ideas: ids.map((id) => idea({ id })) }) })], slot, FACTS as never, 'warm', { addNews } as never);
    expect(captions.takeOffCalendar.mock.calls).toEqual([['org-1', 'd1'], ['org-1', 'd6']]);
    expect(repo.finishNews.mock.calls[0][3][0].clashes).toEqual([
      clash('i01:facebook', { off: false, goesOut: DUE }),
      // moved, and reworded, before they could know: left there, and they are told
      clash('i02:facebook', { kept: true }), clash('i03:facebook', { kept: true }),
      clash('i05:facebook', { gone: true }), clash('i06:facebook', { off: true }),
    ]);
  });

  it('changes nothing on the calendar once it has been given up on, and keeps the reasons when that breaks off', async () => {
    const late = makeService();
    showing(late.captions, approved());
    late.repo.saveNews.mockResolvedValueOnce(false);
    const addNews = async () => output({ clashes: [clash('i01:facebook')] });
    await late.service.runNews('org-1', [working()], slot, FACTS as never, 'warm', { addNews } as never);
    expect(late.captions.takeOffCalendar).not.toHaveBeenCalled();
    expect(late.repo.finishNews).not.toHaveBeenCalled();

    const broken = makeService();
    showing(broken.captions, approved());
    broken.repo.saveNews.mockImplementationOnce(async () => (broken.captions.show.mockRejectedValue(new Error('database down')), true));
    await broken.service.runNews('org-1', [working()], slot, FACTS as never, 'warm', { addNews } as never);
    expect(broken.repo.finishNews.mock.calls[0][3]).toEqual([news({ ...checked, clashes: [clash('i01:facebook', { off: false, goesOut: DUE })] })]);
  });

  it('notes the words of one the owner had reworded in the calendar before', async () => {
    const { service, repo, captions } = makeService();
    showing(captions, approved({}, queued({ edited: true, text: 'Theirs' })));
    captions.takeOffCalendar.mockResolvedValueOnce(false);
    await service.runNews('org-1', [working()], slot, FACTS as never, 'warm', { addNews: async () => output({ clashes: [clash('i01:facebook')] }) } as never);
    expect(repo.finishNews.mock.calls[0][3][0].clashes).toEqual([clash('i01:facebook', { off: false, goesOut: DUE, words: 'Theirs' })]);
  });

  it('asks again about a waiting post reworded meanwhile, and tells later notes only what was finished', async () => {
    const { service, repo, captions } = makeService();
    showing(captions, caption());
    const addNews = vi.fn(async (_: any) => {
      showing(captions, caption({ text: 'A typo put right', editedAt: NOW }));
      return output({ clashes: [clash('i01:facebook')] });
    });
    const told = [
      news({ text: 'Mrs R is 91' , forUs: true }), news({ id: 'n02', status: 'FAILED', text: 'Lost' }), news({ id: 'n03', status: 'WRITING' }),
    ];
    await service.runNews('org-1', [working({ news: told })], slot, FACTS as never, 'warm', { addNews } as never);
    expect(repo.saveNews.mock.calls[0][3]).toMatchObject({ wrongIds: ['d1'] });
    const known = addNews.mock.calls[0][0].facts.filter((f: any) => f.field === 'news').map((f: any) => f.value);
    expect(known).toEqual([
      'Written by the owner on Wednesday 6 January 2027, for us alone, so never mentioned in a post: Mrs R is 91',
      'Written by the owner on Wednesday 6 January 2027: We’re closed on Thursday',
    ]);
  });

  it('keeps what came of their own news on the panel when a closure is checked after it', async () => {
    const told = [
      news({ needs: 'What’s the offer?', clashes: [clash('i01:facebook', { kept: true })] }),
      news({ id: 'n02', closure: 'closed:1', text: 'Closed on Friday', clashes: [clash('i02:facebook', { off: false })] }),
    ];
    const s = makeService([row({ plan: month({ ideas: [idea(), idea({ id: 'i02' })] }), news: told })]);
    showing(s.captions, approved(), approved({ id: 'd2', monthIdea: 'i02' }));
    const shown = (await s.service.getMonth('org-1')).month!;
    expect(shown.newsChanged.map((c) => c.id)).toEqual(['i01', 'i02']);
    expect(shown.news).toMatchObject([{ id: 'n02', closure: true }, { id: 'n01', closure: false, needs: 'What’s the offer?' }]);
  });

  it('says on the panel when the owner changed an approved one before they could know', async () => {
    const shownAs = async (post: unknown) => {
      const s = makeService([row({ news: [news({ clashes: [clash('i01:facebook', { kept: true })] })] })]);
      showing(s.captions, post);
      return (await s.service.getMonth('org-1')).month!;
    };
    const kept = await shownAs(approved());
    expect(kept.newsChanged).toMatchObject([{ id: 'i01', kept: true, goingOut: false, off: false }]);
    expect(kept.ideas[0].posts[0].madeWrong).toEqual([]);
    expect((await shownAs(approved({}, queued({ state: 'PUBLISHED' })))).newsChanged).toEqual([]);
  });

  it('waits with the next month until what they told us has been dealt with', async () => {
    const { service, repo } = makeService([row({ monthStart: '2026-12-14', newsStartedAt: NOW, news: [news({ status: 'WRITING' })] })]);
    await expect(service.startWriting('org-1', 'org-1')).rejects.toMatchObject({ status: 409 });
    expect(repo.claimMonth).not.toHaveBeenCalled();
  });

  it('says why a post is wrong until the owner has dealt with it', async () => {
    const shownAs = async (post: unknown, off?: boolean, goesOut?: string, words?: string) => {
      const s = makeService([row({ news: [news({ clashes: [{ key: 'i01:facebook', why: 'You’re closed.', ...(off === undefined ? {} : { off, goesOut, words }) }] })] })]);
      showing(s.captions, post);
      return (await s.service.getMonth('org-1')).month!.ideas[0].posts[0].madeWrong;
    };
    const why = ['You’re closed.'];
    expect(await shownAs(caption())).toEqual(why);
    expect(await shownAs(caption({ editedAt: new Date('2027-01-05T10:00:00Z') }))).toEqual(why);
    expect(await shownAs(caption({ editedAt: new Date('2027-01-07T10:00:00Z') }))).toEqual([]);
    // said yes to in their trial, before they were told and after
    expect(await shownAs(caption({ approvedAhead: '2027-01-05T10:00:00.000Z' }))).toEqual(why);
    expect(await shownAs(caption({ approvedAhead: '2027-01-07T10:00:00.000Z' }))).toEqual([]);
    // approved after they were told
    expect(await shownAs(approved())).toEqual([]);
    // taken off, then put back
    expect(await shownAs(approved({}, queued({ state: 'DRAFT' })), true)).toEqual(why);
    expect(await shownAs(approved(), true)).toEqual([]);
    // we couldn't take it off: said until it's changed there
    expect(await shownAs(approved(), false)).toEqual(why);
    expect(await shownAs(approved({}, queued({ edited: true })), false)).toEqual([]);
    // or moved
    expect(await shownAs(approved(), false, DUE)).toEqual(why);
    expect(await shownAs(approved({}, queued({ publishDate: new Date('2027-01-13T12:15:00Z') })), false, DUE)).toEqual([]);
    // reworded there before we told them, which was no answer to it
    const reworded = (text: string) => approved({}, queued({ edited: true, text }));
    expect(await shownAs(reworded('Theirs'), false, DUE, 'Theirs')).toEqual(why);
    expect(await shownAs(reworded('Theirs, put right'), false, DUE, 'Theirs')).toEqual([]);
    // it came off, but we broke off before noting it
    expect(await shownAs(approved({}, queued({ state: 'DRAFT' })), false)).toEqual(why);
  });

  it('isn’t checked against a picture the owner has put their own photo in place of', async () => {
    const { service, captions } = makeService([row()]);
    const addNews = vi.fn(async (_input: any) => output());
    const picture = async (ownPhoto: boolean) => {
      showing(captions, caption({ graphic: { ownPhoto } }));
      await service.runNews('org-1', [working()], slot, [], 'warm', { addNews } as never);
      return addNews.mock.lastCall![0].month.ideas[0].picture;
    };
    expect(await picture(false)).toMatchObject({ words: expect.any(String) });
    expect(await picture(true)).toBeNull();
  });

  it('shows a post said yes to in a trial as approved', async () => {
    const { service, captions } = makeService([row({})]);
    showing(captions, caption({ approvedAhead: '2027-01-07T10:00:00.000Z' }));
    expect((await service.getMonth('org-1')).month!.ideas[0].posts[0].status).toBe('APPROVED');
    showing(captions, caption({ askAgain: true }));
    expect((await service.getMonth('org-1')).month!.ideas[0].posts[0].status).toBe('PENDING_APPROVAL');
  });

  it('says so when it fails or is lost in a restart, and keeps the month', async () => {
    const { service, repo } = makeService();
    await service.runNews('org-1', [working()], slot, [], 'warm', { addNews: async () => { throw new Error('socket hang up'); } } as never);
    expect(repo.finishNews.mock.calls[0][3]).toEqual([expect.objectContaining({ status: 'FAILED', errorMessage: expect.stringContaining('tell us again') })]);
    const lost = makeService([row({ newsStartedAt: new Date(NOW.getTime() - 11 * 60 * 1000), news: [news(), news({ id: 'n02', status: 'WRITING' })] })]);
    await lost.service.getMonth('org-1');
    expect(lost.repo.finishNews.mock.calls[0][3].map((n: any) => n.status)).toEqual(['READY', 'FAILED']);
    // only while it still says what we read: it may be saved this very moment
    expect(lost.repo.finishNews.mock.calls[0][4]).toEqual([news(), news({ id: 'n02', status: 'WRITING' })]);
    expect(lost.repo.failMonth).not.toHaveBeenCalled();
    // saved, but still taking posts off the calendar
    const saved = makeService([row({ newsStartedAt: NOW, news: [news(), news({ id: 'n02' })] })]);
    expect((await saved.service.getMonth('org-1')).month!.news.map((n) => n.status)).toEqual(['WRITING', 'READY']);
  });

  it('is finished after a restart, also when nobody opens the page', async () => {
    // saved, but cut off before the posts it makes wrong were off the calendar
    const s = makeService([row({ newsStartedAt: new Date(NOW.getTime() - 11 * 60 * 1000), news: [news({ clashes: [clash('i01:facebook', { off: false })] })] })]);
    showing(s.captions, approved());
    s.repo.cutOff.mockResolvedValueOnce([{ organizationId: 'org-1' }]);
    await s.service.sweep();
    expect(s.repo.cutOff).toHaveBeenCalledWith(new Date(NOW.getTime() - 45 * 60 * 1000), new Date(NOW.getTime() - 10 * 60 * 1000));
    expect(s.captions.takeOffCalendar.mock.calls).toEqual([['org-1', 'd1']]);
    expect(s.repo.finishNews.mock.calls[0][3]).toEqual([news({ clashes: [clash('i01:facebook', { off: true })] })]);
    // nothing to finish, or the database is away
    await s.service.sweep();
    s.repo.cutOff.mockRejectedValueOnce(new Error('database down'));
    await expect(s.service.sweep()).resolves.toBeUndefined();
    expect(s.repo.finishNews).toHaveBeenCalledOnce();
  });

  it('never takes off again, after a restart, what the owner has put back, moved or reworded', async () => {
    const all = ['i01', 'i02', 'i03', 'i04', 'i05'];
    const cutOff = (clashes: MonthClash[]) => row({ plan: month({ ideas: all.map((id) => idea({ id })) }), newsStartedAt: new Date(NOW.getTime() - 11 * 60 * 1000), news: [news({ clashes })] });
    const s = makeService([cutOff([clash('i01:facebook', { off: true, goesOut: DUE }), clash('i02:facebook', { off: false, goesOut: DUE }), clash('i03:facebook', { off: false, goesOut: DUE }), clash('i04:facebook', { off: false, goesOut: DUE }), clash('i05:facebook', { off: false, goesOut: DUE, words: 'Theirs' })])]);
    showing(s.captions, approved(), approved({ id: 'd2', monthIdea: 'i02' }, queued({ publishDate: new Date('2027-01-13T12:15:00Z') })), approved({ id: 'd3', monthIdea: 'i03' }),
      approved({ id: 'd4', monthIdea: 'i04' }, queued({ edited: true, text: 'Put right' })), approved({ id: 'd5', monthIdea: 'i05' }, queued({ edited: true, text: 'Theirs' })));
    s.repo.cutOff.mockResolvedValueOnce([{ organizationId: 'org-1' }]);
    await s.service.sweep();
    expect(s.captions.takeOffCalendar.mock.calls).toEqual([['org-1', 'd3'], ['org-1', 'd5']]);
    const looked = [clash('i01:facebook', { off: true, goesOut: DUE }), clash('i02:facebook', { off: false, goesOut: DUE, kept: true }), clash('i03:facebook', { off: true, goesOut: DUE }),
      clash('i04:facebook', { off: false, goesOut: DUE, kept: true }), clash('i05:facebook', { off: true, goesOut: DUE, words: 'Theirs' })];
    // noted as it came off, and once more at the end
    expect(s.repo.saveNews).toHaveBeenCalledTimes(2);
    expect(s.repo.saveNews).toHaveBeenLastCalledWith('org-1', 'm1', expect.any(Date), { news: [news({ clashes: looked })], drafts: [], wrongIds: [] });
    expect(s.repo.finishNews.mock.calls[0][3]).toEqual([news({ clashes: looked })]);
  });

  it('finishes approvals a restart cut off, on every sweep', async () => {
    const s = makeService();
    await s.service.sweep();
    expect(s.captions.finishCutOff).toHaveBeenCalledExactlyOnceWith();
  });

  it('is known to the next month, as something already told', async () => {
    const { service } = makeService();
    const make = vi.fn(async (_: any) => made());
    const earlier = row({ monthStart: '2026-12-14', news: [news({ at: '2026-12-20T10:00:00Z' }), news({ id: 'n02', at: '2026-11-01T10:00:00Z' }),
      // what was for us alone, and what we never dealt with
      news({ id: 'n03', at: '2026-12-21T10:00:00Z', forUs: true }), news({ id: 'n04', at: '2026-12-21T10:00:00Z', status: 'FAILED' })] });
    await service.runWriting('org-1', claimed, FACTS as never, 'warm', ['facebook'], [earlier] as never, { name: 'anthropic', make } as never);
    const told = make.mock.calls[0][0].facts.filter((f: any) => f.field === 'news');
    expect(told).toEqual([expect.objectContaining({ id: 'news.2026-12-14.n01', value: expect.stringContaining('Sunday 20 December 2026: We’re closed') })]);
    expect(told[0].trueFrom).toBeUndefined();
  });

  it('keeps the last day a note holds, and never uses it after that', async () => {
    const { service, repo } = makeService();
    const addNews = vi.fn(async (_: any) => output({ trueUntil: '2027-01-15' }));
    // later news in the same month knows it too
    const offer = news({ text: '20% off this Friday', trueUntil: '2027-01-08' });
    await service.runNews('org-1', [working({ news: [offer, news({ id: 'n02', status: 'WRITING' })] })], slot, FACTS as never, 'warm', { addNews } as never);
    expect(addNews.mock.calls[0][0].facts).toContainEqual(expect.objectContaining({ id: 'news.2027-01-11.n01', trueUntil: '2027-01-08' }));
    expect(repo.saveNews.mock.calls[0][3].news).toEqual([offer, news({ id: 'n02', ...checked, trueUntil: '2027-01-15' })]);
    expect(repo.finishNews.mock.lastCall![3][1]).toMatchObject({ id: 'n02', trueUntil: '2027-01-15' });

    const make = vi.fn(async (_: any) => made());
    const at = '2026-12-20T10:00:00Z';
    const earlier = row({ monthStart: '2026-12-14', news: [
      news({ at, trueUntil: '2027-01-10' }), news({ id: 'n02', at, trueUntil: '2027-01-11' }), news({ id: 'n03', at, trueUntil: '' }), news({ id: 'n04', at }),
    ] });
    await service.runWriting('org-1', claimed, FACTS as never, 'warm', ['facebook'], [earlier] as never, { name: 'anthropic', make } as never);
    // over before the month starts, still on for its first day, and without an end
    const known = make.mock.calls[0][0].facts.filter((f: any) => f.field === 'news').map((f: any) => [f.id, f.trueUntil]);
    expect(known).toEqual([['news.2026-12-14.n02', '2027-01-11'], ['news.2026-12-14.n03', undefined], ['news.2026-12-14.n04', undefined]]);
  });

  it('tells the next month what last month’s approved posts said and when, once for each idea', async () => {
    const { service, captions } = makeService();
    const make = vi.fn(async (_: any) => made());
    const posts = [
      approved({ weekId: 'm0', text: 'Slice it, then freeze it.' }),
      approved({ weekId: 'm0', id: 'd2', platform: 'instagram', text: 'Slice it, then freeze it. 🍞' }),
      // reworded in the calendar, and gone out like that
      approved({ weekId: 'm0', id: 'd3', monthIdea: 'i02', text: 'Old words' }, queued({ state: 'PUBLISHED', edited: true, text: 'New words', publishDate: new Date('2027-01-08T23:30:00Z') })),
      // a video’s title says less than the words that went with it elsewhere
      approved({ weekId: 'm0', id: 'd9', monthIdea: 'i02', platform: 'youtube', text: 'Title' }),
      // followers never saw these
      caption({ weekId: 'm0', id: 'd4', monthIdea: 'i03', text: 'Still waiting' }),
      caption({ weekId: 'm0', id: 'd5', monthIdea: 'i04', status: 'REJECTED', text: 'Turned down' }),
      approved({ weekId: 'm0', id: 'd6', monthIdea: 'i05', text: 'Off the calendar' }, queued({ state: 'DRAFT' })),
      approved({ weekId: 'm0', id: 'd7', monthIdea: 'i06', text: 'Deleted there' }, queued({ deleted: true })),
      // the month before that one
      approved({ weekId: 'm-1', id: 'd8', text: 'Long ago' }),
    ];
    showing(captions, ...posts);
    const last = row({ id: 'm0', monthStart: '2026-12-14' });
    const write = (...earlier: unknown[]) => service.runWriting('org-1', claimed, FACTS as never, 'warm', ['facebook'], earlier as never, { name: 'anthropic', make } as never);
    // one that couldn't be written told nobody anything
    await write(row({ id: 'm9', status: 'FAILED', plan: null }), last, row({ id: 'm-1', monthStart: '2026-11-16' }));
    expect(make.mock.lastCall![0].recentPosts).toEqual(expect.arrayContaining([{ on: '2027-01-12', text: 'Slice it, then freeze it. 🍞' }, { on: '2027-01-08', text: 'New words' }]));
    expect(make.mock.lastCall![0].recentPosts).toHaveLength(2);
    expect(captions.show.mock.calls.map(([org, { id }]) => [org, id])).toEqual([['org-1', 'm0']]);
    await write();
    expect(make.mock.lastCall![0].recentPosts).toEqual([]);
    expect(captions.show).toHaveBeenCalledOnce();
  });
});

describe('what a customer has cost', () => {
  it('counts a call on a model whose price we don’t know as the dearest one we do', async () => {
    const calls = [{ inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, imageOutputTokens: 0 }];
    const repo = { spentUsd: vi.fn(async () => 1.5), unpriced: vi.fn(async () => calls) };
    expect(await new AiUsageService(repo as never).spentUsd('org-1', ['month'], NOW)).toBe(6.5);
    expect(repo.unpriced).toHaveBeenCalledWith('org-1', ['month'], NOW);
  });
});

describe('what photo posts ask', () => {
  const due = (day: string, over: Record<string, unknown> = {}) => ({ platform: 'facebook', scheduledFor: new Date(day), integrationId: null, approvedAhead: null, ...over });

  it('says when posts that aren’t on the calendar yet are due on their channels', async () => {
    const { service, repo } = makeService([row()]);
    const [first, instagram, ahead, approving] = [
      due('2027-01-12T12:15:00Z'), due('2027-01-13T12:15:00Z', { platform: 'instagram' }),
      due('2027-01-19T12:15:00Z', { approvedAhead: { channelId: 'fb-2' } }), due('2027-01-14T12:15:00Z', { integrationId: 'fb-2' }),
    ];
    repo.notOnCalendar.mockResolvedValue([first, instagram, ahead, approving]);
    const on = async (...channels: [string, string][]) => (await service.dueOn('org-1', channels.map(([id, identifier]) => ({ id, identifier })))).map((d) => d.toISOString().slice(8, 10));
    expect(await on(['fb', 'facebook'])).toEqual(['12']);
    expect(repo.notOnCalendar).toHaveBeenCalledWith('org-1', NOW);
    // the channel they said yes to, or are being approved on, and no other
    expect(await on(['fb-2', 'facebook'])).toEqual(['12', '19', '14']);
    expect(await on(['ig', 'instagram-standalone'], ['li', 'linkedin'])).toEqual(['13']);
    expect(await on(['test', 'sandbox'])).toEqual(['12', '13']);
    // a month nobody can approve holds no days
    vi.stubEnv('OURS_MONTH', undefined);
    expect(await on(['fb', 'facebook'])).toEqual([]);
  });

  it('says what the posts with a photo say, while they are out, on the calendar or still to come', async () => {
    const card = (photoId: string) => ({ words: '', points: [], ordered: false, art: '', photoId });
    const ideas = ['p1', 'p2', 'p3', 'p4'].map((photoId, i) => idea({ id: `i0${i + 1}`, picture: card(photoId) }));
    const { service, captions, photos } = makeService([row({ plan: month({ ideas }) }), row({ id: 'm0', status: 'FAILED', plan: null })]);
    const post = (n: number, over: Record<string, unknown> = {}) => ({
      id: `d${n}`, platform: 'facebook', monthIdea: `i0${n}`, status: 'PENDING_APPROVAL', text: `Post ${n}`, scheduledFor: new Date('2027-01-12T12:15:00Z'), calendar: null, graphic: { photo: null }, ...over,
    });
    const calendar = (over: Record<string, unknown>) => ({ status: 'APPROVED', calendar: { state: 'PUBLISHED', deleted: false, edited: false, text: '', publishDate: new Date('2027-01-05T12:15:00Z'), ...over } });
    photos.among.mockImplementation(async (_org, images) => images.map((image) => (image ? [String(image)] : [])));
    const words = async (...posts: unknown[]) => {
      captions.show.mockResolvedValue({ captions: posts, status: 'READY', errorMessage: null, demo: false, minLeadMs: 1 });
      return service.wordsWith('org-1', [...['p1', 'p2', 'p3', 'p4', 'own'].map((id) => Buffer.from(id)), null]);
    };
    expect(await words(post(1), post(1, { platform: 'instagram', text: 'Post 1, shorter' }), post(2, calendar({})), post(3, calendar({ state: 'DRAFT', edited: true, text: 'Reworded' })))).toEqual(
      [['Post 1', 'Post 1, shorter'], ['Post 2'], ['Reworded'], [], [], []]
    );
    // the owner's own choice goes out in place of the idea's
    expect(await words(post(4, { graphic: { photo: { id: 'own' } } }))).toEqual([[], [], [], [], ['Post 4'], []]);
    expect(photos.among).toHaveBeenCalledWith('org-1', expect.any(Array));
    photos.among.mockClear();
    // gone from their photos since: it went out all the same, and the idea's didn't
    expect(await words(post(1, { graphic: { photo: null, ownPhoto: true } }))).toEqual(Array(6).fill([]));
    // turned down, taken off the calendar, or its time passed without a yes
    expect(await words(post(1, { status: 'REJECTED' }), post(2, calendar({ deleted: true })), post(3, { scheduledFor: new Date('2027-01-05T12:15:00Z') }))).toEqual(Array(6).fill([]));
    expect(photos.among).not.toHaveBeenCalled();
  });
});

describe('MonthRepository', () => {
  const makeRepo = () => {
    const db = {
      oursMonth: { findMany: vi.fn(async (..._: any[]): Promise<any[]> => []),
        updateManyAndReturn: vi.fn(async (_: any): Promise<any[]> => []),
        create: vi.fn(async (_: any): Promise<any> => ({ id: 'm1' })),
        updateMany: vi.fn(async (_: any) => ({ count: 1 })),
        findFirst: vi.fn(async (_: any): Promise<any> => row({ news: [news()] })),
      },
      notifications: { findFirst: vi.fn(async (_: any): Promise<any> => null) },
      user: { findFirst: vi.fn(async (_: any): Promise<any> => ({ sendSuccessEmails: true })) },
      oursCaptionDraft: { updateMany: vi.fn(async (_: any) => ({ count: 1 })), createMany: vi.fn(async (_: any) => ({ count: 1 })), findMany: vi.fn(async (_: any): Promise<any[]> => []) },
    };
    const repo = new MonthRepository({ model: db } as never, { model: db } as never, { model: { $transaction: (run: (tx: typeof db) => unknown) => run(db) } } as never, { model: db } as never, { model: db } as never);
    return { repo, db };
  };
  const body = { writer: 'demo', plan: {}, doubts: [], droppedCount: 0, drafts: [{ platform: 'facebook', scheduledFor: NOW, theme: '', text: 'Hi', facts: [], graphicLayout: null, monthIdea: 'i01' }] };

  it('starts a month once, and a failed one again only so many times', async () => {
    const { repo, db } = makeRepo();
    expect(await repo.claimMonth('org-1', '2027-01-11', 'Europe/London', 3, NOW)).toEqual({ id: 'm1' });
    // goes from long ago don't count
    expect(db.oursMonth.updateMany.mock.calls[0][0]).toEqual({
      where: { organizationId: 'org-1', monthStart: '2027-01-11', status: 'FAILED', startedAt: { lt: NOW } },
      data: { attempts: 0 },
    });
    expect(db.oursMonth.updateManyAndReturn.mock.calls[0][0].where).toEqual({ organizationId: 'org-1', monthStart: '2027-01-11', status: 'FAILED', attempts: { lt: 3 } });
    // somebody else started it a moment ago
    db.oursMonth.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('taken', { code: 'P2002', clientVersion: '6' }));
    expect(await repo.claimMonth('org-1', '2027-01-11', 'Europe/London', 3, NOW)).toBeNull();
    db.oursMonth.create.mockRejectedValueOnce(new Error('database down'));
    await expect(repo.claimMonth('org-1', '2027-01-11', 'Europe/London', 3, NOW)).rejects.toThrow('database down');
  });

  it('finds the business’s own posts that aren’t on the calendar yet, without those turned down', async () => {
    const { repo, db } = makeRepo();
    await repo.notOnCalendar('org-1', NOW);
    expect(db.oursCaptionDraft.findMany.mock.calls[0][0].where).toEqual({
      organizationId: 'org-1', monthIdea: { not: null }, status: { not: 'REJECTED' }, postId: null, scheduledFor: { gt: NOW },
    });
  });

  it('saves posts only for the attempt that is still writing', async () => {
    const { repo, db } = makeRepo();
    expect(await repo.finishMonth('org-1', 'm1', NOW, body)).toBe(true);
    expect(db.oursMonth.updateMany.mock.calls[0][0].where).toEqual({ organizationId: 'org-1', id: 'm1', startedAt: NOW, status: 'WRITING' });
    expect(db.oursCaptionDraft.createMany.mock.calls[0][0].data[0]).toMatchObject({ organizationId: 'org-1', weekId: 'm1', status: 'PENDING_APPROVAL', monthIdea: 'i01' });
    db.oursMonth.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await repo.finishMonth('org-1', 'm1', NOW, body)).toBe(false);
    expect(db.oursCaptionDraft.createMany).toHaveBeenCalledOnce();
  });

  it('works on one piece of news at a time, and keeps the ones before it', async () => {
    const { repo, db } = makeRepo();
    const started = await repo.startNews('org-1', 'm1', NOW, 'Back open');
    expect(db.oursMonth.updateMany.mock.calls[0][0]).toEqual({ where: { organizationId: 'org-1', id: 'm1', status: 'READY', newsStartedAt: null }, data: { newsStartedAt: NOW } });
    expect((started!.news as any[]).map((n) => [n.id, n.text, n.status])).toEqual([['n01', 'We’re closed on Thursday', 'READY'], ['n02', 'Back open', 'WRITING']]);
    db.oursMonth.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await repo.startNews('org-1', 'm1', NOW, 'And again')).toBeNull();

    const mine = { organizationId: 'org-1', id: 'm1', newsStartedAt: NOW };
    const saved = { news: [], drafts: body.drafts, wrongIds: ['d1'] };
    expect(await repo.saveNews('org-1', 'm1', NOW, saved)).toBe(true);
    // still being worked on: only finishNews lets the next one start
    expect(db.oursMonth.updateMany.mock.calls.slice(-1)[0][0]).toEqual({ where: mine, data: { news: [] } });
    // a screen that hasn't shown why they are wrong has an old version
    expect(db.oursCaptionDraft.updateMany.mock.calls[0][0]).toEqual({
      where: { organizationId: 'org-1', id: { in: ['d1'] }, OR: [{ status: 'PENDING_APPROVAL' }, { status: 'APPROVED', postId: null }] },
      data: { updatedAt: NOW },
    });
    expect(await repo.finishNews('org-1', 'm1', NOW, [])).toBe(true);
    expect(db.oursMonth.updateMany.mock.calls.slice(-1)[0][0]).toEqual({ where: mine, data: { news: [], newsStartedAt: null } });
    expect(await repo.finishNews('org-1', 'm1', NOW, [], [news() as never])).toBe(true);
    expect(db.oursMonth.updateMany.mock.calls.slice(-1)[0][0].where).toEqual({ ...mine, news: { equals: [news()] } });
    db.oursMonth.updateMany.mockResolvedValue({ count: 0 });
    expect(await repo.saveNews('org-1', 'm1', NOW, saved)).toBe(false);
    expect(await repo.finishNews('org-1', 'm1', NOW, [])).toBe(false);
    expect(db.oursCaptionDraft.updateMany).toHaveBeenCalledOnce();
    expect(db.oursCaptionDraft.createMany).toHaveBeenCalledOnce();
  });

  it('reads what a reminder goes by from this business alone, and claims it once', async () => {
    const { repo, db } = makeRepo();
    await repo.waitingSoon(NOW, NOW);
    expect(db.oursCaptionDraft.findMany.mock.calls[0][0]).toMatchObject({
      where: { monthIdea: { not: null }, status: 'PENDING_APPROVAL', scheduledFor: { gte: NOW, lte: NOW } }, distinct: ['weekId'],
    });
    await repo.startedBetween('2026-12-31', '2027-01-04');
    expect(db.oursMonth.findMany.mock.calls[0][0].where).toEqual({ status: 'READY', monthStart: { gte: '2026-12-31', lte: '2027-01-04' } });
    expect(await repo.forReminder('org-1', 'm1')).toMatchObject({ posts: [] });
    expect(db.oursMonth.findFirst.mock.calls[0][0].where).toEqual({ organizationId: 'org-1', id: 'm1', status: 'READY' });
    expect(db.oursCaptionDraft.findMany.mock.calls[1][0].where).toEqual({ organizationId: 'org-1', weekId: 'm1' });
    db.oursMonth.findFirst.mockResolvedValueOnce(null);
    expect(await repo.forReminder('org-1', 'm1')).toBeNull();

    expect(await repo.told('org-1', ['in your month'])).toBe(false);
    db.notifications.findFirst.mockResolvedValueOnce({ id: 'n1' });
    expect(await repo.told('org-1', ['Your paid plan', 'month=m1'], NOW)).toBe(true);
    expect(db.notifications.findFirst.mock.calls.map(([q]) => q.where)).toEqual([
      { organizationId: 'org-1', AND: [{ content: { contains: 'in your month' } }] },
      { organizationId: 'org-1', AND: [{ content: { contains: 'Your paid plan' } }, { content: { contains: 'month=m1' } }], createdAt: { gte: NOW } },
    ]);
    expect(await repo.wantsEmail('org-1', 'u1')).toBe(true);
    expect(db.user.findFirst.mock.calls[0][0].where).toEqual({ id: 'u1', organizations: { some: { organizationId: 'org-1' } } });
    db.user.findFirst.mockResolvedValueOnce({ sendSuccessEmails: false });
    expect(await repo.wantsEmail('org-1', 'u1')).toBe(false);

    vi.stubEnv('REDIS_URL', 'redis://localhost');
    expect(await repo.claimReminder('m1')).toBe(true);
    expect(redis.set).toHaveBeenCalledWith('ours:month-reminder:m1', '1', 'EX', 600, 'NX');
    redis.set.mockResolvedValueOnce(null);
    expect(await repo.claimReminder('m1')).toBe(false);
    vi.stubEnv('REDIS_URL', '');
    await expect(repo.claimReminder('m1')).rejects.toThrow();
  });

  it('reads only this business’s refusals', async () => {
    const { repo, db } = makeRepo();
    await repo.rejectedPosts('org-1', 5);
    expect(db.oursCaptionDraft.findMany.mock.calls[0][0]).toMatchObject({ where: { organizationId: 'org-1', status: 'REJECTED' }, take: 5 });
  });
});

describe('a closure told under “What we’ve learned”', () => {
  const closure = { key: 'f1:2027-01-14', saidAt: new Date('2027-01-05T09:00:00Z'), text: 'When we’re closed or booked up: Closed for a funeral (only until 14 January 2027)' };
  const told = (over: Record<string, unknown> = {}) => news({ text: closure.text, closure: closure.key, ...over });
  const start = async (months: Record<string, unknown>[], closures = [closure]) => {
    const s = makeService(months);
    s.learned.closuresSince.mockResolvedValue(closures);
    // never done: once it is, the closures are looked at again, and nothing here has saved that this one was told
    vi.spyOn(s.service, 'runNews').mockReturnValue(new Promise(() => undefined));
    await s.service.checkClosures('org-1');
    return s;
  };

  it('is checked against the month already written, as news', async () => {
    const s = await start([row()]);
    expect(s.learned.closuresSince).toHaveBeenCalledWith('org-1', NOW);
    expect(s.repo.startNews).toHaveBeenCalledExactlyOnceWith('org-1', 'm1', NOW, closure.text, closure.key);
    expect(s.service.runNews).toHaveBeenCalledOnce();
    // also when the owner has told us as much as one month takes
    expect((await start([row({ news: Array.from({ length: 12 }, () => news()) })])).repo.startNews).toHaveBeenCalledOnce();
  });

  it('starts nothing while something else is being written, twice, or with no month to check', async () => {
    const nothing = async (months: Record<string, unknown>[], closures?: typeof closure[]) =>
      expect((await start(months, closures)).repo.startNews).not.toHaveBeenCalled();
    await nothing([]);
    await nothing([row({ monthStart: '2026-10-05' })]);
    await nothing([row()], []);
    await nothing([row({ id: 'm2', monthStart: '2027-01-11', status: 'WRITING' }), row({ monthStart: '2026-12-14' })]);
    await nothing([row({ newsStartedAt: NOW, news: [news({ status: 'WRITING' })] })]);
    await nothing([row({ news: [told()] })]);
    // told in the month before, which checked this one too
    await nothing([row(), row({ id: 'm0', monthStart: '2026-12-07', news: [told()] })]);
    // tried twice
    await nothing([row({ news: [told({ status: 'FAILED' }), told({ id: 'n02', status: 'FAILED' })] })]);
    vi.stubEnv('OURS_MONTH', '');
    await nothing([row()]);
  });

  it('tries again once when it breaks off, and when its last day changes', async () => {
    expect((await start([row({ news: [told({ status: 'FAILED' })] })])).repo.startNews).toHaveBeenCalledOnce();
    expect((await start([row({ news: [told()] })], [{ ...closure, key: 'f1:2027-01-21' }])).repo.startNews).toHaveBeenCalledOnce();
  });

  it('is checked again when they say it again after taking it back', async () => {
    const again = { ...closure, saidAt: new Date(NOW.getTime() + 60 * 1000) };
    expect((await start([row({ news: [told()] })], [again])).repo.startNews).toHaveBeenCalledOnce();
  });

  it('is never told to a later month or piece of news: the facts say what holds today', async () => {
    const { service } = makeService();
    const make = vi.fn(async (_: any) => made());
    await service.runWriting('org-1', claimed, FACTS as never, 'warm', ['facebook'], [row({ monthStart: '2026-12-14', news: [told()] })] as never, { name: 'anthropic', make } as never);
    expect(make.mock.calls[0][0].facts.filter((f: any) => f.field === 'news')).toEqual([]);
    const s = makeService();
    const addNews = vi.fn(async (_: any) => ({ idea: null, needs: '', forUs: false, clashes: [], doubts: [], usages: [], checkUsages: [] }));
    const month = row({ newsStartedAt: NOW, news: [told(), news({ id: 'n02', text: 'Our hundredth loaf', status: 'WRITING' })] });
    await s.service.runNews('org-1', [month] as never, { day: 0, time: 'morning' } as never, FACTS as never, 'warm', { addNews } as never);
    expect(addNews.mock.calls[0][0].facts.filter((f: any) => f.field === 'news').map((f: any) => f.id)).toEqual(['news.2027-01-11.n02']);
  });

  it('takes none of the news the owner may tell us, and sent again is still the check', async () => {
    const full = [row({ news: Array.from({ length: 12 }, (_, i) => told({ id: `n${i}`, status: 'FAILED' })) })];
    const s = makeService(full);
    vi.spyOn(s.service, 'runNews').mockResolvedValue(undefined);
    expect((await s.service.getMonth('org-1')).month).toMatchObject({ canAddNews: true, newsFull: false });
    await s.service.addNews('org-1', 'org-1', 'm1', closure.text);
    expect(s.repo.startNews).toHaveBeenCalledWith('org-1', 'm1', NOW, closure.text, closure.key);
    const own = makeService([row({ news: Array.from({ length: 12 }, () => news()) })]);
    expect((await own.service.getMonth('org-1')).month).toMatchObject({ canAddNews: false, newsFull: true });
    await expect(own.service.addNews('org-1', 'org-1', 'm1', 'Hm')).rejects.toThrow('all the news one month can take');
  });

  it('is tried again when a restart cuts the check off', async () => {
    const s = makeService([row({ newsStartedAt: new Date(NOW.getTime() - 11 * 60 * 1000), news: [told({ status: 'WRITING' })] })]);
    s.learned.closuresSince.mockResolvedValue([closure]);
    vi.spyOn(s.service, 'runNews').mockResolvedValue(undefined);
    s.repo.cutOff.mockResolvedValueOnce([{ organizationId: 'org-1' }]);
    s.repo.getMonths.mockResolvedValueOnce([row({ newsStartedAt: new Date(NOW.getTime() - 11 * 60 * 1000), news: [told({ status: 'WRITING' })] })] as never);
    s.repo.getMonths.mockResolvedValueOnce([row({ news: [told({ status: 'FAILED' })] })] as never);
    await s.service.sweep();
    await vi.waitFor(() => expect(s.repo.startNews).toHaveBeenCalledExactlyOnceWith('org-1', 'm1', expect.any(Date), closure.text, closure.key));
  });

  it('is checked on the next sweep when it couldn’t be told at first, and only once', async () => {
    const s = makeService([row()]);
    s.learned.closuresSince.mockResolvedValue([closure]);
    s.learned.withClosures.mockResolvedValue([{ organizationId: 'org-1' }]);
    vi.spyOn(s.service, 'runNews').mockReturnValue(new Promise(() => undefined));
    s.repo.startNews.mockRejectedValueOnce(new Error('database down'));
    await s.service.checkClosures('org-1');
    expect(s.service.runNews).not.toHaveBeenCalled();
    await s.service.sweep();
    expect(s.service.runNews).toHaveBeenCalledOnce();
    s.repo.getMonths.mockResolvedValue([row({ news: [told()] })]);
    await s.service.sweep();
    expect(s.service.runNews).toHaveBeenCalledOnce();
    // nor does it stop the rest of the sweep
    s.learned.withClosures.mockRejectedValueOnce(new Error('database down'));
    s.captions.finishCutOff.mockClear();
    await s.service.sweep();
    expect(s.captions.finishCutOff).toHaveBeenCalledOnce();
  });

  it('never stops the owner saving it when the check can’t start', async () => {
    const s = makeService([row()]);
    s.learned.closuresSince.mockResolvedValue([closure]);
    s.usages.spentUsd.mockResolvedValue(8);
    await expect(s.service.checkClosures('org-1')).resolves.toBeUndefined();
    expect(s.repo.startNews).not.toHaveBeenCalled();
    expect(await s.service.closureCheck('org-1')).toEqual({ status: 'unchecked', posts: 0 });
    // nor the screen from showing
    s.repo.getMonths.mockRejectedValue(new Error('database down'));
    expect(await s.service.closureCheck('org-1')).toBeNull();
  });

  it('goes on to the next one once this one has been dealt with', async () => {
    const s = makeService([row()]);
    s.learned.closuresSince.mockResolvedValue([closure]);
    vi.spyOn(s.service, 'runNews').mockResolvedValue(undefined);
    const check = vi.spyOn(s.service, 'checkClosures').mockResolvedValue(undefined);
    await s.service.addNews('org-1', 'org-1', 'm1', 'Hm');
    await vi.waitFor(() => expect(check).toHaveBeenCalledWith('org-1'));
  });

  it('says on that screen what came of it', async () => {
    const status = async (months: Record<string, unknown>[], captions: unknown[] = [], closures = [closure]) => {
      const s = makeService(months);
      s.learned.closuresSince.mockResolvedValue(closures);
      s.captions.show.mockResolvedValue({ captions, status: 'READY', errorMessage: null, demo: false, minLeadMs: 1 });
      return s.service.closureCheck('org-1');
    };
    expect(await status([])).toBeNull();
    expect(await status([row({ newsStartedAt: NOW, news: [told({ status: 'WRITING' })] })])).toEqual({ status: 'checking', posts: 0 });
    expect(await status([row({ news: [told({ status: 'FAILED' }), told({ id: 'n02', status: 'FAILED' })] })])).toEqual({ status: 'unchecked', posts: 0 });
    expect(await status([row({ news: [told()] })])).toBeNull();
    const wrong = [row({ news: [told({ clashes: [{ key: 'i01:facebook', why: 'You’re closed.' }] })] })];
    const waiting = { id: 'd1', monthIdea: 'i01', platform: 'facebook', status: 'PENDING_APPROVAL', text: 'Hi', editedAt: null as Date | null, scheduledFor: new Date('2027-01-12T12:15:00Z') };
    expect(await status(wrong, [waiting])).toEqual({ status: 'changed', posts: 1 });
    expect(await status(wrong, [{ ...waiting, editedAt: new Date('2027-01-07T10:00:00Z') }])).toBeNull();
    // approved: off the calendar, or still on it because we couldn't take it off
    const approvedPost = (state: string) => ({ ...waiting, status: 'APPROVED', calendar: { state, deleted: false, edited: false, publishDate: waiting.scheduledFor, text: 'Hi' } });
    const because = (off: boolean) => [row({ news: [told({ clashes: [{ key: 'i01:facebook', why: 'You’re closed.', off }] })] })];
    expect(await status(because(true), [approvedPost('DRAFT')])).toEqual({ status: 'changed', posts: 1 });
    expect(await status(because(false), [approvedPost('QUEUE')])).toEqual({ status: 'going-out', posts: 1 });
    // they have taken the closure back since
    expect(await status(because(true), [approvedPost('DRAFT')], [])).toEqual({ status: 'left-off', posts: 1 });
    expect(await status(wrong, [waiting], [])).toBeNull();
  });
});
