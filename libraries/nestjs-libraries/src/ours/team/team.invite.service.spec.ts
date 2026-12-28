// OURS (2026-12-24): inviting and joining, on the real service with a store in
// memory. What only PostgreSQL can show is in team.invite.db.spec.ts.
import { HttpException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@gitroom/helpers/auth/auth.service';

vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.repository', () => ({ UsersRepository: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/email.service', () => ({ EmailService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/plan.service', () => ({ PlanService: class {} }));

import { InviteGone } from './team.invite.repository';
import { TeamInviteService } from './team.invite.service';
import type { TeamRole } from './team.invites';

const ORG = 'org-1';
const DAY = 86_400_000;
const PASSWORD = 'a long enough password';
type Person = { id: string; email: string; activated: boolean; sessionsValidAfter?: Date | null };
type Row = {
  id: string; organizationId: string; email: string | null; role: TeamRole; tokenHash: string;
  invitedBy: string; sentAt: Date; expiresAt: Date; acceptedBy?: string;
};

const setup = () => {
  const people: Person[] = ['owner', 'admin', 'helper'].map((id) => ({ id, email: `${id}@example.test`, activated: true }));
  const members = [
    { userId: 'owner', role: 'SUPERADMIN', disabled: false }, { userId: 'admin', role: 'ADMIN', disabled: false },
    { userId: 'helper', role: 'USER', disabled: false },
  ];
  const rows: Row[] = [];
  const plan = { status: 'active', row: { plan: 'team' }, plan: { key: 'team', teamMembers: true as boolean | undefined } };
  const sent: { to: string; subject: string; html: string }[] = [];
  const state = { attempts: true, mail: true };
  const full = (m: (typeof members)[number]) => ({ ...m, user: { email: people.find((p) => p.id === m.userId)!.email } });
  const repository = {
    attempt: vi.fn(async () => state.attempts),
    members: async () => members.map(full),
    business: async (id: string) => (id === ORG ? { id, name: 'Corner Café' } : null),
    waiting: async (organizationId: string) => rows.filter((r) => r.organizationId === organizationId && r.email && +r.expiresAt > Date.now()),
    save: vi.fn(async (organizationId: string, email: string, seen: { tokenHash: string } | undefined, invite: Omit<Row, 'id' | 'organizationId' | 'email'>) => {
      const row = rows.find((r) => r.organizationId === organizationId && r.email === email);
      if (row?.tokenHash !== seen?.tokenHash) return 'changed';
      if (row) Object.assign(row, invite);
      else rows.push({ id: `invite-${rows.length}`, organizationId, email, ...invite });
      return 'saved';
    }),
    withdraw: async (organizationId: string, { id, tokenHash }: { id: string; tokenHash: string }) => {
      const i = rows.findIndex((r) => r.organizationId === organizationId && r.id === id && r.tokenHash === tokenHash && r.email);
      return i >= 0 && !!rows.splice(i, 1);
    },
    byToken: async (tokenHash: string) => rows.find((r) => r.tokenHash === tokenHash) ?? null,
    member: async (_: string, userId: string) => {
      const found = members.find((m) => m.userId === userId && !m.disabled);
      return found ? full(found) : null;
    },
    accept: vi.fn(async (invite: { id: string; email: string }, joining: { userId?: string }) => {
      const row = rows.find((r) => r.id === invite.id && r.email)!;
      if (!row) throw new InviteGone();
      let userId = joining.userId;
      if (!userId) people.push({ id: (userId = 'new'), email: invite.email, activated: true });
      row.email = null;
      row.acceptedBy = userId;
      members.push({ userId, role: row.role, disabled: false });
    }),
    joinedBusinesses: vi.fn(async () => [ORG]),
    pause: vi.fn(async () => {}),
    paused: vi.fn(async () => ['joined']),
    forgetExpired: vi.fn(async () => {}),
    leftSince: vi.fn(async () => [] as string[]),
    closeLeft: vi.fn(async (_: string, __: Date, close: (tx: unknown) => Promise<unknown>) => close({})),
  };
  const users = {
    getUserByEmail: async (email: string) => people.find((p) => p.email === email) ?? null,
    getUserById: async (id: string) => people.find((p) => p.id === id) ?? null,
    deleteAccount: vi.fn(async (_: string, __: unknown) => {}),
  };
  const mail = {
    hasProvider: () => true,
    emailService: {
      sendEmail: async (to: string, subject: string, html: string) => {
        if (!state.mail) throw new Error('550 mailbox');
        sent.push({ to, subject, html });
      },
    },
  };
  const service = new TeamInviteService(repository as never, { current: async () => plan } as never, users as never, users as never, mail as never);
  const as = (id: string) => {
    const { role } = members.find((m) => m.userId === id)!;
    return { id, email: `${id}@example.test`, role: role as 'USER' | 'ADMIN' | 'SUPERADMIN' };
  };
  return {
    service, people, members, rows, plan, sent, state, repository, users, as,
    invite: (by = 'owner', email = 'new@example.test', role: TeamRole = 'USER') => service.invite(ORG, as(by), { email, role, organizationId: ORG }),
    token: () => sent.filter((m) => m.html.includes('/join-team#')).at(-1)!.html.match(/join-team#([\w-]{43})"/)![1],
    accept: (token: string, password?: string, session?: string) => service.accept(token, password, session, '192.0.2.1', 'test'),
  };
};

const session = (id: string, extra = {}) => AuthService.signJWT({ id, activated: true, ...extra });
const refusal = async (work: Promise<unknown>) => {
  const error = await work.then(() => null, (e) => e);
  expect(error).toBeInstanceOf(HttpException);
  return [error.getStatus(), error.message];
};

beforeEach(() => {
  for (const [key, value] of Object.entries({
    OURS_TEAM_INVITES: 'true', JWT_SECRET: 'test-only-secret', FRONTEND_URL: 'https://app.example.test',
    EMAIL_FROM_NAME: 'Test', EMAIL_FROM_ADDRESS: 'app@example.test', DISALLOW_PLUS: '', OURS_EMAIL_LAYOUT: '', NEXT_PUBLIC_BRAND_NAME: 'Kanosena',
  })) vi.stubEnv(key, value);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('inviting', () => {
  it('emails the link to the person invited, and to nobody else', async () => {
    const f = setup();
    expect(await f.invite()).toEqual({ sent: true });
    expect(f.sent.map((m) => m.to)).toEqual(['new@example.test']);
    const shown = JSON.stringify([await f.service.overview(ORG, f.as('owner')), f.rows]);
    expect(shown).not.toContain(f.token());
    expect(+f.rows[0].expiresAt - +f.rows[0].sentAt).toBe(7 * DAY);
  });

  it('lets the owner invite either role, an admin only users, and a user nobody', async () => {
    const f = setup();
    await f.invite('owner', 'a@example.test', 'ADMIN');
    await f.invite('admin', 'b@example.test', 'USER');
    expect((await refusal(f.invite('admin', 'c@example.test', 'ADMIN')))[0]).toBe(403);
    expect((await refusal(f.invite('helper', 'd@example.test', 'USER')))[0]).toBe(403);
    // nor turn the owner's admin invitation into another one
    expect((await refusal(f.invite('admin', 'a@example.test', 'USER')))[0]).toBe(409);
    expect(f.rows.map((r) => r.email)).toEqual(['a@example.test', 'b@example.test']);
  });

  it('needs the setting, and a running plan with team members', async () => {
    const f = setup();
    for (const change of [{ status: 'active', plan: { key: 'team' } }, { status: 'ended', plan: { key: 'team', teamMembers: true } }, { status: 'trial-ended', plan: { key: 'team', teamMembers: true } }]) {
      Object.assign(f.plan, change);
      expect(await refusal(f.invite())).toEqual([403, 'Your plan doesn’t include team members.']);
      expect(await f.service.overview(ORG, f.as('owner'))).toMatchObject({ included: false, paused: ['joined'] });
      expect(await f.service.overview(ORG, f.as('helper'))).toEqual({ included: false, waiting: [], paused: [] });
    }
    Object.assign(f.plan, { status: 'active', plan: { key: 'team', teamMembers: true } });
    vi.stubEnv('OURS_TEAM_INVITES', '');
    for (const call of [f.invite(), f.service.withdraw(ORG, f.as('owner'), 'x'), f.service.open('x'), f.accept('x')]) {
      expect((await refusal(call))[0]).toBe(503);
    }
    expect(f.sent).toEqual([]);
    expect(f.rows).toEqual([]);
  });

  it('refuses someone already in the team, and past the limits, without an email', async () => {
    const f = setup();
    expect((await refusal(f.invite('owner', 'helper@example.test')))[0]).toBe(409);
    f.state.attempts = false;
    expect((await refusal(f.invite()))[0]).toBe(429);
    f.state.attempts = true;
    for (let i = 0; i < 20; i++) await f.invite('owner', `p${i}@example.test`);
    expect((await refusal(f.invite('owner', 'p20@example.test')))[0]).toBe(409);
    await expect(f.invite('owner', 'p3@example.test')).resolves.toEqual({ sent: true });
    expect(f.rows).toHaveLength(20);
    expect(f.sent).toHaveLength(21);
  });

  it('says when the email did not go, and changes nothing', async () => {
    const f = setup();
    f.state.mail = false;
    expect((await refusal(f.invite()))[0]).toBe(503);
    expect(f.rows).toEqual([]);
    // an earlier link still works when sending it again failed
    f.state.mail = true;
    await f.invite();
    f.state.mail = false;
    expect((await refusal(f.invite()))[0]).toBe(503);
    expect(await f.service.open(f.token())).toMatchObject({ state: 'open' });
  });
});

describe('inviting from a screen that is out of date', () => {
  it('refuses when another tab has switched business', async () => {
    const f = setup();
    const invite = { email: 'new@example.test', role: 'USER' as const, organizationId: 'org-2' };
    expect((await refusal(f.service.invite(ORG, f.as('owner'), invite)))[0]).toBe(409);
    expect(f.sent).toEqual([]);
  });

  it('says so when they joined while the email was going', async () => {
    const f = setup();
    f.repository.save.mockResolvedValueOnce('joined');
    expect(await refusal(f.invite())).toEqual([409, 'They’ve just joined your team.']);
  });

  it('leaves an invitation alone that someone else changed meanwhile', async () => {
    const f = setup();
    await f.invite('admin');
    f.repository.save.mockResolvedValueOnce('changed');
    expect((await refusal(f.invite('admin')))[0]).toBe(409);
    // saved against the invitation that was checked
    expect(f.repository.save.mock.calls.map(([, , seen]) => seen)).toEqual([undefined, f.rows[0]]);
  });

  it('sends again to someone whose first sender can no longer invite', async () => {
    const f = setup();
    await f.invite('admin');
    f.members.find((m) => m.userId === 'admin')!.role = 'USER';
    expect(await f.invite('owner')).toEqual({ sent: true });
    expect(f.rows).toMatchObject([{ invitedBy: 'owner' }]);
  });

  it('counts only the invitations it shows', async () => {
    const f = setup();
    for (let i = 0; i < 20; i++) await f.invite('admin', `p${i}@example.test`);
    expect((await refusal(f.invite()))[0]).toBe(409);
    f.members.find((m) => m.userId === 'admin')!.role = 'USER';
    await expect(f.invite()).resolves.toEqual({ sent: true });
  });
});

describe('the waiting list', () => {
  it('shows who has not answered and who may change it, and only to the owner and admins', async () => {
    const f = setup();
    await f.invite('owner', 'a@example.test', 'ADMIN');
    await f.invite('admin', 'b@example.test', 'USER');
    const list = async (id: string) => (await f.service.overview(ORG, f.as(id))).waiting.map((w) => [w.email, w.canManage]);
    expect(await list('owner')).toEqual([['a@example.test', true], ['b@example.test', true]]);
    expect(await list('admin')).toEqual([['a@example.test', false], ['b@example.test', true]]);
    expect(await list('helper')).toEqual([]);
  });

  it('stops a withdrawn link, and only someone above its role may withdraw it', async () => {
    const f = setup();
    await f.invite('owner', 'a@example.test', 'ADMIN');
    const token = f.token();
    expect((await refusal(f.service.withdraw(ORG, f.as('admin'), f.rows[0].id)))[0]).toBe(403);
    expect(await f.service.withdraw('org-2', { ...f.as('owner') }, f.rows[0].id)).toEqual({ withdrawn: false });
    expect(await f.service.withdraw(ORG, f.as('owner'), f.rows[0].id)).toEqual({ withdrawn: true });
    expect(await f.service.open(token)).toEqual({ state: 'gone' });
    expect(await f.accept(token, PASSWORD)).toEqual({ state: 'gone' });
  });

  it('replaces the last link when sent again', async () => {
    const f = setup();
    await f.invite();
    const first = f.token();
    await f.invite();
    expect(f.token()).not.toBe(first);
    expect(await f.service.open(first)).toEqual({ state: 'gone' });
    expect(await f.service.open(f.token())).toMatchObject({ state: 'open' });
  });
});

describe('joining', () => {
  it('changes nothing until they press the button', async () => {
    const f = setup();
    await f.invite();
    expect(await f.service.open(f.token())).toEqual({
      state: 'open', business: 'Corner Café', email: 'new@example.test', role: 'USER',
      hasAccount: false, signedInAs: null, signedIn: false,
    });
    expect(f.repository.accept).not.toHaveBeenCalled();
    expect(f.members).toHaveLength(3);
  });

  it('makes an account for someone new, once, and tells the person who invited them', async () => {
    const f = setup();
    await f.invite();
    const token = f.token();
    expect(await f.accept(token)).toEqual({ state: 'password' });
    expect(await f.accept(token, PASSWORD)).toEqual({ state: 'joined', organizationId: ORG, signedIn: false, signedInAs: null });
    expect(await f.service.open(token)).toEqual({ state: 'used' });
    expect(await f.accept(token, PASSWORD)).toEqual({ state: 'used' });
    await vi.waitFor(() => expect(f.sent.at(-1)).toMatchObject({ to: 'owner@example.test', subject: 'new@example.test has joined Corner Café' }));
  });

  it('only ever joins the invited address’s own account, whoever is signed in', async () => {
    const f = setup();
    f.people.push({ id: 'friend', email: 'friend@example.test', activated: true }, { id: 'other', email: 'other@example.test', activated: true });
    await f.invite('owner', 'friend@example.test');
    const token = f.token();
    expect(await f.service.open(token, session('other'))).toMatchObject({ hasAccount: true, signedInAs: 'other@example.test', signedIn: false });
    expect(await f.accept(token, undefined, session('other'))).toMatchObject({ state: 'joined', signedInAs: 'other@example.test' });
    expect(f.members.map((m) => m.userId)).toContain('friend');
    expect(f.members.map((m) => m.userId)).not.toContain('other');
  });

  it('knows the invited person when they are signed in, and no session that is over', async () => {
    const f = setup();
    f.people.push({ id: 'friend', email: 'friend@example.test', activated: true, sessionsValidAfter: null });
    await f.invite('owner', 'friend@example.test');
    const token = f.token();
    expect(await f.service.open(token, session('friend'))).toMatchObject({ signedIn: true, signedInAs: null });
    for (const over of ['nonsense', session('friend', { type: 'forgot' }), session('friend', { type: 'delete-account' }), session('friend', { activated: false }), session('nobody')]) {
      expect(await f.service.open(token, over)).toMatchObject({ signedIn: false, signedInAs: null });
    }
    f.people.at(-1)!.sessionsValidAfter = new Date(Date.now() + 60_000);
    expect(await f.service.open(token, session('friend'))).toMatchObject({ signedIn: false });
  });

  it('never activates an account whose address was not proved', async () => {
    const f = setup();
    f.people.push({ id: 'friend', email: 'friend@example.test', activated: false });
    await f.invite('owner', 'friend@example.test');
    expect(await f.service.open(f.token())).toMatchObject({ state: 'inactive' });
    expect(await f.accept(f.token(), PASSWORD)).toEqual({ state: 'inactive' });
    expect(f.repository.accept).not.toHaveBeenCalled();
  });

  it('ends with the person who sent it: removed, or no longer above the role', async () => {
    const f = setup();
    await f.invite('admin');
    const token = f.token();
    const admin = f.members.find((m) => m.userId === 'admin')!;
    admin.role = 'USER';
    expect(await f.service.open(token)).toEqual({ state: 'gone' });
    expect((await f.service.overview(ORG, f.as('owner'))).waiting).toEqual([]);
    admin.role = 'ADMIN';
    f.members.splice(f.members.indexOf(admin), 1);
    expect(await f.accept(token, PASSWORD)).toEqual({ state: 'gone' });
  });

  it('runs out after a week, and waits while the plan has no team', async () => {
    const f = setup();
    await f.invite();
    f.plan.plan = { key: 'team', teamMembers: undefined };
    expect(await f.accept(f.token(), PASSWORD)).toEqual({ state: 'paused' });
    f.plan.plan = { key: 'team', teamMembers: true };
    f.rows[0].expiresAt = new Date();
    expect(await f.service.open(f.token())).toEqual({ state: 'expired' });
    expect(await f.accept(f.token(), PASSWORD)).toEqual({ state: 'expired' });
    expect(f.repository.accept).not.toHaveBeenCalled();
  });

  it('answers calmly when the invitation went at the same moment', async () => {
    const f = setup();
    await f.invite();
    f.repository.accept.mockRejectedValueOnce(new InviteGone());
    expect(await f.accept(f.token(), PASSWORD)).toEqual({ state: 'gone' });
  });
});

describe('the sweep', () => {
  it('pauses and brings back by plan, and leaves an ended plan alone', async () => {
    const f = setup();
    await f.service.sweep();
    expect(f.repository.pause).toHaveBeenLastCalledWith(ORG, false);
    f.plan.plan = { key: 'team', teamMembers: undefined };
    await f.service.sweep();
    expect(f.repository.pause).toHaveBeenLastCalledWith(ORG, true);
    f.plan.status = 'ended';
    await f.service.sweep();
    expect(f.repository.pause).toHaveBeenCalledTimes(2);
  });

  it('pauses nobody unless the running plan is plainly known', async () => {
    const f = setup();
    f.plan.plan = { key: 'trial', teamMembers: undefined };
    f.plan.row.plan = 'trial';
    f.plan.status = 'trial';
    await f.service.sweep();
    // a key that isn't in the catalogue is read as another plan
    Object.assign(f.plan, { status: 'active', row: { plan: 'renamed' }, plan: { key: 'starter' } });
    await f.service.sweep();
    expect(f.repository.pause).not.toHaveBeenCalled();
  });

  it('deletes the accounts left in no business, and carries on when one fails', async () => {
    const f = setup();
    f.repository.leftSince.mockResolvedValueOnce(['a', 'b']);
    f.users.deleteAccount.mockRejectedValueOnce(new Error('no'));
    await f.service.sweep();
    expect(f.users.deleteAccount.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
  });

  it('still deletes on time while invitations are off, and pauses nobody', async () => {
    vi.useFakeTimers();
    vi.stubEnv('OURS_TEAM_INVITES', '');
    const f = setup();
    f.plan.plan = { key: 'team', teamMembers: undefined };
    f.repository.leftSince.mockResolvedValueOnce(['a']);
    f.service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(60_000);
    f.service.onModuleDestroy();
    vi.useRealTimers();
    expect(f.repository.forgetExpired).toHaveBeenCalledTimes(1);
    expect(f.users.deleteAccount.mock.calls.map(([id]) => id)).toEqual(['a']);
    expect(f.repository.pause).not.toHaveBeenCalled();
  });

  it('never throws', async () => {
    const f = setup();
    f.repository.joinedBusinesses.mockRejectedValueOnce(new Error('database away'));
    await expect(f.service.sweep()).resolves.toBeUndefined();
  });
});
