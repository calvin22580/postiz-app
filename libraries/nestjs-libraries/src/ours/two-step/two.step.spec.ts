// OURS (2026-12-27): two-step login from the password to the session, with
// the real service, repository, controllers, encryption and authenticator
// codes. Only the database, Redis and the mail server are stand-ins.
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { TOTP, Secret } from 'otpauth';

const redis = vi.hoisted(() => ({
  status: 'ready',
  values: new Map<string, string>(),
  set: vi.fn(), get: vi.fn(), del: vi.fn(), eval: vi.fn(),
}));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({ PrismaRepository: class {}, PrismaTransaction: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({ OrganizationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/attribution/attribution.service', () => ({ AttributionService: class {} }));
vi.mock('@gitroom/nestjs-libraries/track/track.service', () => ({ TrackService: class {} }));
vi.mock('@gitroom/nestjs-libraries/newsletter/newsletter.service', () => ({ NewsletterService: { register: vi.fn() } }));
vi.mock('@gitroom/nestjs-libraries/integrations/social/farcaster.provider', () => ({ FarcasterProvider: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('@gitroom/backend/ours/trial-signup/trial.signup.controller', () => ({ trialSourceOf: () => 'network' }));

import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { TwoStepController, TwoStepSignInController } from '@gitroom/backend/ours/two.step.controller';
import { AuthController } from '@gitroom/backend/api/routes/auth.controller';
import { AuthService as SignInService } from '@gitroom/backend/services/auth/auth.service';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { DAY_MS } from './two.step';
import { TwoStepNeeded } from './two.step.needed';
import { TwoStepRepository } from './two.step.repository';
import { TwoStepService } from './two.step.service';

type Row = { userId: string; secret: string; lastStep: number; recoveryCodes: string[]; offAt: Date | null };
const START = new Date('2026-12-27T12:00:00Z');
const PASSWORD = 'Fictional-Pass-1';
const EMAIL = 'owner@example.invalid';

const setup = () => {
  const rows = new Map<string, Row>();
  const user = {
    id: 'u1', email: EMAIL, password: AuthService.hashPassword(PASSWORD), providerName: 'LOCAL', sessionsValidAfter: null as Date | null,
  };
  const matches = (row: Row | undefined, where: any) =>
    !!row && (!where.lastStep || row.lastStep < where.lastStep.lt) && (!where.offAt || +row.offAt! === +where.offAt) &&
    (!where.recoveryCodes || JSON.stringify(row.recoveryCodes) === JSON.stringify(where.recoveryCodes.equals));
  const twoStep = {
    findUnique: vi.fn(async ({ where }: any) => (rows.has(where.userId) ? { ...rows.get(where.userId)! } : null)),
    create: vi.fn(async ({ data }: any) => { rows.set(data.userId, { offAt: null, ...data }); }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      const row = rows.get(where.userId);
      if (!matches(row, where)) return { count: 0 };
      Object.assign(row!, data);
      return { count: 1 };
    }),
    deleteMany: vi.fn(async ({ where }: any) => (matches(rows.get(where.userId), where) ? { count: +rows.delete(where.userId) } : { count: 0 })),
  };
  const users = {
    findFirst: vi.fn(async ({ where }: any) => (where.id === user.id ? { ...user } : null)),
    update: vi.fn(async ({ data }: any) => Object.assign(user, data)),
  };
  const repository = new TwoStepRepository(
    { model: { oursTwoStep: twoStep } } as never, { model: { user: users } } as never,
    { model: { $transaction: (all: Promise<unknown>[]) => Promise.all(all) } } as never
  );
  const mail = { hasProvider: () => true, sendEmailSync: vi.fn(async (..._args: unknown[]) => true) };
  const limits = { allow: vi.fn(async () => true), signedIn: vi.fn(async (): Promise<void> => undefined) };
  const service = new TwoStepService(repository, new EncryptionService(), limits as never, mail as never);
  const session = () => AuthService.signJWT({ id: 'u1', email: EMAIL }, { expiresIn: '365d' });
  // what signing in with the right password answers
  const ask = async () => {
    const answer = await service.hold('u1', session()).catch((err) => err);
    return answer instanceof TwoStepNeeded ? (answer.getResponse() as { ticket: string; offAt: Date | null; message: string }) : (answer as string);
  };
  const ticket = async () => ((await ask()) as { ticket: string }).ticket;
  let key = '';
  const code = (at = Date.now()) => new TOTP({ secret: Secret.fromBase32(key) }).generate({ timestamp: at });
  const turnOn = async () => {
    ({ key } = await service.start('u1', PASSWORD, 'network'));
    const result = await service.turnOn('u1', code(), session());
    later(60);
    mail.sendEmailSync.mockClear();
    return result;
  };
  const subjects = () => mail.sendEmailSync.mock.calls.map(([, subject]) => subject);
  return { rows, user, twoStep, mail, limits, service, session, ask, ticket, code, turnOn, subjects };
};

const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
const status = async (work: Promise<unknown>) => {
  const err = await work.then(() => null, (e) => e);
  return err instanceof HttpException ? err.getStatus() : err;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  vi.stubEnv('OURS_TWO_STEP', 'true');
  vi.stubEnv('JWT_SECRET', 'a test signing key');
  vi.stubEnv('ENCRYPTION_PROVIDER', 'local');
  vi.stubEnv('ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));
  vi.stubEnv('FRONTEND_URL', 'https://app.example.invalid');
  vi.stubEnv('NOT_SECURED', '');
  vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
  redis.status = 'ready';
  redis.values.clear();
  redis.set.mockImplementation(async (k: string, v: string) => { redis.values.set(k, v); return 'OK'; });
  redis.get.mockImplementation(async (k: string) => redis.values.get(k) ?? null);
  redis.del.mockImplementation(async (...keys: string[]) => keys.filter((k) => redis.values.delete(k)).length);
  // TRIAL_ATTEMPT: refused if any count is at its limit, else all go up
  redis.eval.mockImplementation(async (_script: string, n: number, ...rest: (string | number)[]) => {
    const keys = rest.slice(0, n) as string[];
    if (keys.some((k, i) => Number(redis.values.get(k) || 0) >= Number(rest[n + i]))) return 0;
    keys.forEach((k) => redis.values.set(k, String(Number(redis.values.get(k) || 0) + 1)));
    return 1;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('signing in', () => {
  it('changes nothing, and asks the database nothing, while it is switched off', async () => {
    const t = setup();
    await t.turnOn();
    vi.stubEnv('OURS_TWO_STEP', '');
    t.twoStep.findUnique.mockClear();
    expect(typeof (await t.ask())).toBe('string');
    expect(t.twoStep.findUnique).not.toHaveBeenCalled();
    expect(await t.service.status('u1')).toEqual({ available: false });
  });

  it('changes nothing for someone who has not turned it on', async () => {
    expect(typeof (await setup().ask())).toBe('string');
  });

  it('holds the session back until the code', async () => {
    const t = setup();
    await t.turnOn();
    const asked = (await t.ask()) as { ticket: string };
    expect(asked).toEqual({ twoStep: true, ticket: expect.stringMatching(/^[\w-]{43}$/), offAt: null, message: expect.any(String) });
    // the ticket is not a session, and Redis holds neither in the clear
    expect(() => AuthService.verifyJWT(asked.ticket)).toThrow();
    const stored = JSON.stringify([...redis.values]);
    expect(stored).not.toContain(asked.ticket);
    expect(stored).not.toContain('eyJ');
    const session = await t.service.signIn(asked.ticket, t.code());
    expect(AuthService.verifyJWT(session)).toMatchObject({ id: 'u1' });
  });

  it('takes a ticket and a code once each', async () => {
    const t = setup();
    await t.turnOn();
    const [first, second] = [await t.ticket(), await t.ticket()];
    const code = t.code();
    await t.service.signIn(first, code);
    expect(await status(t.service.signIn(first, t.code(Date.now() + 30_000)))).toBe(410);
    expect(await status(t.service.signIn(second, code))).toBe(400);
  });

  it('takes the code either side of now, and none further away', async () => {
    const t = setup();
    await t.turnOn();
    expect(await status(t.service.signIn(await t.ticket(), t.code(Date.now() - 60_000)))).toBe(400);
    expect(await status(t.service.signIn(await t.ticket(), t.code(Date.now() + 60_000)))).toBe(400);
    await t.service.signIn(await t.ticket(), t.code(Date.now() - 30_000));
    await t.service.signIn(await t.ticket(), t.code(Date.now() + 30_000));
  });

  it('takes a recovery code once, however it is typed, and says so by email', async () => {
    const t = setup();
    const { recoveryCodes } = await t.turnOn();
    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    for (const code of recoveryCodes) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(JSON.stringify([...t.rows])).not.toContain(recoveryCodes[0]);
    const typed = recoveryCodes[0].toLowerCase().replace('-', ' ').replace(/0/g, 'o').replace(/1/g, 'l');
    await t.service.signIn(await t.ticket(), typed);
    expect(await t.service.status('u1')).toMatchObject({ codesLeft: 9 });
    expect(t.subjects()).toEqual(['A recovery code was used']);
    expect(await status(t.service.signIn(await t.ticket(), recoveryCodes[0]))).toBe(400);
  });

  it('ends an earlier ticket when the password is reset, before it can do anything', async () => {
    const t = setup();
    const { recoveryCodes } = await t.turnOn();
    const ticket = await t.ticket();
    later(5);
    t.user.sessionsValidAfter = new Date();
    expect(await status(t.service.signIn(ticket, t.code()))).toBe(410);
    expect(await status(t.service.signIn(ticket, recoveryCodes[0]))).toBe(410);
    expect(await status(t.service.lost(ticket))).toBe(410);
    expect(t.rows.get('u1')).toMatchObject({ offAt: null, recoveryCodes: { length: 10 } });
    await t.service.signIn(await t.ticket(), t.code());
  });

  it('takes a recovery code when the tries for the app are used up', async () => {
    const t = setup();
    const { recoveryCodes } = await t.turnOn();
    for (let i = 0; i < 10; i++) await status(t.service.signIn(await t.ticket(), '000000'));
    expect(await status(t.service.signIn(await t.ticket(), t.code()))).toBe(429);
    await t.service.signIn(await t.ticket(), recoveryCodes[0]);
    await t.service.signIn(await t.ticket(), t.code());
  });

  it('ends a ticket after five wrong codes, and rests the account after ten', async () => {
    const t = setup();
    await t.turnOn();
    const ticket = await t.ticket();
    for (let i = 0; i < 5; i++) expect(await status(t.service.signIn(ticket, '000000'))).toBe(400);
    expect(await status(t.service.signIn(ticket, t.code()))).toBe(410);
    const next = await t.ticket();
    for (let i = 0; i < 5; i++) expect(await status(t.service.signIn(next, '000000'))).toBe(400);
    expect(await status(t.service.signIn(await t.ticket(), t.code()))).toBe(429);
    // a new password starts the counts again, so nobody can keep the owner out
    t.user.sessionsValidAfter = new Date();
    await t.service.signIn(await t.ticket(), t.code());
  });

  it('gives no session when Redis is away', async () => {
    const t = setup();
    await t.turnOn();
    const ticket = await t.ticket();
    redis.status = 'reconnecting';
    expect(await status(t.service.hold('u1', t.session()))).toBe(503);
    expect(await status(t.service.signIn(ticket, t.code()))).toBe(503);
  });

  it('keeps a session waiting only encrypted, and says when the app’s codes can’t be read', async () => {
    const t = setup();
    const { recoveryCodes } = await t.turnOn();
    // encrypted with a key we no longer have
    const row = t.rows.get('u1')!;
    row.secret = row.secret.replace(/.{12}$/, 'AAAAAAAAAAA=');
    expect(await status(t.service.signIn(await t.ticket(), '123456'))).toBe(503);
    await t.service.signIn(await t.ticket(), recoveryCodes[0]);
    vi.stubEnv('ENCRYPTION_READ_ONLY', 'true');
    expect(await status(t.service.hold('u1', t.session()))).toBe(503);
  });

  it('gives no session when the database is away', async () => {
    const t = setup();
    t.twoStep.findUnique.mockRejectedValue(new Error('database away'));
    await expect(t.service.hold('u1', t.session())).rejects.toThrow('database away');
  });
});

describe('a lost phone and no recovery codes', () => {
  it('emails first, and changes nothing when the email cannot be sent', async () => {
    const t = setup();
    await t.turnOn();
    t.mail.sendEmailSync.mockResolvedValueOnce(false);
    expect(await status(t.service.lost(await t.ticket()))).toBe(503);
    expect(t.rows.get('u1')!.offAt).toBeNull();
  });

  it('lets the password alone in after three days, for a week', async () => {
    const t = setup();
    await t.turnOn();
    const { offAt } = await t.service.lost(await t.ticket());
    expect(+offAt).toBe(Date.now() + 3 * DAY_MS);
    expect(t.mail.sendEmailSync.mock.calls[0][2]).toContain('30/12/2026');
    // asking again neither moves the day nor sends another email
    later(3600);
    expect((await t.service.lost(await t.ticket())).offAt).toEqual(offAt);
    expect(t.mail.sendEmailSync).toHaveBeenCalledTimes(1);
    vi.setSystemTime(+offAt - 1000);
    expect(await t.ask()).toMatchObject({ offAt });
    vi.setSystemTime(+offAt + 1000);
    expect(typeof (await t.ask())).toBe('string');
    expect(t.rows.size).toBe(0);
    expect(t.subjects()).toEqual(['Two-step login will be turned off', 'Two-step login is off']);
  });

  it('is over when nobody signs in within the week', async () => {
    const t = setup();
    await t.turnOn();
    await t.service.lost(await t.ticket());
    later(10 * 24 * 3600 + 1);
    expect(await t.ask()).toMatchObject({ offAt: null });
    expect(t.rows.size).toBe(1);
  });

  it.each([
    ['a new password', async (t: ReturnType<typeof setup>) => { t.user.sessionsValidAfter = new Date(); }],
    ['a code', async (t: ReturnType<typeof setup>) => { await t.service.signIn(await t.ticket(), t.code()); }],
    ['Keep it on', async (t: ReturnType<typeof setup>) => { await t.service.keep('u1'); }],
  ])('is stopped by %s', async (_name, stop) => {
    const t = setup();
    await t.turnOn();
    await t.service.lost(await t.ticket());
    later(3600);
    await stop(t);
    later(3 * 24 * 3600);
    expect(await t.ask()).toMatchObject({ offAt: null });
  });
});

describe('turning it on and off', () => {
  it('needs the password, then a code, and ends every other session', async () => {
    const t = setup();
    expect(await status(t.service.start('u1', 'not it', 'network'))).toBe(400);
    expect(await status(t.service.turnOn('u1', '123456', t.session()))).toBe(410);
    const { key, picture } = await t.service.start('u1', PASSWORD, 'network');
    expect(picture).toMatch(/^data:image\/png;base64,/);
    expect(await status(t.service.turnOn('u1', '000000', t.session()))).toBe(400);
    expect(t.rows.size).toBe(0);
    const old = t.session();
    later(5);
    const { session } = await t.service.turnOn('u1', new TOTP({ secret: Secret.fromBase32(key) }).generate(), old);
    expect(AuthService.issuedBefore(AuthService.verifyJWT(old), t.user.sessionsValidAfter)).toBe(true);
    expect(AuthService.issuedBefore(AuthService.verifyJWT(session), t.user.sessionsValidAfter)).toBe(false);
    expect(t.rows.get('u1')!.secret).not.toContain(key);
    expect(t.subjects()).toEqual(['Two-step login is on']);
    expect(await status(t.service.start('u1', PASSWORD, 'network'))).toBe(409);
  });

  it('counts password tries as tries to sign in', async () => {
    const t = setup();
    t.limits.allow.mockResolvedValue(false);
    expect(await status(t.service.start('u1', PASSWORD, 'network'))).toBe(429);
    expect(t.limits.allow).toHaveBeenCalledWith('network', EMAIL);
  });

  it('is not offered without encryption or a password', async () => {
    const t = setup();
    vi.stubEnv('ENCRYPTION_READ_ONLY', 'true');
    expect(await t.service.status('u1')).toEqual({ available: false });
    expect(await status(t.service.start('u1', PASSWORD, 'network'))).toBe(400);
    vi.stubEnv('ENCRYPTION_READ_ONLY', '');
    t.user.providerName = 'GOOGLE';
    expect(await t.service.status('u1')).toEqual({ available: false });
    expect(await status(t.service.start('u1', PASSWORD, 'network'))).toBe(400);
  });

  it('needs a code to turn off and for new recovery codes', async () => {
    const t = setup();
    const { recoveryCodes: old } = await t.turnOn();
    expect(await status(t.service.turnOff('u1', '000000'))).toBe(400);
    const { recoveryCodes } = await t.service.newCodes('u1', t.code());
    expect(await status(t.service.turnOff('u1', old[0]))).toBe(400);
    await t.service.turnOff('u1', recoveryCodes[0]);
    expect(t.rows.size).toBe(0);
    expect(typeof (await t.ask())).toBe('string');
  });
});

describe('the routes', () => {
  const answer = () => {
    const res = { cookie: vi.fn(), header: vi.fn(), json: vi.fn(), status: vi.fn().mockReturnThis() };
    return res as typeof res & any;
  };

  it('answer upstream’s own sign-in with 403, the ticket and no session', async () => {
    const t = setup();
    vi.stubEnv('NOT_SECURED', 'true');
    const auth = new SignInService(
      { getUserByEmail: async () => ({ ...t.user, activated: true }) } as any, {} as any, {} as any, {} as any, {} as any, {} as any, t.service
    );
    const login = async () => {
      const res = Object.assign(answer(), { type: vi.fn().mockReturnThis(), send: vi.fn() });
      const body = Object.assign(new LoginUserDto(), { email: EMAIL, password: PASSWORD, provider: 'LOCAL' });
      await new AuthController(auth, {} as any, {} as any, {} as any).login({ cookies: {}, headers: {} } as any, body, res, '', '');
      return res;
    };
    expect((await login()).cookie).toHaveBeenCalledWith('auth', expect.any(String), expect.anything());
    await t.turnOn();
    const res = await login();
    expect(res.status.mock.calls).toEqual([[403]]);
    expect(res.json).toHaveBeenCalledWith({ twoStep: true, ticket: expect.any(String), offAt: null, message: expect.any(String) });
    expect(res.cookie).not.toHaveBeenCalled();
    expect(res.header).not.toHaveBeenCalled();
    // the ticket then gives the session, in the header too for a server without https
    const signedIn = answer();
    await new TwoStepSignInController(t.service).signIn({ ticket: res.json.mock.calls[0][0].ticket, code: t.code() }, signedIn);
    expect(signedIn.header).toHaveBeenCalledWith('auth', expect.any(String));
  });

  it('set the session as upstream does once the code is right', async () => {
    const t = setup();
    await t.turnOn();
    const res = answer();
    const body = { ticket: await t.ticket(), code: t.code() };
    expect(await new TwoStepSignInController(t.service).signIn(body, res)).toEqual({ login: true });
    expect(res.cookie).toHaveBeenCalledWith('auth', expect.any(String), expect.objectContaining({ httpOnly: true, secure: true }));
    expect(res.header).toHaveBeenCalledWith('reload', 'true');
    expect(res.header).not.toHaveBeenCalledWith('auth', expect.anything());
  });

  it('let nobody change it while looking at the account as its owner', async () => {
    const t = setup();
    const controller = new TwoStepController(t.service);
    for (const req of [{ cookies: { impersonate: 'x' }, headers: {} }, { cookies: {}, headers: { impersonate: 'x' } }] as any[]) {
      const user = { id: 'u1' } as never;
      expect(await controller.status(req, user)).toEqual({ available: false });
      expect(() => controller.start(req, user, { password: PASSWORD })).toThrow(HttpException);
      expect(await status(controller.turnOn(req, user, { code: '1' }, answer()))).toBe(403);
      expect(await status(controller.turnOff(req, user, { code: '1' }))).toBe(403);
      expect(await status(controller.keep(req, user))).toBe(403);
      expect(() => controller.newCodes(req, user, { code: '1' })).toThrow(HttpException);
    }
  });
});
