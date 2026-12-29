// OURS: a profile from the owner's own details, for a business without a
// website or whose website we couldn't read. Nothing is fetched, written by AI
// or counted; a website read that finishes late can't overwrite it; and the
// details are enough for a first week of posts. Every write from the screen
// lands only on the business and profile version the screen was showing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { validate } from 'class-validator';
import { BuildBusinessProfileDto, UpdateProfileFieldDto } from './dtos/business.profile.dto';
import { Prisma } from '@prisma/client';
import { BusinessProfileRepository } from '@gitroom/nestjs-libraries/ours/profile/business.profile.repository';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { emptyFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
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

describe('profile context in older forms', () => {
  it.each([
    new BuildBusinessProfileDto(),
    new UpdateProfileFieldDto(),
  ])('allows a missing context but refuses an explicit null', async (form) => {
    Object.assign(form, { values: ['Example'], url: 'workshop.example' });
    expect(await validate(form)).toEqual([]);
    Object.assign(form, { context: null });
    expect((await validate(form)).map((issue) => issue.property)).toEqual(['context']);
  });
});

const dnsCheck = vi.hoisted(() => ({
  hook: null as null | ((url: URL) => Promise<void>),
}));
vi.mock('@gitroom/nestjs-libraries/ours/crawler/url.safety', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@gitroom/nestjs-libraries/ours/crawler/url.safety')
  >();
  return {
    ...actual,
    assertPublicSite: async (url: URL) => {
      if (dnsCheck.hook) {
        const run = dnsCheck.hook;
        dnsCheck.hook = null;
        return run(url);
      }
      return actual.assertPublicSite(url);
    },
  };
});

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
      if (want?.gte instanceof Date) return row[key] >= want.gte;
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
    deleteMany: async ({ where }: any) => {
      const row = rows.get(where.organizationId);
      if (!row || !matches(row, where)) return { count: 0 };
      rows.delete(where.organizationId);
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
// what the profile screen was given for its writes, as it loaded
const contextFor = async (service: BusinessProfileService, orgId = 'org-1') =>
  (await service.getProfileForScreen(orgId)).context;

const startAny = async (
  repo: BusinessProfileRepository,
  orgId: string,
  url: string
) => {
  const current = await repo.getProfile(orgId);
  const started = await repo.startBuild(
    orgId,
    url,
    current
      ? {
          status: current.status,
          updatedAt: current.updatedAt,
          buildStartedAt: current.buildStartedAt,
        }
      : null
  );
  if (!started) throw new Error('expected startBuild to succeed in test setup');
  return started;
};

// A profile read from the fixture site, then a read again that failed.
const failedAfterARead = async (
  { repo, service }: ReturnType<typeof setup>,
  retryUrl = `${FIXTURE_ORIGIN}/`
) => {
  const first = await startAny(repo, 'org-1', `${FIXTURE_ORIGIN}/`);
  await service.runBuild('org-1', new URL(`${FIXTURE_ORIGIN}/`), null, new DemoProfileExtractor(), undefined, first.buildStartedAt);
  const again = await startAny(repo, 'org-1', retryUrl);
  await repo.failBuild('org-1', 'We could not reach your website.', again.buildStartedAt);
};

// A first website read that failed with nothing saved yet.
const emptyFailedRead = async (
  { repo }: ReturnType<typeof setup>,
  orgId = 'org-1',
  url = `${FIXTURE_ORIGIN}/`
) => {
  const first = await startAny(repo, orgId, url);
  await repo.failBuild(orgId, 'We could not reach your website.', first.buildStartedAt);
};

beforeEach(() => {
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.stubEnv('OURS_CRAWLER_ALLOW_PRIVATE', 'true');
  dnsCheck.hook = null;
});

afterEach(() => {
  dnsCheck.hook = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('starting a profile from the owner’s own details', () => {
  it('saves the name and one service as theirs, with no website, read, AI or allowance', async () => {
    const { table, usageRepo, crawler, plans, service } = setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const { profile } = await service.startFromOwner(
      'org-1',
      '  Holloway Plumbing ',
      ' Boiler servicing ',
      await contextFor(service)
    );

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
    const context = await contextFor(service);
    await expect(service.startFromOwner('org-1', '   ', 'Boiler servicing', context)).rejects.toMatchObject({ status: 400 });
    await expect(service.startFromOwner('org-1', 'Holloway Plumbing', ' ', context)).rejects.toMatchObject({ status: 400 });
    expect(table.rows.size).toBe(0);
    expect(plans.assertActive).not.toHaveBeenCalled();
  });

  it('saves nothing when the plan or trial has ended', async () => {
    const { table, plans, service } = setup();
    plans.assertActive.mockRejectedValueOnce(new HttpException('Your free trial has ended.', 403));
    await expect(
      service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', await contextFor(service))
    ).rejects.toMatchObject({
      status: 403,
    });
    expect(table.rows.size).toBe(0);
  });

  it('leaves a website read in progress and an existing profile alone', async () => {
    const { table, repo, service } = setup();
    await startAny(repo, 'org-1', `${FIXTURE_ORIGIN}/`);
    await expect(
      service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', await contextFor(service))
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/still reading your website/),
    });
    expect(stored(table)).toMatchObject({ status: 'CRAWLING', fields: {} });

    const empty = await contextFor(service, 'org-2');
    await service.startFromOwner('org-2', 'Holloway Plumbing', 'Boiler servicing', empty);
    const before = structuredClone(stored(table, 'org-2'));
    // a second form opened before the first was saved
    await expect(service.startFromOwner('org-2', 'Someone Else', 'Something else', empty)).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/changed in another tab or window/),
    });
    await expect(
      service.startFromOwner('org-2', 'Someone Else', 'Something else', await contextFor(service, 'org-2'))
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/already have a business profile/),
    });
    expect(stored(table, 'org-2')).toEqual(before);
  });

  it('lets only one of two setups at the same moment win', async () => {
    const { table, service } = setup();
    const context = await contextFor(service);
    const results = await Promise.allSettled([
      service.startFromOwner('org-1', 'First Name Ltd', 'Roofing', context),
      service.startFromOwner('org-1', 'Second Name Ltd', 'Guttering', context),
    ]);
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(lost[0].reason).toMatchObject({ status: 409 });
    const winner = (won[0] as PromiseFulfilledResult<any>).value.profile;
    expect(values(stored(table).fields.businessName)).toEqual(values(winner.fields.businessName));
  });

  it('allows manual start over an empty failed initial read and clears the failed website', async () => {
    const context = setup();
    const { table, plans, service } = context;
    await emptyFailedRead(context, 'org-1', 'https://broken.example.invalid/');
    expect(stored(table)).toMatchObject({
      status: 'FAILED',
      websiteUrl: 'https://broken.example.invalid/',
    });

    const { profile, organizationId } = await service.startFromOwner(
      'org-1',
      'Holloway Plumbing',
      'Boiler servicing',
      await contextFor(service)
    );

    expect(organizationId).toBe('org-1');
    expect(profile).toMatchObject({
      status: 'READY',
      websiteUrl: '',
      pages: [],
      demo: false,
      errorMessage: null,
    });
    expect(stored(table)).toMatchObject({
      websiteUrl: '',
      pages: [],
      extractor: null,
      buildStartedAt: null,
    });
    expect(values(profile.fields.businessName)).toEqual(['Holloway Plumbing']);
    expect(values(profile.fields.services)).toEqual(['Boiler servicing']);
    expect(plans.assertActive).toHaveBeenCalledWith('org-1');
  });

  it('refuses manual replacement after a failed re-read when prior details exist, never mixing facts or destroying them', async () => {
    const context = setup();
    const { table, plans, service } = context;
    await failedAfterARead(context, 'https://different-site.example.invalid/');
    // mark prior extraction as anthropic to ensure non-demo facts stay untouched
    stored(table).extractor = 'anthropic';
    const failed = structuredClone(stored(table));
    expect(failed.status).toBe('FAILED');

    await expect(
      service.startFromOwner(
        'org-1',
        'Example Tile Repairs',
        'Clay tile replacement',
        await contextFor(service)
      )
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/Keep my saved details/),
    });

    expect(stored(table)).toEqual(failed);
    expect(JSON.stringify(stored(table).fields)).not.toContain('Example Tile Repairs');
    expect(plans.assertActive).not.toHaveBeenCalled();
    expect(plans.claim).not.toHaveBeenCalled();
  });

  it('refuses a stale write when the failed profile changed in the meantime', async () => {
    const context = setup();
    const { table, repo, plans, service } = context;
    await emptyFailedRead(context);

    // another tab: a new read starts between our read and our write
    plans.assertActive.mockImplementationOnce(async () => {
      await startAny(repo, 'org-1', `${FIXTURE_ORIGIN}/`);
    });
    await expect(
      service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', await contextFor(service))
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/changed a moment ago/),
    });
    expect(stored(table).status).toBe('CRAWLING');

    // the same with a read that also failed: still failed, but not the one we saw
    const running = stored(table).buildStartedAt;
    await repo.failBuild('org-1', 'We could not reach your website.', running);
    plans.assertActive.mockImplementationOnce(async () => {
      const again = await startAny(repo, 'org-1', `${FIXTURE_ORIGIN}/`);
      await repo.failBuild('org-1', 'We could not reach your website.', again.buildStartedAt);
    });
    const before = stored(table).fields;
    const shown = await contextFor(service);
    await expect(service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', shown)).rejects.toMatchObject({
      status: 409,
    });
    expect(stored(table)).toMatchObject({ status: 'FAILED', fields: before });
  });
});

describe('a website read the owner moved on from', () => {
  // A read that started 11 minutes ago, so the next look at the profile
  // counts it as failed, and the owner then enters their details.
  const timedOutRead = async (context: ReturnType<typeof setup>) => {
    await startAny(context.repo, 'org-1', `${FIXTURE_ORIGIN}/`);
    const startedAt = new Date(Date.now() - 11 * 60 * 1000);
    stored(context.table).buildStartedAt = startedAt;
    return startedAt;
  };

  it('stops before using any AI when the owner has entered their details', async () => {
    const context = setup();
    const { table, plans, service } = context;
    const startedAt = await timedOutRead(context);
    // the screen finds the read took too long; the owner enters their details
    await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', await contextFor(service));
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
        await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', await contextFor(service));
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
        await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', await contextFor(service));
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
    const newer = await startAny(repo, 'org-1', `${FIXTURE_ORIGIN}/`);

    await service.runBuild('org-1', new URL(`${FIXTURE_ORIGIN}/`), null, new DemoProfileExtractor(), TICKET, old);

    expect(stored(table)).toMatchObject({ status: 'CRAWLING', buildStartedAt: newer.buildStartedAt, pages: [] });
  });
});

describe('what the owner types, held against what they told us before', () => {
  it('passes on what the profile says there now, with what stood there, once it is saved', async () => {
    const { table, repo, usageRepo, crawler, plans } = setup();
    const saved: unknown[] = [];
    const facts = { typedInProfile: vi.fn(async (orgId: string) => (saved.push(stored(table, orgId).fields), ['Classes cost £40'])) };
    const service = new BusinessProfileService(repo, new AiUsageService(usageRepo as never), crawler as never, plans as never, facts as never);
    await service.startFromOwner('org-1', 'Harbour Lane Bakery', 'Birthday cakes from £30', await contextFor(service));
    expect(facts.typedInProfile).toHaveBeenLastCalledWith('org-1', ['Birthday cakes from £30']);
    // and tells them what it takes the place of
    expect(await service.updateField('org-1', 'services', ['Birthday cakes from £30', 'Sourdough classes, £45'])).toMatchObject({ insteadOf: ['Classes cost £40'] });
    expect(facts.typedInProfile).toHaveBeenLastCalledWith('org-1', ['Birthday cakes from £30', 'Sourdough classes, £45'], ['Birthday cakes from £30']);
    expect(JSON.stringify(saved[1])).toContain('£45');
    await service.updateField('org-1', 'services', ['Sourdough classes, £45']);
    expect(facts.typedInProfile).toHaveBeenLastCalledWith('org-1', ['Sourdough classes, £45'], ['Birthday cakes from £30', 'Sourdough classes, £45']);
  });
});

describe('reading a website after starting from the owner’s details and concurrent reads', () => {
  it('keeps the owner’s details when reading a website on top of an existing manual profile', async () => {
    const { table, plans, service } = setup();
    await service.startFromOwner('org-1', 'Harbour Lane Bakery', 'Birthday cakes', await contextFor(service));
    const run = vi.spyOn(service, 'runBuild').mockResolvedValue(undefined);

    const { profile, organizationId } = await service.startBuild('org-1', FIXTURE_ORIGIN, await contextFor(service));
    expect(organizationId).toBe('org-1');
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

  it('refuses a slow website read waiting on DNS if another tab saved first, claiming nothing', async () => {
    const { table, plans, crawler, service } = setup();
    const empty = await contextFor(service);
    const run = vi.spyOn(service, 'runBuild');
    dnsCheck.hook = async () => {
      await service.startFromOwner('org-1', 'Example Tile Repairs', 'Clay tile replacement', empty);
    };

    await expect(service.startBuild('org-1', FIXTURE_ORIGIN, empty)).rejects.toMatchObject({ status: 409 });

    expect(plans.claim).not.toHaveBeenCalled();
    expect(plans.giveBack).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(crawler.crawl).not.toHaveBeenCalled();
    expect(stored(table)).toMatchObject({ status: 'READY', websiteUrl: '' });
    expect(values(stored(table).fields.businessName)).toEqual(['Example Tile Repairs']);
  });

  it('refuses a slow website read waiting on claim if a manual profile landed, returning its ticket once', async () => {
    const { table, plans, crawler, service } = setup();
    const empty = await contextFor(service);
    const run = vi.spyOn(service, 'runBuild');
    plans.claim.mockImplementationOnce(async () => {
      await service.startFromOwner('org-1', 'Example Tile Repairs', 'Clay tile replacement', empty);
      return TICKET;
    });

    await expect(service.startBuild('org-1', FIXTURE_ORIGIN, empty)).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/changed a moment ago/),
    });

    expect(plans.claim).toHaveBeenCalledTimes(1);
    expect(plans.giveBack).toHaveBeenCalledTimes(1);
    expect(plans.giveBack).toHaveBeenCalledWith('org-1', TICKET);
    expect(run).not.toHaveBeenCalled();
    expect(crawler.crawl).not.toHaveBeenCalled();
    expect(stored(table)).toMatchObject({ status: 'READY', websiteUrl: '' });
    expect(values(stored(table).fields.businessName)).toEqual(['Example Tile Repairs']);
  });

  it('lets only one of two simultaneous reads from one empty screen start, returning the loser’s ticket once', async () => {
    const { plans, service } = setup();
    const empty = await contextFor(service);
    let waiting = 0;
    let release!: () => void;
    const bothClaimed = new Promise<void>((resolve) => {
      release = resolve;
    });
    plans.claim.mockImplementation(async () => {
      waiting += 1;
      if (waiting === 2) release();
      await bothClaimed;
      return TICKET;
    });
    const run = vi.spyOn(service, 'runBuild').mockResolvedValue(undefined);

    const results = await Promise.allSettled([
      service.startBuild('org-1', FIXTURE_ORIGIN, empty),
      service.startBuild('org-1', FIXTURE_ORIGIN, empty),
    ]);

    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(lost[0].reason).toMatchObject({ status: 409 });
    expect(run).toHaveBeenCalledTimes(1);
    expect(plans.giveBack).toHaveBeenCalledTimes(1);
    expect(plans.giveBack).toHaveBeenCalledWith('org-1', TICKET);
  });

  it('refuses a concurrent rebuild when an owner field edit lands during claim, returning the ticket once', async () => {
    const context = setup();
    const { table, plans, service } = context;
    await readFromWebsite(context);
    const shown = await contextFor(service);
    const run = vi.spyOn(service, 'runBuild');
    plans.claim.mockImplementationOnce(async () => {
      await service.updateField('org-1', 'phone', ['01234 567890'], shown);
      return TICKET;
    });

    await expect(service.startBuild('org-1', FIXTURE_ORIGIN, shown)).rejects.toMatchObject({
      status: 409,
    });

    expect(plans.giveBack).toHaveBeenCalledTimes(1);
    expect(plans.giveBack).toHaveBeenCalledWith('org-1', TICKET);
    expect(run).not.toHaveBeenCalled();
    expect(stored(table).status).toBe('READY');
    expect(values(stored(table).fields.phone)).toEqual(['01234 567890']);
  });

  it('never accidentally times out a newer read started while a slow request waited on DNS', async () => {
    const { table, repo, plans, service } = setup();
    const run = vi.spyOn(service, 'runBuild');
    let newerStartedAt!: Date;
    dnsCheck.hook = async () => {
      const newer = await startAny(repo, 'org-1', `${FIXTURE_ORIGIN}/`);
      // simulate the newer read looking older than STALE_AFTER_MS by the time DNS finishes
      newerStartedAt = new Date(Date.now() - 11 * 60 * 1000);
      stored(table).buildStartedAt = newerStartedAt;
    };

    // even without a context, the slow request saw null before DNS and must not settle or replace the newer read
    await expect(service.startBuild('org-1', FIXTURE_ORIGIN)).rejects.toMatchObject({ status: 409 });

    expect(plans.claim).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(stored(table)).toMatchObject({ status: 'CRAWLING', buildStartedAt: newerStartedAt });
  });

  it('returns the claimed ticket once and starts nothing if saving the build row fails unexpectedly', async () => {
    const { repo, plans, service } = setup();
    const run = vi.spyOn(service, 'runBuild');
    vi.spyOn(repo, 'startBuild').mockRejectedValueOnce(new Error('db unavailable'));

    await expect(
      service.startBuild('org-1', FIXTURE_ORIGIN, await contextFor(service))
    ).rejects.toThrow('db unavailable');

    expect(plans.giveBack).toHaveBeenCalledTimes(1);
    expect(plans.giveBack).toHaveBeenCalledWith('org-1', TICKET);
    expect(run).not.toHaveBeenCalled();
  });
});

// Business learning read the website already, so the profile uses its pages.
describe('a profile from pages that were already read', () => {
  const url = new URL(`${FIXTURE_ORIGIN}/`);
  const readPages = async () =>
    (await new WebsiteCrawler().crawl(url, { allowPrivate: true, fetchImpl: fixtureFetch })).pages;

  it('fills in an empty profile, reading nothing and using no allowance', async () => {
    const { table, crawler, plans, service } = setup();
    await service.buildFromPages('org-1', url, await readPages());
    expect(stored(table)).toMatchObject({ organizationId: 'org-1', status: 'READY', websiteUrl: url.toString() });
    expect(values(stored(table).fields.services).length).toBeGreaterThan(0);
    expect(crawler.crawl).not.toHaveBeenCalled();
    expect(plans.claim).not.toHaveBeenCalled();
  });

  it('goes again with an erased account, and never one from before that read', async () => {
    const { table, service } = setup();
    const since = new Date();
    await service.buildFromPages('org-1', url, await readPages());
    await service.forgetBuild('org-1', new Date(Date.now() + 60_000));
    expect(stored(table)).toBeTruthy();
    await service.forgetBuild('org-1', since);
    expect(stored(table)).toBeUndefined();
  });

  it('leaves a profile the owner already has alone', async () => {
    const { table, service } = setup();
    await service.startFromOwner('org-1', 'Example Workshop', 'Chair repairs', await contextFor(service));
    const before = structuredClone(stored(table));
    await service.buildFromPages('org-1', url, await readPages());
    expect(stored(table)).toEqual(before);
  });
});

describe('a profile from the owner’s details in the weekly posts', () => {
  it('has enough for a first week, and the writer uses the owner’s words', async () => {
    const { service } = setup();
    const { profile } = await service.startFromOwner(
      'org-1',
      'Holloway Plumbing',
      'Boiler servicing',
      await contextFor(service)
    );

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
    await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', await contextFor(service));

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

// A profile read from the fixture site, ready to check and edit.
const readFromWebsite = async ({ repo, service }: ReturnType<typeof setup>) => {
  const first = await startAny(repo, 'org-1', `${FIXTURE_ORIGIN}/`);
  await service.runBuild('org-1', new URL(`${FIXTURE_ORIGIN}/`), null, new DemoProfileExtractor(), undefined, first.buildStartedAt);
};

// Reading the website again, which fails.
const readAgainFails = async (
  { repo }: ReturnType<typeof setup>,
  url = `${FIXTURE_ORIGIN}/`
) => {
  const again = await startAny(repo, 'org-1', url);
  await repo.failBuild('org-1', 'We could not reach your website.', again.buildStartedAt);
};

describe('a write lands only on the business and profile the screen was showing', () => {
  it('returns organizationId for the screen while leaving getProfile unchanged for other services', async () => {
    const { service } = setup();
    const screen = await service.getProfileForScreen('org-a');
    expect(screen.organizationId).toBe('org-a');
    expect(screen.profile).toBeNull();
    expect(typeof screen.context).toBe('string');
    expect(await service.getProfile('org-a')).toEqual({ profile: null });

    const created = await service.startFromOwner('org-a', 'A Roofing Ltd', 'Roofing', screen.context);
    expect(created.organizationId).toBe('org-a');
    const updated = await service.updateField('org-a', 'phone', ['01234 567890'], created.context);
    expect(updated.organizationId).toBe('org-a');
    expect(Object.keys(await service.getProfile('org-a'))).toEqual(['profile']);
  });

  it('refuses a form filled in for another business before starting a trial or saving anything', async () => {
    const { table, plans, service } = setup();
    // tab A shows business A's empty profile; tab B then switches the
    // signed-in owner to business B, so tab A's next request is for B
    const shownForA = await contextFor(service, 'org-a');
    expect(shownForA).not.toBe(await contextFor(service, 'org-b'));

    await expect(
      service.startFromOwner('org-b', 'Holloway Plumbing', 'Boiler servicing', shownForA)
    ).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/switched to another business/) });
    await expect(service.keepSaved('org-b', shownForA)).rejects.toMatchObject({ status: 409 });
    await expect(service.startBuild('org-b', FIXTURE_ORIGIN, shownForA)).rejects.toMatchObject({ status: 409 });

    expect(table.rows.size).toBe(0);
    // no trial started, no website read taken from B's allowance
    expect(plans.assertActive).not.toHaveBeenCalled();
    expect(plans.claim).not.toHaveBeenCalled();
    // the other screens' answer is unchanged
    expect(await service.getProfile('org-b')).toEqual({ profile: null });
  });

  it('refuses a field edit from another business’s screen, and changes nothing', async () => {
    const { table, service } = setup();
    await service.startFromOwner('org-a', 'A Roofing Ltd', 'Roofing', await contextFor(service, 'org-a'));
    await service.startFromOwner('org-b', 'B Gutters Ltd', 'Guttering', await contextFor(service, 'org-b'));
    const shownForA = await contextFor(service, 'org-a');
    const before = structuredClone(stored(table, 'org-b'));

    await expect(service.updateField('org-b', 'phone', ['01234 567890'], shownForA)).rejects.toMatchObject({
      status: 409,
    });
    expect(stored(table, 'org-b')).toEqual(before);
  });

  it('refuses an older failed-read form after another failed read, keeping the newer owner details', async () => {
    const context = setup();
    const { table, service } = context;
    await failedAfterARead(context);
    // tab A opens on this failed profile...
    const olderForm = await contextFor(service);
    // ...tab B restores the saved details, edits the name, and reading the website again fails too
    await service.keepSaved('org-1', await contextFor(service));
    await service.updateField('org-1', 'businessName', ['Harbour Lane Bakery Ltd'], await contextFor(service));
    await readAgainFails(context);
    const newer = structuredClone(stored(table));
    expect(newer.status).toBe('FAILED');

    await expect(service.startFromOwner('org-1', 'Someone Else', 'Window cleaning', olderForm)).rejects.toMatchObject({
      status: 409,
    });
    await expect(service.keepSaved('org-1', olderForm)).rejects.toMatchObject({ status: 409 });
    expect(stored(table)).toEqual(newer);
    expect(values(stored(table).fields.businessName)).toEqual(['Harbour Lane Bakery Ltd']);
  });

  it('refuses reading the website from an older screen before taking a read from the allowance', async () => {
    const { plans, service } = setup();
    const empty = await contextFor(service);
    await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', empty);
    await expect(service.startBuild('org-1', FIXTURE_ORIGIN, empty)).rejects.toMatchObject({ status: 409 });
    expect(plans.claim).not.toHaveBeenCalled();
  });

  it('saves field edits from the screen in turn, refuses an older version, and still serves screens without a context', async () => {
    const { table, service } = setup();
    await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', await contextFor(service));
    const shown = await contextFor(service);

    const first = await service.updateField('org-1', 'phone', ['01234 567890'], shown);
    expect(values(first.profile.fields.phone)).toEqual(['01234 567890']);
    // the answer carries the context for the next write, as GET would give it
    expect(first.context).toBe(await contextFor(service));
    // the same screen saves another field on top of its own change
    await service.updateField('org-1', 'email', ['hello@example.test'], first.context);

    const before = structuredClone(stored(table));
    await expect(service.updateField('org-1', 'phone', ['07000 000000'], shown)).rejects.toMatchObject({
      status: 409,
    });
    expect(stored(table)).toEqual(before);

    // a screen from before contexts were sent still saves, as it did
    await service.updateField('org-1', 'phone', ['07000 000000']);
    expect(values(stored(table).fields.phone)).toEqual(['07000 000000']);
    expect(values(stored(table).fields.email)).toEqual(['hello@example.test']);
  });
});

describe('a field save that waited behind another change', () => {
  it('saves nothing, rather than putting back the details from before', async () => {
    const context = setup();
    const { table, repo, service } = context;
    await readFromWebsite(context);
    const save = repo.saveFields.bind(repo);
    vi.spyOn(repo, 'saveFields').mockImplementationOnce(async (orgId, seenUpdatedAt, fields) => {
      // while this save waits: reading the website again fails, the owner
      // keeps their saved details, and edits the name in another tab
      await readAgainFails(context);
      await service.keepSaved('org-1', await contextFor(service));
      await service.updateField('org-1', 'businessName', ['Harbour Lane Bakery & Café'], await contextFor(service));
      return save(orgId, seenUpdatedAt, fields);
    });

    await expect(service.updateField('org-1', 'audience', ['Local families'])).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/changed a moment ago/),
    });
    const now = stored(table);
    expect(now.status).toBe('READY');
    expect(values(now.fields.businessName)).toEqual(['Harbour Lane Bakery & Café']);
    expect(values(now.fields.audience)).not.toContain('Local families');
  });
});

describe('after reading the website again failed', () => {
  it('goes back to every saved detail unchanged and restores the earlier source website, using no read, AI or trial', async () => {
    const context = setup();
    const { table, plans, crawler, service } = context;
    // re-read tried a different / mistyped website and failed
    await failedAfterARead(context, 'https://mistyped-site.example.invalid/current');
    const failed = structuredClone(stored(table));
    expect(failed.websiteUrl).toBe('https://mistyped-site.example.invalid/current');
    crawler.crawl.mockClear();

    const { profile, context: next, organizationId } = await service.keepSaved('org-1', await contextFor(service));

    expect(organizationId).toBe('org-1');
    expect(profile).toMatchObject({ status: 'READY', errorMessage: null });
    expect(stored(table).fields).toEqual(failed.fields);
    expect(stored(table).pages).toEqual(failed.pages);
    // restored to the earlier source website, never the failed target
    expect(profile.websiteUrl).toBe(`${FIXTURE_ORIGIN}/`);
    expect(stored(table).websiteUrl).toBe(`${FIXTURE_ORIGIN}/`);
    expect(next).toBe(await contextFor(service));
    expect(plans.assertActive).not.toHaveBeenCalled();
    expect(plans.claim).not.toHaveBeenCalled();
    expect(crawler.crawl).not.toHaveBeenCalled();
  });

  it('clears the failed website address when keeping an earlier manual profile', async () => {
    const context = setup();
    const { table, plans, service } = context;
    await service.startFromOwner('org-1', 'Holloway Plumbing', 'Boiler servicing', await contextFor(service));
    await readAgainFails(context, 'https://typo-site.example.invalid/');
    expect(stored(table)).toMatchObject({ status: 'FAILED', websiteUrl: 'https://typo-site.example.invalid/' });
    plans.assertActive.mockClear();

    const { profile } = await service.keepSaved('org-1', await contextFor(service));

    expect(profile).toMatchObject({ status: 'READY', websiteUrl: '', pages: [], errorMessage: null });
    expect(values(profile.fields.businessName)).toEqual(['Holloway Plumbing']);
    expect(values(profile.fields.services)).toEqual(['Boiler servicing']);
    expect(plans.assertActive).not.toHaveBeenCalled();
  });

  it('recovers even partial saved details unchanged so they can be edited afterwards, and refuses an empty failed read', async () => {
    const context = setup();
    const { table, service } = context;
    // the first read failed: nothing saved yet to go back to
    await emptyFailedRead(context);
    await expect(service.keepSaved('org-1', await contextFor(service))).rejects.toMatchObject({ status: 400 });
    expect(stored(table).status).toBe('FAILED');

    // a partial profile (only an email, no name or services) after a failed re-read
    const partial = emptyFields();
    partial.email = {
      claims: [{ value: 'hello@partial.example', origin: 'website', sources: [{ url: 'https://partial.example/', quote: 'hello@partial.example' }] }],
    };
    stored(table).fields = partial;
    stored(table).pages = [{ url: 'https://partial.example/', title: 'Partial' }];
    stored(table).websiteUrl = 'https://broken-new.example/';

    // manual replacement is disallowed when partial details exist
    await expect(
      service.startFromOwner('org-1', 'Other Business', 'Other work', await contextFor(service))
    ).rejects.toMatchObject({ status: 409 });

    // keeping recovers the partial details and original source website, then fields are editable
    const kept = await service.keepSaved('org-1', await contextFor(service));
    expect(kept.profile).toMatchObject({ status: 'READY', websiteUrl: 'https://partial.example/' });
    expect(values(kept.profile.fields.email)).toEqual(['hello@partial.example']);

    const edited = await service.updateField('org-1', 'businessName', ['Partial Co'], kept.context);
    expect(values(edited.profile.fields.businessName)).toEqual(['Partial Co']);
    expect(values(edited.profile.fields.email)).toEqual(['hello@partial.example']);

    // a profile that is ready already
    await expect(service.keepSaved('org-1', edited.context)).rejects.toMatchObject({ status: 409 });
  });

  it('never drops any of 50 saved services on a failed re-read and recovers all 50 intact', async () => {
    const context = setup();
    const { table, plans, service } = context;
    await readFromWebsite(context);
    const fifty = Array.from({ length: 50 }, (_, i) => `Service ${i + 1}`);
    await service.updateField('org-1', 'services', fifty);
    await readAgainFails(context);
    const failed = structuredClone(stored(table));

    await expect(
      service.startFromOwner('org-1', 'Harbour Lane Bakery', 'Wedding cakes', await contextFor(service))
    ).rejects.toMatchObject({ status: 409 });
    expect(stored(table)).toEqual(failed);
    expect(plans.assertActive).not.toHaveBeenCalled();

    const { profile } = await service.keepSaved('org-1', await contextFor(service));
    expect(values(profile.fields.services)).toHaveLength(50);
    expect(values(profile.fields.services)).toEqual(expect.arrayContaining(fifty));
  });
});
