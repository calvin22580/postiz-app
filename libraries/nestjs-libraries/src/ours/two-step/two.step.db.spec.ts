// OURS (2026-12-27): what only a real PostgreSQL can show about two-step
// login: a code sent many times at once works once, and the second step
// follows a login that an administrator swaps.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));

import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';
import { ErasureRepository } from '@gitroom/nestjs-libraries/ours/erasure/erasure.repository';
import { TwoStepRepository } from './two.step.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

describe.skipIf(!onThisMachine(url))('two-step login on PostgreSQL', () => {
  const people: string[] = [];
  let db: PrismaClient;
  let repository: TwoStepRepository;

  const person = async (providerName: 'LOCAL' | 'GOOGLE' = 'LOCAL') => {
    const { id } = await db.user.create({
      data: { email: `${randomUUID()}@example.test`, password: 'x', providerName, timezone: 0, activated: true }, select: { id: true },
    });
    people.push(id);
    return id;
  };
  const row = (secret = 's') => ({ secret, lastStep: 100, recoveryCodes: ['a', 'b', 'c'] });
  const times = (work: () => Promise<boolean>) =>
    Promise.all(Array.from({ length: 8 }, work)).then((all) => all.filter(Boolean).length);

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    const model = { model: db } as never;
    repository = new TwoStepRepository(model, model, model);
  });
  afterAll(async () => {
    await db?.oursTwoStep.deleteMany({ where: { userId: { in: people } } });
    await db?.user.deleteMany({ where: { id: { in: people } } });
    await db?.$disconnect();
  });

  it('turns on together with ending the earlier sessions, or not at all', async () => {
    const id = await person();
    await repository.turnOn(id, row());
    const { sessionsValidAfter } = (await repository.account(id))!;
    expect(sessionsValidAfter).toBeInstanceOf(Date);
    await expect(repository.turnOn(id, row())).rejects.toMatchObject({ code: 'P2002' });
    expect((await repository.account(id))!.sessionsValidAfter).toEqual(sessionsValidAfter);
  });

  it('takes a code sent eight times at once only once', async () => {
    const id = await person();
    await repository.turnOn(id, row());
    await repository.setOffAt(id, new Date());
    expect(await times(() => repository.useStep(id, 101))).toBe(1);
    expect(await repository.useStep(id, 100)).toBe(false);
    expect(await times(() => repository.useRecoveryCode(id, ['a', 'b', 'c'], 'b'))).toBe(1);
    expect(await repository.find(id)).toMatchObject({ lastStep: 101, recoveryCodes: ['a', 'c'], offAt: null });
  });

  it('is turned off for a lost phone only by the request that is still open', async () => {
    const id = await person();
    await repository.turnOn(id, row());
    const offAt = new Date('2026-12-30T12:00:00.123Z');
    expect(await repository.turnOff(id, offAt)).toBe(false);
    await repository.setOffAt(id, offAt);
    expect(await times(() => repository.turnOff(id, offAt))).toBe(1);
  });

  it('moves with the login, both ways, when an administrator swaps two', async () => {
    const [a, b] = [await person(), await person('GOOGLE')];
    const users = new UsersRepository({ model: db } as never, { model: db } as never);
    await repository.turnOn(a, row('of a'));
    await repository.setOffAt(a, new Date());
    await users.switchUserCredentials(a, b);
    expect(await repository.find(a)).toBeNull();
    expect(await repository.find(b)).toMatchObject({ secret: 'of a', offAt: null });
    await repository.turnOn(a, row('of b'));
    await users.switchUserCredentials(a, b);
    expect(await repository.find(a)).toMatchObject({ secret: 'of a' });
    expect(await repository.find(b)).toMatchObject({ secret: 'of b' });
  });

  it('goes with a deleted account and stays with the others', async () => {
    const [gone, here] = [await person(), await person()];
    for (const id of [gone, here]) await repository.turnOn(id, row());
    await db.user.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    const model = { model: db } as never;
    await new ErasureRepository(model, model, model).eraseTwoStep();
    expect(await repository.find(gone)).toBeNull();
    expect(await repository.find(here)).not.toBeNull();
  });
});
