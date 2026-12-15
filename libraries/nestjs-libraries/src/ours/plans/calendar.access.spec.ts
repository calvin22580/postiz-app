// OURS (2026-12-15): a snapshot read cannot detect concurrent revocation.
// Opt in only on a fresh, disposable calendar_test cluster. No app URL.
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { expect, it, onTestFinished, vi } from 'vitest';
import { CalendarRepository } from './calendar.repository';
import type { Post as Edit } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { calendarSession, checkCalendarEdits, type CalendarRequest } from './calendar.editor';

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

async function fixture() {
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
  const session = calendarSession(org.id, { user, cookies: { auth: randomUUID() } } as unknown as CalendarRequest);
  const member = await calendar.member(org.id, session);
  const where = { id: post.id, organizationId };
  return { calendar, model, other, org, post, session, member, where, data, user };
}

it.skipIf(!socket).each(['reinvite', 'reset'])('PostgreSQL rolls back an assistant save after a concurrent %s', async change => {
  const { calendar, other, org, post, member, where, data, user } = await fixture();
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

it.skipIf(!socket).each(['before', 'during'])('refuses a reply moved to an assistant %s a WEB transaction', async timing => {
  const { calendar, model, other, org, post, session } = await fixture();
  const organizationId = org.id;
  const web = (group: string, parentPostId?: string) => model.post.create({
    data: {
      organizationId, integrationId: post.integrationId, state: 'DRAFT', creationMethod: 'WEB',
      group, parentPostId, content: 'Ordinary', publishDate: post.publishDate,
    },
  });
  const destination = await web(randomUUID());
  const reply = await web(destination.group, destination.id);
  const edit = {
    group: destination.group, integration: { id: destination.integrationId }, settings: {} as Edit['settings'],
    value: [destination, reply].map(({ id, content }) => ({ id, content, delay: 0, image: [] })),
  } satisfies Edit;
  const existing = await calendar.existing(org.id, [edit]);
  checkCalendarEdits([edit], existing, session);
  const where = { id: reply.id, organizationId };
  const move = () => other.post.update({ where, data: { group: post.group, parentPostId: post.id } });
  if (timing === 'before') await move();
  const attempted = vi.fn();
  const save = calendar.save(org.id, destination, async tx => {
    attempted();
    if (timing === 'during') await move();
    return tx.post.update({ where, data: { content: 'Stale edit' } });
  }, undefined, { post: edit, existing, session });
  await expect(save).rejects.toMatchObject({ status: 409 });
  expect(attempted).toHaveBeenCalledTimes(timing === 'before' ? 0 : 1);
  expect(await other.post.findFirstOrThrow({ where })).toMatchObject({
    content: reply.content, group: post.group, parentPostId: post.id,
  });
});

it.skipIf(!socket)('resolves a deep WEB reply even when only another checked group is submitted', async () => {
  const { calendar, model, org, post, session, member } = await fixture();
  const create = (group: string, parentPostId?: string) => model.post.create({
    data: {
      organizationId: org.id, integrationId: post.integrationId, state: 'DRAFT',
      creationMethod: parentPostId ? 'WEB' : 'MCP', parentPostId,
      group, content: 'Draft', publishDate: post.publishDate,
    },
  });
  const first = await create(post.group, post.id);
  const second = await create(post.group, first.id);
  const deep = await create(post.group, second.id);
  const other = await create(randomUUID());
  const edit = (root: typeof post) => ({
    group: root.group, integration: { id: root.integrationId }, settings: {} as Edit['settings'],
    calendarCheck: session.check(root, member),
    value: [root, deep].map(({ id, content }) => ({ id, content, delay: 0, image: [] })),
  });
  const wrong = [edit(other)];
  const existing = await calendar.existing(org.id, wrong);
  expect(() => checkCalendarEdits(wrong, existing, session, member)).toThrow(/reopen/);
  const own = [edit(post)];
  checkCalendarEdits(own, await calendar.existing(org.id, own), session, member);
});

it.skipIf(!socket)('reclaims a rolled-back save ID only after rechecking unchanged assistant access', async () => {
  const { calendar, other, org, post, member, session, where, data } = await fixture();
  const request: Edit & { calendarCheck: string } = {
    integration: { id: post.integrationId }, group: post.group, settings: {} as Edit['settings'],
    value: [{ id: post.id, content: post.content, delay: 0, image: [] }], calendarCheck: session.check(post, member),
  };
  const existing = await calendar.existing(org.id, [request]);
  const attempt = { integrationId: post.integrationId, saveId: randomUUID() };
  let writes = 0;
  const save = () => calendar.save(org.id, post, async tx => {
    if (++writes === 1) {
      // A different Calendar write takes the same membership lock, with
      // no actual version change. The original snapshot must roll back.
      await other.userOrganization.updateMany({ where: data, data: { updatedAt: member.updatedAt } });
    }
    return { posts: [await tx.post.update({ where, data: { state: 'QUEUE' } })] };
  }, member, { post: request, existing, session, attempt });
  await save();
  await expect(save()).rejects.toMatchObject({ status: 409, response: { calendarAlreadySaved: true } });
  expect(writes).toBe(2);
  expect(await other.oursCalendarSave.count({ where: { organizationId: org.id, ...attempt } })).toBe(1);
  expect(await other.post.findFirstOrThrow({ where })).toMatchObject({ state: 'QUEUE' });
});
