// OURS (2026-12-17): only the disposable PostgreSQL socket.
import { statSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import * as capability from '@gitroom/nestjs-libraries/ours/publishing/facebook.capability';
import { it, onTestFinished, vi } from 'vitest';
import type { PostActivity } from '../activities/post.activity';

const socket = process.env.OURS_FACEBOOK_TEST_SOCKET;
export const pg = it.skipIf(!socket);
export function client() {
  if (
    !socket ||
    !/^\/tmp\/kn-fb\.\w{8}$/.test(socket) ||
    !statSync(socket + '/.s.PGSQL.55738').isSocket()
  ) {
    throw new Error('Expected a disposable PostgreSQL socket');
  }
  const db = new PrismaClient({
    datasourceUrl:
      'postgresql://localqa@localhost:55738/postgres?schema=facebook_test&connection_limit=2&host=' +
      socket,
  });
  onTestFinished(() => db.$disconnect());
  return db;
}

// OURS (2026-12-22): the record of sends (post.send.ts) answers a repeated send
// before the Page guard is asked. Forget it each time, so the tests show that
// the guard also holds on its own.
export function withoutRecord(worker: PostActivity, db: PrismaClient) {
  for (const name of ['postSocial', 'postSocialPending', 'finalizePost', 'postComment'] as const) {
    const run = worker[name].bind(worker) as (...args: unknown[]) => Promise<never>;
    worker[name] = async (...args: unknown[]) => {
      const organizationId = args.map((arg) => (arg as { organizationId?: string })?.organizationId).find(Boolean);
      if (organizationId) await db.oursPostSend.deleteMany({ where: { organizationId } });
      return run(...args);
    };
  }
}

// Tests reuse one fictional numeric Page on the disposable socket.
export async function enrol(db: PrismaClient, data: {
  organizationId: string; integrationId: string; pageId: string; ownerId: string;
}) {
  const { organizationId, ownerId, integrationId, pageId } = data;
  const where = { organizationId };
  const audit = { actor: 'fixture', reason: 'simulated dispatch' };
  const { generation } = await db.oursFacebookScope.create({ data: { ...where, ownerId, customer: false, ...audit } });
  const { id: membershipId } = await db.userOrganization.findFirstOrThrow({ where: { ...where, userId: ownerId } });
  const { updatedAt: connectedAt } = await db.integration.findFirstOrThrow({ where: { ...where, id: integrationId } });
  await db.oursFacebookPilot.create({ data });
  const { id: grantId } = await db.oursFacebookGrant.create({
    data: { ...data, ...audit, membershipId, generation, connectedAt, boot: 'fixture', active: 'PILOT' },
  });
  await db.oursFacebookControl.create({
    data: { slot: 'PILOT', lastOrganizationId: organizationId, lastGrantId: grantId },
  });
  // Exercise older activation-loss cases by toggling only a mock capability.
  vi.spyOn(capability, 'pilotBoot').mockImplementation(() =>
    process.env.OURS_FACEBOOK_PILOT === JSON.stringify([organizationId, integrationId, pageId, ownerId])
      ? 'fixture' : undefined);

  onTestFinished(async () => {
    await db.oursFacebookIntent.deleteMany({ where });
    await db.oursFacebookControl.deleteMany({ where: { lastOrganizationId: organizationId } });
    await db.oursFacebookGrant.deleteMany({ where });
    await db.oursFacebookPilot.deleteMany({ where: data });
  });
  return grantId;
}
