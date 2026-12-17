// OURS (2026-12-17): only the disposable PostgreSQL socket.
import { statSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { it, onTestFinished } from 'vitest';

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

// Tests reuse one fictional numeric Page on the disposable socket.
export async function enrol(db: PrismaClient, data: {
  organizationId: string; integrationId: string; pageId: string; ownerId: string;
}) {
  await db.oursFacebookPilot.create({ data });
  onTestFinished(async () => {
    await db.oursFacebookPilot.deleteMany({ where: data });
  });
}
