// OURS (2026-12-22): the owner's change and the run that sends the post, at the
// same moment, on a disposable PostgreSQL socket (as calendar.retries.spec.ts):
// one of them always gives way.
import { statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { type Prisma, PrismaClient } from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const activity = vi.hoisted(() => ({ info: undefined as object }));
vi.mock('@temporalio/activity', async (original) => ({
  ...await original<typeof import('@temporalio/activity')>(),
  Context: { current: () => activity },
}));

import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { assertChangeable } from './calendar.intent';
import { chargedPlace, monthIsFull, returnPlace, takePlace } from './charged.posts';
import { asOneStep, canEndRuns, clearSends, currentSend, sendOnce } from './post.send';

const socket = process.env.OURS_CALENDAR_TEST_SOCKET;
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!socket)('a change while the post is due', () => {
  if (socket && (!/^\/(?:private\/)?tmp\/kn-db\.\w{8}$/.test(socket) || !statSync(socket + '/.s.PGSQL.55737').isSocket())) {
    throw new Error('Expected the disposable PostgreSQL socket');
  }
  const datasourceUrl = 'postgresql://localqa@localhost:55737/postgres?schema=calendar_test&host=' + socket;
  const calendar = new PrismaClient({ datasourceUrl });
  const worker = new PrismaClient({ datasourceUrl });
  afterAll(() => Promise.all([calendar.$disconnect(), worker.$disconnect()]));

  const publish = vi.fn();
  let organizationId: string;
  let id: string;

  const send = (group = 'group') => sendOnce(
    worker, { identifier: 'example', sending: { publishes: () => true } }, organizationId, 'post', { id, group },
    async () => {
      await currentSend()!.claim();
      publish(group);
      return [{ id, postId: 'live', releaseURL: '', status: 'success' }];
    }
  ).then(() => 'sent', (err) => err.details?.[0]?.outcome ?? err.message);

  // What each of the owner's changes does to the post, after the same check.
  const move = (tx: Prisma.TransactionClient) =>
    tx.post.update({ where: { id }, data: { publishDate: new Date(Date.now() + 7 * DAY) } });
  const edit = (tx: Prisma.TransactionClient) => tx.post.update({ where: { id }, data: { group: 'edited', content: 'New words' } });
  const remove = (tx: Prisma.TransactionClient) => tx.post.update({ where: { id }, data: { deletedAt: new Date() } });
  const save = (write: () => Promise<unknown>, change: typeof move) => calendar.$transaction(async tx => {
    await assertChangeable(tx, organizationId, id);
    await write();
    return change(tx);
  }, { isolationLevel: 'RepeatableRead' }).then(() => 'saved', (err) => err.code ?? err.response?.message);

  beforeEach(async () => {
    publish.mockReset();
    organizationId = (await calendar.organization.create({ data: { name: 'Bakery' } })).id;
    id = randomUUID();
    const channel = await calendar.integration.create({ data: {
      internalId: randomUUID(), organizationId, name: 'Bakery', providerIdentifier: 'example', type: 'social', token: '',
    } });
    await calendar.post.create({ data: {
      id, organizationId, integrationId: channel.id, group: 'group', content: 'Fresh bread', image: '[]', settings: '{}',
      publishDate: new Date(Date.now() - 1000),
    } });
    activity.info = { workflowExecution: { workflowId: 'post_' + id, runId: 'run' }, workflowType: 'oursPostWorkflowV1' };
  });

  it.each([['move', move], ['edit', edit], ['deletion', remove]])('refuses a %s that was already checked when the run claimed the post', async (_, change) => {
    expect(await save(async () => expect(await send()).toBe('sent'), change)).toBe('P2034');
    expect(publish).toHaveBeenCalledTimes(1);
    expect(await calendar.post.findUniqueOrThrow({ where: { id } })).toMatchObject({ group: 'group', deletedAt: null });
  });

  it.each([['move', move], ['edit', edit], ['deletion', remove]])('sends nothing when a %s was written first', async (_, change) => {
    let run: Promise<string>;
    await calendar.$transaction(async tx => {
      await assertChangeable(tx, organizationId, id);
      await change(tx);
      run = send();
      // the run has claimed the post and waits for this change
      await vi.waitFor(async () => expect(await calendar.oursPostSend.count({ where: { postId: id, state: 'SENDING' } })).toBe(1));
      expect(publish).not.toHaveBeenCalled();
    }, { isolationLevel: 'RepeatableRead' });
    expect(await run!).toBe('withdrawn');
    expect(publish).not.toHaveBeenCalled();
    expect(await calendar.oursPostSend.findMany({ where: { postId: id } })).toMatchObject([{ state: 'PREPARING' }]);
  });

  it('sends the saved version once the change is in', async () => {
    await save(async () => {}, edit);
    expect(await send()).toBe('withdrawn');
    await clearSends(calendar, organizationId, id);
    activity.info = { workflowExecution: { workflowId: 'post_' + id, runId: 'next' }, workflowType: 'oursPostWorkflowV1' };
    expect(await send('edited')).toBe('sent');
    expect(publish.mock.calls).toEqual([['edited']]);
  });

  it('looks again, and then refuses, when the run overtakes a change outside the calendar’s own save', async () => {
    const change = vi.fn(async (tx: Prisma.TransactionClient) => {
      await assertChangeable(tx, organizationId, id);
      if (change.mock.calls.length === 1) expect(await send()).toBe('sent');
      return remove(tx);
    });
    await expect(asOneStep(calendar, change)).rejects.toMatchObject({ response: { postSending: true } });
    expect(change).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('gives way for a comment too, whichever of the two comes first', async () => {
    const { integrationId } = await calendar.post.findUniqueOrThrow({ where: { id } });
    const reply = randomUUID();
    await calendar.post.create({ data: {
      id: reply, organizationId, integrationId, group: 'group', parentPostId: id, content: 'Open till six', image: '[]', settings: '{}', publishDate: new Date(),
    } });
    await calendar.post.update({ where: { id }, data: { state: 'PUBLISHED' } });
    const comment = () => sendOnce(
      worker, { identifier: 'example', sending: { publishes: () => true } }, organizationId, 'comment', { id: reply, group: 'group' },
      async () => {
        await currentSend()!.claim();
        publish('comment');
        return [{ id: reply, postId: 'live', releaseURL: '', status: 'success' }];
      }
    ).then(() => 'sent', (err) => err.details?.[0]?.outcome ?? err.message);
    const removeAll = (tx: Prisma.TransactionClient) => tx.post.updateMany({ where: { organizationId, group: 'group' }, data: { deletedAt: new Date() } });

    let run: Promise<string>;
    await calendar.$transaction(async tx => {
      await assertChangeable(tx, organizationId, id);
      await removeAll(tx);
      run = comment();
      await vi.waitFor(async () => expect(await calendar.oursPostSend.count({ where: { postId: reply, state: 'SENDING' } })).toBe(1));
    }, { isolationLevel: 'RepeatableRead' });
    expect(await run!).toBe('withdrawn');
    expect(publish).not.toHaveBeenCalled();

    await calendar.post.updateMany({ where: { organizationId }, data: { deletedAt: null } });
    await expect(calendar.$transaction(async tx => {
      await assertChangeable(tx, organizationId, id);
      expect(await comment()).toBe('sent');
      return removeAll(tx);
    }, { isolationLevel: 'RepeatableRead' })).rejects.toMatchObject({ code: 'P2034' });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  // The public API, the assistant connector and a change of status bring no
  // transaction of their own. The run gets in right after their check.
  const overtaken = calendar.$extends({ query: { oursPostSend: { async findMany({ args, query }) {
    const rows = await query(args);
    await send();
    return rows;
  } } } });
  const posts = new PostsRepository({ model: overtaken } as never, null!, null!, null!, null!, null!, null!);
  const later = new Date(Date.now() + 7 * DAY).toISOString();
  it.each([
    ['new date', () => posts.changeDate(organizationId, id, later, false, 'update')],
    ['new schedule', () => posts.changeDate(organizationId, id, later, false)],
    ['draft', () => posts.changeState(id, 'DRAFT', undefined, undefined, organizationId)],
    ['deletion', () => posts.deletePost(organizationId, 'group')],
  ])('refuses a %s from elsewhere when the run gets in between its check and its write', async (_, change) => {
    await expect(change()).rejects.toMatchObject({ response: { postSending: true } });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(await calendar.post.findUniqueOrThrow({ where: { id } })).toMatchObject({ state: 'QUEUE', deletedAt: null });
  });

  it('is not sent by an old series once that may be ended, however close the two come', async () => {
    const seen = [];
    for (let round = 0; round < 20; round++) {
      activity.info = { workflowExecution: { workflowId: `post_${id}_${round}`, runId: 'old' }, workflowType: 'postWorkflowV113' };
      let ended: Promise<boolean>;
      const sent = await sendOnce(
        worker, { identifier: 'example', sending: { publishes: () => true } }, organizationId, 'post', { id, group: 'group' },
        async () => {
          if (round % 2) ended = canEndRuns(calendar, organizationId, id);
          const claim = currentSend()!.claim();
          if (!(round % 2)) ended = canEndRuns(calendar, organizationId, id);
          await claim;
          return [{ id, postId: 'live', releaseURL: '', status: 'success' }];
        }
      ).then(() => true, () => false);
      seen.push([sent, await ended!]);
      await calendar.oursPostSend.deleteMany({ where: { organizationId } });
    }
    for (const [sent, ended] of seen) expect(sent).toBe(!ended);
  });

  it('is sent by one of two runs that start together', async () => {
    const outcomes = await Promise.all([send(), send()]);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(outcomes).toContain('sent');
  });

  it('has no more places in a month than the platform’s number, however many are sent at once', async () => {
    const place = chargedPlace(organizationId, 'example');
    const taken = await Promise.all(Array.from({ length: 20 }, () => takePlace(worker, place, 5)));
    expect(taken.filter(Boolean)).toHaveLength(5);
    expect(await monthIsFull(worker, place, 5)).toBe(true);
    await returnPlace(worker, place);
    expect(await monthIsFull(worker, place, 5)).toBe(false);
    expect(await takePlace(worker, place, 5)).toBe(true);
  });
});
