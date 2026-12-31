// OURS (2026-12-27): who has two-step login on (the database), and what lasts
// minutes (Redis): sign-ins waiting for their code, a set-up not finished yet
// and the counts of tries. Redis sees digests, never a ticket or a user id,
// and what it holds is encrypted by the service. Fails closed without it.
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { TRIAL_ATTEMPT } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';
import { CODE_LIMITS, SETUP_SECONDS, TICKET_SECONDS, TICKET_TRIES } from './two.step';

const PREFIX = 'ours:two-step:v1';

export const twoStepDigest = (purpose: string, value: string) => {
  if (!process.env.JWT_SECRET?.trim()) throw new ServiceUnavailableException();
  return createHmac('sha256', process.env.JWT_SECRET).update(`kanosena-two-step-${purpose}-v1\0${value}`).digest('hex');
};

const ticketKey = (ticket: string) => `${PREFIX}:ticket:${twoStepDigest('ticket', ticket)}`;
const triesKey = (ticket: string) => `${PREFIX}:tries:${twoStepDigest('ticket', ticket)}`;
const setupKey = (userId: string) => `${PREFIX}:setup:${twoStepDigest('setup', userId)}`;
// A new password starts the counts again, so someone who only has the old one
// can't keep the owner out.
const limitKeys = ({ id, sessionsValidAfter }: { id: string; sessionsValidAfter: Date | null }) =>
  CODE_LIMITS.map(({ name }) => `${PREFIX}:${name}:${twoStepDigest('limit', `${id}\0${+(sessionsValidAfter ?? 0)}`)}`);

const count = async (keys: string[], limits: readonly { limit: number; seconds: number }[]) =>
  (await strictRedis(() => ioRedis.eval(
    TRIAL_ATTEMPT, keys.length, ...keys, ...limits.map((l) => l.limit), ...limits.map((l) => l.seconds)
  ))) === 1;

// The second step belongs to the login, so when an administrator swaps two
// people's logins (users.repository.ts, in the same transaction) it moves too.
// Otherwise each would be asked for the other's code. A request to turn it off
// ends here: whether a new password stopped it is known only for its own account.
export const swapTwoStep = (client: unknown, a: string, b: string) => {
  const { oursTwoStep } = client as Pick<PrismaClient, 'oursTwoStep'>;
  const move = (from: string, to: string) => oursTwoStep.updateMany({ where: { userId: from }, data: { userId: to, offAt: null } });
  return [move(a, `switch-${a}`), move(b, a), move(`switch-${a}`, b)];
};

@Injectable()
export class TwoStepRepository {
  constructor(
    private _twoStep: PrismaRepository<'oursTwoStep'>,
    private _user: PrismaRepository<'user'>,
    private _transaction: PrismaTransaction
  ) {}

  find(userId: string) {
    return this._twoStep.model.oursTwoStep.findUnique({ where: { userId } });
  }

  account(userId: string) {
    return this._user.model.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, email: true, password: true, providerName: true, sessionsValidAfter: true },
    });
  }

  // Every session from before it was on ends, as with a new password.
  async turnOn(userId: string, row: { secret: string; lastStep: number; recoveryCodes: string[] }) {
    await this._transaction.model.$transaction([
      this._twoStep.model.oursTwoStep.create({ data: { userId, ...row }, select: { userId: true } }),
      this._user.model.user.update({ where: { id: userId }, data: { sessionsValidAfter: new Date() }, select: { id: true } }),
    ]);
  }

  // Each of these answers whether it was this call that made the change, so a
  // code sent twice at the same moment works once. Whoever has a code has not
  // lost their phone, so using one also stops a request to turn it off.
  async useStep(userId: string, step: number) {
    const { count } = await this._twoStep.model.oursTwoStep.updateMany({
      where: { userId, lastStep: { lt: step } }, data: { lastStep: step, offAt: null },
    });
    return count === 1;
  }

  async useRecoveryCode(userId: string, before: string[], used: string) {
    const { count } = await this._twoStep.model.oursTwoStep.updateMany({
      where: { userId, recoveryCodes: { equals: before } },
      data: { recoveryCodes: before.filter((code) => code !== used), offAt: null },
    });
    return count === 1;
  }

  async replaceRecoveryCodes(userId: string, recoveryCodes: string[]) {
    await this._twoStep.model.oursTwoStep.updateMany({ where: { userId }, data: { recoveryCodes } });
  }

  // offAt: the request to turn it off that this answers, when it isn't a code
  async turnOff(userId: string, offAt?: Date) {
    const { count } = await this._twoStep.model.oursTwoStep.deleteMany({ where: { userId, ...(offAt ? { offAt } : {}) } });
    return count === 1;
  }

  async setOffAt(userId: string, offAt: Date | null) {
    await this._twoStep.model.oursTwoStep.updateMany({ where: { userId }, data: { offAt } });
  }

  async saveTicket(ticket: string, value: string) {
    await strictRedis(() => ioRedis.set(ticketKey(ticket), value, 'EX', TICKET_SECONDS));
  }

  ticket(ticket: string) {
    return strictRedis(() => ioRedis.get(ticketKey(ticket)));
  }

  // True for the one call that ends it.
  async endTicket(ticket: string) {
    return (await strictRedis(() => ioRedis.del(ticketKey(ticket)))) === 1;
  }

  tryTicket(ticket: string) {
    return count([triesKey(ticket)], [{ limit: TICKET_TRIES, seconds: TICKET_SECONDS }]);
  }

  tryCode(account: { id: string; sessionsValidAfter: Date | null }) {
    return count(limitKeys(account), CODE_LIMITS);
  }

  async clearTries(account: { id: string; sessionsValidAfter: Date | null }) {
    await strictRedis(() => ioRedis.del(...limitKeys(account)));
  }

  async saveSetup(userId: string, secret: string) {
    await strictRedis(() => ioRedis.set(setupKey(userId), secret, 'EX', SETUP_SECONDS));
  }

  setup(userId: string) {
    return strictRedis(() => ioRedis.get(setupKey(userId)));
  }

  async endSetup(userId: string) {
    await strictRedis(() => ioRedis.del(setupKey(userId)));
  }
}
