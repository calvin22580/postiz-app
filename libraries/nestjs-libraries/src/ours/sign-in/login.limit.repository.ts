// OURS: Redis counters for upstream's email and password sign-in
// (POST /auth/login). Redis only sees keyed digests and expiry times, never
// an address or an IP. The same atomic script as the trial sign-up, so
// simultaneous attempts can never pass the limit together.
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { TRIAL_ATTEMPT, trialSource } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';

const PREFIX = 'ours:login:v1';

// source: one network. account: one account from one network. ceiling: one
// account from anywhere.
export type LoginLimit = { name: 'source' | 'account' | 'ceiling'; limit: number; seconds: number };

// Keyed, so a copy of Redis cannot be matched against guessed addresses.
// Fails closed without the key.
const digest = (purpose: string, value: string) => {
  if (!process.env.JWT_SECRET?.trim()) throw new ServiceUnavailableException();
  return createHmac('sha256', process.env.JWT_SECRET)
    .update(`kanosena-login-${purpose}-v1\0${value}`)
    .digest('hex');
};

const sourceKey = (source: string) => `${PREFIX}:source:${digest('source', trialSource(source))}`;
const accountKey = (email: string, source: string) =>
  `${PREFIX}:account:${digest('account', `${email}\0${trialSource(source)}`)}`;
const ceilingKey = (email: string) => `${PREFIX}:ceiling:${digest('ceiling', email)}`;

@Injectable()
export class LoginLimitRepository {
  // True when the attempt may go ahead, and then it counts. The address is
  // left out when the request has none. Fails closed without Redis.
  async attempt(limits: LoginLimit[], source: string, email?: string) {
    const counted = limits.filter((l) => l.name === 'source' || email !== undefined);
    const keys = counted.map((l) =>
      l.name === 'source' ? sourceKey(source) : l.name === 'account' ? accountKey(email!, source) : ceilingKey(email!));
    return (await strictRedis(() => ioRedis.eval(
      TRIAL_ATTEMPT, keys.length, ...keys,
      ...counted.map((l) => l.limit), ...counted.map((l) => l.seconds)
    ))) === 1;
  }

  // A correct password starts the account's counts again, from this
  // network and overall. The network's own count is left as it is.
  async clearAccount(email: string, source: string) {
    await strictRedis(() => ioRedis.del(accountKey(email, source), ceilingKey(email)));
  }
}
