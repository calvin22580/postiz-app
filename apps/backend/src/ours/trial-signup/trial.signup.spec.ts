// Exercise real Nest validation and route metadata, auth, upstream's
// password reset and activation resend routes and nested create. No network,
// provider, signing key or saved credentials. A disposable local PostgreSQL
// is used only for the opt-in OURS_TRIAL_CODE_TEST_DATABASE_URL case.
// The Redis scripts are modelled here. With OURS_TEST_REDIS_URL set (a
// disposable local Redis), the last tests check the model and the
// repository's keys against them.
import 'reflect-metadata';
import { statSync } from 'node:fs';
import { Redis } from 'ioredis';
// OURS (2026-12-17): distinguish the owner rehearsal from every earlier opening.
import { OWNER_SCOPE, OWNER_ACCOUNT, withOwnerFixture } from '@gitroom/nestjs-libraries/ours/plans/owner.fixture';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { createHash, randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException, ConflictException, ForbiddenException, NotFoundException, RequestMethod,
  ServiceUnavailableException, ValidationPipe,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { ThrottlerException } from '@nestjs/throttler';
import { defer, lastValueFrom, of } from 'rxjs';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Request } from 'express';
import { Prisma, PrismaClient } from '@prisma/client';
import type { User } from '@prisma/client';
import { AuthController } from '@gitroom/backend/api/routes/auth.controller';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { ForgotPasswordDto } from '@gitroom/nestjs-libraries/dtos/auth/forgot.password.dto';
import { ResendActivationDto } from '@gitroom/nestjs-libraries/dtos/auth/resend-activation.dto';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { NewsletterService } from '@gitroom/nestjs-libraries/newsletter/newsletter.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { OwnerEmailDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import { ownerInvitesOn, publicTrialsOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { TrialChannelRepository } from '@gitroom/nestjs-libraries/ours/trial-channels/trial.channel.repository';
import { TrialCompleteDto } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.dto';
import {
  TRIAL_ATTEMPT, TRIAL_CONSUME, TRIAL_ISSUE, TrialSignupRepository, trialAttemptLimits, trialSource,
} from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';
import { checkSignedOut } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import {
  TRIAL_CAP_COUNTER, TRIAL_CAP_MAX, TRIAL_CODE_COUNTER, TrialSignupService, parseStrictUtcIso, trialTestRestriction,
  trialWorkspaceCap,
} from './trial.signup.service';
import { TrialSignupController } from './trial.signup.controller';
import { TrialRecoveryInterceptor } from './trial.recovery.interceptor';

const redis = vi.hoisted(() => ({ status: 'ready', set: vi.fn(), del: vi.fn(), eval: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/attribution/attribution.service', () => ({ AttributionService: class {} }));
vi.mock('@gitroom/nestjs-libraries/track/track.service', () => ({ TrackService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/social/farcaster.provider', () => ({ FarcasterProvider: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('@gitroom/nestjs-libraries/sentry/initialize.sentry', () => ({ setSentryUserContext: vi.fn() }));
vi.mock('@gitroom/helpers/auth/auth.service', () => ({
  AuthService: {
    signJWT: vi.fn(), verifyJWT: vi.fn(), fixedEncryption: vi.fn(), issuedBefore: () => false,
    hashPassword: vi.fn(() => 'hashed'), comparePassword: () => true,
  },
}));
vi.mock('@gitroom/nestjs-libraries/newsletter/newsletter.service', () => ({ NewsletterService: { register: vi.fn() } }));
vi.mock('@gitroom/nestjs-libraries/emails/node.mailer.provider', () => ({ NodeMailerProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/emails/resend.provider', () => ({ ResendProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/emails/ses.provider', () => ({ SesProvider: class {} }));
vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: vi.fn() }));

const origin = 'https://app.example.invalid';
const ip = '203.0.113.7';
const MINUTES_10 = 10 * 60 * 1000;
const address = () => randomUUID() + '@example.invalid';
const pipe = new ValidationPipe({ transform: true });
const req = (body: object, extra = {}) => ({
  body, is: () => true, headers: { origin }, cookies: {}, query: {}, ...extra,
}) as unknown as Request;
const other = (code: string) => String((Number(code) + 1) % 100_000_000).padStart(8, '0');
// Team invitations as upstream's sign-in reads them: a live one, an expired
// one, and anything else fails verification.
const invitation = (token: string) => {
  const until = token === 'live-invite' ? MINUTES_10 : token === 'expired-invite' ? -1000 : undefined;
  if (until === undefined) throw new Error('invalid signature');
  return { id: 'inviter', orgId: 'team', role: 'USER', timeLimit: new Date(Date.now() + until).toISOString() };
};

// Each Redis script call as one atomic step, line for line with the Lua.
const counters = new Map<string, number>();
const hashes = new Map<string, { fields: Map<string, string>; until: number }>();
function modelRedis(script: string, count: number, ...args: (string | number)[]): Promise<number> {
  const keys = args.slice(0, count).map(String);
  const argv = args.slice(count).map(String);
  if (script === TRIAL_ATTEMPT) {
    const limits = argv.slice(0, count).map(Number);
    if (keys.some((key, i) => (counters.get(key) || 0) >= limits[i])) return Promise.resolve(0);
    for (const key of keys) counters.set(key, (counters.get(key) || 0) + 1);
    return Promise.resolve(1);
  }
  const stored = hashes.get(keys[0]);
  const hash = stored && Date.now() < stored.until ? stored : undefined;
  if (!hash) hashes.delete(keys[0]);
  const now = Number(argv[1]);
  if (script === TRIAL_ISSUE) {
    const fields = hash?.fields ?? new Map<string, string>();
    for (const [field, value] of [...fields]) {
      const expires = /^(\d+):\d+$/.exec(value);
      if (!expires || Number(expires[1]) <= now) fields.delete(field);
    }
    fields.set(argv[0], `${argv[2]}:0`);
    hashes.set(keys[0], { fields, until: Date.now() + Number(argv[3]) });
    return Promise.resolve(1);
  }
  if (script === TRIAL_CONSUME) {
    if (!hash) return Promise.resolve(0);
    for (const [field, value] of hash.fields) {
      const expires = /^(\d+):\d+$/.exec(value);
      if (field === argv[0] && expires && Number(expires[1]) > now) {
        hashes.delete(keys[0]);
        return Promise.resolve(1);
      }
    }
    for (const [field, value] of [...hash.fields]) {
      const parts = /^(\d+):(\d+)$/.exec(value);
      if (!parts || Number(parts[1]) <= now || Number(parts[2]) + 1 >= Number(argv[2])) hash.fields.delete(field);
      else hash.fields.set(field, `${parts[1]}:${Number(parts[2]) + 1}`);
    }
    if (!hash.fields.size) hashes.delete(keys[0]);
    return Promise.resolve(0);
  }
  return Promise.reject(new Error('unknown script'));
}

type UsageRow = { organizationId: string; period: string; metric: string; used: number };
const usageKey = (organizationId: string, period: string, metric: string) =>
  `${organizationId}\0${period}\0${metric}`;

function setup(usageRows = new Map<string, UsageRow>(), db?: PrismaClient) {
  const email = address();
  const password = randomUUID();
  const sendEmail = vi.fn(async (to: string, ..._rest: unknown[]) => ({ accepted: [to] }));
  const mail: EmailService = Object.assign(Object.create(EmailService.prototype), {
    emailService: { name: 'nodemailer', validateEnvKeys: ['EMAIL_HOST'], sendEmail },
  });
  const accounts: User[] = [];
  const find = (value: string) => accounts.find(a => a.email.toLowerCase() === value.toLowerCase());
  const users = {
    getUserByEmail: vi.fn(async (value: string) => { const a = find(value); return a && { ...a }; }),
    getUserById: vi.fn(async (id: string) => { const a = accounts.find(u => u.id === id); return a && { ...a }; }),
    activateUser: vi.fn(async (id: string) => { accounts.find(u => u.id === id)!.activated = true; }),
  };
  // Only the organisation and usage counter models exist:
  // any other model, such as a plan subscription or AI usage row, would fail.
  const create = vi.fn(async ({ data }) => {
    const user = data.users.create.user.create;
    // Prisma's unique constraint error names the address.
    if (find(user.email)) throw new Error(`Unique constraint failed: ${user.email}`);
    const account = { id: 'owner-' + randomUUID(), createdAt: new Date(), ...user } as User;
    return { id: 'org-' + randomUUID(), users: [{ user: { ...account } }] };
  });
  const count = vi.fn(async () => 1);
  const repository = new OrganizationRepository(
    { model: { organization: { count } } } as any, null as any, null as any, null
  );
  const usageModel = {
    findMany: vi.fn(async ({ where }: { where: { organizationId: string; period: string } }) =>
      [...usageRows.values()]
        .filter(row => row.organizationId === where.organizationId && row.period === where.period)
        .map(({ metric, used }) => ({ metric, used }))
    ),
    upsert: vi.fn(async ({ create: row }: { create: { organizationId: string; period: string; metric: string } }) => {
      const key = usageKey(row.organizationId, row.period, row.metric);
      if (!usageRows.has(key)) usageRows.set(key, { ...row, used: 0 });
      return { id: key };
    }),
    updateMany: vi.fn(async ({ where, data }: {
      where: { organizationId: string; period: string; metric: string; used: { lt?: number; gt?: number; gte?: number } };
      data: { used: { increment?: number; decrement?: number } };
    }) => {
      const key = usageKey(where.organizationId, where.period, where.metric);
      const row = usageRows.get(key);
      if (!row) return { count: 0 };
      if (where.used.gte !== undefined && row.used < where.used.gte) return { count: 0 };
      if (where.used.lt !== undefined && !(row.used < where.used.lt)) return { count: 0 };
      if (where.used.gt !== undefined && !(row.used > where.used.gt)) return { count: 0 };
      row.used += (data.used.increment ?? 0) - (data.used.decrement ?? 0);
      return { count: 1 };
    }),
  };
  // Only usage is exercised. The billing version also takes a transaction
  // after the three stores. Both use the same real claim and read methods.
  const plans: PlanRepository = Reflect.construct(PlanRepository, [
    null, { model: db ?? { oursUsageCounter: usageModel } }, null, null,
  ]);
  const giveBack = vi.spyOn(plans, 'giveBack');
  const capUsed = () => usageRows.get(
    usageKey(TRIAL_CAP_COUNTER.organizationId, TRIAL_CAP_COUNTER.period, TRIAL_CAP_COUNTER.metric)
  )?.used ?? 0;
  const organisations = new OrganizationService(repository, { hasEmailProvider: () => mail.hasProvider() } as any);
  const joins = [vi.spyOn(organisations, 'addUserToOrg'), vi.spyOn(repository, 'addUserToOrg')];
  const lead = vi.fn(async () => {});
  const track = vi.fn(async () => {});
  const auth = new AuthService(users as any, organisations, mail, null as any, { lead } as any, { track } as any);
  const recordSignup = vi.fn(async () => ({ id: 'signup' }));
  const channels = new TrialChannelRepository(null as never, { model: {
    $transaction: async (run: (tx: unknown) => ReturnType<typeof create>) => {
      const workspace = await run({
        organization: {
          create, update: async ({ where }: { where: { id: string } }) => ({ id: where.id }),
        },
        oursUsageCounter: { create: recordSignup },
      });
      // Only this transaction's owner becomes visible on commit. A competing
      // signup seeded by a test remains visible even when this one aborts.
      accounts.push(workspace.users[0].user);
      return workspace;
    },
  } } as any);
  const service = new TrialSignupService(new TrialSignupRepository(), auth, users as any, repository, mail, plans, channels);
  const controller = new TrialSignupController(service, auth);
  const upstream = new AuthController(auth, mail, { lead } as any, { track } as any);
  const interceptor = new TrialRecoveryInterceptor(new Reflector(), service);

  // The code in the latest email to an address.
  const codeFor = (to = email) => {
    const html = sendEmail.mock.calls.filter(call => call[0] === to).at(-1)?.[2] as string;
    return />(\d{8})<\/p>/.exec(html || '')?.[1] as string;
  };
  async function send(fields: Record<string, unknown> = {}, extra = {}, from = ip) {
    const raw = { email, ...fields };
    const body = await pipe.transform(raw, { type: 'body', metatype: OwnerEmailDto }) as OwnerEmailDto;
    return controller.request(req(raw, extra), body, from);
  }
  async function complete(fields: Record<string, unknown> = {}, extra = {}, from = ip) {
    const raw: Record<string, unknown> = { email, company: ' Test business ', password, ...fields };
    if (!('code' in fields)) raw.code = codeFor(String(raw.email));
    const body = await pipe.transform(raw, { type: 'body', metatype: TrialCompleteDto }) as TrialCompleteDto;
    return controller.complete(req(raw, extra), body, from, 'test');
  }
  // Upstream's POST /auth/forgot or /auth/resend-activation, as Nest runs
  // them: interceptor, validation, then upstream's handler.
  async function recover(handler: 'forgot' | 'resendActivation', body: Record<string, unknown>, extra = {}, from = ip) {
    const request = Object.assign(req(body, extra), { method: 'POST', ip: from });
    const context = new ExecutionContextHost([request], AuthController, upstream[handler]);
    const metatype = handler === 'forgot' ? ForgotPasswordDto : ResendActivationDto;
    return lastValueFrom(await interceptor.intercept(context, {
      handle: () => defer(async () => upstream[handler](
        await pipe.transform(request.body, { type: 'body', metatype }) as ForgotPasswordDto & ResendActivationDto
      )),
    }));
  }
  // As upstream's app sends them.
  const forgot = (value: unknown = email, from = ip, extra = {}) =>
    recover('forgot', { email: value, provider: 'LOCAL' }, extra, from);
  const resend = (value: unknown = email, from = ip, extra = {}) =>
    recover('resendActivation', { email: value }, extra, from);
  const seed = (fields: Partial<User> = {}) => {
    accounts.push({ id: 'existing', email, providerName: 'LOCAL', activated: true, ...fields } as User);
  };
  const login = (value = email) => auth.routeAuth('LOCAL', Object.assign(new LoginUserDto(), { email: value, password }), '', '');
  const signIn = async (value = email, org?: string) => {
    const body = Object.assign(new LoginUserDto(), { email: value, password, provider: 'LOCAL' });
    const headers = new Headers();
    const response = {
      header: (name: string, value: string) => headers.set(name, value),
      cookie: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn(),
      type: vi.fn().mockReturnThis(), send: vi.fn(),
    };
    await upstream.login(req(body, { cookies: { org } }), body, response as any, ip, 'test');
    return { headers, ...response };
  };
  const signup = () => auth.routeAuth('LOCAL', Object.assign(new CreateOrgUserDto(), {
    email: address(), password, provider: 'LOCAL', company: 'Normal registration',
  }), '', '');
  // The service alone, without the controller's request checks.
  const direct = {
    send: () => service.request(email, ip),
    complete: () => service.complete(
      Object.assign(new TrialCompleteDto(), { email, code: '12345678', company: 'Test business', password }), ip, 'test'
    ),
  };
  return {
    send, complete, recover, forgot, resend, direct, seed, login, signup, codeFor, email, password, create, count,
    sendEmail, users, auth, mail, joins, lead, track, accounts, interceptor, usageModel, usageRows, plans, giveBack,
    capUsed, signIn, recordSignup,
  };
}

const evals = (script: string) => redis.eval.mock.calls.filter(call => call[0] === script);
const quiet = () => ['log', 'warn', 'error', 'info'].map(name => vi.spyOn(console, name as 'log').mockImplementation(() => {}));

beforeEach(() => {
  vi.clearAllMocks();
  counters.clear();
  hashes.clear();
  redis.status = 'ready';
  redis.eval.mockImplementation(modelRedis);
  const firstLogins = new Set<string>();
  redis.set.mockImplementation(async (key: string) => { firstLogins.add(key); return 'OK'; });
  redis.del.mockImplementation(async (key: string) => Number(firstLogins.delete(key)));
  for (const [key, value] of Object.entries({
    OURS_PUBLIC_TRIALS: 'true', OURS_TRIAL_ONLY: 'true', DISABLE_REGISTRATION: 'true',
    OURS_OWNER_INVITE: '', OURS_TRIAL_SOURCE_LIMIT: '', OURS_TRIAL_EMAIL_LIMIT: '', OURS_TRIAL_HOURLY_LIMIT: '',
    REDIS_URL: 'mock', FRONTEND_URL: origin, EMAIL_FROM_NAME: 'Test', NEXT_PUBLIC_BRAND_NAME: '', OURS_EMAIL_LAYOUT: '',
    EMAIL_FROM_ADDRESS: address(), EMAIL_HOST: 'example.invalid',
    JWT_SECRET: 'mocked', NOT_SECURED: '', POSTIZ_GENERIC_OAUTH: '', POSTIZ_OAUTH_CLIENT_ID: '', DISALLOW_PLUS: '',
  })) vi.stubEnv(key, value);
  vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', undefined);
  vi.stubEnv('OURS_TRIAL_PILOT_APPROVED', undefined);
  vi.stubEnv('OURS_TRIAL_CODE_CAP', undefined);
  vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', undefined);
  vi.stubEnv('OURS_TRIAL_TEST_UNTIL', undefined);
  vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', undefined);
  vi.mocked(AuthChecker.signJWT).mockImplementation(() => randomUUID());
  vi.mocked(AuthChecker.verifyJWT).mockImplementation(invitation as typeof AuthChecker.verifyJWT);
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

  // OURS (2026-12-19): the hosted Standard stages, as the deploy gate allows them.
  const hostedStandard = (sales?: 'test' | 'live') => {
    for (const [key, value] of Object.entries({
      NODE_ENV: 'production', OURS_BILLING_MODE: 'stripe', OURS_STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
      OURS_STRIPE_SECRET_KEY: sales === 'live' ? 'sk_live_fixture' : 'sk_test_fixture',
      OURS_SCHEDULER_STANDARD_MODE: sales === 'live' ? 'live' : 'test',
      OURS_STRIPE_ALLOW_LIVE: sales === 'live' ? 'true' : undefined,
      OURS_STANDARD_TEST_SALES: sales === 'test' ? 'true' : undefined,
      OURS_STANDARD_LIVE_SALES: sales === 'live' ? 'true' : undefined,
      OURS_TRIAL_ONLY: sales ? 'false' : 'true',
    })) vi.stubEnv(key, value);
  };

  it('stays on while hosted Standard sales stand in for trial-only, and only then', () => {
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    expect(publicTrialsOn()).toBe(false);
    for (const sales of ['test', 'live'] as const) {
      hostedStandard(sales);
      expect(publicTrialsOn()).toBe(true);
    }
    for (const [key, value] of [
      ['OURS_STANDARD_LIVE_SALES', undefined], ['OURS_STANDARD_TEST_SALES', 'true'],
      ['OURS_STRIPE_ALLOW_LIVE', undefined], ['OURS_STRIPE_SECRET_KEY', 'sk_test_fixture'],
      ['OURS_STRIPE_WEBHOOK_SECRET', ''], ['NODE_ENV', 'test'], ['OURS_PUBLIC_TRIALS', 'false'],
      ['DISABLE_REGISTRATION', 'false'],
    ] as const) {
      hostedStandard('live');
      vi.stubEnv(key, value);
      expect(publicTrialsOn()).toBe(false);
    }
    // Recognising Standard without sales never replaces trial-only.
    hostedStandard();
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    expect(publicTrialsOn()).toBe(false);
  });

  it.each([undefined, 'test', 'live'] as const)(
    'starts the Standard trial for a hosted sign-up while Standard is recognised (sales %s)',
    async (sales) => {
      hostedStandard(sales);
      const f = setup();
      await f.send();
      await expect(f.complete()).resolves.toEqual({ created: true });
      const organizationId = (await f.create.mock.results[0].value).id;
      expect(f.recordSignup.mock.calls).toEqual(['publicTrialSignups', 'schedulerTrialSignups'].map(metric => [{
        data: { organizationId, period: 'lifetime', metric, used: 1 }, select: { id: true },
      }]));
    }
  );

  it('keeps the ordinary trial when Standard is not recognised', async () => {
    hostedStandard();
    vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', '');
    const f = setup();
    await f.send();
    await expect(f.complete()).resolves.toEqual({ created: true });
    expect(f.recordSignup.mock.calls.map(([call]) => (call as { data: { metric: string } }).data.metric))
      .toEqual(['publicTrialSignups']);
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
    await expect(f.direct.send()).rejects.toThrow(error);
    await expect(f.direct.complete()).rejects.toThrow(error);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.count).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it('refuses without an email provider, or before the first workspace exists', async () => {
    const f = setup();
    vi.spyOn(f.mail, 'hasProvider').mockReturnValueOnce(false);
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    expect(redis.eval).not.toHaveBeenCalled();
    f.count.mockResolvedValueOnce(0);
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    expect(f.sendEmail).not.toHaveBeenCalled();

    await f.send();
    f.count.mockResolvedValueOnce(0);
    await expect(f.complete()).rejects.toThrow(ServiceUnavailableException);
    expect(f.create).not.toHaveBeenCalled();
  });

  it('emails an eight-digit code to the address and stores nothing else', async () => {
    const logs = quiet();
    const fetch = vi.spyOn(globalThis, 'fetch');
    const f = setup();
    await expect(f.send({ email: '  ' + f.email.toUpperCase() + ' ' })).resolves.toEqual({ sent: true });
    expect(f.create).not.toHaveBeenCalled();
    expect(f.accounts).toHaveLength(0);
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    const [to, subject, html, fromName, fromAddress, replyTo, headers] = f.sendEmail.mock.calls[0] as unknown as string[];
    expect(to === f.email).toBe(true);
    expect(subject).toBe('Your Kanosena verification code');
    expect([fromName, fromAddress]).toEqual([process.env.EMAIL_FROM_NAME, process.env.EMAIL_FROM_ADDRESS]);
    expect(replyTo).toBeUndefined();
    expect(headers).toBeUndefined();
    const code = f.codeFor();
    expect(code).toMatch(/^\d{8}$/);
    expect(html).toContain('It expires in 10 minutes. Do not share it with anyone.');
    expect(html).toContain('If you did not ask for this code, you can ignore this email.');
    expect(html).not.toContain('/auth/');

    // Redis holds only digests and expiry times.
    const stored = JSON.stringify([redis.eval.mock.calls, [...counters], [...hashes].map(([k, v]) => [k, [...v.fields]])]);
    expect([f.email, code, ip].some(value => stored.includes(value))).toBe(false);
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    await expect(f.login()).rejects.toThrow('Invalid user name or password');
  });

  it('creates one activated owner in a new workspace only with the code, without marketing or a session', async () => {
    const logs = quiet();
    const fetch = vi.spyOn(globalThis, 'fetch');
    const f = setup();
    await f.send();
    const password = ' ' + f.password + ' ';
    await expect(f.complete({ password })).resolves.toEqual({ created: true });
    expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.recordSignup).toHaveBeenCalledWith({
      data: { organizationId: (await f.create.mock.results[0].value).id, period: 'lifetime', metric: 'publicTrialSignups', used: 1 },
      select: { id: true },
    });
    const data = f.create.mock.calls[0][0].data;
    expect(data.name).toBe('Test business');
    expect(data.users.create.role).toBe('SUPERADMIN');
    expect(data.users.create.user.create).toMatchObject({ providerName: 'LOCAL', activated: true, password: 'hashed' });
    expect(data.users.create.user.create.email === f.email).toBe(true);
    expect(data.users.create.user.create.isSuperAdmin).toBeUndefined();
    // The password is used exactly as typed.
    expect(vi.mocked(AuthChecker.hashPassword)).toHaveBeenCalledWith(password);
    for (const join of f.joins) expect(join).not.toHaveBeenCalled();
    expect(f.lead).not.toHaveBeenCalled();
    expect(f.track).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(NewsletterService.register).not.toHaveBeenCalled();
    // No activation email, link or session token.
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    expect(AuthChecker.signJWT).not.toHaveBeenCalled();
    expect(f.users.activateUser).not.toHaveBeenCalled();
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);
    // The page then signs in as usual.
    await expect(f.login()).resolves.toMatchObject({ addedOrg: false });
  });

  it('rolls back the account if its channel restriction cannot be recorded', async () => {
    const f = setup();
    await f.send();
    f.recordSignup.mockRejectedValueOnce(new Error('unavailable'));
    await expect(f.complete()).rejects.toThrow(ServiceUnavailableException);
    expect(f.accounts).toHaveLength(0);
    expect(redis.set).not.toHaveBeenCalled();
    await expect(f.login()).rejects.toThrow('Invalid user name or password');
  });

  it('opens Business profile only on the new trial owner’s first successful password sign-in', async () => {
    const f = setup();
    await f.send();
    expect(redis.set).not.toHaveBeenCalled();
    await f.complete();
    expect(redis.set).toHaveBeenCalledOnce();
    const key = redis.set.mock.calls[0][0];
    expect(key).toMatch(/^ours:trial-signup:v1:profile:[a-f0-9]{64}$/);
    expect(key).not.toContain(f.accounts[0].id);
    expect(key).not.toContain(f.email);
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
    const otherOwner = address();
    f.seed({ email: otherOwner, createdAt: new Date() });
    expect((await f.signIn(otherOwner)).headers.has('onboarding')).toBe(false);
    vi.spyOn(AuthChecker, 'comparePassword').mockReturnValueOnce(false);
    const failed = await f.signIn();
    expect(failed.status).toHaveBeenCalledWith(400);
    expect(failed.headers.has('onboarding')).toBe(false);
    const first = await f.signIn(f.email.toUpperCase());
    expect(first.json).toHaveBeenCalledWith({ login: true });
    expect(first.headers.get('onboarding')).toBe('business-profile');
    expect(first.headers.get('reload')).toBe('true');
    const returning = await f.signIn();
    expect(returning.headers.has('onboarding')).toBe(false);
    expect(returning.headers.get('reload')).toBe('true');
  });

  it('keeps an invited team as the destination and does not defer setup to another sign-in', async () => {
    const f = setup();
    await f.send();
    await f.complete();
    f.joins[0].mockResolvedValueOnce({ organizationId: 'team' } as any);
    const invited = await f.signIn(f.email, 'live-invite');
    expect(invited.cookie).toHaveBeenCalledWith('showorg', 'team', expect.anything());
    expect(invited.headers.has('onboarding')).toBe(false);
    expect((await f.signIn()).headers.has('onboarding')).toBe(false);
  });

  it('still opens the trial profile when the team invitation was already used', async () => {
    const f = setup();
    await f.send();
    await f.complete();
    f.joins[0].mockResolvedValueOnce(false);
    const first = await f.signIn(f.email, 'live-invite');
    expect(f.joins[0]).toHaveBeenCalledOnce();
    expect(first.cookie).not.toHaveBeenCalledWith('showorg', expect.anything(), expect.anything());
    expect(first.headers.get('onboarding')).toBe('business-profile');
    expect((await f.signIn()).headers.has('onboarding')).toBe(false);
  });

  it.each([
    ['established', new Date(Date.now() - 15 * 86400 * 1000)],
    ['missing a valid creation time', new Date(NaN)],
  ] as const)('skips the reminder store for an account that is %s', async (_, createdAt) => {
    const f = setup();
    f.seed({ createdAt });
    const login = await f.signIn();
    expect(login.headers.get('reload')).toBe('true');
    expect(login.headers.has('onboarding')).toBe(false);
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('never makes account creation or sign-in depend on the optional profile reminder', async () => {
    const f = setup();
    await f.send();
    redis.set.mockRejectedValueOnce(new Error('write unavailable'));
    await expect(f.complete()).resolves.toEqual({ created: true });
    redis.del.mockRejectedValueOnce(new Error('read unavailable'));
    const first = await f.signIn();
    expect(first.headers.get('reload')).toBe('true');
    expect(first.headers.has('onboarding')).toBe(false);
    expect(first.json).toHaveBeenCalledWith({ login: true });
  });

  it('keeps earlier codes after a resend, and spends them all on success', async () => {
    quiet();
    const f = setup();
    await f.send();
    const first = f.codeFor();
    await f.send();
    const second = f.codeFor();
    expect(f.sendEmail).toHaveBeenCalledTimes(2);
    await expect(f.complete({ code: first })).resolves.toEqual({ created: true });
    await expect(f.complete({ code: second })).rejects.toThrow(BadRequestException);
    await expect(f.complete({ code: first })).rejects.toThrow(BadRequestException);
    expect(f.create).toHaveBeenCalledTimes(1);
  });

  it('allows four wrong codes, voids every code at the fifth, from any network', async () => {
    quiet();
    const f = setup();
    await f.send();
    const code = f.codeFor();
    for (let i = 0; i < 4; i++) {
      await expect(f.complete({ code: other(code) }, {}, `198.51.100.${i}`)).rejects.toThrow(BadRequestException);
    }
    await expect(f.complete({ code })).resolves.toEqual({ created: true });

    const g = setup();
    await g.send();
    const lost = g.codeFor();
    for (let i = 0; i < 5; i++) {
      await expect(g.complete({ code: other(lost) }, {}, `198.51.100.${i}`)).rejects.toThrow(BadRequestException);
    }
    await expect(g.complete({ code: lost })).rejects.toThrow(BadRequestException);
    expect(g.create).not.toHaveBeenCalled();
    // A new code starts again.
    await g.send();
    await expect(g.complete()).resolves.toEqual({ created: true });
  });

  it('expires a code after ten minutes', async () => {
    quiet();
    const now = vi.spyOn(Date, 'now');
    const start = Date.now();
    now.mockReturnValue(start);
    const f = setup();
    await f.send();
    now.mockReturnValue(start + MINUTES_10 - 1);
    await expect(f.complete()).resolves.toEqual({ created: true });

    const g = setup();
    now.mockReturnValue(start);
    await g.send();
    now.mockReturnValue(start + MINUTES_10);
    await expect(g.complete()).rejects.toThrow(BadRequestException);
    expect(g.create).not.toHaveBeenCalled();
  });

  it('answers the same for an existing address, and never emails, changes or reveals it', async () => {
    quiet();
    const f = setup();
    const fresh = await f.send();
    for (const activated of [true, false]) {
      const g = setup();
      g.seed({ activated });
      redis.eval.mockClear();
      await expect(g.send()).resolves.toEqual(fresh);
      expect(g.sendEmail).not.toHaveBeenCalled();
      expect(evals(TRIAL_ISSUE)).toHaveLength(0);
      // Without a code there is nothing to tell apart from a wrong one.
      await expect(g.complete({ code: '12345678' })).rejects.toThrow(BadRequestException);
      expect(g.create).not.toHaveBeenCalled();
      expect(g.users.activateUser).not.toHaveBeenCalled();
      for (const join of g.joins) expect(join).not.toHaveBeenCalled();
      expect(g.accounts).toEqual([expect.objectContaining({ id: 'existing', activated })]);
    }
  });

  it('answers 409 only after a valid code, and never passes on database details', async () => {
    quiet();
    const f = setup();
    await f.send();
    // An account made for the address after the code was sent.
    f.seed();
    const refused = await f.complete().catch((e: Error) => e);
    expect(refused).toBeInstanceOf(ConflictException);
    expect(f.create).not.toHaveBeenCalled();

    // Another sign-up wins the unique constraint during the create.
    const g = setup();
    await g.send();
    g.create.mockImplementationOnce(async ({ data }) => {
      g.seed();
      throw new Error(`Unique constraint failed: ${data.users.create.user.create.email}`);
    });
    const raced = await g.complete().catch((e: Error) => e);
    expect(raced).toBeInstanceOf(ConflictException);
    expect(JSON.stringify((raced as ConflictException).getResponse())).not.toContain(g.email);
  });

  it('spends a code once when it is submitted twice at the same time', async () => {
    quiet();
    const f = setup();
    await f.send();
    const results = await Promise.allSettled([f.complete(), f.complete({}, {}, '198.51.100.1')]);
    expect(results.filter(r => r.status === 'fulfilled')).toEqual([{ status: 'fulfilled', value: { created: true } }]);
    const [failed] = results.filter(r => r.status === 'rejected') as PromiseRejectedResult[];
    expect(failed.reason).toBeInstanceOf(BadRequestException);
    expect(f.create).toHaveBeenCalledTimes(1);
  });

  it('keeps simultaneous sign-ups for different addresses apart', async () => {
    quiet();
    const f = setup();
    const people = [address(), address(), address()].map((email, i) => ({ email, company: `Business ${i + 1}` }));
    await Promise.all(people.map(({ email }, i) => f.send({ email }, {}, `198.51.100.${i}`)));
    // One address's code does nothing for another.
    await expect(f.complete({ email: people[1].email, code: f.codeFor(people[0].email) })).rejects.toThrow(BadRequestException);
    await expect(Promise.all(people.map(person => f.complete(person, {}, '192.0.2.1'))))
      .resolves.toEqual(people.map(() => ({ created: true })));
    expect(f.create).toHaveBeenCalledTimes(3);
    for (const { email, company } of people) {
      const [call] = f.create.mock.calls.filter(([{ data }]) => data.name === company);
      expect(call[0].data.users.create.user.create.email === email).toBe(true);
    }
    for (const join of f.joins) expect(join).not.toHaveBeenCalled();
    await expect(Promise.all(people.map(({ email }) => f.login(email)))).resolves.toHaveLength(3);
  });

  it('refuses team inputs, sessions, other origins, extra fields and invalid details before counting or spending', async () => {
    quiet();
    const f = setup();
    const refusals = [
      { cookies: { org: 'live-invite' } }, { cookies: { auth: 'session' } },
      { headers: { origin, org: 'live-invite' } }, { headers: { origin, auth: 'session' } }, { query: { org: 'team' } },
      { headers: { origin: 'https://other.example.invalid' } }, { headers: {} }, { is: () => false },
    ];
    for (const extra of refusals) {
      await expect(f.send({}, extra)).rejects.toThrow(BadRequestException);
      await expect(f.complete({ code: '12345678' }, extra)).rejects.toThrow(BadRequestException);
    }
    for (const fields of [
      { password: f.password }, { company: 'Test business' }, { code: '12345678' }, { provider: 'LOCAL' },
      { datafast_visitor_id: 'x' }, { email: 'bad' }, { email: undefined },
    ]) await expect(f.send(fields)).rejects.toThrow(BadRequestException);
    for (const fields of [
      { provider: 'GOOGLE' }, { providerToken: 'x' }, { orgId: 'team' }, { role: 'ADMIN' },
      { datafast_visitor_id: 'x' }, { attribution: { gclid: 'x' } }, { trackSignup: true },
      { code: '1234567' }, { code: '123456789' }, { code: ' 12345678' }, { code: '1234567a' },
      { code: 12345678 }, { code: '１２３４５６７８' }, { code: undefined },
      { email: 'bad' }, { email: undefined }, { password: 'x'.repeat(11) }, { password: 'x'.repeat(65) },
      { password: '\u00e9'.repeat(6) }, { password: '€'.repeat(25) }, { password: 123456789012 }, { password: undefined },
      { company: '  ab  ' }, { company: 'x'.repeat(129) }, { company: undefined },
    ]) await expect(f.complete({ code: '12345678', ...fields })).rejects.toThrow(BadRequestException);
    vi.stubEnv('DISALLOW_PLUS', 'true');
    await expect(f.send({ email: 'owner+ads@example.invalid' })).rejects.toThrow(BadRequestException);
    await expect(f.complete({ email: 'owner+ads@example.invalid', code: '12345678' })).rejects.toThrow(BadRequestException);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    vi.stubEnv('DISALLOW_PLUS', '');

    // The app's signed-out requests carry no session; an empty header is no session.
    await expect(f.send({}, { headers: { origin, auth: '' } })).resolves.toEqual({ sent: true });
    await expect(f.complete({ company: 'x'.repeat(128), password: '€'.repeat(24) }))
      .resolves.toEqual({ created: true });
    expect(f.create.mock.calls[0][0].data.name).toBe('x'.repeat(128));
  });

  it('checks the password on the step-two DTO itself: 12 to 64 characters, at most 72 bytes, untrimmed', async () => {
    // The validators class-validator runs for the property, by name.
    const failed = async (password: unknown) => {
      const dto = plainToInstance(TrialCompleteDto, { email: address(), code: '12345678', company: 'Test business', password });
      const errors = await validate(dto);
      return Object.keys(errors.find(e => e.property === 'password')?.constraints ?? {}).sort();
    };
    // Six two-byte letters are 12 bytes but 6 characters. 65 ASCII
    // characters fit in 72 bytes. Both fail on characters, as the form does.
    expect(await failed('\u00e9'.repeat(6))).toEqual(['isLength']);
    expect(await failed('x'.repeat(65))).toEqual(['isLength']);
    expect(await failed('x'.repeat(11))).toEqual(['isByteLength', 'isLength']);
    expect(await failed('€'.repeat(25))).toEqual(['isByteLength']);
    expect(await failed(123456789012)).toEqual(['isByteLength', 'isLength', 'isString']);
    expect(await failed(undefined)).toContain('isDefined');
    for (const password of [
      'x'.repeat(12), 'x'.repeat(64), '€'.repeat(24), '\u00e9'.repeat(12), '  ' + 'x'.repeat(10), 'x'.repeat(10) + '  ',
    ]) expect(await failed(password)).toEqual([]);

    // Through Nest's pipe and the controller: refused before any code is
    // checked or spent, or any attempt counted.
    const f = setup();
    for (const password of ['\u00e9'.repeat(6), 'x'.repeat(65)]) {
      await expect(f.complete({ code: '12345678', password })).rejects.toThrow(BadRequestException);
    }
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('ignores an organisation choice or impersonation left after signing out, and never uses it', async () => {
    quiet();
    const f = setup();
    const left = [
      { cookies: { showorg: 'org-left-behind' } },
      { cookies: { impersonate: 'user-left-behind' } },
      { cookies: { showorg: 'org-left-behind', impersonate: 'user-left-behind' } },
      { headers: { origin, showorg: 'org-left-behind', impersonate: 'user-left-behind' } },
      // An invitation that has expired or does not verify, as upstream's sign-in ignores it.
      { cookies: { org: 'expired-invite' } }, { cookies: { org: 'not-signed-by-us' } },
      { headers: { origin, org: 'expired-invite' } },
      { cookies: { org: 'expired-invite', showorg: 'org-left-behind', impersonate: 'user-left-behind' } },
    ];
    for (const [i, extra] of left.entries()) {
      const email = address();
      await expect(f.send({ email }, extra, `198.51.100.${i}`)).resolves.toEqual({ sent: true });
      await expect(f.complete({ email }, extra, `198.51.100.${i}`)).resolves.toEqual({ created: true });
    }
    expect(f.create).toHaveBeenCalledTimes(left.length);
    // Each owns a new workspace only, and nothing joined a team.
    for (const [{ data }] of f.create.mock.calls) {
      expect(data.users.create.role).toBe('SUPERADMIN');
      expect(data.users.create.user.create.isSuperAdmin).toBeUndefined();
    }
    for (const join of f.joins) expect(join).not.toHaveBeenCalled();
    // Only an invitation is ever verified; the choices are not even read as tokens.
    const verified = vi.mocked(AuthChecker.verifyJWT).mock.calls.map(([token]) => token);
    expect(new Set(verified)).toEqual(new Set(['expired-invite', 'not-signed-by-us']));
    expect(AuthChecker.signJWT).not.toHaveBeenCalled();
  });

  it('refuses a session or a live team invitation, as cookie or header, and keeps the owner invitation strict', async () => {
    quiet();
    const f = setup();
    const refused = [
      { cookies: { auth: 'session' } }, { headers: { origin, auth: 'session' } },
      { cookies: { org: 'live-invite' } }, { headers: { origin, org: 'live-invite' } },
      { cookies: { org: 'not-signed-by-us' }, headers: { origin, org: 'live-invite' } },
      { cookies: { org: 'live-invite', showorg: 'org-left-behind' } },
      { cookies: { auth: 'session', showorg: 'org-left-behind', impersonate: 'user-left-behind' } },
    ];
    for (const extra of refused) {
      await expect(f.send({}, extra)).rejects.toThrow(BadRequestException);
      await expect(f.complete({ code: '12345678' }, extra)).rejects.toThrow(BadRequestException);
    }
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    for (const join of f.joins) expect(join).not.toHaveBeenCalled();

    // The owner invitation still refuses any of the four, even left behind.
    for (const extra of [
      { cookies: { showorg: 'org-left-behind' } }, { cookies: { impersonate: 'user-left-behind' } },
      { cookies: { org: 'expired-invite' } }, { headers: { origin, showorg: 'org-left-behind' } },
    ]) expect(() => checkSignedOut(req({}, extra))).toThrow(BadRequestException);
    expect(() => checkSignedOut(req({}))).not.toThrow();
  });

  it('limits sends per source, per address and for the whole service', async () => {
    quiet();
    vi.stubEnv('OURS_TRIAL_SOURCE_LIMIT', '2');
    const f = setup();
    await f.send({ email: address() });
    await f.send({ email: address() });
    await expect(f.send({ email: address() })).rejects.toThrow(ThrottlerException);
    await expect(f.send({ email: address() }, {}, '198.51.100.1')).resolves.toEqual({ sent: true });

    // Cloudflare's address counts, not one the client can set.
    const edge = (value: string) => ({ headers: { origin, 'cf-connecting-ip': value } });
    await f.send({ email: address() }, edge('192.0.2.1'), '198.51.100.2');
    await f.send({ email: address() }, edge('192.0.2.1'), '198.51.100.3');
    await expect(f.send({ email: address() }, edge('192.0.2.1'), '198.51.100.4')).rejects.toThrow(ThrottlerException);

    // An IPv6 /64 is one source.
    await f.send({ email: address() }, {}, '2001:db8:1:2::1');
    await f.send({ email: address() }, {}, '2001:db8:1:2:ffff::5');
    await expect(f.send({ email: address() }, {}, '2001:db8:1:2:abcd::9')).rejects.toThrow(ThrottlerException);
    await expect(f.send({ email: address() }, {}, '2001:db8:1:3::1')).resolves.toEqual({ sent: true });

    // Resends count against the address, from any network, existing or not.
    vi.stubEnv('OURS_TRIAL_EMAIL_LIMIT', '2');
    const g = setup();
    await g.send({}, {}, '198.51.100.10');
    await g.send({ email: ' ' + g.email.toUpperCase() }, {}, '198.51.100.11');
    await expect(g.send({}, {}, '198.51.100.12')).rejects.toThrow(ThrottlerException);
    expect(g.sendEmail).toHaveBeenCalledTimes(2);
    // Codes already sent still work once the sends are used up.
    await expect(g.complete({}, {}, '198.51.100.13')).resolves.toEqual({ created: true });

    counters.clear();
    vi.stubEnv('OURS_TRIAL_HOURLY_LIMIT', '2');
    const h = setup();
    await h.send({ email: address() }, {}, '198.51.100.20');
    await h.send({ email: address() }, {}, '198.51.100.21');
    const lookups = h.count.mock.calls.length;
    await expect(h.send({ email: address() }, {}, '198.51.100.22')).rejects.toThrow(ThrottlerException);
    expect(h.count.mock.calls.length).toBe(lookups);
    expect(h.sendEmail).toHaveBeenCalledTimes(2);
  });

  it('keys Redis by keyed digests, with tunable limits', async () => {
    quiet();
    const f = setup();
    await f.send();
    const code = f.codeFor();
    await f.complete();
    const [script, count, ...args] = evals(TRIAL_ATTEMPT)[0];
    expect(typeof script).toBe('string');
    expect(count).toBe(3);
    expect(args.slice(3)).toEqual([10, 3, 60, 3600, 86400, 3600]);
    const keys = args.slice(0, 3) as string[];
    expect(keys[0]).toMatch(/^ours:trial-signup:v1:code:source:[a-f0-9]{64}$/);
    expect(keys[1]).toMatch(/^ours:trial-signup:v1:code:email:[a-f0-9]{64}$/);
    expect(keys[2]).toBe('ours:trial-signup:v1:code:all');
    const [issued] = evals(TRIAL_ISSUE);
    const [spent] = evals(TRIAL_CONSUME);
    expect(issued[2]).toMatch(/^ours:trial-signup:v1:codes:[a-f0-9]{64}$/);
    expect(spent[2]).toBe(issued[2]);
    expect(spent[3]).toBe(issued[3]);
    expect(issued[3]).toMatch(/^[a-f0-9]{64}$/);
    expect(issued[5] - issued[4]).toBe(MINUTES_10);
    expect(spent[5]).toBe(5);
    // The reset and the resend: the same source and address, other keys.
    await f.forgot();
    await f.resend();
    const [reset, resent] = evals(TRIAL_ATTEMPT).slice(1).map(call => call.slice(2, 5) as string[]);
    expect(reset[0]).toMatch(/^ours:trial-signup:v1:forgot:source:[a-f0-9]{64}$/);
    expect(reset[1]).toMatch(/^ours:trial-signup:v1:forgot:email:[a-f0-9]{64}$/);
    expect(reset[2]).toBe('ours:trial-signup:v1:forgot:all');
    expect(resent[0]).toMatch(/^ours:trial-signup:v1:resend:source:[a-f0-9]{64}$/);
    expect(resent[1]).toMatch(/^ours:trial-signup:v1:resend:email:[a-f0-9]{64}$/);
    expect(resent[2]).toBe('ours:trial-signup:v1:resend:all');
    const digests = [keys, reset, resent].flatMap(group => group.slice(0, 2).map(key => key.split(':').at(-1)));
    expect(new Set(digests).size).toBe(6);
    const everything = JSON.stringify(redis.eval.mock.calls);
    expect([f.email, code, f.password, ip, 'Test business'].some(value => everything.includes(value))).toBe(false);
    // Another signing key, the same source and address: other keys.
    vi.stubEnv('JWT_SECRET', randomUUID());
    await f.send();
    const [source, email] = evals(TRIAL_ATTEMPT)[3].slice(2, 4);
    expect(source).not.toBe(keys[0]);
    expect(email).not.toBe(keys[1]);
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

  it('fails closed when Redis is unavailable, slow or failing, at every step', async () => {
    quiet();
    const f = setup();
    redis.status = 'reconnecting';
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    await expect(f.complete({ code: '12345678' })).rejects.toThrow(ServiceUnavailableException);
    redis.status = 'ready';
    redis.eval.mockRejectedValueOnce(new Error('NOSCRIPT'));
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    // The limit passed, storing the code failed: nothing is emailed.
    redis.eval.mockImplementationOnce(modelRedis).mockRejectedValueOnce(new Error(f.email));
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    expect(f.sendEmail).not.toHaveBeenCalled();

    vi.useFakeTimers();
    redis.eval.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(1), 5000)));
    const late = f.send().catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(5100);
    expect(await late).toBeInstanceOf(ServiceUnavailableException);
    vi.useRealTimers();

    await f.send();
    redis.eval.mockRejectedValueOnce(new Error('READONLY'));
    await expect(f.complete()).rejects.toThrow(ServiceUnavailableException);
    expect(f.create).not.toHaveBeenCalled();
    // The code was not spent.
    await expect(f.complete()).resolves.toEqual({ created: true });
  });

  it('reports a database failure honestly without passing on its details', async () => {
    const logs = quiet();
    const f = setup();
    f.users.getUserByEmail.mockRejectedValueOnce(new Error(f.email));
    const refused = await f.send().catch((e: Error) => e);
    expect(refused).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((refused as ServiceUnavailableException).getResponse())).not.toContain(f.email);
    expect(f.sendEmail).not.toHaveBeenCalled();

    await f.send();
    f.create.mockRejectedValueOnce(new Error(f.email));
    const failed = await f.complete().catch((e: Error) => e);
    expect(failed).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((failed as ServiceUnavailableException).getResponse())).not.toContain(f.email);
    expect(f.accounts).toHaveLength(0);
    // The code is spent: a new one is needed.
    await expect(f.complete()).rejects.toThrow(BadRequestException);
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);
  });

  it('says so when the code email fails or times out, without retrying or logging', async () => {
    const logs = quiet();
    const f = setup();
    f.sendEmail.mockRejectedValueOnce(new Error(f.email));
    const refused = await f.send().catch((e: Error) => e);
    expect(refused).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((refused as ServiceUnavailableException).getResponse())).not.toContain(f.email);
    expect(f.sendEmail).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    f.sendEmail.mockImplementationOnce(() => new Promise(() => {}));
    const late = f.send().catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(10_100);
    expect(await late).toBeInstanceOf(ServiceUnavailableException);
    vi.useRealTimers();
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);

    // Mail is back: asking again sends a code that works.
    await expect(f.send()).resolves.toEqual({ sent: true });
    await expect(f.complete()).resolves.toEqual({ created: true });
  });

  it('leaves upstream registration closed while trials are on', async () => {
    quiet();
    const f = setup();
    await expect(f.auth.canRegister('LOCAL')).resolves.toBe(false);
    await expect(f.signup()).rejects.toThrow('Registration is disabled');
    expect(f.create).not.toHaveBeenCalled();
  });
});

describe("upstream's password reset and activation resend while trials are on", () => {
  it("applies only to upstream's two routes, found by Nest's own metadata", async () => {
    // Upstream's names: a rename upstream fails here rather than going unlimited.
    expect(Reflect.getMetadata(PATH_METADATA, AuthController)).toBe('/auth');
    expect(Reflect.getMetadata(PATH_METADATA, AuthController.prototype.forgot)).toBe('/forgot');
    expect(Reflect.getMetadata(PATH_METADATA, AuthController.prototype.resendActivation)).toBe('/resend-activation');
    for (const handler of [AuthController.prototype.forgot, AuthController.prototype.resendActivation]) {
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    }
    const f = setup();
    const handle = vi.fn(() => of('upstream'));
    type ContextArgs = ConstructorParameters<typeof ExecutionContextHost>;
    const run = async (controller: ContextArgs[1], handler: ContextArgs[2], type = 'http') => {
      const context = new ExecutionContextHost(
        [req({ email: f.email, other: 'x' }, { headers: {} })], controller, handler
      );
      context.setType(type);
      return lastValueFrom(await f.interceptor.intercept(context, { handle }));
    };
    // Other routes, with an address in the body and from anywhere: untouched.
    for (const [controller, handler] of [
      [AuthController, AuthController.prototype.login], [AuthController, AuthController.prototype.forgotReturn],
      [AuthController, AuthController.prototype.activate], [TrialSignupController, TrialSignupController.prototype.request],
    ] as const) await expect(run(controller, handler)).resolves.toBe('upstream');
    await expect(run(AuthController, AuthController.prototype.forgot, 'rpc')).resolves.toBe('upstream');
    expect(handle).toHaveBeenCalledTimes(5);
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('answers the same for every account and emails only an inactive one', async () => {
    quiet();
    const unknown = setup();
    await expect(unknown.resend()).resolves.toEqual({ success: true });
    expect(unknown.sendEmail).not.toHaveBeenCalled();

    const active = setup();
    active.seed();
    await expect(active.resend()).resolves.toEqual({ success: true });
    expect(active.sendEmail).not.toHaveBeenCalled();

    const inactive = setup();
    inactive.seed({ activated: false });
    await expect(inactive.resend()).resolves.toEqual({ success: true });
    expect(inactive.sendEmail).toHaveBeenCalledTimes(1);
    expect(inactive.sendEmail.mock.calls[0][1]).toBe('Activate your account');
    expect(evals(TRIAL_ATTEMPT)).toHaveLength(3);
  });

  it("answers the same for every account, and the reset link stays upstream's", async () => {
    const logs = quiet();
    const unknown = setup();
    await expect(unknown.forgot()).resolves.toEqual({ forgot: true });
    expect(unknown.sendEmail).not.toHaveBeenCalled();
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);

    const google = setup();
    google.seed({ providerName: 'GOOGLE' });
    await expect(google.forgot()).resolves.toEqual({ forgot: true });
    expect(google.sendEmail).not.toHaveBeenCalled();

    // A trial owner, an invited owner or anyone else with a local account,
    // activated or not: upstream's own reset email and 20-minute link.
    for (const activated of [true, false]) {
      const owner = setup();
      owner.seed({ activated });
      vi.mocked(AuthChecker.signJWT).mockReturnValueOnce('reset-token');
      await expect(owner.forgot(owner.email.toUpperCase())).resolves.toEqual({ forgot: true });
      expect(AuthChecker.signJWT).toHaveBeenCalledWith(
        { id: 'existing', type: 'forgot', expires: expect.any(String) }, { expiresIn: '20m' }
      );
      expect(owner.sendEmail).toHaveBeenCalledTimes(1);
      const [to, subject, html] = owner.sendEmail.mock.calls[0] as unknown as string[];
      expect(to === owner.email).toBe(true);
      expect(subject).toBe('Reset your password');
      expect(html).toContain(`${origin}/auth/forgot/reset-token`);
    }

    // A failed email or lookup looks the same too.
    const failing = setup();
    failing.seed();
    failing.sendEmail.mockRejectedValue(new Error('provider down'));
    await expect(failing.forgot()).resolves.toEqual({ forgot: true });
    expect(failing.sendEmail).toHaveBeenCalledTimes(3);
    failing.users.getUserByEmail.mockRejectedValueOnce(new Error('database down'));
    await expect(failing.forgot()).resolves.toEqual({ forgot: true });
  });

  it('gives verification codes, resets and resends counters of their own', async () => {
    quiet();
    vi.stubEnv('OURS_TRIAL_EMAIL_LIMIT', '2');
    const f = setup();
    await f.send({}, {}, '198.51.100.1');
    await expect(f.complete()).resolves.toEqual({ created: true });
    // The new, activated owner: two resets for the address, from any
    // network, whatever the letter case.
    await expect(f.forgot(f.email, '198.51.100.2')).resolves.toEqual({ forgot: true });
    await expect(f.forgot(f.email.toUpperCase(), '198.51.100.3')).resolves.toEqual({ forgot: true });
    await expect(f.forgot(f.email, '198.51.100.4')).rejects.toThrow(ThrottlerException);
    expect(f.sendEmail.mock.calls.filter(call => call[1] === 'Reset your password')).toHaveLength(2);
    // The resend has its own two, and the codes their one left.
    await expect(f.resend(f.email, '198.51.100.5')).resolves.toEqual({ success: true });
    await expect(f.resend(f.email, '198.51.100.6')).resolves.toEqual({ success: true });
    await expect(f.resend(f.email, '198.51.100.7')).rejects.toThrow(ThrottlerException);
    await expect(f.send({}, {}, '198.51.100.8')).resolves.toEqual({ sent: true });
    await expect(f.send({}, {}, '198.51.100.9')).rejects.toThrow(ThrottlerException);

    vi.stubEnv('OURS_TRIAL_SOURCE_LIMIT', '1');
    const g = setup();
    await g.send({ email: address() });
    await expect(g.send({ email: address() })).rejects.toThrow(ThrottlerException);
    await expect(g.forgot(address())).resolves.toEqual({ forgot: true });
    await expect(g.forgot(address())).rejects.toThrow(ThrottlerException);
    await expect(g.resend(address())).resolves.toEqual({ success: true });
    await expect(g.resend(address())).rejects.toThrow(ThrottlerException);

    counters.clear();
    vi.stubEnv('OURS_TRIAL_SOURCE_LIMIT', '');
    vi.stubEnv('OURS_TRIAL_HOURLY_LIMIT', '1');
    const h = setup();
    await h.send({ email: address() }, {}, '198.51.100.20');
    await expect(h.send({ email: address() }, {}, '198.51.100.21')).rejects.toThrow(ThrottlerException);
    await expect(h.forgot(address(), '198.51.100.22')).resolves.toEqual({ forgot: true });
    await expect(h.forgot(address(), '198.51.100.23')).rejects.toThrow(ThrottlerException);
    await expect(h.resend(address(), '198.51.100.24')).resolves.toEqual({ success: true });
    await expect(h.resend(address(), '198.51.100.25')).rejects.toThrow(ThrottlerException);
  });

  it("takes our app's own requests only, and counts nothing upstream would refuse", async () => {
    quiet();
    const f = setup();
    f.seed({ activated: false });
    for (const call of [f.forgot, f.resend]) {
      for (const extra of [
        { headers: { origin: 'https://other.example.invalid' } }, { headers: {} }, { is: () => false },
        { query: { email: f.email } },
      ]) await expect(call(f.email, ip, extra)).rejects.toThrow(BadRequestException);
      // Upstream's validation refuses these, before sending anything.
      for (const value of ['bad', ' ' + f.email, f.email + ' ', 123, null, [f.email]]) {
        await expect(call(value)).rejects.toThrow(BadRequestException);
      }
    }
    // The form helpers default undefined to the address of the owner.
    // Send each missing field directly through the interceptor and pipe.
    for (const route of ['forgot', 'resendActivation'] as const) {
      await expect(f.recover(route, {})).rejects.toThrow(BadRequestException);
      await expect(f.recover(route, { email: undefined })).rejects.toThrow(BadRequestException);
    }
    await expect(f.recover('forgot', { email: f.email, password: 'x' })).rejects.toThrow(BadRequestException);
    await expect(f.recover('resendActivation', { email: f.email, provider: 'LOCAL' })).rejects.toThrow(BadRequestException);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
    // The app's own reset form also sends the provider; other clients may not.
    await expect(f.forgot()).resolves.toEqual({ forgot: true });
    await expect(f.recover('forgot', { email: f.email })).resolves.toEqual({ forgot: true });
    await expect(f.resend()).resolves.toEqual({ success: true });
    expect(evals(TRIAL_ATTEMPT)).toHaveLength(3);
  });

  it('fails closed without Redis or a ready email setup, before reading any account', async () => {
    quiet();
    const g = setup();
    g.seed({ activated: false });
    redis.status = 'reconnecting';
    for (const call of [g.forgot, g.resend]) await expect(call()).rejects.toThrow(ServiceUnavailableException);
    redis.status = 'ready';
    redis.eval.mockRejectedValueOnce(new Error(g.email));
    await expect(g.forgot()).rejects.toThrow(ServiceUnavailableException);
    vi.stubEnv('EMAIL_HOST', '');
    for (const call of [g.forgot, g.resend]) await expect(call()).rejects.toThrow(ServiceUnavailableException);
    expect(g.users.getUserByEmail).not.toHaveBeenCalled();
    expect(g.sendEmail).not.toHaveBeenCalled();
  });

  it('is unchanged when trials are off', async () => {
    quiet();
    vi.stubEnv('OURS_PUBLIC_TRIALS', undefined);
    const f = setup();
    await expect(f.resend()).resolves.toEqual({ success: false, message: 'User not found' });
    // From anywhere and with any fields, as upstream takes them.
    f.seed();
    await expect(f.recover('forgot', { email: f.email, other: 'x' }, { headers: {}, query: { x: '1' } }))
      .resolves.toEqual({ forgot: true });
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    expect(redis.eval).not.toHaveBeenCalled();
  });
});

describe('optional durable workspace cap (OURS_PUBLIC_TRIAL_CAP)', () => {
  it('stays off with no cap reads or writes when absent, and touches nothing in the constructor', async () => {
    quiet();
    expect(trialWorkspaceCap()).toBeNull();
    for (const [trials, cap] of [
      [undefined, undefined], [undefined, 'bad'], ['true', undefined], ['true', '0'], ['true', '5'], ['true', ''],
    ] as const) {
      vi.stubEnv('OURS_PUBLIC_TRIALS', trials);
      vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', cap);
      const booted = setup();
      expect(redis.eval).not.toHaveBeenCalled();
      expect(booted.usageModel.findMany).not.toHaveBeenCalled();
      expect(booted.usageModel.upsert).not.toHaveBeenCalled();
      expect(booted.usageModel.updateMany).not.toHaveBeenCalled();
      expect(booted.count).not.toHaveBeenCalled();
      expect(booted.create).not.toHaveBeenCalled();
      expect(booted.sendEmail).not.toHaveBeenCalled();
    }

    // With sign-up off, 404 wins even if the cap is paused or invalid.
    vi.stubEnv('OURS_PUBLIC_TRIALS', undefined);
    for (const cap of ['0', 'bad']) {
      vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', cap);
      const off = setup();
      await expect(off.direct.send()).rejects.toThrow(NotFoundException);
      await expect(off.direct.complete()).rejects.toThrow(NotFoundException);
      expect(off.usageModel.findMany).not.toHaveBeenCalled();
      expect(off.usageModel.upsert).not.toHaveBeenCalled();
    }

    // Without a cap there is no service-wide reservation. Each workspace still records its own signup.
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', undefined);
    const f = setup();
    for (const email of [address(), address()]) {
      await expect(f.send({ email })).resolves.toEqual({ sent: true });
      await expect(f.complete({ email })).resolves.toEqual({ created: true });
    }
    expect(f.create).toHaveBeenCalledTimes(2);
    expect(f.usageModel.findMany).not.toHaveBeenCalled();
    expect(f.usageModel.upsert).not.toHaveBeenCalled();
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(f.usageRows.size).toBe(0);
  });

  it('accepts only canonical non-negative integers in Prisma Int range and fails closed 503 on invalid values', async () => {
    quiet();
    expect(trialWorkspaceCap({})).toBeNull();
    expect(trialWorkspaceCap({ OURS_PUBLIC_TRIAL_CAP: undefined })).toBeNull();
    for (const [raw, expected] of [
      ['0', 0], ['1', 1], ['25', 25], [String(TRIAL_CAP_MAX), TRIAL_CAP_MAX],
    ] as const) {
      expect(trialWorkspaceCap({ OURS_PUBLIC_TRIAL_CAP: raw })).toBe(expected);
    }
    const invalid = [
      '', ' ', '\t', '-0', '-1', '+0', '+1', '00', '01', ' 5', '5 ', '5\n',
      '1.0', '1.5', '1e3', '0x10', '1_000', '1,000', '１０', 'abc', 'NaN', 'Infinity',
      'true', 'null', String(TRIAL_CAP_MAX + 1), '9007199254740991', '999999999999999999999999',
    ];
    for (const raw of invalid) {
      expect(() => trialWorkspaceCap({ OURS_PUBLIC_TRIAL_CAP: raw })).toThrow(ServiceUnavailableException);
    }

    // End-to-end: fails closed 503 before Redis, DB or email, without spending a live code.
    const f = setup();
    await f.send();
    const code = f.codeFor();
    expect(code).toMatch(/^\d{8}$/);
    redis.eval.mockClear();
    f.sendEmail.mockClear();
    for (const raw of ['', ' ', '-1', '01', '1.5', 'abc', String(TRIAL_CAP_MAX + 1)]) {
      vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', raw);
      await expect(f.send({ email: address() })).rejects.toThrow(ServiceUnavailableException);
      await expect(f.complete({ code })).rejects.toThrow(ServiceUnavailableException);
    }
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.usageModel.findMany).not.toHaveBeenCalled();
    expect(f.usageModel.upsert).not.toHaveBeenCalled();
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();

    // Once fixed to a valid cap, the unspent code still completes cleanly.
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '5');
    await expect(f.complete({ code })).resolves.toEqual({ created: true });
    expect(f.capUsed()).toBe(1);
  });

  it('pauses at zero with the same 403 and no PII for every address, without mailing or writing a row', async () => {
    quiet();
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '0');
    const f = setup();
    const freshEmail = address();
    const activeEmail = address();
    const inactiveEmail = address();
    f.seed({ id: 'active', email: activeEmail, activated: true });
    f.seed({ id: 'inactive', email: inactiveEmail, activated: false });

    const freshErr = await f.send({ email: freshEmail }, {}, '198.51.100.1').catch((e: Error) => e);
    expect(freshErr).toBeInstanceOf(ForbiddenException);
    const expectedBody = (freshErr as ForbiddenException).getResponse();
    expect(JSON.stringify(expectedBody)).not.toContain(freshEmail);

    for (const [i, existing] of [activeEmail, inactiveEmail].entries()) {
      const err = await f.send({ email: existing }, {}, `198.51.100.${i + 2}`).catch((e: Error) => e);
      expect(err).toBeInstanceOf(ForbiddenException);
      expect((err as ForbiddenException).getResponse()).toEqual(expectedBody);
      expect(JSON.stringify((err as ForbiddenException).getResponse())).not.toContain(existing);
    }
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(evals(TRIAL_ISSUE)).toHaveLength(0);
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();
    expect(f.usageModel.upsert).not.toHaveBeenCalled();
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(f.usageRows.size).toBe(0);

    // A code issued before pausing to 0: wrong code is still 400, valid code is 403 and spent.
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '5');
    const preIssued = address();
    await expect(f.send({ email: preIssued }, {}, '198.51.100.4')).resolves.toEqual({ sent: true });
    const code = f.codeFor(preIssued);
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '0');
    await expect(f.complete({ email: preIssued, code: other(code) })).rejects.toThrow(BadRequestException);
    const paused = await f.complete({ email: preIssued, code }).catch((e: Error) => e);
    expect(paused).toBeInstanceOf(ForbiddenException);
    expect((paused as ForbiddenException).getResponse()).toEqual(expectedBody);
    expect(JSON.stringify((paused as ForbiddenException).getResponse())).not.toContain(preIssued);
    expect(f.create).not.toHaveBeenCalled();
    expect(f.usageModel.upsert).not.toHaveBeenCalled();
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(f.usageRows.size).toBe(0);
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '5');
    await expect(f.complete({ email: preIssued, code })).rejects.toThrow(BadRequestException);
  });

  it('enforces a durable service-level cap isolated from real orgs across restarts, deletions and raises', async () => {
    quiet();
    expect(TRIAL_CAP_COUNTER).toEqual({
      organizationId: 'ours:service:trial-signup',
      period: 'lifetime',
      metric: 'trialWorkspaces',
    });
    expect(TRIAL_CAP_COUNTER.organizationId).not.toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );

    const realOrgId = randomUUID();
    const sharedUsage = new Map<string, UsageRow>([
      [usageKey(realOrgId, 'trial', 'captionWeeks'), { organizationId: realOrgId, period: 'trial', metric: 'captionWeeks', used: 99 }],
      [usageKey(realOrgId, TRIAL_CAP_COUNTER.period, TRIAL_CAP_COUNTER.metric), {
        organizationId: realOrgId, period: TRIAL_CAP_COUNTER.period, metric: TRIAL_CAP_COUNTER.metric, used: 99,
      }],
    ]);

    // Cap 2 is reserved for the private scheduler pilot.
    sharedUsage.set(usageKey(TRIAL_CAP_COUNTER.organizationId, 'lifetime', 'trialWorkspaces'),
      { ...TRIAL_CAP_COUNTER, used: 1 });
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '3');
    const f = setup(sharedUsage);
    const [e1, e2, e3, e4] = [address(), address(), address(), address()];
    for (const [i, email] of [e1, e2].entries()) {
      await expect(f.send({ email }, {}, `198.51.100.${i + 1}`)).resolves.toEqual({ sent: true });
      await expect(f.complete({ email })).resolves.toEqual({ created: true });
    }
    expect(f.capUsed()).toBe(3);
    expect(sharedUsage.get(usageKey(realOrgId, 'trial', 'captionWeeks'))?.used).toBe(99);
    expect(sharedUsage.get(usageKey(realOrgId, TRIAL_CAP_COUNTER.period, TRIAL_CAP_COUNTER.metric))?.used).toBe(99);

    // At capacity: same 403 with no PII for new and existing addresses alike, and no extra mail.
    f.sendEmail.mockClear();
    f.users.getUserByEmail.mockClear();
    const newAtCap = await f.send({ email: e3 }, {}, '198.51.100.3').catch((e: Error) => e);
    const existingAtCap = await f.send({ email: e1 }, {}, '198.51.100.4').catch((e: Error) => e);
    expect(newAtCap).toBeInstanceOf(ForbiddenException);
    expect(existingAtCap).toBeInstanceOf(ForbiddenException);
    expect((existingAtCap as ForbiddenException).getResponse()).toEqual((newAtCap as ForbiddenException).getResponse());
    expect(JSON.stringify((newAtCap as ForbiddenException).getResponse())).not.toContain(e3);
    expect(JSON.stringify((existingAtCap as ForbiddenException).getResponse())).not.toContain(e1);
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();

    // Survives Redis wipe, app restart and workspace deletion; lowering cap keeps blocking.
    counters.clear();
    hashes.clear();
    f.accounts.length = 0;
    const restarted = setup(sharedUsage);
    await expect(restarted.send({ email: e3 }, {}, '198.51.100.5')).rejects.toThrow(ForbiddenException);
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '1');
    await expect(restarted.send({ email: e4 }, {}, '198.51.100.6')).rejects.toThrow(ForbiddenException);
    expect(restarted.capUsed()).toBe(3);
    expect(restarted.sendEmail).not.toHaveBeenCalled();

    // Raising the cap permits additional admissions up to the new total.
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '4');
    await expect(restarted.send({ email: e3 }, {}, '198.51.100.7')).resolves.toEqual({ sent: true });
    await expect(restarted.complete({ email: e3 })).resolves.toEqual({ created: true });
    expect(restarted.capUsed()).toBe(4);
    await expect(restarted.send({ email: e4 }, {}, '198.51.100.8')).rejects.toThrow(ForbiddenException);
  });

  it('never reserves a slot on non-creation paths, bad or expired codes, duplicates, invitations, or recovery', async () => {
    quiet();
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '1');
    const f = setup();
    const existing = address();
    const inactive = address();
    f.seed({ id: 'existing-owner', email: existing, activated: true });
    f.seed({ id: 'inactive-owner', email: inactive, activated: false });

    // Step one sends/resends for new or existing addresses never reserve.
    const e1 = address();
    await expect(f.send({ email: e1 }, {}, '198.51.100.1')).resolves.toEqual({ sent: true });
    const firstCode = f.codeFor(e1);
    await expect(f.send({ email: e1 }, {}, '198.51.100.2')).resolves.toEqual({ sent: true });
    const secondCode = f.codeFor(e1);
    await expect(f.send({ email: existing }, {}, '198.51.100.3')).resolves.toEqual({ sent: true });

    // Wrong requests, sessions and live team invitations never reserve.
    for (const extra of [
      { cookies: { auth: 'session' } }, { cookies: { org: 'live-invite' } },
      { headers: { origin: 'https://other.example.invalid' } }, { query: { a: '1' } },
    ]) {
      await expect(f.send({ email: address() }, extra)).rejects.toThrow(BadRequestException);
      await expect(f.complete({ email: e1, code: '12345678' }, extra)).rejects.toThrow(BadRequestException);
    }
    await expect(f.complete({ email: e1, code: '12345678', password: 'short' })).rejects.toThrow(BadRequestException);
    vi.stubEnv('DISALLOW_PLUS', 'true');
    await expect(f.complete({ email: 'owner+ads@example.invalid', code: '12345678' })).rejects.toThrow(BadRequestException);
    vi.stubEnv('DISALLOW_PLUS', '');

    // Wrong and voided codes (and existing owners without a code) never reserve.
    const badCode = other(secondCode) === firstCode ? other(firstCode) : other(secondCode);
    for (let i = 0; i < 5; i++) {
      await expect(f.complete({ email: e1, code: badCode })).rejects.toThrow(BadRequestException);
    }
    await expect(f.complete({ email: e1, code: secondCode })).rejects.toThrow(BadRequestException);
    await expect(f.complete({ email: existing, code: '12345678' })).rejects.toThrow(BadRequestException);

    // Expired codes never reserve.
    const now = vi.spyOn(Date, 'now');
    const start = Date.now();
    now.mockReturnValue(start);
    const e2 = address();
    await expect(f.send({ email: e2 }, {}, '198.51.100.4')).resolves.toEqual({ sent: true });
    now.mockReturnValue(start + MINUTES_10);
    await expect(f.complete({ email: e2 })).rejects.toThrow(BadRequestException);
    now.mockRestore();

    // Duplicate address created after code was issued: 409 before reservation.
    const e3 = address();
    await expect(f.send({ email: e3 }, {}, '198.51.100.5')).resolves.toEqual({ sent: true });
    f.seed({ id: 'dup', email: e3, activated: true });
    await expect(f.complete({ email: e3 })).rejects.toThrow(ConflictException);

    // Unbootstrapped installation (no first workspace): 503 before reservation.
    const e4 = address();
    await expect(f.send({ email: e4 }, {}, '198.51.100.6')).resolves.toEqual({ sent: true });
    f.count.mockResolvedValueOnce(0);
    await expect(f.complete({ email: e4 })).rejects.toThrow(ServiceUnavailableException);

    // Password reset and activation resend never reserve.
    await expect(f.forgot(existing, '198.51.100.7')).resolves.toEqual({ forgot: true });
    await expect(f.resend(inactive, '198.51.100.8')).resolves.toEqual({ success: true });

    expect(f.usageModel.upsert).not.toHaveBeenCalled();
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(f.capUsed()).toBe(0);
    expect(f.create).not.toHaveBeenCalled();

    // The single genuine new workspace still claims slot 1 of 1.
    const winner = address();
    await expect(f.send({ email: winner }, {}, '198.51.100.9')).resolves.toEqual({ sent: true });
    await expect(f.complete({ email: winner })).resolves.toEqual({ created: true });
    expect(f.capUsed()).toBe(1);
    expect(f.create).toHaveBeenCalledTimes(1);
  });

  // OURS (2026-12-14): the private reservation counts towards the public limit.
  it('admits at most five more verified applicants with one lifetime place used', async () => {
    quiet();
    const f = setup();
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', 'true');
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '1');
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', new Date(Date.now() + 50 * 60_000).toISOString());
    vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', createHash('sha256').update(f.email).digest('hex'));
    await f.send();
    await f.complete();
    expect(f.capUsed()).toBe(1);

    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', undefined);
    vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', undefined);
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '6');
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '12');
    const applicants = Array.from({ length: 12 }, address);
    for (const [i, email] of applicants.entries()) {
      await f.send({ email }, {}, `198.51.100.${i + 1}`);
    }
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(f.sendEmail).toHaveBeenCalledTimes(13); // private rehearsal plus twelve public requests
    const results = await Promise.allSettled(applicants.map(email => f.complete({ email })));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(5);
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toBeInstanceOf(ForbiddenException);
    }
    expect(f.capUsed()).toBe(6);
    expect(f.create).toHaveBeenCalledTimes(6);
    f.sendEmail.mockClear();
    f.users.getUserByEmail.mockClear();
    await expect(f.send()).rejects.toThrow(ForbiddenException);
    await expect(f.send({ email: address() })).rejects.toThrow(ForbiddenException);
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
    await expect(f.login()).resolves.toMatchObject({ addedOrg: false });
  });

  it('admits only one workspace when simultaneous valid verifications race for the last slot', async () => {
    quiet();
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '1');
    const f = setup();
    const [e1, e2] = [address(), address()];
    await expect(f.send({ email: e1 }, {}, '198.51.100.1')).resolves.toEqual({ sent: true });
    await expect(f.send({ email: e2 }, {}, '198.51.100.2')).resolves.toEqual({ sent: true });

    // Exercise PlanRepository.claim's P2002 handling when two parallel requests
    // race to create the service counter row for the very first time.
    const defaultUpsert = f.usageModel.upsert.getMockImplementation()!;
    f.usageModel.upsert
      .mockImplementationOnce(defaultUpsert)
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.5.0' })
      );

    const results = await Promise.allSettled([f.complete({ email: e1 }), f.complete({ email: e2 })]);
    expect(results.filter(r => r.status === 'fulfilled')).toEqual([{ status: 'fulfilled', value: { created: true } }]);
    const [rejected] = results.filter(r => r.status === 'rejected') as PromiseRejectedResult[];
    expect(rejected.reason).toBeInstanceOf(ForbiddenException);
    const body = JSON.stringify((rejected.reason as ForbiddenException).getResponse());
    expect(body).not.toContain(e1);
    expect(body).not.toContain(e2);
    expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.accounts).toHaveLength(1);
    expect(f.capUsed()).toBe(1);

    // Same address submitted twice concurrently spends the code once and claims one slot only.
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '3');
    const g = setup();
    await g.send({}, {}, '198.51.100.3');
    const dup = await Promise.allSettled([g.complete(), g.complete({}, {}, '198.51.100.4')]);
    expect(dup.filter(r => r.status === 'fulfilled')).toEqual([{ status: 'fulfilled', value: { created: true } }]);
    const [dupRejected] = dup.filter(r => r.status === 'rejected') as PromiseRejectedResult[];
    expect(dupRejected.reason).toBeInstanceOf(BadRequestException);
    expect(g.create).toHaveBeenCalledTimes(1);
    expect(g.capUsed()).toBe(1);
  });

  it('fails closed 503 on database errors reading or reserving the cap without leaking details', async () => {
    const logs = quiet();
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '5');
    const f = setup();

    f.usageModel.findMany.mockRejectedValueOnce(new Error('pg down: ' + f.email));
    const stepOneErr = await f.send({}, {}, '198.51.100.1').catch((e: Error) => e);
    expect(stepOneErr).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((stepOneErr as ServiceUnavailableException).getResponse())).not.toContain(f.email);
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(evals(TRIAL_ISSUE)).toHaveLength(0);

    // DB error during paused (cap = 0) step-two check fails closed 503.
    const e1 = address();
    await expect(f.send({ email: e1 }, {}, '198.51.100.2')).resolves.toEqual({ sent: true });
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '0');
    f.usageModel.findMany.mockRejectedValueOnce(new Error('pg down: ' + e1));
    const pausedErr = await f.complete({ email: e1 }).catch((e: Error) => e);
    expect(pausedErr).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((pausedErr as ServiceUnavailableException).getResponse())).not.toContain(e1);

    // Non-P2002 upsert error and updateMany error during claim fail closed 503 before create.
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '5');
    const [e2, e3] = [address(), address()];
    await expect(f.send({ email: e2 }, {}, '198.51.100.3')).resolves.toEqual({ sent: true });
    f.usageModel.upsert.mockRejectedValueOnce(new Error('connection reset: ' + e2));
    const upsertErr = await f.complete({ email: e2 }).catch((e: Error) => e);
    expect(upsertErr).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((upsertErr as ServiceUnavailableException).getResponse())).not.toContain(e2);

    await expect(f.send({ email: e3 }, {}, '198.51.100.4')).resolves.toEqual({ sent: true });
    f.usageModel.updateMany.mockRejectedValueOnce(new Error('lock timeout: ' + e3));
    const updateErr = await f.complete({ email: e3 }).catch((e: Error) => e);
    expect(updateErr).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((updateErr as ServiceUnavailableException).getResponse())).not.toContain(e3);

    expect(f.create).not.toHaveBeenCalled();
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);
  });

  it('retains reserved slots on failed or uncertain creation with no automatic refunds, and counts only cap-era reservations', async () => {
    quiet();
    const f = setup();

    // Workspaces created while the cap was absent are not added to the counter.
    const preCap = address();
    await expect(f.send({ email: preCap }, {}, '198.51.100.1')).resolves.toEqual({ sent: true });
    await expect(f.complete({ email: preCap })).resolves.toEqual({ created: true });
    expect(f.capUsed()).toBe(0);

    // Uncertain DB failure after reservation: 503, no automatic refund, slot retained.
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '1');
    const e1 = address();
    await expect(f.send({ email: e1 }, {}, '198.51.100.2')).resolves.toEqual({ sent: true });
    f.create.mockRejectedValueOnce(new Error('timeout after commit: ' + e1));
    const uncertain = await f.complete({ email: e1 }).catch((e: Error) => e);
    expect(uncertain).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((uncertain as ServiceUnavailableException).getResponse())).not.toContain(e1);
    expect(f.giveBack).not.toHaveBeenCalled();
    expect(f.capUsed()).toBe(1);
    // Cap is now full because the uncertain slot was retained.
    const e2 = address();
    await expect(f.send({ email: e2 }, {}, '198.51.100.3')).rejects.toThrow(ForbiddenException);

    // Post-reservation unique clash: 409, no automatic refund, slot retained.
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '3');
    await expect(f.send({ email: e2 }, {}, '198.51.100.4')).resolves.toEqual({ sent: true });
    f.create.mockImplementationOnce(async ({ data }) => {
      f.seed({ id: 'raced', email: e2 });
      throw new Error(`Unique constraint failed: ${data.users.create.user.create.email}`);
    });
    await expect(f.complete({ email: e2 })).rejects.toThrow(ConflictException);
    expect(f.giveBack).not.toHaveBeenCalled();
    expect(f.capUsed()).toBe(2);

    // Unexpected unactivated return: 503, no automatic refund, slot retained.
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '3');
    const e3 = address();
    await expect(f.send({ email: e3 }, {}, '198.51.100.5')).resolves.toEqual({ sent: true });
    f.create.mockResolvedValueOnce({ id: 'org-bad', users: [{ user: { id: 'u-bad', email: e3, activated: false } as User }] });
    await expect(f.complete({ email: e3 })).rejects.toThrow(ServiceUnavailableException);
    expect(f.giveBack).not.toHaveBeenCalled();
    expect(f.capUsed()).toBe(3);

    // Raising the cap admits another workspace cleanly.
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '4');
    const e4 = address();
    await expect(f.send({ email: e4 }, {}, '198.51.100.6')).resolves.toEqual({ sent: true });
    await expect(f.complete({ email: e4 })).resolves.toEqual({ created: true });
    expect(f.giveBack).not.toHaveBeenCalled();
    expect(f.capUsed()).toBe(4);
  });

  it('never blocks existing sign-in, password reset or activation resend when the cap is full, zero or invalid', async () => {
    quiet();
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '1');
    const f = setup();
    const owner = address();
    const inactive = address();
    await expect(f.send({ email: owner }, {}, '198.51.100.1')).resolves.toEqual({ sent: true });
    await expect(f.complete({ email: owner })).resolves.toEqual({ created: true });
    expect(f.capUsed()).toBe(1);
    f.seed({ id: 'inactive-owner', email: inactive, activated: false });

    f.usageModel.findMany.mockClear();
    f.usageModel.upsert.mockClear();
    f.usageModel.updateMany.mockClear();

    for (const [i, cap] of ['1', '0', 'invalid'].entries()) {
      vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', cap);
      await expect(f.login(owner)).resolves.toMatchObject({ addedOrg: false });
      await expect(f.forgot(owner, `198.51.100.${i + 10}`)).resolves.toEqual({ forgot: true });
      await expect(f.resend(inactive, `198.51.100.${i + 20}`)).resolves.toEqual({ success: true });
    }
    expect(f.sendEmail.mock.calls.filter(call => call[1] === 'Reset your password')).toHaveLength(3);
    expect(f.sendEmail.mock.calls.filter(call => call[1] === 'Activate your account')).toHaveLength(3);
    expect(f.usageModel.findMany).not.toHaveBeenCalled();
    expect(f.usageModel.upsert).not.toHaveBeenCalled();
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(f.capUsed()).toBe(1);
  });
});

// OURS (2026-12-17): one approved send and one new scheduler workspace.
describe('private second lifetime place', () => {
  const key = usageKey(TRIAL_CODE_COUNTER.organizationId, 'lifetime', 'trialCodeAttempts');
  const workspaceKey = usageKey(TRIAL_CAP_COUNTER.organizationId, 'lifetime', 'trialWorkspaces');
  const pilot = (f = setup()) => {
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', 'true');
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '2');
    vi.stubEnv('OURS_TRIAL_PILOT_APPROVED', 'true');
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', new Date(Date.now() + 50 * 60_000).toISOString());
    vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', createHash('sha256').update(f.email).digest('hex'));
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '8');
    f.usageRows.set(workspaceKey, { ...TRIAL_CAP_COUNTER, used: 1 });
    f.usageRows.set(key, { ...TRIAL_CODE_COUNTER, used: 7 });
    return f;
  };

  it('refuses both steps without the local profile before using Redis or mail', async () => {
    const f = pilot();
    vi.stubEnv('OURS_ADMISSION_FIXTURE', undefined);
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    await expect(f.complete({ code: '00000000' })).rejects.toThrow(ServiceUnavailableException);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it.each([
    ['OURS_TRIAL_CODE_CAP', undefined], ['OURS_TRIAL_CODE_CAP', '08'],
    ['OURS_TRIAL_PILOT_APPROVED', undefined], ['OURS_HOSTED_TRIAL_GUARD', undefined],
    ['OURS_TRIAL_TEST_UNTIL', undefined], ['OURS_TRIAL_TEST_EMAIL_SHA256', undefined],
    ['OURS_OWNER_INVITE', 'true'], ['OURS_STRIPE_ALLOW_LIVE', 'true'], ['OURS_SCHEDULER_TEST_ONLY', 'true'],
  ])('fails closed on both steps with %s set to %s', async (name, value) => {
    const f = pilot();
    vi.stubEnv('OURS_ADMISSION_FIXTURE', 'private');
    vi.stubEnv(name, value);
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    await expect(f.complete({ code: '00000000' })).rejects.toThrow(ServiceUnavailableException);
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', undefined);
    vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', undefined);
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    await expect(f.complete({ code: '00000000' })).rejects.toThrow(ServiceUnavailableException);
    expect(evals(TRIAL_CONSUME)).toHaveLength(0);
    expect(f.capUsed()).toBe(1);
  });

});

// OURS (2026-12-15): no production allowance is implied by these fixtures.
describe('hosted first-five code attempts', () => {
  const key = usageKey(TRIAL_CODE_COUNTER.organizationId, TRIAL_CODE_COUNTER.period, TRIAL_CODE_COUNTER.metric);
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));
  beforeEach(() => {
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', 'true');
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '6');
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '1');
  });

  it.each([undefined, '', '0', '-1', '01', '+1', '1 ', '1\n', '١', '1.0', '1e2', 'Infinity',
    '2147483648', '9'.repeat(400)])('refuses missing or invalid allowance %s before work', async raw => {
    vi.stubEnv('OURS_TRIAL_CODE_CAP', raw);
    const f = setup();
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.usageModel.findMany).not.toHaveBeenCalled();
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it('keeps the hosted guard separate from ordinary self-hosted workspace limits', async () => {
    const f = setup();
    for (const cap of [undefined, '0', '1', '5', '7']) {
      vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', cap);
      await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
      vi.stubEnv('OURS_TRIAL_CODE_CAP', undefined);
      await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
      vi.stubEnv('OURS_TRIAL_CODE_CAP', '1');
    }
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '6');
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', 'false');
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', undefined);
    vi.stubEnv('OURS_TRIAL_CODE_CAP', undefined);
    await expect(f.send()).resolves.toEqual({ sent: true });
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    expect(f.usageRows.size).toBe(0);
  });

  it('preserves closed and timed private paths and refuses a conflicting allowance', async () => {
    const f = setup();
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
    await expect(f.send()).rejects.toThrow(NotFoundException);
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '1');
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', new Date(Date.now() + 50 * 60_000).toISOString());
    vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', createHash('sha256').update(f.email).digest('hex'));
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    vi.stubEnv('OURS_TRIAL_CODE_CAP', undefined);
    await expect(f.send({ email: address() })).rejects.toThrow(ForbiddenException);
    await expect(f.send()).resolves.toEqual({ sent: true });
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    expect(f.usageRows.size).toBe(0);
  });

  it.each(['existing', 'inactive', 'new'])('spends the last unit identically for %s', async state => {
    const f = setup();
    if (state !== 'new') f.seed({ activated: state === 'existing' });
    await expect(f.send({ email: f.email.toUpperCase() })).resolves.toEqual({ sent: true });
    await settle();
    expect(f.usageRows.get(key)).toEqual({ organizationId: 'ours:service:trial-signup',
      period: 'lifetime', metric: 'trialCodeAttempts', used: 1 });
    expect(f.usageModel.updateMany.mock.invocationCallOrder[0])
      .toBeLessThan(f.users.getUserByEmail.mock.invocationCallOrder[0]);
    expect(f.sendEmail).toHaveBeenCalledTimes(state === 'new' ? 1 : 0);
    expect(evals(TRIAL_ISSUE)).toHaveLength(state === 'new' ? 1 : 0);
    const probe = setup(f.usageRows);
    probe.seed();
    for (const email of [probe.email, address()]) {
      const error = await probe.send({ email }).catch(e => e);
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.getResponse()).toEqual(new ForbiddenException().getResponse());
    }
    expect(probe.users.getUserByEmail).not.toHaveBeenCalled();
    expect(probe.sendEmail).not.toHaveBeenCalled();
    expect(f.capUsed()).toBe(0);
    expect(f.giveBack).not.toHaveBeenCalled();
  });

  it('does not wait for a lookup or expose its failure, even on the final place', async () => {
    const f = setup();
    let fail!: () => void;
    f.users.getUserByEmail.mockImplementationOnce(() => new Promise((_, reject) => {
      fail = () => reject(new Error(f.email));
    }));
    await expect(f.send()).resolves.toEqual({ sent: true });
    await expect(f.send()).rejects.toThrow(ForbiddenException);
    fail();
    await settle();
    expect(f.usageRows.get(key)?.used).toBe(1);
    expect(evals(TRIAL_ISSUE)).toHaveLength(0);
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it('counts every resend and allows an earlier code to complete at exhaustion', async () => {
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '2');
    const f = setup();
    await f.send();
    await settle();
    const code = f.codeFor();
    await f.send();
    await settle();
    await expect(f.send()).rejects.toThrow(ForbiddenException);
    expect(f.sendEmail).toHaveBeenCalledTimes(2);
    expect(f.usageRows.get(key)?.used).toBe(2);
    expect(f.capUsed()).toBe(0);
    await expect(f.complete({ code })).resolves.toEqual({ created: true });
    expect(f.capUsed()).toBe(1);
    expect(f.usageRows.get(key)?.used).toBe(2);
    expect(f.sendEmail).toHaveBeenCalledTimes(2);
  });

  it('rechecks before issue and before dispatch, keeping the interrupted reservation', async () => {
    const f = setup();
    f.users.getUserByEmail.mockImplementationOnce(async () => {
      vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
      return undefined;
    });
    await f.send();
    await settle();
    expect(evals(TRIAL_ISSUE)).toHaveLength(0);
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '2');
    redis.eval.mockImplementationOnce(modelRedis).mockImplementationOnce(async (...args: Parameters<typeof modelRedis>) => {
      const result = await modelRedis(...args);
      vi.stubEnv('OURS_TRIAL_CODE_CAP', undefined);
      return result;
    });
    await f.send();
    await settle();
    expect(evals(TRIAL_ISSUE)).toHaveLength(1);
    expect(f.usageRows.get(key)?.used).toBe(2);
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(f.giveBack).not.toHaveBeenCalled();
  });

  it.each(['lookup', 'issue'])('stops a reserved send when the last place goes during %s', async stage => {
    const f = setup();
    const counter = { ...TRIAL_CAP_COUNTER, used: 5 };
    f.usageRows.set(usageKey(counter.organizationId, counter.period, counter.metric), counter);
    if (stage === 'lookup') {
      f.users.getUserByEmail.mockImplementationOnce(async () => {
        counter.used++;
        return undefined;
      });
    } else {
      redis.eval.mockImplementationOnce(modelRedis).mockImplementationOnce(async (...args: Parameters<typeof modelRedis>) => {
        const result = await modelRedis(...args);
        counter.used++;
        return result;
      });
    }
    await expect(f.send()).resolves.toEqual({ sent: true });
    await settle();
    expect(f.capUsed()).toBe(6);
    expect(f.usageRows.get(key)?.used).toBe(1);
    expect(evals(TRIAL_ISSUE)).toHaveLength(stage === 'lookup' ? 0 : 1);
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(f.giveBack).not.toHaveBeenCalled();
  });

  it('does not spend attempts when rate-limited or out of workspace places', async () => {
    const f = setup();
    redis.eval.mockResolvedValueOnce(0);
    await expect(f.send()).rejects.toThrow(ThrottlerException);
    f.usageModel.findMany.mockResolvedValueOnce([{ metric: TRIAL_CAP_COUNTER.metric, used: 6 }]);
    await expect(f.send()).rejects.toThrow(ForbiddenException);
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it('refuses invalid counter data, failed writes and ambiguous commits without disclosing details', async () => {
    const f = setup();
    for (const used of [-1, NaN, 0.5, null as never]) {
      f.usageModel.findMany.mockResolvedValueOnce([{ metric: TRIAL_CODE_COUNTER.metric, used }]);
      await expect(f.send({ email: address() })).rejects.toThrow(ServiceUnavailableException);
    }
    f.usageModel.upsert.mockRejectedValueOnce(new Error(f.email));
    await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
    const update = f.usageModel.updateMany.getMockImplementation()!;
    f.usageModel.updateMany.mockImplementationOnce(async args => {
      await update(args);
      throw new Error(f.email);
    });
    const error = await f.send().catch(e => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify(error.getResponse())).not.toContain(f.email);
    await expect(f.send()).rejects.toThrow(ForbiddenException);
    expect(f.usageRows.get(key)?.used).toBe(1);
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();
    expect(evals(TRIAL_ISSUE)).toHaveLength(0);
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(f.giveBack).not.toHaveBeenCalled();
  });

  it('keeps the reservation on a failed or ambiguous Redis issue', async () => {
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '2');
    const f = setup();
    redis.eval.mockImplementationOnce(modelRedis).mockResolvedValueOnce(0)
      .mockImplementationOnce(modelRedis).mockRejectedValueOnce(new Error(f.email));
    for (let i = 0; i < 2; i++) {
      await expect(f.send()).resolves.toEqual({ sent: true });
      await settle();
    }
    await expect(f.send()).rejects.toThrow(ForbiddenException);
    expect(f.usageRows.get(key)?.used).toBe(2);
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(f.giveBack).not.toHaveBeenCalled();
  });

  it('never retries or refunds failed or late sends and still accepts a late code', async () => {
    const logs = quiet();
    vi.useFakeTimers();
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '2');
    const f = setup();
    let finish!: () => void;
    f.sendEmail.mockRejectedValueOnce(new Error(f.email)).mockImplementationOnce(() =>
      new Promise(resolve => { finish = () => resolve({ accepted: [f.email] }); })
    );
    await expect(f.send()).resolves.toEqual({ sent: true });
    await expect(f.send()).resolves.toEqual({ sent: true });
    await vi.advanceTimersByTimeAsync(1);
    expect(f.sendEmail).toHaveBeenCalledTimes(2);
    await expect(f.send()).rejects.toThrow(ForbiddenException);
    await vi.advanceTimersByTimeAsync(10_100);
    finish();
    await vi.advanceTimersByTimeAsync(10_100);
    expect(f.usageRows.get(key)?.used).toBe(2);
    expect(f.giveBack).not.toHaveBeenCalled();
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);
    vi.stubEnv('OURS_TRIAL_CODE_CAP', undefined);
    await expect(f.complete()).resolves.toEqual({ created: true });
    expect(f.sendEmail).toHaveBeenCalledTimes(2);
  });

  it('never charges recovery mail to verification attempts', async () => {
    quiet();
    const f = setup();
    f.seed({ activated: false });
    await f.send();
    await settle();
    await expect(f.forgot()).resolves.toEqual({ forgot: true });
    vi.stubEnv('OURS_TRIAL_CODE_CAP', 'invalid');
    await expect(f.resend()).resolves.toEqual({ success: true });
    expect(f.sendEmail).toHaveBeenCalledTimes(2);
    expect(f.usageRows.get(key)?.used).toBe(1);
    expect(f.usageModel.updateMany).toHaveBeenCalledTimes(1);
  });

  // The real service key must only ever be used in an empty disposable test
  // schema. No connection fallback, no cleanup of existing service records.
  const url = process.env.OURS_TRIAL_CODE_TEST_DATABASE_URL;
  it.runIf(!!url)('bounds racing clients, a lost commit reply and fresh clients on PostgreSQL', async () => {
    const dbUrl = new URL(url!);
    expect(dbUrl.protocol).toBe('postgresql:');
    expect(dbUrl.hostname).toBe('localhost');
    expect(dbUrl.searchParams.getAll('schema')).toEqual(['trial_code_qa']);
    expect(dbUrl.searchParams.getAll('host')).toEqual([expect.stringMatching(/^\//)]);
    const clients: PrismaClient[] = [];
    const connect = () => {
      const db = new PrismaClient({ datasources: { db: { url } } });
      clients.push(db);
      return { db, f: setup(new Map(), db) };
    };
    const disconnect = () => Promise.all(clients.splice(0).map(db => db.$disconnect()));
    try {
      const workers = Array.from({ length: 8 }, connect);
      const table = workers[0].db.oursUsageCounter;
      expect(await table.count()).toBe(0);
      vi.stubEnv('OURS_TRIAL_CODE_CAP', '3');
      // Hold all requests after their empty read. Only the conditional write
      // can prevent overshoot, including on simultaneous initial creation.
      let release!: (ready: boolean) => void;
      const ready = new Promise<boolean>(resolve => { release = resolve; });
      let waiting = 0;
      for (const { f } of workers) {
        const claim = f.plans.claim.bind(f.plans);
        vi.spyOn(f.plans, 'claim').mockImplementationOnce(async (...args) => {
          if (++waiting === workers.length) release(true);
          if (!(await ready)) throw new Error('A request stopped before all workers were ready');
          return claim(...args);
        });
      }
      const results = await Promise.allSettled(workers.map(({ f }, index) =>
        f.send({}, {}, '198.51.100.' + (index + 1)).finally(() => release(false))
      ));
      for (const result of results) {
        if (result.status === 'rejected' && !(result.reason instanceof ForbiddenException)) throw result.reason;
      }
      expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(3);
      // The code may still be awaiting the second capacity read.
      await vi.waitFor(() => expect(workers.flatMap(({ f }) => f.sendEmail.mock.calls)).toHaveLength(3));
      expect(await table.findMany()).toEqual([expect.objectContaining({ ...TRIAL_CODE_COUNTER, used: 3 })]);
      expect(evals(TRIAL_ISSUE)).toHaveLength(3);
      await disconnect();

      vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
      vi.stubEnv('OURS_TRIAL_CODE_CAP', undefined);
      counters.clear();
      hashes.clear();
      const { f } = connect();
      await expect(f.send()).rejects.toThrow(NotFoundException);
      vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
      vi.stubEnv('OURS_TRIAL_CODE_CAP', '3');
      await expect(f.send()).rejects.toThrow(ForbiddenException);
      // Raise the synthetic total by one and lose the reply after commit.
      vi.stubEnv('OURS_TRIAL_CODE_CAP', '4');
      const claim = f.plans.claim.bind(f.plans);
      vi.spyOn(f.plans, 'claim').mockImplementationOnce(async (...args) => {
        await claim(...args);
        throw new Error('lost database acknowledgement');
      });
      await expect(f.send()).rejects.toThrow(ServiceUnavailableException);
      expect(f.sendEmail).not.toHaveBeenCalled();
      await disconnect();
      const fresh = connect();
      await expect(fresh.f.send()).rejects.toThrow(ForbiddenException);
      expect(await fresh.db.oursUsageCounter.findMany()).toEqual([
        expect.objectContaining({ ...TRIAL_CODE_COUNTER, used: 4 }),
      ]);
      expect(evals(TRIAL_ISSUE)).toHaveLength(3);
      expect(fresh.f.sendEmail).not.toHaveBeenCalled();
    } finally {
      await disconnect();
    }
  });
});

describe('optional single-tester rehearsal restriction (OURS_TRIAL_TEST_UNTIL / OURS_TRIAL_TEST_EMAIL_SHA256)', () => {
  const sha256Hex = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
  const until = '2030-05-21T11:15:00Z';
  const untilMs = Date.UTC(2030, 4, 21, 11, 15, 0, 0);
  const beforeUntil = untilMs - 5 * 60 * 1000;
  const tester = 'rehearsal.tester@example.invalid';
  const testerDigest = sha256Hex(tester);

  const enableRehearsal = (overrides: Record<string, string | undefined> = {}) => {
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '1');
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', until);
    vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', testerDigest);
    for (const [key, value] of Object.entries(overrides)) {
      vi.stubEnv(key, value);
    }
  };

  it('leaves default behaviour unchanged when both env vars are absent, and keeps 404 when sign-up is off', async () => {
    quiet();
    expect(trialTestRestriction(null, {})).toBeNull();
    expect(trialTestRestriction(0, {})).toBeNull();
    expect(trialTestRestriction(1, {})).toBeNull();
    expect(trialTestRestriction(5, {})).toBeNull();

    // Constructor never reads or queries anything, even with malformed restriction settings.
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', 'bad');
    vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', '');
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', 'bad');
    const booted = setup();
    expect(redis.eval).not.toHaveBeenCalled();
    expect(booted.usageModel.findMany).not.toHaveBeenCalled();
    expect(booted.sendEmail).not.toHaveBeenCalled();

    // With sign-up off, 404 wins even if test restriction is malformed or active.
    vi.stubEnv('OURS_PUBLIC_TRIALS', undefined);
    const off = setup();
    await expect(off.direct.send()).rejects.toThrow(NotFoundException);
    await expect(off.direct.complete()).rejects.toThrow(NotFoundException);

    // Back to default (both absent): caps unset, 1 and 0 keep existing behaviour.
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', undefined);
    vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', undefined);
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', undefined);
    const f = setup();
    const first = address();
    await expect(f.send({ email: first }, {}, '198.51.100.1')).resolves.toEqual({ sent: true });
    await expect(f.complete({ email: first })).resolves.toEqual({ created: true });
    expect(f.capUsed()).toBe(0);

    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '1');
    const second = address();
    await expect(f.send({ email: second }, {}, '198.51.100.2')).resolves.toEqual({ sent: true });
    await expect(f.complete({ email: second })).resolves.toEqual({ created: true });
    expect(f.capUsed()).toBe(1);

    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '0');
    await expect(f.send({ email: address() }, {}, '198.51.100.3')).rejects.toThrow(ForbiddenException);
  });

  it('fails closed 503 on missing, empty, malformed or out-of-range restricted config without side effects', async () => {
    const logs = quiet();
    expect(parseStrictUtcIso('2030-05-21T11:15:00Z')).toBe(untilMs);
    expect(parseStrictUtcIso('2030-05-21T11:15:00.000Z')).toBe(untilMs);
    expect(parseStrictUtcIso('2028-02-29T23:59:59Z')).toBe(Date.UTC(2028, 1, 29, 23, 59, 59, 0));
    for (const badUntil of [
      '', ' ', '2030-05-21', '2030-05-21T11:15Z', '2030-05-21T11:15:00',
      '2030-05-21T11:15:00+00:00', '2030-05-21T11:15:00-00:00',
      '2030-05-21T11:15:00z', '2030-05-21t11:15:00Z', '2030-05-21 11:15:00Z',
      ' 2030-05-21T11:15:00Z', '2030-05-21T11:15:00Z ', '2030-05-21T11:15:00Z\n',
      '2030-05-21T11:15:00.5Z', '2030-02-29T11:15:00Z', '2030-04-31T00:00:00Z',
      '2030-13-01T00:00:00Z', '2030-05-00T00:00:00Z', '2030-05-21T24:00:00Z',
      '2030-05-21T11:60:00Z', '2030-05-21T11:15:60Z', '0099-05-21T11:15:00Z', 'not-a-date',
    ]) {
      expect(parseStrictUtcIso(badUntil)).toBeNull();
    }

    // Issue a live code during a valid window so we can prove step two never touches it under bad config.
    const now = vi.spyOn(Date, 'now').mockReturnValue(beforeUntil);
    enableRehearsal();
    const f = setup();
    await expect(f.send({ email: tester }, {}, '198.51.100.1')).resolves.toEqual({ sent: true });
    const liveCode = f.codeFor(tester);
    expect(liveCode).toMatch(/^\d{8}$/);

    redis.eval.mockClear();
    f.sendEmail.mockClear();
    f.users.getUserByEmail.mockClear();
    f.count.mockClear();
    f.create.mockClear();
    f.usageModel.findMany.mockClear();
    f.usageModel.upsert.mockClear();
    f.usageModel.updateMany.mockClear();

    const malformedConfigs: Record<string, string | undefined>[] = [
      // Missing or empty partner (including stale backend secret without UNTIL)
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: undefined, OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: '', OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: undefined, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: '', OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: '', OURS_TRIAL_TEST_EMAIL_SHA256: '', OURS_PUBLIC_TRIAL_CAP: '1' },
      // Malformed UNTIL or SHA-256
      { OURS_TRIAL_TEST_UNTIL: '2030-05-21T11:15:00+00:00', OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: '2030-02-29T11:15:00Z', OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest.toUpperCase(), OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest.slice(0, 63), OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: `${testerDigest}0`, OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: ` ${testerDigest}`, OURS_PUBLIC_TRIAL_CAP: '1' },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: tester, OURS_PUBLIC_TRIAL_CAP: '1' },
      // Absent, larger or malformed cap when restricted
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: undefined },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: '2' },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: '10' },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: '' },
      { OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: '01' },
      // Malformed UNTIL still yields 503 even when cap is 0
      { OURS_TRIAL_TEST_UNTIL: 'invalid', OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest, OURS_PUBLIC_TRIAL_CAP: '0' },
    ];

    for (const cfg of malformedConfigs) {
      enableRehearsal(cfg);
      const sendErr = await f.send({ email: tester }, {}, '198.51.100.2').catch((e: Error) => e);
      const completeErr = await f.complete({ email: tester, code: liveCode }).catch((e: Error) => e);
      for (const err of [sendErr, completeErr]) {
        expect(err).toBeInstanceOf(ServiceUnavailableException);
        const serialized = JSON.stringify((err as ServiceUnavailableException).getResponse());
        expect(serialized).not.toContain(tester);
        expect(serialized).not.toContain(testerDigest);
        expect(serialized).not.toContain(liveCode);
      }
    }

    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();
    expect(f.count).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.usageModel.findMany).not.toHaveBeenCalled();
    expect(f.usageModel.upsert).not.toHaveBeenCalled();
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);

    // Once restored to valid restricted config, the untouched live code still completes.
    enableRehearsal();
    await expect(f.complete({ email: tester, code: liveCode })).resolves.toEqual({ created: true });
    expect(f.capUsed()).toBe(1);
    now.mockRestore();
  });

  it('denies incorrect recipients including aliases, paused cap 0 and expired timestamps with one generic 403 and no side effects', async () => {
    const logs = quiet();
    const now = vi.spyOn(Date, 'now').mockReturnValue(beforeUntil);
    enableRehearsal();
    const f = setup();
    const expectedBody = new ForbiddenException().getResponse();

    // Incorrect recipients, including +alias, dot-alias and other domains, both with and without DISALLOW_PLUS.
    const wrongRecipients = [
      'other.person@example.invalid',
      'rehearsal.tester+alias@example.invalid',
      'rehearsaltester@example.invalid',
      'rehearsal.tester@sub.example.invalid',
      'rehearsal.tester@other.invalid',
    ];
    for (const disallowPlus of ['', 'true']) {
      vi.stubEnv('DISALLOW_PLUS', disallowPlus);
      for (const wrong of wrongRecipients) {
        for (const call of [
          () => f.send({ email: wrong }, {
            headers: {
              origin,
              'x-trial-test-email': tester,
              'x-trial-test-until': '2099-01-01T00:00:00Z',
            },
          }, '198.51.100.3'),
          () => f.complete({ email: wrong, code: '12345678' }, {
            headers: {
              origin,
              'x-trial-test-email': tester,
              'x-trial-test-until': '2099-01-01T00:00:00Z',
            },
          }),
        ]) {
          const err = await call().catch((e: Error) => e);
          expect(err).toBeInstanceOf(ForbiddenException);
          expect((err as ForbiddenException).getResponse()).toEqual(expectedBody);
          const serialized = JSON.stringify((err as ForbiddenException).getResponse());
          expect(serialized).not.toContain(wrong);
          expect(serialized).not.toContain(tester);
          expect(serialized).not.toContain(testerDigest);
          expect(serialized).not.toContain('12345678');
        }
      }
    }
    vi.stubEnv('DISALLOW_PLUS', '');

    // Query overrides remain refused at the controller before reaching the service.
    await expect(
      f.send({ email: tester }, { query: { until: '2099-01-01T00:00:00Z' } })
    ).rejects.toThrow(BadRequestException);

    // Paused cap ('0') rejects even the exact matching tester with the same generic 403 before Redis/DB/mail.
    enableRehearsal({ OURS_PUBLIC_TRIAL_CAP: '0' });
    for (const call of [
      () => f.send({ email: tester }, {}, '198.51.100.4'),
      () => f.complete({ email: tester, code: '12345678' }),
    ]) {
      const err = await call().catch((e: Error) => e);
      expect(err).toBeInstanceOf(ForbiddenException);
      expect((err as ForbiddenException).getResponse()).toEqual(expectedBody);
    }

    // Expired timestamp (at exact expiry instant and after) rejects even the exact matching tester with the same 403.
    enableRehearsal();
    for (const ts of [untilMs, untilMs + 1]) {
      now.mockReturnValue(ts);
      for (const call of [
        () => f.send({ email: tester }, { headers: { origin, date: 'Wed, 21 May 2030 11:00:00 GMT' } }, '198.51.100.5'),
        () => f.complete({ email: tester, code: '12345678' }),
      ]) {
        const err = await call().catch((e: Error) => e);
        expect(err).toBeInstanceOf(ForbiddenException);
        expect((err as ForbiddenException).getResponse()).toEqual(expectedBody);
      }
    }

    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();
    expect(f.count).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.usageModel.findMany).not.toHaveBeenCalled();
    expect(f.usageModel.upsert).not.toHaveBeenCalled();
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(f.capUsed()).toBe(0);
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);
    now.mockRestore();
  });

  it('allows the exact normalized tester with trimmed/mixed-case input, requires code proof, and enforces the 1-workspace cap', async () => {
    const logs = quiet();
    const now = vi.spyOn(Date, 'now').mockReturnValue(beforeUntil);
    enableRehearsal();
    const f = setup();

    // Step 1 (initial + resend) with surrounding spaces and mixed case.
    await expect(
      f.send({ email: '  Rehearsal.Tester@EXAMPLE.INVALID  ' }, {}, '198.51.100.1')
    ).resolves.toEqual({ sent: true });
    const firstCode = f.codeFor(tester);
    expect(firstCode).toMatch(/^\d{8}$/);
    await expect(
      f.send({ email: 'REHEARSAL.TESTER@example.invalid ' }, {}, '198.51.100.2')
    ).resolves.toEqual({ sent: true });
    expect(f.sendEmail).toHaveBeenCalledTimes(2);
    expect(f.sendEmail.mock.calls[0][0]).toBe(tester);
    expect(f.sendEmail.mock.calls[1][0]).toBe(tester);

    // Proof of email code is still required; another address cannot use the tester's code.
    await expect(f.complete({ email: tester, code: other(firstCode) })).rejects.toThrow(BadRequestException);
    await expect(
      f.complete({ email: 'rehearsal.tester+alias@example.invalid', code: firstCode })
    ).rejects.toThrow(ForbiddenException);

    // Step 2 succeeds with trimmed/mixed-case input and creates one activated local owner without a session.
    await expect(
      f.complete({ email: '  REHEARSAL.tester@Example.Invalid ', code: firstCode })
    ).resolves.toEqual({ created: true });
    expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.create.mock.calls[0][0].data.users.create.user.create).toMatchObject({
      email: tester,
      providerName: 'LOCAL',
      activated: true,
    });
    expect(f.capUsed()).toBe(1);
    expect(AuthChecker.signJWT).not.toHaveBeenCalled();
    await expect(f.login(tester)).resolves.toMatchObject({ addedOrg: false });

    // Lifetime cap of 1 blocks any further rehearsal request even before expiry.
    f.sendEmail.mockClear();
    f.users.getUserByEmail.mockClear();
    await expect(f.send({ email: tester }, {}, '198.51.100.3')).rejects.toThrow(ForbiddenException);
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();
    expect(logs.every(spy => spy.mock.calls.length === 0)).toBe(true);
    now.mockRestore();
  });

  it('blocks a stale valid code at expiry and stops mid-flight expiry or mode changes before issuing, sending, reserving or creating', async () => {
    quiet();
    const now = vi.spyOn(Date, 'now').mockReturnValue(beforeUntil);
    enableRehearsal();
    const f = setup();

    // 1) Stale valid code issued before expiry cannot complete once the window expires (code still within 10m TTL).
    await expect(f.send({ email: tester }, {}, '198.51.100.1')).resolves.toEqual({ sent: true });
    const staleCode = f.codeFor(tester);
    redis.eval.mockClear();
    f.users.getUserByEmail.mockClear();
    f.usageModel.findMany.mockClear();
    f.usageModel.upsert.mockClear();
    f.usageModel.updateMany.mockClear();
    f.create.mockClear();
    now.mockReturnValue(untilMs);
    await expect(f.complete({ email: tester, code: staleCode })).rejects.toThrow(ForbiddenException);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.users.getUserByEmail).not.toHaveBeenCalled();
    expect(f.usageModel.upsert).not.toHaveBeenCalled();
    expect(f.usageModel.updateMany).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(f.capUsed()).toBe(0);

    // 2) Expiry during awaited lookup in request stops before issuing or sending.
    counters.clear();
    hashes.clear();
    now.mockReturnValue(beforeUntil);
    const g = setup();
    g.users.getUserByEmail.mockImplementationOnce(async () => {
      now.mockReturnValue(untilMs);
      return undefined;
    });
    redis.eval.mockClear();
    await expect(g.send({ email: tester }, {}, '198.51.100.2')).rejects.toThrow(ForbiddenException);
    expect(evals(TRIAL_ISSUE)).toHaveLength(0);
    expect(g.sendEmail).not.toHaveBeenCalled();

    // 3) Expiry during awaited code issuance in request stops before sending email.
    counters.clear();
    hashes.clear();
    now.mockReturnValue(beforeUntil);
    const h = setup();
    redis.eval
      .mockImplementationOnce(modelRedis)
      .mockImplementationOnce(async (script: string, count: number, ...args: (string | number)[]) => {
        const result = await modelRedis(script, count, ...args);
        now.mockReturnValue(untilMs);
        return result;
      });
    await expect(h.send({ email: tester }, {}, '198.51.100.3')).rejects.toThrow(ForbiddenException);
    expect(h.sendEmail).not.toHaveBeenCalled();

    // 4) Expiry during awaited lookup in complete stops before reserving cap slot or creating org.
    counters.clear();
    hashes.clear();
    now.mockReturnValue(beforeUntil);
    const j = setup();
    await expect(j.send({ email: tester }, {}, '198.51.100.4')).resolves.toEqual({ sent: true });
    const jCode = j.codeFor(tester);
    j.users.getUserByEmail.mockImplementationOnce(async () => {
      now.mockReturnValue(untilMs);
      return undefined;
    });
    await expect(j.complete({ email: tester, code: jCode })).rejects.toThrow(ForbiddenException);
    expect(j.usageModel.upsert).not.toHaveBeenCalled();
    expect(j.usageModel.updateMany).not.toHaveBeenCalled();
    expect(j.create).not.toHaveBeenCalled();
    expect(j.capUsed()).toBe(0);

    // 5) Expiry during awaited cap reservation in complete stops before createOrgAndUser.
    counters.clear();
    hashes.clear();
    now.mockReturnValue(beforeUntil);
    const k = setup();
    await expect(k.send({ email: tester }, {}, '198.51.100.5')).resolves.toEqual({ sent: true });
    const kCode = k.codeFor(tester);
    const defaultUpdateMany = k.usageModel.updateMany.getMockImplementation()!;
    k.usageModel.updateMany.mockImplementationOnce(async (args) => {
      const result = await defaultUpdateMany(args);
      now.mockReturnValue(untilMs);
      return result;
    });
    await expect(k.complete({ email: tester, code: kCode })).rejects.toThrow(ForbiddenException);
    expect(k.create).not.toHaveBeenCalled();
    expect(k.capUsed()).toBe(1);

    // 6) Mode switch-off during awaited lookup in complete stops with 404 before reserving or creating.
    counters.clear();
    hashes.clear();
    now.mockReturnValue(beforeUntil);
    const m = setup();
    await expect(m.send({ email: tester }, {}, '198.51.100.6')).resolves.toEqual({ sent: true });
    const mCode = m.codeFor(tester);
    m.users.getUserByEmail.mockImplementationOnce(async () => {
      vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
      return undefined;
    });
    await expect(m.complete({ email: tester, code: mCode })).rejects.toThrow(NotFoundException);
    expect(m.usageModel.upsert).not.toHaveBeenCalled();
    expect(m.usageModel.updateMany).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
    expect(m.capUsed()).toBe(0);
    now.mockRestore();
  });

  it('keeps ordinary login, password reset and activation resend working across active, expired, paused and malformed rehearsal states', async () => {
    quiet();
    const now = vi.spyOn(Date, 'now').mockReturnValue(beforeUntil);
    enableRehearsal();
    const f = setup();
    const otherActive = address();
    const inactive = address();
    await expect(f.send({ email: tester }, {}, '198.51.100.1')).resolves.toEqual({ sent: true });
    await expect(f.complete({ email: tester })).resolves.toEqual({ created: true });
    f.seed({ id: 'other-active', email: otherActive, activated: true });
    f.seed({ id: 'inactive-owner', email: inactive, activated: false });
    vi.stubEnv('OURS_TRIAL_EMAIL_LIMIT', '10');

    const states: Array<[string, number, Record<string, string | undefined>]> = [
      ['active-full-cap', beforeUntil, { OURS_PUBLIC_TRIAL_CAP: '1', OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest }],
      ['expired', untilMs + 1000, { OURS_PUBLIC_TRIAL_CAP: '1', OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest }],
      ['paused-cap-0', beforeUntil, { OURS_PUBLIC_TRIAL_CAP: '0', OURS_TRIAL_TEST_UNTIL: until, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest }],
      ['stale-secret-only', beforeUntil, { OURS_PUBLIC_TRIAL_CAP: '1', OURS_TRIAL_TEST_UNTIL: undefined, OURS_TRIAL_TEST_EMAIL_SHA256: testerDigest }],
    ];

    for (const [i, [, ts, cfg]] of states.entries()) {
      now.mockReturnValue(ts);
      enableRehearsal(cfg);
      await expect(f.login(tester)).resolves.toMatchObject({ addedOrg: false });
      await expect(f.forgot(tester, `198.51.100.${i + 10}`)).resolves.toEqual({ forgot: true });
      await expect(f.forgot(otherActive, `198.51.100.${i + 20}`)).resolves.toEqual({ forgot: true });
      await expect(f.resend(inactive, `198.51.100.${i + 30}`)).resolves.toEqual({ success: true });
    }
    expect(f.sendEmail.mock.calls.filter(call => call[1] === 'Reset your password')).toHaveLength(states.length * 2);
    expect(f.sendEmail.mock.calls.filter(call => call[1] === 'Activate your account')).toHaveLength(states.length);
    now.mockRestore();
  });
});

describe.runIf(!!process.env.OURS_TEST_REDIS_URL)('the Redis scripts on a real Redis', () => {
  it('sets an expiry and lets just one simultaneous sign-in use the reminder', async () => {
    const { Redis } = await import('ioredis');
    const real = new Redis(process.env.OURS_TEST_REDIS_URL!);
    redis.set.mockImplementation((key, value, mode, ttl) => real.set(key, value, mode, ttl));
    redis.del.mockImplementation(key => real.del(key));
    const f = setup();
    try {
      await f.send();
      await f.complete();
      expect(redis.set).toHaveBeenCalledOnce();
      const ttl = await real.ttl(redis.set.mock.calls[0][0]);
      expect(ttl > 0 && ttl <= 14 * 86400).toBe(true);
      const attempts = await Promise.all([f.signIn(), f.signIn()]);
      expect(attempts.filter(a => a.headers.get('onboarding') === 'business-profile')).toHaveLength(1);
      expect(attempts.every(a => a.headers.get('reload') === 'true')).toBe(true);
      expect(await real.exists(redis.set.mock.calls[0][0])).toBe(0);
    } finally {
      if (redis.set.mock.calls.length) await real.del(redis.set.mock.calls[0][0]);
      real.disconnect();
    }
  });

  it('behave like the model above, step by step', async () => {
    const { Redis } = await import('ioredis');
    const real = new Redis(process.env.OURS_TEST_REDIS_URL!);
    const id = randomUUID();
    const codes = `ours:trial-signup:test:${id}:codes`;
    const limits = [`ours:trial-signup:test:${id}:a`, `ours:trial-signup:test:${id}:b`];
    // Another kind's counters, untouched by the first's.
    const others = [`ours:trial-signup:test:${id}:c`, `ours:trial-signup:test:${id}:d`];
    const state = async () => {
      const fields = await real.hgetall(codes);
      return Object.keys(fields).length ? fields : undefined;
    };
    const steps: [string, string[], (string | number)[]][] = [
      [TRIAL_ATTEMPT, limits, [2, 1, 60, 60]],
      [TRIAL_ATTEMPT, limits, [2, 1, 60, 60]],
      [TRIAL_ATTEMPT, others, [2, 1, 60, 60]],
      [TRIAL_ATTEMPT, others, [2, 1, 60, 60]],
      [TRIAL_ISSUE, [codes], ['a', 1000, 601000, MINUTES_10]],
      [TRIAL_ISSUE, [codes], ['b', 2000, 602000, MINUTES_10]],
      [TRIAL_CONSUME, [codes], ['x', 3000, 5]],
      [TRIAL_CONSUME, [codes], ['x', 3000, 5]],
      [TRIAL_CONSUME, [codes], ['x', 3000, 5]],
      [TRIAL_CONSUME, [codes], ['x', 3000, 5]],
      [TRIAL_ISSUE, [codes], ['c', 4000, 604000, MINUTES_10]],
      [TRIAL_CONSUME, [codes], ['x', 4000, 5]],
      [TRIAL_CONSUME, [codes], ['a', 5000, 5]],
      [TRIAL_CONSUME, [codes], ['c', 700000, 5]],
      [TRIAL_ISSUE, [codes], ['d', 800000, 1400000, MINUTES_10]],
      [TRIAL_CONSUME, [codes], ['d', 800001, 5]],
      [TRIAL_CONSUME, [codes], ['d', 800002, 5]],
    ];
    try {
      for (const [script, keys, args] of steps) {
        const expected = await modelRedis(script, keys.length, ...keys, ...args);
        expect(await real.eval(script, keys.length, ...keys, ...args)).toBe(expected);
        const modelled = hashes.get(codes);
        expect(await state()).toEqual(modelled ? Object.fromEntries(modelled.fields) : undefined);
      }
      expect(await real.mget(...limits, ...others)).toEqual([...limits, ...others].map(key => String(counters.get(key))));
      // Every counter expires with its window.
      for (const key of [...limits, ...others]) {
        const ttl = await real.ttl(key);
        expect(ttl > 0 && ttl <= 60).toBe(true);
      }
    } finally {
      await real.del(codes, ...limits, ...others);
      real.disconnect();
    }
  });

  it("keep each kind of email to its own counters, through the repository's own keys", async () => {
    const { Redis } = await import('ioredis');
    const real = new Redis(process.env.OURS_TEST_REDIS_URL!);
    // A new signing key: this run's source and address keys are its own.
    vi.stubEnv('JWT_SECRET', randomUUID());
    vi.stubEnv('OURS_TRIAL_EMAIL_LIMIT', '1');
    vi.stubEnv('OURS_TRIAL_HOURLY_LIMIT', '100000');
    redis.eval.mockImplementation((script: string, count: number, ...args: (string | number)[]) =>
      real.eval(script, count, ...args));
    const repository = new TrialSignupRepository();
    const email = address();
    try {
      for (const kind of ['code', 'forgot', 'resend'] as const) {
        await expect(repository.attempt(kind, ip, email)).resolves.toBe(true);
        await expect(repository.attempt(kind, ip, email)).resolves.toBe(false);
      }
      const keys = [...new Set(evals(TRIAL_ATTEMPT).flatMap(call => call.slice(2, 5) as string[]))];
      expect(keys).toHaveLength(9);
      for (const key of keys) {
        const ttl = await real.ttl(key);
        expect(ttl > 0 && ttl <= (key.includes(':email:') ? 86400 : 3600)).toBe(true);
      }
    } finally {
      // The service-wide counters are shared: they expire within the hour.
      const own = new Set(evals(TRIAL_ATTEMPT).flatMap(call => call.slice(2, 4) as string[]));
      if (own.size) await real.del(...own);
      real.disconnect();
    }
  });
});

// Real service, Redis scripts and nested create. No fallback to a configured
// database or host. Construct neither pool until the disposable sockets exist.
function admissionSockets() {
  try {
    const url = new URL(process.env.OURS_ADMISSION_TEST_DATABASE_URL!);
    const dir = url.searchParams.get('host')!;
    const socket = dir + '/redis.sock';
    if (/^\/private\/tmp\/kn-db\.\w{8}$/.test(dir) &&
        url.href === `postgresql://localqa@localhost:55737/postgres?schema=admission_qa&connection_limit=4&host=${dir}` &&
        process.env.OURS_TEST_REDIS_URL === socket && statSync(socket).isSocket() &&
        statSync(dir + '/.s.PGSQL.55737').isSocket()) return { socket, url: url.href };
  } catch {}
  return undefined;
}

const sockets = admissionSockets();
describe.skipIf(!sockets)('one private admission across two pools', () => {
  const operator = { actor: 'fixture-operator', reason: 'Local rehearsal' };
  const slot = { slot: 'STANDARD' as const };
  const pool = () => {
    const db = new PrismaClient({ datasourceUrl: sockets!.url });
    const store = { model: db } as never;
    const plans = new PlanRepository(store, store, store, store);
    const channels = new TrialChannelRepository(store, store);
    const orgs = new OrganizationRepository(store, null!, null!, null!);
    const trials = new TrialSignupRepository();
    const worker = new TrialSignupService(trials, f.auth, f.users as never, orgs, f.mail, plans, channels);
    const controller = new TrialSignupController(worker, f.auth);
    return { db, plans, channels, orgs, gate: channels.hostedAdmission(), trials, worker, controller };
  };
  let a: ReturnType<typeof pool>, b: ReturnType<typeof pool>, f: ReturnType<typeof setup>;
  let redisClient: Redis;
  let envelope: { emailDigest: string; deadline: Date; codeCap: number };
  let empty = false;
  const state = () => a.db.oursHostedAdmission.findUniqueOrThrow({ where: slot });
  const usage = () => a.plans.getUsage(TRIAL_CAP_COUNTER.organizationId, 'lifetime');
  const request = (client = a, email = f.email) => client.controller.request(req({ email }), { email }, ip);
  const complete = (client = a, code = f.codeFor(), email = f.email) => {
    const body = { code, email, password: f.password, company: 'Fictional business' };
    return client.controller.complete(req(body), Object.assign(new TrialCompleteDto(), body), ip, 'test');
  };
  const sent = async () => {
    await request();
    await vi.waitFor(async () => expect((await state()).mailState).toBe('sent'));
    expect(f.sendEmail).toHaveBeenCalledOnce();
  };
  const noCreation = async () => {
    expect(await a.db.user.count()).toBe(0);
    expect(await a.db.organization.count()).toBe(0);
    expect(await a.db.oursUsageCounter.count()).toBe(2);
    expect(await a.db.oursHostedPilot.count()).toBe(0);
    expect(await a.db.oursPlanSubscription.count()).toBe(0);
    expect(await a.db.oursHostedChange.count()).toBe(0);
  };

  beforeEach(async () => {
    empty = false;
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network'); }));
    f = setup();
    a = pool();
    b = pool();
    redisClient = new Redis(sockets!.socket);
    redis.eval.mockImplementation((script: string, count: number, ...args: (string | number)[]) =>
      redisClient.eval(script, count, ...args));
    redis.set.mockImplementation((key, value, mode, ttl) => redisClient.set(key, value, mode, ttl));
    redis.del.mockImplementation(key => redisClient.del(key));
    f.users.getUserByEmail.mockImplementation(async email => a.db.user.findFirst({ where: { email } }));
    const passwords = await vi.importActual<typeof import('@gitroom/helpers/auth/auth.service')>(
      '@gitroom/helpers/auth/auth.service');
    vi.mocked(AuthChecker.hashPassword).mockImplementation(passwords.AuthService.hashPassword);
    vi.spyOn(AuthChecker, 'comparePassword').mockImplementation(passwords.AuthService.comparePassword);
    vi.mocked(AuthChecker.fixedEncryption).mockReturnValue(randomUUID());
    vi.stubEnv('JWT_SECRET', randomUUID());
    vi.stubEnv('OURS_ADMISSION_FIXTURE', 'private');
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', 'true');
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '2');
    vi.stubEnv('OURS_TRIAL_PILOT_APPROVED', 'true');
    envelope = { deadline: new Date(Date.now() + 50 * 60_000), codeCap: 8,
      emailDigest: createHash('sha256').update(f.email).digest('hex') };
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', envelope.deadline.toISOString());
    vi.stubEnv('OURS_TRIAL_TEST_EMAIL_SHA256', envelope.emailDigest);
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '8');
    const db = a.db;
    expect(await db.oursUsageCounter.count()).toBe(0);
    expect(await db.oursHostedAdmission.count()).toBe(0);
    expect(await db.oursHostedPilot.count()).toBe(0);
    expect(await db.oursPlanSubscription.count()).toBe(0);
    expect(await db.organization.count()).toBe(0);
    expect(await db.user.count()).toBe(0);
    empty = true;
    await db.oursUsageCounter.createMany({ data: [{ ...TRIAL_CAP_COUNTER, used: 1 }, { ...TRIAL_CODE_COUNTER, used: 7 }] });
  });

  afterEach(async () => {
    const db = a.db;
    try {
      expect(fetch).not.toHaveBeenCalled();
      if (empty) await db.$transaction([
        db.oursAdmissionEvent.deleteMany(), db.oursHostedAdmission.deleteMany(),
        db.oursHostedChange.deleteMany(), db.oursPlanSubscription.deleteMany(), db.oursHostedPilot.deleteMany(),
        db.oursUsageCounter.deleteMany(), db.userOrganization.deleteMany(), db.organization.deleteMany(), db.user.deleteMany(),
      ]);
    } finally {
      redisClient.disconnect();
      await Promise.all([db.$disconnect(), b.db.$disconnect()]);
      vi.unstubAllGlobals();
    }
  });

  it('denies both routes by default, on lookup errors, outside test and for any other inbox', async () => {
    expect(await a.controller.admission()).toEqual({ open: false });
    await expect(request()).rejects.toThrow(ForbiddenException);
    await expect(complete(a, '00000000')).rejects.toThrow(ForbiddenException);
    vi.spyOn(a.db, '$transaction').mockRejectedValueOnce(new Error('unavailable'));
    expect(await a.controller.admission()).toEqual({ open: false });
    vi.stubEnv('NODE_ENV', 'production');
    await expect(request()).rejects.toThrow(ServiceUnavailableException);
    expect(() => a.gate.open(envelope, operator)).toThrow(ServiceUnavailableException);
    vi.stubEnv('NODE_ENV', 'test');
    await a.gate.open(envelope, operator);
    expect(await b.controller.admission()).toEqual({ open: true });
    await expect(request(b, address())).rejects.toThrow(ForbiddenException);
    await expect(complete(b, '00000000', address())).rejects.toThrow(ForbiddenException);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  function installation(run: () => Promise<void>) {
    vi.stubEnv('OURS_MANAGED_BOOT', randomUUID());
    vi.stubEnv('OURS_OWNER_STANDARD_FIXTURE', OWNER_SCOPE);
    const unexpected = async (): Promise<never> => { throw Error('Unexpected provider call'); };
    return withOwnerFixture({
      db: a.db, signingSecret: 'whsec_fixture_' + createHash('sha256').update(randomUUID()).digest('hex'),
      checkout: unexpected, subscription: unexpected, customer: unexpected, autumn: unexpected,
    }, run);
  }

  it('cannot promote a prior private opening or its consumed trial by changing settings', async () => {
    const openingId = await a.gate.open(envelope, operator);
    await installation(async () => {
      expect(await b.controller.admission()).toEqual({ open: false });
      await expect(request()).rejects.toThrow(ForbiddenException);
    });
    vi.stubEnv('OURS_OWNER_STANDARD_FIXTURE', undefined);
    await sent();
    await complete();
    const { organizationId, ownerId } = await state();
    await installation(async () => {
      expect(await a.gate.reviewClosure(openingId, organizationId, ownerId, operator)).toBe(false);
      expect(await a.plans.hostedPilot().changeApproval({
        organizationId, ownerId, account: OWNER_ACCOUNT, environment: 'owner-fixture',
      }, 0, new Date(Date.now() + 60_000), operator)).toBe(false);
      expect((await state()).hostedScope).toBe('signup:fixture:standard');
    });
  });

  it('pins the offline account before mail and refuses sale without a supervised delivery', async () => {
    await installation(async () => {
      const openingId = await a.gate.open(envelope, operator);
      expect((await state()).hostedScope).toBe(OWNER_SCOPE);
      vi.stubEnv('OURS_OWNER_STANDARD_FIXTURE', undefined);
      expect(await b.controller.admission()).toEqual({ open: false });
      vi.stubEnv('OURS_OWNER_STANDARD_FIXTURE', OWNER_SCOPE);
      await sent();
      await complete();
      const { organizationId, ownerId } = await state();
      expect(await a.gate.reviewClosure(openingId, organizationId, ownerId, operator)).toBe(true);
      await f.signIn();
      await f.signIn();
      expect(await a.db.oursAdmissionEvent.count({ where: {
        openingId, actor: ownerId, action: { in: ['firstLogin', 'returnLogin'] },
      } })).toBe(2);
      const gate = b.plans.hostedPilot();
      const target = { organizationId, ownerId, environment: 'owner-fixture' as const, account: OWNER_ACCOUNT };
      expect(await gate.enrol(target, operator)).toBe(false);
      expect(await gate.changeApproval(target, 0, new Date(Date.now() + 60_000), operator)).toBe(false);
      expect(await a.db.oursHostedChange.findMany({ where: { organizationId } })).toMatchObject([{ action: 'enrol' }]);
      expect(await a.db.oursCheckoutReservation.count()).toBe(0);
    });
  });

  it('admits once, creates an isolated original trial, closes and permits first and return login', async () => {
    const db = a.db;
    const reviewer = await db.organization.create({ data: { name: 'Reviewer' } });
    await db.oursUsageCounter.create({ data: {
      organizationId: reviewer.id, period: 'lifetime', metric: 'publicTrialSignups', used: 1,
    } });
    const billing = new PlanService(a.plans, { getIntegrationsList: async (): Promise<never[]> => [] } as never);
    const before = await billing.overview(reviewer.id, true);
    expect(before.scheduler).toBeUndefined();
    const openingId = await a.gate.open(envelope, operator);
    const requests = await Promise.allSettled([request(a, f.email.toUpperCase()), request(b)]);
    expect(requests.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    await vi.waitFor(async () => expect((await state()).mailState).toBe('sent'));
    expect(f.sendEmail).toHaveBeenCalledOnce();
    await expect(request()).rejects.toThrow(ForbiddenException);
    const results = await Promise.allSettled([complete(), complete(b), complete()]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const owner = await db.user.findFirstOrThrow({ where: { email: f.email } });
    const organizationId = (await db.organization.findFirstOrThrow({ where: { name: 'Fictional business' } })).id;
    const where = { organizationId };
    expect(owner.activated).toBe(true);
    expect(await usage()).toEqual({ trialCodeAttempts: 8, trialWorkspaces: 2 });
    expect(await a.plans.getUsage(organizationId, 'lifetime')).toEqual({ publicTrialSignups: 1, schedulerTrialSignups: 1 });
    const pilot = await db.oursHostedPilot.findUniqueOrThrow({ where });
    expect(pilot).toMatchObject({ ownerId: owner.id, approvedUntil: null, revision: 0, reservationId: null });
    expect(await state()).toMatchObject({ openingId, organizationId, ownerId: owner.id, outcome: 'consumed',
      closedAt: expect.any(Date), hostedScope: pilot.hostedScope });
    expect(await db.oursAdmissionEvent.count({ where: { openingId, action: 'consumed' } })).toBe(1);
    const end = new Date(pilot.trialStartedAt);
    end.setDate(end.getDate() + 14);
    expect(await db.oursPlanSubscription.findUnique({ where })).toMatchObject({
      id: pilot.planId, plan: 'trial', startedAt: pilot.trialStartedAt, trialEndsAt: end, paymentProvider: 'none',
    });
    expect(await db.oursCheckoutReservation.count()).toBe(0);
    expect(await db.oursFacebookPilot.count()).toBe(0);
    expect(await b.controller.admission()).toEqual({ open: false });
    await expect(request()).rejects.toThrow(ForbiddenException);
    await expect(complete()).rejects.toThrow(ForbiddenException);
    expect(await b.gate.close(openingId, operator)).toBe(false);
    await expect(b.gate.open(envelope, operator)).rejects.toThrow();
    await expect(f.signup()).rejects.toThrow('Registration is disabled');
    const first = await f.signIn();
    expect(first.json).toHaveBeenCalledWith({ login: true });
    expect(first.headers.get('onboarding')).toBe('business-profile');
    const back = await f.signIn();
    expect(back.json).toHaveBeenCalledWith({ login: true });
    expect(back.headers.has('onboarding')).toBe(false);
    expect(await billing.overview(reviewer.id, true)).toEqual(before);
    expect(await billing.overview(organizationId, true)).toMatchObject({ scheduler: true, channels: { limit: 3 } });
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', undefined);
    expect(await a.plans.hostedPilot().changeApproval({
      organizationId, ownerId: owner.id, account: 'acct_fixture_A', environment: 'fixture',
    }, 0, new Date(Date.now() + 60_000), operator)).toBe(false);
  });

  it('refuses missing or mismatched counters and requires one reviewed opening', async () => {
    const db = a.db;
    await db.oursUsageCounter.deleteMany({ where: TRIAL_CAP_COUNTER });
    await expect(a.gate.open(envelope, operator)).rejects.toThrow(ForbiddenException);
    await db.oursUsageCounter.create({ data: { ...TRIAL_CAP_COUNTER, used: 1 } });
    await db.oursUsageCounter.updateMany({ where: TRIAL_CODE_COUNTER, data: { used: 6 } });
    await expect(a.gate.open(envelope, operator)).rejects.toThrow(ForbiddenException);
    await db.oursUsageCounter.updateMany({ where: TRIAL_CODE_COUNTER, data: { used: 7 } });
    await expect(a.gate.open(envelope, { ...operator, actor: '' })).rejects.toThrow(ForbiddenException);
    for (const mins of [44, 61]) {
      const deadline = new Date(Date.now() + mins * 60000);
      vi.stubEnv('OURS_TRIAL_TEST_UNTIL', deadline.toISOString());
      await expect(a.gate.open({ ...envelope, deadline }, operator)).rejects.toThrow(ForbiddenException);
    }
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', envelope.deadline.toISOString());
    const opens = await Promise.allSettled([a.gate.open(envelope, operator), b.gate.open(envelope, operator)]);
    expect(opens.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.oursAdmissionEvent.count()).toBe(1);
    await sent();
    await db.oursUsageCounter.deleteMany({ where: TRIAL_CODE_COUNTER });
    await expect(complete()).rejects.toThrow(ForbiddenException);
    expect(evals(TRIAL_CONSUME)).toHaveLength(0);
    expect((await usage()).trialWorkspaces).toBe(1);
  });

  it('binds Redis codes to the opening revision, inbox, window and allowance', async () => {
    const openingId = await a.gate.open(envelope, operator);
    const old = `pilot:${+envelope.deadline}:8`;
    const publicCode = await a.trials.issue(f.email);
    const oldCode = await a.trials.issue(f.email, old);
    const stale = await a.trials.issue(f.email, old + ':' + randomUUID());
    await sent();
    for (const code of [publicCode, oldCode, stale]) {
      if (code !== f.codeFor()) await expect(complete(b, code)).rejects.toThrow(BadRequestException);
    }
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '9');
    await expect(complete()).rejects.toThrow(ForbiddenException);
    vi.stubEnv('OURS_TRIAL_CODE_CAP', '8');
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', new Date(+envelope.deadline + 60000).toISOString());
    await expect(complete()).rejects.toThrow(ForbiddenException);
    vi.stubEnv('OURS_TRIAL_TEST_UNTIL', envelope.deadline.toISOString());
    expect(await b.gate.close(randomUUID(), operator)).toBe(false);
    expect(await b.gate.close(openingId, operator)).toBe(true);
    await expect(complete()).rejects.toThrow(ForbiddenException);
    await expect(a.gate.open(envelope, operator)).rejects.toThrow();
    expect(await state()).toMatchObject({ outcome: 'revoked', closedAt: expect.any(Date), ownerId: null });
    expect(await a.db.oursAdmissionEvent.findFirst({ where: { action: 'revoked' } })).toMatchObject(operator);
    expect(await usage()).toEqual({ trialCodeAttempts: 8, trialWorkspaces: 1 });
    await noCreation();
  });

  it.each(['expiry', 'revocation'])('withholds detached mail on %s during lookup', async mode => {
    const openingId = await a.gate.open(envelope, operator);
    f.users.getUserByEmail.mockImplementationOnce(async () => {
      if (mode === 'expiry') vi.spyOn(Date, 'now').mockReturnValue(+envelope.deadline);
      else await b.gate.close(openingId, operator);
      return undefined;
    });
    await request();
    await vi.waitFor(async () => expect((await state()).mailState).toBe('skipped'));
    const outcome = mode === 'expiry' ? 'expired' : 'revoked';
    expect((await state()).outcome).toBe(outcome);
    expect(await b.db.oursAdmissionEvent.count({ where: { action: outcome } })).toBe(1);
    expect(f.sendEmail).not.toHaveBeenCalled();
    expect(await usage()).toEqual({ trialCodeAttempts: 8, trialWorkspaces: 1 });
    await expect(request()).rejects.toThrow(ForbiddenException);
  });

  it('records a late ambiguous send after close and requires explicit reconciliation', async () => {
    const openingId = await a.gate.open(envelope, operator);
    let fail!: () => void;
    f.sendEmail.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new Error()); }));
    await request();
    await vi.waitFor(() => expect(f.sendEmail).toHaveBeenCalledOnce());
    expect((await state()).mailState).toBe('sending');
    expect(await b.gate.reconcileMail(openingId, 'sending', operator)).toBe(false);
    expect(await b.gate.close(openingId, operator)).toBe(true);
    fail();
    await vi.waitFor(async () => expect((await state()).mailState).toBe('uncertain'));
    expect(await b.gate.reconcileMail(openingId, 'sending', operator)).toBe(false);
    expect(await b.gate.reconcileMail(openingId, 'uncertain', operator)).toBe(true);
    expect((await state()).outcome).toBe('revoked');
    await expect(complete()).rejects.toThrow(ForbiddenException);
    expect(await usage()).toEqual({ trialCodeAttempts: 8, trialWorkspaces: 1 });
  });

  it('denies expiry after waiting for the admission lock without spending mail', async () => {
    const openingId = await a.gate.open(envelope, operator);
    let started!: () => void;
    const attempt = new Promise<void>(resolve => { started = resolve; });
    const model = { model: a.db.$extends({ query: { oursHostedAdmission: {
      updateMany({ args, query }) { started(); return query(args); },
    } } }) } as never;
    const gate = new TrialChannelRepository(model, model).hostedAdmission();
    vi.spyOn(a.channels, 'hostedAdmission').mockReturnValue(gate);
    let pending!: Promise<void>;
    await b.db.$transaction(async tx => {
      await tx.oursHostedAdmission.update({ where: slot, data: { outcome: null } });
      pending = expect(request()).rejects.toThrow(ForbiddenException);
      await attempt;
      vi.spyOn(Date, 'now').mockReturnValue(+envelope.deadline);
    });
    await pending;
    expect(await state()).toMatchObject({ openingId, outcome: 'expired' });
    expect(await a.controller.admission()).toEqual({ open: false });
    expect(await usage()).toEqual({ trialCodeAttempts: 7, trialWorkspaces: 1 });
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it('lets revoke win after the workspace debit but before the nested create', async () => {
    const openingId = await a.gate.open(envelope, operator);
    await sent();
    const model = { model: a.db.$extends({ query: { oursHostedAdmission: {
      async updateMany({ args, query }) {
        if (args.where.workspaceReservedAt) await b.gate.close(openingId, operator);
        return query(args);
      },
    } } }) } as never;
    const channels = new TrialChannelRepository(model, model);
    const worker = new TrialSignupService(a.trials, f.auth, f.users as never, a.orgs, f.mail, a.plans, channels);
    const create = vi.spyOn(a.orgs, 'createOrgAndUser');
    await expect(worker.complete(Object.assign(new TrialCompleteDto(), {
      email: f.email, password: f.password, company: 'Fictional business', code: f.codeFor(),
    }), ip, 'test')).rejects.toThrow(ServiceUnavailableException);
    expect(create).not.toHaveBeenCalled();
    expect(await usage()).toEqual({ trialCodeAttempts: 8, trialWorkspaces: 2 });
    expect((await state()).outcome).toBe('revoked');
    await noCreation();
  });

  it('serialises revoke behind creation when the owner transaction holds admission', async () => {
    const openingId = await a.gate.open(envelope, operator);
    await sent();
    let revoke!: Promise<boolean>;
    let started!: () => void;
    const attempt = new Promise<void>(resolve => { started = resolve; });
    const model = { model: b.db.$extends({ query: { oursHostedAdmission: {
      updateMany({ args, query }) { started(); return query(args); },
    } } }) } as never;
    const gate = new TrialChannelRepository(model, model).hostedAdmission();
    const nested = a.orgs.createOrgAndUser.bind(a.orgs);
    vi.spyOn(a.orgs, 'createOrgAndUser').mockImplementationOnce(async (...args) => {
      revoke = gate.close(openingId, operator);
      await attempt;
      return nested(...args);
    });
    expect(await complete()).toEqual({ created: true });
    expect(await revoke).toBe(false);
    expect((await state()).outcome).toBe('consumed');
    expect(await a.db.oursAdmissionEvent.count({ where: { action: 'revoked' } })).toBe(0);
  });

  it.each(['audit', 'expiry', 'membership', 'marker'])('rolls back all creation on %s failure but keeps both spends', async mode => {
    const openingId = await a.gate.open(envelope, operator);
    await sent();
    let reached = false;
    const model = { model: a.db.$extends({ query: {
      oursAdmissionEvent: {
        async create({ args, query }) {
          const result = await query(args);
          if (args.data.action === 'consumed') {
            reached = true;
            if (mode === 'expiry') vi.spyOn(Date, 'now').mockReturnValue(+envelope.deadline);
            if (mode === 'audit') throw new Error('lost audit');
          }
          return result;
        },
      },
      oursUsageCounter: {
        async create({ args, query }) {
          if (mode === 'marker' && args.data.metric === 'schedulerTrialSignups') {
            reached = true;
            throw new Error('marker failed');
          }
          return query(args);
        },
      },
      organization: {
        async create({ args, query }) {
          if (mode === 'membership') {
            reached = true;
            const data = args.data.users!.create as Prisma.UserOrganizationCreateWithoutOrganizationInput;
            data.disabled = true;
          }
          return query(args);
        },
      },
    } }) } as never;
    const worker = new TrialSignupService(a.trials, f.auth, f.users as never, a.orgs, f.mail,
      a.plans, new TrialChannelRepository(model, model));
    await expect(worker.complete(Object.assign(new TrialCompleteDto(), {
      email: f.email, password: f.password, company: 'Fictional business', code: f.codeFor(),
    }), ip, 'test')).rejects.toThrow(ServiceUnavailableException);
    expect(reached).toBe(true);
    await noCreation();
    expect(await usage()).toEqual({ trialCodeAttempts: 8, trialWorkspaces: 2 });
    expect(await a.db.oursAdmissionEvent.count({ where: { action: 'consumed' } })).toBe(0);
    expect((await state()).outcome).toBe(mode === 'expiry' ? 'expired' : null);
    expect(await b.controller.admission()).toEqual({ open: false });
    if (mode !== 'expiry') expect(await b.gate.close(openingId, operator)).toBe(true);
    await expect(complete()).rejects.toThrow(ForbiddenException);
  });
});
