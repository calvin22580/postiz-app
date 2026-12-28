// OURS: a business always keeps an owner, through upstream's own service.
import { describe, expect, it, vi } from 'vitest';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { ONLY_OWNER_MESSAGE } from './team.owner';

const person = (id: string, role: string, disabled = false) => ({ role, disabled, user: { id } });

const setup = (people: ReturnType<typeof person>[]) => {
  const repository = {
    getOrgsByUserId: vi.fn(async (id: string) => [
      { id: 'org', users: people.filter((p) => p.user.id === id) },
    ]),
    getTeam: vi.fn(async () => ({ users: people })),
    deleteTeamMember: vi.fn(async () => ({ id: 'removed' })),
  };
  const service = new OrganizationService(repository as never, {} as never);
  const remove = (by: string, id: string) =>
    service.deleteTeamMember({ id: 'org', users: people.filter((p) => p.user.id === by) } as never, id);
  return { repository, remove };
};

describe('removing someone from a business', () => {
  it('keeps its only owner', async () => {
    const { repository, remove } = setup([person('owner', 'SUPERADMIN'), person('admin', 'ADMIN')]);
    await expect(remove('owner', 'owner')).rejects.toMatchObject({ status: 400, message: ONLY_OWNER_MESSAGE });
    expect(repository.deleteTeamMember).not.toHaveBeenCalled();
  });

  it('doesn’t count an owner who is paused', async () => {
    const { repository, remove } = setup([person('owner', 'SUPERADMIN'), person('other', 'SUPERADMIN', true)]);
    await expect(remove('owner', 'owner')).rejects.toMatchObject({ status: 400 });
    expect(repository.deleteTeamMember).not.toHaveBeenCalled();
  });

  it('lets an owner go while another stays', async () => {
    const { repository, remove } = setup([person('owner', 'SUPERADMIN'), person('other', 'SUPERADMIN')]);
    await remove('owner', 'owner');
    expect(repository.deleteTeamMember).toHaveBeenCalledWith('org', 'owner');
  });

  it('still removes admins and users, themselves included', async () => {
    const { repository, remove } = setup([
      person('owner', 'SUPERADMIN'), person('admin', 'ADMIN'), person('user', 'USER'),
    ]);
    await remove('owner', 'admin');
    await remove('admin', 'user');
    await remove('admin', 'admin');
    expect(repository.deleteTeamMember.mock.calls).toEqual([['org', 'admin'], ['org', 'user'], ['org', 'admin']]);
  });

  it('still refuses an admin removing the owner', async () => {
    const { repository, remove } = setup([person('owner', 'SUPERADMIN'), person('admin', 'ADMIN')]);
    await expect(remove('admin', 'owner')).rejects.toThrow('You do not have permission to delete this user');
    expect(repository.deleteTeamMember).not.toHaveBeenCalled();
  });
});
