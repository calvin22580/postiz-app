// OURS (2026-12-24): only a real PostgreSQL shows that this can never remove a
// working channel, even when a Page is chosen at the same moment. The channels
// are finished and flagged by upstream's own repository.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));

import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';
import { UnfinishedChannelRepository } from './unfinished.channel.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

describe.skipIf(!onThisMachine(url))('removing an unfinished channel on PostgreSQL', () => {
  const clients: PrismaClient[] = [];
  const orgs: string[] = [];
  let db: PrismaClient;
  let org: string;
  let repository: UnfinishedChannelRepository;
  let upstream: IntegrationRepository;

  // a login with no Page chosen yet, as a connect saves it
  const login = async (fields: object = {}) => {
    const internalId = randomUUID();
    const { id } = await db.integration.create({
      data: {
        organizationId: org, internalId, rootInternalId: internalId, name: 'Login', providerIdentifier: 'facebook',
        type: 'social', token: 'test', inBetweenSteps: true, ...fields,
      },
      select: { id: true },
    });
    return { id, providerIdentifier: 'facebook', internalId };
  };
  const post = (integrationId: string, fields: object = {}) => db.post.create({
    data: { organizationId: org, integrationId, publishDate: new Date(), content: '', group: randomUUID(), ...fields },
  });
  const choosePage = (channel: Awaited<ReturnType<typeof login>>) => upstream.updateIntegration(channel.id, {
    organizationId: org, internalId: `page-${randomUUID()}`, name: 'Page', token: 'page', inBetweenSteps: false,
  }, channel);
  const row = (id: string) => db.integration.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    for (let i = 0; i < 2; i++) {
      const client = new PrismaClient({ datasources: { db: { url } } });
      await client.$connect();
      clients.push(client);
    }
    db = clients[0];
    const [mine, theirs] = clients.map((client) => ({ model: client }) as never);
    repository = new UnfinishedChannelRepository(mine);
    const encryption = { encryptFields: async (fields: object) => fields } as never;
    upstream = new IntegrationRepository(theirs, theirs, theirs, theirs, theirs, theirs, encryption);
  });
  beforeEach(async () => {
    org = (await db.organization.create({ data: { name: 'Business' }, select: { id: true } })).id;
    orgs.push(org);
  });
  afterAll(async () => {
    const where = { organizationId: { in: orgs } };
    await db?.post.deleteMany({ where });
    await db?.integration.deleteMany({ where });
    await db?.organization.deleteMany({ where: { id: { in: orgs } } });
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it('removes a login with no Page chosen, once, and only in its own business', async () => {
    const channel = await login();
    const other = await login();
    expect(await repository.find(randomUUID(), channel.id)).toBeNull();
    expect(await repository.remove(randomUUID(), channel.id, channel)).toBe(false);
    expect(await repository.remove(org, channel.id, channel)).toBe(true);
    expect(await repository.remove(org, channel.id, channel)).toBe(false);
    expect(await repository.find(org, channel.id)).toBeNull();
    expect((await row(channel.id)).deletedAt).not.toBeNull();
    expect((await row(other.id)).deletedAt).toBeNull();
  });

  it('leaves a finished channel, also once a failed login has flagged it', async () => {
    const channel = await login();
    await choosePage(channel);
    const finished = await row(channel.id);
    for (const read of [channel, finished]) expect(await repository.remove(org, channel.id, read)).toBe(false);
    await upstream.setBetweenRefreshSteps(channel.id);
    for (const read of [channel, finished]) expect(await repository.remove(org, channel.id, read)).toBe(false);
    expect((await row(channel.id)).deletedAt).toBeNull();
  });

  // connected long ago: the Page's id is also saved as the login's
  it('leaves an older channel that looks unfinished, by its posts or its flag', async () => {
    const posted = await login();
    await post(posted.id);
    const cleared = await login();
    await post(cleared.id, { deletedAt: new Date() });
    const quiet = await login({ inBetweenSteps: false });
    for (const channel of [posted, cleared, quiet]) {
      expect(await repository.remove(org, channel.id, channel)).toBe(false);
      expect((await row(channel.id)).deletedAt).toBeNull();
    }
  });

  it('waits for a Page that is being saved, then leaves the channel', async () => {
    const channel = await login();
    let removing: Promise<boolean> | undefined;
    let answered = false;
    await clients[1].$transaction(async (tx) => {
      await tx.integration.update({ where: { id: channel.id }, data: { internalId: `page-${randomUUID()}`, inBetweenSteps: false } });
      removing = repository.remove(org, channel.id, channel).finally(() => (answered = true));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(answered).toBe(false);
    });
    expect(await removing).toBe(false);
    expect((await row(channel.id)).deletedAt).toBeNull();
  });

  it('never removes a channel whose Page is chosen at the same moment', async () => {
    let chosen = 0;
    for (let i = 0; i < 40; i++) {
      const channel = await login();
      const read = (await repository.find(org, channel.id))!;
      const [page] = await Promise.all([choosePage(channel), repository.remove(org, channel.id, read)]);
      if (!page) continue;
      chosen++;
      expect(await row(channel.id)).toMatchObject({ deletedAt: null, inBetweenSteps: false, name: 'Page' });
    }
    expect(chosen).toBeGreaterThan(0);
  });
});
