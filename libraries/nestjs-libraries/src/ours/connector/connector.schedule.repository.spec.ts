// OURS (2026-12-23): the queries that decide which connection may schedule
// what, using an in-memory Prisma stand-in.
import { expect, it, vi } from 'vitest';
import { ConnectorScheduleRepository } from './connector.schedule.repository';

const caller = { connectionId: 'connection', userId: 'member' };
const setup = () => {
  const oursConnectorPost = {
    createMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })), count: vi.fn(async () => 0),
  };
  const oAuthAuthorization = { findFirst: vi.fn() };
  const userOrganization = { findMany: vi.fn(async (): Promise<object[]> => []) };
  const media = { findMany: vi.fn(async (): Promise<object[]> => []) };
  const repo = new ConnectorScheduleRepository({ model: { oursConnectorPost } } as never, { model: { oAuthAuthorization } } as never,
    { model: { userOrganization } } as never, { model: { media } } as never);
  return { repo, oursConnectorPost, oAuthAuthorization, userOrganization, media };
};

it('finds only a live connection of a current member of this business, and never reads its tokens', async () => {
  const { repo, oAuthAuthorization } = setup();
  await repo.connection('business', caller);
  expect(oAuthAuthorization.findFirst).toHaveBeenCalledExactlyOnceWith({
    where: {
      id: 'connection', organizationId: 'business', userId: 'member', revokedAt: null, accessToken: { not: null },
      organization: { users: { some: expect.objectContaining({ userId: 'member', organizationId: 'business', disabled: false }) } },
    },
    select: { oauthApp: { select: { name: true } }, user: { select: { id: true, email: true, sessionsValidAfter: true } } },
  });
});

it('emails whoever connected the app and the owner, once each', async () => {
  const { repo, userOrganization } = setup();
  userOrganization.findMany.mockResolvedValue([{ user: { email: 'a@example.invalid' } }, { user: { email: 'a@example.invalid' } }, { user: { email: '' } }]);
  expect(await repo.emails('business', 'member')).toEqual(['a@example.invalid']);
  expect(userOrganization.findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: {
    organizationId: 'business', disabled: false, OR: [{ userId: 'member' }, { role: 'SUPERADMIN' }],
    user: { activated: true, deletedAt: null },
  } }));
});

it('keeps a post with the first connection that saved it', async () => {
  const { repo, oursConnectorPost } = setup();
  await repo.saved('business', caller, 'Claude', ['post']);
  expect(oursConnectorPost.createMany).toHaveBeenCalledExactlyOnceWith({
    data: [{ organizationId: 'business', postId: 'post', ...caller, app: 'Claude' }], skipDuplicates: true,
  });
});

it('claims a post once, for the connection that saved it, and gives back only that claim', async () => {
  const { repo, oursConnectorPost } = setup();
  const now = new Date();
  const data = { scheduledAt: now, publishDate: now, shownAt: now, shownHash: 'hash' };
  const mine = { organizationId: 'business', postId: 'post', connectionId: 'connection' };
  expect(await repo.claim('business', 'post', 'connection', data)).toBe(true);
  expect(oursConnectorPost.updateMany).toHaveBeenLastCalledWith({ where: { ...mine, scheduledAt: null }, data });
  oursConnectorPost.updateMany.mockResolvedValueOnce({ count: 0 });
  expect(await repo.claim('business', 'post', 'connection', data)).toBe(false);
  await repo.release('business', 'post', 'connection', now);
  expect(oursConnectorPost.updateMany).toHaveBeenLastCalledWith({
    where: { ...mine, scheduledAt: now }, data: { scheduledAt: null, publishDate: null, shownAt: null, shownHash: null },
  });
});

it('reads posts, the day’s count and finished library files only in this business', async () => {
  const { repo, oursConnectorPost, media } = setup();
  const since = new Date();
  await repo.post('business', 'post');
  expect(oursConnectorPost.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId: 'business', postId: 'post' } }));
  await repo.scheduledSince('business', since);
  expect(oursConnectorPost.count).toHaveBeenCalledWith({ where: { organizationId: 'business', scheduledAt: { gte: since } } });
  expect(await repo.settledMedia('business', [])).toEqual(new Set());
  expect(media.findMany).not.toHaveBeenCalled();
  media.findMany.mockResolvedValue([{ path: 'a.jpg' }]);
  expect(await repo.settledMedia('business', ['a.jpg', 'b.jpg'])).toEqual(new Set(['a.jpg']));
  expect(media.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { organizationId: 'business', path: { in: ['a.jpg', 'b.jpg'] }, status: 'ready', deletedAt: null },
  }));
});
