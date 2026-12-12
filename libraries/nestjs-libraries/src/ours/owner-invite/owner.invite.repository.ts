// OURS: one pending invitation for this installation. Redis sees only a
// digest of the pair. Even a dump cannot be used to guess the address alone.
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';

const SLOT = 'ours:owner-invite:v1';
const DAY = 24 * 60 * 60;
const digest = (email: string, code: string) =>
  createHash('sha256').update(code).update('\0').update(email).digest('hex');

// Compare and spend in one command. A mismatch leaves the invitation
// untouched. Hold the slot after redemption, even if account creation fails.
const SPEND = `
  if redis.call('ttl', KEYS[1]) <= 0 or redis.call('get', KEYS[1]) ~= ARGV[1] then return 0 end
  redis.call('set', KEYS[1], 'spent', 'EX', ARGV[2])
  return 1
`;
const REVOKE = `
  if redis.call('get', KEYS[1]) == 'spent' then return 0 end
  return redis.call('del', KEYS[1])
`;

// Also used by the public trial sign-up's attempt limits and codes.
export async function strictRedis<T>(command: () => Promise<T>) {
  // Upstream's in-memory mock ignores NX and expiry. Never use it, or
  // queue requests on a disconnected client.
  if (!process.env.REDIS_URL || ioRedis.status !== 'ready') {
    throw new ServiceUnavailableException();
  }
  // The shared client can retry indefinitely if the connection drops
  // mid-command. Never continue to account creation on a late reply.
  let timer: NodeJS.Timeout;
  try {
    return await Promise.race([
      command(),
      new Promise<never>((_, reject) => { timer = setTimeout(reject, 3000); }),
    ]);
  } catch {
    throw new ServiceUnavailableException();
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class OwnerInviteRepository {
  async issue(email: string) {
    const code = randomBytes(32).toString('hex');
    const saved = await strictRedis(() =>
      ioRedis.set(SLOT, digest(email, code), 'EX', DAY, 'NX')
    );
    return saved === 'OK' ? code : null;
  }

  async spend(email: string, code: string) {
    return (await strictRedis(() =>
      ioRedis.eval(SPEND, 1, SLOT, digest(email, code), DAY)
    )) === 1;
  }

  async revoke() {
    return (await strictRedis(() => ioRedis.eval(REVOKE, 1, SLOT))) === 1;
  }
}
