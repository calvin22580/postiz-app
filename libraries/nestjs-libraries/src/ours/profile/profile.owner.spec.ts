// OURS: a profile from the owner's own details, for a business without a
// website or whose website we couldn't read. Nothing is fetched, written by AI
// or counted; a website read that finishes late can't overwrite it; and the
// details are enough for a first week of posts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BusinessProfileRepository } from '@gitroom/nestjs-libraries/ours/profile/business.profile.repository';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { AiUsageService } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { WebsiteCrawler } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';
import { DemoProfileExtractor } from '@gitroom/nestjs-libraries/ours/profile/extractors/demo.profile.extractor';
import { ExtractionError } from '@gitroom/nestjs-libraries/ours/profile/extractors/profile.extractor';
import {
  FIXTURE_ORIGIN,
  fixtureFetch,
} from '@gitroom/nestjs-libraries/ours/profile/__fixtures__/site';
import { CaptionService } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import {
  factsFromProfile,
  hasEnoughToWrite,
  POSTING_DAYS,
  toneFromProfile,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { groundCaptions } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { DemoCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/demo.caption.writer';

// A stand-in for the profile table that applies the same conditions the
// database would, so the repository's conditional writes are really tested.
const fakeTable = () => {
  const rows = new Map<string, any>();
  let clock = Date.parse('2026-12-12T09:00:00Z');
  const tick = () => new Date((clock += 1000));
  const copy = (row: any) => (row ? structuredClone(row) : null);
  const matches = (row: any, where: Record<string, any>) =>
    Object.entries(where).every(([key, want]) => {
      if (want instanceof Date) {
        return row[key] instanceof Date && row[key].getTime() === want.getTime();
      }
      if (want && typeof want === 'object' && Array.isArray(want.in)) {
        return want.in.includes(row[key]);
      }
      return row[key] === want;
    });
  const write = (row: any, data: Record<string, any>) => {
    for (const [key, value] of Object.entries(data)) {
      row[key] = value === Prisma.DbNull ? null : structuredClone(value);
    }
    row.updatedAt = tick();
  };
  const model = {
    findUnique: async ({ where }: any) => copy(rows.get(where.organizationId)),
    create: async ({ data }: any) => {
      if (rows.has(data.organizationId)) {
        throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        });
      }
      const row: any = {
        id: `profile-${rows.size + 1}`,
        progress: null,
        errorMessage: null,
        fields: {},
        pages: [],
        extractor: null,
        buildStartedAt: null,
      };
      write(row, data);
      rows.set(data.organizationId, row);
      return copy(row);
    },
    upsert: async ({ where, create, update }: any) => {
      const row = rows.get(where.organizationId);
      if (!row) {
        return model.create({ data: create });
      }
      write(row, update);
      return copy(row);
    },
    update: async ({ where, data }: any) => {
      const row = rows.get(where.organizationId);
      if (!row) throw new Error('Record to update not found');
      write(row, data);
      return copy(row);
    },
    updateMany: async ({ where, data }: any) => {
      const row = rows.get(where.organizationId);
      if (!row || !matches(row, where)) return { count: 0 };
      write(row, data);
      return { count: 1 };
    },
    updateManyAndReturn: async ({ where, data }: any) => {
      const row = rows.get(where.organizationId);
      if (!row || !matches(row, where)) return [];
      write(row, data);
      return [copy(row)];
    },
  };
  return { rows, model };
};

const TICKET = { metric: 'profileBuilds' as const, period: '2026-12' };

const setup = () => {
  const table = fakeTable();
  const repo = new BusinessProfileRepository({
    model: { oursBusinessProfile: table.model },
  } as never);
  const usageRepo = { logUsage: vi.fn(async () => ({ id: 'u' })) };
  // the fixture site, never the internet
  const crawler = {
    crawl: vi.fn((url: URL, options: any) =>
      new WebsiteCrawler().crawl(url, { ...options, allowPrivate: true, fetchImpl: fixtureFetch })
    ),
  };
  const plans = {
    assertActive: vi.fn(async () => undefined),
    claim: vi.fn(async () => TICKET),
    giveBack: vi.fn(async () => undefined),
    current: vi.fn(async () => ({ plan: { limits: { platforms: 3 } } })),
  };
  const service = new BusinessProfileService(
    repo,
    new AiUsageService(usageRepo as never),
    crawler as never,
    plans as never
  );
  return { table, repo, usageRepo, crawler, plans, service };
};

const stored = (table: ReturnType<typeof fakeTable>, orgId = 'org-1') => table.rows.get(orgId);
const values = (field: { claims: { value: string }[] }) => field.claims.map((c) => c.value);

// A profile read from the fixture site, then a read again that failed.
const failedAfterARead = async ({ repo, service }: ReturnType<typeof setup>) => {
  const first = await repo.startBuild('org-1', `${FIXTURE_ORIGIN}/`);
  await service.runBuild('org-1', new URL(`${FIXTURE_ORIGIN}/`), null, new DemoProfileExtractor(), undefined, first.buildStartedAt);
  const again = await repo.startBuild('org-1', `${FIXTURE_ORIGIN}/`);
  await repo.failBuild('org-1', 'We could not reach your website.', again.buildStartedAt);
};

beforeEach(() => {
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.stubEnv('OURS_CRAWLER_ALLOW_PRIVATE', 'true');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('starting a profile from the owner’s own details', () => {
  it('saves the name and one service as theirs, with no website, read, AI or allowance', async () => {
    const { table, usageRepo, crawler, plans, service } = setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const { profile } = await service.startFromOwner('org-1', '  Holloway Plumbing ', ' Boiler servicing ');

    expect(profile).toMatchObject({ status: 'READY', websiteUrl: '', pages: [], demo: false, errorMessage: null });
    expect(profile.fields.businessName).toEqual({
      claims: [{ value: 'Holloway Plumbing', origin: 'owner', sources: [] }],
      ownerEdited: true,
    });
    expect(profile.fields.services).toEqual({
      claims: [{ value: 'Boiler servicing', origin: 'owner', sources: [] }],
      ownerEdited: true,
    });
    // nothing else is filled in for them
    const others = Object.entries(profile.fields).filter(([key]) => !['businessName', 'services'].includes(key));
    expect(others.every(([, field]) => field.claims.length === 0)).toBe(true);
    // not labelled as read from a website, or as a demo
    expect(stored(table)).toMatchObject({ extractor: null, buildStartedAt: null, websiteUrl: '' });

    expect(plans.assertActive).toHaveBeenCalledWith('org-1');
    expect(plans.claim).not.toHaveBeenCalled();
    expect(plans.giveBack).not.toHaveBeenCalled();
    expect(crawler.crawl).not.toHaveBeenCalled();
    expect(usageRepo.logUsage).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses blank details and saves nothing', async () => {
    const { table, plans, service } = setup();
    await expect(service.startFromOwner('org-1', '   ', 'Boiler servicing')).rejects.toMatchObject({ status: 400 });
    await expect(service.startFromOwner('org-1', 'Holloway Plumbing', ' ')).rejects.toMatchObject({ status: 400 });
    expect(table.rows.size).toBe(0);
    expect(plans.assertActive).not.toHaveBeenCalled();
  });

  it('saves nothing when the plan or trial has ended', async () => {
    const { table, plans, service } = setup();
    plans.assertActive.mockRejectedValueOnce(new HttpException('Your free trial has ended.', 403));
    await expect(service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing')).rejects.toMatchObject({
      status: 403,
    });
    expect(table.rows.size).toBe(0);
  });

  it('leaves a website read in progress and an existing profile alone', async () => {
    const { table, repo, service } = setup();
    await repo.startBuild('org-1', `${FIXTURE_ORIGIN}/`);
    await expect(service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing')).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/still reading your website/),
    });
    expect(stored(table)).toMatchObject({ status: 'CRAWLING', fields: {} });

    await service.startFromOwner('org-2', 'Holloway Plumbing', 'Boiler servicing');
    const before = structuredClone(stored(table, 'org-2'));
    await expect(service.startFromOwner('org-2', 'Someone Else', 'Something else')).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/already have a business profile/),
    });
    expect(stored(table, 'org-2')).toEqual(before);
  });

  it('lets only one of two setups at the same moment win', async () => {
    const { table, service } = setup();
    const results = await Promise.allSettled([
      service.startFromOwner('org-1', 'First Name Ltd', 'Roofing'),
      service.startFromOwner('org-1', 'Second Name Ltd', 'Guttering'),
    ]);
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(lost[0].reason).toMatchObject({ status: 409 });
    const winner = (won[0] as PromiseFulfilledResult<any>).value.profile;
    expect(values(stored(table).fields.businessName)).toEqual(values(winner.fields.businessName));
  });

  it('after a failed read again, keeps the earlier facts and their sources', async () => {
    const context = setup();
    const { table, service } = context;
    await failedAfterARead(context);
    const failed = structuredClone(stored(table));
    expect(failed.status).toBe('FAILED');

    const { profile } = await service.startFromOwner('org-1', 'Harbour Lane Bakery', 'Birthday cakes');

    expect(profile.status).toBe('READY');
    // the same name keeps its website source; the new service goes first
    expect(profile.fields.businessName.claims[0]).toMatchObject({ value: 'Harbour Lane Bakery', origin: 'website' });
    expect(values(profile.fields.services)).toEqual([
      'Birthday cakes',
      'Sourdough loaves',
      'Celebration cakes to order',
      'Wholesale bread for local cafés',
    ]);
    expect(profile.fields.services.claims[1].sources.length).toBeGreaterThan(0);
    // everything else from before is untouched
    expect(profile.fields.email).toEqual(failed.fields.email);
    expect(profile.fields.phone).toEqual(failed.fields.phone);
    expect(profile.pages).toEqual(failed.pages);
    expect(profile.websiteUrl).toBe(failed.websiteUrl);
    // the earlier read was by the labelled demo reader, and still says so
    expect(profile.demo).toBe(true);
  });

  it('refuses a stale write when the failed profile changed in the meantime', async () => {
    const context = setup();
    const { table, repo, plans, service } = context;
    await failedAfterARead(context);

    // another tab: a new read starts between our read and our write
    plans.assertActive.mockImplementationOnce(async () => {
      await repo.startBuild('org-1', `${FIXTURE_ORIGIN}/`);
    });
    await expect(service.startFromOwner('org-1', 'Harbour Lane Bakery', 'Birthday cakes')).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/changed a moment ago/),
    });
    expect(stored(table).status).toBe('CRAWLING');

    // the same with a read that also failed: still failed, but not the one we saw
    const running = stored(table).buildStartedAt;
    await repo.failBuild('org-1', 'We could not reach your website.', running);
    plans.assertActive.mockImplementationOnce(async () => {
      const again = await repo.startBuild('org-1', `${FIXTURE_ORIGIN}/`);
      await repo.failBuild('org-1', 'We could not reach your website.', again.buildStartedAt);
    });
    const before = stored(table).fields;
    await expect(service.startFromOwner('org-1', 'Harbour Lane Bakery', 'Birthday cakes')).rejects.toMatchObject({
      status: 409,
    });
    expect(stored(table)).toMatchObject({ status: 'FAILED', fields: before });
  });
});

describe('a website read the owner moved on from', () => {
  // A read that started 11 minutes ago, so the next look at the profile
  // counts it as failed, and the owner then enters their details.
  const timedOutRead = async (context: ReturnType<typeof setup>) => {
    await context.repo.startBuild('org-1', `${FIXTURE_ORIGIN}/`);
    const startedAt = new Date(Date.now() - 11 * 60 * 1000);
    stored(context.table).buildStartedAt = startedAt;
    return startedAt;
  };

  it('stops before using any AI when the owner has entered their details', async () => {
    const context = setup();
    const { table, plans, service } = context;
    const startedAt = await timedOutRead(context);
    await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing');
    const manual = structuredClone(stored(table));

    const extractor = { name: 'anthropic' as const, extract: vi.fn() };
    await service.runBuild('org-1', new URL(`${FIXTURE_ORIGIN}/`), null, extractor, TICKET, startedAt);

    expect(extractor.extract).not.toHaveBeenCalled();
    expect(stored(table)).toEqual(manual);
    expect(plans.giveBack).toHaveBeenCalledWith('org-1', TICKET);
  });

  it('saves nothing when it finishes late, but still logs what the AI cost', async () => {
    const context = setup();
    const { table, usageRepo, plans, service } = context;
    const startedAt = await timedOutRead(context);
    let manual: any;
    const extractor = {
      name: 'anthropic' as const,
      extract: vi.fn(async (pages: any[]) => {
        // while the AI is reading, the owner gives up waiting
        await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing');
        manual = structuredClone(stored(table));
        return {
          ...(await new DemoProfileExtractor().extract(pages)),
          usages: [{ provider: 'anthropic', model: 'claude-opus-5-5', inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 }],
        };
      }),
    };
    await service.runBuild('org-1', new URL(`${FIXTURE_ORIGIN}/`), null, extractor, TICKET, startedAt);

    expect(extractor.extract).toHaveBeenCalled();
    expect(stored(table)).toEqual(manual);
    expect(stored(table).status).toBe('READY');
    expect(values(stored(table).fields.businessName)).toEqual(['Holloway Plumbing']);
    expect(usageRepo.logUsage).toHaveBeenCalledWith('org-1', expect.objectContaining({ feature: 'business_profile' }));
    expect(plans.giveBack).toHaveBeenCalledWith('org-1', TICKET);
  });

  it('doesn’t mark the owner’s profile as failed when it fails late', async () => {
    const context = setup();
    const { table, plans, service } = context;
    const startedAt = await timedOutRead(context);
    let manual: any;
    const extractor = {
      name: 'anthropic' as const,
      extract: vi.fn(async () => {
        await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing');
        manual = structuredClone(stored(table));
        throw new ExtractionError('The AI service is busy. Please try again in a few minutes.');
      }),
    };
    await service.runBuild('org-1', new URL(`${FIXTURE_ORIGIN}/`), null, extractor, TICKET, startedAt);

    expect(stored(table)).toEqual(manual);
    expect(stored(table)).toMatchObject({ status: 'READY', errorMessage: null });
    expect(plans.giveBack).toHaveBeenCalledWith('org-1', TICKET);
  });

  it('an earlier read can’t write into a newer one', async () => {
    const context = setup();
    const { table, repo, service } = context;
    const old = await timedOutRead(context);
    await service.getProfile('org-1');
    expect(stored(table).status).toBe('FAILED');
    const newer = await repo.startBuild('org-1', `${FIXTURE_ORIGIN}/`);

    await service.runBuild('org-1', new URL(`${FIXTURE_ORIGIN}/`), null, new DemoProfileExtractor(), TICKET, old);

    expect(stored(table)).toMatchObject({ status: 'CRAWLING', buildStartedAt: newer.buildStartedAt, pages: [] });
  });
});

describe('reading a website after starting from the owner’s details', () => {
  it('keeps the owner’s details, even when they were saved just as the read started', async () => {
    const { table, plans, service } = setup();
    // the website read checks the profile, then the owner's details land in
    // another tab before the read takes its allowance and starts
    plans.claim.mockImplementationOnce(async () => {
      await service.startFromOwner('org-1', 'Harbour Lane Bakery', 'Birthday cakes');
      return TICKET;
    });
    const run = vi.spyOn(service, 'runBuild').mockResolvedValue(undefined);

    const { profile } = await service.startBuild('org-1', FIXTURE_ORIGIN);
    expect(profile.status).toBe('CRAWLING');
    const [orgId, url, previous, , ticket, startedAt] = run.mock.calls[0];
    expect(previous?.businessName.ownerEdited).toBe(true);
    expect(startedAt).toEqual(stored(table).buildStartedAt);

    run.mockRestore();
    await service.runBuild(orgId, url, previous, new DemoProfileExtractor(), ticket, startedAt);

    const done = (await service.getProfile('org-1')).profile!;
    expect(done.status).toBe('READY');
    expect(done.fields.businessName.claims).toEqual([{ value: 'Harbour Lane Bakery', origin: 'owner', sources: [] }]);
    expect(values(done.fields.services)).toEqual(['Birthday cakes']);
    // what the owner didn't give comes from the website, with its source
    expect(done.fields.email.claims[0]).toMatchObject({ value: 'hello@harbourlane.example', origin: 'website' });
    expect(done.pages.length).toBeGreaterThan(0);
    expect(done.demo).toBe(true);
    expect(plans.giveBack).not.toHaveBeenCalled();
  });
});

describe('a profile from the owner’s details in the weekly posts', () => {
  it('has enough for a first week, and the writer uses the owner’s words', async () => {
    const { service } = setup();
    const { profile } = await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing');

    const facts = factsFromProfile(profile.fields);
    expect(facts).toEqual([
      { id: 'businessName.0', field: 'businessName', value: 'Holloway Plumbing' },
      { id: 'services.0', field: 'services', value: 'Boiler servicing' },
    ]);
    expect(hasEnoughToWrite(facts)).toBe(true);

    const platforms = ['facebook' as const];
    const { raw } = await new DemoCaptionWriter().write({
      facts,
      tone: toneFromProfile(profile.fields),
      days: [...POSTING_DAYS],
      platforms,
    });
    const { captions, dropped } = groundCaptions(raw, facts, POSTING_DAYS.length, platforms);
    expect(dropped).toBe(0);
    expect(captions.length).toBeGreaterThan(0);
    expect(captions.every((c) => c.text.includes('Holloway Plumbing') && c.text.includes('Boiler servicing'))).toBe(true);
  });

  it('lets the owner start writing their first week from it', async () => {
    const { plans, service } = setup();
    await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing');

    const captionRepo = {
      latestWeek: vi.fn(async () => null),
      claimWeek: vi.fn(async (_org: string, weekStart: string, timezone: string) => ({
        id: 'w1',
        weekStart,
        timezone,
        status: 'WRITING',
        startedAt: new Date(),
      })),
      failWeek: vi.fn(),
    };
    const captions = new CaptionService(
      captionRepo as never,
      service,
      {} as never,
      { getIntegrationsList: vi.fn(async () => []) } as never,
      {} as never,
      {} as never,
      { factsForWeek: vi.fn(async () => []) } as never,
      plans as never,
      { writerPreferences: vi.fn(async () => null), calendarPosts: vi.fn(async () => new Map()) } as never,
      {} as never,
      {} as never
    );
    const run = vi.spyOn(captions, 'runWriting').mockResolvedValue(undefined);

    await captions.startWriting('org-1');

    expect(plans.claim).toHaveBeenCalledWith('org-1', 'captionWeeks');
    expect(captionRepo.claimWeek).toHaveBeenCalled();
    expect(run.mock.calls[0][2]).toEqual([
      { id: 'businessName.0', field: 'businessName', value: 'Holloway Plumbing' },
      { id: 'services.0', field: 'services', value: 'Boiler servicing' },
    ]);
  });
});
