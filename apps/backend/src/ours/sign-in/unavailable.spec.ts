// OURS: signing in, registering and reading a session while the database is
// away, and what registering says. Upstream's real AuthController,
// AuthService and AuthMiddleware; no network, database or signing key.
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';

vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({ OrganizationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/attribution/attribution.service', () => ({ AttributionService: class {} }));
vi.mock('@gitroom/nestjs-libraries/track/track.service', () => ({ TrackService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/social/farcaster.provider', () => ({ FarcasterProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/chat/mastra.service', () => ({ MastraService: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('@gitroom/nestjs-libraries/sentry/initialize.sentry', () => ({ setSentryUserContext: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/newsletter/newsletter.service', () => ({ NewsletterService: { register: vi.fn() } }));
vi.mock('@gitroom/nestjs-libraries/emails/node.mailer.provider', () => ({ NodeMailerProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/emails/resend.provider', () => ({ ResendProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/emails/ses.provider', () => ({ SesProvider: class {} }));

import { AuthController } from '@gitroom/backend/api/routes/auth.controller';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { AuthMiddleware } from '@gitroom/backend/services/auth/auth.middleware';
import { PublicAuthMiddleware } from '@gitroom/backend/services/auth/public.auth.middleware';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { HttpForbiddenException } from '@gitroom/nestjs-libraries/services/exception.filter';
import { LOGIN_UNAVAILABLE } from '@gitroom/nestjs-libraries/ours/sign-in/unavailable';

const clientVersion = 'test';
const away = [
  new Prisma.PrismaClientInitializationError("Can't reach the database", clientVersion),
  new Prisma.PrismaClientKnownRequestError('Server has closed the connection.', { code: 'P1017', clientVersion }),
  new Prisma.PrismaClientUnknownRequestError('Connection terminated', { clientVersion }),
  new Prisma.PrismaClientRustPanicError('panicked', clientVersion),
];
const address = 'owner@example.invalid';

const answer = () => {
  const res = {
    cookie: vi.fn(), header: vi.fn(), json: vi.fn(), send: vi.fn(),
    status: vi.fn().mockReturnThis(), type: vi.fn().mockReturnThis(),
  };
  return res as typeof res & any;
};
const request = (extra = {}) => ({ cookies: {}, headers: {}, method: 'GET', ...extra }) as unknown as Request;

const setup = (getUserByEmail: () => Promise<unknown>) => {
  const auth = new AuthService(
    { getUserByEmail } as any, { getCount: async () => 3 } as any, {} as any, {} as any, {} as any, {} as any,
    { hold: async (_user: string, session: string) => session } as any
  );
  const controller = new AuthController(auth, {} as any, {} as any, {} as any);
  const fields = { email: address, password: 'Fictional-Pass-1', provider: 'LOCAL' };
  return {
    login: async () => {
      const res = answer();
      await controller.login(request(), Object.assign(new LoginUserDto(), fields), res, '', '');
      return res;
    },
    register: async () => {
      const res = answer();
      await controller.register(request(), Object.assign(new CreateOrgUserDto(), { ...fields, company: 'Example' }), res, '', '');
      return res;
    },
    resend: () => controller.resendActivation({ email: address }),
  };
};

beforeEach(() => {
  vi.stubEnv('FRONTEND_URL', 'https://app.example.invalid');
  vi.stubEnv('DISABLE_REGISTRATION', 'true');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('signing in while something of ours is away', () => {
  const others = [new TypeError('fetch failed'), Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })];

  it.each([...away, ...others])('says it is not available on "$message"', async (error) => {
    const { login, register, resend } = setup(async () => { throw error; });
    for (const res of [await login(), await register()]) {
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.send).toHaveBeenCalledWith(LOGIN_UNAVAILABLE);
      expect(res.cookie).not.toHaveBeenCalled();
    }
    expect(await resend()).toEqual({ success: false, message: LOGIN_UNAVAILABLE });
  });

  it('still says what upstream wrote for the visitor', async () => {
    expect((await setup(async () => null).login()).send).toHaveBeenCalledWith('Invalid user name or password');
  });
});

describe('registering', () => {
  it('answers that registration is disabled while it is closed', async () => {
    for (const user of [null, { id: 'someone' }]) {
      const res = await setup(async () => user).register();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.send).toHaveBeenCalledWith('Registration is disabled');
    }
  });

  it('still says an address is taken while registration is open', async () => {
    vi.stubEnv('DISABLE_REGISTRATION', '');
    expect((await setup(async () => ({ id: 'someone' })).register()).send).toHaveBeenCalledWith('Email already exists');
  });
});

describe('reading a session', () => {
  const session = (getUserById: () => Promise<unknown>, orgs: unknown[] = []) => {
    vi.spyOn(AuthChecker, 'verifyJWT').mockReturnValue({ id: 'user' } as any);
    const res = answer();
    const next = vi.fn();
    const run = new AuthMiddleware({ getOrgsByUserId: async () => orgs } as any, { getUserById } as any).use(request({ cookies: { auth: 'session' } }), res, next);
    return { run, res, next };
  };

  it.each(away)('refuses the request but keeps the session on "$message"', async (error) => {
    const { run, res, next } = session(async () => { throw error; });
    await run;
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.send).toHaveBeenCalledWith();
    expect(res.cookie).not.toHaveBeenCalled();
    expect(res.header).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it.each([['removed from', []], ['paused in', [{ users: [{ disabled: true }] }]]])(
    'signs out someone %s their only business, and says so while invitations are on', async (_how, orgs) => {
      const member = async () => ({ id: 'user', activated: true });
      vi.stubEnv('OURS_TEAM_INVITES', '');
      await expect(session(member, orgs).run).rejects.toThrow(HttpForbiddenException);
      vi.stubEnv('OURS_TEAM_INVITES', 'true');
      const { run, res, next } = session(member, orgs);
      await run;
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ noBusiness: true });
      expect(res.header).toHaveBeenCalledWith('logout', 'true');
      expect(res.cookie).toHaveBeenCalledWith('auth', '', expect.anything());
      expect(next).not.toHaveBeenCalled();
    });

  it('still signs out someone whose account is gone, and anyone it cannot make sense of', async () => {
    for (const user of [async () => null, async () => { throw new TypeError('unexpected'); }]) {
      const { run, next } = session(user);
      await expect(run).rejects.toThrow(HttpForbiddenException);
      expect(next).not.toHaveBeenCalled();
    }
  });
});

describe('checking a public API key', () => {
  const key = async (getOrgByApiKey: () => Promise<unknown>) => {
    const res = answer();
    const next = vi.fn();
    const run = new PublicAuthMiddleware({ getOrgByApiKey } as any, {} as any)
      .use(request({ headers: { authorization: 'fictional-key' } }), res, next);
    await run;
    expect(next).not.toHaveBeenCalled();
    return res;
  };

  it.each(away)('refuses the request but not the key on "$message"', async (error) => {
    const res = await key(async () => { throw error; });
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.send).toHaveBeenCalledWith();
  });

  it('still refuses a key it does not know, and anything it cannot make sense of', async () => {
    expect((await key(async () => null)).status).toHaveBeenCalledWith(401);
    await expect(key(async () => { throw new TypeError('unexpected'); })).rejects.toThrow(HttpForbiddenException);
  });
});
