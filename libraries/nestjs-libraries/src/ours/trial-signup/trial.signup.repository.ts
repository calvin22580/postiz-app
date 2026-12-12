// OURS: bounded attempts for the public trial sign-up, per source, per
// address and for the whole service. Redis only sees keyed digests, never
// an address or an IP. See ours/docs/trial-signup.md for tuning and reset.
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';

const PREFIX = 'ours:trial-signup:v1';
const HOUR = 60 * 60;
const DAY = 24 * HOUR;

// Whole numbers from 1 to 100000. Anything else keeps the default.
const setting = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 100000 ? n : fallback;
};

export const trialAttemptLimits = (env: NodeJS.ProcessEnv = process.env) => [
  // one network, allowing for an office or a mobile network sharing an address
  { name: 'source', limit: setting(env.OURS_TRIAL_SOURCE_LIMIT, 10), seconds: HOUR },
  // one address: a typo or a retry, never a stream of emails to someone
  { name: 'email', limit: setting(env.OURS_TRIAL_EMAIL_LIMIT, 3), seconds: DAY },
  // the whole service: a ceiling on new accounts and verification emails
  { name: 'all', limit: setting(env.OURS_TRIAL_HOURLY_LIMIT, 60), seconds: HOUR },
];

// Counts only when every limit has room, in one step. Each window starts at
// its first attempt and ends with the key.
const ATTEMPT = `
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

// Keyed, so a copy of Redis cannot be matched against guessed addresses.
const digest = (purpose: string, value: string) =>
  createHmac('sha256', process.env.JWT_SECRET!)
    .update(`kanosena-trial-${purpose}-v1\0`)
    .update(value)
    .digest('hex');

@Injectable()
export class TrialSignupRepository {
  // True when the attempt may go ahead. Fails closed without Redis.
  async attempt(source: string, email: string) {
    if (!process.env.JWT_SECRET?.trim()) throw new ServiceUnavailableException();
    const limits = trialAttemptLimits();
    const keys = [
      `${PREFIX}:source:${digest('source', trialSource(source))}`,
      `${PREFIX}:email:${digest('email', email)}`,
      `${PREFIX}:all`,
    ];
    return (await strictRedis(() => ioRedis.eval(
      ATTEMPT, keys.length, ...keys,
      ...limits.map(l => l.limit), ...limits.map(l => l.seconds)
    ))) === 1;
  }
}
