// Exercise real Nest validation, auth, notification and nested-create code.
// No network, database, provider, signing key or saved credentials.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import type { Request } from 'express';
import type { User } from '@prisma/client';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { AuthMiddleware } from '@gitroom/backend/services/auth/auth.middleware';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { NewsletterService } from '@gitroom/nestjs-libraries/newsletter/newsletter.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { OwnerEmailDto, OwnerRegistrationDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import { OwnerInviteRepository } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { ownerActivation } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { TrialChannelRepository } from '@gitroom/nestjs-libraries/ours/trial-channels/trial.channel.repository';
import { OwnerInviteService } from './owner.invite.service';
import { OwnerInviteAdminController, OwnerRegistrationController } from './owner.invite.controller';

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
const address = () => randomUUID() + '@example.invalid';
const admin = { isSuperAdmin: true } as User;
const pipe = new ValidationPipe({ transform: true });
// A same-site POST, as upstream's session middleware (v2.30.0) checks the method, path and origin.
const request = (body: object, extra = {}) => ({
  body, is: () => true, headers: { origin }, cookies: {}, query: {}, method: 'POST', originalUrl: '/ours/owner-invites', ...extra,
}) as unknown as Request;

function setup() {
  // Model one Redis command as one atomic step, with a controllable expiry.
  let slot: string | undefined;
  redis.set.mockImplementation(async (_key, value) => {
    if (slot) return null;
    slot = value;
    return 'OK';
  });
  redis.eval.mockImplementation(async (_script, _count, _key, value) => {
    if (!slot || slot === 'spent' || (value && slot !== value)) return 0;
    slot = value ? 'spent' : undefined;
    return 1;
  });
  const email = address();
  const password = randomUUID();
  const sendEmail = vi.fn().mockResolvedValue({ accepted: [email] });
  const mail: EmailService = Object.assign(Object.create(EmailService.prototype), {
    emailService: { name: 'nodemailer', validateEnvKeys: ['EMAIL_HOST'], sendEmail },
  });
  let account: User;
  const users = {
    getUserByEmail: vi.fn(async () => account && { ...account }),
    getUserById: vi.fn(async () => account && { ...account }),
    activateUser: vi.fn(async () => { account.activated = true; }),
  };
  const create = vi.fn(async ({ data }) => {
    account = { id: 'owner', ...data.users.create.user.create };
    return { id: 'new', users: [{ user: { ...account } }] };
  });
  const count = vi.fn(async () => 1);
  const repository = new OrganizationRepository(
    { model: { organization: { create, count } } } as any, null, null, null
  );
  const organisations = new OrganizationService(repository, { hasEmailProvider: () => mail.hasProvider() } as any);
  const join = vi.spyOn(organisations, 'addUserToOrg');
  const auth = new AuthService(users as any, organisations, mail, null, { lead: async () => {} } as any, null,
    { hold: async (_user: string, session: string) => session } as any);
  // Only the transaction's own create: outside it, a failed write leaves an owner behind.
  const createInTx = vi.fn((args: Parameters<typeof create>[0]) => create(args));
  const recordSignup = vi.fn(async () => ({ id: 'signup' }));
  const billing = vi.fn(async () => ({ id: 'billing' }));
  const channels = new TrialChannelRepository(null!, { model: {
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => {
      try {
        return await run({
          organization: { create: createInTx, update: async ({ where }: { where: { id: string } }) => ({ id: where.id }) },
          oursUsageCounter: { create: recordSignup },
          oursAutumnCustomer: { create: billing },
        });
      } catch (e) {
        account = undefined!; // rolled back
        throw e;
      }
    },
  } } as any);
  const service = new OwnerInviteService(new OwnerInviteRepository(), auth, users as any, repository, mail, channels);
  const control = new OwnerInviteAdminController(service);
  const owners = new OwnerRegistrationController(service);

  async function issue(recipient = email, user = admin, extra = {}) {
    const raw = { email: recipient };
    const dto = await pipe.transform(raw, { type: 'body', metatype: OwnerEmailDto });
    return control.issue(request(raw, extra), user, dto);
  }
  const revoke = async (user = admin, extra = {}) => control.revoke(request({}, extra), user);
  async function register(code: unknown, fields = {}, extra = {}) {
    const raw = { code, email, password, company: ' Test business ', ...fields };
    const dto = await pipe.transform(raw, { type: 'body', metatype: OwnerRegistrationDto });
    return owners.register(request(raw, extra), dto, 'local', 'test');
  }
  const login = () => auth.routeAuth('LOCAL', Object.assign(new LoginUserDto(), { email, password }), '', '');
  const signup = () => auth.routeAuth('LOCAL', Object.assign(new CreateOrgUserDto(), {
    email, password, provider: 'LOCAL', company: 'Normal registration',
  }), '', '');
  return { issue, revoke, register, login, signup, email, password, create, createInTx, recordSignup, billing, count, sendEmail,
    users, auth, mail, join, expire: () => { slot = undefined; } };
}

beforeEach(() => {
  vi.clearAllMocks();
  redis.status = 'ready';
  for (const [key, value] of Object.entries({
    OURS_OWNER_INVITE: 'true', DISABLE_REGISTRATION: 'true',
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

describe('invited workspace', () => {
  it.each([
    ['OURS_OWNER_INVITE', undefined], ['OURS_OWNER_INVITE', '1'],
    ['DISABLE_REGISTRATION', 'false'], ['EMAIL_FROM_NAME', ''], ['EMAIL_FROM_ADDRESS', ''],
    ['EMAIL_HOST', ''], ['REDIS_URL', ''], ['NOT_SECURED', 'true'], ['POSTIZ_GENERIC_OAUTH', 'true'],
    ['POSTIZ_OAUTH_CLIENT_ID', 'configured'],
  ])('fails closed without the prerequisites (%s)', async (key, value) => {
    vi.stubEnv(key, value);
    const f = setup();
    await expect(f.issue()).rejects.toThrow();
    await expect(f.register('0'.repeat(64))).rejects.toThrow();
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.eval).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
  });

  it('requires an email provider, closed bootstrap and a new local account', async () => {
    const f = setup();
    vi.spyOn(f.mail, 'hasProvider').mockReturnValueOnce(false);
    await expect(f.issue()).rejects.toThrow();
    f.count.mockResolvedValueOnce(0);
    await expect(f.issue()).rejects.toThrow();
    f.users.getUserByEmail.mockResolvedValueOnce({ id: 'existing' } as User);
    await expect(f.issue()).rejects.toThrow();
    expect(redis.set).not.toHaveBeenCalled();
    const { code } = await f.issue();
    f.users.getUserByEmail.mockResolvedValueOnce({ id: 'race' } as User);
    await expect(f.register(code)).rejects.toThrow();
    expect(f.create).not.toHaveBeenCalled();
  });

  it('refuses organisation owners, impersonation and cross-origin operations', async () => {
    const f = setup();
    for (const [user, extra] of [
      [undefined, { cookies: { impersonate: 'other' } }],
      [admin, { headers: { origin, impersonate: 'other' } }],
      [{ role: 'SUPERADMIN', isSuperAdmin: false } as any, {}],
      [null, {}],
    ] as const) {
      await expect(f.issue(f.email, user, extra)).rejects.toThrow(ForbiddenException);
      await expect(f.revoke(user, extra)).rejects.toThrow(ForbiddenException);
    }
    await expect(f.issue(f.email, admin, { headers: { origin: 'other' } })).rejects.toThrow();
    await expect(f.revoke(admin, { is: () => false })).rejects.toThrow();
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('requires a session and uses the middleware database privilege even if a token says admin', async () => {
    const f = setup();
    const middleware = new AuthMiddleware({
      getOrgsByUserId: async () => [{ id: 'own', apiKey: true, users: [{ role: 'SUPERADMIN' }] }],
    } as any, {
      getUserById: async () => ({ id: 'user', activated: true, isSuperAdmin: false }),
    } as any);
    const next = vi.fn();
    await expect(middleware.use(request({}), null, next)).rejects.toThrow();
    expect(next).not.toHaveBeenCalled();
    vi.mocked(AuthChecker.verifyJWT).mockReturnValue({ id: 'user', isSuperAdmin: true });
    const req = request({}, { cookies: { auth: 'mock' } }) as Request & { user: User };
    await middleware.use(req, null, next);
    expect(next).toHaveBeenCalledOnce();
    await expect(f.issue(f.email, req.user)).rejects.toThrow(ForbiddenException);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('creates one inactive LOCAL owner, sends only verification and activates through upstream auth', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const f = setup();
    const { code } = await f.issue('  ' + f.email.toUpperCase() + ' ');
    expect(/^[a-f0-9]{64}$/.test(code)).toBe(true);
    expect(f.sendEmail).not.toHaveBeenCalled();
    await expect(f.register(code, { email: ' ' + f.email + ' ' })).resolves.toEqual({ activate: true });
    expect(f.join).not.toHaveBeenCalled();
    const data = f.create.mock.calls[0][0].data;
    expect(data.name).toBe('Test business');
    expect(data.users.create.role).toBe('SUPERADMIN');
    expect(data.users.create.user.create).toMatchObject({ providerName: 'LOCAL', activated: false, password: 'hashed' });
    expect(data.users.create.user.create.email === f.email).toBe(true);
    expect(data.users.create.user.create.isSuperAdmin).toBeUndefined();
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    expect(f.sendEmail.mock.calls[0][0] === f.email).toBe(true);
    expect(log).not.toHaveBeenCalled();
    expect(redis.set.mock.calls[0].slice(2)).toEqual(['EX', 86400, 'NX']);
    const [claims] = vi.mocked(AuthChecker.signJWT).mock.calls[0];
    expect(claims).toMatchObject({ activated: false, id: 'owner' });
    const stored = JSON.stringify([redis.set.mock.calls, redis.eval.mock.calls, claims, f.sendEmail.mock.calls[0][2]]);
    expect([code, f.email, f.password].some(value => stored.includes(value))).toBe(false);
    await expect(f.login()).rejects.toThrow('not activated');
    vi.stubEnv('OURS_OWNER_INVITE', undefined);
    vi.mocked(AuthChecker.verifyJWT).mockReturnValue(claims);
    await expect(f.auth.activate('mock', '')).resolves.toBeTruthy();
    expect(f.users.activateUser).toHaveBeenCalledWith('owner');
    expect(NewsletterService.register).not.toHaveBeenCalled();
    await expect(f.auth.activate('mock', '')).resolves.toBe(false);
    await expect(f.login()).resolves.toMatchObject({ addedOrg: false });
  });

  // OURS (2026-12-23): without the row, an invited owner could connect X.
  it.each(['stripe', 'autumn'])('gives the new workspace the channels of a public sign-up (billing %s)', async (mode) => {
    vi.stubEnv('OURS_BILLING_MODE', mode);
    const f = setup();
    await f.register((await f.issue()).code);
    expect(f.createInTx).toHaveBeenCalledTimes(1);
    expect(f.recordSignup.mock.calls).toEqual([[{
      data: { organizationId: 'new', period: 'lifetime', metric: 'publicTrialSignups', used: 1 }, select: { id: true },
    }]]);
    // The address isn't verified yet, so nothing is queued for Autumn.
    expect(f.billing).not.toHaveBeenCalled();
  });

  it('creates no owner when the channel limit cannot be recorded', async () => {
    const f = setup();
    f.recordSignup.mockRejectedValueOnce(new Error());
    await expect(f.register((await f.issue()).code)).rejects.toThrow(BadRequestException);
    expect(f.createInTx).toHaveBeenCalledTimes(1);
    expect(f.sendEmail).not.toHaveBeenCalled();
    await expect(f.login()).rejects.toThrow('Invalid user name or password');
  });

  // OURS (2026-12-15): two logins in one JWT timestamp must still invalidate old consent.
  it('gives consecutive sign-ins distinct session claims within the same second', async () => {
    const f = setup();
    vi.useFakeTimers();
    vi.stubEnv('OURS_MCP_CONNECTOR', 'true');
    f.users.getUserByEmail.mockImplementation(async () => ({ id: 'owner', activated: true } as User));
    await f.login();
    await f.login();
    vi.stubEnv('OURS_MCP_CONNECTOR', 'false');
    await f.login();
    const [first, second, ordinary] = vi.mocked(AuthChecker.signJWT).mock.calls;
    expect(first[0]).not.toEqual(second[0]);
    expect(ordinary[0]).not.toHaveProperty('jti');
  });

  it('binds a private link to this installation as well as the account and address', () => {
    const user = { id: 'owner', email: address() };
    ownerActivation(user);
    vi.stubEnv('JWT_SECRET', randomUUID());
    ownerActivation(user);
    const [first, second] = vi.mocked(AuthChecker.signJWT).mock.calls;
    expect(first[0]).not.toEqual(second[0]);
  });

  it('refuses a link whose address now belongs to another account', async () => {
    const f = setup();
    vi.mocked(AuthChecker.verifyJWT).mockReturnValueOnce({ id: 'original', email: f.email, activated: false });
    f.users.getUserByEmail.mockResolvedValueOnce({ id: 'other', email: f.email, activated: false } as User);
    await expect(f.auth.activate('mismatch', '')).resolves.toBe(false);
    expect(f.users.activateUser).not.toHaveBeenCalled();
    expect(AuthChecker.signJWT).not.toHaveBeenCalled();
  });

  it('rejects an expired verification link without activating or logging in', async () => {
    const f = setup();
    vi.mocked(AuthChecker.verifyJWT).mockImplementationOnce(() => { throw new Error('expired'); });
    await expect(f.auth.activate('expired', '')).resolves.toBe(false);
    expect(f.users.activateUser).not.toHaveBeenCalled();
    expect(AuthChecker.signJWT).not.toHaveBeenCalled();
  });

  it('leaves the standard activation path alone for ordinary links', async () => {
    const f = setup();
    vi.stubEnv('OURS_OWNER_INVITE', undefined);
    vi.mocked(AuthChecker.verifyJWT).mockReturnValueOnce({ id: 'ordinary', email: f.email, activated: false });
    f.users.getUserByEmail.mockResolvedValueOnce({ id: 'ordinary', email: f.email, activated: false } as User);
    f.users.activateUser.mockResolvedValueOnce(undefined);
    await expect(f.auth.activate('ordinary', '')).resolves.toMatchObject({ jwt: expect.any(String), joined: false });
    expect(f.users.activateUser).toHaveBeenCalledWith('ordinary');
    expect(NewsletterService.register).toHaveBeenCalledTimes(1);
    // OURS (2026-12-22): signed up from a team invitation, so not a new owner
    vi.mocked(AuthChecker.verifyJWT).mockReturnValueOnce({ id: 'member', email: f.email, activated: false });
    f.users.getUserByEmail.mockResolvedValueOnce({ id: 'member', email: f.email, activated: false, inviteId: 'invite' } as User);
    f.users.activateUser.mockResolvedValueOnce(undefined);
    await expect(f.auth.activate('member', '')).resolves.toMatchObject({ joined: true });
  });

  it('checks the exact address and code, expiry, revocation and one outstanding invitation', async () => {
    const f = setup();
    const { code } = await f.issue();
    await expect(f.issue()).rejects.toThrow();
    await expect(f.register(code, { email: address() })).rejects.toThrow();
    await expect(f.register('0'.repeat(64))).rejects.toThrow();
    await expect(f.revoke()).resolves.toEqual({ revoked: true });
    await expect(f.register(code)).rejects.toThrow();
    const replacement = await f.issue();
    expect(replacement.code === code).toBe(false);
    f.expire();
    await expect(f.register(replacement.code)).rejects.toThrow();
    expect(f.create).not.toHaveBeenCalled();
  });

  it('invalidates a verification link after an address change', async () => {
    const f = setup();
    await f.register((await f.issue()).code);
    vi.mocked(AuthChecker.verifyJWT).mockReturnValue(vi.mocked(AuthChecker.signJWT).mock.calls[0][0]);
    f.users.getUserById.mockResolvedValueOnce({ id: 'owner', email: address(), providerName: 'LOCAL', activated: false } as User);
    await expect(f.auth.activate('mock', '')).resolves.toBe(false);
    expect(f.users.activateUser).not.toHaveBeenCalled();
  });

  it('does not create an account on a late Redis reply', async () => {
    const f = setup();
    const { code } = await f.issue();
    vi.useFakeTimers();
    redis.eval.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(1), 5000)));
    const refused = expect(f.register(code)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5100);
    await refused;
    expect(f.create).not.toHaveBeenCalled();
  });

  it('one concurrent redemption wins, replay and later revocation cannot reset the slot', async () => {
    const f = setup();
    const { code } = await f.issue();
    const attempts = await Promise.allSettled([f.register(code), f.register(code)]);
    expect(attempts.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    await expect(f.register(code)).rejects.toThrow();
    await expect(f.revoke()).resolves.toEqual({ revoked: false });
    expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
  });

  it('rejects team inputs, stale selections, signed-in sessions and invalid DTOs before spending', async () => {
    const f = setup();
    const { code } = await f.issue();
    for (const extra of [
      { cookies: { org: 'team' } }, { cookies: { showorg: 'other' } }, { cookies: { auth: 'session' } },
      { headers: { origin, org: 'team' } }, { query: { org: 'team' } },
    ]) await expect(f.register(code, {}, extra)).rejects.toThrow(BadRequestException);
    for (const fields of [
      { code: undefined }, { code: 'x'.repeat(64) }, { code: [code] }, { code: code.slice(1) },
      { email: 'bad' }, { password: 'x' }, { password: 'x'.repeat(65) }, { company: '   ' },
      { orgId: 'team' }, { role: 'ADMIN' }, { provider: 'GENERIC', providerToken: 'x' },
    ]) await expect(f.register(code, fields)).rejects.toThrow(BadRequestException);
    expect(redis.eval).not.toHaveBeenCalled();
    await expect(f.register(code)).resolves.toEqual({ activate: true });
    expect(f.join).not.toHaveBeenCalled();
  });

  it('has no mock/offline/error fallback, and never restores a code on ambiguous failure', async () => {
    const f = setup();
    redis.status = 'reconnecting';
    await expect(f.issue()).rejects.toThrow();
    redis.status = 'ready';
    const { code } = await f.issue();
    redis.eval.mockRejectedValueOnce(new Error());
    await expect(f.register(code)).rejects.toThrow();
    expect(f.create).not.toHaveBeenCalled();
    f.create.mockRejectedValueOnce(new Error());
    await expect(f.register(code)).rejects.toThrow(BadRequestException);
    await expect(f.register(code)).rejects.toThrow();
    expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it('keeps provider errors private and never activates on email failure', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = setup();
    f.sendEmail.mockRejectedValue(new Error(f.email));
    await f.register((await f.issue()).code);
    expect(f.sendEmail).toHaveBeenCalledTimes(3);
    expect(log).not.toHaveBeenCalled();
    expect(warn.mock.calls).toEqual([['Private email delivery failed after 3 attempts.']]);
    await expect(f.login()).rejects.toThrow('not activated');
  });

  it('leaves ordinary closed registration and open local signup unchanged', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const f = setup();
    await expect(f.signup()).rejects.toThrow('Registration is disabled');
    vi.stubEnv('OURS_OWNER_INVITE', undefined);
    await expect(f.signup()).rejects.toThrow('Registration is disabled');
    vi.stubEnv('DISABLE_REGISTRATION', 'false');
    await expect(f.signup()).resolves.toMatchObject({ addedOrg: false });
    await expect(f.login()).rejects.toThrow('not activated');
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.eval).not.toHaveBeenCalled();
  });
});
