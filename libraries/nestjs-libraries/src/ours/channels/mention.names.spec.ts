// OURS: where the names suggested after an @ come from, through upstream's
// own service and the real provider list.
import { describe, expect, it, vi } from 'vitest';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';

const NAME = { name: 'Nia', username: 'nia', image: '' };

const setup = () => {
  const repository = {
    getMentions: vi.fn(async () => [NAME]),
    insertMentions: vi.fn(async () => ({ count: 1 })),
  };
  const manager = {
    getSocialIntegration: (id: string) => socialIntegrationList.find((p) => p.identifier === id),
  };
  const service = new IntegrationService(
    repository as never, {} as never, manager as never, {} as never,
    {} as never, {} as never, {} as never, {} as never
  );
  return { repository, service };
};

describe('names suggested after an @', () => {
  it('always come from the connected server on Discord', async () => {
    const { repository, service } = setup();
    expect(await service.getMentions('discord', 'ni')).toEqual([]);
    expect(await service.insertMentions('discord', [NAME])).toEqual([]);
    expect(repository.getMentions).not.toHaveBeenCalled();
    expect(repository.insertMentions).not.toHaveBeenCalled();
  });

  it.each(['bluesky', 'linkedin', 'x'])('work as before on %s', async (platform) => {
    const { repository, service } = setup();
    expect(await service.getMentions(platform, 'ni')).toEqual([NAME]);
    await service.insertMentions(platform, [NAME]);
    expect(repository.getMentions).toHaveBeenCalledWith(platform, 'ni');
    expect(repository.insertMentions).toHaveBeenCalledWith(platform, [NAME]);
  });
});
