// OURS (2026-12-24): who the invitation routes act for, and when joining
// chooses the business to open. The service is in team.invite.service.spec.ts.
import 'reflect-metadata';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@gitroom/nestjs-libraries/ours/team/team.invite.service', () => ({ TeamInviteService: class {} }));
vi.mock('@gitroom/backend/ours/trial-signup/trial.signup.controller', () => ({ trialSourceOf: (_: unknown, ip: string) => ip }));

import { JoinTeamController, TeamInvitesController } from './team.invite.controller';

const origin = 'https://app.example.invalid';
const service = {
  overview: vi.fn(async () => ({ included: true })), invite: vi.fn(), withdraw: vi.fn(),
  open: vi.fn(async () => ({ state: 'gone' })), accept: vi.fn(),
};
const team = new TeamInvitesController(service as never);
const join = new JoinTeamController(service as never);
const org = (role?: string) => ({ id: 'org', users: role ? [{ role }] : [] }) as never;
const user = { id: 'u1', email: 'owner@example.test' } as never;
const req = (extra = {}) => ({
  is: () => true, headers: { origin }, query: {}, body: { token: 't' }, cookies: {}, ...extra,
}) as never;

beforeEach(() => {
  vi.stubEnv('FRONTEND_URL', origin);
  vi.stubEnv('NOT_SECURED', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('takes the business and the role from the session', async () => {
  const me = { id: 'u1', email: 'owner@example.test', role: 'ADMIN' };
  const body = { email: 'new@example.test', role: 'USER', organizationId: 'org' } as never;
  expect(await team.overview(org('ADMIN'), user)).toEqual({ organizationId: 'org', included: true });
  team.invite(org('ADMIN'), user, body);
  expect(service.invite).toHaveBeenCalledWith('org', me, body);
  team.withdraw(org('ADMIN'), user, 'i1');
  expect(service.withdraw).toHaveBeenCalledWith('org', me, 'i1');
  expect(() => team.invite(org(), user, body)).toThrow(UnauthorizedException);
});

it('answers only our own page', async () => {
  for (const extra of [{ headers: { origin: 'https://other.example.invalid' } }, { headers: {} }, { is: () => false }, { query: { a: '1' } }, { body: { token: 't', userId: 'u' } }]) {
    expect(() => join.open(req(extra), { token: 't' })).toThrow(BadRequestException);
    await expect(join.accept(req(extra), {} as never, { token: 't' }, '192.0.2.1', 'test')).rejects.toThrow(BadRequestException);
  }
  expect(service.open).not.toHaveBeenCalled();
  expect(service.accept).not.toHaveBeenCalled();
  await join.open(req({ cookies: { auth: 'session' } }), { token: 't' });
  expect(service.open).toHaveBeenCalledWith('t', 'session');
});

it('opens the business they joined, unless someone else is signed in', async () => {
  const answer = async (result: object) => {
    service.accept.mockResolvedValueOnce(result);
    const response = { cookie: vi.fn(), header: vi.fn() };
    const body = await join.accept(req(), response as never, { token: 't' }, '192.0.2.1', 'test');
    return { body, cookie: response.cookie };
  };
  const joined = await answer({ state: 'joined', organizationId: 'org', signedIn: false, signedInAs: null });
  expect(joined.body).toEqual({ state: 'joined', signedIn: false, signedInAs: null });
  expect(joined.cookie).toHaveBeenCalledWith('showorg', 'org', expect.objectContaining({ httpOnly: true, secure: true }));
  expect((await answer({ state: 'joined', organizationId: 'org', signedIn: false, signedInAs: 'other@example.test' })).cookie).not.toHaveBeenCalled();
  expect((await answer({ state: 'gone' })).cookie).not.toHaveBeenCalled();
});
