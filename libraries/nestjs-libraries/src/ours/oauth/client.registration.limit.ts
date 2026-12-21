// OURS: upstream's OAuth Dynamic Client Registration (POST /oauth/register,
// used by AI assistants such as Claude and ChatGPT to connect) is public and
// adds a row for every call. Each registration counts against one network
// and against the whole service, in the same atomic step as our sign-in
// limits. Assistants register from shared servers, so the per-network
// limit is generous and its window short; the service-wide limit only
// bounds growth. Both are adjustable by environment variable
// (OURS_OAUTH_REGISTER_SOURCE_LIMIT, OURS_OAUTH_REGISTER_HOURLY_LIMIT).
// Redis only sees keyed digests and expiry times, never an IP.
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { TRIAL_ATTEMPT, trialSource } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';

const PREFIX = 'ours:oauth-register:v1';
export const REGISTER_WINDOW_MINUTES = 15;

// Whole numbers from 1 to 100000. Anything else keeps the default.
const setting = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 100000 ? n : fallback;
};

export const clientRegistrationLimits = (env: NodeJS.ProcessEnv = process.env) => [
  // one network: an assistant's servers register for many people
  { name: 'source', limit: setting(env.OURS_OAUTH_REGISTER_SOURCE_LIMIT, 60), seconds: REGISTER_WINDOW_MINUTES * 60 },
  // the whole service, so a handful of networks cannot use it all
  { name: 'all', limit: setting(env.OURS_OAUTH_REGISTER_HOURLY_LIMIT, 1000), seconds: 60 * 60 },
];

// What one registration may carry. Assistants send one or two addresses.
export const MAX_LIST_LENGTH = 10;
export const MAX_FIELD_LENGTH = 2048;
// Upstream's registration fields (RegisterClientDto). Others are ignored by
// upstream, so they are not checked or named here.
const LISTS = ['redirect_uris', 'grant_types', 'response_types'];
const TEXTS = ['client_name', 'client_uri', 'logo_uri', 'token_endpoint_auth_method', 'scope'];

export type Oversized = { field: string; reason: string };

// Keyed, so a copy of Redis cannot be matched against guessed addresses.
// Fails closed without the key.
const digest = (value: string) => {
  if (!process.env.JWT_SECRET?.trim()) throw new ServiceUnavailableException();
  return createHmac('sha256', process.env.JWT_SECRET).update(`kanosena-oauth-register-source-v1\0${value}`).digest('hex');
};

@Injectable()
export class ClientRegistrationLimitRepository {
  // True when the registration may go ahead, and then it counts. Fails
  // closed without Redis.
  async attempt(source: string) {
    const limits = clientRegistrationLimits();
    const keys = [`${PREFIX}:source:${digest(trialSource(source))}`, `${PREFIX}:all`];
    return (await strictRedis(() => ioRedis.eval(
      TRIAL_ATTEMPT, keys.length, ...keys,
      ...limits.map((l) => l.limit), ...limits.map((l) => l.seconds)
    ))) === 1;
  }
}

const isRecord = (body: unknown): body is Record<string, unknown> =>
  !!body && typeof body === 'object' && !Array.isArray(body);

@Injectable()
export class ClientRegistrationLimitService {
  constructor(private _repository: ClientRegistrationLimitRepository) {}

  allow(source: string) {
    return this._repository.attempt(source);
  }

  // Only something upstream could store counts: a list of redirect
  // addresses. Anything else is left to upstream's validation, uncounted.
  counts(body: unknown) {
    return isRecord(body) && Array.isArray(body.redirect_uris) && body.redirect_uris.length > 0 &&
      body.redirect_uris.every((uri) => typeof uri === 'string');
  }

  // The first of upstream's fields that is too large, or null. Types are
  // left to upstream's validation.
  oversized(body: unknown): Oversized | null {
    if (!isRecord(body)) return null;
    for (const field of LISTS) {
      const list = body[field];
      if (!Array.isArray(list)) continue;
      if (list.length > MAX_LIST_LENGTH) return { field, reason: `${field} may list at most ${MAX_LIST_LENGTH} values` };
      if (list.some((v) => typeof v === 'string' && v.length > MAX_FIELD_LENGTH)) {
        return { field, reason: `${field} values may be at most ${MAX_FIELD_LENGTH} characters` };
      }
    }
    for (const field of TEXTS) {
      const value = body[field];
      if (typeof value === 'string' && value.length > MAX_FIELD_LENGTH) {
        return { field, reason: `${field} may be at most ${MAX_FIELD_LENGTH} characters` };
      }
    }
    return null;
  }
}
