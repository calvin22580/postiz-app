// OURS: Redis state for the public trial sign-up. Bounded attempts per
// source, per address and for the whole service, and the emailed codes.
// Redis only sees keyed digests and expiry times, never an address, an IP,
// a code or a password. See ours/docs/trial-signup.md for tuning and reset.
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, randomInt } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';

const PREFIX = 'ours:trial-signup:v1';

// The durable service-wide lifetime counters: workspaces created and, on the
// hosted first-five wave, verification codes sent. Outside every plan.
const service = { organizationId: 'ours:service:trial-signup', period: 'lifetime' } as const;
export const TRIAL_CAP_COUNTER = { ...service, metric: 'trialWorkspaces' } as const;
export const TRIAL_CODE_COUNTER = { ...service, metric: 'trialCodeAttempts' } as const;
const HOUR = 60 * 60;
const DAY = 24 * HOUR;

// A code lasts 10 minutes and survives 4 wrong guesses: the 5th voids it.
export const TRIAL_CODE_MINUTES = 10;
export const TRIAL_CODE_GUESSES = 5;

// Whole numbers from 1 to 100000. Anything else keeps the default.
const setting = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 100000 ? n : fallback;
};

// What is being sent: a verification code (step one), or upstream's
// password reset or activation resend. Each has counters of
// its own, with the same limits, so none can use up another's room.
export type TrialAttemptKind = 'code' | 'forgot' | 'resend';

export const trialAttemptLimits = (env: NodeJS.ProcessEnv = process.env) => [
  // one network, allowing for an office or a mobile network sharing an address
  { name: 'source', limit: setting(env.OURS_TRIAL_SOURCE_LIMIT, 10), seconds: HOUR },
  // one address: a typo or a resend, never a stream of emails to someone
  { name: 'email', limit: setting(env.OURS_TRIAL_EMAIL_LIMIT, 3), seconds: DAY },
  // the whole service: a ceiling on each kind of email
  { name: 'all', limit: setting(env.OURS_TRIAL_HOURLY_LIMIT, 60), seconds: HOUR },
];

// Counts only when every limit has room, in one step. Each window starts at
// its first attempt and ends with the key.
export const TRIAL_ATTEMPT = `
  local n = #KEYS
  for i = 1, n do
    if tonumber(redis.call('get', KEYS[i]) or '0') >= tonumber(ARGV[i]) then return 0 end
  end
  for i = 1, n do
    redis.call('incr', KEYS[i])
    if redis.call('ttl', KEYS[i]) < 0 then redis.call('expire', KEYS[i], ARGV[n + i]) end
  end
  return 1
`;

// One hash per address. Each field is a keyed digest of the address and one
// code; its value is "<expiry in ms>:<wrong guesses>". A new code is added
// beside the others: sending again never voids a code already sent. The key
// lives as long as its newest code.
// ARGV: code digest, now, expiry of the new code, lifetime in ms.
export const TRIAL_ISSUE = `
  local now = tonumber(ARGV[2])
  local live = redis.call('hgetall', KEYS[1])
  for i = 1, #live, 2 do
    local expires = string.match(live[i + 1], '^(%d+):%d+$')
    if not expires or tonumber(expires) <= now then redis.call('hdel', KEYS[1], live[i]) end
  end
  redis.call('hset', KEYS[1], ARGV[1], ARGV[3] .. ':0')
  redis.call('pexpire', KEYS[1], ARGV[4])
  return 1
`;

// Check and spend in one step, so only one of any simultaneous requests can
// succeed. A live match deletes the whole hash: every code for the address
// is spent. Otherwise each live code counts one wrong guess, whichever code
// was meant, and is voided at the limit. No hash: nothing to count.
// ARGV: code digest, now, guesses allowed per code.
export const TRIAL_CONSUME = `
  local now = tonumber(ARGV[2])
  local live = redis.call('hgetall', KEYS[1])
  for i = 1, #live, 2 do
    local expires = string.match(live[i + 1], '^(%d+):%d+$')
    if live[i] == ARGV[1] and expires and tonumber(expires) > now then
      redis.call('del', KEYS[1])
      return 1
    end
  end
  for i = 1, #live, 2 do
    local expires, wrong = string.match(live[i + 1], '^(%d+):(%d+)$')
    if not expires or tonumber(expires) <= now or tonumber(wrong) + 1 >= tonumber(ARGV[3]) then
      redis.call('hdel', KEYS[1], live[i])
    else
      redis.call('hset', KEYS[1], live[i], expires .. ':' .. (tonumber(wrong) + 1))
    end
  end
  return 0
`;

// A household or a phone usually has a whole IPv6 /64: count it once.
export function trialSource(ip: string | undefined) {
  const value = (ip || '').trim().toLowerCase();
  const v4 = value.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
  if (isIPv4(v4)) return v4;
  if (!isIPv6(value)) return 'unknown';
  const [head, tail] = value.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const width = (groups: string[]) => groups.reduce((n, g) => n + (g.includes('.') ? 2 : 1), 0);
  const groups = tail === undefined
    ? left
    : [...left, ...Array(Math.max(0, 8 - width(left) - width(right))).fill('0'), ...right];
  return groups.slice(0, 4).map(g => parseInt(g, 16).toString(16)).join(':') + '::/64';
}

// Keyed, so a copy of Redis cannot be matched against guessed addresses or
// codes. Fails closed without the key.
const digest = (purpose: string, ...values: string[]) => {
  if (!process.env.JWT_SECRET?.trim()) throw new ServiceUnavailableException();
  const hmac = createHmac('sha256', process.env.JWT_SECRET!).update(`kanosena-trial-${purpose}-v1\0`);
  values.forEach((value, i) => hmac.update(i ? '\0' + value : value));
  return hmac.digest('hex');
};

const emailKey = (kind: TrialAttemptKind, email: string) => `${PREFIX}:${kind}:email:${digest(`${kind}-email`, email)}`;

const codes = (email: string) => `${PREFIX}:codes:${digest('codes', email)}`;

const codeDigest = (email: string, code: string) => digest('code', email, code);

// A navigation hint only. A different account on the same device cannot
// pick it up, and it still works if the owner signs in on another device.
const PROFILE_SECONDS = 14 * DAY;
const profileKey = (id: string) => `${PREFIX}:profile:${digest('profile', id)}`;

// Called after password and activation checks, even if sign-up has closed.
// DEL grants the hint to just one login. Older accounts skip Redis entirely.
export async function takeTrialProfile(user: { id: string; createdAt: Date }) {
  const created = user.createdAt instanceof Date ? user.createdAt.getTime() : NaN;
  if (!Number.isFinite(created) || created + PROFILE_SECONDS * 1000 <= Date.now()) return false;
  try {
    return (await strictRedis(() => ioRedis.del(profileKey(user.id)))) === 1;
  } catch {
    return false;
  }
}

@Injectable()
export class TrialSignupRepository {
  async rememberTrialProfile(id: string) {
    // The account is already committed. Never turn a missed hint into a
    // sign-up failure or ask the owner to spend another code.
    await strictRedis(() => ioRedis.set(profileKey(id), '1', 'EX', PROFILE_SECONDS))
      .catch(() => {});
  }

  // True when the attempt may go ahead. Fails closed without Redis.
  async attempt(kind: TrialAttemptKind, source: string, email: string) {
    const limits = trialAttemptLimits();
    const keys = [
      `${PREFIX}:${kind}:source:${digest(`${kind}-source`, trialSource(source))}`,
      emailKey(kind, email),
      `${PREFIX}:${kind}:all`,
    ];
    return (await strictRedis(() => ioRedis.eval(
      TRIAL_ATTEMPT, keys.length, ...keys,
      ...limits.map(l => l.limit), ...limits.map(l => l.seconds)
    ))) === 1;
  }

  // OURS (2026-12-28): whether the address itself has no room left, which takes
  // a day to clear. Read after a refusal, so the form can say so; the same for
  // every address, with or without an account.
  async addressFull(kind: TrialAttemptKind, email: string) {
    const { limit } = trialAttemptLimits().find(({ name }) => name === 'email')!;
    const used = await strictRedis(() => ioRedis.get(emailKey(kind, email))).catch(() => null);
    return Number(used) >= limit;
  }

  // A new random eight-digit code, stored only as a digest. Returned once,
  // for the email.
  async issue(email: string) {
    const code = randomInt(0, 100_000_000).toString().padStart(8, '0');
    const lifetime = TRIAL_CODE_MINUTES * 60 * 1000;
    const now = Date.now();
    const issued = await strictRedis(() => ioRedis.eval(
      TRIAL_ISSUE, 1, codes(email),
      codeDigest(email, code), now, now + lifetime, lifetime
    ));
    // OURS (2026-12-15): never dispatch on ambiguous storage acknowledgement.
    if (issued !== 1) throw new ServiceUnavailableException();
    return code;
  }

  // True once, for a live code sent to this address.
  async consume(email: string, code: string) {
    return (await strictRedis(() => ioRedis.eval(
      TRIAL_CONSUME, 1, codes(email),
      codeDigest(email, code), Date.now(), TRIAL_CODE_GUESSES
    ))) === 1;
  }
}
