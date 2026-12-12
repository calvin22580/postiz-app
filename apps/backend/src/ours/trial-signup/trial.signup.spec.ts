// Exercise real Nest validation, auth, notification and nested-create code.
// No network, database, provider, signing key or saved credentials. The
// Redis script is modelled here; run it against a real Redis separately.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException, NotFoundException, ServiceUnavailableException, ValidationPipe,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request } from 'express';
import type { User } from '@prisma/client';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { NewsletterService } from '@gitroom/nestjs-libraries/newsletter/newsletter.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { LocalOwnerDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import {
  ownerInvitesOn, privateActivations, publicTrialsOn,
} from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import {
  TrialSignupRepository, trialAttemptLimits, trialSource,
} from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';
import { TrialSignupService } from './trial.signup.service';
import { TrialSignupController } from './trial.signup.controller';

const redis = vi.hoisted(() => ({ status: 'ready', set: vi.fn(), eval: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/attribution/attribution.service', () => ({ AttributionService: class {} }));
vi.mock('@gitroom/nestjs-libraries/track/track.service', () => ({ TrackService: class {} }));
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('@gitroom/nestjs-libraries/sentry/initialize.sentry', () => ({ setSentryUserContext: vi.fn() }));
vi.mock('@gitroom/helpers/auth/auth.service', () => ({
  AuthService: {
    signJWT: vi.fn(), verifyJWT: vi.fn(), fixedEncryption: vi.fn(), issuedBefore: () => false,
    hashPassword: () => 'hashed', comparePassword: () => true,
  },
}));
vi.mock('@gitroom/nestjs-libraries/newsletter/newsletter.service', () => ({ NewsletterService: { register: vi.fn() } }));
vi.mock('@gitroom/nestjs-libraries/emails/node.mailer.provider', () => ({ NodeMailerProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/emails/resend.provider', () => ({ ResendProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/emails/ses.provider', () => ({ SesProvider: class {} }));
vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: vi.fn() }));

const origin = 'https://app.example.invalid';
const ip = '203.0.113.7';
const address = () => randomUUID() + '@example.invalid';
const pipe = new ValidationPipe({ transform: true });
const request = (body: object, extra = {}) => ({
  body, is: () => true, headers: { origin }, cookies: {}, query: {}, ...extra,
}) as unknown as Request;

// One Redis script call as one atomic step: count only if every key has room.
const counters = new Map<string, number>();
function modelAttempt(_script: string, count: number, ...args: (string | number)[]) {
  const keys = args.slice(0, count) as string[];
  const limits = args.slice(count, count * 2).map(Number);
  if (keys.some((key, i) => (counters.get(key) || 0) >= limits[i])) return Promise.resolve(0);
  for (const key of keys) counters.set(key, (counters.get(key) || 0) + 1);
  return Promise.resolve(1);
}

function setup() {
  const email = address();
  const password = randomUUID();
  const sendEmail = vi.fn().mockResolvedValue({ accepted: [email] });
  const mail: EmailService = Object.assign(Object.create(EmailService.prototype), {
    emailService: { name: 'nodemailer', validateEnvKeys: ['EMAIL_HOST'], sendEmail },
  });
  let account: User | undefined;
  let accounts = 0;
  const users = {
    getUserByEmail: vi.fn(async (value: string) => account?.email === value ? { ...account } : undefined),
    getUserById: vi.fn(async () => account && { ...account }),
    activateUser: vi.fn(async () => { account!.activated = true; }),
  };
  // Only organisation.create and count exist: any other model, such as a
  // plan or usage row, would fail the sign-up.
  const create = vi.fn(async ({ data }) => {
    const user = data.users.create.user.create;
    // Prisma's unique constraint error names the address.
    if (account?.email === user.email) throw new Error(`Unique constraint failed: ${user.email}`);
    account = { id: 'owner', ...user };
    accounts++;
    return { id: 'new', users: [{ user: { ...account } }] };
  });
  const count = vi.fn(async () => 1);
  const repository = new OrganizationRepository(
    { model: { organization: { create, count } } } as any, null, null
  );
  const organisations = new OrganizationService(repository, { hasEmailProvider: () => mail.hasProvider() } as any);
  const join = vi.spyOn(organisations, 'addUserToOrg');
  const lead = vi.fn(async () => {});
  const track = vi.fn(async () => {});
  const auth = new AuthService(users as any, organisations, mail, null, { lead } as any, { track } as any);
  const service = new TrialSignupService(new TrialSignupRepository(), auth, users as any, organisations, mail);
  const controller = new TrialSignupController(service);

  async function dto(fields = {}) {
    const raw = { email, password, company: ' Test business ', ...fields };
    return { raw, body: await pipe.transform(raw, { type: 'body', metatype: LocalOwnerDto }) as LocalOwnerDto };
  }
  async function register(fields = {}, extra = {}, from = ip) {
    const { raw, body } = await dto(fields);
    return controller.register(request(raw, extra), body, from, 'test');
  }
  async function direct(fields = {}) {
    return service.register((await dto(fields)).body, ip, ip, 'test');
  }
  const seed = (fields: Partial<User>) => {
    account = { id: 'existing', email, providerName: 'LOCAL', activated: true, ...fields } as User;
  };
  const login = () => auth.routeAuth('LOCAL', Object.assign(new LoginUserDto(), { email, password }), '', '');
  const signup = () => auth.routeAuth('LOCAL', Object.assign(new CreateOrgUserDto(), {
    email: address(), password, provider: 'LOCAL', company: 'Normal registration',
  }), '', '');
  return { register, direct, seed, login, signup, email, password, create, count, sendEmail,
    users, auth, mail, join, lead, track, accounts: () => accounts, account: () => account };
}

beforeEach(() => {
  vi.clearAllMocks();
  counters.clear();
  redis.status = 'ready';
  redis.eval.mockImplementation(modelAttempt);
  for (const [key, value] of Object.entries({
    OURS_PUBLIC_TRIALS: 'true', OURS_TRIAL_ONLY: 'true', DISABLE_REGISTRATION: 'true',
    OURS_OWNER_INVITE: '', OURS_TRIAL_SOURCE_LIMIT: '', OURS_TRIAL_EMAIL_LIMIT: '', OURS_TRIAL_HOURLY_LIMIT: '',
    REDIS_URL: 'mock', FRONTEND_URL: origin, EMAIL_FROM_NAME: 'Test',
    EMAIL_FROM_ADDRESS: address(), EMAIL_HOST: 'example.invalid',
    JWT_SECRET: 'mocked', NOT_SECURED: '', POSTIZ_GENERIC_OAUTH: '', POSTIZ_OAUTH_CLIENT_ID: '', DISALLOW_PLUS: '',
  })) vi.stubEnv(key, value);
  vi.mocked(AuthChecker.signJWT).mockImplementation(() => randomUUID());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('public trial sign-up', () => {
  it('is on only with all three switches set exactly, and stays apart from the invitation', () => {
    expect(publicTrialsOn()).toBe(true);
    expect(ownerInvitesOn()).toBe(false);
    for (const [key, value] of [
      ['OURS_PUBLIC_TRIALS', undefined], ['OURS_PUBLIC_TRIALS', 'TRUE'], ['OURS_PUBLIC_TRIALS', '1'],
      ['OURS_TRIAL_ONLY', undefined], ['OURS_TRIAL_ONLY', 'yes'],
      ['DISABLE_REGISTRATION', undefined], ['DISABLE_REGISTRATION', 'false'],
    ] as const) {
      vi.stubEnv(key, value);
      expect(publicTrialsOn()).toBe(false);
      vi.stubEnv(key, 'true');
    }
  });

  it.each([
    ['OURS_PUBLIC_TRIALS', undefined, NotFoundException], ['OURS_PUBLIC_TRIALS', 'True', NotFoundException],
    ['OURS_TRIAL_ONLY', undefined, NotFoundException], ['DISABLE_REGISTRATION', 'false', NotFoundException],
    ['EMAIL_FROM_NAME', '', ServiceUnavailableException], ['EMAIL_FROM_ADDRESS', 'not-an-address', ServiceUnavailableException],
    ['EMAIL_HOST', '', ServiceUnavailableException], ['FRONTEND_URL', 'http://app.example.invalid', ServiceUnavailableException],
    ['JWT_SECRET', '', ServiceUnavailableException], ['NOT_SECURED', 'true', ServiceUnavailableException],
    ['POSTIZ_GENERIC_OAUTH', 'true', ServiceUnavailableException], ['POSTIZ_OAUTH_CLIENT_ID', 'configured', ServiceUnavailableException],
    ['REDIS_URL', '', ServiceUnavailableException],
  ])('fails closed without the prerequisites (%s)', async (key, value, error) => {
    vi.stubEnv(key, value);
    const f = setup();
    await expect(f.direct()).rejects.toThrow(error);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.count).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it('refuses without an email provider, or before the first workspace exists', async () => {
    const f = setup();
    vi.spyOn(f.mail, 'hasProvider').mockReturnValueOnce(false);
    await expect(f.register()).rejects.toThrow(ServiceUnavailableException);
    expect(redis.eval).not.toHaveBeenCalled();
    f.count.mockResolvedValueOnce(0);
    await expect(f.register()).rejects.toThrow(ServiceUnavailableException);
    expect(f.create).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it('creates one inactive local owner in a new workspace and sends only a private verification', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetch = vi.spyOn(globalThis, 'fetch');
    const f = setup();
    await expect(f.register({ email: '  ' + f.email.toUpperCase() + ' ' })).resolves.toEqual({ activate: true });
    expect(f.accounts()).toBe(1);
    const data = f.create.mock.calls[0][0].data;
    expect(data.name).toBe('Test business');
    expect(data.users.create.role).toBe('SUPERADMIN');
    expect(data.users.create.user.create).toMatchObject({ providerName: 'LOCAL', activated: false, password: 'hashed' });
    expect(data.users.create.user.create.email === f.email).toBe(true);
    expect(data.users.create.user.create.isSuperAdmin).toBeUndefined();
    expect(f.join).not.toHaveBeenCalled();
    expect(f.lead).not.toHaveBeenCalled();
    expect(f.track).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(NewsletterService.register).not.toHaveBeenCalled();
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    expect(f.sendEmail.mock.calls[0][0] === f.email).toBe(true);
    const [claims] = vi.mocked(AuthChecker.signJWT).mock.calls[0];
    expect(claims).toMatchObject({ id: 'owner', activated: false });
    expect(typeof claims.ownerActivation).toBe('string');
    expect(claims).not.toHaveProperty('email');
    const stored = JSON.stringify([redis.eval.mock.calls, claims, f.sendEmail.mock.calls[0][2]]);
    expect([f.email, f.password, ip].some(value => stored.includes(value))).toBe(false);
    expect(log).not.toHaveBeenCalled();
    await expect(f.login()).rejects.toThrow('not activated');

    // The link still works, without marketing, after sign-up is switched off.
    vi.stubEnv('OURS_PUBLIC_TRIALS', undefined);
    vi.mocked(AuthChecker.verifyJWT).mockReturnValue(claims);
    await expect(f.auth.activate('mock', 'visitor')).resolves.toBeTruthy();
    expect(f.users.activateUser).toHaveBeenCalledWith('owner');
    expect(NewsletterService.register).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    await expect(f.auth.activate('mock', '')).resolves.toBe(false);
    await expect(f.login()).resolves.toMatchObject({ addedOrg: false });
  });

  it('keeps resends private after sign-up closes, and leaves other installations upstream', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const f = setup();
    await f.register();
    vi.stubEnv('OURS_PUBLIC_TRIALS', undefined);
    expect(privateActivations()).toBe(true);
    await expect(f.auth.resendActivationEmail(f.email)).resolves.toBe(true);
    const [, resent] = vi.mocked(AuthChecker.signJWT).mock.calls;
    expect(typeof resent[0].ownerActivation).toBe('string');
    expect(resent[0]).not.toHaveProperty('email');
    expect(log).not.toHaveBeenCalled();
    vi.mocked(AuthChecker.verifyJWT).mockReturnValue(resent[0]);
    await expect(f.auth.activate('mock', 'visitor')).resolves.toBeTruthy();
    expect(NewsletterService.register).not.toHaveBeenCalled();

    // Without our switches, upstream's resend is unchanged.
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
    const other = setup();
    await other.register();
    vi.stubEnv('OURS_PUBLIC_TRIALS', undefined);
    vi.stubEnv('OURS_TRIAL_ONLY', undefined);
    expect(privateActivations()).toBe(false);
    await expect(other.auth.resendActivationEmail(other.email)).resolves.toBe(true);
    const upstream = vi.mocked(AuthChecker.signJWT).mock.calls.at(-1)![0];
    expect(upstream).toMatchObject({ email: other.email });
    expect(upstream).not.toHaveProperty('ownerActivation');
  });

  it('answers the same for an existing address and never touches that account', async () => {
    const f = setup();
    const fresh = await f.register();
    for (const activated of [true, false]) {
      const g = setup();
      g.seed({ activated });
      await expect(g.register()).resolves.toEqual(fresh);
      expect(g.create).not.toHaveBeenCalled();
      expect(g.sendEmail).not.toHaveBeenCalled();
      expect(g.users.activateUser).not.toHaveBeenCalled();
      expect(g.join).not.toHaveBeenCalled();
      expect(g.account()).toMatchObject({ id: 'existing', activated });
    }
  });

  it('creates one account for simultaneous duplicate submissions', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const f = setup();
    const results = await Promise.all([f.register(), f.register({}, {}, '198.51.100.1')]);
    expect(results).toEqual([{ activate: true }, { activate: true }]);
    expect(f.accounts()).toBe(1);
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    expect(f.join).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('refuses team inputs, sessions, other origins, extra fields and invalid details before counting', async () => {
    const f = setup();
    for (const extra of [
      { cookies: { org: 'team' } }, { cookies: { showorg: 'other' } }, { cookies: { auth: 'session' } },
      { cookies: { impersonate: 'other' } }, { headers: { origin, org: 'team' } }, { headers: { origin, auth: 'session' } },
      { query: { org: 'team' } }, { headers: { origin: 'https://other.example.invalid' } }, { headers: {} },
      { is: () => false },
    ]) await expect(f.register({}, extra)).rejects.toThrow(BadRequestException);
    for (const fields of [
      { provider: 'GOOGLE' }, { providerToken: 'x' }, { orgId: 'team' }, { role: 'ADMIN' }, { code: 'x' },
      { datafast_visitor_id: 'x' }, { attribution: { gclid: 'x' } }, { trackSignup: true },
      { email: 'bad' }, { email: undefined }, { password: 'x'.repeat(11) }, { password: 'x'.repeat(65) },
      { password: 123456789012 }, { company: '  ab  ' }, { company: 'x'.repeat(129) }, { company: undefined },
    ]) await expect(f.register(fields)).rejects.toThrow(BadRequestException);
    vi.stubEnv('DISALLOW_PLUS', 'true');
    await expect(f.register({ email: 'owner+ads@example.invalid' })).rejects.toThrow(BadRequestException);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    vi.stubEnv('DISALLOW_PLUS', '');
    await expect(f.register({ company: 'x'.repeat(128), password: 'x'.repeat(64) })).resolves.toEqual({ activate: true });
    expect(f.create.mock.calls[0][0].data.name).toBe('x'.repeat(128));
  });

  it('limits attempts per source, per address and for the whole service', async () => {
    vi.stubEnv('OURS_TRIAL_SOURCE_LIMIT', '2');
    const f = setup();
    await f.register({ email: address() });
    await f.register({ email: address() });
    await expect(f.register({ email: address() })).rejects.toThrow(ThrottlerException);
    await expect(f.register({ email: address() }, {}, '198.51.100.1')).resolves.toEqual({ activate: true });

    // Cloudflare's address counts, not one the client can set.
    const edge = (value: string) => ({ headers: { origin, 'cf-connecting-ip': value } });
    await f.register({ email: address() }, edge('192.0.2.1'), '198.51.100.2');
    await f.register({ email: address() }, edge('192.0.2.1'), '198.51.100.3');
    await expect(f.register({ email: address() }, edge('192.0.2.1'), '198.51.100.4')).rejects.toThrow(ThrottlerException);

    // An IPv6 /64 is one source.
    await f.register({ email: address() }, {}, '2001:db8:1:2::1');
    await f.register({ email: address() }, {}, '2001:db8:1:2:ffff::5');
    await expect(f.register({ email: address() }, {}, '2001:db8:1:2:abcd::9')).rejects.toThrow(ThrottlerException);
    await expect(f.register({ email: address() }, {}, '2001:db8:1:3::1')).resolves.toEqual({ activate: true });

    vi.stubEnv('OURS_TRIAL_EMAIL_LIMIT', '2');
    const g = setup();
    await g.register({}, {}, '198.51.100.10');
    await g.register({ email: ' ' + g.email.toUpperCase() }, {}, '198.51.100.11');
    await expect(g.register({}, {}, '198.51.100.12')).rejects.toThrow(ThrottlerException);
    expect(g.sendEmail).toHaveBeenCalledTimes(1);

    counters.clear();
    vi.stubEnv('OURS_TRIAL_HOURLY_LIMIT', '2');
    const h = setup();
    await h.register({ email: address() }, {}, '198.51.100.20');
    await h.register({ email: address() }, {}, '198.51.100.21');
    const creates = h.create.mock.calls.length;
    const lookups = h.count.mock.calls.length;
    await expect(h.register({ email: address() }, {}, '198.51.100.22')).rejects.toThrow(ThrottlerException);
    expect(h.create.mock.calls.length).toBe(creates);
    expect(h.count.mock.calls.length).toBe(lookups);
  });

  it('keys the limits by keyed digests, with tunable values', async () => {
    const f = setup();
    await f.register();
    const [script, count, ...args] = redis.eval.mock.calls[0];
    expect(typeof script).toBe('string');
    expect(count).toBe(3);
    expect(args.slice(3)).toEqual([10, 3, 60, 3600, 86400, 3600]);
    const keys = args.slice(0, 3) as string[];
    expect(keys[2]).toBe('ours:trial-signup:v1:all');
    expect(keys.some(key => key.includes(f.email) || key.includes(ip))).toBe(false);
    vi.stubEnv('JWT_SECRET', randomUUID());
    await f.register();
    expect(redis.eval.mock.calls[1].slice(2, 4)).not.toEqual(keys.slice(0, 2));
    expect(trialSource('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(trialSource('2001:0db8:0001:0002:ffff::5')).toBe(trialSource('2001:db8:1:2::1'));
    expect(trialSource('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(trialSource('')).toBe('unknown');
    expect(trialSource('not an address')).toBe('unknown');
    for (const value of ['0', '-1', 'abc', '1.5', '100001']) {
      expect(trialAttemptLimits({ OURS_TRIAL_SOURCE_LIMIT: value })[0].limit).toBe(10);
    }
    expect(trialAttemptLimits({ OURS_TRIAL_HOURLY_LIMIT: '500' })[2].limit).toBe(500);
  });

  it('fails closed when the limiter is unavailable, slow or failing', async () => {
    const f = setup();
    redis.status = 'reconnecting';
    await expect(f.register()).rejects.toThrow(ServiceUnavailableException);
    redis.status = 'ready';
    redis.eval.mockRejectedValueOnce(new Error('NOSCRIPT'));
    await expect(f.register()).rejects.toThrow(ServiceUnavailableException);
    vi.useFakeTimers();
    redis.eval.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(1), 5000)));
    const late = expect(f.register()).rejects.toThrow(ServiceUnavailableException);
    await vi.advanceTimersByTimeAsync(5100);
    await late;
    expect(f.count).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it('reports a database failure honestly without passing on its details', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const f = setup();
    f.users.getUserByEmail.mockRejectedValueOnce(new Error(f.email));
    const refused = await f.register().catch((e: Error) => e);
    expect(refused).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((refused as ServiceUnavailableException).getResponse())).not.toContain(f.email);
    f.create.mockRejectedValueOnce(new Error(f.email));
    await expect(f.register()).rejects.toThrow(ServiceUnavailableException);
    expect(f.accounts()).toBe(0);
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('says so when the verification email was not delivered, and a resend can follow', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = setup();
    f.sendEmail.mockRejectedValue(new Error(f.email));
    const refused = await f.register().catch((e: Error) => e);
    expect(refused).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((refused as ServiceUnavailableException).getResponse())).not.toContain(f.email);
    expect(f.sendEmail).toHaveBeenCalledTimes(3);
    expect(log).not.toHaveBeenCalled();
    expect(warn.mock.calls).toEqual([['Private email delivery failed after 3 attempts.']]);
    expect(f.account()).toMatchObject({ activated: false });
    await expect(f.login()).rejects.toThrow('not activated');

    // A repeated submit neither creates a second account nor reveals anything.
    await expect(f.register()).resolves.toEqual({ activate: true });
    expect(f.accounts()).toBe(1);
    expect(f.sendEmail).toHaveBeenCalledTimes(3);

    // The existing resend works once mail is back, even with sign-up closed.
    vi.stubEnv('OURS_PUBLIC_TRIALS', undefined);
    f.sendEmail.mockResolvedValue({ accepted: [f.email] });
    await expect(f.auth.resendActivationEmail(f.email)).resolves.toBe(true);
    expect(f.sendEmail).toHaveBeenCalledTimes(4);
    expect(log).not.toHaveBeenCalled();
  });

  it('leaves upstream registration closed while trials are on', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const f = setup();
    await expect(f.auth.canRegister('LOCAL')).resolves.toBe(false);
    await expect(f.signup()).rejects.toThrow('Registration is disabled');
    expect(f.create).not.toHaveBeenCalled();
  });
});
