// OURS (2026-12-25): approving a blog post for the owner's website on a real
// PostgreSQL (B2): the approval, the link and the calendar post are saved
// together or not at all, and presses at the same moment make one post.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see ours/plans/plan.billing.db.spec.ts).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/profile/business.profile.service', () => ({ BusinessProfileService: class {} }));

import { BlogPostService } from './blog.post.service';
import { BlogPostRepository } from './blog.post.repository';
import { CalendarRepository } from '../plans/calendar.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

describe.skipIf(!onThisMachine(url))('sending a blog post on PostgreSQL', () => {
  let db: PrismaClient;
  let service: BlogPostService;
  let repo: BlogPostRepository;
  let plans: { claim: ReturnType<typeof vi.fn>; giveBack: ReturnType<typeof vi.fn> };
  // runs inside the transaction, after the calendar post is written
  let during: () => Promise<unknown>;
  const orgs: string[] = [];

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    await db.$connect();
  });
  beforeEach(() => {
    vi.stubEnv('OURS_BLOG_POSTS', 'true');
    vi.stubEnv('OURS_BLOG_TO_SITE', 'true');
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    during = async () => undefined;
    const model = { model: db } as never;
    repo = new BlogPostRepository(model);
    plans = {
      claim: vi.fn(async (_org: string, metric: string) => ({ metric, period: '2026-12-01' })),
      giveBack: vi.fn(async () => undefined),
    };
    const posts = {
      mapTypeToPost: async (body: unknown) => body,
      validatePosts: async () => [{ valid: true, errors: true }],
      createPost: async (organizationId: string, body: any, _method: string, _keep: boolean, calendar: any) => {
        const [post] = body.posts;
        await calendar(post, async (tx: PrismaClient) => {
          const saved = await tx.post.create({
            data: {
              organizationId,
              integrationId: post.integration.id,
              publishDate: new Date(`${body.date}Z`),
              content: post.value[0].content,
              settings: JSON.stringify(post.settings),
              group: post.group,
            },
          });
          await during();
          return { posts: [saved] };
        });
      },
    };
    service = new BlogPostService(
      repo,
      { getProfile: async () => ({ profile: null as unknown }) } as never,
      {} as never,
      { ...plans, allowance: async () => ({ used: 0, limit: 1, resetsOn: null as string | null }) } as never,
      { record: async (): Promise<unknown> => null } as never,
      {} as never,
      { getIntegrationsList: (organizationId: string) => db.integration.findMany({ where: { organizationId } }) } as never,
      posts as never,
      new CalendarRepository(model, model)
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    if (!db) return;
    const where = { organizationId: { in: orgs } };
    await db.oursBlogPost.deleteMany({ where });
    await db.post.deleteMany({ where });
    await db.integration.deleteMany({ where });
    await db.organization.deleteMany({ where: { id: { in: orgs } } });
    await db.$disconnect();
  });

  const business = async (status: 'PENDING_APPROVAL' | 'APPROVED' = 'PENDING_APPROVAL') => {
    const { id: organizationId } = await db.organization.create({ data: { name: 'Kett Plumbing' } });
    orgs.push(organizationId);
    const { id: integrationId } = await db.integration.create({
      data: {
        organizationId,
        internalId: randomUUID(),
        name: 'kettplumbing.example',
        providerIdentifier: 'wordpress',
        type: 'article',
        token: 'made-up',
      },
    });
    const post = await db.oursBlogPost.create({
      data: { organizationId, status, title: 'Boiler checks', description: 'What we check.', body: 'We check boilers.' },
    });
    const send = () =>
      service.send(organizationId, post.id, { version: post.updatedAt.toISOString(), integrationId, draft: true });
    const now = async () => ({
      blog: await db.oursBlogPost.findUniqueOrThrow({ where: { id: post.id } }),
      calendar: await db.post.findMany({ where: { organizationId } }),
    });
    return { organizationId, post, send, now };
  };

  it.each(['PENDING_APPROVAL', 'APPROVED'] as const)('makes one calendar post from five presses at once (%s)', async (status) => {
    const { send, now } = await business(status);
    const results = await Promise.allSettled(Array.from({ length: 5 }, send));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const { blog, calendar } = await now();
    expect(calendar).toHaveLength(1);
    expect(blog).toMatchObject({ status: 'APPROVED', sitePostId: calendar[0].id });
    // every other press that took an allowance gave it back
    expect(plans.giveBack).toHaveBeenCalledTimes(plans.claim.mock.calls.length - 1);
  });

  it('saves nothing when the words change while it is being approved', async () => {
    const { organizationId, post, send, now } = await business();
    during = () =>
      repo.editWords(organizationId, post.id, { title: 'New', description: 'New', body: 'New words.' }, post.updatedAt);
    await expect(send()).rejects.toMatchObject({ status: 409 });
    const { blog, calendar } = await now();
    expect(calendar).toHaveLength(0);
    expect(blog).toMatchObject({ status: 'PENDING_APPROVAL', body: 'New words.', sitePostId: null, approvedAt: null });
    expect(plans.giveBack).toHaveBeenCalledTimes(1);
  });

  it('never replaces an edit with a rewrite written from older words', async () => {
    const { organizationId, post, now } = await business();
    const from = { title: post.title, description: post.description, body: post.body };
    await repo.editWords(organizationId, post.id, { ...from, body: 'My own words.' }, post.updatedAt);
    const rewrite = { ...from, body: 'Rewritten.', facts: [] as never, previous: { ...from, facts: [] as never, editedAt: null as Date | null } };
    expect(await repo.saveRewrite(organizationId, post.id, from, rewrite)).toBe(false);
    expect((await now()).blog.body).toBe('My own words.');
  });
});
