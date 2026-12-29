import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import sharp from 'sharp';

// Upstream modules open database and Temporal connections when loaded.
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/profile/business.profile.service', () => ({ BusinessProfileService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/graphics/graphic.service', () => ({ GraphicService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/plan.service', () => ({ PlanService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/captions/caption.service', async (importOriginal) => {
  const { captionVersion, captionWriterName, storedFact } = await importOriginal<typeof import('../captions/caption.service')>();
  return { CaptionService: class {}, captionVersion, captionWriterName, storedFact };
});
// a finished video takes ffmpeg and half a minute; month.video.spec makes one
const makeVideo = vi.hoisted(() => vi.fn(async (_: unknown): Promise<Buffer | null> => Buffer.from('mp4')));
vi.mock('./month.video', () => ({ ideaVideo: makeVideo }));

import { factsFromProfile } from '../captions/caption.plan';
import { captionVersion } from '../captions/caption.service';
import { ApproveCaptionDto } from '../captions/dtos/caption.dto';
import { DemoMonthMaker } from './makers/demo.month.maker';
import { MonthMakerError, MonthMakerInput } from './makers/month.maker';
import { MonthMediaService, VideoNotReady } from './month.media.service';
import { Month, MonthIdea } from './month.plan';
import { MonthRepository } from './month.repository';
import { MONTH_ATTEMPTS, MonthService, nextMonthStart } from './month.service';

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
  plan: month(), doubts: [], droppedCount: 0, startedAt: NOW, ...over,
});

const makeService = (months: Record<string, unknown>[] = [], profile: unknown = { status: 'READY', fields: FIELDS, updatedAt: NOW }) => {
  const repo = {
    getMonths: vi.fn(async () => months),
    rejectedPosts: vi.fn(async (): Promise<any[]> => []),
    claimMonth: vi.fn(async (_org: string, monthStart: string, timezone: string): Promise<any> => ({ ...row({ monthStart, timezone, status: 'WRITING' }) })),
    finishMonth: vi.fn(async (..._: any[]) => true),
    failMonth: vi.fn(async (..._: any[]) => ({ count: 1 })),
  };
  const captions = {
    show: vi.fn(async (_org: string, week: any): Promise<any> => ({ captions: [], status: week.status, errorMessage: week.errorMessage, demo: false, minLeadMs: 1 })),
    getGraphic: vi.fn(async (_org: string, _id: string, _still: boolean) => ({ image: Buffer.from('mp4'), mime: 'video/mp4' })),
  };
  const usages = { logCall: vi.fn(async () => null), logDataCall: vi.fn(async () => null) };
  const channels = { getIntegrationsList: vi.fn(async (): Promise<any[]> => []) };
  const seasonal = { factsForMonth: vi.fn(async (..._: any[]): Promise<any[]> => []) };
  const plans = { assertCanWriteMonth: vi.fn(async () => undefined) };
  const memory = { learn: vi.fn(async () => null), brief: vi.fn(async () => '') };
  const photos = { forMonth: vi.fn(async (..._: any[]): Promise<any[]> => []) };
  const service = new MonthService(
    repo as never, captions as never, { getProfile: async () => ({ profile }) } as never, usages as never, channels as never,
    { getBrandKit: async () => ({ colour: '#8F3B2E' }) } as never, seasonal as never, plans as never, memory as never, photos as never
  );
  return { service, repo, captions, usages, channels, seasonal, plans, memory, photos };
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
    expect(await service.getMonth('org-1')).toEqual({ enabled: false, organizationId: 'org-1', month: null, next: null, usesTemplates: false });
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
    expect(repo.claimMonth).toHaveBeenCalledWith('org-1', '2027-01-11', 'Europe/London', MONTH_ATTEMPTS, expect.any(Date));
    expect(service.runWriting).toHaveBeenCalledWith('org-1', expect.objectContaining({ monthStart: '2027-01-11' }), expect.any(Array), expect.any(String), ['facebook', 'instagram'], []);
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
    expect(ready.repo.claimMonth).toHaveBeenCalledWith('org-1', '2027-02-01', 'Europe/London', MONTH_ATTEMPTS, expect.any(Date));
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
    expect(input).toMatchObject({ tone: 'warm', from: '2027-01-11', colour: '#8F3B2E', voice: ['Keep it short.', 'No exclamation marks.'], recentTitles: ['Last month’s loaf'], platforms: ['facebook', 'instagram'] });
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
        { id: 'd1', monthIdea: 'i01', platform: 'facebook', editedAt: null, text: 'Cut side down.' },
        { id: 'd2', monthIdea: 'i02', platform: 'facebook', editedAt: NOW, text: 'New price. A loaf is £4.50.\nSix for £24.' },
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
        { id: 'd1', monthIdea: 'i01', platform: 'facebook', editedAt: null, text: 'A bun is 50p.\nHalf price after 4pm, until 14 January. We may be busy.' },
        { id: 'd2', monthIdea: 'i01', platform: 'instagram', editedAt: null, text: 'Buns: 50p each. 10% off for students.\nOrder by the 9th.' },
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
      captions: [{ id: 'd1', monthIdea: 'i01', platform: 'facebook', editedAt: null, text: 'One of our loaves is £4.50.' }],
      status: 'READY', errorMessage: null, demo: false, minLeadMs: 1,
    });
    expect((await service.getMonth('org-1')).month?.ideas[0].prices).toEqual(['One of our loaves is £4.50.', 'Six rolls, £4.50']);
  });

  it('knows two things apart by what they are, not by the word “cost”, and lists a notice’s dates beside its title', async () => {
    const plan = month({ ideas: [idea({ shape: 'notice', title: 'January opening hours', picture: { words: 'Cakes cost £4.50.', points: ['Soup is £3.'], ordered: false, art: '', photoId: '' } })] });
    const { service, captions } = makeService([row({ plan })]);
    captions.show.mockResolvedValue({
      captions: [{ id: 'd1', monthIdea: 'i01', platform: 'facebook', editedAt: null, text: 'Loaves cost £4.50. A pie costs £3. We close on 14 January.' }],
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

describe('MonthRepository', () => {
  const makeRepo = () => {
    const db = {
      oursMonth: {
        updateManyAndReturn: vi.fn(async (_: any): Promise<any[]> => []),
        create: vi.fn(async (_: any): Promise<any> => ({ id: 'm1' })),
        updateMany: vi.fn(async (_: any) => ({ count: 1 })),
      },
      oursCaptionDraft: { createMany: vi.fn(async (_: any) => ({ count: 1 })), findMany: vi.fn(async (_: any): Promise<any[]> => []) },
    };
    const repo = new MonthRepository({ model: db } as never, { model: db } as never, { model: { $transaction: (run: (tx: typeof db) => unknown) => run(db) } } as never);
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

  it('saves posts only for the attempt that is still writing', async () => {
    const { repo, db } = makeRepo();
    expect(await repo.finishMonth('org-1', 'm1', NOW, body)).toBe(true);
    expect(db.oursMonth.updateMany.mock.calls[0][0].where).toEqual({ organizationId: 'org-1', id: 'm1', startedAt: NOW, status: 'WRITING' });
    expect(db.oursCaptionDraft.createMany.mock.calls[0][0].data[0]).toMatchObject({ organizationId: 'org-1', weekId: 'm1', status: 'PENDING_APPROVAL', monthIdea: 'i01' });
    db.oursMonth.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await repo.finishMonth('org-1', 'm1', NOW, body)).toBe(false);
    expect(db.oursCaptionDraft.createMany).toHaveBeenCalledOnce();
  });

  it('reads only this business’s refusals', async () => {
    const { repo, db } = makeRepo();
    await repo.rejectedPosts('org-1', 5);
    expect(db.oursCaptionDraft.findMany.mock.calls[0][0]).toMatchObject({ where: { organizationId: 'org-1', status: 'REJECTED' }, take: 5 });
  });
});
