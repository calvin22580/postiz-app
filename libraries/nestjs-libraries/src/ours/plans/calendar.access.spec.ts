// OURS (2026-12-15): a snapshot read cannot detect concurrent revocation.
// Opt in only on a fresh, disposable calendar_test cluster. No app URL.
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { expect, it, onTestFinished } from 'vitest';
import { CalendarRepository } from './calendar.repository';
import { calendarSession, type CalendarRequest } from './calendar.editor';

const socket = process.env.OURS_CALENDAR_TEST_SOCKET;
function storage() {
  if (!socket || !/^\/(?:private\/)?tmp\/kn-db\.\w{8}$/.test(socket) || !statSync(socket + '/.s.PGSQL.55737').isSocket()) {
    throw new Error('Expected the disposable PostgreSQL socket');
  }
  const model = new PrismaClient({
    datasourceUrl: 'postgresql://localqa@localhost:55737/postgres?schema=calendar_test&host=' + socket,
  });
  onTestFinished(() => model.$disconnect());
  return model;
}

it.skipIf(!socket).each(['reinvite', 'reset'])('PostgreSQL rolls back an assistant save after a concurrent %s', async change => {
  const model = storage();
  const other = storage();
  const db = { model } as never;
  const calendar = new CalendarRepository(db, db);
  const org = await model.organization.create({ data: { name: 'Fictional bakery' }, select: { id: true } });
  const user = await model.user.create({
    data: { email: randomUUID() + '@example.invalid', providerName: 'LOCAL', timezone: 0 },
    select: { id: true, sessionsValidAfter: true },
  });
  const organizationId = org.id;
  const data = { organizationId, userId: user.id };
  await model.userOrganization.create({ data });
  const channel = await model.integration.create({
    data: { organizationId, name: 'Example', providerIdentifier: 'sandbox', type: 'social', internalId: randomUUID(), token: '' },
    select: { id: true },
  });
  const post = await model.post.create({
    data: {
      organizationId, integrationId: channel.id, state: 'DRAFT', creationMethod: 'MCP',
      group: randomUUID(), content: 'Original', publishDate: new Date('2031-01-01'),
    },
  });
  const session = calendarSession(org.id, { user, cookies: { auth: randomUUID() } } as CalendarRequest);
  const member = await calendar.member(org.id, session);
  const where = { id: post.id, organizationId };
  const save = calendar.save(org.id, post, async tx => {
    if (change === 'reinvite') {
      await other.userOrganization.delete({ where: { userId_organizationId: data } });
      await other.userOrganization.create({ data });
    } else {
      await other.user.updateMany({
        where: { id: user.id, organizations: { some: data } },
        data: { sessionsValidAfter: new Date() },
      });
    }
    return tx.post.update({ where, data: { state: 'QUEUE' } });
  }, member);
  await expect(save).rejects.toMatchObject({ status: 409 });
  expect(await other.post.findFirstOrThrow({ where })).toEqual(post);
});
